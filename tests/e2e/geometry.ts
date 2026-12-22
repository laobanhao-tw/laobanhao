import { expect, type Page } from '@playwright/test'

export async function expectClearFloor(page: Page) {
  expect(await page.locator('.tiles .desk').count()).toBeGreaterThanOrEqual(5)
  await expect(page.locator('.tiles .actor:not(.seated)')).toHaveCount(0)
  const boxes = await page.locator('.tiles button.desk, .tiles button.piece').evaluateAll(buttons =>
    buttons.map(button => {
      const rects = Array.from(button.querySelectorAll('svg, .plate'))
        .filter(element => element.checkVisibility())
        .map(element => element.getBoundingClientRect())
      if (!rects.length) throw Error(button.getAttribute('aria-label') + ' has no visible art')
      return {
        name: button.getAttribute('aria-label'),
        left: Math.min(...rects.map(r => r.left)),
        top: Math.min(...rects.map(r => r.top)),
        right: Math.max(...rects.map(r => r.right)),
        bottom: Math.max(...rects.map(r => r.bottom)),
      }
    }),
  )
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      expect(Math.min(width, height), `${a.name} overlaps ${b.name}`).toBeLessThanOrEqual(2)
    }
  }
}
