import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { channelId, answer, refund, refundDraft, routine, secret } from '../lineFake'
import { archive, excel, word } from '../officeArchive'
import { expectClearFloor } from './geometry'
import { shirts } from '../../src/shared/model'
import { screenshotDraft, revisedDraft, cloudFake, pack, shopRole, preorder, updatedTitle, code, freeJob, freeDraft, freeSummary, packDraft, packSummary, busyJob } from '../cloudFake'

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
    await button('之後再填').click()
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
    await expect(hire).toHaveCount(0)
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
    expect(mock.pointRefunds).toBe(2)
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

test('gates free attachments and reads paid pictures and files into business details, teammate instructions and tasks', async () => {
  let url: string
  const mock = cloudFake(() => url)
  const server = createServer(mock.handle)
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'business-test-'))
  let app: ElectronApplication | undefined
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    app = await _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: url },
    })
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const read = () => page.evaluate(() => window.office.read())
    const picture = { name: 'shop.png', mimeType: 'image/png', buffer: readFileSync('src/web/public/icon-192.png') }
    const pdf = { name: '取貨單.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') }
    const docx = { name: '價目表.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await archive(word, true) }
    const xlsx = { name: '庫存.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await archive(excel) }
    const paste = (area: ReturnType<Page['getByLabel']>, file = picture, drop = false) =>
      area.evaluate((node, { bytes, name, type, drop }) => {
        const data = new DataTransfer()
        data.items.add(new File([new Uint8Array(bytes)], name, { type }))
        const options = { bubbles: true, cancelable: true }
        node.dispatchEvent(drop ? new DragEvent('drop', { ...options, dataTransfer: data }) :
          new ClipboardEvent('paste', { ...options, clipboardData: data }))
      }, { bytes: Array.from(file.buffer), name: file.name, type: file.mimeType, drop })
    await page.evaluate(async ({ shirts }) => {
      await window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'builtin',
      }, [{ roleId: 'assistant', name: '米米', look: { seed: 27, shirt: shirts[0] } }])
      await window.office.account()
    }, { shirts })
    const box = page.getByLabel('交代工作給助理', { exact: true })
    const gate = page.getByRole('dialog', { name: '圖片和檔案是加值功能' })
    await box.fill(freeJob)
    await button('加入圖片或檔案').click()
    await expect(gate).toBeVisible()
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/paid-reading.png' })
    await button('看看點數和方案').click()
    const points = page.getByRole('dialog', { name: '點數與擴充包' })
    await expect(points.locator('dd').last()).toHaveText('0')
    await points.getByRole('button', { name: '關閉' }).click()
    for (const drop of [false, true]) {
      await paste(box, drop ? docx : picture, drop)
      await expect(gate).toBeVisible()
      await button('先用文字').click()
      await expect(box).toHaveValue(freeJob)
      await expect(page.locator('.screenshot-list')).toHaveCount(0)
    }
    expect(mock.charges).toEqual([])
    await button('交給助理').click()
    await expect.poll(async () => (await read()).tasks[0]?.status).toBe('done')
    expect(mock.charges).toEqual(['free', 'free', 'free'])
    mock.points = 10
    await button('設定').click()
    const settings = page.getByRole('dialog', { name: '設定' })
    const balance = page.locator('.points dd').last()
    await expect(balance).toHaveText('10')
    await settings.getByRole('button', { name: '店家資料', exact: true }).click()
    const business = page.getByRole('dialog', { name: '店家資料' })
    await business.getByLabel('營業或回覆時間').fill('週五和週六營業')
    const products = business.getByLabel('主要商品或服務與價格')
    await products.fill('手作茶杯 NT$380')
    await paste(products)
    await expect(products).toHaveValue('手作茶杯 NT$380' + screenshotDraft)
    await expect(balance).toHaveText('9')
    await paste(products, pdf, true)
    await expect(products).toHaveValue('手作茶杯 NT$380' + screenshotDraft.repeat(2))
    await expect(balance).toHaveText('8')
    await products.locator('..').locator('input[multiple]').setInputFiles([docx, xlsx])
    await expect(products).toHaveValue(/茶杯 & 茶壺[\s\S]*【工作表：價格 & 庫存】[\s\S]*手作茶杯\t藍色\t380.00/)
    await expect(balance).toHaveText('8')
    const savedProducts = await products.inputValue()
    await business.getByRole('textbox', { name: /^把手邊有的資料貼上來/ }).fill('手作茶杯 380 元，週六 11 點到 19 點，接受銀行轉帳')
    await business.getByRole('button', { name: '幫我整理', exact: true }).click()
    await expect(business.getByText('待你確認', { exact: true })).toHaveCount(2)
    await expect(business.getByLabel('營業或回覆時間')).toHaveValue('週五和週六營業')
    await business.locator('.business-input').filter({ has: page.getByLabel('付款方式') })
      .getByRole('button', { name: '採用這個建議' }).click()
    await expect(business.getByLabel('付款方式')).toHaveValue('銀行轉帳')
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/business-facts.png' })
    await business.getByRole('button', { name: '儲存', exact: true }).click()
    await expect.poll(async () => (await read()).profile?.business)
      .toEqual({ hours: '週五和週六營業', products: savedProducts, payment: '銀行轉帳' })
    await expect(business).toHaveCount(0)
    await settings.getByRole('button', { name: '關閉', exact: true }).click()
    await button('聘請夥伴').click()
    const hire = page.getByRole('dialog', { name: '聘請夥伴' })
    await hire.getByLabel('名字', { exact: true }).fill('小晴')
    await hire.getByRole('button', { name: '客服部' }).click()
    await hire.getByRole('radio', { name: /售後客服/ }).check()
    const work = hire.getByLabel('工作說明', { exact: true })
    await work.fill('草稿請先檢查。')
    await work.evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(2, 2))
    await paste(work)
    await expect(work).toHaveValue('草稿' + screenshotDraft + '請先檢查。')
    await hire.getByRole('button', { name: '聘請夥伴', exact: true }).click()
    await expect(hire).toHaveCount(0)

    await box.fill('幫我回覆客人的取貨問題。')
    await paste(box)
    const list = page.locator('.screenshot-list')
    await expect(list.locator('img')).toHaveCount(1)
    await expect(list).toContainText('已讀取')
    await expect.poll(async () => (await read()).cloud?.account?.points).toBe(5)
    await paste(box, pdf)
    await expect(list.getByText('已讀取', { exact: true })).toHaveCount(2)
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/task-files.png' })
    const chooser = page.waitForEvent('filechooser')
    await button('加入圖片或檔案').click()
    await (await chooser).setFiles([docx, xlsx])
    await expect(list.getByText('已讀取', { exact: true })).toHaveCount(4)
    expect((await read()).cloud?.account?.points).toBe(4)
    expect(mock.charges.slice(3)).toEqual(Array(6).fill('point'))
    mock.points = 0
    await paste(box, pdf)
    await expect(gate).toBeVisible()
    await button('先用文字').click()
    await expect(list.locator('li')).toHaveCount(4)
    await page.evaluate(() => window.office.settings('zh-TW', 'demo'))
    await button('交給助理').click()
    await expect.poll(async () => (await read()).tasks[0]?.status).toBe('done')
    await button('工作紀錄').click()
    const history = page.getByRole('dialog', { name: '工作紀錄' })
    await expect(history.getByRole('heading', { name: '附件內容' })).toHaveCount(1)
    for (const file of [picture, pdf, docx, xlsx]) await expect(history).toContainText(file.name)
    await expect(history).toContainText('茶杯 & 茶壺')
    await expect(history).toContainText('【工作表：價格 & 庫存】')
    await expect(history).toContainText(screenshotDraft)
    expect(JSON.stringify(await read())).not.toContain('base64,')
    expect([...errors, ...mock.errors]).toEqual([])
  } finally {
    try { await app?.close() } finally {
      if (server.listening) {
        server.closeAllConnections()
        await new Promise<void>(done => server.close(() => done()))
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

async function withDraftLoop(run: (fixture: {
  page: Page; card: Locator; mock: ReturnType<typeof cloudFake>; button: (name: string) => Locator
}) => Promise<void>) {
  let url: string
  const mock = cloudFake(() => url)
  mock.draftLoop = true
  mock.points = 6
  const server = createServer(mock.handle)
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'draft-loop-'))
  let app: ElectronApplication | undefined
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    app = await _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        ...(screenshots ? ['--force-device-scale-factor=2'] : []), '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: url, LAOBANHAO_SITE_URL: url },
    })
    const page = await app.firstWindow()
    page.on('pageerror', error => mock.errors.push(error.message))
    page.on('console', msg => { if (msg.type() === 'error') mock.errors.push(msg.text()) })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await expect(button('下一步')).toBeVisible()
    await page.evaluate(shirt => window.office.setup({
      ownerName: '明美', businessName: '春日雜貨店', language: 'zh-TW', businessKind: 'retail', defaultEngine: 'builtin',
    }, [
      { roleId: 'assistant', name: '米米', look: { seed: 1, shirt } },
      { roleId: 'aftersales', name: '小晴', look: { seed: 2, shirt } },
    ]), shirts[0])
    await page.getByLabel('交代工作給助理', { exact: true }).fill(freeJob)
    await button('交給助理').click()
    const card = page.locator('aside .card').filter({ hasText: '小晴' })
    await expect(card.locator('.snippet')).toHaveText(freeDraft)
    await run({ page, card, mock, button })
    expect(mock.errors).toEqual([])
  } finally {
    await app?.close()
    if (server.listening) {
      server.closeAllConnections()
      await new Promise<void>(done => server.close(() => done()))
    }
    rmSync(dir, { force: true, recursive: true })
  }
}

test('answer two questions, revise a draft and manage what the teammate remembers', async () => {
  await withDraftLoop(async ({ page, card, mock, button }) => {
    const snap = async (name: string) => {
      if (screenshots) await page.screenshot({ path: `docs/screenshots/${name}.png`, scale: 'device' })
    }
    const questions = card.getByRole('region', { name: '需要你回答' })
    await expect(questions).toBeVisible()
    await expect(page.locator('.desk-questions')).toHaveText('? 2')
    await expect(card).not.toContainText('【需要老闆回答】')
    await snap('needs-answer')
    await questions.getByRole('button', { name: /週六.*建議/ }).click()
    await questions.getByRole('textbox', { name: /取貨地點在哪裡/ }).fill('市集入口')
    await questions.getByRole('button', { name: '送出回答' }).click()
    await expect(card.locator('.snippet')).toHaveText(revisedDraft)
    await expect(questions).toHaveCount(0)

    await button('設定').click()
    const settings = page.getByRole('dialog', { name: '設定' })
    await settings.getByRole('button', { name: '店家資料' }).click()
    const details = page.getByRole('dialog', { name: '店家資料' })
    await expect(details.getByRole('heading', { name: '老闆說過的事' })).toBeVisible()
    await expect(details.getByRole('textbox', { name: '回答', exact: true }).nth(0)).toHaveValue('週六')
    await expect(details.getByRole('textbox', { name: '回答', exact: true }).nth(1)).toHaveValue('市集入口')
    await details.getByRole('button', { name: '關閉' }).click()
    await settings.getByRole('button', { name: '關閉' }).click()

    await card.getByRole('button', { name: '上一版' }).click()
    await expect(card.locator('.snippet')).toHaveText(freeDraft)
    await card.getByRole('button', { name: '下一版' }).click()
    await expect(card.locator('.snippet')).toHaveText(revisedDraft)
    await card.getByRole('button', { name: '短一點', exact: true }).click()
    await snap('revise-draft')
    await card.getByRole('button', { name: '請夥伴修改' }).click()
    await expect(card.locator('.snippet')).toHaveText('週六開店。')
    await expect(card.getByText('以後都這樣做嗎？')).toHaveCount(0)
    await card.getByRole('textbox', { name: /^想怎麼改/ }).fill('語氣輕鬆一點，不要用驚嘆號')
    await card.getByRole('button', { name: '請夥伴修改' }).click()
    await expect(card.locator('.snippet')).toHaveText('週六見，歡迎來逛逛。')
    await card.getByRole('button', { name: '記住', exact: true }).click()

    await page.locator('.desk').filter({ hasText: '小晴' }).click()
    const editor = page.getByRole('dialog', { name: '編輯夥伴' })
    const rule = editor.getByText('語氣輕鬆一點，不要用驚嘆號', { exact: true })
    await expect(rule).toBeVisible()
    await rule.scrollIntoViewIfNeeded()
    await snap('teammate-memory')
    await editor.getByRole('button', { name: '刪除這項' }).click()
    await editor.getByRole('button', { name: '儲存' }).click()
    await expect(editor).toHaveCount(0)
    await page.locator('.desk').filter({ hasText: '小晴' }).click()
    await expect(rule).toHaveCount(0)
    expect(mock.charges).toHaveLength(6)
  })
})

for (const unchanged of [1, 2]) {
  test(`handles ${unchanged} unchanged revision ${unchanged === 1 ? 'reply' : 'replies'}`, async () => {
    await withDraftLoop(async ({ page, card, mock }) => {
      await expect.poll(() => mock.charges.length).toBe(3)
      mock.unchangedRevisions = unchanged
      const readDraft = () => page.evaluate(async () => (await window.office.read()).drafts[0])
      const before = await readDraft()
      await card.getByRole('button', { name: '短一點', exact: true }).click()
      await card.getByRole('button', { name: '請夥伴修改' }).click()
      if (unchanged === 1) {
        await expect(card.locator('.snippet')).toHaveText('週六開店。')
        expect((await readDraft()).versions).toEqual([...(before.versions ?? []), before.body])
      } else {
        await expect(card.getByRole('alert')).toHaveText('夥伴這次沒有改動內容。換個說法再試一次，例如「刪掉最後一句」。')
        await expect(card.locator('.snippet')).toHaveText(freeDraft)
        expect((await readDraft()).versions).toEqual(before.versions)
      }
      expect(mock.charges.slice(3)).toEqual(['point', 'point'])
    })
  })
}

test('keeps a conversation, queues two turns in order, cancels another and sends directly', async () => {
  const mock = cloudFake(() => url)
  mock.freeLeftToday = 30
  mkdirSync('.cache', { recursive: true })
  const server = createServer(mock.handle)
  const dir = mkdtempSync(resolve('.cache', 'office-flow-'))
  let app: ElectronApplication | undefined
  let url: string
  let release: (() => void) | undefined
  const first = '先寫春日市集公告'
  const second = '接著補上取貨資訊'
  const third = '再加上營業時間'
  const canceled = '這則訊息要取消'
  const direct = '請單獨寫退貨說明'
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    app = await _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: url, LAOBANHAO_SITE_URL: url, LAOBANHAO_LINE_API: url },
    })
    const page = await app.firstWindow()
    await page.getByRole('heading', { name: '歡迎來到你的辦公室' }).waitFor()
    page.on('pageerror', error => mock.errors.push(error.message))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.evaluate(async () => window.office.setup({
      ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'builtin',
    }, [
      { name: '小樂', roleId: 'assistant', look: { shirt: '#009e93', seed: 1 } },
      { name: '小米', roleId: 'aftersales', look: { shirt: '#2864ea', seed: 2 } },
    ]))
    const read = () => page.evaluate(() => window.office.read())
    const log = page.getByRole('log', { name: '對話' })
    const expand = page.getByRole('button', { name: '看完整對話' })
    const back = page.getByRole('button', { name: '回到辦公室' })
    // Each character's height, and how far its own name plate reaches up over it.
    const characters = () => page.locator('.tiles .desk').evaluateAll(desks => desks.map(desk => {
      const person = desk.querySelector('.person')!.getBoundingClientRect()
      return [Math.round(person.height), Math.round(person.bottom - desk.querySelector('.plate')!.getBoundingClientRect().top)]
    }))
    await page.evaluate(() => window.office.dismissFirstDay())
    await expect(page.getByRole('region', { name: '第一天' })).toHaveCount(0)
    expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([1320, 828])
    const without = await characters()
    const box = page.getByRole('textbox', { name: '交代工作給助理' })
    async function send(text: string) {
      await box.fill(text)
      await page.getByRole('button', { name: '交給助理', exact: true }).click()
      await expect(box).toBeEmpty()
    }

    release = mock.holdNextWork()
    await send(first)
    await expect.poll(() => mock.workPrompts.length).toBe(1)
    await send(second)
    await send(third)
    await send(canceled)
    await expand.click()
    await expect(log).toBeFocused()
    await expect(page.locator('.floor')).toBeHidden()
    await expect(log.getByText('排隊中', { exact: true })).toHaveCount(3)
    await log.locator('.turn', { hasText: canceled }).getByRole('button', { name: '取消排隊' }).click()
    await expect(log).not.toContainText(canceled)
    await expect(log.getByText('排隊中', { exact: true })).toHaveCount(2)
    release()
    await expect.poll(async () => (await read()).tasks.map(task => task.status)).toEqual(['done', 'done', 'done'])

    const payloads = () => mock.workPrompts.map(prompt =>
      JSON.parse(prompt.split('<quoted-conversation>\n').at(-1)!.split('\n</quoted-conversation>')[0]))
    const plans = payloads().filter(data => data.team)
    expect(plans.map(data => data.ownerRequest)).toEqual([first, second, third])
    expect(plans[1]['先前對話']).toEqual([{ owner: first, assistant: freeSummary }])
    expect(plans[2]['先前對話'].map((pair: { owner: string }) => pair.owner)).toEqual([first, second])
    await expect(log.locator('.owner-message p')).toHaveText([first, second, third])
    expect(await page.locator('.board').evaluate(board => board.scrollHeight <= board.clientHeight)).toBe(true)
    // The open thread takes the floor's place, scrolls to the oldest turn, and closes both ways.
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/conversation-open.png' })
    await log.evaluate(list => list.scrollTo(0, 0))
    await expect(log.locator('.turn').first().locator('.owner-message')).toBeInViewport({ ratio: 1 })
    await back.click()
    await expect(page.locator('.floor')).toBeVisible()
    await expect(log).toHaveCount(0)
    await expect(expand).toBeFocused()
    await expand.press('Enter')
    await expect(log).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(expand).toBeFocused()
    // Collapsed: only the newest exchange, and the desks keep their size with no plate over its character.
    await expect(page.locator('.latest-owner')).toContainText(third)
    await expect(page.locator('.latest-reply')).toContainText('小樂 ' + freeSummary)
    const now = await characters()
    for (const [index, [height, overlap]] of now.entries()) {
      expect(height).toBeGreaterThanOrEqual(without[index][0])
      expect(overlap).toBeLessThanOrEqual(9)
    }
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/conversation.png' })
    await expand.click()
    await send('收起對話看大家工作')
    await expect(log).toHaveCount(0)
    await expect.poll(async () => (await read()).tasks[0]?.status).toBe('done')

    await page.getByRole('button', { name: '開始新話題' }).click()
    await expand.click()
    await expect(log.getByText('新話題', { exact: true })).toBeVisible()
    await back.click()
    await page.getByRole('button', { name: /售後客服.*小米/ }).click()
    const editor = page.getByRole('dialog', { name: '編輯夥伴' })
    await editor.getByRole('textbox', { name: '直接交代給小米' }).fill(direct)
    await editor.getByRole('button', { name: '交給夥伴', exact: true }).click()
    await expect.poll(async () => (await read()).tasks[0]?.status).toBe('done')
    const request = payloads().filter(data => data.ownerRequest === direct)
    expect(request).toEqual([{ ownerRequest: direct, assignment: direct }])
    await expand.click()
    await expect(log.locator('.turn', { hasText: direct })).toContainText('直接交代給小米')
    expect(mock.errors).toEqual([])
  } finally {
    release?.()
    try { await app?.close() } finally {
      if (server.listening) {
        server.closeAllConnections()
        await new Promise<void>(done => server.close(() => done()))
      }
      rmSync(dir, { recursive: true, force: true })
    }
  }
})
