import { app } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import { translate, type Key } from '../shared/i18n'
import type { Language, LineAction } from '../shared/model'
import { isolatedWindow } from './bank'
import type { lineClient } from './line'
import { lineSetupGuard } from './lineSetupGuard'

// These two functions are serialized into the isolated world. Keep them self-contained.
export function readChannel() {
  const visible = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const own = (el: Element) => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
  function find(label: string, format: RegExp) {
    for (const el of document.querySelectorAll('*')) {
      if (!visible(el) || own(el).toLowerCase() !== label) continue
      let block = el.parentElement
      // ponytail: stay within the field's section and at most six ancestors.
      for (let i = 0; block && block !== document.body && i < 6; i++, block = block.parentElement) {
        const walk = document.createTreeWalker(block, 5) // elements and text
        walk.currentNode = el
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          const field = node.nodeType === 3 ? node.parentElement! : node as HTMLInputElement
          if (!visible(field)) continue
          if (node.nodeType === 3) {
            const text = node.textContent!.trim()
            if (/^channel (id|secret)$/i.test(text) && field !== el) break
            if (format.test(text)) return text
          } else if (field.matches('input[readonly]:not([type=password],[autocomplete=one-time-code])')) {
            const value = (field as HTMLInputElement).value.trim()
            if (format.test(value)) return value
          }
        }
        if (block.matches('section,fieldset,article,tr,li,[role=group]')) break
      }
    }
  }
  const channelId = find('channel id', /^\d{5,20}$/)
  const secret = find('channel secret', /^[0-9a-f]{32}$/i)
  if (channelId && secret) return { channelId, secret }
}

export async function setSwitch(target: 'webhook' | 'manual', click = true) {
  const visible = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  const dialog = () => [...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog[open]')].some(visible)
  if (dialog()) return 'dialog'
  let control: HTMLInputElement | null | undefined
  let shell: Element | null | undefined
  if (target === 'manual') {
    const on = document.querySelectorAll<HTMLInputElement>('input[type=radio][value=MANUAL]')
    const off = document.querySelectorAll<HTMLInputElement>('input[type=radio][value=AUTO_RESPONSE]')
    if (on.length === 1 && off.length === 1 && on[0].name === off[0].name) { control = on[0]; shell = control.parentElement }
  } else {
    const labels = [...document.querySelectorAll('label')].filter(l => visible(l) && l.textContent!.trim() === 'Webhook')
    let block = labels.length === 1 ? labels[0].parentElement : null
    // ponytail: five ancestors at most, never guess between several switches.
    for (let i = 0; block && block !== document.body && i < 5; i++, block = block.parentElement) {
      const hosts = block.querySelectorAll('shared-switch')
      if (hosts.length > 1) break
      if (hosts.length === 1) { shell = hosts[0]; control = shell.shadowRoot?.querySelector<HTMLInputElement>('input[type=checkbox]'); break }
    }
  }
  if (!control || !shell || !visible(shell)) return 'missing'
  if (control.checked) return 'ok'
  if (control.disabled) return 'disabled'
  if (!click) return 'missing'
  control.click()
  await new Promise(resolve => setTimeout(resolve, 300))
  return dialog() ? 'dialog' : 'changed'
}

export function openLineSetup(lang: Language, options: Extract<LineAction, { type: 'setup' }>, line: ReturnType<typeof lineClient>) {
  const guard = lineSetupGuard(app.isPackaged)
  // Electron adds the Accept-Language quality weights to this ordered list.
  const { win, page } = isolatedWindow('line', 108, lang === 'zh-TW' ? 'zh-TW,zh,en' : 'en-US,en')
  const ua = page.session.getUserAgent().split(' ').filter(part =>
    !['electron', 'laobanhao', app.getName().replaceAll(' ', '').toLowerCase()].includes(part.split('/')[0].toLowerCase()))
  page.setUserAgent(ua.join(' '))
  const closed = new AbortController()
  win.once('closed', () => closed.abort())
  const sleep = (ms: number) => wait(ms, undefined, { signal: closed.signal })
  const t = (key: Key) => translate(lang, key, { tab: 'Messaging API' })
  let account = ''
  let action: (() => Promise<void>) | undefined
  let button = 0
  let shown = ''
  let blocked: () => void
  function bar(status: Key, label: Key = 'lineSetupStart', run?: () => Promise<void>, notice = false) {
    if (win.isDestroyed()) return
    action = run
    // A blocked frame must not strand the owner or replace the consent text.
    blocked = () => bar(status, label, run, true)
    const message = (notice ? t('lineSetupBlocked') + ' ' : '') + t(status) + (status === 'lineSetupReady' && options.automatic ? t('lineSetupAuto') : '')
    const html = `<!doctype html><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
      <title>${t('lineConnect')}</title>
      <style>body{margin:0;background:#fffef9;color:#203735;font:16px/1.4 system-ui;display:flex;height:108px;
      align-items:center;justify-content:space-between;padding:0 20px;gap:14px}
      a,button{white-space:nowrap;text-decoration:none;background:#08665e;border:none;
      border-radius:14px;color:white;padding:12px 18px;font:600 16px system-ui}button{background:#586968}</style>
      <div role="status">${message}</div>
      ${run ? `<a role="button" target="_blank" href="about:blank#${++button}">${t(label)}</a>` : `<button disabled>${t(label)}</button>`}`
    if (html === shown) return
    shown = html
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {})
  }
  function failed() {
    if (win.isDestroyed()) return
    if (!line.view()) account = ''
    bar('lineSetupFailed', 'lineRetry', async () => {
      if (account) await responsePage()
      else await page.loadURL(guard.origin + '/')
    })
  }
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (action && url === 'about:blank#' + button) {
      const run = action
      bar('lineSetupWorking')
      void run().catch(failed)
    }
    return { action: 'deny' }
  })
  function address(path: string) {
    return guard.origin + '/account/' + account + '/setting/' + path
  }
  function check(path: string) {
    if (closed.signal.aborted || page.isLoadingMainFrame()) throw Error()
    const url = new URL(page.getURL())
    if (!account || !guard.allowed(url.href) || url.origin + url.pathname !== address(path)) throw Error()
  }
  async function execute(path: string, call: string) {
    // loadURL resolves on did-finish-load, which Electron can emit while the main frame still reports loading.
    for (const until = Date.now() + 10000; page.isLoadingMainFrame() && Date.now() < until;) await sleep(100)
    check(path)
    // Recheck inside the isolated world in case a redirect committed between checking and execution.
    const code = `location.origin + location.pathname === ${JSON.stringify(address(path))} ? ${call} : undefined`
    // WebContents executes in the main frame only, including when sign-in embeds other frames.
    const result = await page.executeJavaScriptInIsolatedWorld(1001, [{ code }])
    check(path)
    return result
  }
  async function read() {
    // ponytail: give the single-page app ten seconds to render the two fields.
    const until = Date.now() + 10000
    do {
      const values = await execute('messaging-api', '(' + readChannel.toString() + ')()')
      if (values) {
        const problem = await line.action({ type: 'connect', automatic: options.automatic, website: options.website,
          channelId: values.channelId, secret: values.secret })
        if (problem && problem !== 'lineOff') throw Error()
        if (!closed.signal.aborted) await responsePage()
        return
      }
      await sleep(500)
    } while (Date.now() < until)
    bar('lineSetupEnable', 'lineSetupContinue', read)
  }
  async function responsePage() {
    await page.loadURL(address('response'))
    await change('webhook')
  }
  type Target = Parameters<typeof setSwitch>[0]
  const clicked = new Set<Target>()
  async function change(target: Target): Promise<void> {
    const isHook = target === 'webhook'
    const run = (click: boolean) => execute('response',
      '(' + setSwitch.toString() + ')(' + JSON.stringify(target) + ',' + click + ')')
    // ponytail: allow two seconds for late controls. Reserve each click before crossing into the page.
    const click = !clicked.has(target)
    clicked.add(target)
    async function attempt() {
      const until = Date.now() + 2000
      let result = await run(click)
      while (click && result === 'missing' && Date.now() < until) {
        await sleep(500)
        result = await run(true)
      }
      return result
    }
    let result = await attempt()
    if (isHook && click && result === 'disabled') {
      await sleep(3000)
      check('response')
      await page.loadURL(address('response'))
      result = await attempt()
    }
    if (result === 'changed') result = await run(false)
    if (result === 'dialog') return bar('lineSetupDialog', 'lineSetupContinue', () => change(target))
    if (result !== 'ok') {
      if (isHook) return poll(true, afterWebhook)
      return bar('lineSetupResponse', 'lineSetupFinish', finish)
    }
    return isHook ? afterWebhook() : finish()
  }
  async function afterWebhook(): Promise<void> {
    if (options.automatic) await change('manual')
    else await finish()
  }
  async function finish() {
    await poll(false, async () => win.destroy())
  }
  async function poll(manual: boolean, done: () => Promise<void>): Promise<void> {
    // ponytail: allow 90 seconds for propagation, then three minutes for the owner.
    if (manual && !line.view()?.active) bar('lineSetupWebhook')
    const until = Date.now() + (manual ? 180000 : 90000)
    while (!closed.signal.aborted) {
      if (line.view()?.active) return done()
      if (Date.now() >= until) break
      await sleep(5000)
      const problem = await line.action({ type: 'retry' })
      if (problem && problem !== 'lineOff' && problem !== 'lineNetwork') throw Error()
    }
    if (!manual && !closed.signal.aborted) return poll(true, done)
    failed()
  }
  function navigated() {
    if (account) return
    const id = guard.account(page.getURL())
    if (!id) return bar('lineSetupWait')
    bar('lineSetupReady', 'lineSetupStart', async () => {
      if (guard.account(page.getURL()) !== id) throw Error()
      account = id
      await page.loadURL(address('messaging-api'))
      await read()
    })
  }
  function guardNavigation(event: { url: string; isMainFrame?: boolean; preventDefault(): void }) {
    if (event.isMainFrame === false) {
      if (!guard.allowedSubframe(event.url)) event.preventDefault()
      return
    }
    if (!guard.allowed(event.url)) { event.preventDefault(); blocked() }
  }
  page.on('will-frame-navigate', guardNavigation)
  page.on('will-redirect', guardNavigation)
  page.on('did-navigate', (_event, url) => {
    if (!guard.allowed(url)) { win.destroy(); return }
    navigated()
  })
  page.on('did-navigate-in-page', (_event, _url, main) => { if (main) navigated() })
  page.on('did-fail-load', (_event, code, _reason, _url, main) => { if (main && code !== -3) failed() })
  page.setWindowOpenHandler(({ url, postBody }) => {
    if (!postBody && guard.allowed(url)) void page.loadURL(url).catch(failed)
    else blocked()
    return { action: 'deny' }
  })
  bar('lineSetupWait')
  void page.loadURL(guard.origin + '/').catch(failed)
  return win
}
