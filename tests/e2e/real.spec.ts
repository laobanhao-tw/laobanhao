// Manual gate: REAL_ENGINE=Claude npm run e2e -- real  (uses the real tool installed on this computer)
import { _electron, expect, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const engine = process.env.REAL_ENGINE
test.skip(!engine, 'set REAL_ENGINE=Claude or ChatGPT')
test('a real engine plans, works and returns drafts', async () => {
  test.setTimeout(600_000)
  const dir = mkdtempSync(resolve('.cache', 'office-real-'))
  // Minimal PATH on purpose: proves tools are found the way a Finder launch would find them.
  const app = await _electron.launch({ args: ['--user-data-dir=' + dir, resolve('.')], env: { ...process.env, PATH: '/usr/bin:/bin' } })
  try {
    const page = await app.firstWindow()
    const next = () => page.getByRole('button', { name: '下一步', exact: true }).click()
    await next()
    await page.getByLabel('你的名字').fill('明美')
    await next()
    await page.getByLabel('店名或公司名稱').fill('春日雜貨店')
    await page.getByLabel('經營類型').selectOption('online')
    await next()
    await page.getByLabel('名字', { exact: true }).fill('米米')
    await next()
    await next()
    await page.getByRole('button', { name: new RegExp('^' + engine) }).click()
    await page.getByRole('button', { name: '進入辦公室', exact: true }).click()
    await page.getByLabel('交代工作給助理').fill('幫我寫一則蝦皮雙12優惠的LINE推播，50字內')
    await page.getByRole('button', { name: '交給助理', exact: true }).click()
    await expect(page.locator('.card').first()).toBeVisible({ timeout: 540_000 })
    await page.screenshot({ path: '.cache/real-' + engine + '.png' })
    console.log('CARDS', await page.locator('.card').allInnerTexts())
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
