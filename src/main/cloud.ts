import type { SafeStorage } from 'electron'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { connect } from '../core/cloud'
import { write } from './packs'

type Storage = Pick<SafeStorage, 'isEncryptionAvailable' | 'encryptString' | 'decryptString'>

export function cloudClient(base: string, root: string, storage: Storage, request = fetch) {
  const file = join(root, 'cloud.bin')
  return connect(base, {
    available: () => storage.isEncryptionAvailable(),
    has: () => existsSync(file),
    read: () => storage.decryptString(readFileSync(file)),
    save: token => write(file, storage.encryptString(token)),
    clear: () => rmSync(file),
  }, request)
}
