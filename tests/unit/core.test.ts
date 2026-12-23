import { busyJob, cloudFake, code, freeDraft, freeJob, pack, packDraft, preorder, screenshotDraft } from '../cloudFake'
import { expect, it, vi } from 'vitest'
import { createOffice, type Host } from '../../src/core/office'
import { packCache } from '../../src/core/packs'
import { shirts, type Hire, type Profile } from '../../src/shared/model'
import { browserOffice, officeKey } from '../../src/web/host'

const profile: Profile = {
  businessName: '春日雜貨店', businessKind: 'retail', ownerName: '明美', language: 'zh-TW', defaultEngine: 'demo',
}
const hire = (roleId: string): Hire => ({ roleId, name: roleId, look: { shirt: shirts[0], seed: 7 } })
const team = [hire('assistant'), hire('books')]
function fake(overrides: Partial<Host> = {}) {
  return createOffice({
    load: () => null, save: vi.fn(), now: () => new Date(0),
    copy: vi.fn(), open: vi.fn(), detect: vi.fn(),
    run: async (_, __, demo) => demo(), ...overrides,
  }).actions
}

it('sets up, enforces the seat limit and protects head room when moving desks and furniture', async () => {
  const api = fake()
  await api.setup(profile, team)
  await api.member(hire('admin'))
  await api.member(hire('marketing'))
  await expect(api.member(hire('orders'))).rejects.toThrow()
  const { members, furniture } = await api.read()
  expect(members).toHaveLength(4)
  await expect(api.move(members[0].id, { x: 1, y: 2 })).rejects.toThrow()
  await expect(api.move(furniture[0].id, { x: 1, y: 0 })).rejects.toThrow()
  await api.move(members[0].id, { x: 4, y: 3 })
  expect((await api.read()).members[0].desk).toEqual({ x: 4, y: 3 })
})

it('runs a fake job to a persisted draft using the host clock and clipboard', async () => {
  const copy = vi.fn()
  const save = vi.fn()
  const api = fake({ copy, save })
  await api.setup(profile, team)
  await api.submit('幫我記帳')
  await vi.waitFor(async () => expect((await api.read()).tasks[0].status).toBe('done'))
  const { drafts, tasks, members } = await api.read()
  expect(tasks[0].createdAt).toBe(new Date(0).toISOString())
  expect(drafts[0]).toMatchObject({ memberId: members[1].id, status: 'new' })
  await api.draft(drafts[0].id, '已確認', 'approved')
  await api.copyDraft(drafts[0].id, '已確認')
  expect(copy).toHaveBeenCalledWith('已確認')
  expect(JSON.parse(save.mock.lastCall![0]).drafts[0].status).toBe('approved')
})

it('redeems through the fake cloud and refreshes the available seats', async () => {
  const account = { reading: true, points: 8, freeLeftToday: 3, freeDailyLimit: 3, seats: 5, packs: [] }
  let seats = 3
  const redeem = vi.fn(async (_code: string) => { seats = account.seats; return account })
  const api = fake({
    cloud: { get seats() { return seats }, account: vi.fn(), hasAccount: () => false, work: vi.fn(), pack: vi.fn(), redeem },
    store: packCache({ ids: () => [], read: vi.fn(), save: vi.fn() }),
  })
  await api.setup({ ...profile, defaultEngine: 'builtin' }, team)
  expect((await api.read()).cloud?.seats).toBe(3)
  expect(await api.redeem(' code ')).toEqual(account)
  expect(redeem).toHaveBeenCalledWith('code')
  expect((await api.read()).cloud?.seats).toBe(5)
})

function memory() {
  const data = new Map<string, string>()
  return {
    data, getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
  }
}
const origin = 'https://example.test'
it('round trips one atomic phone document, rejects desktop engines and rolls back a failed write', async () => {
  const storage = memory()
  const api = browserOffice(storage, origin)
  await api.setup(profile, team)
  await expect(api.settings('en', 'claude')).rejects.toThrow()
  await expect(api.member({ ...hire('admin'), engine: 'deepseek' })).rejects.toThrow()
  await expect(api.saveKey('test')).rejects.toThrow()
  await expect(api.line({ type: 'quota' })).rejects.toThrow()
  await api.settings('en', 'builtin')
  const saved = await api.read()
  expect(saved.line).toBeUndefined()
  expect(saved.update).toBeUndefined()
  expect([...storage.data.keys()]).toEqual([officeKey])
  expect(await browserOffice(storage, origin).read()).toEqual(saved)
  storage.setItem = () => { throw Error('full') }
  await expect(api.addFurniture('plant')).rejects.toThrow()
  expect(await api.read()).toEqual(saved)
})
it.each(['{', 'null', '{}', '{"office":{"profile":{}}}'])('preserves corrupt data for explicit reset (%s)', raw => {
  const storage = memory()
  storage.setItem(officeKey, raw)
  expect(() => browserOffice(storage, origin)).toThrow()
  expect(storage.getItem(officeKey)).toBe(raw)
  storage.removeItem(officeKey)
  expect(browserOffice(storage, origin)).toBeDefined()
})

it('uses the desktop cloud mock for free and paid phone jobs, pack ownership, refunds and reopening', async () => {
  const storage = memory()
  const mock = cloudFake(() => origin)
  const api = browserOffice(storage, origin, mock.request)
  await api.setup({ ...profile, defaultEngine: 'builtin' }, team)
  expect(mock.accountsCreated).toBe(0)
  async function submit(text: string, status: 'done' | 'problem') {
    await api.submit(text)
    await vi.waitFor(async () => expect((await api.read()).tasks[0]).toMatchObject({ status }), { timeout: 3000 })
  }
  await submit(freeJob, 'done')
  const initial = await api.read()
  expect(initial.cloud?.packs).toEqual([])
  expect(initial.drafts[0].body).toBe(freeDraft)
  expect(mock.charges).toEqual(['free', 'free', 'free'])
  await api.draft(initial.drafts[0].id, freeDraft, 'approved')
  await expect(api.hireTeam(pack.id)).rejects.toThrow()
  await submit(freeJob, 'problem')
  expect((await api.read()).tasks[0].failure?.kind).toBe('allowanceAccount')
  expect(await api.redeem('wrong')).toBe('badCode')
  mock.freeLeftToday = mock.dailyLimit
  expect(await api.redeem(code)).toMatchObject({ points: 12, seats: 4 })
  expect(await api.redeem(code)).toBe('badCode')
  await api.settings('zh-TW', 'builtin', true)
  await api.hireTeam(pack.id)
  await submit(preorder.prompt['zh-TW'], 'done')
  expect((await api.read()).drafts[0].body).toBe(packDraft)
  expect(mock.charges.slice(3)).toEqual(['point', 'point', 'point'])
  await submit(busyJob, 'problem')
  expect(mock.pointRefunds).toBe(2)
  expect((await api.read()).drafts).toHaveLength(2)
  const reopened = browserOffice(storage, origin, mock.request)
  expect(await reopened.account()).toMatchObject({ points: 9, freeLeftToday: 3 })
  expect(await reopened.read()).toEqual(await api.read())
  expect(mock.accountsCreated).toBe(1)
  expect(mock.packDownloads).toEqual([1])
  expect(mock.errors).toEqual([])
})

it('migrates older desktop furniture and shirts and marks interrupted work without changing desk IDs', async () => {
  const api = fake()
  await api.setup(profile, team)
  const original = await api.read()
  original.members[0].look.shirt = '#11796e'
  const old = { ...original, furniture: undefined, tasks: [{
    id: 'stopped', text: '整理', status: 'working', summary: '', createdAt: new Date(0).toISOString(),
    steps: [{ memberId: original.members[1].id, status: 'working', instruction: '整理', result: '' }],
  }] }
  const save = vi.fn()
  const restored = await fake({ load: () => JSON.stringify(old), save }).read()
  expect(restored.members[0].look.shirt).toBe(shirts[0])
  expect(restored.members.map(m => m.id)).toEqual(original.members.map(m => m.id))
  expect(restored.furniture).toHaveLength(4)
  expect(restored.tasks[0]).toMatchObject({ status: 'problem', steps: [{ status: 'problem' }] })
  expect(JSON.parse(save.mock.lastCall![0]).tasks).toEqual(restored.tasks)
})

it('gates reading on the phone and desktop host and refreshes points, allowance and stale access', async () => {
  const mock = cloudFake(() => origin)
  const storage = memory()
  const api = browserOffice(storage, origin, mock.request)
  await api.setup(profile, team)
  const files = ['data:application/pdf;base64,JVBERi0xLjQ=']
  const images = ['data:image/jpeg;base64,/9j/']
  const denied = { error: 'paidOnly' }
  expect((await api.read()).canSee).toBe(false)
  expect(await api.see({ files })).toEqual(denied)
  expect(mock.accountsCreated).toBe(0)
  expect(await api.account()).toMatchObject({ reading: false })
  expect(await api.see({ images })).toEqual(denied)
  expect(mock.charges).toEqual([])

  mock.points = 2
  await api.account()
  expect((await api.read()).canSee).toBe(true)
  const changed = vi.fn()
  api.onChange(changed)
  expect(await api.see({ images, files })).toEqual({ text: screenshotDraft })
  expect(changed.mock.lastCall?.[0].cloud.account).toMatchObject({ points: 1, freeLeftToday: 3 })
  expect(mock.charges).toEqual(['point'])
  mock.points = 0
  expect((await api.read()).canSee).toBe(true)
  expect(await api.see({ files })).toEqual(denied)
  expect((await api.read()).canSee).toBe(false)
  expect(changed.mock.lastCall?.[0].cloud.account.points).toBe(0)
  expect(await api.redeem(code)).toMatchObject({ reading: true })
  mock.points = 0
  mock.freeLeftToday = 1
  expect(await api.account()).toMatchObject({ reading: true })
  expect(await api.see({ files })).toEqual({ text: screenshotDraft })
  expect(mock.charges).toEqual(['point', 'free'])
  expect((await api.read()).canSee).toBe(false)
  expect(await api.see({ images })).toEqual(denied)
  mock.points = 1
  await api.account()
  expect(await api.see({ images })).toEqual({ text: screenshotDraft })
  expect((await api.read()).canSee).toBe(false)
  expect(mock.charges).toEqual(['point', 'free', 'point'])
  expect(storage.getItem(officeKey)).not.toContain('base64')
  expect(mock.errors).toEqual([])
})
