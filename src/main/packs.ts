import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Account, Pack, Template } from '../shared/cloud'
import { bilingual, filled, roles, validateRole } from '../shared/roles'

export function write(path: string, data: string | Buffer) {
  writeFileSync(path + '.tmp', data, { mode: 0o600 })
  renameSync(path + '.tmp', path)
}

const packId = (id: string) => typeof id === 'string' && id.length >= 3 && id.length <= 40 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)
const validVersion = (v: number) => Number.isSafeInteger(v) && v >= 1
export function validTemplate(t: Template) {
  return filled(t?.id) && bilingual(t.title) && bilingual(t.prompt) && (t.roleId === undefined || filled(t.roleId))
}

export function validatePack(value: unknown, taken = roles): Pack {
  const p = value as Pack
  if (!packId(p?.id) || !validVersion(p.version) || !bilingual(p.name) || !bilingual(p.summary) ||
      (p.businessKind !== undefined && !filled(p.businessKind)) ||
      !Array.isArray(p.roles) || !p.roles.length || p.roles.length > 30 ||
      !Array.isArray(p.templates) || p.templates.length > 60 || !p.templates.every(validTemplate) ||
      new Set(p.templates.map(t => t.id)).size !== p.templates.length)
    throw Error('Invalid pack')
  const ids = new Set<string>()
  const normalized = p.roles.map(validateRole)
  for (const { id } of normalized) {
    if (!id.startsWith(p.id + '-') || !id.slice(p.id.length + 1).trim() || ids.has(id) || taken.some(r => r.id === id))
      throw Error('Invalid pack role')
    ids.add(id)
  }
  if (p.suggested !== undefined && (!Array.isArray(p.suggested) ||
      !p.suggested.every(id => ids.has(id) || roles.some(r => r.id === id && id !== 'assistant'))))
    throw Error('Invalid suggested team')
  return { ...p, roles: normalized }
}

export function packStore(root: string, loadSaved = true) {
  const dir = join(root, 'packs')
  const saved = new Map<string, Pack>()
  let failed = false
  function check(data: unknown, id: string) {
    const others = [...saved.values()].filter(p => p.id !== id)
    const pack = validatePack(data, roles.concat(others.flatMap(p => p.roles)))
    if (pack.id !== id) throw Error('Wrong pack')
    return pack
  }
  try {
    if (loadSaved && existsSync(dir)) for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue
      try {
        const id = file.slice(0, -5)
        saved.set(id, check(JSON.parse(readFileSync(join(dir, file), 'utf8')), id))
      } catch { failed = true }
    }
  } catch { failed = true }

  return {
    get packs() { return [...saved.values()] },
    get failed() { return failed },
    async sync(owned: Account['packs'], download: (id: string) => Promise<unknown>) {
      failed = false
      for (const id of saved.keys()) if (!owned.some(p => p?.id === id)) saved.delete(id)
      for (const item of owned) {
        try {
          if (!packId(item?.id) || !validVersion(item.version)) throw Error('Invalid pack listing')
          if ((saved.get(item.id)?.version ?? 0) >= item.version) continue
          const pack = check(await download(item.id), item.id)
          if (pack.version < item.version) throw Error('Outdated pack')
          mkdirSync(dir, { recursive: true, mode: 0o700 })
          write(join(dir, pack.id + '.json'), JSON.stringify(pack))
          saved.set(pack.id, pack)
        } catch { failed = true }
      }
    },
  }
}
