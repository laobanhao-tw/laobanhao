import { parse } from 'tldts'

export function bankUrl(raw: string, test = false) {
  if (typeof raw !== 'string' || raw.length > 4096 || !/^https?:\/\/[^\s\\]+$/i.test(raw)) return
  try {
    const url = new URL(raw)
    if (url.username || url.password || raw.split('/')[2].includes('@')) return
    if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      return test ? { url, site: url.origin } : undefined
    if (url.protocol !== 'https:') return
    const parsed = parse(url.hostname, { allowPrivateDomains: true, extractHostname: false })
    if (parsed.domain && (parsed.isIcann || parsed.isPrivate)) return { url, site: parsed.domain }
  } catch { /* Reject malformed URLs. */ }
}
export const bankTest = (packaged: boolean, flag = process.env.LAOBANHAO_BANK_TEST) => !packaged && !!flag
