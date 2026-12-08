const SOURCE_LIMIT = 15 * 1024 * 1024
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
const JPEG_FRAMES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

function jpegDimensions(bytes: Uint8Array, view: DataView) {
  let offset = 2
  let scan = false
  let hasScan = false
  let dimensions: { width: number; height: number; marker: number } | undefined
  while (offset < bytes.length) {
    if (scan) offset = bytes.indexOf(0xff, offset)
    if (offset < 0 || bytes[offset++] !== 0xff) return
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue
    if (marker === 0xd9) return hasScan ? dimensions : undefined
    if (!marker || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) return
    if (offset + 2 > bytes.length) return
    const length = view.getUint16(offset)
    if (length < 2 || offset + length > bytes.length) return
    scan = marker === 0xda
    if (JPEG_FRAMES.has(marker)) {
      if (dimensions || length < 11 || length !== 8 + 3 * bytes[offset + 7]) return
      dimensions = { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3), marker }
    } else if (scan) {
      if (!dimensions || length < 8 || length !== 6 + 2 * bytes[offset + 2]) return
      hasScan = true
    }
    offset += length
  }
}

function pngDimensions(view: DataView) {
  if (view.byteLength < 33 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return
  let hasImageData = false
  for (let offset = 33; offset + 12 <= view.byteLength;) {
    const length = view.getUint32(offset)
    const chunk = view.getUint32(offset + 4)
    offset += length + 12
    if (offset > view.byteLength || chunk === 0x49484452) return
    if (chunk === 0x49444154) hasImageData ||= length > 0
    if (chunk === 0x49454e44 && length === 0 && hasImageData) {
      return { width: view.getUint32(16), height: view.getUint32(20) }
    }
  }
}

export async function inspectSource(source: Blob, byteLimit = SOURCE_LIMIT) {
  if (source.size > byteLimit) {
    throw new Error(byteLimit === SOURCE_LIMIT ? 'Choose a JPEG or PNG of 15 MiB or less.' : 'This photo exceeds 384 KiB.')
  }
  const bytes = new Uint8Array(await source.arrayBuffer())
  const view = new DataView(bytes.buffer)

  if (PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    const dimensions = pngDimensions(view)
    if (dimensions) return { type: 'image/png', ...dimensions }
    throw new Error('This PNG is damaged. Try another photo.')
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const dimensions = jpegDimensions(bytes, view)
    if (dimensions) return { type: 'image/jpeg', ...dimensions }
    throw new Error('This JPEG is damaged. Try another photo.')
  }
  throw new Error('Choose a JPEG or PNG photo.')
}
