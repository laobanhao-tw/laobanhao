import type { Failure } from '../shared/model'

export class EngineError extends Error {
  constructor(readonly kind: Failure['kind']) {
    super(kind)
  }
}

export async function retryBuiltin<T>(run: () => Promise<T>) {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof EngineError) || (error.kind !== 'cloudBusy' && error.kind !== 'cloudNetwork')) throw error
    // ponytail: one retry of the same built-in AI request after two seconds.
    await new Promise(resolve => setTimeout(resolve, 2000))
    return run()
  }
}

export function safeBase(value: string) {
  const url = new URL(value)
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost'
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')))
    throw Error('Invalid service URL')
  return url
}
