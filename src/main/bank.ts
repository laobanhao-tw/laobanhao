import { BrowserWindow, session, WebContentsView } from 'electron'
import { randomUUID } from 'node:crypto'
import { parseNotices, type DepositRow } from '../shared/deposits'
import { translate } from '../shared/i18n'
import type { Language } from '../shared/model'
import { bankUrl } from './bankGuard'

// The only code executed in the remote document. Skip hidden rows, nested
// duplicates and anything containing a form control, including editable text.
export function readRows(limit: number) {
  const encoder = new TextEncoder()
  const selector = 'table tr,li,[role=listitem],[role=row]'
  let result = ''
  for (const row of document.querySelectorAll<HTMLElement>(selector)) {
    if (row.parentElement?.closest(selector) || !row.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        row.closest('[contenteditable]') || row.querySelector('input,textarea,select,[contenteditable],[role=textbox]')) continue
    const text = row.innerText
    if (!text || /驗證碼|密碼|認證碼|安全碼|一次性|otp|password|passcode/i.test(text)) continue
    if (text.length > limit) break
    const bytes = encoder.encode(text).length + 1
    if (bytes > limit) break
    result += text + '\n'
    limit -= bytes
  }
  return result
}

export function isolatedWindow(partition: string, barHeight: number, acceptLanguages?: string) {
  const isolated = session.fromPartition(partition + '-' + randomUUID(), { cache: false })
  if (acceptLanguages) isolated.setUserAgent(isolated.getUserAgent(), acceptLanguages)
  isolated.setPermissionRequestHandler((_wc, _name, done) => done(false))
  isolated.setPermissionCheckHandler(() => false)
  isolated.setDevicePermissionHandler(() => false)
  isolated.on('will-download', event => event.preventDefault())
  const webPreferences = { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false,
    spellcheck: false, disableDialogs: true, webSecurity: true, session: isolated }
  const win = new BrowserWindow({ width: 1100, height: 800, minWidth: 780, minHeight: 480,
    fullscreenable: false, autoHideMenuBar: true, webPreferences })
  win.setMenu(null)
  const view = new WebContentsView({ webPreferences })
  win.contentView.addChildView(view)
  const page = view.webContents
  function resize() {
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: barHeight, width, height: height - barHeight })
  }
  resize()
  win.on('resize', resize)
  win.once('closed', () => {
    if (!page.isDestroyed()) page.close({ waitForBeforeUnload: false })
    void isolated.closeAllConnections().catch(() => {})
    void isolated.clearData().catch(() => {})
  })
  return { win, page }
}

export function openBank(address: string, test: boolean, lang: Language, preview: (rows: DepositRow[]) => void) {
  const first = bankUrl(address, test)
  if (!first) throw Error('Invalid address')
  const { win, page } = isolatedWindow('bank', 80)
  const allowed = (url: string) => bankUrl(url, test)?.site === first.site
  let host = first.url.hostname
  let reading = false
  let shown = ''
  // The local bar is a separate document. Only this document can request a read.
  function bar(notice?: 'bankBlocked' | 'bankFailed') {
    if (win.isDestroyed()) return
    const html = `<!doctype html><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'">
      <title>${translate(lang, 'bankWindow')}</title>
      <style>body{margin:0;background:#fffef9;color:#203735;font:16px system-ui;display:flex;height:80px;
      align-items:center;justify-content:space-between;padding:0 20px;gap:14px}
      strong{font:600 ${host.length > 100 ? 12 : 20}px/1.15 monospace;overflow-wrap:anywhere}
      a{white-space:nowrap;text-decoration:none;background:#08665e;border:none;
      border-radius:14px;color:white;padding:12px 18px;font:600 16px system-ui;cursor:pointer}div{color:#a33113}</style>
      <section><strong>${host}</strong><div>${notice ? translate(lang, notice) : ''}</div></section>
      <a role="button" target="_blank" href="about:blank#read">${translate(lang, 'bankRead')}</a>`
    // Reloading an identical bar would only abort the load in progress and flicker.
    if (html === shown) return
    shown = html
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(() => {})
  }
  async function read() {
    if (reading || page.isLoadingMainFrame() || !allowed(page.getURL())) return
    reading = true
    try {
      let remaining = 200 * 1024
      let text = ''
      const main = page.mainFrame
      for (const frame of main.framesInSubtree) {
        if (!remaining || frame.detached || !allowed(frame.url)) continue
        const code = '(' + readRows.toString() + ')(' + remaining + ')'
        const part = frame === main
          ? await page.executeJavaScriptInIsolatedWorld(1001, [{ code }])
          : await frame.executeJavaScript(code)
        if (typeof part !== 'string' || Buffer.byteLength(part) > remaining) throw Error()
        remaining -= Buffer.byteLength(part)
        text += part
      }
      if (!win.isDestroyed() && page.mainFrame === main) preview(parseNotices(text))
    } catch { bar('bankFailed') }
    finally { reading = false }
  }
  // A new-window request, not a navigation: Chromium commits about: navigations without will-navigate.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank#read') void read()
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', event => event.preventDefault())
  function guard(event: { url: string; preventDefault(): void }) {
    if (!allowed(event.url)) { event.preventDefault(); bar('bankBlocked') }
  }
  page.on('did-fail-load', (_event, code, _reason, _url, mainFrame) => {
    if (mainFrame && code !== -3) bar('bankFailed')
  })
  page.on('will-frame-navigate', guard)
  page.on('will-redirect', guard)
  page.on('did-navigate', (_event, url) => {
    const next = bankUrl(url, test)
    if (!next || !allowed(url)) { win.destroy(); return }
    host = next.url.hostname
    bar()
  })
  page.setWindowOpenHandler(({ url, postBody }) => {
    if (!postBody && allowed(url)) void page.loadURL(url).catch(() => bar('bankFailed'))
    else bar('bankBlocked')
    return { action: 'deny' }
  })
  bar()
  void page.loadURL(first.url.href).catch(() => bar('bankFailed'))
  return win
}
