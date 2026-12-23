import { Blob } from 'node:buffer'
import { CompressionStream } from 'node:stream/web'
import { crc32 } from 'node:zlib'

export async function archive(parts: Record<string, string>, deflate = false) {
  const local: Buffer[] = [], directory: Buffer[] = []
  let offset = 0
  for (const [path, text] of Object.entries(parts)) {
    const name = Buffer.from(path)
    const bytes = Buffer.from(text)
    const data = deflate ? Buffer.from(await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')) as ReadableStream,
    ).arrayBuffer()) : bytes
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(deflate ? 8 : 0, 8)
    header.writeUInt32LE(crc32(bytes), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    header.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(offset, 42)
    local.push(header, name, data)
    directory.push(entry, name)
    offset += header.length + name.length + data.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(directory.length / 2, 8)
  end.writeUInt16LE(directory.length / 2, 10)
  end.writeUInt32LE(Buffer.concat(directory).length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...directory, end])
}

export const word = { 'word/document.xml': `<w:document xmlns:w="urn:word"><w:body>
  <w:p><w:r><w:t>茶杯 &amp; 茶壺</w:t></w:r></w:p><w:p><w:r><w:t>價目表</w:t></w:r></w:p>
  <w:tbl><w:tr><w:tc><w:p><w:r><w:t>茶杯</w:t></w:r></w:p></w:tc>
  <w:tc><w:p><w:r><w:t>380</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>` }
export const excel = {
  'xl/workbook.xml': '<workbook xmlns:r="urn:rel"><sheets><sheet name="價格 &amp; 庫存" r:id="r1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><r><t>手作</t></r><r><t>茶杯</t></r></si></sst>',
  'xl/worksheets/sheet2.xml': `<worksheet><sheetData><row>
    <c t="s"><v>0</v></c><c t="inlineStr"><is><t>&#x85cd;色</t></is></c><c><v>380.00</v></c>
  </row><row><c r="B2"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>`,
}
