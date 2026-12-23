import { useState } from 'react'
import { departments, isDepartment, type Department } from '../shared/departments'
import { customTitleLimit, customWorkLimit, findRole, memberRole, roles, validateCustomPosition,
  type CustomPosition } from '../shared/roles'
import { DepartmentIcon } from './DepartmentIcon'
import type { Hire } from '../shared/model'
import { report, t, useOffice } from './state'

export function visiblePositions<T extends { id: string; roles: { id: string }[] }>(groups: T[], roleId: string, active?: string) {
  const current = groups.find(group => group.roles.some(role => role.id === roleId))
  const listed = groups.find(group => group.id === active) ?? current
  return { current, listed }
}

type Props = {
  selected: string[]
  limit?: number
  change: (id: string) => void
  custom?: Pick<Hire, 'roleId' | 'customPosition'>
  setCustom?: (position: CustomPosition) => void
}

export function RolePicker({ selected, limit, change, custom, setCustom }: Props) {
  const lang = useOffice(s => s.lang)
  const packs = useOffice(s => s.data?.cloud?.packs) ?? []
  const customRole = custom?.customPosition ? memberRole(custom) : undefined
  const groups = [
    ...Object.entries(departments).map(([id, d]) => ({
      id, name: d.name[lang], roles: [...roles.filter(r => r.department === id), ...(customRole?.department === id ? [customRole] : [])],
    })),
    ...packs.map(p => ({ id: 'pack:' + p.id, name: p.name[lang], roles: p.roles })),
  ]
  const [active, choose] = useState<string>()
  const [position, setPosition] = useState<CustomPosition>()
  function editPosition(department: Department) {
    setPosition(custom?.customPosition?.department === department
      ? custom.customPosition : { department, title: '', work: '' })
  }
  const { current: currentGroup, listed: group } = visiblePositions(groups, selected[0], active)
  const current = customRole ?? findRole(selected[0], packs)
  const department = group && isDepartment(group.id) ? group.id : undefined
  return (
    <>
      {limit === undefined && <h3>{t('department')}</h3>}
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
          <button key={g.id} aria-pressed={group === g} onClick={() => { choose(g.id); setPosition(undefined) }}>
            <DepartmentIcon department={g.id} />
            <span>{g.name}</span>
          </button>
        ))}
      </div>
      {limit === undefined && <h3>{t('jobPosition')}</h3>}
      {limit === undefined && current && currentGroup && group !== currentGroup && (
        <p className="hint">{t('currentPosition', { role: current.name[lang], department: currentGroup.name })}</p>
      )}
      {group && (
        <div className="team" role="group" aria-label={t('jobPosition')}>
          {group.roles.map(r => (
            <label key={r.id}>
              <input type={limit === undefined ? 'radio' : 'checkbox'} name="role"
                checked={selected.includes(r.id)}
                disabled={limit !== undefined && selected.length >= limit && !selected.includes(r.id)}
                onChange={() => { setPosition(undefined); change(r.id) }} />
              <span>{r.name[lang]}<small>{r.summary[lang]}</small></span>
            </label>
          ))}
          {setCustom && department && <button className="small custom-position" type="button"
            aria-expanded={position?.department === department}
            onClick={() => position ? setPosition(undefined) : editPosition(department)}>{t('customPosition')}</button>}
          {position && setCustom && <div className="custom-position-fields">
            <label>{t('customTitle')}
              <input autoFocus maxLength={customTitleLimit} value={position.title}
                onChange={event => setPosition({ ...position, title: event.target.value })} />
            </label>
            <label>{t('customWork')}
              <textarea rows={3} maxLength={customWorkLimit} value={position.work}
                onChange={event => setPosition({ ...position, work: event.target.value })} />
            </label>
            <button className="small" disabled={!position.title.trim() || !position.work.trim()} onClick={() => {
              try {
                setCustom(validateCustomPosition(position))
                setPosition(undefined)
              } catch {
                report('invalidPosition')
              }
            }}>{t('usePosition')}</button>
          </div>}
        </div>
      )}
    </>
  )
}
