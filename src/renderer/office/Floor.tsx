import { Furniture } from './Furniture'
import { useRef, useState, type PointerEvent } from 'react'
import { floorSize, free } from './grid'
import { DeskArt } from '../look/Person'
import { role } from '../../shared/roles'
import type { Member, Task, Tile } from '../../shared/model'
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
  task,
  edit,
}: {
  members: Member[]
  task?: Task
  edit: (m: Member) => void
}) {
  const lang = useOffice((s) => s.lang)
  const [arrange, toggle] = useState(false)
  const [target, highlight] = useState<Tile>()
  const grid = useRef<HTMLDivElement>(null)
  const { cols, rows } = floorSize(members.length)
  const desks = members.map((m) => m.desk)
  function hit(e: PointerEvent) {
    const r = grid.current!.getBoundingClientRect()
    const tile = {
      x: Math.floor(((e.clientX - r.left) / r.width) * cols),
      y: Math.floor(((e.clientY - r.top) / r.height) * rows),
    }
    return free(tile, desks) ? tile : undefined
  }
  function move(m: Member, tile?: Tile) {
    if (tile && free(tile, desks)) void act(window.office.move(m.id, tile))
    highlight(undefined)
  }
  const cell = ({ x, y }: Tile) => ({ gridColumn: x + 1, gridRow: y + 1 })
  return (
    <section className="floor">
      <div className="row heading">
        <h2>{t('office')}</h2>
        <span>{arrange ? t('arranging') : t('members', { total: members.length })}</span>
        <button aria-pressed={arrange} className="small" onClick={() => toggle(!arrange)}>
          {t(arrange ? 'finish' : 'arrange')}
        </button>
      </div>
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
          {!arrange && (
            <>
              <svg className="fixtures" aria-hidden="true" viewBox="0 0 600 400" preserveAspectRatio="none">
                <defs>
                  <Furniture />
                </defs>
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
              </svg>
              {[
                [0, 0],
                [cols - 1, 0],
                [0, rows - 1],
                [cols - 1, rows - 1],
              ].map(
                ([x, y], i) =>
                  free({ x, y }, desks) && (
                    <svg
                      key={i}
                      style={cell({ x, y })}
                      className="furniture"
                      aria-hidden="true"
                      viewBox="0 0 100 100"
                    >
                      {i === 0 || i === 3 ? (
                        <use href="#tree" x="50" y="52" />
                      ) : (
                        <use
                          href="#shelf"
                          transform={i === 1 ? 'translate(10,18) scale(.83)' : 'translate(10,53) scale(.83)'}
                        />
                      )}
                    </svg>
                  ),
              )}
            </>
          )}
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
                onPointerDown={(e) => {
                  if (arrange && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) highlight(hit(e))
                }}
                onPointerUp={(e) => {
                  if (arrange && e.currentTarget.hasPointerCapture(e.pointerId)) move(m, hit(e))
                }}
                onLostPointerCapture={() => highlight(undefined)}
                onKeyDown={(e) => {
                  if (!arrange || !arrows[e.key]) return
                  e.preventDefault()
                  const [dx, dy] = arrows[e.key]
                  move(m, { x: m.desk.x + dx, y: m.desk.y + dy })
                }}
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
