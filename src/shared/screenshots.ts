// ponytail: each selection is limited to three JPEGs, each up to 1.2 MB after resizing.
export const imageCount = 3
export const imageBytes = 1_200_000
// ponytail: bound the resolution uploaded to the built-in AI.
export const imageSide = 1600
// ponytail: bound screenshot text carried into a task and its work log.
export const screenshotTextLimit = 6000
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export const jpegPrefix = 'data:image/jpeg;base64,'

export function validJpeg(image: unknown) {
  if (typeof image !== 'string' || !image.startsWith(jpegPrefix)) return false
  const base64 = image.slice(jpegPrefix.length)
  if (base64.length > Math.ceil(imageBytes / 3) * 4 || base64.length % 4 !== 0 ||
      !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(base64)) return false
  return base64.length * 3 / 4 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0) <= imageBytes
}
