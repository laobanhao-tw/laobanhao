import { Fragment, useLayoutEffect, useRef } from 'react'
import templates from '../../resources/templates.json'
import { firstDay, memberName, questionCount } from '../shared/officeFlow'
import type { OfficeView } from '../shared/model'
import { role, suggested } from '../shared/roles'
import { Problem } from './Cloud'
import { act, report, t } from './state'

export async function submitMessage(text: string, attachment?: string, memberId?: string) {
  try {
    const result = await window.office.submit(text, attachment, memberId)
    if (!result) return true
    report(result)
  } catch {
    report('taskError')
  }
  return false
}

export function FirstDay({ data, business, fill, review }: {
  data: OfficeView; business: () => void; fill: (text: string) => void; review: () => void
}) {
  const day = firstDay(data)
  if (!day.visible) return null
  const { businessKind, language } = data.profile!
  const examples = suggested[businessKind].map(id => {
    const job = role(id)
    return { id, title: job.does[0][language], prompt: t('firstDayExample', { work: job.does[0][language] }) }
  })
  // ponytail: show exactly three suggestions, preferring templates for the current business kind.
  const jobs = [
    ...(data.cloud?.packs.filter(pack => pack.businessKind === businessKind)
      .flatMap(pack => pack.templates.map(job => ({ id: pack.id + ':' + job.id, title: job.title[language], prompt: job.prompt[language] }))) ?? []),
    ...(businessKind === 'personal' ? templates.filter(job => job.id === 'weekly-list')
      .map(job => ({ id: job.id, title: job.title[language], prompt: job.prompt[language] })) : []),
    ...examples,
  ].slice(0, 3)
  const done = (value: boolean) => value && <span title={t('stepComplete')} aria-label={t('stepComplete')}>✓ </span>
  // The phone shows only the current step, on one line.
  const [label, action] = !day.basics ? [t('firstDayBusiness'), business]
    : !day.submitted ? [t('firstDaySubmit'), () => fill(jobs[0].prompt)] : [t('firstDayReview'), review]
  const dismiss = <button className="plain small" onClick={() => act(window.office.dismissFirstDay())}>{t('firstDayDismiss')}</button>
  return <section className="first-day" aria-label={t('firstDay')}>
    <div className="row first-day-line">
      <button className="link" onClick={action} disabled={action === review && !data.drafts.length}>{label}{t('firstDayOf')}</button>
      {dismiss}
    </div>
    <div className="row">
      <button className="link" onClick={business}>{done(day.basics)}{t('firstDayBusiness')}</button>
      <strong>{done(day.submitted)}{t('firstDaySubmit')}</strong>
      <button className="link" onClick={review} disabled={!data.drafts.length}>{done(day.reviewed)}{t('firstDayReview')}</button>
      {dismiss}
    </div>
    {!day.submitted && <div className="row first-jobs">
      {jobs.map(job => <button key={job.id} className="small" title={job.title} onClick={() => fill(job.prompt)}>{job.title}</button>)}
    </div>}
  </section>
}

export function Conversation({ data, openDraft }: { data: OfficeView; openDraft: (id: string) => void }) {
  const list = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const assistant = data.members.find(member => member.isAssistant)!
  const busy = data.tasks.some(task => task.status === 'working')
  const tasks = [...data.tasks].reverse()
  const byTask = new Map<string, OfficeView['drafts']>()
  for (const draft of data.drafts) {
    const current = byTask.get(draft.taskId)
    if (current) current.push(draft)
    else byTask.set(draft.taskId, [draft])
  }
  useLayoutEffect(() => {
    if (pinned.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [data.tasks, data.topic, data.drafts])
  const divider = <div className="topic-divider">{t('topicDivider')}</div>
  return <div className="conversation" ref={list} role="log" aria-label={t('conversation')} tabIndex={0}
    onScroll={event => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
      pinned.current = scrollHeight - scrollTop - clientHeight < 24
    }}>
    {tasks.map((task, index) => {
      const drafts = byTask.get(task.id) ?? []
      const questions = questionCount(drafts)
      return <Fragment key={task.id}>
        {(task.topic ?? 0) !== (tasks[index - 1]?.topic ?? 0) && divider}
        <article className="turn">
          <div className="owner-message">
            <div className="row"><strong>{data.profile!.ownerName}</strong>
              {!!task.directTo && <small>{t('directRecipient', { name: memberName(data, task.originalRecipient ?? task.directTo) })}</small>}
              {!!task.originalRecipient && <small>{t('reassignedTo', { name: memberName(data, task.directTo!) })}</small>}
            </div>
            <p>{task.text}</p>
          </div>
          <div className="reply-message" role="group" aria-label={assistant.name}>
            {task.status === 'queued' && <div className="row">
              <span role="status">{t('queued')}</span>
              <button className="plain small" onClick={() => act(window.office.cancelTask(task.id), 'taskError')}>{t('cancelQueued')}</button>
            </div>}
            {task.status === 'working' && <p className="summary" role="status">{t('progress')}</p>}
            {task.summary && <p className="summary">{task.summary}</p>}
            {task.interrupted && <div className="row">
              <span>{t('interrupted')}</span>
              <button className="small" disabled={busy} onClick={() => act(window.office.redoTask(task.id), 'taskError')}>{t('redoTask')}</button>
            </div>}
            {!task.interrupted && task.status === 'problem' && !task.steps.some(step => step.failure) &&
              <Problem failure={task.failure} />}
            {task.steps.length > 0 && <ul className="reply-team">
              {task.steps.map((step, i) => <li key={i}>
                <span className="reply-chip" title={step.instruction}>
                  {t('conversationWork', { name: memberName(data, step.memberId), status: t(step.status) })}
                </span>
                <p>{step.instruction}</p>
                {step.failure && <Problem failure={step.failure} />}
                {!task.interrupted && step.status === 'problem' && <button className="small" disabled={busy}
                  onClick={() => act(window.office.retryStep(task.id, i), 'taskError')}>{t('retryStep')}</button>}
              </li>)}
            </ul>}
            {(drafts.length > 0 || questions > 0) && <div className="row reply-links">
              {drafts.map(draft => <button className="link small" key={draft.id} onClick={() => openDraft(draft.id)}>{draft.title}</button>)}
              {!!questions && <small>{t('openQuestionCount', { count: questions })}</small>}
            </div>}
          </div>
        </article>
      </Fragment>
    })}
    {(data.topic ?? 0) !== (tasks.at(-1)?.topic ?? 0) && divider}
  </div>
}
