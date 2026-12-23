import type { Key } from '../shared/i18n'
import { readOfficeFile, readTextFile, textBytes } from '../shared/officeFiles'
import { imageBytes, imageCount, imageSide, imageTypes, jpegPrefix, pdfBytes, pdfCount, screenshotTextLimit, validJpeg, validPdf } from '../shared/screenshots'

export const accepted = [...imageTypes, '.pdf', '.docx', '.xlsx', '.txt', '.csv', '.md']
type Source = Pick<File, 'type'> & Partial<Pick<File, 'name' | 'size'>>
export function fileKind(file: Source) {
  const ext = file.name?.toLowerCase().match(/\.[^.]+$/)?.[0]
  if (imageTypes.includes(file.type)) return 'image'
  if (ext === '.pdf' || file.type === 'application/pdf') return 'pdf'
  if (ext === '.docx' || ext === '.xlsx') return ext === '.docx' ? 'docx' : 'xlsx'
  if (ext && ['.txt', '.csv', '.md'].includes(ext)) return 'text'
}

export function fileError(files: Source[]): Key | undefined {
  if (files.length > imageCount || files.filter(file => fileKind(file) === 'pdf').length > pdfCount) return 'screenshotCount'
  for (const file of files) {
    const kind = fileKind(file)
    if (!kind) return 'screenshotTypes'
    if (file.size && ((kind === 'pdf' && file.size > pdfBytes) || (kind === 'text' && file.size > textBytes))) return 'fileLarge'
  }
}

export async function prepareFile(file: File, english: boolean): Promise<{ jpeg?: string; pdf?: string; text?: string }> {
  const kind = fileKind(file)
  if (kind === 'image') return { jpeg: await resizeScreenshot(file) }
  try {
    if (kind === 'pdf') {
      const pdf = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reader.onabort = reject
        reader.readAsDataURL(file.slice(0, file.size, 'application/pdf'))
      })
      if (!validPdf(pdf)) throw Error()
      return { pdf }
    }
    if (!kind) throw Error()
    const text = kind === 'text' ? await readTextFile(file) : await readOfficeFile(file, kind, english)
    if (!text.trim()) throw Error()
    return { text: text.replace(/\r\n?/g, '\n') }
  } catch {
    throw 'fileUnreadable'
  }
}

export function attachmentText(items: { name: string; text?: string }[]) {
  const full = items.flatMap(item => item.text ? [item.name + '\n' + item.text] : []).join('\n\n')
  const text = full.slice(0, screenshotTextLimit).replace(/[\ud800-\udbff]$/, '')
  return { text, truncated: text.length < full.length }
}

export async function resizeScreenshot(file: File) {
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, imageSide / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const jpeg = canvas.toDataURL('image/jpeg', 0.85)
    if (jpeg.length > jpegPrefix.length + Math.ceil(imageBytes / 3) * 4) throw 'screenshotLarge'
    if (!validJpeg(jpeg)) throw 'screenshotFailed'
    return jpeg
  } finally {
    image.close()
  }
}

export function insertScreenshot(value: string, text: string, start: number, end: number, limit: number) {
  const space = Math.max(0, limit - (value.length - (end - start)))
  const inserted = text.slice(0, space)
  // A limit may fall between the two code units of an emoji.
  const complete = inserted.replace(/[\ud800-\udbff]$/, '')
  return { value: value.slice(0, start) + complete + value.slice(end), caret: start + complete.length,
    truncated: complete.length < text.length }
}

// Keep one range from the first to the last screenshot, including any edits within it.
export function screenshotRange(before: string, after: string, prior?: [number, number],
  inserted?: { start: number; end: number; caret: number }): [number, number] | undefined {
  if (!prior) return inserted && inserted.caret > inserted.start ? [inserted.start, inserted.caret] : undefined
  if (!inserted && before === after) return prior
  let start = inserted?.start ?? 0
  let end = inserted?.end ?? before.length
  let newEnd = inserted?.caret ?? after.length
  if (!inserted) {
    while (start < end && start < newEnd && before[start] === after[start]) start++
    while (end > start && newEnd > start && before[end - 1] === after[newEnd - 1]) {
      end--
      newEnd--
    }
  }
  const shift = newEnd - end
  let [first, last] = prior
  if (end <= first) {
    first += shift
    last += shift
  } else if (start < last) {
    first = Math.min(first, start)
    last = Math.max(newEnd, last + shift)
  }
  if (inserted && newEnd > start) {
    first = Math.min(first, start)
    last = Math.max(last, newEnd)
  }
  return last > first ? [first, last] : undefined
}
