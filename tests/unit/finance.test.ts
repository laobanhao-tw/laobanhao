import { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { financeStore } from '../../src/main/finance'
import { bankTest, bankUrl } from '../../src/main/bankGuard'
import { taipeiDate, type Payment } from '../../src/shared/finance'

const dirs: string[] = []
const now = Date.parse('2026-12-22T16:01:00Z')
const date = (offset = 0) => taipeiDate(now + offset * 86400000)
const payment = { name: '咖啡豆', amount: 1280, last: '00123', note: '中焙' }
const row = { date: date(), amount: 1280, last: '00123', memo: '匯入' }
function fixture() {
  vi.useFakeTimers({ now })
  mkdirSync('.cache', { recursive: true }) // a clean checkout has no .cache folder
  const dir = mkdtempSync(resolve('.cache', 'finance-unit-'))
  dirs.push(dir)
  const file = join(dir, 'finance.bin')
  const storage = {
    isEncryptionAvailable: () => true,
    encryptString: vi.fn((value: string) => Buffer.from(Buffer.from(value).toString('base64'))),
    decryptString: (value: Buffer) => Buffer.from(value.toString(), 'base64').toString(),
  }
  const run = financeStore(dir, storage)
  const add = (p: Payment = payment) => run({ type: 'save', payment: p }).entries[0]
  const imported = (...rows: typeof row[]) => run({ type: 'import', rows })
  return { run, storage, dir, file, add, imported }
}
afterEach(() => {
  vi.useRealTimers()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('reads without creating a file, encrypts, reopens and erases the ledger', () => {
  const { run, storage, dir, file, add, imported } = fixture()
  expect(run({ type: 'read' })).toEqual({ automatic: false, entries: [], deposits: [], choices: [] })
  expect(existsSync(file)).toBe(false)
  const entry = add()
  expect(entry).toMatchObject({ ...payment, created: now, status: 'waiting' })
  const data = imported(row)
  expect(data.entries[0]).toMatchObject({ status: 'possible', depositId: data.deposits[0].id })
  expect(storage.encryptString).toHaveBeenCalledTimes(2)
  const disk = readFileSync(file, 'utf8')
  for (const text of [payment.name, payment.last, row.memo]) expect(disk).not.toContain(text)
  const reload = financeStore(dir, storage)
  expect(reload({ type: 'read' })).toEqual(data)
  const paid = reload({ type: 'confirm', id: entry.id, depositId: data.deposits[0].id })
  expect(paid.entries[0].status).toBe('paid')
  expect(() => run({ type: 'cancel', id: entry.id })).toThrow()
  expect(add().status).toBe('waiting')
  expect(run({ type: 'clear' }).deposits).toEqual([])
  expect(existsSync(file)).toBe(false)
})

it('fails closed on unavailable or insecure storage and failed writes', () => {
  const { run, storage, dir, file, add } = fixture()
  storage.isEncryptionAvailable = () => false
  expect(() => add()).toThrow()
  expect(() => run({ type: 'enable', checks: [true, true, true] })).toThrow()
  expect(existsSync(file)).toBe(false)
  storage.isEncryptionAvailable = () => true
  const weak = financeStore(dir, { ...storage, getSelectedStorageBackend: () => 'basic_text' })
  expect(() => weak({ type: 'save', payment })).toThrow()
  add()
  const saved = readFileSync(file)
  storage.encryptString.mockImplementationOnce(() => { throw Error() })
  expect(() => add()).toThrow()
  expect(readFileSync(file)).toEqual(saved)
  expect(run({ type: 'read' }).entries).toHaveLength(1)
})

it('validates hostile inputs and projects accepted fields before storage', () => {
  const { add, imported, run, file } = fixture()
  for (const amount of [0, -1, NaN, 1.2, Infinity, 10000000, '100']) {
    expect(() => add({ ...payment, amount: amount as number })).toThrow()
  }
  for (const last of ['1234', '123456', '１２３４５', ' 00000', '1234a']) {
    expect(() => add({ ...payment, last })).toThrow()
    expect(() => imported({ ...row, last })).toThrow()
  }
  expect(() => add({ ...payment, lineId: 'fake' })).toThrow()
  expect(() => add({ ...payment, name: ' ' })).toThrow()
  expect(() => imported(row, { ...row, date: '2026-02-30' })).toThrow()
  expect(() => imported({ ...row, date: '' })).toThrow()
  expect(() => run({ type: 'import', rows: Array(20001).fill(row) })).toThrow()
  expect(existsSync(file)).toBe(false)
  const extra = { ...payment, status: 'paid', token: 'ignored', created: 0, amount: 9999999 }
  expect(add(extra)).not.toHaveProperty('token')
  expect(add({ ...payment, amount: 1, last: '' }).status).toBe('waiting')
})

it('validates mail sources and skips ledger writes for duplicate-only imports', () => {
  const { run, storage } = fixture()
  const prefix = 'mail:' + 'a'.repeat(32)
  const notice = { ...row, source: prefix + ':0' }
  for (const source of [null, 1, '', 'mail:a:0', prefix.toUpperCase() + ':0', prefix + ':1000', prefix + ':-1']) {
    expect(() => run({ type: 'import', rows: [{ ...row, source: source as string }] })).toThrow()
  }
  const first = run({ type: 'import', rows: [notice, row, row] })
  expect(first.deposits).toHaveLength(3)
  expect(run({ type: 'import', rows: [notice] })).toEqual(first)
  expect(() => run({ type: 'import', rows: [{ ...notice, memo: '\0' }] })).toThrow()
  expect(storage.encryptString).toHaveBeenCalledTimes(1)
})

it.each([[-2, false], [-1, true], [0, true], [14, true], [15, false]] as const)(
  'matches the inclusive Taipei calendar window at day %i', (offset, match) => {
    const { add, imported } = fixture()
    add()
    expect(imported({ ...row, date: date(offset) }).entries[0].status).toBe(match ? 'possible' : 'waiting')
  })

it('prunes after day 180, including the encrypted copy, without undoing a paid status', () => {
  const { run, storage, add, imported } = fixture()
  add()
  run({ type: 'auto', enabled: true })
  imported(row)
  vi.setSystemTime(now + 180 * 86400000)
  expect(run({ type: 'read' }).deposits).toHaveLength(1)
  vi.setSystemTime(now + 181 * 86400000)
  const after = run({ type: 'read' })
  expect(after.deposits).toHaveLength(0)
  expect(after.entries[0].status).toBe('paid')
  expect(after.entries[0].depositId).toBeUndefined()
  expect(storage.encryptString.mock.calls.at(-1)![0]).not.toContain(row.memo)
})

it.each([['00123', '00123', 'paid'], ['', '00123', 'possible'], ['00123', '', 'possible'],
  ['', '', 'possible'], ['54321', '00123', 'waiting']])('auto-mark with suffixes %s and %s gives %s', (a, b, status) => {
  const { add, imported, run } = fixture()
  run({ type: 'auto', enabled: true })
  add({ ...payment, last: a })
  expect(imported({ ...row, last: b }).entries[0].status).toBe(status)
})

it('keeps competing deposits undecided, including across imports, and persists rejection', () => {
  const { add, imported, run } = fixture()
  const { id } = add()
  const first = imported(row).deposits[0]
  const both = imported({ ...row, last: '' })
  expect(both.choices).toHaveLength(2)
  expect(both.entries[0].status).toBe('waiting')
  const decision = run({ type: 'reject', id, depositId: first.id })
  expect(decision.entries[0]).toMatchObject({ status: 'possible', depositId: both.deposits[0].id })
  expect(() => run({ type: 'confirm', id, depositId: first.id })).toThrow()
  run({ type: 'reject', id, depositId: both.deposits[0].id })
  expect(run({ type: 'read' }).entries[0].status).toBe('waiting')
})

it('resolves an ambiguous deposit once, preserving the other entry for editing and cancellation', () => {
  const { add, imported, run } = fixture()
  const a = add()
  const b = add({ ...payment, last: '' })
  run({ type: 'auto', enabled: true })
  const data = imported(row)
  expect(data.choices[0].ids).toEqual([b.id, a.id])
  const depositId = data.deposits[0].id
  expect(run({ type: 'confirm', id: a.id, depositId }).choices).toEqual([])
  expect(() => run({ type: 'confirm', id: b.id, depositId })).toThrow()
  const changed = run({ type: 'save', id: b.id, payment: { ...payment, amount: 990 } })
  expect(changed.entries[0]).toMatchObject({ amount: 990, created: b.created })
  expect(run({ type: 'cancel', id: b.id }).entries[0].status).toBe('cancelled')
  expect(imported({ ...row, amount: 990 }).choices).toEqual([])
})

it('does not auto-mark two competing exact deposits or unrelated amounts', () => {
  const { run, add, imported } = fixture()
  run({ type: 'auto', enabled: true })
  add()
  expect(imported({ ...row, amount: 1 }).entries[0].status).toBe('waiting')
  expect(imported(row, row).choices).toHaveLength(2)
})

it('requires three explicit acknowledgments, host confirmation and re-enabling after disable', () => {
  const { run, dir, storage } = fixture()
  const address = { type: 'address', url: 'https://ebank.example.com.tw/login', host: 'ebank.example.com.tw' } as const
  expect(() => run(address)).toThrow()
  for (const checks of [[true, false, true], [true], Array(3), [true, true, 1]]) {
    expect(() => run({ type: 'enable', checks })).toThrow()
  }
  run({ type: 'enable', checks: [true, true, true] })
  expect(() => run({ ...address, host: 'different.tw' })).toThrow()
  expect(() => run({ ...address, url: address.url + '?session=example' })).toThrow()
  run(address)
  expect(financeStore(dir, storage)({ type: 'open' })).toMatchObject({ acknowledged: now, address: address.url })
  run({ type: 'disable' })
  expect(() => run({ type: 'open' })).toThrow()
})

it('compares registrable domains including private suffixes, shows ASCII hosts and confines loopback', () => {
  const site = (url: string) => bankUrl(url)?.site
  expect(site('https://a.bank.com.tw')).toBe('bank.com.tw')
  expect(site('https://b.bank.com.tw')).toBe(site('https://a.bank.com.tw'))
  for (const url of ['https://other.com.tw', 'https://bank.com.tw.example.com']) expect(site(url)).not.toBe('bank.com.tw')
  expect(site('https://a.github.io')).not.toBe(site('https://b.github.io'))
  expect(bankUrl('https://銀行.tw')?.url.hostname).toMatch(/^xn--[a-z0-9-]+\.tw$/)
  for (const url of ['javascript:alert(1)', 'data:,', 'file:///tmp/a', 'http://bank.tw', 'https://user:pass@bank.tw',
    'https://com.tw', 'https://localhost', 'https://127.0.0.1', 'http://127.0.0.1.evil.com', 'https://a.tw\\@evil.net'])
    expect(bankUrl(url)).toBeUndefined()
  expect(bankTest(true, '1')).toBe(false)
  expect(bankTest(false, '')).toBe(false)
  expect(bankTest(false, '1')).toBe(true)
  expect(bankUrl('http://127.0.0.1:8000', true)?.site).toBe('http://127.0.0.1:8000')
  expect(bankUrl('http://bank.tw', true)).toBeUndefined()
})
