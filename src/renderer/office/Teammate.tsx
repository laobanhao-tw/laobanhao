import { useEffect, useRef, useState } from 'react'
import type { Member, Task, Tile } from '../../shared/model'
import { Person } from '../look/Person'
import { t } from '../state'
import { visitPath } from '../../core/grid'

const motion = matchMedia('(prefers-reduced-motion: reduce)')
type Props = {
  member: Member
  index: number
  occupied: Tile[]
  interests: Tile[]
  task?: Task
  members: Member[]
  arrange: boolean
  working: boolean
}

export function Teammate({ member, index, occupied, interests, task, members, arrange, working }: Props) {
  // Not motion.matches: reading the listened-to list during a render can swallow its change event in Chromium.
  const [reduced, reduce] = useState(() => matchMedia(motion.media).matches)
  const [pose, setPose] = useState({ x: 0, y: 0, left: false, phase: 'seated' })
  const [ready, show] = useState(false)
  const initialTask = useRef(task?.id)
  const test = document.documentElement.hasAttribute('data-test-walk')
  const home = member.desk
  const live = task?.id !== initialTask.current
  const drafts = task?.steps.filter((s) => s.memberId === member.id && s.status === 'done').length ?? 0
  const [handed, delivered] = useState<string>()
  const recipients =
    member.isAssistant && live && handed !== task?.id
      ? [...new Set(task?.steps.map((s) => s.memberId))].filter((id) => id !== member.id).join(',')
      : ''
  const layout = JSON.stringify(occupied)
  const busy = task?.status === 'working'
  useEffect(() => {
    const update = () => reduce(motion.matches)
    motion.addEventListener('change', update)
    return () => motion.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    show(live && drafts > 0)
    const timer = window.setTimeout(() => show(false), 3600)
    return () => clearTimeout(timer)
  }, [task?.id, drafts])

  // IPC publishes a fresh office for every step. Only restart a walk if its route changes.
  const idle = !busy && !recipients && !ready
  useEffect(() => {
    const seated = { x: 0, y: 0, left: false, phase: 'seated' }
    setPose(seated)
    if (arrange || reduced) {
      if (recipients) delivered(task?.id)
      return
    }
    const step = test ? 145 : 260
    let timer: number
    const later = (fn: () => void, ms: number) => {
      timer = window.setTimeout(fn, ms)
    }
    const queue = recipients
      ? recipients.split(',').flatMap((id) => members.filter((m) => m.id === id).map((m) => m.desk))
      : []
    function schedule(): void {
      setPose(seated)
      if (queue.length) return visit(queue.shift()!, true)
      if (recipients) return delivered(task?.id)
      if (!interests.length) return
      later(
        () => visit(interests[test ? 0 : Math.floor(Math.random() * interests.length)], false),
        test ? 850 + index * 1000 : 8000 + Math.random() * 12000
      )
    }
    function visit(destination: Tile, handoff: boolean): void {
      const path = visitPath(home, destination, occupied)
      if (!path.length) return schedule()
      const way = [...path, ...path.slice(0, -1).reverse(), home]
      let previous = home
      let i = 0
      function advance() {
        if (i === way.length) return schedule()
        const tile = way[i++]
        setPose({ x: tile.x - home.x, y: tile.y - home.y, left: tile.x < previous.x, phase: 'walking' })
        previous = tile
        later(() => {
          if (i !== path.length) return advance()
          setPose((p) => ({ ...p, left: destination.x < tile.x, phase: handoff ? 'handoff' : 'visiting' }))
          later(advance, handoff ? 780 : 1050)
        }, step)
      }
      advance()
    }
    if (queue.length || idle) schedule()
    return () => clearTimeout(timer)
  }, [layout, arrange, reduced, task?.id, recipients, idle])

  const away = pose.phase !== 'seated'
  return (
    <span
      className={'actor ' + pose.phase + (working && !away ? ' typing' : '')}
      data-phase={pose.phase}
      data-row={home.y + pose.y}
      style={{
        transform: `translate(${pose.x * 100}%, ${pose.y * 100}%)`,
        transitionDuration: pose.phase === 'walking' ? (test ? '145ms' : '260ms') : '0ms',
      }}
    >
      <span className={'sprite' + (away && pose.left ? ' leftward' : '')}>
        <Person {...member.look} />
      </span>
      {(ready || pose.phase === 'handoff') && (
        <span className="speech">{t(ready ? 'draftReady' : 'handoff')}</span>
      )}
    </span>
  )
}
