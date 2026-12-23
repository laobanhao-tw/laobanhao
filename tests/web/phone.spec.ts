import { expect, test, type Page } from '@playwright/test'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { busyJob, cloudFake, code, freeDraft, freeJob, freeSummary, pack, packSummary, preorder } from '../cloudFake'
import { expectClearFloor } from '../e2e/geometry'
const officeKey = 'laobanhao.office.v1'

const types: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
}
let server: Server
let origin: string
let mock: ReturnType<typeof cloudFake>
let revision = 0

test.beforeEach(async ({ page }) => {
  mock = cloudFake(() => origin)
  server = createServer((request, response) => {
    const path = new URL(request.url!, 'http://localhost').pathname
    if (path.startsWith('/api/')) return mock.handle(request, response)
    if (!path.startsWith('/app/')) return response.writeHead(404).end()
    const file = path.slice(5) || 'index.html'
    try {
      const bytes = readFileSync(join('dist-web', file))
      response.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-store' })
      response.end(file === 'sw.js' ? bytes.toString().replace('const REVISION = \'', "const REVISION = '" + revision) : bytes)
    } catch { response.writeHead(404).end() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  page.on('pageerror', error => mock.errors.push(error.message))
  page.on('console', msg => {
    if (msg.type() === 'error' && !/Failed to load resource.*(503|404|402)/.test(msg.text())) mock.errors.push(msg.text())
  })
  await page.goto(origin + '/app/')
})
test.afterEach(async () => {
  if (server?.listening) {
    server.closeAllConnections()
    await new Promise<void>(done => server.close(() => done()))
  }
  if (mock) expect(mock.errors).toEqual([])
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const read = (page: Page) => page.evaluate(() => window.office.read())
const snap = (page: Page, name: string) => page.screenshot({ path: 'docs/screenshots/phone-' + name + '.png' })

async function layout(page: Page) {
  expect(await page.evaluate(() => {
    const bad: string[] = []
    if (document.documentElement.scrollWidth > innerWidth) bad.push('document')
    for (const el of document.querySelectorAll<HTMLElement>(
      'button, input, textarea, select, summary, a, .workspace, .wizard, dialog[open], .options, .card, .phone-tabs')) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || !el.checkVisibility()) continue
      const control = el.matches('button, input, textarea, select, summary, a')
      if (control && (r.width < 44 || r.height < 44)) bad.push(el.outerHTML.slice(0, 100))
      if (!el.matches('input,textarea,select,.desk,.piece') && el.scrollWidth > el.clientWidth + 1)
        bad.push('overflow ' + el.outerHTML.slice(0, 80))
    }
    for (const el of document.querySelectorAll<HTMLElement>('.plate b, .plate small'))
      if (el.checkVisibility() && parseFloat(getComputedStyle(el).fontSize) < 12) bad.push('nameplate')
    return bad
  })).toEqual([])
}

// The first-day guide is one line above the task box, and the box with its button shows without scrolling.
async function guideAboveBox(page: Page, name = '第一天') {
  const guide = page.getByRole('region', { name })
  await expect(guide).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.composer textarea')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.composer button.primary')).toBeInViewport({ ratio: 1 })
  const line = (await guide.boundingBox())!
  expect(line.height).toBeLessThanOrEqual(60)
  expect(line.y + line.height).toBeLessThanOrEqual((await page.locator('.composer textarea').boundingBox())!.y)
}

async function setup(page: Page, phone = true) {
  const next = async () => {
    if (phone) await layout(page)
    await button(page, '下一步').click()
  }
  await expect(page.getByRole('heading', { name: '歡迎來到你的辦公室' })).toBeVisible()
  if (phone) await snap(page, 'setup')
  await next()
  await page.getByLabel('你的名字').fill('明美')
  await next()
  await page.getByLabel('使用類型').selectOption('retail')
  await page.getByLabel('店名或公司名稱').fill('春日雜貨店')
  await next()
  await button(page, '之後再填').click()
  await page.getByLabel('名字', { exact: true }).fill('米米')
  await next()
  if (phone) await page.locator('.chosen button').last().click()
  await next()
  await expect(page.getByRole('button', { name: /^內建 AI/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '示範版')).toBeEnabled()
  await expect(page.locator('.engines .engine button')).toHaveCount(2)
  await expect(page.locator('.desktop-only')).toContainText('電腦版才有')
  if (phone) await layout(page)
  await button(page, '進入辦公室').click()
  await expect(page.locator('.composer')).toBeVisible()
  expect(mock.accountsCreated).toBe(0)
}

test('phone office, drafts, cloud, touch seating and persistence', async ({ page }) => {
  const tap = (name: string) => button(page, name).tap()
  const box = page.getByLabel('交代工作給助理', { exact: true })
  await setup(page)
  await tap('聘請夥伴')
  const hire = page.getByRole('dialog', { name: '聘請夥伴' })
  await tap('行銷部')
  await hire.getByRole('radio', { name: /活動企劃/ }).check()
  await hire.getByLabel('名字', { exact: true }).fill('小晴')
  await layout(page)
  await hire.getByRole('button', { name: '聘請夥伴', exact: true }).tap()
  await expect(page.locator('.desk')).toHaveCount(4)
  await layout(page)
  expect(await page.evaluate(() => {
    const bottom = document.querySelector('.board')!.getBoundingClientRect().bottom
    return [...document.querySelectorAll('.tiles .desk')].filter(desk => desk.getBoundingClientRect().bottom > bottom).length
  })).toBe(0)
  await guideAboveBox(page)
  await snap(page, 'office')
  await box.fill('第一行\n第二行\n第三行\n第四行')
  await expect.poll(() => box.evaluate(e => e.clientHeight)).toBeGreaterThan(85)
  await page.evaluate(() => {
    Object.defineProperty(visualViewport!, 'height', { value: 320, configurable: true })
    visualViewport!.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => box.evaluate(e => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(320)
  await expect(box).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => {
    Reflect.deleteProperty(visualViewport!, 'height')
    visualViewport!.dispatchEvent(new Event('resize'))
  })
  await box.fill(freeJob)
  await tap('交給助理')
  await expect(page.locator('.composer')).toContainText(freeSummary)
  expect(mock.charges).toEqual(['free', 'free', 'free'])
  const drafts = page.locator('.phone-tabs button').nth(1)
  await expect(drafts).toContainText('1')
  await drafts.tap()
  await expect(page.locator('.card')).toContainText(freeDraft)
  await layout(page)
  await snap(page, 'drafts')
  await tap('核准')
  await tap('已核准')
  await tap('複製')
  await expect(button(page, '已複製')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(freeDraft)
  await tap('設定')
  await expect(page.locator('.update-settings')).toHaveCount(0)
  // Shop details is the only full-width settings action on phones: no finance or LINE connection.
  await expect(page.locator('.line-connect')).toHaveText(['店家資料'])
  await expect(page.locator('.install')).toContainText('加入主畫面')
  await expect(page.locator('.desktop-only').first()).toContainText('LINE')
  await expect(page.locator('.points')).toContainText(/點數餘額\s*0/)
  await layout(page)
  mock.freeLeftToday = mock.dailyLimit
  await page.getByLabel('輸入序號', { exact: true }).fill(code)
  await tap('兌換')
  await expect(page.locator('.points')).toContainText(pack.name['zh-TW'])
  await expect(page.locator('.points')).toContainText(/點數餘額\s*12/)
  await page.getByRole('switch').tap()
  await tap('儲存')
  await tap('辦公室')
  await tap('聘請夥伴')
  await tap('用這個擴充包的建議團隊')
  await expect(page.locator('.desk')).toHaveCount(5)
  await button(page, preorder.title['zh-TW']).tap()
  await tap('交給助理')
  await expect(page.locator('.composer')).toContainText(packSummary)
  expect(mock.charges.slice(3)).toEqual(['point', 'point', 'point'])
  await box.fill(busyJob)
  await tap('交給助理')
  await expect(page.locator('.composer')).toContainText('AI 現在比較忙')
  // A busy step is tried once more, so the point is held and returned twice.
  expect(mock.pointRefunds).toBe(2)
  await tap('調整座位')
  await page.locator('.desk.front').tap()
  await layout(page)
  await tap('第 4 列第 2 格')
  await expect.poll(async () => (await read(page)).members[0].desk).toEqual({ x: 1, y: 3 })
  await tap('完成調整')
  for (const width of [360, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 844 })
    await layout(page)
    await expectClearFloor(page)
    await drafts.tap()
    await layout(page)
    await tap('辦公室')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const before = await read(page)
  await page.reload()
  await expect(page.locator('.desk')).toHaveCount(5)
  await expect.poll(async () => (await read(page)).cloud?.seats).toBe(4)
  expect(await read(page)).toEqual(before)
  expect(before.drafts.some(d => d.body === freeDraft && d.status === 'approved')).toBe(true)
  expect(mock.accountsCreated).toBe(1)
  expect(mock.packDownloads).toEqual([1])
  await tap('設定')
  await expect(page.locator('.points')).toContainText(/點數餘額\s*9/)
  await tap('English')
  await tap('儲存')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(button(page, 'Settings')).toBeVisible()
  await layout(page)
})

test('default office fits short phones without scrolling', async ({ page }) => {
  await setup(page, false)
  await expect(page.locator('.desk')).toHaveCount(4)
  for (const [width, height] of [[390, 664], [360, 640]]) {
    await page.setViewportSize({ width, height })
    await button(page, '加入圖片或檔案').click()
    const gate = page.getByRole('dialog', { name: '圖片和檔案是加值功能' })
    await expect(gate).toBeVisible()
    await expect(gate.getByRole('button', { name: '看看點數和方案' })).toBeInViewport()
    await layout(page)
    await button(page, '先用文字').click()
    await expect(gate).toHaveCount(0)
    expect(mock.accountsCreated).toBe(0)
    // The worst ordinary case: a status line under the composer heading.
    await page.evaluate(() => {
      const line = Object.assign(document.createElement('p'), { className: 'summary', textContent: '今天的免費次數已用完' })
      document.querySelector('.composer .conversation-bar')!.after(line)
    })
    await layout(page)
    expect(await page.evaluate(() => {
      const bottom = document.querySelector('.board')!.getBoundingClientRect().bottom
      const plates = [...document.querySelectorAll('.tiles .plate')]
      return [plates.length, plates.filter(plate => plate.getBoundingClientRect().bottom > bottom).length]
    })).toEqual([4, 0])
    // The task box stays on the first screen with the first-day strip and screenshot controls.
    await guideAboveBox(page)
    await page.screenshot({ path: `test-results/phone-short-${width}.png` })
  }
  // English labels are longer and must still leave the box on screen.
  await page.evaluate(() => window.office.settings('en', 'demo'))
  await expect(page.getByRole('region', { name: 'First day' })).toBeVisible()
  await guideAboveBox(page, 'First day')
})

test('offline shell, waiting update, and explicit recovery from damaged storage', async ({ page, context }) => {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect(button(page, '下一步')).toBeVisible()
  revision++
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
  await expect(page.locator('.reload-bar')).toContainText('有新版本')
  await Promise.all([page.waitForEvent('load'), button(page, '重新整理').tap()])
  await expect(button(page, '下一步')).toBeVisible()
  expect(await page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name.startsWith('laobanhao:'))
    const keys = await (await caches.open(names[0])).keys()
    return [names.length, keys.some(key => new URL(key.url).pathname.startsWith('/api/'))]
  })).toEqual([1, false])
  await page.evaluate(key => localStorage.setItem(key, '{'), officeKey)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('讀不到')
  page.once('dialog', dialog => dialog.accept())
  await button(page, '重設手機辦公室').tap()
  await expect(button(page, '下一步')).toBeVisible()
})

test.describe('desktop width', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false })
  test('keeps the existing two-column office and desktop toolbar', async ({ page }) => {
    await setup(page, false)
    await expect(page.locator('.phone-tabs')).toBeHidden()
    await expect(page.locator('header .languages')).toBeVisible()
    await expect(page.locator('aside')).toBeVisible()
    await expect(page.locator('.desk')).toHaveCount(4)
    expect(await page.evaluate(() => {
      const bounds = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      const board = document.querySelector('.board')!
      return [innerWidth, innerHeight, bounds('header').height, Math.round(bounds('.left').right),
        Math.round(bounds('aside').left), bounds('aside').right, bounds('.composer').bottom,
        board.scrollHeight <= board.clientHeight, document.documentElement.scrollWidth <= innerWidth]
    })).toEqual([1280, 800, 76, 909, 909, 1280, 788, true, true])
  })
})

test('business details fit both phone sizes and persist after closing settings', async ({ page }) => {
  await setup(page)
  await expect(page.getByRole('region', { name: '第一天' })).toBeVisible()
  await page.locator('.phone-tabs').getByRole('button', { name: '設定', exact: true }).tap()
  const settings = page.getByRole('dialog', { name: '設定' })
  await settings.getByRole('button', { name: '店家資料', exact: true }).tap()
  const business = page.getByRole('dialog', { name: '店家資料' })
  await expect(business).toBeVisible()
  for (const viewport of [{ width: 390, height: 664 }, { width: 360, height: 640 }]) {
    await page.setViewportSize(viewport)
    await layout(page)
    expect(await business.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth &&
      dialog.getBoundingClientRect().bottom <= innerHeight)).toBe(true)
  }
  await business.getByLabel('主要商品或服務與價格').fill('手作茶杯 NT$380')
  await business.getByRole('button', { name: '儲存', exact: true }).tap()
  await settings.getByRole('button', { name: '關閉', exact: true }).tap()
  await page.getByRole('region', { name: '第一天' }).getByRole('button', { name: '不用了', exact: true }).tap()
  await page.reload()
  await expect(page.getByRole('region', { name: '第一天' })).toHaveCount(0)
  expect((await read(page)).profile).toMatchObject({
    business: { products: '手作茶杯 NT$380' },
    firstDay: { dismissed: true },
  })
})

test('owner questions and revision controls fit both short phone sizes', async ({ page }) => {
  mock.draftLoop = true
  mock.points = 1
  await page.setViewportSize({ width: 390, height: 664 })
  await setup(page, false)
  await page.getByLabel('交代工作給助理', { exact: true }).fill(freeJob)
  await button(page, '交給助理').click()
  const drafts = page.locator('.phone-tabs').getByRole('button', { name: /^草稿/ })
  await expect(drafts.locator('.question-count')).toHaveText('? 2')
  await drafts.click()
  const card = page.locator('aside .card')
  const questions = card.getByRole('region', { name: '需要你回答' })
  const revise = card.getByRole('textbox', { name: /^想怎麼改/ })
  for (const [width, height] of [[390, 664], [360, 640]]) {
    await page.setViewportSize({ width, height })
    await expect(questions).toBeVisible()
    await expect(revise).toBeVisible()
    await layout(page)
    expect(await card.evaluate(el => [...el.querySelectorAll('.draft-questions, .revise-field, fieldset')].every(
      control => control.scrollWidth <= control.clientWidth + 1))).toBe(true)
  }
  await questions.getByRole('button', { name: /週六.*建議/ }).click()
  await questions.getByRole('textbox', { name: /取貨地點在哪裡/ }).fill('市集入口')
  await questions.getByRole('button', { name: '送出回答' }).click()
  await expect(card.locator('.snippet')).toHaveText('週六開店，請到市集入口取貨。')
  await expect(drafts.locator('.question-count')).toHaveCount(0)
})

for (const [width, height] of [[390, 844], [390, 664], [360, 640]]) {
  test(`phone conversation, queue and teammate card fit ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(async dismiss => {
      await window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'builtin',
      }, [
        { name: '小樂', roleId: 'assistant', look: { shirt: '#009e93', seed: 1 } },
        { name: '小米', roleId: 'aftersales', look: { shirt: '#2864ea', seed: 2 } },
      ])
      // The tall run keeps the first-day guide: its third step and a thread share the screen.
      if (dismiss) await window.office.dismissFirstDay()
    }, height < 760)
    mock.freeLeftToday = 12
    const release = mock.holdNextWork()
    const log = page.getByRole('log', { name: '對話' })
    const box = page.getByRole('textbox', { name: '交代工作給助理' })
    try {
      await box.fill('幫我寫週末市集的公告')
      await button(page, '交給助理').tap()
      await expect.poll(() => mock.workPrompts.length).toBe(1)
      await box.fill('也準備一段取貨說明')
      await button(page, '交給助理').tap()
      await page.getByRole('button', { name: '看完整對話' }).tap()
      await expect(log.getByText('排隊中', { exact: true })).toBeInViewport()
      expect(await page.locator('.thread').boundingBox()).toEqual({ x: 0, y: 0, width, height })
      await layout(page)
      await expect.poll(() => page.locator('.conversation').evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
      await log.getByRole('button', { name: '取消排隊', exact: true }).tap()
      await expect(log.getByText('排隊中', { exact: true })).toHaveCount(0)
      await page.getByRole('button', { name: '回到辦公室' }).tap()
      await expect(log).toHaveCount(0)
    } finally {
      release()
    }
    await expect.poll(async () => (await read(page)).tasks[0]?.status).toBe('done')
    // With a thread the box stays on screen at every size, and the assistant's name is never cut.
    await expect(page.locator('.latest-reply')).toContainText(freeSummary)
    await expect(box).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.composer button.primary')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.floor')).toBeInViewport({ ratio: 1 })
    expect(await page.locator('.board').evaluate(board =>
      board.scrollWidth <= board.clientWidth + 1 && board.scrollHeight <= board.clientHeight + 1)).toBe(true)
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.composer strong, .composer small')]
      .filter(el => el.textContent!.startsWith('小樂'))
      .map(el => el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right + 1 &&
        el.scrollWidth <= el.clientWidth + (el.clientWidth ? 1 : el.scrollWidth)))).toEqual([true])
    await layout(page)
    await page.getByRole('button', { name: /售後客服.*小米/ }).tap()
    const teammate = page.getByRole('dialog', { name: '編輯夥伴' })
    await expect(teammate.getByRole('textbox', { name: '直接交代給小米' })).toBeInViewport()
    await expect.poll(() => teammate.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    await layout(page)
    await teammate.getByRole('textbox', { name: '直接交代給小米' }).fill('請補一段退貨說明')
    await teammate.getByRole('button', { name: '交給夥伴', exact: true }).tap()
    await expect.poll(async () => (await read(page)).tasks[0]?.status).toBe('done')
    await page.getByRole('button', { name: '看完整對話' }).tap()
    await expect(log.locator('.turn', { hasText: '請補一段退貨說明' })).toContainText('直接交代給小米')
  })
}

for (const [width, height] of [[390, 664], [360, 640]]) {
  test(`phone Today and to-dos fit ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(async () => {
      await window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'demo',
      }, [{ name: '小禾', roleId: 'assistant', look: { shirt: '#009e93', seed: 1 } }])
      await window.office.dismissFirstDay()
      await window.office.shop({ type: 'todo', input: { text: '確認週末市集的出貨數量和取貨時間'.repeat(3), due: '2025-01-01' } })
    })
    await expect(page.locator('.floor')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.composer textarea')).toBeInViewport({ ratio: 1 })
    await page.locator('.phone-tabs').getByRole('button', { name: '設定', exact: true }).tap()
    await button(page, '今天').tap()
    let dialog = page.getByRole('dialog', { name: '今天', exact: true })
    await expect(dialog.getByRole('button', { name: '今天到期或逾期 1 件' })).toBeVisible()
    await layout(page)
    // Two taps from the office tab to Today, and one more to the to-do list.
    await dialog.getByRole('button', { name: '待辦', exact: true }).tap()
    await page.getByRole('dialog', { name: '待辦', exact: true }).getByRole('button', { name: '關閉' }).tap()
    await button(page, '今天').tap()
    await dialog.getByRole('button', { name: '今天到期或逾期 1 件' }).tap()
    dialog = page.getByRole('dialog', { name: '待辦', exact: true })
    await expect(dialog.getByText('已逾期')).toBeVisible()
    await expect(dialog.getByRole('checkbox')).toBeVisible()
    await layout(page)
    await dialog.getByRole('button', { name: '關閉' }).tap()
    await page.getByRole('dialog', { name: '設定' }).getByRole('button', { name: '關閉' }).tap()
    await expect(page.locator('.composer textarea')).toBeInViewport({ ratio: 1 })
  })
}
