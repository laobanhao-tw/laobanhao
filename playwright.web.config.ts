import { defineConfig } from '@playwright/test'
import { homedir } from 'node:os'
import { join } from 'node:path'

export default defineConfig({
  testDir: './tests/web',
  workers: 1,
  maxFailures: 1,
  timeout: 90000,
  use: {
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || join(homedir(),
        'Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
    },
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  },
})
