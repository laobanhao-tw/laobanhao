import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { channelId, answer, refund, refundDraft, routine, secret } from '../lineFake'
import { expectClearFloor } from './geometry'
import { cloudFake, pack, shopRole, preorder, updatedTitle, code, freeJob, freeDraft, freeSummary, packDraft, packSummary, busyJob } from '../cloudFake'

const screenshots = process.env.npm_lifecycle_event === 'screenshots'
test('use built-in AI, redeem points and a pack, and reopen with the updated pack', async () => {
  test.setTimeout(120000)
  const mock = cloudFake(() => url)
  const { line, dailyLimit, charges, packDownloads, errors } = mock
  const server = createServer(mock.handle)

  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'cloud-test-'))
  let app: ElectronApplication | undefined
  let page!: Page
  let url: string
  async function open() {
    app = await _electron.launch({
      args: [
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        ...(screenshots ? ['--force-device-scale-factor=2'] : []),
        '--user-data-dir=' + dir, resolve('.'),
      ],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: url, LAOBANHAO_SITE_URL: url, LAOBANHAO_LINE_API: url },
      timeout: 20000,
    })
    app.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
    const observe = (p: Page) => {
      p.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
      p.on('pageerror', error => errors.push(error.message))
    }
    app.on('window', observe)
    for (const p of app.windows()) observe(p)
    page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      [screenshots ? 1280 : 1100, screenshots ? 800 : 700] as const)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    page.setDefaultTimeout(6500)
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const next = () => button('下一步').click()
  const composer = () => page.getByLabel('交代工作給助理', { exact: true })
  const pointsPanel = () => page.locator('.points')
  const priority = () => page.getByRole('switch', { name: '有點數時優先使用點數（品質較好）' })
  const balance = (value: number) => expect(pointsPanel()).toContainText(new RegExp(`點數餘額\\s*${value}(?!\\d)`))
  async function submit(text: string) {
    await composer().fill(text)
    await button('交給助理').click()
  }
  async function snap(name: 'points' | 'jobs' | 'line-connect' | 'line-inbox') {
    if (!screenshots) return
    expect(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, document.documentElement.lang]))
      .toEqual([1280, 800, 2, 'zh-TW'])
    const png = await page.screenshot({ path: `docs/screenshots/${name}.png`, scale: 'device' })
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2560, 1600])
  }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    await open()
    await expect(page.getByRole('heading', { name: '歡迎來到你的辦公室' })).toBeVisible()
    await next()
    await page.getByLabel('你的名字').fill('明美')
    await next()
    await page.getByLabel('店名或公司名稱').fill('春日雜貨店')
    await page.getByLabel('使用類型').selectOption('retail')
    await next()
    await next()
    await next()
    await expect(page.getByRole('button', { name: /^內建 AI（免安裝）/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: /^試玩/ })).toBeEnabled()
    await button('進入辦公室').click()

    await expect(composer()).toBeVisible()
    expect(mock.accountsCreated).toBe(0)
    const freeJobs = page.locator('.jobs button')
    await expect(freeJobs).toHaveCount(6)
    await freeJobs.first().click()
    await expect(composer()).toHaveValue(/週末優惠/)
    expect(mock.accountsCreated).toBe(0)
    const teammate = await page.evaluate(async () => (await window.office.read()).members.at(-1)!.name)
    await submit(freeJob)
    const firstDraft = page.locator('aside .card', { hasText: freeDraft })
    await expect(firstDraft).toContainText(teammate)
    await expect(page.locator('.composer')).toContainText(freeSummary)
    expect(charges).toEqual(['free', 'free', 'free'])

    await submit('幫我草擬下週的到貨通知。')
    const alert = page.locator('aside [role="alert"]')
    await expect(alert).toContainText('今天的免費次數用完了，明天會再補滿，或使用點數')
    await expect(page.locator('aside').getByRole('button', { name: '購買點數', exact: true })).toBeVisible()

    await button('設定').click()
    await expect(page.getByRole('heading', { name: '點數與擴充包' })).toBeVisible()
    await expect(pointsPanel()).toContainText(/今日免費次數\s*0\s*[/／]\s*3/)
    await balance(0)
    await expect(pointsPanel().getByText(pack.name['zh-TW'])).toHaveCount(0)
    expect(packDownloads).toEqual([])
    const redeem = page.getByLabel('輸入序號', { exact: true })
    await redeem.fill('HB-22222-33333-44444')
    await button('兌換').click()
    await expect(pointsPanel()).toContainText('序號不正確或已經用過')
    mock.freeLeftToday = dailyLimit // Simulate the next Taiwan day so both payment options are available.
    await redeem.fill(code)
    await button('兌換').click()
    await expect(pointsPanel().getByText(pack.name['zh-TW'])).toBeVisible()
    await balance(12)
    await expect(pointsPanel()).toContainText(/今日免費次數\s*3\s*[/／]\s*3/)
    await snap('points')
    await expect(priority()).not.toBeChecked()
    await priority().click()
    await expect(priority()).toBeChecked()
    await button('儲存').click()

    await button('聘請夥伴').click()
    const hire = page.getByRole('dialog', { name: '聘請夥伴' })
    await expect(hire.getByRole('button', { name: '用這個擴充包的建議團隊' })).toBeEnabled()
    await hire.getByRole('button', { name: pack.name['zh-TW'], exact: true }).click()
    const role = hire.getByRole('radio', { name: /門市小幫手/ })
    await expect(hire.getByText(shopRole.summary['zh-TW'])).toBeVisible()
    await role.check()
    await hire.getByLabel('名字', { exact: true }).fill('小果')
    await hire.getByRole('button', { name: '聘請夥伴', exact: true }).click()
    await expect(page.getByRole('button', { name: /門市小幫手.*小果/ })).toBeVisible()

    await expect(page.locator('.desk')).toHaveCount(5)
    expect((await page.evaluate(() => window.office.read())).cloud?.seats).toBe(4)
    await button('聘請夥伴').click()
    const full = page.getByRole('dialog', { name: '座位都坐滿了' })
    await expect(full.getByRole('button', { name: '了解更大的辦公室' })).toBeEnabled()
    await expect(full).toContainText('你目前有 4 個夥伴座位')
    await full.getByRole('button', { name: '關閉' }).click()

    const chip = page.locator('.jobs').getByRole('button', { name: preorder.title['zh-TW'], exact: true })
    await chip.click()
    await expect(composer()).toHaveValue(preorder.prompt['zh-TW'])
    await button('交給助理').click()
    await expect(page.locator('aside .card', { hasText: packDraft })).toContainText('小果')
    await expect(page.locator('.composer')).toContainText(packSummary)
    expect(charges).toEqual(['free', 'free', 'free', 'point', 'point', 'point'])
    await chip.click()
    await expect(composer()).toHaveValue(preorder.prompt['zh-TW'])
    await expectClearFloor(page)
    await snap('jobs')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await page.locator('.jobs button').evaluateAll(buttons =>
      buttons.every(b => b.getBoundingClientRect().height >= 40 && b.getBoundingClientRect().width >= 40))).toBe(true)

    await submit(busyJob)
    await expect(alert).toContainText('AI 現在比較忙，請稍後再試')
    await expect(page.locator('aside .card')).toHaveCount(2)
    expect(mock.pointRefunds).toBe(1)
    await button('設定').click()
    await balance(9)
    await expect(pointsPanel()).toContainText(/今日免費次數\s*3\s*[/／]\s*3/)
    await button('取消').click()

    await app!.close()
    app = undefined
    const localPack = () => JSON.parse(readFileSync(resolve(dir, 'packs', `${pack.id}.json`), 'utf8'))
    expect(localPack().version).toBe(1)
    mock.version = 2
    await open()
    await expect(page.locator('.jobs').getByRole('button', { name: updatedTitle['zh-TW'], exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /門市小幫手.*小果/ })).toBeVisible()
    expect(localPack().version).toBe(2)
    expect(packDownloads).toEqual([1, 2])
    expect(mock.accountsCreated).toBe(1)
    await button('設定').click()
    await balance(9)
    await expect(priority()).toBeChecked()
    // The busy task stays on screen until the next one; show a healthy office from here on.
    await button('取消').click()
    await submit(preorder.prompt['zh-TW'])
    await expect(page.locator('.composer')).toContainText(packSummary)
    await button('設定').click()

    const panel = page.getByRole('dialog', { name: '連接 LINE 官方帳號', exact: true })
    const inPanel = (name: string) => panel.getByRole('button', { name, exact: true })
    const closeSettings = async () => {
      await inPanel('關閉').click()
      await button('取消').click()
    }
    await button('連接 LINE 官方帳號').click()
    await expect(inPanel('自動回覆')).toHaveAttribute('aria-pressed', 'true')
    await inPanel('我來按傳送').click()
    await inPanel('改用手動連接').click()
    await snap('line-connect')
    await panel.getByLabel('Channel ID', { exact: true }).fill(channelId)
    await panel.getByLabel('Channel secret', { exact: true }).fill(secret)
    await panel.getByLabel('店家網站（選填）').fill('https://haru.example')
    line.active = false
    await inPanel('連接並測試').click()
    await expect(panel).toContainText('春日雜貨店 · @haru')
    await expect(panel.getByRole('alert')).toContainText('Use webhook')
    expect(line.endpoint).toBe(url + '/api/line/hook/' + 'x'.repeat(43))
    await expect(inPanel('再試一次')).toBeEnabled()
    line.active = true
    await inPanel('再試一次').click()
    await expect(inPanel('儲存')).toBeEnabled()
    await closeSettings()
    await expect(page.locator('header')).toContainText('LINE 已連線・等你按傳送')
    const inbox = page.locator('aside')
    const card = (message: string) => inbox.locator('.line-card').filter({ hasText: message })
    line.enqueue([{ id: 'manual', text: routine }])
    const manual = card(routine)
    await expect(manual.getByLabel('草稿')).toHaveValue(answer, { timeout: 15000 })
    await expect(manual).toContainText('小晴')
    await expect(manual).toContainText('一分鐘內回覆，免費')
    expect(line.sent).toHaveLength(0)
    await snap('line-inbox')
    const edited = '週六可以取貨，請問幾點方便？'
    await manual.getByLabel('草稿').fill(edited)
    await manual.getByRole('button', { name: '傳送', exact: true }).click()
    await expect(manual).toHaveCount(0)
    expect(line.sent).toEqual([expect.objectContaining({ route: 'reply', replyToken: 'reply-manual', text: edited })])
    await button('已傳送').click()
    await expect(card(routine)).toContainText(edited)
    await expect(card(routine)).toContainText('免費回覆')
    await button('待確認').click()
    await button('設定').click()
    await button('連接 LINE 官方帳號').click()
    await inPanel('自動回覆').click()
    await inPanel('儲存').click()
    await expect(panel).toContainText('已儲存回覆設定')
    await closeSettings()
    await expect(page.locator('header')).toContainText('LINE 已連線・自動回覆中')
    line.enqueue([{ id: 'auto', text: routine }, { id: 'refund', text: refund }])
    line.enqueue([{ id: 'forged', text: '偽造訊息' }], true)
    await expect(card(refund).getByLabel('草稿')).toHaveValue(refundDraft, { timeout: 15000 })
    await expect(card(refund)).toContainText('會用掉 1 則官方帳號訊息額度（本月還剩 192 則）')
    await expect.poll(() => line.sent.length).toBe(3)
    expect(line.sent).toContainEqual(expect.objectContaining({ route: 'reply', replyToken: 'reply-auto', text: answer }))
    expect(line.sent).toContainEqual(expect.objectContaining({ route: 'reply', replyToken: 'reply-refund',
      text: '收到你的訊息了，這個問題我請負責人確認後盡快回覆你。' }))
    expect(line.prompts).toHaveLength(3)
    await expect.poll(() => line.rows.length).toBe(0)
    expect(await page.evaluate(async () => (await window.office.read()).line?.dropped)).toBe(1)
    await expect(inbox).not.toContainText('偽造訊息')
    await button('已傳送').click()
    await expect(card(routine).filter({ hasText: '自動' })).toContainText(answer)
    await expect(inbox).toContainText('今天自動回覆 1 / 300 則')
    await button('待確認').click()
    line.exhausted = true
    await card(refund).getByRole('button', { name: '傳送', exact: true }).click()
    await expect(card(refund).getByRole('alert')).toContainText('本月的官方帳號訊息額度已用完')
    expect(line.sent).toHaveLength(3)
    line.exhausted = false
    await page.getByRole('switch', { name: '暫停' }).click()
    await expect(card(refund).getByRole('button', { name: '傳送', exact: true })).toBeDisabled()
    await page.getByRole('switch', { name: '暫停' }).click()
    await inbox.locator('.card', { hasText: freeDraft }).getByRole('button', { name: '核准', exact: true }).click()
    await button('已核准').click()
    await button('群發給 LINE 好友').click()
    const sheet = page.getByRole('dialog', { name: '群發給 LINE 好友' })
    await expect(sheet).toContainText(freeDraft)
    await expect(sheet).toContainText('本月還剩 192 則')
    await expect(sheet).toContainText('每位好友會用掉 1 則')
    expect(line.sent).toHaveLength(3)
    await sheet.getByRole('button', { name: '確認群發' }).click()
    await expect(sheet).toHaveCount(0)
    expect(line.sent.at(-1)).toMatchObject({ route: 'broadcast', text: freeDraft })
    await button('設定').click()
    await button('連接 LINE 官方帳號').click()
    await inPanel('中斷連線').click()
    await expect(panel).toHaveCount(0)
    expect(line.deleted).toBe(true)
    expect(line.endpoint).toBe('')
    expect(await page.evaluate(async () => (await window.office.read()).line)).toBeUndefined()
  } finally {
    try {
      await app?.close()
    } finally {
      if (server.listening) {
        server.closeAllConnections()
        await new Promise<void>(done => server.close(() => done()))
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
  expect(errors).toEqual([])
})
