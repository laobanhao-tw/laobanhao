import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImapFlow } from 'imapflow'
import { financeStore } from '../../src/main/finance'
import { mailbox, mailSource, type MailSource } from '../../src/main/mailbox'
import type { FinanceAction } from '../../src/shared/finance'

const now = Date.parse('2026-12-22T16:01:00Z')
const minute = 60_000
// The leak checks look for the doubled password: a random id is hex and can hold 'abcd' by chance.
const setup = { type: 'mail' as const, user: 'owner@example.com', pass: 'abcd abcd abcd abcd',
  senders: ['notice@bank.tw'], checks: [true, true, true] }
const auth = 'mx.google.com; dkim=pass;\r\n dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=bank.tw'
const body = '入帳 NT$1,280 後五碼 00123'
const received = 'Received: from bank.tw by mx.google.com with ESMTPS'
function eml(text = body, result = auth, sender = 'Bank <Notice@BANK.tw>', mime = 'text/plain; charset=utf-8') {
  return Buffer.from([
    received,
    'From: ' + sender, 'Date: ' + new Date(now).toUTCString(),
    ...(result ? ['Authentication-Results: ' + result] : []),
    'Content-Type: ' + mime, '', text,
  ].join('\r\n'))
}
function identified(id: string, text = body) {
  return Buffer.concat([Buffer.from('Message-ID: ' + id + '\r\n'), eml(text)])
}
function page(...raw: Uint8Array[]) {
  return { validity: 'one', messages: raw.map((raw, i) => ({ uid: i + 1, raw })) }
}
let root: string
beforeEach(() => {
  vi.useFakeTimers({ now })
  mkdirSync('.cache', { recursive: true }) // a clean checkout has no .cache folder
  root = mkdtempSync(resolve('.cache', 'mail-unit-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})
const file = (name = 'mail.bin') => join(root, name)

function fixture(...messages: Uint8Array[]) {
  const storage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret' as const,
    encryptString: (s: string) => Buffer.from(Buffer.from(s).toString('base64')),
    decryptString: (b: Buffer) => Buffer.from(b.toString(), 'base64').toString(),
  }
  const notify = vi.fn()
  const source = vi.fn<MailSource>().mockResolvedValue(page(...messages))
  const start = () => mailbox(root, storage, financeStore(root, storage), source, notify)
  const box = start()
  const read = (name: string) => storage.decryptString(readFileSync(file(name)))
  async function run(action: FinanceAction = { type: 'read' }) {
    const view = await box.run(action)
    expect(JSON.stringify(view)).not.toMatch(/abcd ?abcd|pass"|acknowledged.*mail.*uid"/)
    if (existsSync(file('finance.bin'))) expect(read('finance.bin')).not.toMatch(/abcd ?abcd|owner@example|notice@bank/)
    if (typeof view === 'string') throw Error(view)
    return view
  }
  return { run, box, storage, source, start, notify, read }
}

it('imports only verified deposits, projects the view and encrypts settings separately', async () => {
  const { run, source, read } = fixture(eml(body + '\n摘要：測試訂單'))
  const view = await run(setup)
  expect(view.mail).toEqual({ user: setup.user, senders: setup.senders, checked: now, skipped: 0 })
  expect(view.deposits).toHaveLength(1)
  expect(view.deposits[0]).toMatchObject({ date: '2026-12-23', amount: 1280, last: '00123', memo: '信箱 測試訂單' })
  expect(source).toHaveBeenCalledWith({ user: setup.user, pass: 'abcdabcdabcdabcd' },
    new Date(now - 14 * 86400000), setup.senders, undefined, expect.any(AbortSignal))
  expect(readFileSync(file(), 'utf8')).not.toMatch(/abcd ?abcd/)
  expect(JSON.parse(read('mail.bin'))).toMatchObject({ pass: 'abcdabcdabcdabcd', acknowledged: now, uid: 1 })
  expect((await run()).mail).toEqual(view.mail)
})

it('rejects fetched mail and requires a Gmail delivery hop even with passing DMARC', async () => {
  const raw = eml().toString()
  const { run } = fixture(Buffer.from('X-Gmail-Fetch-Info: pop.example.com\r\n' + raw),
    Buffer.from(raw.replace(received + '\r\n', '')),
    Buffer.from(raw.replace('mx.google.com', 'mx.google.com.example')),
    Buffer.from(eml('入帳 980元').toString().replace(received, 'Received: by relay.example\r\nReceived: BY MX.GOOGLE.COM')))
  const view = await run(setup)
  expect(view.mail?.skipped).toBe(3)
  expect(view.deposits.map(d => d.amount)).toEqual([980])
})

it('counts only listed senders failing the topmost Google DMARC result', async () => {
  const forged = ['', auth.replace('mx.google.com', 'mx.google.com.evil'), auth.replace('dmarc=pass', 'dmarc=fail'),
    'mx.google.com; dmarc=fail header.from=bank.tw\r\nAuthentication-Results: ' + auth,
    'mx.google.com; spf=fail (comment; dmarc=pass header.from=bank.tw; end)',
    'mx.google.com; spf=fail reason="comment; dmarc=pass header.from=bank.tw; end"',
    auth.replace('bank.tw', 'bank.tw.evil'), 'mx.google.com; dmarc=pass; spf=pass header.from=bank.tw',
    'mx.google.com; dmarc=pass (header.from=bank.tw) header.from=other.tw']
  const { run } = fixture(...forged.map(h => eml(body, h)), eml(body, auth, 'xnotice@bank.tw'),
    eml(body, '', 'notice@bank.tw.invalid'), eml(body, auth, 'notice@bank.tw, thief@bank.tw'),
    eml(body, auth, 'notice@bank.tw\r\nFrom: thief@bank.tw'))
  const view = await run(setup)
  expect(view.deposits).toEqual([])
  expect(view.mail?.skipped).toBe(forged.length)
  expect((await run({ type: 'mailCheck' })).mail?.skipped).toBe(forged.length)
})

it('uses HTML text, decoded entities and the notice date, ignoring scripts, old and undated mail', async () => {
  const { run } = fixture(eml('<style>扣款</style><p>2026/12/21 入帳&nbsp;NT&#x24;<b>1&comma;280</b></p><script>扣款</script>',
    auth, undefined, 'text/html; charset=UTF-8'), eml('2001/01/01 ' + body),
    Buffer.from(eml().toString().replace(/^Date: .+$/m, 'Date: invalid')), eml(' '.repeat(20000) + body))
  const view = await run(setup)
  expect(view.deposits.map(r => [r.amount, r.date])).toEqual([[1280, '2026-12-21']])
})

for (const charset of ['UTF-8', 'Big5']) for (const encoding of ['base64', 'quoted-printable']) {
  it('decodes ' + charset + ' ' + encoding, async () => {
    const bytes = charset === 'UTF-8' ? Buffer.from(body) : Buffer.from('pEqxYiBOVCQxLDI4MCCr4aStvVggMDAxMjM=', 'base64')
    const text = encoding === 'base64' ? bytes.toString('base64') :
      Array.from(bytes, b => '=' + b.toString(16).toUpperCase().padStart(2, '0')).join('').replace(/(.{72})/g, '$1=\r\n')
    const { run } = fixture(eml(text, auth, undefined, 'text/plain; charset=' + charset + '\r\nContent-Transfer-Encoding: ' + encoding))
    expect((await run(setup)).deposits[0]).toMatchObject({ amount: 1280, last: '00123' })
  })
}

it('resumes the saved UID after startup and resets it on UIDVALIDITY change', async () => {
  const { run, source, start, box, notify } = fixture(eml())
  await run(setup)
  box.stop()
  const reopened = start()
  await vi.advanceTimersByTimeAsync(9999)
  expect(source).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(source.mock.calls[1][3]).toEqual({ validity: 'one', uid: 1 })
  expect((await run()).deposits).toHaveLength(1)
  source.mockResolvedValue({ ...page(eml('入帳 980元')), validity: 'two' })
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect(notify).toHaveBeenCalledTimes(2)
  expect((await run()).deposits.map(d => d.amount)).toEqual([980, 1280])
  await reopened.run({ type: 'mailCheck' })
  expect(source.mock.calls[3][3]).toEqual({ validity: 'two', uid: 1 })
})

it('keeps the second order waiting when UIDVALIDITY changes and a paid notice returns', async () => {
  const { run, source } = fixture(identified('  <D@BANK.TW>  '))
  const payment = { name: '訂單 1', amount: 1280, last: '00123', note: '' }
  await run({ type: 'auto', enabled: true })
  await run({ type: 'save', payment })
  const first = await run(setup)
  expect(first.entries[0].status).toBe('paid')
  await run({ type: 'save', payment: { ...payment, name: '訂單 2' } })
  source.mockResolvedValue({ ...page(identified('<d@bank.tw>')), validity: 'two' })
  const replay = await run({ type: 'mailCheck' })
  expect(replay.entries.map(e => e.status)).toEqual(['waiting', 'paid'])
  expect(replay.deposits).toEqual(first.deposits)
})

it('keeps distinct payments with identical text and skips repeats after changing senders', async () => {
  const { run } = fixture(identified('<a@bank.tw>'), identified('<b@bank.tw>'))
  const { deposits } = await run(setup)
  expect(deposits).toHaveLength(2)
  await run({ type: 'mailOff' })
  expect((await run({ ...setup, senders: [...setup.senders, 'other@bank.tw'] })).deposits).toEqual(deposits)
})

it('skips a refused message as a unit and saves the cursor past the entire batch', async () => {
  // The ledger rejects the four-digit source index on the last row.
  const { run, read, source } = fixture(eml(), eml('入帳 500元\n'.repeat(1001)), eml('入帳 980元'))
  const view = await run(setup)
  expect(view.deposits.map(d => d.amount)).toEqual([980, 1280])
  expect(view.mail?.skipped).toBe(1)
  expect(JSON.parse(read('mail.bin')).uid).toBe(3)
  const next = await run({ type: 'mailCheck' })
  expect(source.mock.calls[1][3]).toEqual({ validity: 'one', uid: 3 })
  expect(next.deposits).toEqual(view.deposits)
  expect(next.mail?.skipped).toBe(1)
})

it('replays a failed cursor write without importing the saved ledger rows again', async () => {
  const { run, source, read } = fixture()
  await run(setup)
  source.mockResolvedValue(page(identified('<two@bank.tw>', body + '\n' + body)))
  mkdirSync(file('mail.bin.tmp'))
  await expect(run({ type: 'mailCheck' })).rejects.toThrow()
  expect(JSON.parse(read('mail.bin')).uid).toBe(0)
  const { deposits } = await run()
  const hash = createHash('sha256').update('<two@bank.tw>').digest('hex').slice(0, 32)
  expect(deposits.map(d => d.source)).toEqual([`mail:${hash}:0`, `mail:${hash}:1`])
  rmSync(file('mail.bin.tmp'), { recursive: true })
  expect((await run({ type: 'mailCheck' })).deposits).toEqual(deposits)
  expect(JSON.parse(read('mail.bin')).uid).toBe(1)
})

it('uses the raw bytes for missing or blank Message-ID and drops same-batch copies', async () => {
  const messages = [eml(), identified('  ')]
  const { run } = fixture(...messages, ...messages)
  expect((await run(setup)).deposits.map(d => d.source)).toEqual(messages.map(raw =>
    'mail:' + createHash('sha256').update(raw).digest('hex').slice(0, 32) + ':0'))
})

it('takes the oldest 50 UIDs, advances past oversized messages and enforces the 200 KB limit', async () => {
  const padded = Buffer.alloc(200 * 1024, 32)
  eml().copy(padded)
  const { source, run } = fixture()
  const notices = Array.from({ length: 48 }, (_, i) => identified(`<${i}@bank.tw>`))
  const result = page(Buffer.concat([padded, Buffer.from(' ')]), padded, ...notices, eml('入帳 700元'))
  source.mockResolvedValue({ ...result, messages: result.messages.reverse() })
  const first = await run(setup)
  expect(first.deposits).toHaveLength(49)
  expect(first.deposits.every(d => d.amount === 1280)).toBe(true)
  expect((await run({ type: 'mailCheck' })).deposits[0].amount).toBe(700)
  expect(source.mock.calls[1][3]?.uid).toBe(50)
})

it('refuses malformed setup and weak encryption before contacting Gmail', async () => {
  const { box, source, storage } = fixture()
  for (const fields of [{ checks: [true, true] }, { checks: [true, false, true] }, { checks: [true, true, true, true] },
    { checks: Array(3) }, { user: 'Me <owner@example.com>' }, { user: 'a'.repeat(255) + '@x.net' }, { user: 'a@bad..net' },
    { pass: 'abcdabcdabcdabc1' }, { pass: 'abcd\tabcdabcdabcd' }, { pass: 'abcd' }, { senders: [] },
    { senders: ['a@bank.tw', 'A@bank.tw'] }, { senders: ['a@bank.tw\r\nCc: b@evil.tw'] },
    { senders: Array.from({ length: 6 }, (_, i) => i + '@bank.tw') }]) {
    await expect(box.run({ ...setup, ...fields })).rejects.toThrow()
  }
  storage.isEncryptionAvailable = () => false
  await expect(box.run(setup)).rejects.toThrow()
  storage.isEncryptionAvailable = () => true
  Object.assign(storage, { getSelectedStorageBackend: () => 'basic_text' })
  await expect(box.run(setup)).rejects.toThrow()
  expect(source).not.toHaveBeenCalled()
  expect(existsSync(file())).toBe(false)
})

it('never stores a failed first login or retries a revoked password, including after restart', async () => {
  const { box, source, run, start } = fixture(eml())
  const failure = { authenticationFailed: true, message: setup.pass }
  source.mockRejectedValueOnce(failure)
  expect(await box.run(setup)).toBe('mailAuth')
  expect(existsSync(file())).toBe(false)
  expect(existsSync(file('finance.bin'))).toBe(false)
  await vi.advanceTimersByTimeAsync(30 * minute)
  expect(source).toHaveBeenCalledTimes(1)
  await run(setup)
  source.mockRejectedValueOnce(failure)
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect((await run({ type: 'mailCheck' })).mail?.error).toBe('mailAuth')
  const reopened = start()
  await vi.advanceTimersByTimeAsync(60 * minute)
  expect(source).toHaveBeenCalledTimes(3)
  await reopened.run({ ...setup, pass: 'newpnewpnewpnewp' })
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect(source).toHaveBeenCalledTimes(5)
  expect((await run()).deposits).toHaveLength(1)
})

it('keeps a revoked login stopped even when saving the error fails', async () => {
  const { run, source, storage } = fixture()
  await run(setup)
  source.mockRejectedValueOnce({ authenticationFailed: true })
  vi.spyOn(storage, 'encryptString').mockImplementationOnce(() => { throw Error() })
  await expect(run({ type: 'mailCheck' })).rejects.toThrow()
  expect((await run({ type: 'mailCheck' })).mail?.error).toBe('mailAuth')
  expect(source).toHaveBeenCalledTimes(2)
})

it.each(['decryptString', 'encryptString'] as const)('resumes polling after %s throws', async method => {
  const { run, source, storage, notify } = fixture()
  await run(setup)
  vi.spyOn(storage, method).mockImplementationOnce(() => { throw Error() })
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect(notify).toHaveBeenCalledOnce()
  source.mockResolvedValue(page(eml()))
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect(notify).toHaveBeenCalledTimes(2)
  expect((await run()).deposits).toHaveLength(1)
})

it('backs off network failures for 5, 10, 20, 30 and 30 minutes, resetting on success', async () => {
  const { run, source } = fixture()
  await run(setup)
  source.mockRejectedValue(Error(setup.pass))
  expect((await run({ type: 'mailCheck' })).mail?.error).toBe('mailNetwork')
  for (const mins of [5, 10, 20, 30, 30]) {
    const count = source.mock.calls.length
    await vi.advanceTimersByTimeAsync(mins * minute - 1)
    expect(source).toHaveBeenCalledTimes(count)
    await vi.advanceTimersByTimeAsync(1)
    expect(source).toHaveBeenCalledTimes(count + 1)
  }
  source.mockResolvedValue(page(eml()))
  await vi.advanceTimersByTimeAsync(30 * minute)
  expect((await run()).mail?.error).toBeUndefined()
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect(source).toHaveBeenCalledTimes(9)
})

for (const type of ['mailOff', 'clear', 'quit'] as const) {
  it(type + ' aborts an in-flight check and prevents stale writes', async () => {
    const { box, run, source } = fixture()
    await run(setup)
    let finish!: (p: ReturnType<typeof page>) => void
    source.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const pending = run({ type: 'mailCheck' })
    await run({ type: 'mailCheck' })
    expect(source).toHaveBeenCalledTimes(2)
    writeFileSync(file('mail.bin.tmp'), 'temporary')
    if (type === 'quit') box.stop()
    else await run({ type })
    expect(source.mock.calls[1][4].aborted).toBe(true)
    finish(page(eml()))
    await pending
    await vi.advanceTimersByTimeAsync(60 * minute)
    expect(source).toHaveBeenCalledTimes(2)
    expect(existsSync(file())).toBe(type === 'quit')
    expect(existsSync(file('mail.bin.tmp'))).toBe(type === 'quit')
    expect(existsSync(file('finance.bin'))).toBe(false)
  })
}

it.each([[true, body, 'paid'], [false, body, 'possible'], [true, '入帳 NT$1,280', 'possible']] as const)(
  'uses normal reconciliation for automatic=%s and %s', async (enabled, text, status) => {
    const { run } = fixture(eml(text))
    await run({ type: 'auto', enabled })
    await run({ type: 'save', payment: { name: '訂單', amount: 1280, last: '00123', note: '' } })
    expect((await run(setup)).entries[0].status).toBe(status)
  })

it('limits the fixture source to unpackaged builds and the exact test login', async () => {
  expect(mailSource(true, root)).toBe(mailSource(false, ''))
  writeFileSync(file('a.eml'), eml())
  const { storage } = fixture()
  const box = mailbox(root, storage, financeStore(root, storage), mailSource(false, root), vi.fn())
  expect(await box.run({ ...setup, pass: 'xxxx'.repeat(4) })).toBe('mailAuth')
  expect(await box.run(setup)).toMatchObject({ deposits: [{ amount: 1280 }] })
})

it('uses only read-only Gmail, searches per sender and never downloads an oversized body', async () => {
  const proto = ImapFlow.prototype
  const connect = vi.spyOn(proto, 'connect').mockImplementation(async function (this: ImapFlow) {
    expect(this.options).toMatchObject({
      host: 'imap.gmail.com', port: 993, secure: true, doSTARTTLS: false, logger: false,
      socketTimeout: 30000, greetingTimeout: 30000, tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    })
    Object.assign(this, { mailbox: { readOnly: true, uidValidity: 123n } })
  })
  const release = vi.fn()
  const lock = vi.spyOn(proto, 'getMailboxLock').mockResolvedValue({ path: 'INBOX', release })
  const search = vi.spyOn(proto, 'search').mockResolvedValueOnce([4, 1]).mockResolvedValueOnce([4, 2, 3])
  const fetch = vi.spyOn(proto, 'fetchAll').mockResolvedValueOnce([
    { uid: 2, seq: 1, size: 200 * 1024 + 1 }, { uid: 3, seq: 2, size: 190 }, { uid: 4, seq: 3, size: 200 * 1024 + 1 },
  ]).mockResolvedValueOnce([{ uid: 3, seq: 2, source: eml() }])
  const logout = vi.spyOn(proto, 'logout').mockResolvedValue()
  const gmail = mailSource(true, root)
  const since = new Date(now)
  const senders = ['a@bank.tw', 'b@bank.tw']
  const result = await gmail({ user: setup.user, pass: 'abcd'.repeat(4) }, since, senders,
    { validity: '123', uid: 1 }, new AbortController().signal)
  expect(lock).toHaveBeenCalledWith('INBOX', { readOnly: true })
  expect(search.mock.calls).toEqual(senders.map(from => [{ since, from }, { uid: true }]))
  expect(fetch.mock.calls).toEqual([[[2, 3, 4], { size: true }, { uid: true }],
    [[3], { source: { maxLength: 200 * 1024 } }, { uid: true }]])
  expect(result.messages.map(m => [m.uid, m.raw.length])).toEqual([[2, 0], [3, eml().length], [4, 0]])
  expect(release).toHaveBeenCalledOnce()
  expect(logout).toHaveBeenCalledOnce()
  connect.mockRejectedValueOnce({ authenticationFailed: true })
  await expect(gmail({ user: setup.user, pass: 'abcd'.repeat(4) }, since, senders, undefined,
    new AbortController().signal)).rejects.toMatchObject({ authenticationFailed: true })
  expect(logout).toHaveBeenCalledTimes(2)
})
