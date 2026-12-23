import { instructionsLimit, type Hire, type Language, type Profile } from './model'

import { departments, isDepartment, type Department } from './departments'

// ponytail: keep custom role titles and descriptions short enough for desks and the planner roster.
export const customTitleLimit = 20
export const customWorkLimit = 300
export const customRoleId = /^custom:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
export type CustomPosition = { department: Department; title: string; work: string }

export function validateCustomPosition(value: unknown): CustomPosition {
  const { department, title, work } = (value ?? {}) as CustomPosition
  function field(text: unknown, max: number): string {
    if (typeof text !== 'string' || !text.trim() || text.length > max ||
        /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f]/.test(text))
      throw Error('Invalid custom position')
    return text.trim()
  }
  if (!isDepartment(department)) throw Error('Invalid department')
  if (typeof title === 'string' && title.includes('\n')) throw Error('Invalid title')
  return { department, title: field(title, customTitleLimit), work: field(work, customWorkLimit) }
}

export function memberRole(member: Pick<Hire, 'roleId' | 'customPosition'>, packs?: { roles: Role[] }[]): Role | undefined {
  const position = member.customPosition
  if (!position) return findRole(member.roleId, packs)
  const { department, title, work } = position
  const safe = (text: string) => text.replace(/<(?=\/?quoted-conversation>)/gi, '＜')
  const jobs = roles.filter(job => job.department === department)
  const common = jobs[0]?.wontDo.filter(limit => jobs.every(job => job.wontDo.some(item =>
    item['zh-TW'] === limit['zh-TW'] && item.en === limit.en))) ?? []
  return {
    id: member.roleId, department, icon: department,
    name: { 'zh-TW': title, en: title },
    summary: { 'zh-TW': work, en: work },
    does: [{ 'zh-TW': work, en: work }],
    wontDo: common.length ? common : [
      { 'zh-TW': '只寫草稿，不代替老闆送出', en: 'Write drafts only. Leave sending to the owner' },
      { 'zh-TW': '不承諾價格、交期和退款', en: 'Leave prices, delivery dates and refunds for the owner to confirm' },
      { 'zh-TW': '缺少的事實標明待確認', en: 'Mark missing facts for confirmation' },
    ],
    instructions: {
      'zh-TW': `你是${departments[department].name['zh-TW']}的${safe(title)}。負責以下工作：${safe(work)}。依照老闆提供的資料撰寫草稿，缺少的事實標明待確認。`,
      en: `You are the ${safe(title)} on the ${departments[department].name.en} team. Your responsibilities: ${safe(work)}. Draft using the information the owner provides and mark missing facts for confirmation.`,
    },
  }
}

export function customInstructions(value: unknown, defaultText?: string) {
  if (value === undefined) return
  if (typeof value !== 'string' || value.length > instructionsLimit) throw Error('Invalid instructions')
  return value === defaultText ? undefined : value
}

export type Text = Record<Language, string>
export type Role = {
  id: string
  department: string
  icon: string
  name: Text
  summary: Text
  does: Text[]
  wontDo: Text[]
  instructions: Text
  channel?: string
}
export const filled = (s: unknown) => typeof s === 'string' && !!s.trim() && s.length <= 4000
export function bilingual(value: Text) {
  return filled(value?.en) && filled(value?.['zh-TW'])
}
export function validateRole(value: unknown): Role {
  const r = value as Role
  if (
    !r ||
    ![r.id, r.department, r.icon].every(filled) ||
    ![r.name, r.summary, r.instructions].every(bilingual) ||
    ![r.does, r.wontDo].every((a) => Array.isArray(a) && a.length && a.every(bilingual)) ||
    (r.channel !== undefined && !filled(r.channel))
  )
    throw Error('Invalid role')
  const department = r.department === 'office' ? 'operations'
    : r.department === 'shop' ? 'commerce' : r.department === 'social' ? 'support' : r.department
  return department === r.department ? r : { ...r, department }
}
export const roles = Object.values(
  import.meta.glob('../../resources/roles/*.json', { eager: true, import: 'default' }),
).map(validateRole)
export function findRole(id: string, packs: { roles: Role[] }[] = []) {
  return roles.find(r => r.id === id) ?? packs.flatMap(p => p.roles).find(r => r.id === id)
}
export function role(id: string, packs?: { roles: Role[] }[]) {
  const match = findRole(id, packs)
  if (!match) throw Error('Unknown role')
  return match
}
export const suggested: Record<Profile['businessKind'], string[]> = {
  retail: ['line', 'aftersales', 'books'],
  ecommerce: ['shopee', 'orders', 'social'],
  groupbuy: ['orders', 'shipping', 'line'],
  restaurant: ['social', 'purchasing', 'line'],
  streetfood: ['purchasing', 'social', 'books'],
  beauty: ['instagram', 'followup', 'visual'],
  tutoring: ['line', 'admin', 'study'],
  clinic: ['admin', 'line', 'books'],
  studio: ['brand', 'proposal', 'billing'],
  lodging: ['line', 'social', 'admin'],
  agent: ['outreach', 'followup', 'social'],
  freelance: ['proposal', 'billing', 'social'],
  services: ['outreach', 'admin', 'billing'],
  factory: ['quality', 'shipping', 'billing'],
  farm: ['orders', 'shipping', 'social'],
  startup: ['planner', 'brand', 'books'],
  personal: ['secretary', 'planner', 'it'],
  other: ['marketing', 'admin', 'line'],
  marketing: ['marketing', 'ads', 'visual'],
  creator: ['social', 'seo', 'visual'],
  productdesign: ['layout', 'visual', 'proposal'],
  webbrand: ['brand', 'web', 'seo'],
}
