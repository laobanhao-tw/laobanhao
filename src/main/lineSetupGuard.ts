import { helpPages } from '../shared/model'
import { bankUrl } from './bankGuard'

export function lineSetupGuard(packaged: boolean, flag = process.env.LAOBANHAO_LINE_SETUP_TEST) {
  // Unpackaged tests may append one comma-separated loopback origin for the fake reCAPTCHA frame.
  const origins = !packaged && flag ? flag.split(',').map(raw =>
    /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(raw) ? bankUrl(raw, true)?.url.origin : undefined) : []
  const [test, testFrame] = origins.length <= 2 && origins.every(Boolean) ? origins : []
  const origin = test ?? new URL(helpPages.lineManager).origin
  function allowed(raw: string) {
    const dest = bankUrl(raw, !!test)
    return !!dest && !/(^|\.)xn--/i.test(dest.url.hostname) &&
      (dest.site === 'line.biz' || dest.site === 'line.me' || dest.site === test)
  }
  // LINE Business ID embeds reCAPTCHA at sign-in. Never extend top-level or popup access to it.
  function allowedSubframe(raw: string) {
    if (allowed(raw)) return true
    const url = bankUrl(raw, !!test)?.url
    return !!url && (url.origin === testFrame ||
      ((url.origin === 'https://www.google.com' || url.origin === 'https://www.recaptcha.net') &&
        url.pathname.startsWith('/recaptcha/')))
  }
  function account(raw: string) {
    if (!allowed(raw)) return
    const url = new URL(raw)
    if (url.origin === origin) return /^\/account\/(@?[\w.-]{1,64})(?:\/|$)/.exec(url.pathname)?.[1]
  }
  return { origin, allowed, allowedSubframe, account }
}
