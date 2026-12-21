import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

test('set up a team, review work, hire and rearrange, reopen in English', async () => {
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'office-test-'))
  const errors: string[] = []
  let app: ElectronApplication | undefined
  let page: Page
  async function open() {
    app = await _electron.launch({
      args: [
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        '--user-data-dir=' + dir,
        resolve('.'),
      ],
      timeout: 20000,
    })
    app.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    const observe = (p: Page) => {
      p.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text())
      })
      p.on('pageerror', (error) => errors.push(error.message))
    }
    app.on('window', observe)
    for (const p of app.windows()) observe(p)
    page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 700))
    page.setDefaultTimeout(6500)
    await page.waitForLoadState('domcontentloaded')
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const next = () => button('下一步').click()
  async function drag(locator: Locator) {
    const grid = (await page!.locator('.tiles').boundingBox())!
    const pos = (await locator.boundingBox())!
    await page!.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2)
    await page!.mouse.down()
    await page!.mouse.move(grid.x + (grid.width * 3.5) / 6, grid.y + (grid.height * 2.5) / 4, { steps: 12 })
    await page!.mouse.up()
  }
  const snap = async (name: string) => {
    if (process.env.OFFICE_SCREENSHOTS) await page.screenshot({ path: '.cache/' + name + '.png' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(await page.locator('button:visible, select:visible, textarea:visible, input:visible').evaluateAll(
      (controls) => controls.filter((control) => {
        const target = control.matches('[type=checkbox]') ? control.closest('label')! : control
        const { height, width } = target.getBoundingClientRect()
        return height < 40 || width < 40
      }).map((control) => control.outerHTML.slice(0, 100)),
    )).toEqual([])
  }
  try {
    await open()
    await expect(page!.getByRole('heading', { name: '歡迎來到你的辦公室' })).toBeVisible()
    await snap('setup')
    await next()
    await page!.getByLabel('你的名字').fill('明美')
    await next()
    await page!.getByLabel('店名或公司名稱').fill('春日雜貨店')
    await page!.getByLabel('經營類型').selectOption('shopee')
    await next()
    await page!.getByLabel('名字', { exact: true }).fill('米米')
    await next()
    await expect(page!.getByRole('checkbox', { name: /蝦皮店長/ })).toBeChecked()
    await expect(page!.getByRole('checkbox', { checked: true })).toHaveCount(3)
    await next()
    await expect(page!.getByRole('button', { name: /示範版/ })).toHaveAttribute('aria-pressed', 'true')
    await button('進入辦公室').click()
    const desks = () => page.locator('.desk')
    await expect(desks()).toHaveCount(4)
    await snap('floor')
    expect(await page!.locator('.board').evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true)
    expect(
      await page!.locator('.desk b').evaluateAll((list) => list.every((e) => e.scrollWidth <= e.clientWidth)),
    ).toBe(true)
    await button('調整座位').click()
    await page!.getByLabel('家具', { exact: true }).selectOption('sofa')
    await button('新增家具').click()
    const sofa = () => page.getByRole('button', { name: /^沙發/ })
    await expect(sofa()).toHaveAccessibleName(/第 1 列第 2 格/)
    await sofa().press('ArrowDown')
    await expect(sofa()).toHaveAccessibleName(/第 1 列第 2 格/)
    await drag(sofa())
    await expect(sofa()).toHaveAccessibleName(/第 3 列第 4 格/)
    await snap('arrange')
    await app!.close()
    app = undefined
    await open()
    await expect(sofa()).toHaveAccessibleName(/第 3 列第 4 格/)
    await button('調整座位').click()
    await button('移除沙發').click()
    await expect(sofa()).toHaveCount(0)
    await button('完成調整').click()
    await button('設定').click()
    await page!.getByRole('button', { name: /^DeepSeek/ }).click()
    await expect(page!.locator('.help li')).toHaveCount(4)
    await expect(button('登入 DeepSeek')).toBeVisible()
    await button('再檢查一次').click()
    await expect(page!.getByRole('status')).toHaveText('還沒儲存密鑰')
    await snap('help')
    await button('取消').click()
    await page!.getByLabel('交代工作給助理').fill('請幫我整理週末新品上市的工作')
    await button('交給助理').click()
    await expect(page!.locator('.card')).toHaveCount(2)
    await snap('drafts')
    await button('查看或編輯').first().click()
    await snap('edit')
    await page!.getByLabel('草稿', { exact: true }).fill('確認後的內容')
    await button('儲存').click()
    await expect(page!.locator('.snippet', { hasText: '確認後的內容' }).first()).toBeVisible()
    await button('複製').first().click()
    await expect(button('已複製')).toBeVisible()
    expect(await app!.evaluate(({ clipboard }) => clipboard.readText())).toBe('確認後的內容')
    await button('核准').first().click()
    await expect(page!.locator('.card')).toHaveCount(1)
    await button('已核准').click()
    await expect(page!.locator('.snippet', { hasText: '確認後的內容' }).first()).toBeVisible()
    await button('工作紀錄').click()
    await expect(page!.locator('.history section')).toHaveCount(2)
    await button('關閉').click()
    await button('聘請夥伴').click()
    const modal = page!.getByRole('dialog')
    await modal.getByLabel('名字', { exact: true }).fill('小青')
    await modal.getByLabel('工作內容').selectOption('instagram')
    const preview = modal.locator('.person')
    const old = await preview.getAttribute('data-seed')
    await button('換個造型').click()
    await expect(preview).not.toHaveAttribute('data-seed', old!)
    const seed = await preview.getAttribute('data-seed')
    await button('顏色 5').click()
    await expect(button('顏色 5')).toHaveAttribute('aria-pressed', 'true')
    await modal.getByRole('button', { name: '聘請夥伴' }).click()
    await expect(desks()).toHaveCount(5)
    const hired = () => page.getByRole('button', { name: /小青/ })
    await expect(hired().locator('.person')).toHaveAttribute('data-seed', seed!)
    await button('調整座位').click()
    await drag(hired())
    await expect(hired()).toHaveAccessibleName(/第 3 列第 4 格/)
    await app!.close()
    app = undefined
    await open()
    await expect(hired()).toHaveAccessibleName(/第 3 列第 4 格/)
    await expect(hired().locator('.person path').first()).toHaveAttribute('fill', '#8159a4')
    await hired().press('ArrowLeft')
    await expect(hired()).toHaveAccessibleName(/第 3 列第 4 格/)
    await button('調整座位').click()
    await hired().press('ArrowLeft')
    await expect(hired()).toHaveAccessibleName(/第 3 列第 3 格/)
    await button('完成調整').click()
    await button('English').click()
    await expect(button('Hire')).toBeVisible()
    await expect(page!.getByRole('heading', { name: 'Inbox' })).toBeVisible()
    await expect(page!.getByLabel('Tell your assistant')).toBeVisible()
    await expect(button('設定')).toHaveCount(0)
    await snap('english')
    await button('Dismiss').click()
    await button('Dismissed').click()
    await expect(page!.locator('.card')).toHaveCount(1)
    await hired().click()
    await expect(page!.getByRole('dialog')).toHaveAccessibleName('Edit teammate')
    await page!.getByLabel('Name', { exact: true }).fill('Mira')
    await button('Save').click()
    await expect(page!.getByRole('button', { name: /Mira/ })).toBeVisible()
    await button('Settings').click()
    await page!.getByRole('dialog').getByRole('button', { name: '繁體中文' }).click()
    await button('Save').click()
    await expect(button('設定')).toBeVisible()

    await expect(sofa()).toHaveCount(0)
    await button('設定').click()
    await page!.getByRole('button', { name: /^Claude/ }).click()
    await expect(button('下載 Claude')).toBeVisible()
    const windows = process.platform === 'win32'
    writeFileSync(resolve(dir, windows ? 'claude.cmd' : 'claude'),
      windows ? '@echo off\r\ncd > ..\\cwd.txt\r\necho Please sign in 1>&2\r\nexit /b 1\r\n' : '#!/bin/sh\npwd > ../cwd.txt\necho Please sign in >&2\nexit 1\n',
      { mode: 0o700 })
    await app!.evaluate((_, path) => { process.env.PATH = path }, dir)
    await button('再檢查一次').click()
    await expect(page!.getByRole('status')).toHaveText('已在這台電腦找到工具')
    await button('取消').click()
    await page!.evaluate(async () => {
      const mira = (await window.office.read()).members.find((m) => m.name === 'Mira')!
      await window.office.member({ ...mira, engine: 'claude' }, mira.id)
      await window.office.submit('Instagram')
    })
    const alert = page!.locator('aside [role="alert"]')
    await expect(alert).toContainText('請在這台電腦上登入 Claude')
    expect(readFileSync(resolve(dir, 'cwd.txt'), 'utf8').trim()).toBe(realpathSync(resolve(dir, 'workdir')))
    await button('English').click()
    await expect(alert).toContainText('Sign in to Claude on this computer')
    await button('Tasks').click()
    await expect(page!.locator('.history [role="alert"]')).toHaveText(await alert.innerText())
  } finally {
    await app?.close()
    rmSync(dir, { recursive: true, force: true })
    expect(errors).toEqual([])
  }
})
