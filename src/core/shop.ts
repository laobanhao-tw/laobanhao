import { cleanText } from './business'
import { validDate } from '../shared/finance'
import {
  documentLimit, documentTextLimit, documentTitleLimit, failureLimit, monthDayLimit, openTodoLimit, scheduleLimit, timeStep,
  type DocumentInput, type ReferenceDocument, type Schedule, type ScheduleInput, type Shop, type Todo, type TodoInput,
} from '../shared/shop'
import type { Member, Task } from '../shared/model'

export function check(value: unknown): asserts value {
  if (!value) throw Error('Invalid shop data')
}

export function text(value: unknown, max = Infinity) {
  check(typeof value === 'string')
  const cleaned = cleanText(value)
  check(cleaned && cleaned.length <= max)
  return cleaned
}

const stamp = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8_640_000_000_000_000 && validDate(new Date(n).toISOString().slice(0, 10))
const optionalFlag = (value: unknown) => value === undefined || typeof value === 'boolean'
const optionalStamp = (value?: number) => value === undefined || stamp(value)

export function scheduleInput(input: ScheduleInput, people: Member[]): ScheduleInput {
  check(people.some(m => m.id === input.memberId) && Number.isInteger(input.minute) &&
    input.minute >= 0 && input.minute < 1440 && input.minute % timeStep === 0)
  const when = input.when
  let recurrence: ScheduleInput['when']
  switch (when.kind) {
    case 'daily': recurrence = { kind: 'daily' }; break
    case 'weekly':
      check(Array.isArray(when.days) && when.days.length && new Set(when.days).size === when.days.length &&
        when.days.every(day => Number.isInteger(day) && day >= 0 && day < 7))
      recurrence = { kind: 'weekly', days: [...when.days].sort() }
      break
    case 'monthly':
      check(Number.isInteger(when.day) && when.day >= 1 && when.day <= monthDayLimit)
      recurrence = { kind: 'monthly', day: when.day }
      break
    default: throw Error('Invalid recurrence')
  }
  return { text: text(input.text), memberId: input.memberId, when: recurrence, minute: input.minute }
}

export function todoInput(input: TodoInput, people: Member[]): TodoInput {
  check(input.due === undefined || validDate(input.due))
  check(input.memberId === undefined || people.some(m => m.id === input.memberId))
  return { text: text(input.text), due: input.due, memberId: input.memberId }
}

export function documentInput(input: DocumentInput, people: Member[]): DocumentInput {
  const members = input.members
  check(members === undefined || (Array.isArray(members) && new Set(members).size === members.length &&
    members.every(id => people.some(m => m.id === id))))
  return { title: text(input.title, documentTitleLimit), text: text(input.text, documentTextLimit), members: members?.slice() }
}

function list<T extends { id: string }, U>(items: T[] | undefined, limit: number, validate: (item: T) => U) {
  if (items === undefined) return
  check(Array.isArray(items) && items.length <= limit && new Set(items.map(item => text(item.id))).size === items.length)
  return items.map(validate)
}

export function validateShop(value: Shop | undefined, members: Member[], tasks: Task[], former: Member[] = []): Shop | undefined {
  if (value === undefined) return
  check(value && typeof value === 'object' && !Array.isArray(value))
  const { checkedAt, todayOpen, backupAt, backupSince, backupDismissedAt } = value
  check(optionalStamp(checkedAt) && optionalStamp(backupAt) && optionalStamp(backupSince) && optionalStamp(backupDismissedAt) && optionalFlag(todayOpen))
  const schedules = list(value.schedules, scheduleLimit, (job): Schedule => {
    const { id, since, paused, missed, lastRun, pendingTask, failures } = job
    check(stamp(since) && optionalFlag(paused) && optionalFlag(missed) &&
      (lastRun === undefined || validDate(lastRun)) &&
      (pendingTask === undefined || tasks.some(task => task.id === pendingTask && task.scheduleId === id)) &&
      (failures === undefined || Number.isInteger(failures) && failures >= 0 && failures <= failureLimit &&
        (failures < failureLimit || paused)))
    return { ...scheduleInput(job, members), id, since, paused, missed, lastRun, pendingTask, failures }
  })
  const todos = list(value.todos, Infinity, (item): Todo => {
    const { id, done, taskId } = item
    check(optionalFlag(done) && (taskId === undefined || text(taskId)))
    return { ...todoInput(item, members), id, done, taskId }
  })
  check(!todos || todos.filter(item => !item.done).length <= openTodoLimit)
  const documents = list(value.documents, documentLimit, (doc): ReferenceDocument => {
    check(stamp(doc.editedAt))
    return { ...documentInput(doc, [...members, ...former]), id: doc.id, editedAt: doc.editedAt }
  })
  return { schedules, todos, documents, checkedAt, todayOpen, backupAt, backupSince, backupDismissedAt }
}

export function settleSchedule(shop: Shop | undefined, task: Task, ok: boolean) {
  const job = shop?.schedules?.find(job => job.pendingTask === task.id)
  if (!job) return
  delete job.pendingTask
  job.failures = ok ? 0 : (job.failures ?? 0) + 1
  if (job.failures >= failureLimit) job.paused = true
}
