import { Furniture } from './Furniture'
import { useRef, useState, type ButtonHTMLAttributes, type PointerEvent } from 'react'
import { floorSize, free } from './grid'
import { DeskArt } from '../look/Person'
import { role } from '../../shared/roles'
import { furnishings, type Decoration, type Member, type Task, type Tile } from '../../shared/model'
import { act, t, useOffice } from '../state'

function status(m: Member, task?: Task) {
  if (!task) return 'idle'
  if (m.isAssistant) return task.status
  const steps = task.steps.filter((s) => s.memberId === m.id)
  return (
    steps.find((s) => s.status === 'working' || s.status === 'problem')?.status ??
    steps.at(-1)?.status ??
    'idle'
  )
}
const arrows: Record<string, number[]> = {
  ArrowUp: [0, -1],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowRight: [1, 0],
}
export function Floor({
  members,
  furniture,
  task,
  edit,
}: {
  members: Member[]
  furniture: Decoration[]
  task?: Task
  edit: (m: Member) => void
}) {
  const lang = useOffice((s) => s.lang)
  const [arrange, toggle] = useState(false)
  const [target, highlight] = useState<Tile>()
  const grid = useRef<HTMLDivElement>(null)
  const [kind, select] = useState<Decoration['kind']>('plant')
  const desks = [...members, ...furniture].map((item) => item.desk)
  const { cols, rows } = floorSize(desks.length, desks)
  function hit(e: PointerEvent) {
    const r = grid.current!.getBoundingClientRect()
    const tile = {
      x: Math.floor(((e.clientX - r.left) / r.width) * cols),
      y: Math.floor(((e.clientY - r.top) / r.height) * rows),
    }
    return free(tile, desks) ? tile : undefined
  }
  function move(m: Member | Decoration, tile?: Tile) {
    if (tile && free(tile, desks)) void act(window.office.move(m.id, tile))
    highlight(undefined)
  }
  function movement(m: Member | Decoration): ButtonHTMLAttributes<HTMLButtonElement> {
    if (!arrange) return {}
    return {
      onPointerDown(e) {
        if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove(e) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) highlight(hit(e))
      },
      onPointerUp(e) {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) move(m, hit(e))
      },
      onLostPointerCapture: () => highlight(undefined),
      onKeyDown(e) {
        if (!arrows[e.key]) return
        e.preventDefault()
        const [dx, dy] = arrows[e.key]
        move(m, { x: m.desk.x + dx, y: m.desk.y + dy })
      },
    }
  }
  const cell = ({ x, y }: Tile) => ({ gridColumn: x + 1, gridRow: y + 1 })
  return (
    <section className="floor">
      <div className="row heading">
        <h2>{t('office')}</h2>
        {arrange ? (
          <>
            <select aria-label={t('furniture')} value={kind}
              onChange={(e) => select(e.target.value as Decoration['kind'])}>
              {furnishings.map((item) => <option key={item} value={item}>{t(item)}</option>)}
            </select>
            <button onClick={() => act(window.office.addFurniture(kind))}>{t('addFurniture')}</button>
          </>
        ) : (
          <span>{members.length <= 1 ? t('solo') : t('members', { total: members.length })}</span>
        )}
        <button aria-pressed={arrange} className="small" onClick={() => toggle(!arrange)}>
          {t(arrange ? 'finish' : 'arrange')}
        </button>
      </div>
      {arrange && <p className="move-help">{t('arranging')}</p>}
      <div className="board">
        <div
          className={'tiles' + (arrange ? ' moving' : '')}
          ref={grid}
          style={{
            gridTemplateColumns: `repeat(${cols},1fr)`,
            gridTemplateRows: `repeat(${rows},1fr)`,
            minWidth: cols * 102,
            minHeight: rows * 88,
            backgroundSize: `${100 / cols}% ${100 / rows}%`,
          }}
        >
          <svg className="fixtures" aria-hidden="true" viewBox="0 0 600 400" preserveAspectRatio="none">
            <defs><Furniture /></defs>
            {!arrange && (
              <>
                <rect x="87" y="93" width="426" height="214" rx="18" fill="#e7ab69" opacity=".22" />
                <rect
                  x="93"
                  y="99"
                  width="414"
                  height="202"
                  rx="14"
                  fill="none"
                  stroke="#bf8852"
                  strokeDasharray="5 5"
                  opacity=".55"
                />
                {[60, 255, 450].map((x) => (
                  <g key={x}>
                    <rect x={x} y="0" width="90" height="12" rx="3" fill="#fffdf7" stroke="#b6ac8e" />
                    <path d={`M${x + 5} 5h37m5 0h37`} stroke="#95c9c7" strokeWidth="6" />
                  </g>
                ))}
              </>
            )}
          </svg>
          {furniture.map((item) => (
            <div className="furniture" key={item.id} style={cell(item.desk)}>
              <button
                className="piece"
                disabled={!arrange}
                aria-label={t('position', { item: t(item.kind), col: item.desk.x + 1, row: item.desk.y + 1 })}
                {...movement(item)}
              >
                <svg aria-hidden="true" viewBox="0 0 100 100"><use href={'#' + item.kind} /></svg>
              </button>
              {arrange && (
                <button className="remove" aria-label={t('removeFurniture', { item: t(item.kind) })}
                  onClick={() => act(window.office.removeFurniture(item.id))}>×</button>
              )}
            </div>
          ))}
          {target && <div className="target" style={cell(target)} />}
          {members.map((m) => {
            const s = status(m, task)
            const job = role(m.roleId).name[lang]
            return (
              <button
                key={m.id}
                className="desk"
                style={cell(m.desk)}
                data-member={m.id}
                aria-label={t('desk', {
                  name: m.name,
                  role: job,
                  status: t(s),
                  col: m.desk.x + 1,
                  row: m.desk.y + 1,
                })}
                title={job}
                onClick={() => {
                  if (!arrange) edit(m)
                }}
                {...movement(m)}
              >
                <DeskArt {...m.look} />
                <b>{m.name}</b>
                <small className={s}>{t(s)}</small>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
