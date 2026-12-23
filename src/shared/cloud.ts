import type { Role, Text } from './roles'

// ponytail: keep work prompts inside the built-in AI request limit.
export const workPromptLimit = 24_000
export const cloudUrl = 'https://laobanhao.pages.dev'
export const siteUrl = 'https://laobanhao.pages.dev'

export type Template = { id: string; title: Text; prompt: Text; roleId?: string }
export type Pack = {
  id: string
  version: number
  name: Text
  summary: Text
  businessKind?: string
  roles: Role[]
  suggested?: string[]
  templates: Template[]
}
export type Account = {
  reading: boolean
  seats?: number
  freeLeftToday: number
  freeDailyLimit: number
  points: number
  packs: Pick<Pack, 'id' | 'version' | 'name'>[]
}
export type CloudView = { account?: Account; seats?: number; packs: Pack[]; packError: boolean }
