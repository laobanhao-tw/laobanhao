import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cloudClient } from '../../src/main/cloud'
import { allowedHelpPage, runEngine } from '../../src/main/engines'
import { packStore, validatePack, validTemplate } from '../../src/main/packs'
import { role, suggested } from '../../src/shared/roles'
import { cloudUrl, siteUrl } from '../../src/shared/cloud'
import { helpPages } from '../../src/shared/model'
import templates from '../../resources/templates.json'

const base = 'https://cloud.example'
const token = 'hbt_' + 'a'.repeat(43)
const account = { reading: true, freeLeftToday: 4, freeDailyLimit: 5, points: 6, packs: [] }
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: vi.fn((value: string) => Buffer.from(value.split('').reverse().join(''))),
  decryptString: vi.fn((buf: Buffer) => buf.toString().split('').reverse().join('')),
}
let root: string
beforeEach(() => {
  mkdirSync('.cache', { recursive: true })
  root = mkdtempSync(resolve('.cache', 'cloud-unit-'))
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})
function mock() {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ token, ...account }, { status: 201 }))
  return { request, client: cloudClient(base, root, storage, request) }
}

it('creates one account on demand, encrypts its token and reopens without leaking it into account data', async () => {
  const { client, request } = mock()
  expect(request).not.toHaveBeenCalled()
  expect(await Promise.all([client.account(), client.account()])).toEqual([account, account])
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith(base + '/api/accounts', expect.objectContaining({
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
  }))
  expect(storage.encryptString).toHaveBeenCalledWith(token)
  const saved = readFileSync(resolve(root, 'cloud.bin'))
  expect(saved.includes(token)).toBe(false)
  request.mockResolvedValueOnce(Response.json(account))
  expect(await cloudClient(base, root, storage, request).account()).toEqual(account)
  expect(storage.decryptString).toHaveBeenCalledWith(saved)
  expect(request).toHaveBeenLastCalledWith(base + '/api/account', expect.objectContaining({
    method: 'GET', headers: { Authorization: 'Bearer ' + token },
  }))
})

it('requires encryption before creating an account', async () => {
  const request = vi.fn<typeof fetch>()
  const client = cloudClient(base, root, { ...storage, isEncryptionAvailable: () => false }, request)
  await expect(client.account()).rejects.toMatchObject({ kind: 'engineProvider' })
  expect(request).not.toHaveBeenCalled()
})

it.each([false, true])('sends a built-in job with usePoints=%s and a 60 second timeout', async usePoints => {
  const { client, request } = mock()
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  request.mockResolvedValueOnce(Response.json({ ...account, text: ' draft ', charged: usePoints ? 'point' : 'free' }))
  const prompt = 'Help me write a note'
  expect(await runEngine('builtin', { prompt, cwd: '', key: () => '', demo: () => '',
    builtin: () => client.work(prompt, usePoints) })).toBe('draft')
  expect(timeout).toHaveBeenLastCalledWith(60000)
  expect(request).toHaveBeenLastCalledWith(base + '/api/work', {
    method: 'POST', redirect: 'error', signal: expect.any(AbortSignal),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, usePoints }),
  })
})

it.each([true, false])('replaces a rejected token once, retry succeeds=%s', async succeeds => {
  const { client, request } = mock()
  const next = 'hbt_' + 'b'.repeat(43)
  const rejected = () => Response.json({ error: 'bad_token' }, { status: 401 })
  request.mockResolvedValueOnce(rejected())
    .mockResolvedValueOnce(Response.json({ ...account, token: next }, { status: 201 }))
    .mockResolvedValueOnce(succeeds ? Response.json({ ...account, charged: 'free', text: 'ok' }) : rejected())
  if (succeeds) await expect(client.work('write')).resolves.toBe('ok')
  else await expect(client.work('write')).rejects.toMatchObject({ kind: 'engineProvider' })
  expect(request).toHaveBeenCalledTimes(4)
  expect(request.mock.calls[3][1]?.headers).toMatchObject({ Authorization: 'Bearer ' + next })
  expect(client.hasAccount()).toBe(succeeds)
})

it.each([
  [402, 'no_allowance', 'account', 'allowanceAccount'],
  [402, 'no_allowance', 'global', 'allowanceGlobal'],
  [503, 'busy', '', 'cloudBusy'],
  [429, 'slow_down', '', 'cloudBusy'],
  [413, 'too_long', '', 'tooLong'],
  [400, 'bad_request', '', 'engineProvider'],
  [200, '', '', 'engineEmpty'],
] as const)('maps work error %s %s %s', async (status, error, reason, kind) => {
  const { client, request } = mock()
  request.mockResolvedValueOnce(Response.json({ error, reason }, { status }))
  await expect(client.work('draft')).rejects.toMatchObject({ kind })
})

it('handles account throttling, timeout, offline and oversized input', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ error: 'slow_down' }, { status: 429 }))
    .mockRejectedValueOnce(new DOMException('', 'TimeoutError')).mockRejectedValueOnce(new Error('offline'))
  const client = cloudClient(base, root, storage, request)
  await expect(client.account()).rejects.toMatchObject({ kind: 'accountSlow' })
  await expect(client.work('draft')).rejects.toMatchObject({ kind: 'cloudBusy' })
  await expect(client.work('draft')).rejects.toMatchObject({ kind: 'cloudNetwork' })
  await expect(client.work('a'.repeat(24001))).rejects.toMatchObject({ kind: 'tooLong' })
  expect(request).toHaveBeenCalledTimes(3)
})

it('distinguishes account creation throttling from work throttling', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ error: 'slow_down' }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ error: 'slow_down' }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({ token, ...account }, { status: 201 }))
    .mockResolvedValueOnce(Response.json({ error: 'slow_down' }, { status: 429 }))
  const client = cloudClient(base, root, storage, request)
  await expect(client.account()).rejects.toMatchObject({ kind: 'accountSlow' })
  // Work that first has to open an account reports the account limit, the real cause.
  await expect(client.work('draft')).rejects.toMatchObject({ kind: 'accountSlow' })
  await expect(client.work('draft')).rejects.toMatchObject({ kind: 'cloudBusy' })
})

it('redeems a code, reads the updated balance and distinguishes bad codes from rate limits', async () => {
  const { client, request } = mock()
  const updated = { ...account, points: 18 }
  request.mockResolvedValueOnce(Response.json(updated))
    .mockResolvedValueOnce(Response.json({ error: 'bad_code' }, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ error: 'slow_down' }, { status: 429 }))
  const code = 'hb-abcde-12345-fghjk'
  expect(await client.redeem(code)).toEqual(updated)
  expect(request).toHaveBeenLastCalledWith(base + '/api/redeem', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ code }), headers: expect.objectContaining({ Authorization: 'Bearer ' + token }),
  }))
  await expect(client.redeem(code)).rejects.toMatchObject({ kind: 'badCode' })
  await expect(client.redeem(code)).rejects.toMatchObject({ kind: 'redeemSlow' })
})

it('defaults to the live HTTPS origin and allows only HTTPS or HTTP on the two local hosts', async () => {
  expect(new URL(cloudUrl).origin).toBe('https://laobanhao.pages.dev')
  expect(new URL(siteUrl).origin).toBe(new URL(cloudUrl).origin)
  for (const url of [siteUrl + '/pricing/', ...Object.values(helpPages)])
    expect(allowedHelpPage(url, siteUrl)).toBe(true)
  for (const url of ['http://cloud.example', 'http://localhost.evil', 'http://127.0.0.2', 'file:///tmp']) {
    const request = vi.fn<typeof fetch>()
    await expect(cloudClient(url, root, storage, request).account()).rejects.toThrow()
    expect(request).not.toHaveBeenCalled()
  }
  for (const host of ['localhost', '127.0.0.1']) {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ token, ...account }))
    expect(await cloudClient('http://' + host + ':8524', root, storage, request).account()).toEqual(account)
  }
})

it('extends help links to exactly the configured site origin', () => {
  const site = 'https://shop.example'
  expect(allowedHelpPage(site + '/pricing/', site)).toBe(true)
  expect(allowedHelpPage(site + '/pricing/')).toBe(false)
  for (const url of ['https://evil.example', 'https://shop.example.evil', 'https://shop.example@evil.example',
    'https://sub.shop.example', 'http://shop.example', 'https://shop.example:8443', 'javascript:alert(1)',
    'file:///tmp', 'blob:https://shop.example/id', 'invalid'])
    expect(allowedHelpPage(url, site)).toBe(false)
})

const name = { en: 'Corner shop', 'zh-TW': '巷口小店' }
const member = { ...role('admin'), id: 'corner-shop-helper' }
const pack = { id: 'corner-shop', version: 1, name, summary: name, roles: [member], templates: [templates[0]],
  businessKind: 'retail', suggested: [member.id] }
it('validates six distinct bilingual free jobs and accepts complete packs', () => {
  expect(templates).toHaveLength(6)
  expect(new Set(templates.map(t => t.id)).size).toBe(6)
  expect(templates.every(validTemplate)).toBe(true)
  expect(validatePack(pack)).toEqual(pack)
  expect(validatePack({ ...pack, templates: [] }).templates).toEqual([])
  expect(role(member.id, [pack])).toEqual(member)
})
it.each(['marketing', 'creator', 'productdesign', 'webbrand'] as const)(
  'accepts a %s pack with its built-in starter team', businessKind => {
    const candidate = { ...pack, businessKind, suggested: suggested[businessKind] }
    expect(validatePack(candidate)).toEqual(candidate)
  },
)
it('rejects collisions even for a role with a correct prefix', () => {
  expect(() => validatePack(pack, [member])).toThrow()
  expect(() => validatePack({ ...pack, roles: [role('assistant')] })).toThrow()
})
it.each([
  { id: '../test' }, { id: 'ab' }, { id: 'a'.repeat(41) }, { id: 'no--double' }, { version: 0 }, { version: 1.1 },
  { roles: [] }, { roles: Array(31).fill(member) }, { roles: [member, member] }, { templates: Array(61).fill(templates[0]) },
  { roles: [{ ...member, id: 'different-role' }] }, { summary: { en: 'x' } }, { name: { ...name, en: ' ' } },
  { roles: [{ ...member, does: [{ en: 'x' }] }] }, { templates: [{ ...templates[0], prompt: { en: 'x' } }] },
  { roles: [{ ...member, instructions: { ...name, en: 'x'.repeat(4001) } }] },
  { templates: [{ ...templates[0], title: { ...name, en: 'x'.repeat(4001) } }] },
  { suggested: ['assistant'] }, { businessKind: 123 },
])('rejects invalid pack %#', patch => {
  expect(() => validatePack({ ...pack, ...patch })).toThrow()
})

it('downloads only newer owned versions and keeps the last good copy across failures', async () => {
  const store = packStore(root)
  const download = vi.fn(async () => pack)
  await store.sync([pack], download)
  expect(store.failed).toBe(false)
  expect(existsSync(resolve(root, 'packs', pack.id + '.json'))).toBe(true)
  const reopened = packStore(root)
  await reopened.sync([pack], download)
  expect(download).toHaveBeenCalledTimes(1)
  for (const data of [{ ...pack, id: 'wrong-id' }, { ...pack, roles: [] }, pack]) {
    await reopened.sync([{ ...pack, version: 2 }], async () => data)
    expect(reopened.failed).toBe(true)
    expect(reopened.packs).toEqual([pack])
  }
  const { client, request } = mock()
  for (const [status, error] of [[403, 'not_owned'], [404, 'no_pack']] as const) {
    request.mockResolvedValueOnce(Response.json({ error }, { status }))
    await reopened.sync([{ ...pack, version: 2 }], client.pack)
    expect(reopened.failed).toBe(true)
    expect(reopened.packs).toEqual([pack])
  }
  await reopened.sync([{ ...pack, id: '../bad' }], download)
  expect(reopened.failed).toBe(true)
  expect(download).toHaveBeenCalledTimes(1)
  await reopened.sync([], download)
  expect(reopened.packs).toEqual([])
})

it.each([['office', 'operations'], ['shop', 'commerce'], ['social', 'support']])(
  'loads a legacy %s pack role in %s', (legacy, current) => {
    const loaded = validatePack({ ...pack, roles: [{ ...member, department: legacy }] })
    expect(loaded.roles[0].department).toBe(current)
  },
)
it('reads seat grants from account creation, refresh, work and redemption', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ token, ...account, seats: 4 }))
    .mockResolvedValueOnce(Response.json({ ...account, seats: 5 }))
    .mockResolvedValueOnce(Response.json({ ...account, text: 'ok', seats: 6 }))
    .mockResolvedValueOnce(Response.json({ ...account, seats: 7 }))
    .mockResolvedValueOnce(Response.json({ ...account, seats: '12' }))
  const client = cloudClient(base, root, storage, request)
  expect(client.seats).toBeUndefined()
  expect((await client.account()).seats).toBe(4)
  expect(client.seats).toBe(4)
  expect((await client.account()).seats).toBe(5)
  await client.work('draft')
  expect(client.seats).toBe(6)
  expect((await client.redeem('code')).seats).toBe(7)
  expect(client.seats).toBe(7)
  expect((await client.account()).seats).toBeUndefined()
  expect(client.seats).toBeUndefined()
})

it('uses only relay dates, ignores small differences and invalid dates, and caps skew at one day', async () => {
  const { client, request } = mock()
  const now = Date.UTC(2026, 11, 23)
  vi.spyOn(Date, 'now').mockReturnValue(now)
  const date = (seconds: number) => new Date(now + seconds * 1000).toUTCString()
  for (const [value, expected] of [[date(1), 0], [date(2), 2000], [date(-90000), -86400000],
    [date(90000), 86400000], ['invalid', 86400000], [undefined, 86400000]] as const) {
    request.mockResolvedValueOnce(new Response(null, { status: 204, headers: value ? { Date: value } : undefined }))
    await client.relay('events/ack', {})
    expect(client.relayOffset).toBe(expected)
  }
  request.mockResolvedValueOnce(Response.json(account, { headers: { Date: date(-120) } }))
  await client.account()
  expect(client.relayOffset).toBe(86400000)
})
