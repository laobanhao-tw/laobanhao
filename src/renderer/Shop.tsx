import { useId, useState } from 'react'
import templates from '../../resources/templates.json'
import { taipeiDate } from '../shared/finance'
import type { OfficeView } from '../shared/model'
import {
  documentLimit, documentTextLimit, documentTitleLimit, estimatedWeeklyReplies, failureLimit, monthDayLimit, openTodoLimit,
  repliesByMember, scheduleLimit, timeStep, todaySummary, type DocumentInput, type ReferenceDocument,
  type ScheduleInput, type ShopAction, type Todo,
} from '../shared/shop'
import { Modal } from './Controls'
import { ScreenshotArea } from './Screenshots'
import { act, t, useOffice } from './state'

export type ShopTab = 'schedules' | 'todos' | 'documents' | 'usage' | 'backup' | 'today'
const save = (action: ShopAction) => act(window.office.shop(action))
const weekday = (day: number, lang: string) =>
  new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, 0, 4 + day))
const time = (minute: number) => [Math.floor(minute / 60), minute % 60].map(part => String(part).padStart(2, '0')).join(':')

function MemberSelect({ data, value, change, optional }: {
  data: OfficeView; value: string; change: (value: string) => void; optional?: boolean
}) {
  return <label>{t('shopMember')}
    <select value={value} onChange={event => change(event.target.value)}>
      {optional && <option value="">{t('shopNone')}</option>}
      {data.members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
    </select>
  </label>
}

export function Schedules({ data, memberId }: { data: OfficeView; memberId?: string }) {
  const jobs = data.shop?.schedules ?? []
  const lang = data.profile!.language
  const [input, set] = useState<ScheduleInput>({
    text: '', memberId: memberId ?? data.members.find(m => m.isAssistant)!.id, minute: 9 * 60, when: { kind: 'daily' },
  })
  const [template, choose] = useState('')
  const ready = [...templates, ...(data.cloud?.packs.flatMap(pack => pack.templates) ?? [])]
  const [adding, setAdding] = useState(false)
  const missed = jobs.filter(job => job.missed)
  const date = taipeiDate(data.shopNow ?? Date.now())
  return <div className="shop-panel">
    {data.shopDesktop && missed.length > 0 && <div className="row shop-actions">
      <strong role="status">{t('missedSchedules', { count: missed.length })}</strong>
      <button onClick={() => save({ type: 'skipMissed' })}>{t('skipMissed')}</button>
    </div>}
    {!data.shopDesktop && <p>{t('scheduleDesktop')}</p>}
    {!jobs.some(job => !memberId || job.memberId === memberId) && <p>{t('shopEmpty')}</p>}
    {jobs.filter(job => !memberId || job.memberId === memberId).map(job => <article className="shop-item" key={job.id}>
      <p>{job.text}</p>
      <p className="hint">{[data.members.find(m => m.id === job.memberId)?.name, t(job.when.kind), time(job.minute),
        job.when.kind === 'weekly' ? job.when.days.map(day => weekday(day, lang)).join('、')
          : job.when.kind === 'monthly' ? String(job.when.day) : undefined].filter(Boolean).join(' · ')}</p>
      <p className="hint">{t('scheduleEstimate', { count: job.paused ? 0 : estimatedWeeklyReplies(job) })}</p>
      {job.paused && <p>{t((job.failures ?? 0) >= failureLimit ? 'scheduleFailed' : 'schedulePaused')}</p>}
      {data.shopDesktop && <div className="row shop-actions">
        {job.missed && <button className="primary" disabled={job.paused || !!job.pendingTask || !!job.lastRun && job.lastRun >= date}
          onClick={() => save({ type: 'runMissed', id: job.id })}>{t('runMissed')}</button>}
        <button onClick={() => save({ type: 'pauseSchedule', id: job.id, paused: !job.paused })}>
          {t(job.paused ? 'resumeSchedule' : 'pauseSchedule')}
        </button>
        <button onClick={() => save({ type: 'deleteSchedule', id: job.id })}>{t('shopDelete')}</button>
      </div>}
    </article>)}
    {data.shopDesktop && (jobs.length >= scheduleLimit ? <p>{t('shopLimit', { count: scheduleLimit })}</p> :
      <form className="shop-form" onSubmit={async event => {
        event.preventDefault()
        setAdding(true)
        if (await save({ type: 'schedule', input })) { set({ ...input, text: '' }); choose('') }
        setAdding(false)
      }}>
        <label>{t('scheduleTemplate')}
          <select value={template} onChange={event => {
            const i = event.target.value
            choose(i)
            if (i !== '') set({ ...input, text: ready[Number(i)].prompt[lang] })
          }}>
            <option value="">{t('shopNone')}</option>
            {ready.map((job, i) => <option value={i} key={i}>{job.title[lang]}</option>)}
          </select>
        </label>
        <label>{t('scheduleText')}
          <textarea required rows={2} value={input.text} onChange={event => set({ ...input, text: event.target.value })} />
        </label>
        <MemberSelect data={data} value={input.memberId} change={id => set({ ...input, memberId: id })} />
        <label>{t('scheduleFrequency')}
          <select value={input.when.kind} onChange={event => {
            const kind = event.target.value
            set({ ...input, when: kind === 'weekly' ? { kind, days: [1] } :
              kind === 'monthly' ? { kind, day: 1 } : { kind: 'daily' } })
          }}>
            <option value="daily">{t('daily')}</option>
            <option value="weekly">{t('weekly')}</option>
            <option value="monthly">{t('monthly')}</option>
          </select>
        </label>
        {input.when.kind === 'weekly' && <div className="row shop-actions">
          {Array.from({ length: 7 }, (_, day) => {
            const days = input.when.kind === 'weekly' ? input.when.days : []
            return <label className="row shop-check" key={day}>
              <input type="checkbox" checked={days.includes(day)} onChange={event => set({
                ...input, when: { kind: 'weekly', days: event.target.checked ? [...days, day] : days.filter(d => d !== day) },
              })} />{weekday(day, lang)}
            </label>
          })}
        </div>}
        {input.when.kind === 'monthly' && <label>{t('monthDay')}
          <select value={input.when.day} onChange={event => set({ ...input, when: { kind: 'monthly', day: Number(event.target.value) } })}>
            {Array.from({ length: monthDayLimit }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
        </label>}
        <label>{t('scheduleTime')}
          <select value={input.minute} onChange={event => set({ ...input, minute: Number(event.target.value) })}>
            {Array.from({ length: 1440 / timeStep }, (_, i) => <option key={i} value={i * timeStep}>{time(i * timeStep)}</option>)}
          </select>
        </label>
        <button className="primary" disabled={adding || !input.text.trim() || (input.when.kind === 'weekly' && !input.when.days.length)}>
          {t('shopAdd')}
        </button>
      </form>)}
  </div>
}

function TodoForm({ data, item, close }: { data: OfficeView; item?: Todo; close: () => void }) {
  const [input, set] = useState({ text: item?.text ?? '', memberId: item?.memberId, due: item?.due })
  const [pending, setPending] = useState(false)
  return <form className="shop-form" onSubmit={async event => {
    event.preventDefault()
    setPending(true)
    if (await save({ type: 'todo', id: item?.id, input })) close()
    setPending(false)
  }}>
    <label>{t('todoText')}<textarea rows={2} required value={input.text} onChange={e => set({ ...input, text: e.target.value })} /></label>
    <label>{t('todoDate')}<input type="date" value={input.due ?? ''} onChange={e => set({ ...input, due: e.target.value || undefined })} /></label>
    {item?.taskId ? <p>{data.members.find(member => member.id === item.memberId)?.name}</p>
      : <MemberSelect data={data} value={input.memberId ?? ''} change={id => set({ ...input, memberId: id || undefined })} optional />}
    <div className="row shop-actions">
      <button type="button" onClick={close}>{t('cancel')}</button>
      <button className="primary" disabled={pending || !input.text.trim()}>{t('save')}</button>
    </div>
  </form>
}

function Todos({ data, openTask }: { data: OfficeView; openTask?: (id: string) => void }) {
  const [edit, setEdit] = useState<string>()
  const items = data.shop?.todos ?? []
  const date = taipeiDate(data.shopNow ?? Date.now())
  return <div className="shop-panel">
    {edit === '' ? <TodoForm data={data} close={() => setEdit(undefined)} />
      : items.filter(item => !item.done).length >= openTodoLimit ? <p>{t('shopLimit', { count: openTodoLimit })}</p>
      : <button className="primary" onClick={() => setEdit('')}>{t('shopAdd')}</button>}
    {!items.length && <p>{t('shopEmpty')}</p>}
    {items.map(item => <article key={item.id} className="shop-item">
      {edit === item.id ? <TodoForm item={item} data={data} close={() => setEdit(undefined)} /> : <>
        <label className="row shop-check">
          <input type="checkbox" checked={!!item.done} onChange={event => save({ type: 'checkTodo', id: item.id, done: event.target.checked })} />
          <span>{item.text}</span>
        </label>
        <p className="hint">{[item.due, data.members.find(m => m.id === item.memberId)?.name].filter(Boolean).join(' · ')}
          {!item.done && item.due && item.due < date && <> <span aria-hidden="true">⚠</span> {t('todoOverdue')}</>}
        </p>
        <div className="row shop-actions">
          {item.taskId && (openTask && data.tasks.some(task => task.id === item.taskId)
            ? <button onClick={() => openTask(item.taskId!)}>{t('linkedTodo')}</button> : <span>{t('linkedTodo')}</span>)}
          {!item.done && !item.taskId && item.memberId && <button className="primary" onClick={() => save({ type: 'assignTodo', id: item.id })}>
            {t('assignTodo')}
          </button>}
          <button onClick={() => setEdit(item.id)}>{t('shopEdit')}</button>
          <button onClick={() => save({ type: 'deleteTodo', id: item.id })}>{t('shopDelete')}</button>
        </div>
      </>}
    </article>)}
  </div>
}

function DocumentForm({ data, doc, close }: { data: OfficeView; doc?: ReferenceDocument; close: () => void }) {
  const textId = useId()
  const [input, set] = useState<DocumentInput>(doc ?? { title: '', text: '' })
  const [pending, setPending] = useState(false)
  return <form className="shop-form" onSubmit={async event => {
    event.preventDefault()
    setPending(true)
    if (await save({ type: 'document', id: doc?.id, input })) close()
    setPending(false)
  }}>
    <label>{t('docTitle')}<input required maxLength={documentTitleLimit} value={input.title} onChange={event => set({ ...input, title: event.target.value })} /></label>
    <label htmlFor={textId}>{t('docText')}</label>
    <ScreenshotArea id={textId} rows={5} value={input.text} maxLength={documentTextLimit} change={text => set({ ...input, text })} />
    <small>{input.text.length} / {documentTextLimit}</small>
    <fieldset>
      <legend>{t('docAccess')}</legend>
      <label className="row shop-check">
        <input type="checkbox" checked={input.members === undefined} onChange={event => set({
          ...input, members: event.target.checked ? undefined : data.members.map(m => m.id),
        })} />{t('docEveryone')}
      </label>
      {input.members && data.members.map(member => <label className="row shop-check" key={member.id}>
        <input type="checkbox" checked={input.members!.includes(member.id)} onChange={event => set({
          ...input, members: event.target.checked ? [...input.members!, member.id] : input.members!.filter(id => id !== member.id),
        })} />{member.name}
      </label>)}
    </fieldset>
    <div className="row shop-actions">
      <button type="button" onClick={close}>{t('cancel')}</button>
      <button className="primary" disabled={pending || !input.title.trim() || !input.text.trim()}>{t('save')}</button>
    </div>
  </form>
}

function Documents({ data }: { data: OfficeView }) {
  const [edit, setEdit] = useState<string>()
  const docs = data.shop?.documents ?? []
  return <div className="shop-panel">
    {edit === '' ? <DocumentForm data={data} close={() => setEdit(undefined)} />
      : docs.length >= documentLimit ? <p>{t('shopLimit', { count: documentLimit })}</p>
      : <button className="primary" onClick={() => setEdit('')}>{t('shopAdd')}</button>}
    {!docs.length && <p>{t('shopEmpty')}</p>}
    {docs.map(doc => <article className="shop-item" key={doc.id}>
      {edit === doc.id ? <DocumentForm data={data} doc={doc} close={() => setEdit(undefined)} /> : <>
        <strong>{doc.title}</strong>
        <p className="hint">{doc.members ? data.members.filter(member => doc.members!.includes(member.id)).map(m => m.name).join('、')
          || t('shopNone') : t('docEveryone')}</p>
        <div className="row shop-actions">
          <button onClick={() => setEdit(doc.id)}>{t('shopEdit')}</button>
          <button onClick={() => save({ type: 'deleteDocument', id: doc.id })}>{t('shopDelete')}</button>
        </div>
      </>}
    </article>)}
  </div>
}

function Usage({ data }: { data: OfficeView }) {
  const account = data.cloud?.account
  const counts = repliesByMember(data.usage ?? [], data.shopNow ?? Date.now())
  const max = Math.max(1, ...counts.values())
  return <div className="shop-panel">
    {account ? <>
      <p>{t('usageFree', { used: Math.max(0, account.freeDailyLimit - account.freeLeftToday), left: account.freeLeftToday })}</p>
      <p>{t('usagePoints', { count: account.points })}</p>
    </> : <p>{t('usageUnavailable')}</p>}
    {data.line && <p>{t('lineToday', { count: data.line.today, cap: data.line.cap })}</p>}
    <h3>{t('usageTeammates')}</h3>
    {[...data.members, ...(data.formerMembers ?? []).filter(m => counts.has(m.id))].map(member => <div className="shop-usage" key={member.id}>
      <span>{member.name}</span>
      <meter aria-label={member.name} min={0} max={max} value={counts.get(member.id) ?? 0} />
      <span>{counts.get(member.id) ?? 0}</span>
    </div>)}
    <p className="hint">{t('usageRule')}</p>
  </div>
}

export function Backup({ close }: { close: () => void }) {
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<Parameters<typeof t>[0]>()
  async function run(action: 'save' | 'restore') {
    setPending(true)
    setMessage(undefined)
    try {
      const result = await window.office.backup!(action)
      if (result === 'restored') close()
      else if (result === 'saved') setMessage('backupSaved')
      else if (result !== 'cancelled') setMessage(result)
    } catch {
      setMessage('saveError')
    } finally { setPending(false) }
  }
  return <div className="shop-panel">
    {!window.office.backup ? <p>{t('backupDesktop')}</p> : <>
      <p>{t('backupPrivacy')}</p>
      <div className="row shop-actions">
        <button className="primary" disabled={pending} onClick={() => run('save')}>{t('backupSave')}</button>
        <button disabled={pending} onClick={() => run('restore')}>{t('backupRestore')}</button>
      </div>
      {message && <p role={message === 'backupSaved' ? 'status' : 'alert'}>{t(message)}</p>}
    </>}
  </div>
}

export type TodayLinks = {
  open: (tab: ShopTab) => void; drafts: () => void; questions: () => void; payments: () => void; line: () => void
}
export function Today({ data, links, always }: { data: OfficeView; links: TodayLinks; always?: boolean }) {
  const summary = todaySummary(data, data.shopDesktop ? data.shopNow ?? Date.now() : Date.now())
  const date = new Intl.DateTimeFormat(data.profile!.language, { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(summary.date))
  const expanded = always || data.shop?.todayOpen !== false
  const open = (tab: ShopTab) => () => links.open(tab)
  const rows = [
    ['todayDrafts', summary.drafts, links.drafts],
    ['todayQuestions', summary.questions, links.questions],
    ['todaySchedules', summary.schedules, open('schedules')],
    ['todayTodos', summary.todo, open('todos')],
    ['todayPayments', summary.payments, links.payments],
    ['todayLine', summary.line, links.line],
  ] as const
  return <section className="shop-today" aria-label={t('today')}>
    {!always && <button aria-expanded={expanded} onClick={() => save({ type: 'today', open: !expanded })}>{t('today')}</button>}
    <time dateTime={summary.date}>{date}</time>
    {expanded && <div className="shop-today-rows">
      {rows.map(([key, count, jump]) => count !== undefined &&
        <button className="link small" key={key} onClick={jump} disabled={count === 0 && (key === 'todayDrafts' || key === 'todayQuestions')}>
          {t(key, { count })}
        </button>)}
      {summary.backup && <div className="shop-item">
        <p>{t('backupReminder')}</p>
        <div className="row shop-actions">
          <button onClick={open('backup')}>{t('backup')}</button>
          <button onClick={() => save({ type: 'dismissBackup' })}>{t('backupSnooze')}</button>
        </div>
      </div>}
    </div>}
  </section>
}

export function ShopDialog({ tab, close, memberId, links, openTask }: {
  tab: ShopTab; close: () => void; memberId?: string; links?: TodayLinks; openTask?: (id: string) => void
}) {
  const data = useOffice(s => s.data!)
  return <Modal title={t(tab)} close={close}>
    {tab === 'schedules' && <Schedules data={data} memberId={memberId} />}
    {tab === 'todos' && <Todos data={data} openTask={openTask} />}
    {tab === 'documents' && <Documents data={data} />}
    {tab === 'usage' && <Usage data={data} />}
    {tab === 'backup' && <Backup close={close} />}
    {tab === 'today' && links && <div className="shop-panel">
      <Today data={data} links={links} always />
      <div className="row shop-actions">
        {(['schedules', 'todos', 'usage', 'documents', 'backup'] as const).map(next =>
          <button key={next} onClick={() => links.open(next)}>{t(next)}</button>)}
      </div>
    </div>}
  </Modal>
}
