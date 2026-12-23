import type { ReplyUsage, Shop, ShopAction } from './shop'
import type { CustomPosition } from './roles'
import type { Reading } from './screenshots'
import type { Business, BusinessNote } from './business'
import type { FinanceAction, FinanceView, MailIssue } from './finance'
import type { DepositRow } from './deposits'
import type { Account, CloudView } from './cloud'

export const engines = ['builtin', 'demo', 'claude', 'chatgpt', 'antigravity', 'deepseek'] as const
export const kindGroups = [
  ['salesAndFood', ['retail', 'ecommerce', 'groupbuy', 'restaurant', 'streetfood']],
  ['appointmentsAndServices', ['beauty', 'tutoring', 'clinic', 'studio', 'lodging', 'agent', 'freelance', 'services']],
  ['productionAndPersonal', ['factory', 'farm', 'startup', 'personal', 'other']],
  ['marketingAndCreative', ['marketing', 'creator', 'productdesign', 'webbrand']],
] as const
export const kinds = kindGroups.map(([, options]) => options).flat()
export function migrateBusinessKind(kind: Profile['businessKind'] | 'shopee' | 'online'): Profile['businessKind'] {
  return kind === 'shopee' || kind === 'online' ? 'ecommerce' : kind
}
export const freeSeats = 3
export function seatLimit(seats?: number) {
  return seats !== undefined && Number.isSafeInteger(seats) ? Math.max(freeSeats, seats) : freeSeats
}
export function remainingSeats(members: Member[], seats?: number) {
  return seatLimit(seats) - members.filter(m => !m.isAssistant).length
}
export const furnishings = ['plant', 'sofa', 'bookshelf', 'dispenser', 'whiteboard', 'rug'] as const
export const helpPages = {
  appPasswords: 'https://myaccount.google.com/apppasswords',
  lineManager: 'https://manager.line.biz/',
  lineDevelopers: 'https://developers.line.biz/console/',
  updates: 'https://github.com/laobanhao-tw/laobanhao/releases/latest',
  claude: 'https://claude.ai/download',
  chatgpt: 'https://openai.com/codex/',
  antigravity: 'https://antigravity.google/download',
  deepseek: 'https://platform.deepseek.com/api_keys',
}
export const shirts = ['#009e93', '#2864ea', '#f0472d', '#ffad09', '#8a40da', '#ed3986', '#13acd9', '#76b91d', '#b22245', '#4047bb']
export const legacyShirts = [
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
export type Availability = Record<Exclude<Engine, 'builtin'>, boolean> & { builtin?: boolean }
export type Language = 'zh-TW' | 'en'
export type Profile = {
  ownerName: string
  businessName: string
  businessKind: (typeof kinds)[number]
  language: Language
  defaultEngine: Engine
  usePoints?: boolean
  business?: Business
  businessNudgeDismissed?: boolean
  notifyOnCompletion?: boolean
  firstDay?: { submitted?: boolean; reviewed?: boolean; dismissed?: boolean; completed?: boolean }
}
export type Look = { seed: number; shirt: string }
export type Tile = { x: number; y: number }
export type Decoration = { id: string; kind: (typeof furnishings)[number]; desk: Tile }
export const claudeModels = ['opus', 'sonnet', 'haiku'] as const
export const instructionsLimit = 2000
export const validModelName = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/.test(value)
export const hasModelChoice = (engine: Engine) => engine !== 'builtin' && engine !== 'demo'
export type Hire = { name: string; roleId: string; customPosition?: CustomPosition; engine?: Engine; model?: string; instructions?: string; screenshotInstructions?: [start: number, end: number]; memory?: string[]; look: Look }
export type Member = Hire & { id: string; isAssistant: boolean; desk: Tile }
export type Status = 'working' | 'done' | 'problem'
export type Failure = {
  engine: Engine
  kind: 'engineMissing' | 'engineSignIn' | 'engineProvider' | 'engineTimeout' | 'engineEmpty' | 'engineKey' | 'unchanged'
    | 'paidOnly' | 'allowanceAccount' | 'allowanceGlobal' | 'cloudBusy' | 'cloudNetwork' | 'tooLong' | 'badCode' | 'redeemSlow' | 'accountSlow'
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
  screenshotText?: string
  createdAt: string
  status: Status | 'queued'
  topic?: number
  scheduleId?: string
  directTo?: string
  originalRecipient?: string
  interrupted?: boolean
  notified?: boolean
  phase?: 'planning' | 'summary'
  steps: Step[]
  summary: string
  failure?: Failure
}
export type OwnerQuestion = { q: string; options: string[]; suggested?: string }
export type Revision = { instruction: string } | { answers: string[] }
export type Draft = {
  id: string
  taskId: string
  memberId: string
  title: string
  body: string
  channel?: string
  status: 'new' | 'approved' | 'dismissed'
  questions?: OwnerQuestion[]
  versions?: string[]
  revising?: boolean
  revisionFailure?: Failure
  omittedDocuments?: string[]
}
export type Duty = 'line' | 'payments'
export type Office = {
  shop?: Shop
  formerMembers?: Member[]
  dutyOwners?: Partial<Record<Duty, string>>
  topic?: number
  profile: Profile | null
  members: Member[]
  furniture: Decoration[]
  tasks: Task[]
  drafts: Draft[]
}
export type UpdateState = {
  status: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'manual' | 'error'
  version?: string
  notes?: string[]
  percent?: number
}
export type LineSettings = { automatic: boolean; holding: string; links: string[] }
export type LineIssue = 'lineFailed' | 'lineCustomerLimit' | 'lineDailyLimit' | 'lineReconnect' | 'lineQuotaError' |
  'lineNetwork' | 'lineOff' | 'linePaused' | 'lineInvalid' | 'lineChanged' | 'lineClear' | 'lineStorage'
export type LineItem = {
  id: string; name: string; memberId: string; message: string; draft: string
  omittedDocuments?: string[]
  replyUntil: number; status: 'new' | 'dismissed'; error?: LineIssue; drafting?: boolean
}
export type LineSent = {
  id: string; name: string; message: string; text: string; time: number
  route: 'reply' | 'push' | 'broadcast'; automatic: boolean; holding: boolean
}
export type LineView = LineSettings & {
  name: string; basicId: string; active: boolean; paused: boolean; dropped: number
  left?: number | null; issue?: LineIssue; items: LineItem[]; sent: LineSent[]; today: number; cap: number
}
export type LineAction =
  | { type: 'connect'; channelId: string; secret: string; automatic: boolean; website: string }
  | { type: 'setup'; automatic: boolean; website: string }
  | { type: 'retry' | 'disconnect' | 'quota' }
  | { type: 'settings'; settings: LineSettings }
  | { type: 'pause'; paused: boolean }
  | { type: 'skip'; id: string; text: string }
  | { type: 'send'; id: string; text: string; route: 'reply' | 'push' }
  | { type: 'broadcast'; id: string; text: string }
export type OfficeView = Office & { shopDesktop?: boolean; shopNow?: number; usage?: ReplyUsage; paymentsWaiting?: number; liveDuties?: Duty[]; canSee?: boolean; line?: LineView; pricing?: string; cloud?: CloudView; currentVersion?: string; update?: UpdateState }
export type API = {
  shop(action: ShopAction): Promise<void>
  backup?(action: 'save' | 'restore'): Promise<'saved' | 'restored' | 'cancelled' | 'backupVersion' | 'backupSize' | 'backupInvalid' | 'backupBusy'>
  bankHost?(url: string): Promise<string>
  finance?(action: FinanceAction): Promise<FinanceView | MailIssue>
  onBankPreview?(receive: (rows: DepositRow[]) => void): () => void
  line(action: LineAction): Promise<LineIssue | undefined>
  account(): Promise<Account | Failure['kind']>
  redeem(code: string): Promise<Account | Failure['kind']>
  hireTeam(packId: string): Promise<void>
  read(): Promise<OfficeView>
  checkUpdate(): Promise<void>
  installUpdate(): Promise<void>
  detect(): Promise<Availability>
  openHelp(url: string): Promise<void>
  saveKey(key: string): Promise<void>
  setup(profile: Profile, team: Hire[]): Promise<void>
  settings(language: Language, engine: Engine, usePoints?: boolean, notifyOnCompletion?: boolean): Promise<void>
  member(hire: Hire, id?: string): Promise<void>
  addFurniture(kind: Decoration['kind']): Promise<void>
  removeFurniture(id: string): Promise<void>
  move(id: string, tile: Tile): Promise<void>
  saveBusiness(business: Business, originalNotes?: BusinessNote[]): Promise<void>
  dismissFirstDay(): Promise<void>
  organizeBusiness(text: string): Promise<Business | undefined>
  see(input: Reading): Promise<{ text: string } | { error: Failure['kind'] | 'screenshotUnavailable' }>
  submit(text: string, screenshotText?: string, memberId?: string): Promise<'queueFull' | undefined>
  newTopic(): Promise<void>
  cancelTask(id: string): Promise<void>
  redoTask(id: string): Promise<void>
  leaveMember(id: string, replacement?: string): Promise<void>
  retryStep(taskId: string, index: number): Promise<void>
  reviseDraft(id: string, body: string, revision: Revision): Promise<boolean>
  skipQuestions(id: string): Promise<void>
  remember(id: string, rule: string): Promise<void>
  copyDraft(id: string, body: string): Promise<void>
  draft(id: string, body: string, status: Draft['status']): Promise<void>
  onChange(listener: (office: OfficeView) => void): () => void
}
declare global {
  interface Window {
    office: API
  }
}
