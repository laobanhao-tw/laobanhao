import { imageCount, validJpeg } from '../shared/screenshots'
import type { Language } from '../shared/model'
import type { Account } from '../shared/cloud'
import { bilingual } from '../shared/roles'
import { EngineError, safeBase } from './engine'

type Reply = Account & { token?: string; text?: string }
type Tokens = {
  available(): boolean
  has(): boolean
  read(): string
  save(token: string): void
  clear(): void
}
const tokenPattern = /^hbt_[A-Za-z0-9_-]{43}$/

function account({ freeLeftToday, freeDailyLimit, points, packs, seats }: Account): Account {
  if (![freeLeftToday, freeDailyLimit, points].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !Array.isArray(packs)) throw new EngineError('engineProvider')
  return { ...(Number.isSafeInteger(seats) && { seats }), freeLeftToday, freeDailyLimit, points, packs: packs.map(({ id, version, name }) => {
    if (typeof id !== 'string' || !Number.isSafeInteger(version) || !bilingual(name)) throw new EngineError('engineProvider')
    return { id, version, name: { 'zh-TW': name['zh-TW'], en: name.en } }
  }) }
}

export function connect(base: string, storage: Tokens, request = fetch) {
  let seats: number | undefined
  let relayOffset = 0
  let creating: Promise<{ token: string; initial: Account }> | undefined

  async function call(path: string, body?: object, token?: string, retry = true, remove = false): Promise<Reply> {
    const signal = AbortSignal.timeout(60_000)
    try {
      const url = new URL('/api/' + path, safeBase(base))
      const res = await request(url.href, {
        method: remove ? 'DELETE' : body ? 'POST' : 'GET', redirect: 'error', signal,
        headers: {
          ...(body && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: 'Bearer ' + token }),
        },
        body: body && JSON.stringify(body),
      })
      if (path.startsWith('line/')) {
        const difference = Date.parse(res.headers.get('Date') ?? '') - Date.now()
        // A corrected clock must clear an earlier difference.
        if (Number.isFinite(difference)) relayOffset = Math.abs(difference) >= 2000 ? Math.max(-86400000, Math.min(86400000, difference)) : 0
        if (res.status === 204) return {} as Reply
      }
      if (remove && res.status === 404) return {} as Reply
      const data = await res.json()
      if (res.ok) return data
      if (res.status === 401 && data.error === 'bad_token' && token) {
        if (storage.has() && readToken() === token) {
          storage.clear()
          seats = undefined
        }
        if (retry) return call(path, body, (await identity()).token, false, remove)
      }
      if (data.error === 'no_allowance')
        throw new EngineError(data.reason === 'global' ? 'allowanceGlobal' : 'allowanceAccount')
      if (data.error === 'bad_code') throw new EngineError('badCode')
      if (data.error === 'slow_down' && path === 'redeem') throw new EngineError('redeemSlow')
      if (data.error === 'slow_down' || data.error === 'busy') throw new EngineError('cloudBusy')
      if (data.error === 'too_long') throw new EngineError('tooLong')
      throw new EngineError('engineProvider')
    } catch (err) {
      if (err instanceof EngineError) throw err
      throw new EngineError(signal.aborted || (err instanceof Error && err.name === 'TimeoutError')
        ? 'cloudBusy' : 'engineProvider')
    }
  }

  function readToken() {
    const token = storage.read()
    if (!tokenPattern.test(token)) throw new EngineError('engineProvider')
    return token
  }
  async function create() {
    const data = await call('accounts', {})
    if (typeof data.token !== 'string' || !tokenPattern.test(data.token)) throw new EngineError('engineProvider')
    const initial = account(data)
    storage.save(data.token)
    seats = initial.seats
    return { token: data.token, initial }
  }
  async function identity(): Promise<{ token: string; initial?: Account }> {
    if (!storage.available()) throw new EngineError('engineProvider')
    if (storage.has()) return { token: readToken() }
    // A job and Settings can open together on first use.
    return creating ??= create().finally(() => { creating = undefined })
  }
  async function work(body: { prompt: string; usePoints?: boolean; images?: string[] }) {
    if (body.prompt.length > 24000) throw new EngineError('tooLong')
    const data = await call('work', body, (await identity()).token)
    if (typeof data?.text !== 'string' || !data.text.trim()) throw new EngineError('engineEmpty')
    if (Number.isSafeInteger(data.seats)) seats = data.seats
    return data.text.trim()
  }
  return {
    get seats() { return seats },
    get relayOffset() { return relayOffset },
    hasAccount: () => storage.has(),
    async account() {
      const { token, initial } = await identity()
      const result = initial ?? account(await call('account', undefined, token))
      seats = result.seats
      return result
    },
    async redeem(code: string) {
      const result = account(await call('redeem', { code }, (await identity()).token))
      seats = result.seats
      return result
    },
    async relay(path: string, body?: object, remove = false): Promise<unknown> {
      return call('line/' + path, body, (await identity()).token, false, remove)
    },
    work: (prompt: string, usePoints = false) => work({ prompt, usePoints }),
    async see(images: string[], language: Language = 'zh-TW') {
      if (!Array.isArray(images) || !images.length || images.length > imageCount || !Array.from(images).every(validJpeg))
        throw new EngineError('engineProvider')
      const prompt = language === 'zh-TW'
        ? '把圖片裡看得到的文字完整抄寫成繁體中文純文字。表格逐列寫出，價格和數字照原樣。看不清楚的地方寫『看不清楚』，不要猜，也不要加任何說明。'
        : 'Transcribe all visible text in plain text, keeping its original language. Write tables row by row and keep prices and numbers exactly as shown. Write “Unreadable” for anything unclear. Do not guess or add explanations.'
      return work({ prompt, images })
    },
    async pack(id: string): Promise<unknown> {
      return call('packs/' + encodeURIComponent(id), undefined, (await identity()).token)
    },
  }
}
