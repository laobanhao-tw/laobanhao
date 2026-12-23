import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expectClearFloor } from './geometry'
import web from '../../resources/roles/web.json'
import automation from '../../resources/roles/automation.json'
import { legacyShirts, shirts } from '../../src/shared/model'

const screenshots = process.env.npm_lifecycle_event === 'screenshots'

test('set up a team, review work, hire and rearrange, reopen in English', async () => {
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'office-test-'))
  const errors: string[] = []
  let app: ElectronApplication | undefined
  let page: Page
  async function open(liveCloud = false) {
    app = await _electron.launch({
      env: { ...process.env, ...(liveCloud ? {} : { LAOBANHAO_CLOUD_URL: '' }) },
      args: [
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        ...(screenshots ? ['--force-device-scale-factor=2'] : []),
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
    if (screenshots) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    page.setDefaultTimeout(6500)
    await page.waitForLoadState('domcontentloaded')
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const next = () => button('下一步').click()
  async function drag(locator: Locator, x: number, y: number) {
    await locator.scrollIntoViewIfNeeded()
    const grid = (await page!.locator('.tiles').boundingBox())!
    const pos = (await locator.boundingBox())!
    await page!.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2)
    await page!.mouse.down()
    await page!.mouse.move(grid.x + (grid.width * (x + 0.5)) / 6, grid.y + (grid.height * (y + 0.5)) / 4, { steps: 12 })
    await page!.mouse.up()
  }
  const snap = async (name: string) => {
    if (screenshots && ['setup', 'departments', 'office', 'assign', 'inbox'].includes(name)) {
      expect(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, document.documentElement.lang]))
        .toEqual([1280, 800, 2, 'zh-TW'])
      const png = await page.screenshot({ path: 'docs/screenshots/' + name + '.png', scale: 'device' })
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2560, 1600])
    }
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
    await open(true)
    await expect(page!.getByRole('heading', { name: '歡迎來到你的辦公室' })).toBeVisible()
    await page!.evaluate(() => document.documentElement.setAttribute('data-test-walk', ''))
    await snap('setup')
    await next()
    await page!.getByLabel('你的名字').fill('明美')
    await next()
    await page!.getByLabel('店名或公司名稱').fill('春日雜貨店')
    await page!.getByLabel('使用類型').selectOption('ecommerce')
    await next()
    await page!.getByLabel('賣什麼、客人是誰').fill('台灣手作茶具')
    await next()
    await page!.getByLabel('名字', { exact: true }).fill('米米')
    await next()
    await expect(page!.getByRole('checkbox', { name: /蝦皮店長/ })).toBeChecked()
    await expect(page!.locator('.chosen button')).toHaveCount(3)
    await button('移除網店訂單幫手').click()
    await button('客服部').click()
    await page!.getByRole('checkbox', { name: /LINE 官方帳號/ }).check()
    await button('設計部').click()
    const visual = page!.getByRole('checkbox', { name: /視覺設計/ })
    await expect(visual).toBeDisabled()
    await button('移除社群小編').click()
    await visual.check()
    await expect(visual).toBeChecked()
    await snap('departments')
    await visual.uncheck()
    await button('行銷部').click()
    await page!.getByRole('checkbox', { name: /活動企劃/ }).check()
    await next()
    const demo = page!.getByRole('button', { name: /^(試玩|示範版)/ })
    await demo.click()
    await expect(demo).toHaveAttribute('aria-pressed', 'true')
    await button('進入辦公室').click()
    const desks = () => page.locator('.desk')
    await expect(desks()).toHaveCount(4)
    await expect(page!.locator('.desk .plate svg')).toHaveCount(3)
    await snap('office')
    expect(await page!.locator('.board').evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true)
    expect(
      await page!.locator('.desk b').evaluateAll((list) => list.every((e) => e.scrollWidth <= e.clientWidth)),
    ).toBe(true)
    const actor = desks().nth(1).locator('.actor')
    const position = (who: Locator) => who.evaluate(e => {
      const rect = e.getBoundingClientRect()
      const desk = e.closest('button')!.getBoundingClientRect()
      return [Math.round(rect.x - desk.x), Math.round(rect.y - desk.y)]
    })
    const home = await position(actor)
    await expect(actor).toHaveAttribute('data-phase', 'visiting')
    expect(await position(actor)).not.toEqual(home)
    await expect(actor).toHaveAttribute('data-phase', 'seated')
    await expect.poll(() => position(actor)).toEqual(home)
    await page!.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
    const poses = () => page.locator('.actor .person').evaluateAll(people => people.map(p => {
      const { x, y } = p.getBoundingClientRect()
      return [x, y, p.getAnimations({ subtree: true }).length]
    }))
    await expect(page!.locator('.actor:not(.seated)')).toHaveCount(0)
    const still = await poses()
    await page!.waitForTimeout(2200)
    expect(await poses()).toEqual(still)
    expect(still.every(([, , animations]) => !animations)).toBe(true)
    await page!.emulateMedia({ reducedMotion: 'no-preference' })
    await button('調整座位').click()
    expect(await page!.locator('.board').evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true)
    await page!.getByLabel('家具', { exact: true }).selectOption('sofa')
    await button('新增家具').click()
    const sofa = () => page.getByRole('button', { name: /^沙發/ })
    await expect(sofa()).toHaveAccessibleName(/第 1 列第 3 格/)
    await sofa().press('ArrowLeft')
    await expect(sofa()).toHaveAccessibleName(/第 1 列第 3 格/)
    await drag(sofa(), 3, 2)
    await expect(sofa()).toHaveAccessibleName(/第 3 列第 4 格/)
    await snap('arrange')
    await app!.close()
    app = undefined
    // Reopen an older office through the normal loader.
    const file = resolve(dir, 'office.json')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    saved.members[0].look.shirt = legacyShirts[0]
    saved.profile.businessKind = 'shopee'
    writeFileSync(file, JSON.stringify(saved))
    await open()
    expect((await page!.evaluate(() => window.office.read())).profile?.businessKind).toBe('ecommerce')
    await expect(desks().first().locator('.person')).toHaveAttribute('data-shirt', shirts[0])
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
    await expect(page!.locator('dialog .help').getByRole('status').filter({ hasText: '還沒儲存密鑰' })).toBeVisible()
    await snap('help')
    await button('取消').click()
    await page!.getByLabel('交代工作給助理').fill('請幫我整理週末新品上市的工作')
    await page!.evaluate(() => document.documentElement.setAttribute('data-test-walk', ''))
    const assistant = desks().first().locator('.actor')
    const start = await position(assistant)
    await button('交給助理').click()
    await expect(assistant).toHaveAttribute('data-phase', 'walking')
    await expect(assistant.locator('.speech')).toHaveText('麻煩你囉！')
    expect(await position(assistant)).not.toEqual(start)
    await snap('assign')
    await expect(desks().nth(1).locator('.speech')).toHaveText('寫好了！')
    await expect(page!.locator('.card')).toHaveCount(2)
    await expect(assistant).toHaveAttribute('data-phase', 'seated')
    await expect.poll(() => position(assistant)).toEqual(start)
    const lineCard = page!.locator('.card').filter({ has: page!.getByText('LINE 官方帳號', { exact: true }) })
    await expect(lineCard.locator('.hint')).toHaveText('複製後，請自行貼到 LINE 官方帳號。')
    expect(await page!.locator('.board').evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true)
    await snap('inbox')
    if (screenshots) return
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
    await expect(page!.locator('.confetti')).toBeAttached()
    await button('已核准').click()
    await expect(page!.locator('.snippet', { hasText: '確認後的內容' }).first()).toBeVisible()
    await button('工作紀錄').click()
    await expect(page!.locator('.history section')).toHaveCount(2)
    await button('關閉').click()
    await button('聘請夥伴').click()
    const modal = page!.getByRole('dialog')
    await expect(modal).toContainText('免費辦公室還能容納 3 位夥伴')
    await expect(modal.getByRole('button', { name: '了解更大的辦公室' })).toBeVisible()
    await expect(modal.getByRole('textbox')).toHaveCount(0)
    await modal.getByLabel('想換哪一位夥伴？').selectOption({ index: 2 })
    await button('換一位夥伴').click()
    await expect(modal).toHaveAccessibleName('編輯夥伴')
    await modal.getByRole('button', { name: '客服部' }).click()
    await modal.getByRole('radio', { name: /Instagram 客服/ }).check()
    await modal.getByLabel('名字', { exact: true }).fill('小青')
    const preview = modal.locator('.person')
    const old = await preview.getAttribute('data-seed')
    await button('產生另一個').click()
    await expect(preview).not.toHaveAttribute('data-seed', old!)
    const seed = await preview.getAttribute('data-seed')
    await button('顏色 5').click()
    await expect(button('顏色 5')).toHaveAttribute('aria-pressed', 'true')
    await modal.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(desks()).toHaveCount(4)
    const hired = () => page.getByRole('button', { name: /小青/ })
    await expect(hired().locator('.person')).toHaveAttribute('data-seed', seed!)
    await button('調整座位').click()
    await expect(hired().locator('.actor')).toHaveCSS('pointer-events', 'none')
    await drag(hired(), 4, 1)
    await expect(hired()).toHaveAccessibleName(/第 2 列第 5 格/)
    await app!.close()
    app = undefined
    // A pre-limit office may have more than three teammates. Reopen it intact.
    const legacy = JSON.parse(readFileSync(file, 'utf8'))
    legacy.members.push({ ...legacy.members[1], id: crypto.randomUUID(), name: '小彩', roleId: 'visual',
      desk: { x: 2, y: 0 }, look: { shirt: shirts[1], seed: 83 } })
    writeFileSync(file, JSON.stringify(legacy))
    await open()
    await expect(desks()).toHaveCount(5)
    await expectClearFloor(page!)
    await button('聘請夥伴').click()
    await expect(page!.getByRole('dialog', { name: '座位都坐滿了' })).toBeVisible()
    await button('關閉').click()
    await expect(hired()).toHaveAccessibleName(/第 2 列第 5 格/)
    await expect(hired().locator('.person')).toHaveAttribute('data-shirt', shirts[4])
    await hired().press('ArrowUp')
    await expect(hired()).toHaveAccessibleName(/第 2 列第 5 格/)
    await button('調整座位').click()
    await hired().press('ArrowUp')
    await expect(hired()).toHaveAccessibleName(/第 1 列第 5 格/)
    await button('完成調整').click()
    await button('English').click()
    await expect(button('Hire')).toBeVisible()
    await button('Approved').click()
    await expect(page!.locator('.card .hint')).toHaveText('Copy, then paste into LINE Official Account.')
    await button('New').click()
    await expect(page!.getByRole('heading', { name: 'Inbox' })).toBeVisible()
    await expect(page!.getByLabel('Tell your assistant')).toBeVisible()
    await expect(button('設定')).toHaveCount(0)
    await snap('english')
    await page!.locator('.card').getByRole('button', { name: 'Dismiss', exact: true }).click()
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
    await expect(page!.locator('dialog .help').getByRole('status').filter({ hasText: '已在這台電腦找到工具' })).toBeVisible()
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

test('sets up a creator office from the business kind picker', async () => {
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'creator-test-'))
  let app: ElectronApplication | undefined
  try {
    app = await _electron.launch({
      env: { ...process.env, LAOBANHAO_CLOUD_URL: '' },
      args: [
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        '--user-data-dir=' + dir, resolve('.'),
      ],
      timeout: 20000,
    })
    const page = await app.firstWindow()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const next = () => button('下一步').click()
    await next()
    await page.getByLabel('你的名字').fill('明美')
    await next()
    const picker = page.getByLabel('使用類型')
    await expect(picker.locator('optgroup')).toHaveCount(4)
    await picker.selectOption({ label: '自媒體（YouTube、Podcast、社群）' })
    await page.getByLabel('店名或公司名稱').fill('春日影音')
    await next()
    await button('之後再填').click()
    await next()
    await next()
    await button('進入辦公室').click()
    await expect(page.locator('.desk')).toHaveCount(4)
    const office = await page.evaluate(() => window.office.read())
    expect(office.profile?.businessKind).toBe('creator')
    expect(office.members.map(member => member.roleId)).toEqual(['assistant', 'social', 'seo', 'visual'])
  } finally {
    await app?.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('hires a teammate with custom work instructions and reopens the saved form', async () => {
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'personal-test-'))
  let app: ElectronApplication | undefined
  const errors: string[] = []
  async function open() {
    app = await _electron.launch({
      env: { ...process.env, LAOBANHAO_CLOUD_URL: '' },
      args: [
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        ...(screenshots ? ['--force-device-scale-factor=2'] : []),
        '--user-data-dir=' + dir, resolve('.'),
      ],
      timeout: 20000,
    })
    const page = await app.firstWindow()
    await app.evaluate(({ BrowserWindow }, capture) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (capture) win.setContentSize(1280, 800)
      else win.setSize(1100, 700)
    }, screenshots)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    return page
  }
  try {
    let page = await open()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const next = () => button('下一步').click()
    await next()
    await page.getByLabel('你的名字').fill('明美')
    await next()
    await page.getByLabel('使用類型').selectOption('personal')
    await expect(page.getByLabel('辦公室名稱（選填）')).toHaveAttribute('placeholder', '明美 的辦公室')
    await next()
    await button('之後再填').click()
    await next()
    await expect(button('個人助理')).toHaveAttribute('aria-pressed', 'true')
    for (const name of ['個人秘書', '行程管家']) {
      await expect(page.getByRole('checkbox', { name: new RegExp(name) })).toBeChecked()
    }
    await button('移除IT 小幫手').click()
    await next()
    await button('進入辦公室').click()
    await expect(page.locator('.business')).toHaveText('明美 的辦公室')
    await expect(page.getByLabel('交代工作給助理')).toHaveAttribute('placeholder', /行程|待辦/)
    if (!screenshots) await page.evaluate(() => window.office.settings('zh-TW', 'claude'))
    await button('聘請夥伴').click()
    const hire = page.getByRole('dialog', { name: '聘請夥伴' })
    const instructions = hire.getByRole('textbox', { name: '工作說明' })
    const webRole = hire.getByRole('radio', { name: /網站小幫手/ })
    const automationRole = hire.getByRole('radio', { name: /自動化小幫手/ })
    const save = hire.getByRole('button', { name: '聘請夥伴', exact: true })
    await hire.getByRole('button', { name: '工程部' }).click()
    await webRole.check()
    await hire.getByLabel('名字', { exact: true }).fill('小程')
    await expect(instructions).toHaveValue(web.instructions['zh-TW'])
    await expect(hire.getByRole('heading', { name: /^(部門|職位)$/ })).toHaveText(['部門', '職位'])
    await hire.getByRole('button', { name: '客服部' }).click()
    await expect(hire.getByText('目前職位：網站小幫手（工程部）')).toBeVisible()
    await expect(instructions).toHaveValue(web.instructions['zh-TW'])
    await hire.getByRole('button', { name: '工程部' }).click()
    await expect(webRole).toBeChecked()
    if (screenshots) {
      expect(await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, document.documentElement.lang]))
        .toEqual([1280, 800, 2, 'zh-TW'])
      const png = await page.screenshot({ path: 'docs/screenshots/hire.png', scale: 'device' })
      await page.screenshot({ path: 'docs/screenshots/teammate-form.png', scale: 'device' })
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2560, 1600])
      return
    }

    await automationRole.check()
    await expect(instructions).toHaveValue(automation.instructions['zh-TW'])
    const custom = '替我的網站寫草稿，請用簡單的台灣用語。'
    await instructions.fill(custom)
    const confirmation = hire.getByRole('group', { name: '換角色後，要保留你改過的工作說明嗎？' })
    await webRole.click()
    await expect(confirmation).toBeVisible()
    await expect(save).toBeDisabled()
    await confirmation.getByRole('button', { name: '保留我的修改' }).click()
    await expect(webRole).toBeChecked()
    await expect(instructions).toHaveValue(custom)
    await automationRole.click()
    await confirmation.getByRole('button', { name: '換成新角色的說明' }).click()
    await expect(automationRole).toBeChecked()
    await expect(instructions).toHaveValue(automation.instructions['zh-TW'])
    await webRole.check()
    const reset = hire.getByRole('button', { name: '恢復預設' })
    await expect(reset).toHaveCount(0)
    await instructions.fill(custom)
    await expect(hire.getByText('已自訂', { exact: true })).toBeVisible()
    await reset.click()
    await expect(instructions).toHaveValue(web.instructions['zh-TW'])
    await expect(reset).toHaveCount(0)
    await instructions.fill(custom)
    const ai = hire.getByRole('combobox', { name: '使用哪個 AI', exact: true })
    await expect(ai).toHaveValue('')
    await ai.selectOption({ label: '示範版' })
    await expect(hire.getByText('進階', { exact: true })).toHaveCount(0)
    await hire.evaluate(dialog => { dialog.scrollTop = 0 })
    expect(await hire.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true)
    await expect(save).toBeInViewport()
    await save.click()
    await expect(hire).toHaveCount(0)
    const teammate = () => page.getByRole('button', { name: /網站小幫手.*小程/ })
    await expect(teammate()).toBeVisible()
    await button('聘請夥伴').click()
    const full = page.getByRole('dialog', { name: '座位都坐滿了' })
    await expect(full).toBeVisible()
    const read = () => JSON.parse(readFileSync(resolve(dir, 'office.json'), 'utf8'))
    const office = read()
    expect(office.profile.businessKind).toBe('personal')
    expect(office.profile.defaultEngine).toBe('claude')
    expect(office.members.map((m: { roleId: string }) => m.roleId)).toEqual(['assistant', 'secretary', 'planner', 'web'])
    expect(office.members[0]).not.toHaveProperty('engine')
    expect(office.members.at(-1)).toMatchObject({ engine: 'demo', instructions: custom })

    await app!.close()
    app = undefined
    page = await open()
    await teammate().click()
    const edit = page.getByRole('dialog', { name: '編輯夥伴' })
    await expect(edit.getByRole('textbox', { name: '工作說明' })).toHaveValue(custom)
    await expect(edit.getByRole('combobox', { name: '使用哪個 AI', exact: true })).toHaveValue('demo')
    await edit.getByRole('button', { name: '恢復預設' }).click()
    await edit.getByRole('combobox', { name: '使用哪個 AI', exact: true }).selectOption('')
    await edit.getByRole('button', { name: '儲存' }).click()
    await expect(edit).toHaveCount(0)
    expect(read().members.at(-1)).not.toHaveProperty('instructions')
    expect(read().members.at(-1)).not.toHaveProperty('engine')
  } finally {
    await app?.close()
    rmSync(dir, { recursive: true, force: true })
    expect(errors).toEqual([])
  }
})

test('completes the first day, hires a custom position and frees the seat when that teammate leaves', async () => {
  mkdirSync('.cache', { recursive: true })
  const dir = mkdtempSync(resolve('.cache', 'first-day-'))
  let app: ElectronApplication | undefined
  try {
    app = await _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_CLOUD_URL: '' },
    })
    const page = await app.firstWindow()
    await page.getByRole('heading', { name: '歡迎來到你的辦公室' }).waitFor()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.evaluate(async () => window.office.setup({
      ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'demo',
    }, ['assistant', 'line', 'books'].map((roleId, index) => ({
      roleId, name: ['小樂', '小米', '小文'][index], look: { shirt: '#009e93', seed: index },
    }))))
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const day = page.getByRole('region', { name: '第一天' })
    const box = page.getByRole('textbox', { name: '交代工作給助理' })
    const dialog = (name: string) => page.getByRole('dialog', { name, exact: true })
    const read = () => page.evaluate(() => window.office.read())

    await expect(day).toBeVisible()
    // English suggestions wrap to more lines and must not push the floor off a default window.
    await page.evaluate(() => window.office.settings('en', 'demo'))
    await expect(page.getByRole('region', { name: 'First day' })).toBeVisible()
    expect(await page.locator('.board').evaluate(board => board.scrollHeight <= board.clientHeight)).toBe(true)
    await page.evaluate(() => window.office.settings('zh-TW', 'demo'))
    await expect(day).toBeVisible()
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/first-day.png' })
    await day.getByRole('button', { name: /填店家資料/ }).click()
    const business = dialog('店家資料')
    await business.getByLabel('賣什麼、客人是誰').fill('春日茶葉')
    await business.getByLabel('營業或回覆時間').fill('10:00 到 18:00')
    await business.getByLabel('付款方式').fill('現金')
    await business.getByRole('button', { name: '儲存', exact: true }).click()
    await expect(day.getByLabel('已完成')).toHaveCount(1)
    await expect(day.locator('.first-jobs button')).toHaveCount(3)
    await day.locator('.first-jobs button').first().click()
    await expect(box).not.toBeEmpty()
    await button('交給助理').click()
    await expect(day.getByLabel('已完成')).toHaveCount(2)
    await expect.poll(async () => (await read()).tasks[0]?.status).toBe('done')
    await day.getByRole('button', { name: /看草稿，請夥伴修改/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: '核准', exact: true }).click()
    await expect(day).toHaveCount(0)

    await button('聘請夥伴').click()
    const hire = dialog('聘請夥伴')
    await hire.getByLabel('名字', { exact: true }).fill('小青')
    await hire.getByRole('button', { name: '行銷部', exact: true }).click()
    await hire.getByRole('button', { name: '自訂職位', exact: true }).click()
    await hire.getByLabel('職位名稱').fill('市集文案')
    await hire.getByLabel('負責工作').fill('撰寫市集攤位的活動公告')
    await hire.getByRole('button', { name: '使用這個職位' }).click()
    await expect(hire.getByLabel('工作說明', { exact: true })).toHaveValue(/行銷部的市集文案/)
    if (screenshots) await page.screenshot({ path: 'docs/screenshots/custom-position.png' })
    // This hire takes the last free seat: the form closes without the "office full" notice flashing up.
    await page.evaluate(() => new MutationObserver((_, observer) => {
      if (!document.querySelector('dialog[aria-label="座位都坐滿了"]')) return
      document.body.dataset.flashed = 'true'
      observer.disconnect()
    }).observe(document.body, { childList: true, subtree: true }))
    await hire.getByRole('button', { name: '聘請夥伴', exact: true }).click()
    const teammate = page.getByRole('button', { name: /市集文案.*小青/ })
    await expect(hire).toHaveCount(0)
    await expect(teammate).toBeVisible()
    await expect(page.locator('body')).not.toHaveAttribute('data-flashed', 'true')
    const job = '請市集文案準備週日活動公告'
    await box.fill(job)
    await button('交給助理').click()
    await expect.poll(async () => (await read()).tasks[0]?.status).toBe('done')
    const expand = button('看完整對話')
    await expand.click()
    const turn = page.getByRole('log').locator('.turn', { hasText: job })
    await expect(turn.getByRole('button', { name: '市集文案', exact: true })).toBeVisible()
    await button('回到辦公室').click()
    await teammate.click()
    await dialog('編輯夥伴').getByRole('button', { name: '請夥伴離開', exact: true }).click()
    const leave = dialog('請夥伴離開')
    await expect(leave).toContainText('小青的草稿和工作紀錄會保留')
    await leave.getByRole('button', { name: '確認離開' }).click()
    await expect(teammate).toHaveCount(0)
    await expand.click()
    await expect(turn).toContainText('小青（原夥伴）')
    await turn.getByRole('button', { name: '市集文案', exact: true }).click()
    await expect(dialog('市集文案')).toBeVisible()
    await dialog('市集文案').getByRole('button', { name: '關閉', exact: true }).click()
    await button('聘請夥伴').click()
    await expect(hire.getByLabel('名字', { exact: true })).toBeVisible()
    expect((await read()).members).toHaveLength(3)
    expect(errors).toEqual([])
  } finally {
    try { await app?.close() } finally { rmSync(dir, { recursive: true, force: true }) }
  }
})
