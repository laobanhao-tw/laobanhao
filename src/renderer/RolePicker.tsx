import { useState } from 'react'
import { departments } from '../shared/departments'
import { findRole, roles } from '../shared/roles'
import { DepartmentIcon } from './DepartmentIcon'
import { t, useOffice } from './state'

type Props = {
  selected: string[]
  limit?: number
  change: (id: string) => void
}

export function RolePicker({ selected, limit, change }: Props) {
  const lang = useOffice(s => s.lang)
  const packs = useOffice(s => s.data?.cloud?.packs) ?? []
  const groups = [
    ...Object.entries(departments).map(([id, d]) => ({
      id, name: d.name[lang], roles: roles.filter(r => r.department === id),
    })),
    ...packs.map(p => ({ id: 'pack:' + p.id, name: p.name[lang], roles: p.roles })),
  ]
  const [active, choose] = useState(() => groups.find(g => g.roles.some(r => r.id === selected[0]))?.id)
  const group = groups.find(g => g.id === active)
  const current = findRole(selected[0], packs)
  return (
    <>
      {limit === undefined && <h3>{current ? t('role') + ' · ' + current.name[lang] : t('chooseRole')}</h3>}
      {limit !== undefined && (
        <div className="chosen">
          <strong aria-live="polite">{t('teamCount', { count: selected.length, limit })}</strong>
          {selected.map(id => {
            const name = findRole(id, packs)?.name[lang] ?? id
            return <button className="small" key={id} aria-label={t('removeRole', { role: name })}
              onClick={() => change(id)}><span>{name}</span> ×</button>
          })}
        </div>
      )}
      <div className="departments" role="group" aria-label={t('department')}>
        {groups.map(g => (
          <button key={g.id} aria-pressed={group === g} onClick={() => choose(g.id)}>
            <DepartmentIcon department={g.id} />
            <span>{g.name}</span>
          </button>
        ))}
      </div>
      {group && (
        <div className="team" role="group" aria-label={t('role')}>
          {group.roles.map(r => (
            <label key={r.id}>
              <input type={limit === undefined ? 'radio' : 'checkbox'} name="role"
                checked={selected.includes(r.id)}
                disabled={limit !== undefined && selected.length >= limit && !selected.includes(r.id)}
                onChange={() => change(r.id)} />
              <span>{r.name[lang]}<small>{r.summary[lang]}</small></span>
            </label>
          ))}
        </div>
      )}
    </>
  )
}
