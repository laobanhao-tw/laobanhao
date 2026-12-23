import type { ElectronApplication, Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'

// Page screenshots omit the child view. Composite both captures at the view's bounds.
export async function windowScreenshot(app: ElectronApplication, page: Page, name: string) {
  const shot = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('data:'))!
    const view = win.contentView.children[0] as Electron.WebContentsView
    const png = async (contents: Electron.WebContents) => (await contents.capturePage()).toPNG().toString('base64')
    return { bar: await png(win.webContents), page: await png(view.webContents), top: view.getBounds().y, size: win.getContentSize() }
  })
  const data = await page.evaluate(async ({ bar, page, top, size: [width, height] }) => {
    const image = (base64: string) => createImageBitmap(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))]))
    const canvas = Object.assign(document.createElement('canvas'), { width: width * 2, height: height * 2 })
    const context = canvas.getContext('2d')!
    context.drawImage(await image(bar), 0, 0, width * 2, height * 2)
    context.drawImage(await image(page), 0, top * 2, width * 2, (height - top) * 2)
    return canvas.toDataURL('image/png').split(',')[1]
  }, shot)
  writeFileSync(`docs/screenshots/${name}.png`, Buffer.from(data, 'base64'))
}
