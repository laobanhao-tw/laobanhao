import { connect } from '../core/cloud'
import { createOffice } from '../core/office'
import { packCache } from '../core/packs'
import { siteUrl, type Pack } from '../shared/cloud'
import type { ReplyUsage } from '../shared/shop'
import { helpPages, type API, type Office } from '../shared/model'

export const officeKey = 'laobanhao.office.v1'
type Saved = { office?: Office; token?: string; packs?: Pack[]; usage?: ReplyUsage }
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

export function browserOffice(storage: Storage, base: string, request = fetch): API {
  const raw = storage.getItem(officeKey)
  let saved: Saved = raw === null ? {} : JSON.parse(raw)
  if (raw !== null && (!saved?.office || (saved.packs && !Array.isArray(saved.packs))))
    throw Error('Invalid office')
  function write(change: Partial<Saved>) {
    const next = { ...saved, ...change }
    storage.setItem(officeKey, JSON.stringify(next))
    saved = next
  }
  // ponytail: browsers have no safer built-in secret store for this bearer token.
  // Only the cloud account belongs here. LINE and provider keys stay on desktop.
  const cloud = connect(base, {
    available: () => true,
    has: () => saved.token !== undefined,
    read: () => saved.token!,
    save: token => write({ token }),
    clear: () => write({ token: undefined, packs: [] }),
  }, request)
  const without = (id: string) => (saved.packs ?? []).filter(p => p.id !== id)
  const store = packCache({
    ids: () => saved.token ? saved.packs?.map(p => p.id) ?? [] : [],
    read: id => saved.packs?.find(p => p.id === id),
    save: pack => write({ packs: [...without(pack.id), pack] }),
    remove: id => write({ packs: without(id) }),
  })
  const pricing = siteUrl + '/pricing/'
  // ponytail: the phone host has no desktop notification or badge adapter.
  const { actions, start } = createOffice({
    cloud, store, pricing, online: () => navigator.onLine,
    engines: ['builtin', 'demo'],
    load: () => saved.office ? JSON.stringify(saved.office) : null,
    save: json => write({ office: JSON.parse(json) }),
    now: () => new Date(),
    loadUsage: () => saved.usage ?? [],
    saveUsage: usage => write({ usage }),
    detect: async () => ({ builtin: true, demo: true, claude: false, chatgpt: false, antigravity: false, deepseek: false }),
    async run(member, _prompt, demo, builtin) {
      if (member.engine === 'builtin' && builtin) return builtin()
      if (member.engine !== 'demo') throw Error('Unavailable engine')
      await new Promise(resolve => setTimeout(resolve, 300))
      return demo()
    },
    copy: text => navigator.clipboard.writeText(text),
    async open(url) {
      if (url !== pricing && url !== helpPages.updates) throw Error('Invalid link')
      window.open(url, '_blank', 'noopener,noreferrer')
    },
  })
  start()
  const desktopOnly = async () => { throw Error('Desktop only') }
  return { ...actions, line: desktopOnly, checkUpdate: desktopOnly, installUpdate: desktopOnly }
}
