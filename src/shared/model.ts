export const engines = ['demo', 'claude', 'chatgpt', 'antigravity', 'deepseek'] as const
export const kinds = ['retail', 'online', 'restaurant', 'services', 'other'] as const
export const shirts = [
  '#11796e',
  '#23639a',
  '#ce5737',
  '#d59723',
  '#8159a4',
  '#be5278',
  '#536678',
  '#56813b',
  '#854d33',
  '#324250',
]
export type Engine = (typeof engines)[number]
export type Availability = Record<Engine, boolean>
export type Language = 'zh-TW' | 'en'
export type Profile = {
  ownerName: string
  businessName: string
  businessKind: (typeof kinds)[number]
  language: Language
  defaultEngine: Engine
}
export type Look = { seed: number; shirt: string }
export type Tile = { x: number; y: number }
export type Hire = { name: string; roleId: string; engine: Engine; look: Look }
export type Member = Hire & { id: string; isAssistant: boolean; desk: Tile }
export type Status = 'working' | 'done' | 'problem'
export type Failure = {
  engine: Engine
  kind: 'engineMissing' | 'engineSignIn' | 'engineProvider' | 'engineTimeout' | 'engineEmpty' | 'engineKey'
}
export type Step = {
  memberId: string
  instruction: string
  status: Status | 'idle'
  result: string
  failure?: Failure
}
export type Task = {
  id: string
  text: string
  createdAt: string
  status: Status
  steps: Step[]
  summary: string
  failure?: Failure
}
export type Draft = {
  id: string
  taskId: string
  memberId: string
  title: string
  body: string
  channel?: string
  status: 'new' | 'approved' | 'dismissed'
}
export type Office = { profile: Profile | null; members: Member[]; tasks: Task[]; drafts: Draft[] }
export type API = {
  read(): Promise<Office>
  detect(): Promise<Availability>
  saveKey(key: string): Promise<void>
  setup(profile: Profile, team: Hire[]): Promise<void>
  settings(language: Language, engine: Engine): Promise<void>
  member(hire: Hire, id?: string): Promise<void>
  move(id: string, tile: Tile): Promise<void>
  submit(text: string): Promise<void>
  copyDraft(id: string, body: string): Promise<void>
  draft(id: string, body: string, status: Draft['status']): Promise<void>
  onChange(listener: (office: Office) => void): () => void
}
declare global {
  interface Window {
    office: API
  }
}
