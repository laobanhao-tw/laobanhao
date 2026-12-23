// ponytail: bound the directory and each entry, even when the declared size is false.
const maxEntries = 2000
const maxBytes = 5_000_000
// ponytail: plain text files are read locally up to 1 MB.
export const textBytes = 1_000_000
const utf8 = new TextDecoder('utf-8', { fatal: true })

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Unreadable document')
}

export async function zipEntries(file: Blob) {
  async function part(offset: number, length: number) {
    check(offset >= 0 && offset + length <= file.size)
    const data = new DataView(await file.slice(offset, offset + length).arrayBuffer())
    return {
      u16: (i: number) => data.getUint16(i, true),
      u32: (i: number) => data.getUint32(i, true),
      name: (length: number) => utf8.decode(new Uint8Array(data.buffer, 0, length)),
    }
  }
  // End record plus the longest comment allowed by ZIP.
  const start = Math.max(0, file.size - 22 - 65535)
  const tail = await part(start, file.size - start)
  let end = file.size - start - 22
  while (end >= 0 && (tail.u32(end) !== 0x06054b50 || end + 22 + tail.u16(end + 20) !== file.size - start)) end--
  check(end >= 0 && tail.u32(end + 4) === 0)
  const count = tail.u16(end + 10)
  const directory = tail.u32(end + 16)
  let offset = directory
  const limit = start + end
  // ZIP64 and split archives are unsupported. Names are only keys, never filesystem paths.
  check(count <= maxEntries && count === tail.u16(end + 8) && offset + tail.u32(end + 12) === limit)
  const entries = new Map<string, () => Promise<string>>()
  for (let i = 0; i < count; i++) {
    const entry = await part(offset, 46)
    const flags = entry.u16(8), method = entry.u16(10)
    const packed = entry.u32(20), size = entry.u32(24), local = entry.u32(42)
    check(entry.u32(0) === 0x02014b50 && !(flags & 0x41) && entry.u16(34) === 0 &&
      (method === 8 || (method === 0 && packed === size)) && size <= maxBytes)
    async function fields(at: number, names: number, extra: number) {
      const data = await part(at, names + extra)
      let pos = names
      while (pos < names + extra) {
        check(data.u16(pos) !== 1) // ZIP64 extra field
        pos += 4 + data.u16(pos + 2)
      }
      check(pos === names + extra)
      return data.name(names)
    }
    const name = await fields(offset + 46, entry.u16(28), entry.u16(30))
    offset += 46 + entry.u16(28) + entry.u16(30) + entry.u16(32)
    const header = await part(local, 30)
    const data = local + 30 + header.u16(26) + header.u16(28)
    check(!entries.has(name) && data + packed <= directory &&
      header.u32(0) === 0x04034b50 && header.u16(6) === flags && header.u16(8) === method &&
      header.u32(18) !== 0xffffffff && header.u32(22) <= maxBytes &&
      ((flags & 8) || (header.u32(18) === packed && header.u32(22) === size)) &&
      await fields(local + 30, header.u16(26), header.u16(28)) === name)
    entries.set(name, async () => {
      const blob = file.slice(data, data + packed)
      if (method === 0) return utf8.decode(await blob.arrayBuffer())
      const reader = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
      const bytes = new Uint8Array(size)
      let written = 0
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          check(written + value.length <= size)
          bytes.set(value, written)
          written += value.length
        }
      } finally {
        await reader.cancel()
      }
      check(written === size)
      return utf8.decode(bytes)
    })
  }
  check(offset === limit)
  return entries
}

const all = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag))
const runs = (node: Element) => all(node, 't').map(t => t.textContent).join('')

export async function readOfficeFile(file: Blob, kind: 'docx' | 'xlsx', english = false) {
  const entries = await zipEntries(file)
  async function xml(path: string) {
    const read = entries.get(path)
    check(read)
    const text = await read()
    check(!/<!DOCTYPE/i.test(text))
    const doc = new DOMParser().parseFromString(text, 'application/xml')
    check(!all(doc, 'parsererror').length)
    return doc
  }
  if (kind === 'docx') {
    const doc = await xml('word/document.xml')
    let previous: Element | null = null
    return all(doc, 'p').map((p, i) => {
      const cell = p.parentElement?.localName === 'tc' ? p.parentElement : null
      const tab = cell && previous && previous !== cell && previous.parentElement === cell.parentElement
      previous = cell
      return (i ? tab ? '\t' : '\n' : '') + runs(p)
    }).join('')
  }

  const book = await xml('xl/workbook.xml')
  const relations = new Map<string, string>()
  if (entries.has('xl/_rels/workbook.xml.rels')) {
    for (const rel of all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship')) {
      const target = rel.getAttribute('Target') ?? ''
      relations.set(rel.getAttribute('Id')!, target.startsWith('/') ? target.slice(1) : 'xl/' + target)
    }
  }
  const shared = entries.has('xl/sharedStrings.xml') ? all(await xml('xl/sharedStrings.xml'), 'si').map(runs) : []
  const lines: string[] = []
  let total = 0
  // ponytail: first five sheets in workbook order. Use stored values, never evaluate formulas or apply styles or date conversions.
  for (const sheet of all(book, 'sheet').slice(0, 5)) {
    const name = sheet.getAttribute('name')
    const id = sheet.getAttribute('r:id')
    const path = id && relations.size ? relations.get(id) : 'xl/worksheets/sheet' + sheet.getAttribute('sheetId') + '.xml'
    check(name && path)
    lines.push(english ? '【Worksheet: ' + name + '】' : '【工作表：' + name + '】')
    for (const row of all(await xml(path), 'row')) {
      const cells: string[] = []
      for (const cell of all(row, 'c')) {
        const type = cell.getAttribute('t')
        const raw = all(cell, 'v')[0]?.textContent ?? ''
        const value = type === 'inlineStr' ? runs(cell) : type === 's' ? shared[Number(raw)] : raw
        check(value !== undefined && (type !== 's' || /^\d+$/.test(raw)))
        const ref = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
        let column = 0
        if (ref) for (const letter of ref) column = column * 26 + letter.charCodeAt(0) - 64
        const gap = Math.max(0, column - 1 - cells.length)
        // ponytail: repeated shared strings and sparse columns must not expand beyond 5 MB of text.
        total += gap + value.length + 1
        check(total <= maxBytes)
        if (gap) cells.length += gap
        cells.push(value)
      }
      lines.push(cells.join('\t'))
    }
  }
  check(lines.length)
  return lines.join('\n')
}

export async function readTextFile(file: Blob) {
  check(file.size <= textBytes)
  const bytes = await file.arrayBuffer()
  try {
    return utf8.decode(bytes)
  } catch {
    return new TextDecoder('big5', { fatal: true }).decode(bytes)
  }
}
