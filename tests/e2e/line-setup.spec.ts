import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { shirts } from '../../src/shared/model'
import { cloudFake } from '../cloudFake'
import { channelId, secret } from '../lineFake'
import { defineControls, messagingApi, response, signIn } from '../lineManager'
import { windowScreenshot } from './windowScreenshot'

const screenshots = process.env.npm_lifecycle_event === 'screenshots'
const site = (server: Server) => 'http://127.0.0.1:' + (server.address() as AddressInfo).port
for (const scenario of ['automatic', 'missing switches', 'manual']) {
  test('connect LINE: ' + scenario, async () => {
    let origin: string
    const mock = cloudFake(() => origin)
    const { line, errors } = mock
    const automatic = scenario === 'automatic'
    line.active = scenario === 'manual'
    let responseLoads = 0
    const saves: string[] = []
    let responses = true
    const account = '/account/@haru'
    let language: string | undefined
    let unrelatedRequests = 0
    const unrelated = createServer((_req, res) => { unrelatedRequests++; res.end('unrelated') })
    const captcha = createServer((req, res) => {
      if (req.url === '/recaptcha/start') res.writeHead(302, { location: '/recaptcha/anchor' }).end()
      else res.end('reCAPTCHA loaded')
    })
    const server = createServer((req, res) => {
      const html = (body: string) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(`<!doctype html><html lang="zh-TW"><link rel="icon" href="data:,"><style>
          body{font:18px system-ui;padding:32px;color:#182c24}button,input{font:inherit}label{display:block;margin:16px 0}
          </style><h2>LINE Official Account Manager</h2>${body}</html>`)
      if (req.url === '/') {
        language = req.headers['accept-language']
        return html(signIn(site(captcha), site(unrelated)))
      }
      if (req.url === '/account/@710abcde') return html('<h3>秋日書店 · @710abcde</h3>')
      if (req.url === account) return html('<h3>春日雜貨店 · @haru</h3><p>首頁　　訊息　　設定</p>')
      if (req.url === account + '/setting/messaging-api') return html(automatic
        ? `<button onclick="this.replaceWith(document.querySelector('template').content)">啟用 Messaging API</button>
           <template>${messagingApi}</template>` : messagingApi)
      if (req.url === account + '/setting/response') {
        // First load simulates propagation delay or a missing control. The next load sees the PUT.
        const first = ++responseLoads === 1
        return html(`${response}<script>
          const hook = document.querySelector('shared-switch[disabled]')
          if (${first && !automatic}) hook.remove()
          if (${!!line.endpoint && !first}) hook.removeAttribute('disabled')
          hook.toggleAttribute('checked', ${line.active})
          if (!${responses}) document.querySelector('input[value=MANUAL]').checked = true
          ;(${defineControls.toString()})(async path => {
            await fetch(path)
            const toast = document.createElement('div')
            toast.textContent = '已儲存'
            document.body.append(toast)
            setTimeout(() => toast.remove(), 1500)
          })
        </script>`)
      }
      if (req.url?.startsWith('/hook/') || req.url?.startsWith('/auto/')) {
        saves.push(req.url)
        if (req.url.startsWith('/hook/')) line.active = !!line.endpoint && req.url === '/hook/true'
        else responses = req.url === '/auto/true'
        res.writeHead(204).end()
        return
      }
      return mock.handle(req, res)
    })
    mkdirSync('.cache', { recursive: true })
    const dir = mkdtempSync(resolve('.cache', 'line-setup-'))
    let app: ElectronApplication | undefined
    const servers = [server, captcha, unrelated]
    try {
      for (const s of servers) {
        s.listen(0, '127.0.0.1')
        await once(s, 'listening')
      }
      origin = site(server)
      app = await _electron.launch({
        args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []),
          ...(screenshots ? ['--force-device-scale-factor=2'] : []), '--user-data-dir=' + dir, resolve('.')],
        env: { ...process.env, LAOBANHAO_CLOUD_URL: origin, LAOBANHAO_SITE_URL: origin,
          LAOBANHAO_LINE_API: origin, LAOBANHAO_LINE_SETUP_TEST: origin + ',' + site(captcha) },
      })
      const page = await app.firstWindow()
      const observe = (p: Page) => p.on('pageerror', e => errors.push(e.message))
      observe(page)
      app.on('window', observe)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.getByRole('heading', { name: '歡迎來到你的辦公室' }).waitFor()
      await page.evaluate(shirt => window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'builtin',
      }, [{ roleId: 'assistant', name: '米米', look: { seed: 27, shirt } }]), shirts[0])
      const button = (name: string, scope = page) => scope.getByRole('button', { name, exact: true })
      await button('設定').click()
      await button('連接 LINE 官方帳號').click()
      const panel = page.getByRole('dialog', { name: '連接 LINE 官方帳號' })
      await expect(panel.getByLabel('Channel secret')).toHaveCount(0)
      if (!automatic) await button('我來按傳送').click()
      if (scenario === 'manual') {
        await button('改用手動連接').click()
        await panel.getByLabel('Channel ID').fill(channelId)
        await panel.getByLabel('Channel secret').fill(secret)
        await button('連接並測試').click()
      } else {
        if (screenshots && automatic) await page.screenshot({ path: 'docs/screenshots/line-auto.png', scale: 'device' })
        await button('自動連接（建議）').click()
        const find = (url: string) => app!.windows().find(p => p.url().startsWith(url))
        await expect.poll(() => !!find('data:') && !!find(origin + '/')).toBe(true)
        const bar = find('data:')!
        const manager = find(origin + '/')!
        await expect(button('開始連接', bar)).toBeDisabled()
        await manager.waitForLoadState('load')
        await expect(manager.frameLocator('[title="reCAPTCHA"]').locator('body')).toHaveText('reCAPTCHA loaded')
        await expect(manager.locator('[title="unrelated"]')).toHaveAttribute('src', site(unrelated) + '/other')
        expect(unrelatedRequests).toBe(0)
        expect(language).toBe('zh-TW,zh;q=0.9,en;q=0.8')
        await expect(bar.getByRole('status')).toHaveText('請先登入 LINE，再點選你的官方帳號。')
        await manager.evaluate(url => { location.href = url }, site(captcha) + '/recaptcha/anchor')
        await expect(bar.getByRole('status')).toContainText('不屬於 LINE，已擋下')
        expect(manager.url()).toBe(origin + '/')
        // Playwright keeps waiting on a navigation Electron cancelled; a committed one releases it.
        await manager.goto(origin + '/')
        const accounts = manager.getByRole('link')
        await expect(accounts).toHaveCount(2)
        await accounts.nth(1).click()
        await expect(manager).toHaveURL(origin + account)
        await expect(button('開始連接', bar)).toBeEnabled()
        await expect(bar.getByRole('status')).toContainText('Channel secret')
        expect((await bar.getByRole('status').innerText()).includes('「回應方式」選「手動聊天」')).toBe(automatic)
        expect(line.issues).toBe(0)
        if (screenshots && automatic) await windowScreenshot(app, page, 'line-auto-window')
        await button('開始連接', bar).click()
        if (automatic) {
          await expect(bar.getByRole('status')).toContainText('還沒啟用 Messaging API', { timeout: 15000 })
          expect(line.issues).toBe(0)
          await button('啟用 Messaging API', manager).click()
          await button('繼續', bar).click()
        } else {
          await expect(bar.getByRole('status')).toContainText('請在這一頁打開', { timeout: 10000 })
          expect(saves).toEqual([])
          await manager.reload()
          await manager.getByText('Webhook', { exact: true }).locator('..').getByRole('switch').click()
          await expect(manager.getByText('已儲存')).toBeVisible()
        }
        await expect.poll(() => bar.isClosed(), { timeout: 15000 }).toBe(true)
        expect(responseLoads).toBe(2)
        expect(responses).toBe(!automatic)
        expect(saves).toEqual(automatic ? ['/hook/true', '/auto/false'] : ['/hook/true'])
      }
      await expect(panel).toContainText('春日雜貨店 · @haru')
      await expect(panel.getByRole('button', { name: '儲存', exact: true })).toBeEnabled()
      await panel.getByRole('button', { name: '關閉' }).click()
      await button('取消').click()
      await expect(page.locator('header')).toContainText(automatic ? 'LINE 已連線・自動回覆中' : 'LINE 已連線・等你按傳送')
      await expect(page.locator('aside')).toContainText('今天自動回覆 0 / 50 則')
      expect(line.active).toBe(true)
      expect(line.endpoint).toBe(origin + '/api/line/hook/' + 'x'.repeat(43))
      expect(line.issues).toBe(1)
      expect(line.legacyCalls).toBe(0)
      expect(errors).toEqual([])
    } finally {
      try { await app?.close() } finally {
        for (const s of servers) {
          s.closeAllConnections()
          await new Promise<void>(done => s.close(() => done()))
        }
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })
}
