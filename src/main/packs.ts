import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { packCache } from '../core/packs'
export { validatePack, validTemplate } from '../core/packs'

export function write(path: string, data: string | Buffer) {
  writeFileSync(path + '.tmp', data, { mode: 0o600 })
  renameSync(path + '.tmp', path)
}

export function packStore(root: string, loadSaved = true) {
  const dir = join(root, 'packs')
  return packCache({
    ids: () => loadSaved && existsSync(dir)
      ? readdirSync(dir).filter(file => file.endsWith('.json')).map(file => file.slice(0, -5)) : [],
    read: id => JSON.parse(readFileSync(join(dir, id + '.json'), 'utf8')),
    save(pack) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      write(join(dir, pack.id + '.json'), JSON.stringify(pack))
    },
  })
}
