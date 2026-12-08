import { decode } from 'jpeg-js'

const ROW_SIZE = 1024

function normalizedMarkers(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false

  let offset = 2
  let progressive = false
  let scans = 0
  const coefficients = new Map<number, Int8Array>()
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) return false
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xd9) {
      return offset === bytes.length && scans > 0 &&
        [...coefficients.values()].every((component) => component[0] >= 0)
    }

    const length = (bytes[offset] << 8) | bytes[offset + 1]
    const end = offset + length
    if (length < 2 || end > bytes.length) return false
    const data = bytes.subarray(offset + 2, end)
    offset = end

    if (marker === 0xc0 || marker === 0xc2) {
      const components = data[5]
      if (coefficients.size || ![1, 3, 4].includes(components) || data.length !== 6 + 3 * components ||
          data[0] !== 8 || ((data[1] << 8) | data[2]) !== ROW_SIZE ||
          ((data[3] << 8) | data[4]) !== ROW_SIZE) return false
      progressive = marker === 0xc2
      let blocksPerMcu = 0
      for (let index = 6; index < data.length; index += 3) {
        const id = data[index]
        const horizontal = data[index + 1] >> 4
        const vertical = data[index + 1] & 15
        if (coefficients.has(id) || horizontal < 1 || horizontal > 4 ||
            vertical < 1 || vertical > 4 || data[index + 2] > 3) return false
        blocksPerMcu += horizontal * vertical
        coefficients.set(id, new Int8Array(64).fill(-1))
      }
      if (components > 1 && blocksPerMcu > 10) return false
    } else if (marker === 0xda) {
      const count = data[0]
      if (count < 1 || count > coefficients.size || data.length !== 4 + 2 * count) return false
      // shortcut: cap normalized images at 32 scans to bound decoder work; revisit if a target encoder exceeds it.
      if (++scans > 32) return false
      const [start, last, approximation] = data.subarray(1 + 2 * count)
      const high = approximation >> 4
      const low = approximation & 15
      if (progressive) {
        if (start > last || last > 63 || (start === 0 ? last !== 0 : count !== 1) ||
            low > 13 || (high !== 0 && high !== low + 1)) return false
      } else if (start !== 0 || last !== 63 || approximation !== 0) {
        return false
      }
      for (let index = 1; index < 1 + 2 * count; index += 2) {
        const component = coefficients.get(data[index])
        if (!component || (start > 0 && component[0] < 0)) return false
        for (let coefficient = start; coefficient <= last; coefficient++) {
          if (component[coefficient] !== (high || -1)) return false
          component[coefficient] = low
        }
      }

      // Skip entropy bytes, which escape literal FF and may contain restart markers.
      const scanStart = offset
      while (offset < bytes.length) {
        offset = bytes.indexOf(0xff, offset)
        if (offset < 0) return false
        let next = offset + 1
        while (bytes[next] === 0xff) next++
        const code = bytes[next]
        if (code === 0x00 || (code >= 0xd0 && code <= 0xd7)) offset = next + 1
        else break
      }
      if (offset === scanStart) return false
    } else if (marker === 0xdd) {
      if (length !== 4) return false
    } else if (marker !== 0xc4 && marker !== 0xdb && marker !== 0xfe && !(marker >= 0xe0 && marker <= 0xef)) {
      return false
    }
  }
  return false
}

export function isNormalizedJpeg(bytes: Uint8Array): boolean {
  if (!normalizedMarkers(bytes)) return false
  try {
    const image = decode(bytes, {
      tolerantDecoding: false,
      useTArray: true,
      formatAsRGBA: false,
      maxResolutionInMP: 1.05,
      maxMemoryUsageInMB: 32,
    })
    return image.width === ROW_SIZE && image.height === ROW_SIZE
  } catch {
    return false
  }
}
