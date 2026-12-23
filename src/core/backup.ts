import type { Office } from '../shared/model'
import { validateBusiness } from './business'
import { validateShop } from './shop'
import { validateCustomPosition } from '../shared/roles'

const version = 1
// ponytail: an office backup must fit inside 20 MB, including when read from a growing file.
export const backupBytes = 20_000_000
export class BackupError extends Error {
  constructor(readonly kind: 'backupVersion' | 'backupSize' | 'backupInvalid') { super(kind) }
}

function pick<T extends object, K extends keyof T>(value: T, ...keys: K[]): Pick<T, K> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BackupError('backupInvalid')
  return Object.fromEntries(keys.filter(key => Object.hasOwn(value, key)).map(key => {
    const field = value[key]
    const scalar = (part: unknown) => typeof part === 'string' || typeof part === 'boolean' || typeof part === 'number'
    if (field !== undefined && !(Array.isArray(field) ? field.every(scalar) : scalar(field)))
      throw new BackupError('backupInvalid')
    return [key, field]
  })) as Pick<T, K>
}

function backupOffice(office: Office): Office {
  // Use an allowlist at every level. Account, LINE, mailbox, finance, and local usage
  // are separate stores. Never serialize a view, an integration, or an unknown field.
  const member = (m: Office['members'][number]) => ({
    ...pick(m, 'id', 'isAssistant', 'name', 'roleId', 'engine', 'model', 'instructions', 'screenshotInstructions', 'memory'),
    customPosition: m.customPosition === undefined ? undefined : validateCustomPosition(m.customPosition),
    look: pick(m.look, 'seed', 'shirt'), desk: pick(m.desk, 'x', 'y'),
  })
  const failure = (f: Office['tasks'][number]['failure']) => f === undefined ? undefined : pick(f, 'engine', 'kind')
  const business = validateBusiness(office.profile?.business)
  // Payment instructions can contain account numbers. Receipt drafts belong to finance.
  if (business) delete business.payment
  const profile = office.profile === null ? null : {
    ...pick(office.profile, 'ownerName', 'businessName', 'businessKind', 'language', 'defaultEngine', 'usePoints',
      'businessNudgeDismissed', 'notifyOnCompletion'),
    business,
    firstDay: office.profile.firstDay === undefined ? undefined :
      pick(office.profile.firstDay, 'submitted', 'reviewed', 'dismissed', 'completed'),
  }
  const members = office.members.map(member)
  const formerMembers = office.formerMembers === undefined ? undefined : office.formerMembers.map(member)
  const tasks = office.tasks.map(task => ({
    ...pick(task, 'id', 'text', 'screenshotText', 'createdAt', 'status', 'topic', 'scheduleId', 'directTo',
      'originalRecipient', 'interrupted', 'notified', 'summary'),
    failure: failure(task.failure),
    steps: task.steps.map(step => ({
      ...pick(step, 'memberId', 'instruction', 'status', 'result'), failure: failure(step.failure),
    })),
  }))
  return {
    ...pick(office, 'topic'), profile, members, formerMembers, tasks,
    furniture: office.furniture.map(item => ({ ...pick(item, 'id', 'kind'), desk: pick(item.desk, 'x', 'y') })),
    drafts: office.drafts.filter(draft => draft.taskId !== '').map(draft => ({
      ...pick(draft, 'id', 'taskId', 'memberId', 'title', 'body', 'channel', 'status', 'versions', 'revising', 'omittedDocuments'),
      revisionFailure: failure(draft.revisionFailure),
      questions: draft.questions === undefined ? undefined : draft.questions.map(question => pick(question, 'q', 'options', 'suggested')),
    })),
    shop: validateShop(office.shop, members, tasks, formerMembers),
  }
}

export function writeBackup(office: Office) {
  const json = JSON.stringify({ version, office: backupOffice(office) })
  if (new TextEncoder().encode(json).length > backupBytes) throw new BackupError('backupSize')
  return json
}

export function parseBackup(json: string, loadOffice: (data: Office) => Office) {
  if (new TextEncoder().encode(json).length > backupBytes) throw new BackupError('backupSize')
  try {
    const data = JSON.parse(json)
    if (Number.isSafeInteger(data?.version) && data.version > version) throw new BackupError('backupVersion')
    if (data?.version !== version) throw new BackupError('backupInvalid')
    return loadOffice(backupOffice(data.office))
  } catch (error) {
    if (error instanceof BackupError) throw error
    throw new BackupError('backupInvalid')
  }
}
