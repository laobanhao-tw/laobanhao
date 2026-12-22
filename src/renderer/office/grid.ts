import type { Tile } from '../../shared/model'

export function floorSize(count: number, occupied: Tile[] = []) {
  let cols = 6,
    rows = 4
  while (cols * rows - count < count + 4) {
    if (cols / rows >= 1.5) rows++
    else cols++
  }
  // Removing furniture must not strand a desk outside a shrinking floor.
  for (const tile of occupied) {
    cols = Math.max(cols, tile.x + 1)
    rows = Math.max(rows, tile.y + 1)
  }
  return { cols, rows }
}

function inside({ x, y }: Tile, { cols, rows }: ReturnType<typeof floorSize>) {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < cols &&
    y < rows
  )
}

export function free(tile: Tile, desks: Tile[]) {
  return inside(tile, floorSize(desks.length, desks)) && !desks.some(d => d.x === tile.x && d.y === tile.y)
}

type Item = { desk: Tile; kind?: string }
type Placement = 'member' | 'furniture'

export function canPlace(
  tile: Tile, items: Item[], target: Placement | Item,
  size = floorSize(items.length, items.map(item => item.desk)),
) {
  const member = typeof target === 'string' ? target === 'member' : !target.kind
  return inside(tile, size) && !items.some(item => {
    if (item === target || item.desk.x !== tile.x) return false
    const dy = item.desk.y - tile.y
    return dy === 0 || (member && dy === -1) || (!item.kind && dy === 1)
  })
}

export function firstFree(items: Item[], target: Placement) {
  const { cols, rows } = floorSize(items.length + 1, items.map(item => item.desk))
  const size = { cols, rows: rows + 1 }
  for (let y = 0; y <= rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (canPlace({ x, y }, items, target, size)) return { x, y }
    }
  }
  // Even if the last occupied row blocks every seat below it, the next row has head room.
  return { x: 0, y: rows + 1 }
}

// Stop on a free tile beside the destination. The return trip retraces this route.
export function visitPath(home: Tile, destination: Tile, occupied: Tile[]) {
  const queue = [[home]]
  const seen = new Set<string>()
  for (const path of queue) {
    const { x, y } = path.at(-1)!
    if (path.length > 1 && Math.abs(x - destination.x) + Math.abs(y - destination.y) === 1)
      return path.slice(1)
    for (const tile of [{ x, y: y + 1 }, { x, y: y - 1 }, { x: x + 1, y }, { x: x - 1, y }]) {
      const key = tile.x + ',' + tile.y
      if (seen.has(key) || !free(tile, occupied)) continue
      seen.add(key)
      queue.push([...path, tile])
    }
  }
  return []
}
