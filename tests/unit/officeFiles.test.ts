// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer'
import { expect, it } from 'vitest'
import { readOfficeFile, readTextFile, zipEntries } from '../../src/shared/officeFiles'
import { archive, excel, word } from '../officeArchive'

const blob = (bytes: Uint8Array) => new NodeBlob([bytes]) as unknown as Blob

it.each([false, true])('reads Word paragraphs and table cells (deflate=%s), keeping paths inert', async compressed => {
  const file = blob(await archive({ ...word, '../outside': 'only a key' }, compressed))
  expect(await (await zipEntries(file)).get('../outside')!()).toBe('only a key')
  expect(await readOfficeFile(file, 'docx')).toBe('茶杯 & 茶壺\n價目表\n茶杯\t380')
})

it.each(['encrypted', 'local encryption', 'ZIP64', 'oversized', 'too many', 'truncated', 'false size'])('refuses %s archives', async issue => {
  const data = await archive(word, true)
  const entry = data.readUInt32LE(data.length - 6)
  if (issue === 'encrypted') data.writeUInt16LE(1, entry + 8)
  if (issue === 'local encryption') data.writeUInt16LE(1, 6)
  if (issue === 'ZIP64') data.writeUInt32LE(0xffffffff, entry + 42)
  if (issue === 'oversized') data.writeUInt32LE(5_000_001, entry + 24)
  if (issue === 'too many') {
    data.writeUInt16LE(2001, data.length - 14)
    data.writeUInt16LE(2001, data.length - 12)
  }
  if (issue === 'false size') {
    data.writeUInt32LE(4, 22)
    data.writeUInt32LE(4, entry + 24)
  }
  await expect(readOfficeFile(blob(issue === 'truncated' ? data.subarray(0, -1) : data), 'docx')).rejects.toThrow()
})

it('reads shared and inline strings, cached numbers, sparse cells and entities in workbook order', async () => {
  expect(await readOfficeFile(blob(await archive(excel, true)), 'xlsx')).toBe('【工作表：價格 & 庫存】\n手作茶杯\t藍色\t380.00\n\t2')
  const sheets = [6, 4, 2, 5, 3, 1]
  const parts = {
    'xl/workbook.xml': '<workbook>' + sheets.map(n => '<sheet name="頁' + n + '" sheetId="' + n + '"/>').join('') + '</workbook>',
    ...Object.fromEntries(sheets.map(n => ['xl/worksheets/sheet' + n + '.xml', '<sheet><row><c><v>' + n + '</v></c></row></sheet>'])),
  }
  expect(await readOfficeFile(blob(await archive(parts)), 'xlsx')).toBe(sheets.slice(0, 5).map(n => '【工作表：頁' + n + '】\n' + n).join('\n'))
})

it('rejects invalid XML and entity declarations', async () => {
  for (const xml of ['<broken>', '<!DOCTYPE root><root/>'])
    await expect(readOfficeFile(blob(await archive({ 'word/document.xml': xml })), 'docx')).rejects.toThrow()
})

it('decodes UTF-8 first, falls back to Big5 and bounds text input', async () => {
  expect(await readTextFile(blob(Buffer.from('商品,單價')))).toBe('商品,單價')
  expect(await readTextFile(blob(Buffer.from([0xa4, 0xa4, 0xa4, 0xe5])))).toBe('中文')
  await expect(readTextFile(blob(Buffer.alloc(1_000_001)))).rejects.toThrow()
})
