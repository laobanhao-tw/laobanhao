import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { BrowserWindow, MessageBoxOptions } from 'electron'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { cloudFake } from '../cloudFake'
import { access, channelId, secret } from '../lineFake'
import type { OfficeView } from '../../src/shared/model'

const snapshots = process.env.npm_lifecycle_event === 'screenshots'
// Waiting count, restated here: new drafts, each with its open questions, plus new LINE messages.
const waiting = (view: OfficeView) => view.drafts.filter(draft => draft.status === 'new')
  .reduce((count, draft) => count + 1 + (draft.questions?.length ?? 0), 0) +
  (view.line?.items.filter(item => item.status === 'new').length ?? 0)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('run a scheduled job, assign and approve a to-do, then detect missed work on restart', async () => {
  test.setTimeout(150000)
  mkdirSync('.cache', { recursive: true })
  const root = mkdtempSync(resolve('.cache', 'shop-e2e-'))
  let origin = ''
  const fake = cloudFake(() => origin)
  fake.draftLoop = true
  const server = createServer(fake.handle)
  const errors: string[] = []
  let app: ElectronApplication | undefined

  async function open(clock: string) {
    app = await _electron.launch({
      args: ['--user-data-dir=' + root, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), resolve('.')],
      env: { ...process.env, LAOBANHAO_TEST_NOW: clock, LAOBANHAO_CLOUD_URL: origin, LAOBANHAO_SITE_URL: origin },
    })
    const page = await app.firstWindow()
    // The window never counts as focused, and notices are recorded instead of shown.
    await app.evaluate(({ BrowserWindow, Notification }) => {
      const notices: string[] = []
      Object.assign(globalThis, { notices })
      Notification.prototype.show = function () { notices.push(this.body) }
      BrowserWindow.getAllWindows()[0].isFocused = () => false
    })
    page.on('pageerror', error => errors.push(error.message))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 828))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    return page
  }
  const settings = async (page: Page, name: string) => {
    await button(page, '設定').click()
    await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name, exact: true }).click()
    return page.getByRole('dialog', { name, exact: true })
  }
  async function shot(page: Page, name: 'today' | 'schedules' | 'documents' | 'todos' | 'usage') {
    if (snapshots) await page.screenshot({ path: 'docs/screenshots/' + name + '.png' })
  }

  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    let page = await open('2027-01-01T08:59:00+08:00')
    await expect(page.locator('.wizard')).toBeVisible()
    await page.evaluate(async () => {
      await window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'builtin',
        business: { hours: '週六 11:00 開門' },
      }, [
        { name: '小禾', roleId: 'assistant', look: { shirt: '#009e93', seed: 1 } },
        { name: '小樹', roleId: 'aftersales', look: { shirt: '#2864ea', seed: 2 } },
      ])
      await window.office.dismissFirstDay()
    })
    const geometry = async () => page.locator('.tiles .desk').evaluateAll(nodes => nodes.map(node => {
      const { width, height } = node.getBoundingClientRect()
      return [width, height]
    }))
    // What the Dock badge and the app's own waiting count say.
    const dock = async () => [await app!.evaluate(({ app }) => app.getBadgeCount()), waiting(await page.evaluate(() => window.office.read()))]
    await expect(page.locator('.floor')).toBeVisible()
    await expect(page.getByRole('log')).toHaveCount(0)
    const desks = await geometry()
    expect(desks.length).toBe(2)
    expect(desks.every(([w, h]) => w >= 110 && h >= 70)).toBe(true)

    const docs = await settings(page, '公司文件')
    await docs.getByRole('button', { name: '新增', exact: true }).click()
    await docs.getByLabel('文件標題').fill('取貨規則')
    await docs.getByLabel('文件內容').fill('取貨請帶藍色提袋。')
    await docs.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(docs.getByText('取貨規則', { exact: true })).toBeVisible()
    await shot(page, 'documents')
    await docs.getByRole('button', { name: '關閉' }).click()
    await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name: '關閉' }).click()

    const schedule = await settings(page, '定時工作')
    await schedule.getByLabel('要做什麼？').fill('準備今日取貨提醒')
    await schedule.getByLabel('時間（台灣時間）').selectOption('540')
    await schedule.getByRole('button', { name: '新增', exact: true }).click()
    await expect(schedule.getByText('每週約用 7 次回覆')).toBeVisible()
    await shot(page, 'schedules')
    await schedule.getByRole('button', { name: '關閉' }).click()
    await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name: '關閉' }).click()

    await expect.poll(() => page.evaluate(async () => (await window.office.read()).tasks[0]?.status), { timeout: 75000 }).toBe('done')
    expect(fake.workPrompts).toHaveLength(1)
    const fence = /<quoted-conversation>\n[\s\S]*?\n<\/quoted-conversation>/g
    expect(fake.workPrompts[0].match(fence)?.join('')).toMatch(/公司文件[\s\S]*取貨請帶藍色提袋。/)
    expect(fake.workPrompts[0].replace(fence, '')).not.toContain('取貨請帶藍色提袋')
    const ran = await page.evaluate(() => window.office.read())
    expect(ran.drafts.filter(draft => draft.taskId === ran.tasks[0].id && draft.status === 'new')).toHaveLength(1)
    await expect.poll(dock).toEqual([waiting(ran), waiting(ran)])
    expect(waiting(ran)).toBeGreaterThan(0)
    await expect.poll(() => app!.evaluate(() => (globalThis as unknown as { notices: string[] }).notices)).toHaveLength(1)
    await expect(page.locator('.latest-owner')).toContainText('定時')
    expect(await geometry()).toEqual(desks)
    // Nothing new sits between the floor and the task box.
    await expect(page.locator('.composer .shop-today')).toHaveCount(0)

    const todos = await settings(page, '待辦')
    await todos.getByRole('button', { name: '新增', exact: true }).click()
    await todos.getByLabel('待辦事項').fill('確認包裝物料')
    await todos.getByLabel('到期日（選填）').fill('2026-12-31')
    await todos.getByRole('combobox').selectOption({ label: '小樹' })
    await todos.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(todos.getByText('已逾期')).toBeVisible()
    const done = () => page.evaluate(async () => !!(await window.office.read()).shop?.todos?.[0].done)
    await todos.getByRole('checkbox', { name: '確認包裝物料' }).click()
    await expect.poll(done).toBe(true)
    await expect(todos.getByRole('checkbox', { name: '確認包裝物料' })).toBeChecked()
    await expect(todos.getByText('已逾期')).toHaveCount(0)
    await todos.getByRole('checkbox', { name: '確認包裝物料' }).click()
    await expect.poll(done).toBe(false)
    await expect(todos.getByText('已逾期')).toBeVisible()
    await todos.getByRole('button', { name: '交給夥伴', exact: true }).click()
    await expect(todos.getByRole('button', { name: '已交給夥伴' })).toBeVisible()
    await shot(page, 'todos')
    await todos.getByRole('button', { name: '關閉' }).click()
    await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name: '關閉' }).click()

    // Today opens from the header on the main screen, and the to-do list is one tap further.
    const entry = page.locator('header').getByRole('button', { name: /^今天/ })
    await expect(entry).toHaveText('今天 7')
    await entry.click()
    const panel = page.getByRole('dialog', { name: '今天', exact: true })
    await expect(panel.getByRole('button', { name: '等你看的草稿 2 件' })).toBeVisible()
    await shot(page, 'today')
    await panel.getByRole('button', { name: '待辦', exact: true }).click()
    await page.getByRole('dialog', { name: '待辦', exact: true }).getByRole('button', { name: '關閉' }).click()
    await page.getByRole('button', { name: 'English', exact: true }).click()
    await expect(page.locator('header').getByRole('button', { name: /^Today/ })).toBeVisible()
    expect(await page.locator('header').evaluate(node => node.getBoundingClientRect().height)).toBeLessThan(90)
    await page.getByRole('button', { name: '繁體中文', exact: true }).click()
    await expect(entry).toBeVisible()
    expect(await page.locator('header').evaluate(node => node.getBoundingClientRect().height)).toBeLessThan(90)

    await button(page, '看完整對話').click()
    const today = page.getByRole('region', { name: '今天', exact: true })
    await expect(today.getByRole('button', { name: '等你看的草稿 2 件' })).toBeVisible()
    await expect(today.getByRole('button', { name: /等你回答的問題/ })).toBeEnabled()
    await expect(today.getByRole('button', { name: '今天的定時工作 1 件' })).toBeVisible()
    await expect(today.getByRole('button', { name: '今天到期或逾期 1 件' })).toBeVisible()
    await expect(page.locator('.floor')).toBeHidden()
    const todoDraft = page.locator('.turn', { hasText: '確認包裝物料' }).getByRole('button', { name: '售後客服' })
    await todoDraft.click()
    const draft = page.getByRole('dialog', { name: '售後客服' })
    const [before] = await dock()
    await draft.getByRole('button', { name: '核准', exact: true }).click()
    await expect.poll(async () => { const [badge, waiting] = await dock(); return badge === waiting && badge < before }).toBe(true)
    await expect.poll(() => page.evaluate(async () => (await window.office.read()).shop?.todos?.[0].done)).toBe(true)
    await expect(draft).toHaveCount(0)
    const usage = await settings(page, '用量')
    await expect(usage.getByRole('meter', { name: '小禾' })).not.toHaveAttribute('value', '0')
    await expect(usage.getByRole('meter', { name: '小樹' })).not.toHaveAttribute('value', '0')
    await shot(page, 'usage')

    await app!.close()
    page = await open('2027-01-02T09:10:00+08:00')
    const missed = page.getByRole('dialog', { name: '定時工作', exact: true })
    await expect(missed.getByText('你不在的時候有 1 件定時工作沒有做')).toBeVisible()
    await expect(missed.getByRole('button', { name: '現在補做' })).toBeEnabled()
    expect(fake.workPrompts).toHaveLength(2)
    await missed.getByRole('button', { name: '現在補做' }).click()
    await expect.poll(() => fake.workPrompts.length).toBe(3)
    expect([...fake.errors, ...errors]).toEqual([])
  } finally {
    await app?.close().catch(() => {})
    server.closeAllConnections()
    await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    rmSync(root, { recursive: true, force: true })
  }
})

test('save a backup without secrets, restore it over changes and into a fresh profile', async () => {
  test.setTimeout(150000)
  mkdirSync('.cache', { recursive: true })
  const root = mkdtempSync(resolve('.cache', 'backup-e2e-'))
  const path = join(root, 'fixture.laobanhao')
  let origin = ''
  const fake = cloudFake(() => origin)
  const server = createServer(fake.handle)
  let app: ElectronApplication | undefined
  async function choose(file: string) {
    await app!.evaluate(({ dialog }, file) => { Object.assign(dialog, {
      showSaveDialog: async () => ({ filePath: file, canceled: false }),
      showOpenDialog: async () => ({ filePaths: [file], canceled: false }),
      showMessageBox: async (_window: BrowserWindow, options: MessageBoxOptions) => ({
        response: options.detail?.includes('會還原：2 位夥伴') ? 1 : 0, checkboxChecked: false,
      }),
    }) }, file)
  }
  async function open(name: string) {
    const dir = join(root, name)
    app = await _electron.launch({
      args: ['--user-data-dir=' + dir, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: origin, LAOBANHAO_SITE_URL: origin, LAOBANHAO_LINE_API: origin,
        LAOBANHAO_MAIL_TEST: root },
    })
    await choose(path)
    return app.firstWindow()
  }
  const backupDialog = async (page: Page) => {
    await button(page, '設定').click()
    await button(page, '備份').click()
    return page.getByRole('dialog', { name: '備份', exact: true })
  }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    let page = await open('first')
    await expect(page.locator('.wizard')).toBeVisible()
    // Plant one of each secret so that its absence from the file means something.
    const apiKey = 'sk-fixture-engine-key-0123456789'
    const payment = '匯款帳號 808-0001234567890'
    const planted = await page.evaluate(async ({ apiKey, payment, channelId, secret }) => {
      await window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'builtin',
        business: { hours: '週六 11:00 開門', payment },
      }, [
        { name: '小禾', roleId: 'assistant', look: { shirt: '#009e93', seed: 1 } },
        { name: '小樹', roleId: 'aftersales', look: { shirt: '#2864ea', seed: 2 } },
      ])
      await window.office.saveKey(apiKey)
      const account = await window.office.account()
      const line = await window.office.line({ type: 'connect', channelId, secret, automatic: false, website: '' })
      await window.office.finance!({ type: 'mail', user: 'owner@example.com', pass: 'abcd abcd abcd abcd',
        senders: ['notice@bank.tw'], checks: [true, true, true] })
      const view = await window.office.read()
      const finance = await window.office.finance!({ type: 'read' })
      return { account: typeof account, line, linked: !!view.line, finance: JSON.stringify(finance), deepseek: (await window.office.detect()).deepseek }
    }, { apiKey, payment, channelId, secret })
    expect(planted).toMatchObject({ account: 'object', linked: true, deepseek: true })
    expect(planted.finance).toContain('owner@example.com')
    expect(fake.accountsCreated).toBe(1)

    let backup = await backupDialog(page)
    if (snapshots) await page.screenshot({ path: 'docs/screenshots/backup.png' })
    await backup.getByRole('button', { name: '存成備份檔', exact: true }).click()
    await expect(backup.getByRole('status')).toHaveText('備份已儲存')
    const saved = readFileSync(path, 'utf8')
    expect(JSON.parse(saved).version).toBe(1)
    expect(saved).toContain('週六 11:00 開門')
    for (const value of ['hbt_', apiKey, channelId, secret, access, 'abcdabcdabcdabcd', 'abcd abcd', 'owner@example.com',
      'notice@bank.tw', '808-0001234567890', '匯款帳號']) expect(saved).not.toContain(value)

    const state = () => page.evaluate(async () => {
      const view = await window.office.read()
      return JSON.stringify([view.profile?.business?.hours, view.members.map(m => m.name), view.shop?.todos ?? []])
    })
    const original = await state()
    await page.evaluate(async () => {
      await window.office.saveBusiness({ hours: '每天公休' })
      await window.office.shop({ type: 'todo', input: { text: '備份之後才加的事' } })
    })
    const changed = await state()
    expect(changed).not.toBe(original)

    const broken = join(root, 'broken.laobanhao')
    writeFileSync(broken, saved.slice(0, saved.length / 2))
    const huge = join(root, 'huge.laobanhao')
    writeFileSync(huge, saved)
    truncateSync(huge, 20_000_001)
    for (const [file, message] of [[broken, '無法還原，請確認檔案是完整的老闆好備份'], [huge, '備份檔超過 20 MB。']]) {
      await choose(file)
      await backup.getByRole('button', { name: '從備份檔還原', exact: true }).click()
      await expect(backup.getByRole('alert')).toContainText(message)
      expect(await state()).toBe(changed)
    }

    await choose(path)
    await backup.getByRole('button', { name: '從備份檔還原', exact: true }).click()
    await expect(backup).toHaveCount(0)
    await expect.poll(state).toBe(original)
    await app!.close()

    page = await open('fresh')
    await button(page, '從備份檔還原').click()
    await page.getByRole('dialog', { name: '備份', exact: true }).getByRole('button', { name: '從備份檔還原' }).click()
    await expect(page.locator('header .business')).toHaveText('春日雜貨店')
    await expect(page.locator('.tiles .desk').filter({ hasText: '小樹' })).toBeVisible()
    expect(readdirSync(join(root, 'fresh')).some(file => file.startsWith('老闆好還原前備份-'))).toBe(true)
    await button(page, '設定').click()
    await button(page, '店家資料').click()
    await expect(page.getByRole('dialog', { name: '店家資料' }).getByLabel('營業或回覆時間')).toHaveValue('週六 11:00 開門')
    expect(fake.errors).toEqual([])
  } finally {
    await app?.close().catch(() => {})
    server.closeAllConnections()
    await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    rmSync(root, { recursive: true, force: true })
  }
})
