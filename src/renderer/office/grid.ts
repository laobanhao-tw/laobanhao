import type { Tile } from '../../shared/model'

export function floorSize(count: number) {
  let cols = 6,
    rows = 4
  while (cols * rows - count < count + 4) {
    if (cols / rows >= 1.5) rows++
    else cols++
  }
  return { cols, rows }
}

export function free(tile: Tile, desks: Tile[], count = desks.length) {
  const { cols, rows } = floorSize(count)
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
  const { cols } = floorSize(desks.length + 1)
  for (let i = 0; ; i++) {
    const tile = { x: i % cols, y: Math.floor(i / cols) }
    if (free(tile, desks, desks.length + 1)) return tile
  }
}
