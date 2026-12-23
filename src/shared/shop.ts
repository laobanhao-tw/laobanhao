import { taipeiDate } from './finance'
import type { OfficeView } from './model'
import { questionCount } from './officeFlow'

// ponytail: a small list for daily shop work, with no columns or file library.
export const scheduleLimit = 10
export const openTodoLimit = 200
export const documentLimit = 20
export const documentTextLimit = 4000
// ponytail: a short title can be scanned in a list and fits the prompt budget.
export const documentTitleLimit = 120
// ponytail: a monthly job uses days every month has and times use quarter hours.
export const monthDayLimit = 28
export const timeStep = 15
// ponytail: pause after three consecutive failures and keep 30 days of local reply counts.
export const failureLimit = 3
export const usageDays = 30
export const dayMs = 86_400_000

export type ScheduleInput = { text: string; memberId: string; minute: number; when:
  { kind: 'daily' } | { kind: 'weekly'; days: number[] } | { kind: 'monthly'; day: number } }
export type Schedule = ScheduleInput & { id: string; since: number; paused?: boolean; missed?: boolean;
  lastRun?: string; pendingTask?: string; failures?: number }
export type TodoInput = { text: string; due?: string; memberId?: string }
export type Todo = TodoInput & { id: string; taskId?: string; done?: boolean }
export type DocumentInput = { title: string; text: string; members?: string[] }
export type ReferenceDocument = DocumentInput & { id: string; editedAt: number }
export type Shop = { schedules?: Schedule[]; todos?: Todo[]; documents?: ReferenceDocument[];
  checkedAt?: number; todayOpen?: boolean; backupAt?: number; backupSince?: number; backupDismissedAt?: number }
export type ShopAction =
  | { type: 'schedule'; input: ScheduleInput }
  | { type: 'pauseSchedule'; id: string; paused: boolean }
  | { type: 'deleteSchedule' | 'runMissed' | 'deleteTodo' | 'assignTodo' | 'deleteDocument'; id: string }
  | { type: 'skipMissed' | 'dismissBackup' }
  | { type: 'todo'; input: TodoInput; id?: string }
  | { type: 'checkTodo'; id: string; done: boolean }
  | { type: 'document'; input: DocumentInput; id?: string }
  | { type: 'today'; open: boolean }
export type ReplyUsage = { day: string; memberId: string; count: number }[]

export function occursOn(job: ScheduleInput, date: string) {
  const when = job.when
  return when.kind === 'daily' || (when.kind === 'weekly'
    ? when.days.includes(new Date(date).getUTCDay()) : Number(date.slice(-2)) === when.day)
}

export function occurrence(job: ScheduleInput, now: number, direction: -1 | 1) {
  const midnight = Date.parse(taipeiDate(now) + 'T00:00:00+08:00')
  // ponytail: days 1 to 28 are at most 31 days apart, even across year boundaries.
  for (let offset = 0; offset <= 31; offset++) {
    const at = midnight + offset * direction * dayMs + job.minute * 60_000
    if ((direction === 1 ? at > now : at <= now) && occursOn(job, taipeiDate(at))) return at
  }
  throw Error('Invalid schedule')
}

export function estimatedWeeklyReplies(job: ScheduleInput) {
  return job.when.kind === 'daily' ? 7 : job.when.kind === 'weekly' ? job.when.days.length : 0.23
}

export function recordReply(usage: ReplyUsage, now: number, memberId: string): ReplyUsage {
  const day = taipeiDate(now)
  const kept = usage.filter(row => row.day >= taipeiDate(now - (usageDays - 1) * dayMs))
  const previous = kept.find(row => row.day === day && row.memberId === memberId)
  return [...kept.filter(row => row !== previous), { day, memberId, count: (previous?.count ?? 0) + 1 }]
}

export function repliesByMember(usage: ReplyUsage, now: number) {
  const first = taipeiDate(now - (usageDays - 1) * dayMs)
  const last = taipeiDate(now)
  const totals = new Map<string, number>()
  for (const row of usage) if (row.day >= first && row.day <= last)
    totals.set(row.memberId, (totals.get(row.memberId) ?? 0) + row.count)
  return totals
}

export function todaySummary(data: OfficeView, now: number) {
  const date = taipeiDate(now)
  const shop = data.shop
  const todo = (shop?.todos ?? []).filter(item => !item.done && item.due && item.due <= date)
  // ponytail: remind after 30 days and snooze for another 30 days.
  const last = Math.max(shop?.backupAt ?? shop?.backupSince ?? now, shop?.backupDismissedAt ?? 0)
  return {
    date,
    drafts: data.drafts.filter(draft => draft.status === 'new').length,
    questions: questionCount(data.drafts),
    schedules: shop?.schedules?.length ? shop.schedules.filter(job => !job.paused && occursOn(job, date) &&
      job.since <= Date.parse(date + 'T00:00:00+08:00') + job.minute * 60_000).length : undefined,
    todo: shop?.todos?.length ? todo.length : undefined,
    payments: data.paymentsWaiting,
    line: data.line?.active ? data.line.items.filter(item => item.status === 'new').length : undefined,
    backup: !!data.shopDesktop && now - last > 30 * dayMs,
  }
}
