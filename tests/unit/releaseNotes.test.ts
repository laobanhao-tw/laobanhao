import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const packageVersion = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version
const notes = readFileSync(resolve(root, 'release-notes.md'), 'utf8').trim().split(/\r?\n/)
const notesWrittenFor = '0.6.1'

it('keeps release notes current and within the updater limit', () => {
  expect(notesWrittenFor, 'Rewrite release-notes.md for this version, then set notesWrittenFor to it.').toBe(packageVersion)
  expect(notes.length).toBeGreaterThanOrEqual(1)
  expect(notes.length).toBeLessThanOrEqual(5)
  expect(notes.every(line => line.startsWith('- '))).toBe(true)
  expect(notes.some(line => line.includes('—'))).toBe(false)
})
