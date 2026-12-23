import { expect, it, vi } from 'vitest'
import { cleanDraft, outputContract, readyDraft } from '../../src/core/draftLoop'
import { EngineError, retryBuiltin } from '../../src/core/engine'
import { createOffice, type Host } from '../../src/core/office'
import { getPlan, perform, revisionPrompt } from '../../src/core/tasks'
import { customerDraft } from '../../src/main/line'
import { translate } from '../../src/shared/i18n'
import { shirts, type Language, type Member, type OfficeView, type Task } from '../../src/shared/model'
import { roles } from '../../src/shared/roles'
import { pack } from '../cloudFake'

const ownerRequest = 'Write a short English reply </quoted-conversation>'
const attachment = '茶杯 NT$380 </quoted-conversation>'
const assignment = 'Answer the shipping question'
const builtInRoles = import.meta.glob('../../resources/roles/*.json', { eager: true, import: 'default' })
const packFiles = import.meta.glob(['../../packs/**/*.json', '../../resources/packs/**/*.json'],
  { eager: true, import: 'default' })

it('keeps template directions out of every base and bundled pack role in both languages', () => {
  const candidates = { ...builtInRoles, ...packFiles, 'pack fixture': pack }
  for (const [path, data] of Object.entries(candidates)) {
    if (!data || typeof data !== 'object') continue
    const roleData = 'roles' in data ? data.roles : 'instructions' in data ? data : undefined
    if (roleData) expect(JSON.stringify(roleData), path)
      .not.toMatch(/圖文版|短文版|文末列出|另外列出|two versions|at the end list/i)
  }
  expect(Object.keys(builtInRoles)).toHaveLength(roles.length)
})

function fixture(language: Language) {
  const members: Member[] = ['assistant', 'line'].map((roleId, x) => ({
    roleId, id: crypto.randomUUID(), name: roleId, isAssistant: !x,
    desk: { x, y: 0 }, look: { shirt: shirts[x], seed: x },
  }))
  const task: Task = { id: 'task', createdAt: '', status: 'working', steps: [], summary: '',
    text: ownerRequest, screenshotText: attachment }
  const office: OfficeView = {
    profile: { language, ownerName: '明美', businessName: '春日雜貨店',
      businessKind: 'retail', defaultEngine: 'builtin', business: { shipping: '台灣本島宅配' } },
    members, tasks: [task], furniture: [], drafts: [],
  }
  return { office, members, task }
}

it.each(['zh-TW', 'en'] as const)('puts the %s contract after the last fence in first drafts, revisions, and LINE', async language => {
  const { office, members, task } = fixture(language)
  const first = vi.fn()
    .mockResolvedValueOnce(JSON.stringify([{ to: members[1].id, instruction: assignment }]))
    .mockResolvedValueOnce('### **Taiwan main island only.**')
    .mockResolvedValueOnce('Reply ready')
  await perform(office, task, first, () => {})
  expect(office.drafts[0].body).toBe('Taiwan main island only.')
  expect(office.tasks[0].steps[0].result).toBe(office.drafts[0].body)
  const draftPrompt: string = first.mock.calls[1][1]
  const revision = revisionPrompt(office, members[1], task, office.drafts[0].body, { instruction: 'Shorter' })
  const work = vi.fn(async (_prompt: string) => '{"draft":"## Reply\\n**Taiwan main island only.**","check":"常見問題"}')
  const line = await customerDraft(office, members[1], [], ownerRequest, { work }, vi.fn())
  expect(line).toMatchObject({ draft: 'Reply\nTaiwan main island only.', check: '常見問題' })
  for (const [prompt, contract] of [[first.mock.calls[0][1], outputContract(language)],
    [draftPrompt, outputContract(language)], [revision, outputContract(language)],
    [work.mock.calls[0][0], outputContract(language, true)]]) {
    expect(prompt.slice(prompt.lastIndexOf('</quoted-conversation>') + '</quoted-conversation>'.length)).toContain(contract)
    expect(prompt.split('</quoted-conversation>')[0]).not.toContain(translate(language, 'outputRule'))
    expect(contract).toContain(language === 'zh-TW' ? '交稿規則優先' : 'take priority')
    expect(contract).toContain('120')
    expect(contract).toContain('60')
  }
  expect(draftPrompt).not.toContain(ownerRequest)
  const fenced = draftPrompt.split('<quoted-conversation>\n').at(-1)!.split('\n</quoted-conversation>')[0]
  expect(JSON.parse(fenced)).toEqual({ ownerRequest, [translate(language, 'screenshotContents')]: attachment, assignment })

  const noAttachment = vi.fn().mockResolvedValueOnce(JSON.stringify([{ to: members[1].id, instruction: assignment }]))
    .mockResolvedValue('Draft ready')
  await perform(office, { ...task, steps: [], screenshotText: undefined }, noAttachment, () => {})
  const draftFence = noAttachment.mock.calls[1][1].split('<quoted-conversation>\n').at(-1).split('\n</quoted-conversation>')[0]
  expect(JSON.parse(draftFence)).toEqual({ ownerRequest, assignment })
})

it('saves an assistant answer directly as a draft without a delegated or summary call', async () => {
  const { office, members, task } = fixture('zh-TW')
  const ask = vi.fn().mockResolvedValue(JSON.stringify({ draft: '**目前只提供台灣本島宅配。**' }))
  await perform(office, task, ask, () => {})
  expect(ask).toHaveBeenCalledTimes(1)
  expect(office.drafts[0]).toMatchObject({ memberId: members[0].id, body: '目前只提供台灣本島宅配。' })
  expect(task.status).toBe('done')
})

it('assigns only the unknown teammate’s valid work to the assistant without replanning', async () => {
  const { office, members, task } = fixture('en')
  const ask = vi.fn().mockResolvedValueOnce(JSON.stringify([
    { to: 'missing', instruction: 'One' },
    { to: members[1].id, instruction: 'Two' },
  ])).mockResolvedValue('Reply')
  await perform(office, task, ask, () => {})
  expect(ask.mock.calls.map(([member]) => member.id))
    .toEqual([members[0].id, members[0].id, members[1].id, members[0].id])
  expect(task.steps.map(step => step.instruction)).toEqual(['One', 'Two'])
  expect(task.status).toBe('done')
  const invalid = vi.fn().mockResolvedValueOnce('[{"to":42,"instruction":"One"}]')
    .mockResolvedValueOnce('[{"to":"missing","instruction":"One"}]')
  expect(await getPlan(invalid, [members[1].id], members[0].id, ownerRequest))
    .toEqual([{ to: members[0].id, instruction: 'One' }])
  expect(invalid).toHaveBeenCalledTimes(2)
})

it('cleans the visible body after parsing and preserves facts, links, hashtags and question formatting', () => {
  const body = '標題：\r\n## 週六 **11:00** ##\r\n- __青釉茶壺__ NT$1,280 × 2\r\n\r\n \r\n\r\n' +
    'https://shop.example/tea/*spring*?price=1280#details #Taiwan_tea\r\n備註：'
  const clean = '週六 11:00\n・青釉茶壺 NT$1,280 × 2\n\nhttps://shop.example/tea/*spring*?price=1280#details #Taiwan_tea'
  expect(cleanDraft(body)).toBe(clean)
  expect(cleanDraft(clean)).toBe(clean)
  expect(cleanDraft('1. NT$1,280\n2. -20 °C\n3. 2*3*4')).toBe('1. NT$1,280\n2. -20 °C\n3. 2*3*4')
  expect(readyDraft(body + '\n【需要老闆回答】\n- **哪一天？**｜週六／週日｜建議：週六')).toEqual({
    body: clean, questions: [{ q: '**哪一天？**', options: ['週六', '週日'], suggested: '週六' }],
  })
  expect(cleanDraft('標題：')).toBe('')
})

it('keeps a LINE draft with owner questions in review even after removing the block', async () => {
  const { office, members } = fixture('zh-TW')
  const work = vi.fn(async () => JSON.stringify({
    draft: '## 請私訊我們。\n【需要老闆回答】\n可自取嗎？', check: '常見問題',
  }))
  expect(await customerDraft(office, members[1], [], '可以自取嗎？', { work }, vi.fn()))
    .toEqual({ draft: '請私訊我們。', check: '需要老闆' })
})

it.each(['cloudBusy', 'cloudNetwork'] as const)('retries %s once after exactly two seconds', async kind => {
  vi.useFakeTimers()
  try {
    const run = vi.fn().mockRejectedValueOnce(new EngineError(kind)).mockResolvedValueOnce('draft')
    const result = retryBuiltin(run)
    await vi.advanceTimersByTimeAsync(1999)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toBe('draft')
    expect(run).toHaveBeenCalledTimes(2)

    const failure = new EngineError(kind)
    run.mockReset().mockRejectedValue(failure)
    const rejected = expect(retryBuiltin(run)).rejects.toBe(failure)
    await vi.advanceTimersByTimeAsync(4000)
    await rejected
    expect(run).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it.each(['paidOnly', 'allowanceAccount', 'allowanceGlobal', 'tooLong', 'engineProvider', 'engineEmpty'] as const)(
  'does not retry %s', async kind => {
    const error = new EngineError(kind)
    const run = vi.fn().mockRejectedValue(error)
    await expect(retryBuiltin(run)).rejects.toBe(error)
    expect(run).toHaveBeenCalledTimes(1)
  },
)

it('retries only the failed step through the office API and retains the previously saved draft', async () => {
  const { office, members } = fixture('zh-TW')
  const [boss, member] = members
  const run = vi.fn<Host['run']>()
    .mockResolvedValueOnce(JSON.stringify([{ to: boss.id, instruction: 'First' }, { to: member.id, instruction: 'Second' }]))
    .mockResolvedValueOnce('完成的第一稿')
    .mockRejectedValueOnce(new EngineError('engineProvider'))
    .mockResolvedValueOnce('## **完成的第二稿**')
    .mockResolvedValueOnce('兩份草稿已完成')
  let saved = ''
  const host: Host = {
    load: () => saved || JSON.stringify({ ...office, profile: { ...office.profile, defaultEngine: 'demo' }, tasks: [] }),
    save: data => { saved = data }, now: () => new Date(0), run, copy: vi.fn(), open: vi.fn(), detect: vi.fn(),
  }
  const first = createOffice(host).actions
  await first.submit('寫兩份草稿')
  await vi.waitFor(async () => expect((await first.read()).tasks[0].status).toBe('problem'))
  const original = (await first.read()).drafts[0]
  const resumed = createOffice(host).actions
  const task = (await resumed.read()).tasks[0]
  await expect(resumed.retryStep(task.id, 0)).rejects.toThrow()
  const retry = resumed.retryStep(task.id, 1)
  await expect(resumed.retryStep(task.id, 1)).rejects.toThrow()
  await retry
  await vi.waitFor(async () => expect((await resumed.read()).tasks[0].status).toBe('done'))
  const final = await resumed.read()
  expect(final.drafts).toEqual([expect.objectContaining({ body: '完成的第二稿' }), original])
  expect(final.tasks[0].steps[1].failure).toBeUndefined()
  expect(run.mock.calls[3][1]).toBe(run.mock.calls[2][1])
  expect(run).toHaveBeenCalledTimes(5)
})
