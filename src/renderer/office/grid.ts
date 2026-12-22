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

export function free(tile: Tile, desks: Tile[], count = desks.length) {
  const { cols, rows } = floorSize(count, desks)
  const { x, y } = tile
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < cols &&
    y < rows &&
    !desks.some((d) => d.x === x && d.y === y)
  )
}

export function firstFree(desks: Tile[]) {
  const { cols } = floorSize(desks.length + 1, desks)
  for (let i = 0; ; i++) {
    const tile = { x: i % cols, y: Math.floor(i / cols) }
    if (free(tile, desks, desks.length + 1)) return tile
  }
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
