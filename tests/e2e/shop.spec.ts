import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import type { BrowserWindow, MessageBoxOptions } from 'electron'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { cloudFake } from '../cloudFake'

const snapshots = process.env.npm_lifecycle_event === 'screenshots'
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
  async function shot(page: Page, name: 'today' | 'schedules' | 'documents') {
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
    expect(fake.workPrompts[0]).toMatch(/<quoted-conversation>\n店家資料[\s\S]*公司文件[\s\S]*取貨請帶藍色提袋。[\s\S]*<\/quoted-conversation>/)
    await expect(page.locator('.latest-owner')).toContainText('定時')
    expect(await geometry()).toEqual(desks)

    const todos = await settings(page, '待辦')
    await todos.getByRole('button', { name: '新增', exact: true }).click()
    await todos.getByLabel('待辦事項').fill('確認包裝物料')
    await todos.getByLabel('到期日（選填）').fill('2026-12-31')
    await todos.getByLabel('夥伴', { exact: true }).selectOption({ label: '小樹' })
    await todos.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(todos.getByText('已逾期')).toBeVisible()
    await todos.getByRole('button', { name: '交給夥伴', exact: true }).click()
    await expect(todos.getByRole('button', { name: '已交給夥伴' })).toBeVisible()
    await todos.getByRole('button', { name: '關閉' }).click()
    await page.getByRole('dialog', { name: '設定', exact: true }).getByRole('button', { name: '關閉' }).click()

    await button(page, '看完整對話').click()
    const today = page.getByRole('region', { name: '今天', exact: true })
    await expect(today.getByRole('button', { name: '等你看的草稿 2 件' })).toBeVisible()
    await expect(today.getByRole('button', { name: /等你回答的問題/ })).toBeEnabled()
    await expect(today.getByRole('button', { name: '今天的定時工作 1 件' })).toBeVisible()
    await expect(today.getByRole('button', { name: '今天到期或逾期 1 件' })).toBeVisible()
    await expect(page.locator('.floor')).toBeHidden()
    await shot(page, 'today')
    const todoDraft = page.locator('.turn', { hasText: '確認包裝物料' }).getByRole('button', { name: '售後客服' })
    await todoDraft.click()
    const draft = page.getByRole('dialog', { name: '售後客服' })
    await draft.getByRole('button', { name: '核准', exact: true }).click()
    await expect.poll(() => page.evaluate(async () => (await window.office.read()).shop?.todos?.[0].done)).toBe(true)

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

test('save and restore a shop backup into a fresh desktop profile', async () => {
  mkdirSync('.cache', { recursive: true })
  const root = mkdtempSync(resolve('.cache', 'backup-e2e-'))
  const path = join(root, 'fixture.laobanhao')
  let app: ElectronApplication | undefined
  async function open(name: string) {
    const dir = join(root, name)
    app = await _electron.launch({
      args: ['--user-data-dir=' + dir, ...(process.platform === 'linux' ? ['--no-sandbox'] : []), resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: '' },
    })
    await app.evaluate(({ dialog }, file) => { Object.assign(dialog, {
      showSaveDialog: async () => ({ filePath: file, canceled: false }),
      showOpenDialog: async () => ({ filePaths: [file], canceled: false }),
      showMessageBox: async (_window: BrowserWindow, options: MessageBoxOptions) => ({
        response: options.detail?.includes('會還原：2 位夥伴') ? 1 : 0, checkboxChecked: false,
      }),
    }) }, path)
    return app.firstWindow()
  }
  try {
    let page = await open('first')
    await expect(page.locator('.wizard')).toBeVisible()
    await page.evaluate(() => window.office.setup({
      ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'demo',
      business: { hours: '週六 11:00 開門' },
    }, [
      { name: '小禾', roleId: 'assistant', look: { shirt: '#009e93', seed: 1 } },
      { name: '小樹', roleId: 'aftersales', look: { shirt: '#2864ea', seed: 2 } },
    ]))
    await button(page, '設定').click()
    await button(page, '備份').click()
    const backup = page.getByRole('dialog', { name: '備份', exact: true })
    if (snapshots) await page.screenshot({ path: 'docs/screenshots/backup.png' })
    await backup.getByRole('button', { name: '存成備份檔', exact: true }).click()
    await expect(backup.getByRole('status')).toHaveText('備份已儲存')
    expect(JSON.parse(readFileSync(path, 'utf8')).version).toBe(1)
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
  } finally {
    await app?.close().catch(() => {})
    rmSync(root, { recursive: true, force: true })
  }
})
