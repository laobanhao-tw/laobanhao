import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { backupBytes, parseBackup, writeBackup } from '../../src/core/backup'
import { createOffice } from '../../src/core/office'
import { readBackupFile, restoreBackupFile, saveBackupFile } from '../../src/main/backup'
import { shirts, type Office } from '../../src/shared/model'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })))
function directory() {
  const root = mkdtempSync(join(tmpdir(), 'laobanhao-backup-test-'))
  roots.push(root)
  return root
}
const at = Date.parse('2027-01-01T09:00:00+08:00')
async function fixture(name = '原來的店') {
  let json: string | null = null
  const office = createOffice({
    now: () => new Date(at), load: () => json, save: value => { json = value },
    run: async () => '', copy: () => {}, open: async () => {},
    detect: async () => ({ demo: true, deepseek: false, claude: false, chatgpt: false, antigravity: false }),
  })
  await office.actions.setup({
    businessName: name, businessKind: 'retail', ownerName: '明美', language: 'zh-TW', defaultEngine: 'demo',
    business: { hours: '週六有開', payment: 'fixture-payment-details' },
  }, [
    { roleId: 'assistant', name: '小禾', look: { shirt: shirts[0], seed: 1 } },
    { roleId: 'line', name: '小樹', look: { shirt: shirts[1], seed: 2 } },
  ])
  return office
}

it('exports business data and strips every private integration field even from a populated office view', async () => {
  const office = await fixture()
  const [boss, line] = office.snapshot().members
  await office.actions.remember(line.id, '回覆簡潔')
  await office.actions.shop({ type: 'document', input: { title: '價目表', text: '茶杯 500 元' } })
  await office.actions.shop({ type: 'todo', input: { text: '補貨', due: '2027-01-01' } })
  const fixtures = {
    channelSecret: 'fixture-channel-secret', secret: 'fixture-line-secret', channelKey: 'fixture-channel-key',
    accessToken: 'fixture-line-access-token', lineKeys: 'fixture-line-keys', mailboxAppPassword: 'fixture-mailbox-app-password',
    bankAccount: 'fixture-bank-account', bankAddress: 'fixture-bank-address', bankDeposits: 'fixture-bank-deposits',
    payments: 'fixture-payment-ledger', aiEngineKey: 'fixture-ai-engine-key', deepseekKey: 'fixture-deepseek-key',
    cloudToken: 'fixture-cloud-account-token', redeemCode: 'fixture-redeem-code', customerMessage: 'fixture-customer-line-message',
  }
  const data = Object.assign(office.snapshot(), fixtures)
  Object.assign(data.profile!, { token: fixtures.cloudToken, keys: { deepseek: fixtures.deepseekKey } })
  Object.assign(data.members[0].look, { token: fixtures.accessToken })
  Object.assign(data, { dutyOwners: { line: line.id, payments: boss.id },
    usage: [{ day: '2027-01-01', memberId: line.id, count: 12 }],
    line: { items: [{ message: fixtures.customerMessage }], keys: fixtures.lineKeys },
    finance: { bank: fixtures.bankAddress, entries: [fixtures.payments] },
    mail: { pass: fixtures.mailboxAppPassword }, cloud: { points: 27, account: { token: fixtures.cloudToken } },
  })
  const task = { id: 'task', text: '整理庫存', createdAt: new Date(at).toISOString(), status: 'done', steps: [], summary: '已整理' } as const
  data.tasks = [{ ...task, steps: [] }]
  data.drafts.push({ id: 'draft', memberId: line.id, taskId: task.id, title: '通知', body: '茶杯已到', status: 'new' })
  data.drafts.push({ id: 'receipt', memberId: line.id, taskId: '', title: '款項', body: fixtures.payments, status: 'new' })
  data.shop!.schedules = [{ id: 'schedule', memberId: line.id, minute: 540, text: '檢查庫存', when: { kind: 'daily' }, since: at }]
  const json = writeBackup(data)
  for (const [field, privateValue] of Object.entries(fixtures)) {
    expect(json).not.toContain(JSON.stringify(field))
    expect(json).not.toContain(privateValue)
  }
  expect(json).not.toMatch(/fixture-payment-details|"dutyOwners"|"usage"|"points"|"token"|"mail"|"finance"/)
  expect(JSON.parse(json)).toMatchObject({ version: 1, office: {
    profile: { business: { hours: '週六有開' } },
    members: [{ desk: boss.desk }, { memory: ['回覆簡潔'] }],
    tasks: [task], drafts: [{ body: '茶杯已到' }],
    shop: { documents: [{ title: '價目表' }], todos: [{ text: '補貨' }], schedules: [{ text: '檢查庫存' }] },
  } })
})

it('uses saved-office validators, drops unknown nested fields and rejects a newer version', async () => {
  const office = await fixture()
  const valid = writeBackup(office.snapshot())
  const { office: data } = JSON.parse(valid)
  data.profile.business.notes = [{ q: '假日？', a: '有開', at: new Date(at).toISOString(), extra: 'discard' }]
  data.profile.unknown = 'discard'
  data.members[0].look.unknown = 'discard'
  data.furniture[0].desk.unknown = 'discard'
  expect(JSON.stringify(parseBackup(JSON.stringify({ version: 1, office: data }), office.loadOffice))).not.toContain('discard')
  expect(() => parseBackup(JSON.stringify({ version: 2, office: data }), office.loadOffice)).toThrow('backupVersion')
  for (const corrupt of [
    (copy: Office) => { copy.profile!.language = 'xx' as 'en' },
    (copy: Office) => { copy.members[0].desk.x = 1e10 },
    (copy: Office) => { copy.members[0].look.seed = NaN },
    (copy: Office) => { copy.profile!.business!.hours = 'x'.repeat(301) },
    (copy: Office) => { copy.members[0].model = '--invalid' },
    (copy: Office) => { copy.shop = { todos: [{ id: 't', text: '清單', due: '2027-02-29' }] } },
    (copy: Office) => { copy.shop = { documents: [{ id: 'd', title: '清單', text: 'x'.repeat(4001), editedAt: at }] } },
    (copy: Office) => { copy.shop = { schedules: [{ id: 's', memberId: 'unknown', text: '清單', minute: 540, when: { kind: 'daily' }, since: at }] } },
  ]) {
    const copy = structuredClone(data) as Office
    corrupt(copy)
    expect(() => parseBackup(JSON.stringify({ version: 1, office: copy }), office.loadOffice)).toThrow('backupInvalid')
  }
})

it('refuses oversized files before parsing and limits decoded JSON by bytes', async () => {
  const root = directory()
  const path = join(root, 'large.laobanhao')
  writeFileSync(path, '{}')
  truncateSync(path, backupBytes + 1)
  expect(() => readBackupFile(path)).toThrow('backupSize')
  expect(() => parseBackup('大'.repeat(Math.ceil(backupBytes / 3)), vi.fn())).toThrow('backupSize')
  expect(() => readBackupFile(root)).toThrow('backupInvalid')
})

it('writes a private automatic backup before asking for confirmation and atomically replaces only the office', async () => {
  const root = directory()
  const path = join(root, 'restore.laobanhao')
  const office = await fixture()
  const incoming = await fixture('還原的店')
  saveBackupFile(path, incoming.snapshot())
  for (const name of ['line.bin', 'mailbox.bin', 'finance.bin', 'deepseek.bin', 'cloud.bin']) writeFileSync(join(root, name), 'fixture')
  const confirm = vi.fn(async (current: Office, next: Office) => {
    expect(current.profile!.businessName).toBe('原來的店')
    expect(next.profile!.businessName).toBe('還原的店')
    const files = readdirSync(root).filter(file => file.startsWith('老闆好還原前備份-2027-01-01'))
    expect(files.length).toBeGreaterThan(0)
    const beforePath = join(root, files[0])
    if (process.platform !== 'win32') expect(statSync(beforePath).mode & 0o777).toBe(0o600)
    const before = parseBackup(readFileSync(beforePath, 'utf8'), office.loadOffice)
    expect(before.profile!.businessName).toBe('原來的店')
    return false
  })
  expect(await restoreBackupFile(path, root, office, confirm, at)).toBe('cancelled')
  expect(office.snapshot().profile!.businessName).toBe('原來的店')
  expect(await restoreBackupFile(path, root, office, async () => {
    await office.actions.saveBusiness({ hours: '已更新' })
    return true
  }, at)).toBe('backupBusy')
  expect(office.snapshot().profile!.business?.hours).toBe('已更新')
  expect(await restoreBackupFile(path, root, office, async () => true, at)).toBe('restored')
  expect(office.snapshot().profile).toMatchObject({ businessName: '還原的店', business: { hours: '週六有開' } })
  for (const name of ['line.bin', 'mailbox.bin', 'finance.bin', 'deepseek.bin', 'cloud.bin'])
    expect(readFileSync(join(root, name), 'utf8')).toBe('fixture')
})
