import type { DepositRow } from './deposits'
import type { OfficeView } from './model'
import { memberRole } from './roles'

export type Payment = { name: string; amount: number; last: string; note: string; lineId?: string }
export type Entry = Payment & {
  id: string; created: number; status: 'waiting' | 'possible' | 'paid' | 'cancelled'; depositId?: string
}
export type Deposit = DepositRow & { id: string; rejected: string[] }
export type Ledger = {
  entries: Entry[]; deposits: Deposit[]; automatic: boolean; acknowledged?: number; address?: string
}
export type MailIssue = 'mailAuth' | 'mailNetwork'
export type MailView = { user: string; senders: string[]; checked?: number; skipped: number; error?: MailIssue }
export type FinanceView = Ledger & { mail?: MailView; choices: { deposit: Deposit; ids: string[] }[] }
export type FinanceAction =
  | { type: 'mail'; user: string; pass: string; senders: string[]; checks: boolean[] }
  | { type: 'mailOff' | 'mailCheck' }
  | { type: 'read' | 'clear' | 'disable' | 'open' }
  | { type: 'save'; id?: string; payment: Payment }
  | { type: 'cancel' | 'receipt'; id: string }
  | { type: 'confirm' | 'reject'; id: string; depositId: string }
  | { type: 'import'; rows: DepositRow[] }
  | { type: 'auto'; enabled: boolean }
  | { type: 'enable'; checks: boolean[] }
  | { type: 'address'; url: string; host: string }

export function hasPaymentWork(data: Ledger) {
  return !!data.acknowledged || data.entries.some(entry => entry.status === 'waiting' || entry.status === 'possible')
}

export function bookkeeper(data: OfficeView) {
  return data.members.find(m => m.id === data.dutyOwners?.payments) ?? data.members.find(m => m.roleId === 'books' ||
    /^(books|bookkeeping|記帳)$/i.test(memberRole(m, data.cloud?.packs)?.channel ?? '')) ??
    data.members.find(m => m.isAssistant)!
}

export const taipeiDate = (ms: number) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10)
export const validAmount = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 9999999
export const validLast = (s: string) => typeof s === 'string' && (s === '' || /^\d{5}$/.test(s))
export function validDate(s: string) {
  return typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s)
}
