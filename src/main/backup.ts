import { constants, closeSync, fstatSync, openSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { backupBytes, BackupError, parseBackup, writeBackup } from '../core/backup'
import type { Office } from '../shared/model'
import { taipeiDate } from '../shared/finance'

export function readBackupFile(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (!info.isFile()) throw new BackupError('backupInvalid')
    if (info.size > backupBytes) throw new BackupError('backupSize')
    const buffer = Buffer.allocUnsafe(backupBytes + 1)
    let offset = 0
    while (offset < buffer.length) {
      const length = readSync(fd, buffer, offset, buffer.length - offset, null)
      if (!length) break
      offset += length
    }
    if (offset > backupBytes) throw new BackupError('backupSize')
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset))
  } finally { closeSync(fd) }
}

export function saveBackupFile(path: string, office: Office) {
  const json = writeBackup(office)
  const temporary = path + '.' + randomUUID() + '.tmp'
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    try { writeFileSync(fd, json) } finally { closeSync(fd) }
    renameSync(temporary, path)
  } finally { rmSync(temporary, { force: true }) }
}

export async function restoreBackupFile(path: string, root: string, office: {
  loadOffice(data: Office): Office; snapshot(): Office; restore(next: Office): void; busy(): boolean
}, confirm: (current: Office, next: Office) => Promise<boolean>, now: number) {
  const next = parseBackup(readBackupFile(path), office.loadOffice)
  if (office.busy()) return 'backupBusy'
  const auto = join(root, '老闆好還原前備份-' + taipeiDate(now) + '-' + randomUUID() + '.laobanhao')
  const current = office.snapshot()
  saveBackupFile(auto, current)
  if (!await confirm(current, next)) return 'cancelled'
  if (office.busy() || JSON.stringify(office.snapshot()) !== JSON.stringify(current)) return 'backupBusy'
  office.restore(next)
  return 'restored'
}
