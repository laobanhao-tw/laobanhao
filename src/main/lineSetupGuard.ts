import { helpPages } from '../shared/model'
import { bankUrl } from './bankGuard'

export function lineSetupGuard(packaged: boolean, flag = process.env.LAOBANHAO_LINE_SETUP_TEST) {
  const test = !packaged && flag && /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(flag) ? bankUrl(flag, true)?.url.origin : undefined
  const origin = test ?? new URL(helpPages.lineManager).origin
  function allowed(raw: string) {
    const dest = bankUrl(raw, !!test)
    return !!dest && !/(^|\.)xn--/i.test(dest.url.hostname) &&
      (dest.site === 'line.biz' || dest.site === 'line.me' || dest.site === test)
  }
  function account(raw: string) {
    if (!allowed(raw)) return
    const url = new URL(raw)
    if (url.origin === origin) return /^\/account\/(@?[\w.-]{1,64})(?:\/|$)/.exec(url.pathname)?.[1]
  }
  return { origin, allowed, account }
}
