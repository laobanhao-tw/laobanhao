import { instructionsLimit, type Language, type Profile } from './model'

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
  online: ['orders', 'line', 'aftersales'],
  shopee: ['shopee', 'line', 'campaign'],
  restaurant: ['social', 'purchasing', 'line'],
  beauty: ['instagram', 'followup', 'visual'],
  tutoring: ['line', 'admin', 'study'],
  clinic: ['admin', 'line', 'books'],
  studio: ['brand', 'proposal', 'billing'],
  services: ['outreach', 'admin', 'billing'],
  personal: ['secretary', 'planner', 'study'],
  other: ['marketing', 'admin', 'line'],
}
