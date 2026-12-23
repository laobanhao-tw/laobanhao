import { expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'

it('never gives two default teammates the same name, in any language', () => {
  for (const file of readdirSync('resources/locales')) {
    const names = Object.entries<string>(JSON.parse(readFileSync('resources/locales/' + file, 'utf8')))
      .filter(([key]) => key === 'defaultName' || key.startsWith('desk_')).map(([, name]) => name)
    expect(names.filter((name, i) => names.indexOf(name) !== i), file).toEqual([])
  }
})

it('has no duplicate keys, because JSON silently keeps only the last one', () => {
  for (const file of readdirSync('resources/locales')) {
    const keys = [...readFileSync('resources/locales/' + file, 'utf8').matchAll(/^\s*"([^"]+)"\s*:/gm)].map(m => m[1])
    expect(keys.filter((key, i) => keys.indexOf(key) !== i), file).toEqual([])
  }
})
