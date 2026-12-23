import type { SafeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { hasPaymentWork, taipeiDate, validAmount, validLast, validDate, type Ledger, type FinanceAction, type FinanceView, type Entry } from '../shared/finance'
import { bankUrl } from './bankGuard'
import { write } from './packs'

const day = 86400000
const empty = (): Ledger => ({ entries: [], deposits: [], automatic: false })
function check(value: unknown): asserts value {
  if (!value) throw Error('Invalid finance action')
}
function clean(value: string, max: number) {
  check(typeof value === 'string' && value.length <= max && !/[\u0000\u202a-\u202e\u2066-\u2069]/.test(value))
  return value.trim()
}

// Calculate both directions before assigning anything. A second import can turn a
// suggestion into a conflict. Owner-confirmed payments always reserve their deposit.
export function reconcile(state: Ledger, incoming = new Set<string>()) {
  const used = new Set<string>()
  const byAmount = new Map<number, Entry[]>()
  for (const e of state.entries) {
    if (e.status === 'paid') {
      if (e.depositId) used.add(e.depositId)
    } else if (e.status !== 'cancelled') {
      e.status = 'waiting'
      delete e.depositId
      if (!byAmount.has(e.amount)) byAmount.set(e.amount, [])
      byAmount.get(e.amount)!.push(e)
    }
  }
  const counts = new Map<Entry, number>()
  const groups = []
  for (const deposit of state.deposits) {
    if (used.has(deposit.id)) continue
    const date = Date.parse(deposit.date)
    const candidates = byAmount.get(deposit.amount)?.filter(e => {
      const delta = date - Date.parse(taipeiDate(e.created))
      return delta >= -day && delta <= 14 * day && (!e.last || !deposit.last || e.last === deposit.last) &&
        !deposit.rejected.includes(e.id)
    })
    if (!candidates?.length) continue
    for (const e of candidates) counts.set(e, (counts.get(e) ?? 0) + 1)
    groups.push({ deposit, candidates })
  }
  const choices: FinanceView['choices'] = []
  for (const { deposit, candidates } of groups) {
    const e = candidates[0]
    if (candidates.length !== 1 || counts.get(e) !== 1) {
      choices.push({ deposit, ids: candidates.map(c => c.id) })
    } else {
      e.depositId = deposit.id
      e.status = state.automatic && incoming.has(deposit.id) && e.last && deposit.last === e.last ? 'paid' : 'possible'
    }
  }
  return choices
}

export type Storage = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'> &
  Partial<Pick<SafeStorage, 'getSelectedStorageBackend'>>

export function requireEncryption(storage: Storage) {
  check(storage.isEncryptionAvailable() && storage.getSelectedStorageBackend?.() !== 'basic_text')
}
export const depositCutoff = () => taipeiDate(Date.now() - 180 * day)

export function financeStore(root: string, storage: Storage, test = false) {
  const file = join(root, 'finance.bin')
  function load(): Ledger {
    requireEncryption(storage)
    return existsSync(file) ? JSON.parse(storage.decryptString(readFileSync(file))) : empty()
  }
  function run(a: FinanceAction, lineItem?: (id: string) => boolean): FinanceView {
    if (a.type === 'clear') {
      rmSync(file + '.tmp', { force: true })
      rmSync(file, { force: true })
      return { ...empty(), choices: [] }
    }
    const data = load()
    const cutoff = depositCutoff()
    const kept = data.deposits.filter(d => d.date >= cutoff)
    const pruned = kept.length !== data.deposits.length
    if (pruned) {
      data.deposits = kept
      const ids = new Set(kept.map(d => d.id))
      for (const e of data.entries) if (e.depositId && !ids.has(e.depositId)) delete e.depositId
    }
    const incoming = new Set<string>()
    const entry = 'id' in a && data.entries.find(e => e.id === a.id)
    switch (a.type) {
      case 'read': break
      case 'save': {
        const { name, amount, last, note, lineId } = a.payment
        check(clean(name, 160) && validAmount(amount) && validLast(last))
        const fields = { name: name.trim(), amount, last, note: clean(note, 1000) }
        if (a.id !== undefined) {
          check(entry && entry.status !== 'cancelled' && entry.status !== 'paid')
          Object.assign(entry, fields)
        } else {
          check(lineId === undefined || (typeof lineId === 'string' && lineItem?.(lineId)))
          data.entries.unshift({ ...fields, lineId, id: randomUUID(), status: 'waiting', created: Date.now() })
        }
        break
      }
      case 'cancel':
        check(entry && ['waiting', 'possible'].includes(entry.status))
        entry.status = 'cancelled'
        delete entry.depositId
        break
      case 'import': {
        check(Array.isArray(a.rows) && a.rows.length && a.rows.length <= 20000)
        const seen = new Set(data.deposits.map(d => d.source))
        const deposits: Ledger['deposits'] = []
        for (const row of a.rows) {
          const { date, amount, last, source } = row
          check(validDate(date) && date >= cutoff && Number.isSafeInteger(amount) && amount > 0 && validLast(last))
          const memo = clean(row.memo, 1000)
          if ('source' in row) {
            check(typeof source === 'string' && /^mail:[0-9a-f]{32}:\d{1,3}$/.test(source))
            if (seen.has(source)) continue
            seen.add(source)
          }
          const id = randomUUID()
          incoming.add(id)
          deposits.push({ id, date, amount, last, memo, ...(source && { source }), rejected: [] })
        }
        data.deposits = [...deposits, ...data.deposits]
        break
      }
      case 'confirm':
      case 'reject': {
        const choices = reconcile(data)
        const deposit = data.deposits.find(d => d.id === a.depositId)
        check(entry && deposit && ((entry.status === 'possible' && entry.depositId === deposit.id) ||
          choices.some(c => c.deposit === deposit && c.ids.includes(entry.id))))
        if (a.type === 'reject') deposit.rejected.push(entry.id)
        else { entry.status = 'paid'; entry.depositId = deposit.id }
        break
      }
      case 'auto':
        check(typeof a.enabled === 'boolean')
        data.automatic = a.enabled
        break
      case 'enable':
        check(Array.isArray(a.checks) && a.checks.length === 3 && [0, 1, 2].every(i => a.checks[i] === true))
        data.acknowledged = Date.now()
        break
      case 'disable': delete data.acknowledged; break
      case 'address': {
        const bank = bankUrl(a.url, test)
        check(data.acknowledged && bank && a.host === bank.url.hostname && !bank.url.search && !bank.url.hash)
        data.address = bank.url.href
        break
      }
      case 'open': check(data.acknowledged && data.address && bankUrl(data.address, test)); break
      case 'receipt': check(entry && entry.status === 'paid'); break
      default: throw Error('Invalid action')
    }
    const choices = reconcile(data, incoming)
    if (pruned || incoming.size || !['read', 'open', 'receipt', 'import'].includes(a.type))
      write(file, storage.encryptString(JSON.stringify(data)))
    return { ...data, choices }
  }
  return Object.assign(run, {
    hasDuty: () => existsSync(file) && hasPaymentWork(load()),
    waiting: () => existsSync(file)
      ? load().entries.filter(entry => entry.status === 'waiting' || entry.status === 'possible').length : undefined,
  })
}
