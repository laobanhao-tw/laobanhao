import { _electron, expect, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { version } from '../../package.json'
import { shirts, type Hire } from '../../src/shared/model'

const team: Hire[] = ['assistant', 'line', 'marketing', 'books'].map((roleId, i) => ({
  roleId, name: ['米米', '小青', '莉莉', '小美'][i], engine: 'demo',
  look: { seed: [27, 40, 15, 11][i], shirt: shirts[[0, 2, 3, 4][i]] },
}))

for (const state of ['ready', 'manual']) {
  test('software updates: ' + state, async () => {
    mkdirSync('.cache', { recursive: true })
    const dir = mkdtempSync(resolve('.cache', 'update-test-'))
    const errors: string[] = []
    const app = await _electron.launch({
      args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        '--force-device-scale-factor=2', '--user-data-dir=' + dir, resolve('.')],
      env: { ...process.env, LAOBANHAO_UPDATE_TEST: state, LAOBANHAO_UPDATE_INSTALL_REQUESTED: '' },
      timeout: 20_000,
    }).catch(error => {
      rmSync(dir, { recursive: true, force: true })
      throw error
    })
    try {
      const page = await app.firstWindow()
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
      app.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 800))
      await page.getByRole('heading', { name: '歡迎來到你的辦公室' }).waitFor()
      await page.evaluate(team => window.office.setup({
        ownerName: '明美', businessName: '春日雜貨店', businessKind: 'retail', language: 'zh-TW', defaultEngine: 'demo',
      }, team), team)
      const toast = page.locator('.update-toast')
      await expect(toast.getByRole('heading')).toHaveText('老闆好 9.9.9 已推出')
      await expect(toast.locator('ul li')).toHaveText(['有新版時，老闆好會提醒你', '在「設定」裡就能檢查更新'])
      const submit = page.getByRole('button', { name: '交給助理' })
      const box = (await toast.boundingBox())!
      const button = (await submit.boundingBox())!
      expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([1280, 800])
      expect(box.x).toBeGreaterThanOrEqual(button.x + button.width)
      expect(await toast.locator('button').evaluateAll(buttons => buttons.every(b =>
        b.getBoundingClientRect().width >= 40 && b.getBoundingClientRect().height >= 40 && b.scrollWidth <= b.clientWidth))).toBe(true)
      if (state === 'ready') {
        await expect(toast.getByRole('button', { name: '立即更新並重新開啟' })).toBeVisible()
        await page.screenshot({ path: 'docs/screenshots/update.png', animations: 'disabled' })
        await toast.getByRole('button', { name: '晚點再說' }).press('Enter')
        await expect(toast).toHaveCount(0)
        await page.getByRole('button', { name: '設定', exact: true }).click()
        const settings = page.getByRole('dialog')
        await expect(settings.getByText('新版本已準備好')).toBeVisible()
        await expect(settings.getByText('目前版本 ' + version)).toBeVisible()
        await expect(settings.getByRole('button', { name: '檢查更新' })).toBeVisible()
        const requested = () => app.evaluate(() => process.env.LAOBANHAO_UPDATE_INSTALL_REQUESTED)
        expect(await requested()).toBeFalsy()
        await settings.getByRole('button', { name: '立即更新並重新開啟' }).click()
        await expect.poll(requested).toBe('1')
      } else {
        await expect(toast.getByRole('button', { name: '下載新版' })).toBeVisible()
        await expect(toast.locator('ol li')).toHaveText(['下載新版的 .dmg 檔案', '打開下載的檔案', '拖到「應用程式」取代舊版'])
        await expect(toast.getByText('你的辦公室和草稿都會保留')).toBeVisible()
        await page.getByRole('button', { name: 'English' }).click()
        await expect(toast.getByRole('heading')).toHaveText('Laobanhao 9.9.9 is available')
        await expect(toast.getByRole('button', { name: 'Download update' })).toBeVisible()
        await expect(toast.locator('ul li').last()).toHaveText('Check for updates in Settings.')
        await toast.getByRole('button', { name: 'Close' }).click()
        await expect(toast).toHaveCount(0)
      }
      expect(errors).toEqual([])
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
}
