import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ImapFlow } from 'imapflow'
import PostalMime, { addressParser } from 'postal-mime'
import { parseNotices, type DepositRow } from '../shared/deposits'
import { taipeiDate, validDate, type FinanceAction, type MailView } from '../shared/finance'
import { depositCutoff, requireEncryption, type financeStore, type Storage } from './finance'
import { write } from './packs'

type Cursor = { validity: string; uid: number }
type Settings = MailView & Cursor & { pass: string; acknowledged: number }
type Message = { uid: number; raw: Uint8Array }
export type MailSource = (auth: { user: string; pass: string }, since: Date, senders: string[],
  after: Cursor | undefined, signal: AbortSignal) => Promise<{ validity: string; messages: Message[] }>

const batch = 50 // ponytail: drain a busy inbox oldest first, 50 messages per check.
const limit = 200 * 1024 // ponytail: skip notices over 200 KB before downloading their bodies.
const interval = 5 * 60_000
const gmail: MailSource = async (auth, since, senders, after, signal) => {
  // ponytail: Gmail and Google Workspace only. The endpoint is never configurable.
  const client = new ImapFlow({
    host: 'imap.gmail.com', port: 993, secure: true, doSTARTTLS: false, logger: false, auth,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    connectionTimeout: 30_000, greetingTimeout: 30_000, socketTimeout: 30_000, disableAutoIdle: true,
  })
  const close = () => client.close()
  client.on('error', close)
  signal.addEventListener('abort', close, { once: true })
  try {
    await client.connect()
    const lock = await client.getMailboxLock('INBOX', { readOnly: true })
    try {
      if (!client.mailbox || !client.mailbox.readOnly) throw Error()
      const validity = client.mailbox.uidValidity.toString()
      const uid = after?.validity === validity ? after.uid : 0
      const ids = new Set<number>()
      for (const from of senders) {
        const found = await client.search({ since, from }, { uid: true })
        if (!found) throw Error()
        for (const id of found) if (id > uid) ids.add(id)
      }
      const page = [...ids].sort((a, b) => a - b).slice(0, batch)
      if (!page.length) return { validity, messages: [] }
      const sizes = await client.fetchAll(page, { size: true }, { uid: true })
      const small = sizes.filter(m => m.size !== undefined && m.size <= limit).map(m => m.uid)
      const bodies = small.length ? await client.fetchAll(small, { source: { maxLength: limit } }, { uid: true }) : []
      const byId = new Map(bodies.map(m => [m.uid, m.source]))
      // Empty placeholders advance the cursor past oversized or vanished messages.
      return { validity, messages: page.map(uid => ({ uid, raw: byId.get(uid) ?? new Uint8Array() })) }
    } finally { lock.release() }
  } finally {
    try { await client.logout() } catch { close() }
    signal.removeEventListener('abort', close)
  }
}

export function mailSource(packaged: boolean, dir = process.env.LAOBANHAO_MAIL_TEST): MailSource {
  if (packaged || !dir) return gmail
  return async ({ user, pass }, _since, _senders, after, signal) => {
    if (user !== 'owner@example.com' || pass !== 'abcdabcdabcdabcd') throw { authenticationFailed: true }
    const files = (await readdir(dir)).filter(f => f.endsWith('.eml')).sort()
    const start = after?.validity === 'fixture' ? after.uid : 0
    const messages: Message[] = []
    for (const name of files.slice(start, start + batch)) {
      const path = join(dir, name)
      const raw = (await stat(path)).size <= limit ? await readFile(path, { signal }) : new Uint8Array()
      messages.push({ uid: start + messages.length + 1, raw })
    }
    return { validity: 'fixture', messages }
  }
}

function address(value: string) {
  if (typeof value !== 'string' || value.length > 254 || value.startsWith('.') || value.includes('..') ||
      value.includes('.@') || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value))
    throw Error('Invalid address')
  return value.toLowerCase()
}

function settings({ user, pass, senders, checks }: Extract<FinanceAction, { type: 'mail' }>): Settings {
  if (!Array.isArray(checks) || checks.length !== 3 || ![0, 1, 2].every(i => checks[i] === true) ||
      typeof pass !== 'string' || !/^[a-z]{16}$/i.test(pass.replaceAll(' ', '')) ||
      !Array.isArray(senders) || senders.length < 1 || senders.length > 5) throw Error('Invalid mailbox')
  const list = Array.from(senders, address)
  if (new Set(list).size !== list.length) throw Error('Duplicate sender')
  return { user: address(user), pass: pass.replaceAll(' ', ''), senders: list, acknowledged: Date.now(),
    validity: '', uid: 0, skipped: 0 }
}

function verified(header: string, domain: string) {
  if (!/^\s*mx\.google\.com\s*;/i.test(header)) return false
  // Semicolons inside comments or quoted reasons do not start another method.
  const methods = header.toLowerCase().replace(/\([^()]*\)|"[^"]*"/g, ' ')
  if (/[()"]/.test(methods)) return false
  const results = methods.split(';').slice(1)
  const dmarc = results.filter(r => /^\s*dmarc\s*=/.test(r))
  if (dmarc.length !== 1) return false
  if (!/^\s*dmarc\s*=\s*pass(?:\s|$)/.test(dmarc[0])) return false
  const domains = [...dmarc[0].matchAll(/\sheader\.from\s*=\s*(\S+)/g)]
  return domains.length === 1 && domains[0][1] === domain
}

function htmlText(html: string) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    dollar: '$', comma: ',', colon: ':', minus: '−', plus: '+', thinsp: ' ', ensp: ' ', emsp: ' ' }
  return html.replace(/<!--.*?-->|<(script|style|head)\b[^>]*>.*?<\/\1\s*>/gis, ' ')
    .replace(/<\/?(?:br|p|div|tr|li)\b[^<>]*>/gi, '\n')
    .replace(/<\/?(?:span|strong|em|i|b|u|a)\b[^<>]*>/gi, '').replace(/<[^<>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (token, name: string) => {
      if (!name.startsWith('#')) return entities[name.toLowerCase()] ?? token
      const code = Number(name.slice(1).replace(/^x/i, '0x'))
      return code <= 0x10ffff ? String.fromCodePoint(code) : ' '
    })
}

async function notices(raw: Uint8Array, mail: Settings) {
  const end = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('latin1').search(/\r?\n\r?\n/)
  if (end < 0) return []
  const { headers } = await PostalMime.parse(raw.subarray(0, end))
  if (headers.some(h => h.key === 'x-gmail-fetch-info') ||
      !headers.some(h => h.key === 'received' && /(?:^|\s)by\s+mx\.google\.com(?=\s|;|$)/i.test(h.value))) {
    mail.skipped++
    return []
  }
  const from = headers.filter(h => h.key === 'from')
  if (from.length !== 1) return []
  const senders = addressParser(from[0].value)
  const sender = senders[0]?.address?.toLowerCase()
  if (senders.length !== 1 || !sender || !mail.senders.includes(sender)) return []
  const auth = headers.find(h => h.key === 'authentication-results')
  if (!verified(auth?.value ?? '', sender.split('@')[1])) {
    mail.skipped++
    return []
  }
  const message = await PostalMime.parse(raw, { forceRfc822Attachments: true })
  const text = message.text || htmlText(message.html ?? '')
  const stamp = Date.parse(message.date ?? '')
  const fallback = Number.isFinite(stamp) ? taipeiDate(stamp) : ''
  const cutoff = depositCutoff()
  const messageId = headers.find(h => h.key === 'message-id')?.value.trim().toLowerCase()
  const hash = createHash('sha256').update(messageId || raw).digest('hex').slice(0, 32)
  return parseNotices(text.slice(0, 20_000)).map((row, index) => ({
    ...row, date: row.date || fallback, memo: ('信箱 ' + row.memo).trim(),
    source: `mail:${hash}:${index}`,
  })).filter(row => validDate(row.date) && row.date >= cutoff && !row.memo.includes('\0'))
}

export function mailbox(root: string, storage: Storage, ledger: ReturnType<typeof financeStore>,
  source: MailSource, notify: () => void) {
  const file = join(root, 'mail.bin')
  let active: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let delay = interval
  let revoked = false

  function load(): Settings | undefined {
    if (!existsSync(file)) return
    requireEncryption(storage)
    const saved: Settings = JSON.parse(storage.decryptString(readFileSync(file)))
    if (revoked) saved.error = 'mailAuth'
    return saved
  }
  function stop() {
    clearTimeout(timer)
    active?.abort()
    active = undefined
    revoked = false
    delay = interval
  }
  function schedule(ms: number) {
    clearTimeout(timer)
    timer = setTimeout(() => {
      void run({ type: 'mailCheck' }).then(notify, notify)
    }, ms)
  }
  async function check(setup?: Settings) {
    let retry = !setup
    let success = false
    clearTimeout(timer)
    const controller = active = new AbortController()
    const { signal } = controller
    try {
      const mail = setup ?? load()
      if (!mail || mail.error === 'mailAuth') {
        retry = false
        return
      }
      requireEncryption(storage)
      const { user, pass, senders, validity, uid } = mail
      const since = new Date(Date.now() - 14 * 86400000)
      let result
      try {
        result = await source({ user, pass }, since, senders, validity ? { validity, uid } : undefined, signal)
      } catch (error) {
        if (signal.aborted) return
        mail.error = (error as { authenticationFailed?: boolean })?.authenticationFailed ? 'mailAuth' : 'mailNetwork'
        if (setup) return mail.error
        // Keep a rejected password stopped even if the error cannot be persisted.
        if (mail.error === 'mailAuth') revoked = true
      }
      if (signal.aborted) return
      const groups: DepositRow[][] = []
      if (result) {
        if (validity !== result.validity) mail.uid = 0
        mail.validity = result.validity
        const page = result.messages.filter(m => m.uid > mail.uid).sort((a, b) => a.uid - b.uid).slice(0, batch)
        for (const { uid, raw } of page) {
          if (signal.aborted) return
          if (uid <= mail.uid) continue
          mail.uid = uid
          if (!raw.byteLength || raw.byteLength > limit) continue
          try {
            const rows = await notices(raw, mail)
            if (rows.length) groups.push(rows)
          } catch { /* Discard malformed MIME without logging its contents. */ }
        }
        mail.checked = Date.now()
        delete mail.error
      }
      if (signal.aborted) return
      requireEncryption(storage)
      let encrypted = storage.encryptString(JSON.stringify(mail))
      if (groups.length) {
        try { ledger({ type: 'import', rows: groups.flat() }) }
        catch {
          for (const rows of groups) {
            try { ledger({ type: 'import', rows }) }
            catch { mail.skipped++ }
          }
          encrypted = storage.encryptString(JSON.stringify(mail))
        }
      }
      write(file, encrypted)
      revoked = false
      retry = mail.error !== 'mailAuth'
      success = !mail.error
    } finally {
      if (active === controller) {
        active = undefined
        if (retry && !revoked) {
          if (success) delay = interval
          schedule(delay)
          if (!success) delay = Math.min(delay * 2, 30 * 60_000)
        }
      }
    }
  }

  async function run(action: FinanceAction, lineItem?: (id: string) => boolean) {
    if (action.type === 'clear' || action.type === 'mailOff') {
      stop()
      rmSync(file + '.tmp', { force: true })
      rmSync(file, { force: true })
      return ledger({ type: action.type === 'clear' ? 'clear' : 'read' })
    }
    if (action.type === 'mail') {
      const next = settings(action)
      const old = load()
      if (active || (old && old.error !== 'mailAuth')) throw Error('Mailbox already active')
      if (old && old.user === next.user && old.senders.join() === next.senders.join()) {
        next.validity = old.validity
        next.uid = old.uid
        next.skipped = old.skipped
      }
      const issue = await check(next)
      if (issue) return issue
    } else if (action.type === 'mailCheck' && !active) {
      await check()
    }
    const data = ledger(action.type === 'mail' || action.type === 'mailCheck' ? { type: 'read' } : action, lineItem)
    const saved = load()
    if (saved) {
      const { user, senders, checked, skipped, error } = saved
      data.mail = { user, senders, checked, skipped, error }
    }
    return data
  }
  if (existsSync(file)) schedule(10_000)
  return { run, stop, configured: () => existsSync(file) }
}
