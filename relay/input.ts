import { isNormalizedJpeg } from './jpeg.ts'

const BODY_LIMIT = 2 * 1024 * 1024
const FRAME_LIMIT = 384 * 1024

export class RelayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code)
  }
}

export function invalid(): never {
  throw new RelayError(400, 'invalid_input')
}

function tooLarge(): never {
  throw new RelayError(413, 'too_large')
}

export async function multipart(request: Request, fields: string[]): Promise<FormData> {
  const contentType = request.headers.get('Content-Type') ?? ''
  if (!request.body) invalid()

  const body = new Uint8Array(BODY_LIMIT)
  const reader = request.body.getReader()
  let received = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (received + value.byteLength > BODY_LIMIT) {
        await reader.cancel().catch(() => {})
        tooLarge()
      }
      body.set(value, received)
      received += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }

  if (!/^multipart\/form-data\s*;/i.test(contentType)) invalid()
  let form: FormData
  try {
    form = await new Response(body.subarray(0, received), {
      headers: { 'Content-Type': contentType },
    }).formData()
  } catch {
    invalid()
  }
  for (const name of form.keys()) {
    if (name !== 'frame' && !fields.includes(name)) invalid()
  }
  for (const name of fields) {
    const values = form.getAll(name)
    if (values.length !== 1 || typeof values[0] !== 'string') invalid()
  }
  return form
}

export async function readFrames(form: FormData, count: number): Promise<ArrayBuffer[]> {
  const frames = form.getAll('frame')
  if (frames.length !== count) invalid()

  const result: ArrayBuffer[] = []
  for (const frame of frames) {
    if (typeof frame === 'string') invalid()
    if (frame.size > FRAME_LIMIT) tooLarge()
    const bytes = await frame.arrayBuffer()
    if (!isNormalizedJpeg(new Uint8Array(bytes))) invalid()
    result.push(bytes)
  }
  return result
}
