import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const outDir = resolve('dist-web')
export default defineConfig({
  root: 'src/web',
  envDir: process.cwd(),
  base: './',
  build: { outDir, emptyOutDir: true },
  plugins: [{
    name: 'office-shell',
    apply: 'build',
    writeBundle() {
      const worker = readFileSync('src/web/sw.js', 'utf8')
      const hash = createHash('sha256').update(worker)
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => resolve(entry.parentPath, entry.name).slice(outDir.length + 1).replaceAll('\\', '/')).sort()
      for (const file of files) hash.update(file).update(readFileSync(resolve(outDir, file)))
      const shell = JSON.stringify(['./', ...files.map(file => './' + file)])
      writeFileSync(resolve(outDir, 'sw.js'), `const REVISION = '${hash.digest('hex').slice(0, 16)}', SHELL = ${shell}\n${worker}`)
    },
  }],
})
