import { revisionPrompt } from '../../src/core/tasks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOffice, type Host } from '../../src/core/office'
import { businessBlock, memberDocuments } from '../../src/core/business'
import { customerDraft } from '../../src/main/line'
import { occurrence, occursOn, recordReply, repliesByMember, todaySummary } from '../../src/shared/shop'
import { shirts, type Hire, type OfficeView, type Profile } from '../../src/shared/model'
import type { ScheduleInput } from '../../src/shared/shop'

const profile: Profile = {
  ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'deepseek',
}
const team: Hire[] = [
  { roleId: 'assistant', name: '小禾', look: { shirt: shirts[0], seed: 1 } },
  { roleId: 'line', name: '小樹', look: { shirt: shirts[1], seed: 2 } },
]
const fixture = () => {
  let saved: string | null = null
  const run = vi.fn<Host['run']>(async () => '{"draft":"請先確認庫存。"}')
  const host: Host = {
    load: () => saved, save: json => { saved = json }, now: () => new Date(),
    shopDesktop: true, detect: async () => ({ demo: true, deepseek: true, claude: false, antigravity: false, chatgpt: false }),
    copy: () => {}, open: async () => {}, run,
  }
  const offices: ReturnType<typeof createOffice>[] = []
  function open() {
    const office = createOffice(host)
    offices.push(office)
    office.start()
    return office
  }
  return { host, run, open, saved: () => JSON.parse(saved!), stop: () => offices.forEach(office => office.stop()) }
}
async function setup() {
  const f = fixture()
  const office = f.open()
  await office.actions.setup(profile, team)
  const [assistant, line] = office.snapshot().members
  const input: ScheduleInput = { memberId: assistant.id, minute: 9 * 60, text: '檢查庫存', when: { kind: 'daily' } }
  return { ...f, office, assistant, line, input }
}
const now = (iso: string) => vi.setSystemTime(new Date(iso))
const start = '2027-01-01T08:59:00+08:00'
afterEach(() => { vi.useRealTimers() })

describe('Taipei schedule calendar', () => {
  it('finds daily, weekly and monthly occurrences in Taipei across month and year boundaries', () => {
    const job: ScheduleInput = { memberId: 'assistant', minute: 0, text: '整理清單', when: { kind: 'daily' } }
    const beforeNewYear = Date.parse('2026-12-31T15:59:59.999Z')
    expect(occurrence(job, beforeNewYear, 1)).toBe(beforeNewYear + 1)
    expect(occurrence(job, beforeNewYear + 1, -1)).toBe(beforeNewYear + 1)
    expect(occurrence({ ...job, when: { kind: 'weekly', days: [5] } }, beforeNewYear, 1)).toBe(beforeNewYear + 1)
    const monthly: ScheduleInput = { ...job, when: { kind: 'monthly', day: 28 } }
    expect(new Date(occurrence(monthly, Date.parse('2027-02-01T00:00:00+08:00'), -1)).toISOString())
      .toBe('2027-01-27T16:00:00.000Z')
    expect(new Date(occurrence(monthly, Date.parse('2027-02-28T23:59:00+08:00'), 1)).toISOString())
      .toBe('2027-03-27T16:00:00.000Z')
    expect(occursOn(monthly, '2028-02-29')).toBe(false)
  })

  it('offers one catch-up per job on restart without running missed jobs in a burst', async () => {
    vi.useFakeTimers()
    now(start)
    const f = await setup()
    await f.office.actions.shop({ type: 'schedule', input: f.input })
    await f.office.actions.shop({ type: 'schedule', input: { ...f.input, text: '寫交接事項' } })
    f.stop()
    now('2027-01-06T08:58:00+08:00')
    const next = f.open()
    expect(f.run).not.toHaveBeenCalled()
    const jobs = next.snapshot().shop!.schedules!
    expect(jobs.filter(job => job.missed)).toHaveLength(2)
    await next.actions.shop({ type: 'runMissed', id: jobs[0].id })
    await vi.advanceTimersByTimeAsync(0)
    expect(next.snapshot().tasks).toMatchObject([{ scheduleId: jobs[0].id, status: 'done' }])
    expect(next.snapshot().drafts).toHaveLength(1)
    await expect(next.actions.shop({ type: 'runMissed', id: jobs[0].id })).rejects.toThrow()
    await next.actions.shop({ type: 'skipMissed' })
    expect(next.snapshot().shop!.schedules!.some(job => job.missed)).toBe(false)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(next.snapshot().tasks.filter(task => task.scheduleId === jobs[0].id)).toHaveLength(1)
    expect(next.snapshot().tasks.filter(task => task.scheduleId === jobs[1].id)).toHaveLength(1)
    f.stop()
  })

  it('claims work durably before starting, refuses a duplicate after a crash, and retries a failed claim write', async () => {
    vi.useFakeTimers()
    now(start)
    const f = await setup()
    await f.office.actions.shop({ type: 'schedule', input: f.input })
    const write = f.host.save
    f.host.save = () => { throw Error('Storage full') }
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.run).not.toHaveBeenCalled()
    expect(f.saved().tasks).toHaveLength(0)
    f.host.save = write
    f.run.mockImplementationOnce(() => {
      const saved = f.saved()
      expect(saved.shop.schedules[0]).toMatchObject({ lastRun: '2027-01-01', pendingTask: saved.tasks[0].id })
      expect(saved.tasks[0].status).toBe('working')
      return new Promise(() => {})
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.run).toHaveBeenCalledTimes(1)
    f.stop()
    now('2027-01-01T10:30:00+08:00')
    const restored = f.open()
    expect(restored.snapshot().tasks[0]).toMatchObject({ interrupted: true })
    expect(restored.snapshot().shop!.schedules![0]).toMatchObject({ failures: 1 })
    expect(restored.snapshot().shop!.schedules![0].missed).toBeUndefined()
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(f.run).toHaveBeenCalledTimes(1)
    f.stop()
  })

  it('auto-pauses after three failed days and resets the streak when resumed', async () => {
    vi.useFakeTimers()
    now(start)
    const f = await setup()
    f.run.mockRejectedValue(Error('No service'))
    await f.office.actions.shop({ type: 'schedule', input: f.input })
    await vi.advanceTimersByTimeAsync(60_000 + 3 * 86_400_000)
    expect(f.run).toHaveBeenCalledTimes(3)
    const [job] = f.office.snapshot().shop!.schedules!
    expect(job).toMatchObject({ paused: true, failures: 3, lastRun: '2027-01-03' })
    await f.office.actions.shop({ type: 'pauseSchedule', id: job.id, paused: false })
    expect(f.office.snapshot().shop!.schedules![0]).toMatchObject({ paused: false, failures: 0 })
    f.stop()
  })

  it('limits schedules and rejects invalid weekdays, date numbers and time steps', async () => {
    vi.useFakeTimers()
    now(start)
    const f = await setup()
    for (const input of [{ ...f.input, minute: 1 }, { ...f.input, when: { kind: 'monthly', day: 29 } } as const,
      { ...f.input, when: { kind: 'weekly', days: [] } } as ScheduleInput])
      await expect(f.office.actions.shop({ type: 'schedule', input })).rejects.toThrow()
    for (let i = 0; i < 10; i++) await f.office.actions.shop({ type: 'schedule', input: f.input })
    await expect(f.office.actions.shop({ type: 'schedule', input: f.input })).rejects.toThrow()
    f.stop()
  })
})

it('links a to-do to its normal task, completes it on approval, and enforces 200 open items', async () => {
  vi.useFakeTimers()
  now(start)
  const f = await setup()
  const { actions } = f.office
  const input = { text: '確認包裝', memberId: f.line.id, due: '2027-01-01' }
  await expect(actions.shop({ type: 'todo', input: { ...input, due: '2027-02-30' } })).rejects.toThrow()
  for (let i = 0; i < 200; i++) await actions.shop({ type: 'todo', input })
  await expect(actions.shop({ type: 'todo', input })).rejects.toThrow()
  const id = f.office.snapshot().shop!.todos![0].id
  await actions.shop({ type: 'assignTodo', id })
  await vi.advanceTimersByTimeAsync(0)
  let data = f.office.snapshot()
  expect(data.shop!.todos![0]).toMatchObject({ taskId: data.tasks[0].id })
  expect(data.tasks[0].directTo).toBe(f.line.id)
  await expect(actions.shop({ type: 'assignTodo', id })).rejects.toThrow()
  await actions.draft(data.drafts[0].id, data.drafts[0].body, 'approved')
  data = f.office.snapshot()
  expect(data.shop!.todos![0].done).toBe(true)
  await actions.shop({ type: 'todo', input })
  await expect(actions.shop({ type: 'checkTodo', id, done: false })).rejects.toThrow()
  f.stop()
})

it('summarizes only configured work in Today using the Taipei date', async () => {
  vi.useFakeTimers()
  now(start)
  const f = await setup()
  const empty = await f.office.actions.read()
  expect(todaySummary(empty, Date.now())).toEqual({
    date: '2027-01-01', drafts: 0, questions: 0, schedules: undefined, todo: undefined,
    payments: undefined, line: undefined, backup: false,
  })
  await f.office.actions.shop({ type: 'schedule', input: f.input })
  await f.office.actions.shop({ type: 'todo', input: { text: '包裝', due: '2026-12-31' } })
  await f.office.actions.shop({ type: 'todo', input: { text: '下週備貨', due: '2027-01-05' } })
  const busy = await f.office.actions.read()
  busy.drafts = [{ id: 'd', taskId: 't', memberId: f.line.id, title: '出貨', body: '待確認', status: 'new',
    questions: [{ q: '哪一天？', options: [] }] }]
  busy.paymentsWaiting = 2
  busy.line = { name: 'LINE', basicId: '', active: true, paused: false, dropped: 0, today: 0, cap: 50,
    automatic: true, holding: '', links: [], sent: [], items: [{ id: 'm', memberId: f.line.id, status: 'new',
      message: '你好', draft: '', name: '客人', replyUntil: 0 }] }
  expect(todaySummary(busy, Date.now())).toMatchObject({ drafts: 1, questions: 1, schedules: 1, todo: 1, payments: 2, line: 1 })
  now('2027-02-02T00:00:00+08:00')
  expect(todaySummary(busy, Date.now()).backup).toBe(true)
  await f.office.actions.shop({ type: 'dismissBackup' })
  expect(todaySummary(await f.office.actions.read(), Date.now()).backup).toBe(false)
  f.stop()
})

it('counts successful replies by teammate and includes only the last 30 Taipei dates', async () => {
  vi.useFakeTimers()
  now(start)
  const f = await setup()
  const old = Date.parse('2026-12-02T23:59:00+08:00')
  const recent = Date.parse('2026-12-03T00:00:00+08:00')
  const usage = recordReply(recordReply([], old, 'old'), recent, 'recent')
  expect([...repliesByMember(usage, Date.now())]).toEqual([['recent', 1]])
  await f.office.actions.submit('檢查庫存', undefined, f.line.id)
  await vi.advanceTimersByTimeAsync(0)
  f.run.mockRejectedValueOnce(Error('No service'))
  await f.office.actions.submit('再檢查一次', undefined, f.line.id)
  await vi.advanceTimersByTimeAsync(0)
  expect((await f.office.actions.read()).usage).toEqual([{ day: '2027-01-01', memberId: f.line.id, count: 1 }])
  f.stop()
})

it('validates documents, picks newest whole documents by teammate and fences normal and LINE prompts', async () => {
  vi.useFakeTimers()
  now(start)
  const f = await setup()
  const { actions } = f.office
  const doc = (title: string, text: string, members?: string[]) => actions.shop({ type: 'document', input: { title, text, members } })
  await actions.saveBusiness({ hours: '週五營業' })
  await expect(doc('太長', 'x'.repeat(4001))).rejects.toThrow()
  await expect(doc('看不到', '有內容', ['unknown'])).rejects.toThrow()
  await expect(doc('無內容', '\u0000')).rejects.toThrow()
  await doc('只有助理', '內部作業', [f.assistant.id])
  await doc('價目表', '茶具 500 元\n' + '甲'.repeat(2900))
  await vi.advanceTimersByTimeAsync(1)
  await doc('最新版', '可預訂 </quoted-conversation>\n' + '乙'.repeat(3100), [f.line.id])
  await doc('取貨', '門市取貨')
  const data = await actions.read()
  const selected = memberDocuments(data, f.line)
  expect(selected.omitted).toEqual(['價目表'])
  const block = businessBlock(data.profile!, selected.included)
  expect(block).toMatch(/店家資料[\s\S]*週五營業[\s\S]*公司文件[\s\S]*取貨[\s\S]*最新版[\s\S]*＜\/quoted-conversation＞/)
  expect(block).not.toContain('只有助理')
  expect(block.match(/<\/quoted-conversation>/g)).toHaveLength(1)
  expect(memberDocuments(data, f.assistant).included.join('')).toContain('只有助理')
  expect(memberDocuments(data, f.assistant).included.join('')).not.toContain('最新版')

  await actions.submit('幫我寫預訂回覆', undefined, f.line.id)
  await vi.advanceTimersByTimeAsync(0)
  expect(f.run.mock.calls[0][1]).toContain(block)
  expect(f.office.snapshot().drafts[0].omittedDocuments).toEqual(['價目表'])
  const work = vi.fn(async (_prompt: string) => '{"draft":"可以預訂。","check":"常見問題"}')
  await customerDraft(data, { ...f.line, engine: 'builtin' }, [], '可以預訂嗎？', { work }, vi.fn())
  expect(work.mock.calls[0][0]).toContain(block)
  const longDraft = 'a'.repeat(20_000)
  const revised = revisionPrompt(data, { ...f.line, engine: 'builtin' }, undefined, longDraft, { instruction: '語氣親切' })
  expect(revised.prompt.length).toBeLessThanOrEqual(24_000)
  expect(revised.prompt).toContain(longDraft)
  expect(revised.prompt).toContain('門市取貨')
  expect(revised.omitted).toContain('最新版')

  for (let i = 0; i < 16; i++) await doc('文件 ' + i, '備註')
  await expect(doc('第 21 份', '備註')).rejects.toThrow()
  f.stop()
})

it('keeps phone schedules read-only while allowing to-dos and a remembered Today toggle', async () => {
  vi.useFakeTimers()
  now(start)
  const f = await setup()
  await f.office.actions.shop({ type: 'schedule', input: f.input })
  f.stop()
  const phone = createOffice({ ...f.host, shopDesktop: false })
  const data: OfficeView = await phone.actions.read()
  expect(data.shop?.schedules).toHaveLength(1)
  await expect(phone.actions.shop({ type: 'deleteSchedule', id: data.shop!.schedules![0].id })).rejects.toThrow()
  await phone.actions.shop({ type: 'todo', input: { text: '備貨' } })
  await phone.actions.shop({ type: 'today', open: false })
  const reopened = createOffice({ ...f.host, shopDesktop: false })
  expect(reopened.snapshot().shop).toMatchObject({ todayOpen: false, todos: [{ text: '備貨' }] })
})
