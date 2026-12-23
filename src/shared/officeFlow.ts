import { businessFields } from './business'
import { bookkeeper } from './finance'
import { translate } from './i18n'
import type { Draft, Duty, Member, Office, OfficeView, Task } from './model'
import { memberRole } from './roles'

export function lineResponder(data: OfficeView) {
  return data.members.find(m => m.id === data.dutyOwners?.line) ?? data.members.find(m => {
    const channel = memberRole(m, data.cloud?.packs)?.channel?.toLowerCase()
    return channel === 'line' || channel === 'line official account'
  }) ?? data.members.find(m => m.isAssistant)!
}

export function heldDuties(data: OfficeView, id: string): Duty[] {
  return (data.liveDuties ?? []).filter(duty =>
    (duty === 'line' ? lineResponder(data) : bookkeeper(data)).id === id)
}

export function memberName(data: Office, id: string) {
  const current = data.members.find(m => m.id === id)
  const former = data.formerMembers?.find(m => m.id === id)
  return current?.name ?? (former ? translate(data.profile!.language, 'formerName', { name: former.name }) : id)
}

export function questionCount(drafts: Draft[]) {
  return drafts.reduce((count, draft) => count + (draft.status === 'new' ? draft.questions?.length ?? 0 : 0), 0)
}

export function badgeCount(data: OfficeView) {
  return questionCount(data.drafts) + data.drafts.filter(draft => draft.status === 'new').length +
    (data.line?.items.filter(item => item.status === 'new').length ?? 0)
}

export function completionNotice(data: OfficeView, task: Task, focused: boolean) {
  if (!data.profile || data.profile.notifyOnCompletion === false || focused || task.notified ||
      (task.status !== 'done' && task.status !== 'problem') || task.interrupted) return
  const lang = data.profile.language
  if (task.status === 'problem') return translate(lang, 'noticeProblem')
  const drafts = data.drafts.filter(draft => draft.taskId === task.id)
  const count = questionCount(drafts)
  if (count) return translate(lang, 'noticeQuestions', { count })
  // Use a generic label when several teammates contributed. No contents go to the OS.
  const author = drafts[0]?.memberId
  return author && drafts.every(draft => draft.memberId === author)
    ? translate(lang, 'noticeDrafts', { name: memberName(data, author), count: drafts.length })
    : translate(lang, 'noticeTeamDrafts', { count: drafts.length })
}

export function deskActivity(member: Member, task: Task | undefined, drafts: Draft[]) {
  const steps = task?.steps.filter(step => step.memberId === member.id) ?? []
  const working = steps.find(step => step.status === 'working')
  if (member.isAssistant && task?.phase) return {
    status: 'working', key: task.phase === 'planning' ? 'deskPlanning' : 'deskSummary',
  } as const
  if (working) return {
    status: 'working', key: 'deskWorking',
    // ponytail: show only the first fourteen characters on a desk.
    instruction: Array.from(working.instruction).slice(0, 14).join(''),
  } as const
  if (steps.some(step => step.status === 'problem') ||
      (member.isAssistant && task?.status === 'problem' && (task.failure || !task.directTo)))
    return { status: 'problem', key: 'problem' } as const
  if (questionCount(drafts.filter(draft => draft.memberId === member.id)))
    return { status: 'waiting', key: 'deskWaiting' } as const
  const status = steps.some(step => step.status === 'done') || (member.isAssistant && task?.status === 'done') ? 'done' : 'idle'
  return { status, key: status } as const
}

export function firstDay(data: Office) {
  const progress = data.profile?.firstDay
  const basics = businessFields.filter(field => data.profile?.business?.[field]?.trim()).length >= 3
  const submitted = !!progress?.submitted || data.tasks.length > 0
  const reviewed = !!progress?.reviewed || data.drafts.some(draft => draft.status === 'approved' || (!progress && draft.versions?.length))
  return { basics, submitted, reviewed, visible: !progress?.dismissed && !progress?.completed && !(basics && submitted && reviewed) }
}
