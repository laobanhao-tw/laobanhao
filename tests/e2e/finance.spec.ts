import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { shirts, type Hire } from '../../src/shared/model'

const screenshots = process.env.npm_lifecycle_event === 'screenshots'
const team: Hire[] = [
  { roleId: 'assistant', name: '米米', look: { seed: 27, shirt: shirts[0] } },
  { roleId: 'books', name: '小美', look: { seed: 11, shirt: shirts[4] } },
]

function launch(dir: string, env: Record<string, string>) {
  return _electron.launch({
    args: [
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      ...(screenshots ? ['--force-device-scale-factor=2'] : []),
      '--user-data-dir=' + dir, resolve('.'),
    ],
    env: { ...process.env, ...env, LAOBANHAO_CLOUD_URL: '' },
    timeout: 20_000,
  })
}

async function openFinance(app: ElectronApplication, errors: string[]) {
  app.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  const observe = (p: Page) => {
    p.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    p.on('pageerror', error => errors.push(error.message))
  }
  app.on('window', observe)
  for (const p of app.windows()) observe(p)
  const page = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
    [screenshots ? 1280 : 1100, screenshots ? 800 : 700] as const)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(6500)
  await page.getByRole('heading', { name: '歡迎來到你的辦公室' }).waitFor()
  await page.evaluate(team => window.office.setup({
    ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'demo',
  }, team), team)
  const { button } = controls(page)
  await button('設定').click()
  await button('收款核對').click()
  return page
}

function controls(page: Page) {
  const button = (name: string, scope: Locator | Page = page) => scope.getByRole('button', { name, exact: true })
  const dialog = (name: string) => page.getByRole('dialog', { name, exact: true })
  const finance = () => dialog('收款核對')

  async function order(name: string, amount: string, lastFive: string) {
    await button('新增待收款', finance()).click()
    await page.getByLabel('客人或訂單名稱', { exact: true }).fill(name)
    await page.getByLabel('金額（NT$）', { exact: true }).fill(amount)
    await page.getByLabel('匯款帳號後五碼', { exact: true }).fill(lastFive)
    await button('儲存', dialog('新增待收款')).click()
    await expect(finance().getByText(name, { exact: true })).toBeVisible()
  }

  async function snap(name: 'finance-risk' | 'finance-list' | 'finance-mail' | 'finance-mail-setup') {
    if (!screenshots) return
    expect(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, document.documentElement.lang]))
      .toEqual([1280, 800, 2, 'zh-TW'])
    const png = await page.screenshot({ path: `docs/screenshots/${name}.png`, scale: 'device' })
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2560, 1600])
  }

  return { button, dialog, finance, order, snap }
}

test('review bank, CSV and pasted receipts, reconcile orders, and clear finance data', async () => {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()).replaceAll('-', '/')
  let bankRequests = 0
  const server = createServer((req, res) => {
    if (req.url !== '/transactions') { res.writeHead(404).end(); return }
    bankRequests++
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
      <html lang="zh-TW"><head><title>測試銀行</title><link rel="icon" href="data:,">
      <style>body{font:16px system-ui;padding:20px}th,td{text-align:left;padding:8px 24px 8px 0}</style></head><body>
      <table><thead><tr><th>日期</th><th>金額</th><th>摘要</th></tr></thead><tbody>
      <tr><td>${today}</td><td>轉入 NT$1,280</td><td>帳號末5碼 12345</td></tr>
      </tbody></table></body></html>`)
  })
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'finance-test-'))
  const file = resolve(dir, 'finance.bin')
  const errors: string[] = []
  let app: ElectronApplication | undefined
  let page!: Page
  async function confirmImport(amount: string, lastFive: string) {
    const { button, dialog } = controls(page)
    const preview = dialog('預覽入帳紀錄')
    await expect(preview).toContainText(amount)
    await expect(preview).toContainText(lastFive)
    await button('確認匯入', preview).click()
    await expect(preview).toBeHidden()
  }

  // The bank page is a child view, which a page screenshot cannot see: lay both captures out at the view's bounds.
  async function snapBank() {
    if (!screenshots) return
    const shot = await app!.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('data:'))!
      const view = win.contentView.children[0] as Electron.WebContentsView
      const png = async (contents: Electron.WebContents) => (await contents.capturePage()).toPNG().toString('base64')
      return { bar: await png(win.webContents), page: await png(view.webContents), top: view.getBounds().y, size: win.getContentSize() }
    })
    const data = await page.evaluate(async ({ bar, page, top, size: [width, height] }) => {
      const image = (base64: string) => createImageBitmap(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))]))
      const canvas = Object.assign(document.createElement('canvas'), { width: width * 2, height: height * 2 })
      const context = canvas.getContext('2d')!
      context.drawImage(await image(bar), 0, 0, width * 2, height * 2)
      context.drawImage(await image(page), 0, top * 2, width * 2, (height - top) * 2)
      return canvas.toDataURL('image/png').split(',')[1]
    }, shot)
    writeFileSync('docs/screenshots/finance-bank.png', Buffer.from(data, 'base64'))
  }

  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/transactions`
    app = await launch(dir, { LAOBANHAO_BANK_TEST: '1' })
    page = await openFinance(app, errors)
    const { button, dialog, finance, order, snap } = controls(page)
    await order('手作茶具', '1280', '12345')

    for (const action of [{ type: 'open' }, { type: 'address', url, host: '127.0.0.1' }] as const) {
      expect(await page.evaluate(action => window.office.finance!(action).then(() => 'ran', () => 'refused'), action))
        .toBe('refused')
    }
    // Electron logs each refused call; those two lines are the only expected errors.
    await expect.poll(() => errors.length).toBe(2)
    errors.length = 0
    await button('對帳設定', finance()).click()
    const bankSwitch = finance().getByRole('switch', { name: '網銀視窗', exact: true })
    await expect(bankSwitch).not.toBeChecked()
    await bankSwitch.click()
    const risk = dialog('啟用網銀視窗')
    const checks = risk.getByRole('checkbox')
    const enable = button('啟用', risk)
    await expect(checks).toHaveCount(3)
    await expect(enable).toBeDisabled()
    await snap('finance-risk')
    for (const check of await checks.all()) {
      await expect(check).not.toBeChecked()
      await check.check()
    }
    for (const check of await checks.all()) {
      await check.uncheck()
      await expect(enable).toBeDisabled()
      await check.check()
    }
    await enable.click()
    await expect(risk).toBeHidden()

    await button('開啟網銀視窗', finance()).click()
    await page.getByRole('textbox', { name: '網銀網址', exact: true }).fill(url)
    await button('下一步').click()
    expect(bankRequests).toBe(0)
    await button('確認開啟').click()
    // The bar and the bank page are both Playwright pages; only the local bar is a data: document.
    const runningApp = app
    await expect.poll(() => runningApp.windows().some(candidate => candidate.url().startsWith('data:'))).toBe(true)
    const bank = runningApp.windows().find(candidate => candidate.url().startsWith('data:'))!
    await expect.poll(() => bankRequests).toBeGreaterThan(0)
    await expect.poll(() => runningApp.evaluate(({ webContents }, address) => webContents.getAllWebContents()
      .some(view => view.getURL() === address && !view.isLoading()), url)).toBe(true)
    await expect(bank.locator('strong')).toHaveText('127.0.0.1')

    // Both documents are sandboxed, preload-free and in a throwaway session; the bank page sits below our bar.
    const shape = await runningApp.evaluate(({ BrowserWindow, session }) => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('data:'))!
      const view = win.contentView.children[0] as Electron.WebContentsView
      const [width, height] = win.getContentSize()
      return {
        size: { width, height }, bounds: view.getBounds(),
        contents: [win.webContents, view.webContents].map(contents => {
          const prefs = (contents as unknown as { getLastWebPreferences(): Electron.WebPreferences }).getLastWebPreferences()
          return {
            sandbox: prefs.sandbox, contextIsolation: prefs.contextIsolation, nodeIntegration: prefs.nodeIntegration,
            preload: prefs.preload ?? '', isolated: contents.session !== session.defaultSession,
            persistent: contents.session.isPersistent(),
          }
        }),
      }
    })
    const locked = { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: '', isolated: true, persistent: false }
    expect(shape.contents).toEqual([locked, locked])
    expect(shape.bounds).toEqual({ x: 0, y: 80, width: shape.size.width, height: shape.size.height - 80 })
    await snapBank()

    const bankPage = runningApp.windows().find(candidate => candidate.url() === url)!
    expect(await bankPage.evaluate(() => Notification.requestPermission())).toBe('denied')

    await button('讀取這一頁的交易', bank).click()
    await confirmImport('1,280', '12345')
    await expect(finance()).toContainText('可能已收款')
    await button('確認收款', finance()).click()
    await button('建立回覆草稿', finance()).click()
    expect(await page.evaluate(async () => (await window.office.read()).drafts[0].body)).toBe('已收到您的款項，謝謝！')
    await bank.bringToFront()
    // Another origin is another bank in test mode: the navigation is stopped and the bar says so.
    await bankPage.evaluate(other => { location.href = other }, url.replace('127.0.0.1', 'localhost'))
    await expect(bank.getByText('已擋下不安全或跨網站的連結')).toBeVisible()
    expect(bankRequests).toBe(1)
    await button('讀取這一頁的交易', bank).click()
    const repeated = dialog('預覽入帳紀錄')
    await expect(repeated.getByRole('checkbox')).not.toBeChecked()
    await expect(button('確認匯入', repeated)).toBeDisabled()
    await button('關閉', repeated).click()
    expect(bankRequests).toBe(1)
    await button('入帳紀錄', finance()).click()
    await expect(finance()).toContainText('已收款')
    await button('待收款', finance()).click()

    await order('棉布提袋', '760', '54321')
    await order('竹編小籃', '760', '54321')
    const choosing = page.waitForEvent('filechooser')
    await button('匯入網銀明細檔', finance()).click()
    await (await choosing).setFiles({
      name: 'receipts.csv', mimeType: 'text/csv',
      buffer: Buffer.from(`日期,存入,摘要,對方帳號\n${today},760,轉入,0000054321\n`),
    })
    await confirmImport('760', '54321')
    await expect(finance().getByRole('heading', { name: '需要你決定', exact: true })).toBeVisible()
    const firstChoice = finance().getByRole('button', { name: /(?=.*棉布提袋)(?=.*確認收款)/ })
    const secondChoice = finance().getByRole('button', { name: /(?=.*竹編小籃)(?=.*確認收款)/ })
    await expect(firstChoice).toBeVisible()
    await expect(secondChoice).toBeVisible()
    await firstChoice.click()
    await expect(secondChoice).toBeHidden()
    await snap('finance-list')

    await button('貼上入帳通知', finance()).click()
    await page.getByLabel('入帳通知', { exact: true }).fill(`${today} 入帳 NT$620 後五碼 67890`)
    await button('預覽').click()
    await confirmImport('620', '67890')
    await button('入帳紀錄', finance()).click()
    await expect(finance()).toContainText('67890')

    await expect.poll(() => existsSync(file)).toBe(true)
    await button('對帳設定', finance()).click()
    await button('清除收款資料', finance()).click()
    await button('確認清除').click()
    await expect.poll(() => existsSync(file)).toBe(false)
    await expect.poll(() => bank.isClosed()).toBe(true)
    await expect(finance().getByText('竹編小籃', { exact: true })).toHaveCount(0)
    await button('入帳紀錄', finance()).click()
    await expect(finance()).not.toContainText('67890')
    expect(errors).toEqual([])
  } finally {
    try { await app?.close() } finally {
      if (server.listening) {
        const closed = once(server, 'close')
        server.close()
        server.closeAllConnections()
        await closed
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('connect Gmail with consent, match a verified deposit and delete mailbox settings', async () => {
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'mail-test-'))
  const file = resolve(dir, 'mail.bin')
  const errors: string[] = []
  let app: ElectronApplication | undefined
  try {
    writeFileSync(resolve(dir, 'notice.eml'), [
      'Received: from bank.tw by mx.google.com with ESMTPS',
      'From: Bank <notice@bank.tw>', 'Date: ' + new Date().toUTCString(),
      'Authentication-Results: mx.google.com; dmarc=pass header.from=bank.tw',
      'Content-Type: text/plain; charset=utf-8', '', '入帳 NT$1,280 後五碼 12345',
    ].join('\r\n'))
    app = await launch(dir, { LAOBANHAO_MAIL_TEST: dir })
    const page = await openFinance(app, errors)
    const { button, dialog, finance, order, snap } = controls(page)
    await order('手作茶具', '1280', '12345')
    const entry = finance().locator('.finance-row').filter({ hasText: '手作茶具' })
    await expect(entry).toContainText('待收款')
    await button('對帳設定', finance()).click()
    await button('設定信箱', finance()).click()
    const setup = dialog('設定信箱')
    await setup.getByLabel('Gmail 地址').fill('owner@example.com')
    const password = setup.getByLabel('應用程式密碼', { exact: true })
    await expect(password).toHaveAttribute('type', 'password')
    await expect(password).toHaveAttribute('autocomplete', 'off')
    await password.fill('xxxx xxxx xxxx xxxx')
    await setup.getByLabel('銀行通知的寄件者').fill('notice@bank.tw')
    const save = button('儲存', setup)
    const checks = setup.getByRole('checkbox')
    await expect(checks).toHaveCount(3)
    await snap('finance-mail-setup')
    for (const check of await checks.all()) {
      await expect(save).toBeDisabled()
      await check.check()
    }
    await save.click()
    await expect(setup.getByRole('alert')).toHaveText('登入失敗，請重新產生應用程式密碼再設定一次')
    expect(existsSync(file)).toBe(false)
    await password.fill('abcd abcd abcd abcd')
    await save.click()
    await expect(setup).toBeHidden()
    expect(existsSync(file)).toBe(true)
    await expect(finance()).toContainText('owner@example.com')
    await expect(finance()).toContainText('notice@bank.tw')
    await expect(finance()).toContainText('上次檢查：')
    await snap('finance-mail')
    await button('待收款', finance()).click()
    await expect(entry).toContainText('可能已收款')
    await expect(entry).toContainText('信箱')
    await button('入帳紀錄', finance()).click()
    await expect(finance().getByRole('table')).toContainText('1,280')
    await button('對帳設定', finance()).click()
    await button('停用並刪除信箱設定', finance()).click()
    await expect(button('設定信箱', finance())).toBeVisible()
    await expect(finance()).not.toContainText('owner@example.com')
    expect(existsSync(file)).toBe(false)
    expect(errors).toEqual([])
  } finally {
    try { await app?.close() } finally { rmSync(dir, { recursive: true, force: true }) }
  }
})
