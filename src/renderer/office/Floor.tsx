import { bookkeeper } from '../../shared/finance'
import { openFinance, useFinance } from '../Finance'
import { web } from '../Phone'
import { Furniture, Wall } from './Furniture'
import { useRef, useState, type ButtonHTMLAttributes, type PointerEvent } from 'react'
import { canPlace, floorSize } from '../../core/grid'
import { DeskArt } from './DeskArt'
import { DepartmentIcon } from '../DepartmentIcon'
import { departments, isDepartment } from '../../shared/departments'
import { Teammate } from './Teammate'
import { findRole } from '../../shared/roles'
import { furnishings, type Decoration, type Draft, type Member, type Task, type Tile } from '../../shared/model'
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
  drafts,
  task,
  edit,
}: {
  members: Member[]
  furniture: Decoration[]
  drafts: Draft[]
  task?: Task
  edit: (m: Member) => void
}) {
  const lang = useOffice((s) => s.lang)
  const packs = useOffice(s => s.data?.cloud?.packs)
  const finance = useFinance(s => s.data)
  const keeper = useOffice(s => s.data && bookkeeper(s.data))
  const review = finance && finance.choices.length + finance.entries.filter(e => e.status === 'possible').length
  const [arrange, toggle] = useState(false)
  const [selected, pick] = useState<string>()
  const [target, highlight] = useState<Tile>()
  const dragged = useRef(false)
  const grid = useRef<HTMLDivElement>(null)
  const [kind, select] = useState<Decoration['kind']>('plant')
  const items = [...members, ...furniture]
  const chosen = items.find(item => item.id === selected)
  const desks = items.map((item) => item.desk)
  const interests = [
    ...members,
    ...furniture.filter((item) => ['sofa', 'dispenser', 'whiteboard'].includes(item.kind)),
  ]
  const { cols, rows } = floorSize(desks.length, desks)
  function hit(e: PointerEvent, m: Member | Decoration) {
    const r = grid.current!.getBoundingClientRect()
    const tile = {
      x: Math.floor(((e.clientX - r.left) / r.width) * cols),
      y: Math.floor(((e.clientY - r.top) / r.height) * rows),
    }
    return canPlace(tile, items, m) ? tile : undefined
  }
  function move(m: Member | Decoration, tile?: Tile) {
    if (tile && canPlace(tile, items, m)) {
      pick(undefined)
      void act(window.office.move(m.id, tile))
    }
    highlight(undefined)
  }
  function movement(m: Member | Decoration): ButtonHTMLAttributes<HTMLButtonElement> {
    if (!arrange) return {}
    return {
      ...(web && {
        'aria-pressed': selected === m.id,
        onClick: () => {
          if (!dragged.current) pick(selected === m.id ? undefined : m.id)
          dragged.current = false
        },
      }),
      onPointerDown(e) {
        dragged.current = false
        if (web && e.pointerType !== 'mouse') return
        if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove(e) {
        if ((!web || e.pointerType === 'mouse') && e.currentTarget.hasPointerCapture(e.pointerId)) highlight(hit(e, m))
      },
      onPointerUp(e) {
        if ((web && e.pointerType !== 'mouse') || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const tile = hit(e, m)
        if (web && tile?.x === m.desk.x && tile.y === m.desk.y) return
        dragged.current = true
        move(m, tile)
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
        {!arrange && finance && <button className="link small" onClick={() => openFinance()}>
          {t('financeDaily', { waiting: finance.entries.filter(e => e.status === 'waiting').length,
            paid: finance.entries.filter(e => e.status === 'paid' || e.status === 'possible').length })}</button>}
        {arrange ? (
          <>
            <select
              aria-label={t('furniture')}
              value={kind}
              onChange={(e) => select(e.target.value as Decoration['kind'])}
            >
              {furnishings.map((item) => (
                <option key={item} value={item}>
                  {t(item)}
                </option>
              ))}
            </select>
            <button onClick={() => act(window.office.addFurniture(kind))}>{t('addFurniture')}</button>
          </>
        ) : (
          <span>{members.length <= 1 ? t('solo') : t('members', { total: members.length })}</span>
        )}
        <button aria-pressed={arrange} className="small" onClick={() => { pick(undefined); toggle(!arrange) }}>
          {t(arrange ? 'finish' : 'arrange')}
        </button>
      </div>
      {arrange && <p className="move-help">{t(web ? 'tapMove' : 'arranging')}</p>}
      {web && chosen && 'kind' in chosen && <button className="remove-selected" onClick={async () => {
        if (await act(window.office.removeFurniture(chosen.id))) pick(undefined)
      }}>{t('removeFurniture', { item: t(chosen.kind) })}</button>}
      <div className="board">
        <div className="room" style={{ minWidth: web ? `calc(${cols} * var(--tile-width, 110px))` : cols * 110 }}>
          <Wall />
          <div
            className={'tiles' + (arrange ? ' moving' : '')}
            ref={grid}
            style={{
              gridTemplateColumns: `repeat(${cols},1fr)`,
              gridTemplateRows: `repeat(${rows},1fr)`,
              minHeight: rows === 4 ? 'calc(4 * var(--tile-min-height, 70px))' : rows * 70,
              backgroundSize: `${100 / cols}% ${100 / rows}%`,
            }}
          >
            <svg className="fixtures" aria-hidden="true">
              <defs>
                <Furniture />
              </defs>
            </svg>
            {furniture.map((item) => (
              <div className="furniture" key={item.id} style={cell(item.desk)}>
                <button
                  className="piece"
                  disabled={!arrange}
                  aria-label={t('position', {
                    item: t(item.kind),
                    col: item.desk.x + 1,
                    row: item.desk.y + 1,
                  })}
                  {...movement(item)}
                >
                  <svg aria-hidden="true" viewBox="0 0 100 100">
                    <use href={'#' + item.kind} />
                  </svg>
                </button>
                {arrange && !web && (
                  <button
                    className="remove"
                    aria-label={t('removeFurniture', { item: t(item.kind) })}
                    onClick={() => act(window.office.removeFurniture(item.id))}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {chosen && Array.from({ length: rows * cols }, (_, index) => {
              const tile = { x: index % cols, y: Math.floor(index / cols) }
              if ((tile.x === chosen.desk.x && tile.y === chosen.desk.y) || !canPlace(tile, items, chosen)) return null
              return <button className="free-tile" key={index} style={cell(tile)}
                aria-label={t('freeTile', { row: tile.y + 1, col: tile.x + 1 })} onClick={() => move(chosen, tile)} />
            })}
            {target && <div className="target" style={cell(target)} />}
            {members.map((m, index) => {
              const s = status(m, task)
              const questions = drafts.reduce((count, draft) =>
                count + (draft.memberId === m.id ? draft.questions?.length ?? 0 : 0), 0)
              const role = findRole(m.roleId, packs)
              const job = role?.name[lang] ?? m.name
              const department = role && !m.isAssistant && isDepartment(role.department) ? role.department : undefined
              return (
                <button
                  key={m.id}
                  className={'desk' + (m.isAssistant ? ' front' : '')}
                  style={cell(m.desk)}
                  data-member={m.id}
                  aria-label={t('desk', {
                    name: m.name,
                    role: job,
                    status: t(s),
                    col: m.desk.x + 1,
                    row: m.desk.y + 1,
                  })}
                  title={department ? departments[department].name[lang] + ' · ' + job : job}
                  onClick={() => {
                    if (!arrange) edit(m)
                  }}
                  {...movement(m)}
                >
                  <DeskArt department={department} front={m.isAssistant} working={s === 'working'}>
                    <Teammate
                      member={m}
                      index={index}
                      members={members}
                      task={task}
                      occupied={desks}
                      arrange={arrange}
                      working={s === 'working'}
                      interests={interests.filter((item) => item !== m).map((item) => item.desk)}
                    />
                  </DeskArt>
                  {m.id === keeper?.id && !!review && <span className="finance-count"
                    title={t('financeCount', { count: review })}>{review}</span>}
                  {!!questions && <span className="desk-questions count" title={t('openQuestionCount', { count: questions })}>
                    <span aria-hidden="true">? </span>{questions}
                  </span>}
                  <span className="plate">
                    {department && <DepartmentIcon department={department} />}
                    <b>{m.name}</b>
                    <small className={s}>{t(s)}</small>
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
