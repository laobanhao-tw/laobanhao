import type { Failure } from '../shared/model'

export class EngineError extends Error {
  constructor(readonly kind: Failure['kind']) {
    super(kind)
  }
}

export function safeBase(value: string) {
  const url = new URL(value)
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')))
    throw Error('Invalid service URL')
  return url
}
