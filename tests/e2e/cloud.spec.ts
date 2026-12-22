import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { access, answer, fakeLine, refund, refundDraft, routine, secret } from '../lineFake'
import { expectClearFloor } from './geometry'

const screenshots = process.env.npm_lifecycle_event === 'screenshots'
const bilingual = (zh: string, en: string) => ({ 'zh-TW': zh, en })
const shopRole = {
  id: 'neighborhood-shop-counter', department: 'shop', icon: '🏪',
  name: bilingual('門市小幫手', 'Shop Assistant'),
  summary: bilingual('撰寫門市通知與商品預訂回覆。', 'Draft shop notices and replies to preorders.'),
  does: [bilingual('撰寫預訂回覆。', 'Draft preorder replies.')],
  wontDo: [bilingual('不替店家確認庫存。', 'Leave stock confirmation to the owner.')],
  instructions: bilingual('請用台灣的口吻寫門市通知，提醒老闆先核對庫存。', 'Draft shop notices and remind the owner to confirm stock.'),
}
const preorder = {
  id: 'preorder-reply', roleId: shopRole.id,
  title: bilingual('回覆商品預訂', 'Reply to a preorder'),
  prompt: bilingual('幫我寫一段週末手工果醬的預訂回覆，請客人留下口味、數量和取貨時間。', 'Draft a weekend jam preorder reply asking for flavor, quantity, and pickup time.'),
}
const pack = {
  id: 'neighborhood-shop', version: 1, name: bilingual('小店日常擴充包', 'Neighborhood Shop Pack'),
  summary: bilingual('準備門市公告和預訂回覆。', 'Prepare shop notices and preorder replies.'),
  businessKind: 'retail', roles: [shopRole], suggested: [shopRole.id], templates: [preorder],
}
const updatedTitle = bilingual('回覆門市預訂', 'Reply to a shop preorder')
const token = 'hbt_' + 'a'.repeat(43)
const code = 'HB-ABCD2-EFGH3-JKMN4'
const freeJob = '幫我整理春日雜貨店週末開店的準備工作。'
const freeDraft = '週末開店前，請核對收銀備用金和進貨單，再把限量果醬放到櫃檯。'
const packDraft = '想預訂週末的手工果醬嗎？請告訴我們口味、數量和取貨時間，我們確認庫存後會再回覆。'
const freeSummary = '開店準備清單已整理好，請先核對門市庫存。'
const packSummary = '果醬預訂回覆已寫好，請確認取貨時間再使用。'
const busyJob = '幫我寫一段臨時休店公告。'

test('use built-in AI, redeem points and a pack, and reopen with the updated pack', async () => {
  test.setTimeout(120000)
  const line = fakeLine(token)
  const dailyLimit = 3
  let freeLeftToday = dailyLimit
  let points = 0
  let ownsPack = false
  let version = 1
  let accountsCreated = 0
  let pointRefunds = 0
  const charges: string[] = []
  const packDownloads: number[] = []
  const errors: string[] = []
  const account = () => ({
    freeLeftToday, freeDailyLimit: dailyLimit, points, seats: ownsPack ? 4 : undefined,
    packs: ownsPack ? [{ id: pack.id, version, name: pack.name }] : [],
  })
  const server = createServer(async (request, response) => {
    const route = `${request.method} ${request.url}`
    const send = (status: number, body: object) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(body))
    }
    try {
      if (route === 'POST /api/accounts') {
        accountsCreated++
        return send(201, { token, ...account() })
      }
      let raw = ''
      for await (const chunk of request) raw += chunk
      if (request.url?.startsWith('/api/line/') || request.url?.startsWith('/v2/bot/') ||
          (route === 'POST /api/work' && raw.includes('<quoted-conversation>')))
        return line.handle(url, route, request.headers.authorization, raw, send)
      if (request.headers.authorization !== `Bearer ${token}`) return send(401, { error: 'bad_token' })
      if (route === 'GET /api/account') return send(200, account())
      if (route === `GET /api/packs/${pack.id}`) {
        if (!ownsPack) return send(403, { error: 'not_owned' })
        packDownloads.push(version)
        return send(200, { ...pack, version, templates: version === 1 ? [preorder] : [{ ...preorder, title: updatedTitle }] })
      }
      if (route === 'POST /api/redeem') {
        if (ownsPack || JSON.parse(raw).code !== code) return send(404, { error: 'bad_code' })
        ownsPack = true
        points += 12
        return send(200, account())
      }
      if (route === 'POST /api/work') {
        const { prompt, usePoints } = JSON.parse(raw) as { prompt: string; usePoints?: boolean }
        if (freeLeftToday === 0 && points === 0)
          return send(402, { error: 'no_allowance', reason: 'account', resetAt: '2030-01-02T00:00:00+08:00' })
        const point = points > 0 && (usePoints === true || freeLeftToday === 0)
        if (point) points--
        else freeLeftToday--
        if (prompt.includes(busyJob)) {
          if (point) {
            points++
            pointRefunds++
          } else freeLeftToday++
          return send(503, { error: 'busy' })
        }
        let text: string
        const roster = prompt.split('\n').find(line => line.startsWith('[{"id":'))
        if (roster) {
          const teammate = (JSON.parse(roster) as { id: string; role: string }[]).at(-1)!
          const instruction = prompt.includes(preorder.prompt['zh-TW']) ? preorder.prompt['zh-TW'] : freeJob
          if (instruction !== freeJob && teammate.role !== shopRole.summary['zh-TW']) throw Error('Missing pack role in planner roster')
          text = JSON.stringify([{ to: teammate.id, instruction }])
        } else if (prompt.includes('Summarize in one sentence:')) {
          text = prompt.includes(packDraft) ? packSummary : freeSummary
        } else if (prompt.includes(preorder.prompt['zh-TW'])) {
          if (!prompt.includes(shopRole.instructions['zh-TW'])) throw Error('Missing pack role instructions')
          text = packDraft
        } else {
          text = freeDraft
        }
        const charged = point ? 'point' : 'free'
        charges.push(charged)
        return send(200, { text, charged, ...account() })
      }
      throw Error(`Unexpected mock request ${route}`)
    } catch (error) {
      errors.push(String(error))
      send(400, { error: 'bad_request' })
    }
  })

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
  async function snap(name: 'points' | 'jobs' | 'line-connect' | 'line-inbox' | 'line-auto') {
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
    expect(accountsCreated).toBe(0)
    const freeJobs = page.locator('.jobs button')
    await expect(freeJobs).toHaveCount(6)
    await freeJobs.first().click()
    await expect(composer()).toHaveValue(/週末優惠/)
    expect(accountsCreated).toBe(0)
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
    freeLeftToday = dailyLimit // Simulate the next Taiwan day so both payment options are available.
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
    expect(pointRefunds).toBe(1)
    await button('設定').click()
    await balance(9)
    await expect(pointsPanel()).toContainText(/今日免費次數\s*3\s*[/／]\s*3/)
    await button('取消').click()

    await app!.close()
    app = undefined
    const localPack = () => JSON.parse(readFileSync(resolve(dir, 'packs', `${pack.id}.json`), 'utf8'))
    expect(localPack().version).toBe(1)
    version = 2
    await open()
    await expect(page.locator('.jobs').getByRole('button', { name: updatedTitle['zh-TW'], exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /門市小幫手.*小果/ })).toBeVisible()
    expect(localPack().version).toBe(2)
    expect(packDownloads).toEqual([1, 2])
    expect(accountsCreated).toBe(1)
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
    await snap('line-connect')
    await inPanel('我來按傳送').click()
    await panel.getByLabel('Channel secret', { exact: true }).fill(secret)
    await panel.getByLabel('Channel access token (long-lived)', { exact: true }).fill(access)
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
    await snap('line-auto')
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
