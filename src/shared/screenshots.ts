// ponytail: one selection allows three attachments, including at most two 2 MB PDFs.
export const imageCount = 3
export const pdfCount = 2
export const pdfBytes = 2_000_000
export const pdfPrefix = 'data:application/pdf;base64,'
// ponytail: bound JPEG size and resolution uploaded to the built-in AI.
export const imageBytes = 1_200_000
export const imageSide = 1600
// ponytail: bound attachment text carried into a task and its work log.
export const screenshotTextLimit = 6000
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export const jpegPrefix = 'data:image/jpeg;base64,'
export type Reading = { images?: string[]; files?: string[] }

function validData(value: unknown, prefix: string, limit: number, signature: RegExp) {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return false
  const base64 = value.slice(prefix.length)
  if (base64.length > Math.ceil(limit / 3) * 4 || base64.length % 4 !== 0 ||
      !signature.test(base64)) return false
  return base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0) <= limit
}

export const validJpeg = (image: unknown) => validData(image, jpegPrefix, imageBytes, /^\/9j\/[A-Za-z0-9+/]*={0,2}$/)
export const validPdf = (file: unknown) => validData(file, pdfPrefix, pdfBytes, /^JVBERi0[A-Za-z0-9+/]*={0,2}$/)

export function validReading(input: Reading) {
  const { images = [], files = [] } = input ?? {}
  return Array.isArray(images) && Array.isArray(files) && images.length + files.length > 0 &&
    images.length + files.length <= imageCount && files.length <= pdfCount &&
    Array.from(images).every(validJpeg) && Array.from(files).every(validPdf)
}
