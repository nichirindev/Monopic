import { collageLayout, cropSquare } from './geometry'
import { inspectSource } from './source'

export { openCamera } from './camera'

const CELL_SIZE = 1024
const ROW_LIMIT = 384 * 1024
const ROW_QUALITIES = [0.85, 0.7, 0.55, 0.4, 0.25]

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Photo processing is unavailable in this browser.')
  canvas.width = width
  canvas.height = height
  context.imageSmoothingQuality = 'high'
  return { canvas, context }
}

function encodeJpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === 'image/jpeg') resolve(blob)
      else reject(new Error('Could not save this photo as a JPEG. Try again.'))
    }, 'image/jpeg', quality)
  })
}

async function decodeImage(source: Blob, type: string) {
  const image = new Image()
  const url = URL.createObjectURL(source.slice(0, source.size, type))
  function close() {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
  try {
    image.src = url
    await image.decode()
    return { image, close }
  } catch {
    close()
    throw new Error('This photo could not be opened. Try another JPEG or PNG.')
  }
}

async function normalize(image: ImageBitmap | HTMLImageElement, width: number, height: number) {
  const [x, y, side] = await cropSquare(width, height)
  const { canvas, context } = makeCanvas(CELL_SIZE, CELL_SIZE)
  try {
    context.fillStyle = '#000'
    context.fillRect(0, 0, CELL_SIZE, CELL_SIZE)
    context.drawImage(image, x, y, side, side, 0, 0, CELL_SIZE, CELL_SIZE)
    for (const quality of ROW_QUALITIES) {
      const jpeg = await encodeJpeg(canvas, quality)
      if (jpeg.size <= ROW_LIMIT) return jpeg
    }
    throw new Error('This photo could not fit in 384 KiB. Try another photo.')
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

export async function normalizeUpload(source: Blob): Promise<Blob> {
  const { width, height, type } = await inspectSource(source)
  await cropSquare(width, height)
  const { image, close } = await decodeImage(source, type)
  try {
    return await normalize(image, image.naturalWidth, image.naturalHeight)
  } finally {
    close()
  }
}

export async function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.paused) {
    throw new Error('The camera is not ready. Start it again or upload a photo.')
  }
  const image = await createImageBitmap(video)
  try {
    return await normalize(image, image.width, image.height)
  } finally {
    image.close()
  }
}

export async function cameraPosition(video: HTMLVideoElement): Promise<string> {
  const { videoWidth: width, videoHeight: height } = video
  const [x, y, side] = await cropSquare(width, height)
  const horizontal = width === side ? 50 : x / (width - side) * 100
  const vertical = height === side ? 50 : y / (height - side) * 100
  return `${horizontal}% ${vertical}%`
}

export async function composeCollage(frames: Blob[], people: number, photosPerPerson: number): Promise<Blob> {
  frames = frames.slice()
  const [width, height, cellSize] = await collageLayout(people, photosPerPerson, frames.length)
  const { canvas, context } = makeCanvas(width, height)
  try {
    for (const [index, frame] of frames.entries()) {
      const source = await inspectSource(frame, ROW_LIMIT)
      if (source.type !== 'image/jpeg' || !('marker' in source) ||
          (source.marker !== 0xc0 && source.marker !== 0xc2) ||
          source.width !== cellSize || source.height !== cellSize) {
        throw new Error(`Frame ${index + 1} is not a normalized photo.`)
      }
      const { image, close } = await decodeImage(frame, source.type)
      try {
        const column = Math.floor(index / photosPerPerson)
        const row = index % photosPerPerson
        context.drawImage(image, column * cellSize, row * cellSize)
      } finally {
        close()
      }
    }
    return await encodeJpeg(canvas, 0.9)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
