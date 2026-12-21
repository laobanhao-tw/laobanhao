import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: { build: { rollupOptions: { input: resolve('src/main/index.ts') } } },
  preload: { build: { rollupOptions: { input: resolve('src/preload/index.ts') } } },
  renderer: {
    root: resolve('src/renderer'),
    esbuild: { jsx: 'automatic' },
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
})
