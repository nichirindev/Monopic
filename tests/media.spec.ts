import { expect, test } from '@playwright/test'

test('collages preserve orientation, crop, alpha flattening and contributor-major order', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const path = '/src/lib/media/index.ts'
    const { composeCollage, normalizeUpload } = await import(path) as typeof import('../src/lib/media/index')

    function canvas(width: number, height: number) {
      const node = document.createElement('canvas')
      node.width = width
      node.height = height
      return node.getContext('2d')!
    }
    function blob(context: CanvasRenderingContext2D, type: string) {
      return new Promise<Blob>((resolve) => context.canvas.toBlob((value) => resolve(value!), type, 1))
    }
    async function colorFrame(color: string) {
      const context = canvas(16, 16)
      context.fillStyle = color
      context.fillRect(0, 0, 16, 16)
      return normalizeUpload(await blob(context, 'image/png'))
    }
    async function read(imageBlob: Blob, coordinates: [number, number][]) {
      const image = await createImageBitmap(imageBlob)
      const { width, height } = image
      const context = canvas(width, height)
      context.drawImage(image, 0, 0)
      image.close()
      const pixels = coordinates.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data.slice(0, 3)))
      context.canvas.width = context.canvas.height = 0
      return { width, height, pixels }
    }

    const landscape = canvas(31, 16)
    landscape.fillStyle = '#00f000'
    landscape.fillRect(0, 0, 31, 16)
    landscape.fillStyle = '#f00000'
    landscape.fillRect(7, 0, 8, 16)
    landscape.fillStyle = '#0000f0'
    landscape.fillRect(15, 0, 8, 16)
    const jpeg = await blob(landscape, 'image/jpeg')
    // APP1 EXIF, TIFF little-endian, orientation 6.
    const exif = Uint8Array.of(
      255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0,
      1, 0, 18, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
    )
    const oriented = await normalizeUpload(new Blob([jpeg.slice(0, 2), exif, jpeg.slice(2)], { type: 'image/png' }))
    const alpha = canvas(16, 16)
    alpha.fillStyle = 'rgba(0, 240, 0, .5)'
    alpha.fillRect(8, 0, 8, 16)
    const flattened = await normalizeUpload(await blob(alpha, 'image/png'))
    const frames = [oriented, flattened]
    for (const color of ['#f0f000', '#f000f0', '#00f0f0', '#f0f0f0', '#783c00', '#00783c', '#3c0078', '#f07800', '#00f078', '#7800f0']) {
      frames.push(await colorFrame(color))
    }
    const min = await composeCollage(frames.slice(0, 2), 2, 1)
    const mid = await composeCollage(frames.slice(0, 6), 3, 2)
    const max = await composeCollage(frames, 3, 4)
    return {
      types: [min.type, max.type],
      min: await read(min, [[768, 192], [768, 832], [1280, 512], [1792, 512]]),
      mid: await read(mid, [
        [768, 192], [768, 832], [256, 1536], [768, 1536],
        [1536, 512], [1536, 1536], [2560, 512], [2560, 1536],
      ]),
      max: await read(max, [
        [768, 192], [768, 832], [256, 1536], [768, 1536], [512, 2560], [512, 3584],
        [1536, 512], [1536, 1536], [1536, 2560], [1536, 3584],
        [2560, 512], [2560, 1536], [2560, 2560], [2560, 3584],
      ]),
      frameSizes: frames.map((frame) => frame.size),
    }
  })

  expect(result.frameSizes.every((size) => size <= 384 * 1024)).toBe(true)
  expect(result.types).toEqual(['image/jpeg', 'image/jpeg'])
  expect([result.min.width, result.min.height]).toEqual([2048, 1024])
  expect([result.mid.width, result.mid.height]).toEqual([3072, 2048])
  expect([result.max.width, result.max.height]).toEqual([3072, 4096])
  const colors = [
    [240, 0, 0], [0, 0, 240], [0, 0, 0], [0, 120, 0], [240, 240, 0], [240, 0, 240],
    [0, 240, 240], [240, 240, 240], [120, 60, 0], [0, 120, 60],
    [60, 0, 120], [240, 120, 0], [0, 240, 120], [120, 0, 240],
  ]
  for (const pixels of [result.min.pixels, result.mid.pixels, result.max.pixels]) {
    for (const [index, actual] of pixels.entries()) {
      const expected = colors[index]
      expect(actual.every((channel, axis) => Math.abs(channel - expected[axis]) <= 10),
        `Pixel ${index + 1}: expected ${expected}, got ${actual}`).toBe(true)
    }
  }
})

test('invalid inputs fail before decoding and compression retries respect the row cap', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const path = '/src/lib/media/index.ts'
    const { composeCollage, normalizeUpload } = await import(path) as typeof import('../src/lib/media/index')
    async function failure(run: () => Promise<unknown>) {
      try { await run() } catch (error) { return (error as Error).message }
      return ''
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    const png = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), 'image/png'))
    const oversized = await png.arrayBuffer()
    new DataView(oversized).setUint32(16, 8193)
    const decode = HTMLImageElement.prototype.decode
    let decodeCalls = 0
    HTMLImageElement.prototype.decode = function () {
      decodeCalls++
      return decode.call(this)
    }
    const invalid = [
      await failure(() => normalizeUpload(new Blob([oversized]))),
      await failure(() => normalizeUpload(png.slice(0, 33))),
      await failure(() => normalizeUpload(new Blob([new Uint8Array(15 * 1024 * 1024 + 1)]))),
      await failure(() => normalizeUpload(new Blob(['unsupported'], { type: 'image/png' }))),
      await failure(() => composeCollage([png], 2, 1)),
      await failure(() => composeCollage([png, png, png], 2, 1)),
      await failure(() => composeCollage([png, png], 4294967298, 1)),
      await failure(() => composeCollage([png, png], 2, 1.5)),
      await failure(() => composeCollage([png, png], 2, 1)),
    ]
    const earlyDecodeCalls = decodeCalls
    const qualities: number[] = []
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      qualities.push(quality!)
      callback(new Blob([new Uint8Array(384 * 1024 + 1)], { type }))
    }
    const cap = await failure(() => normalizeUpload(png))
    return { invalid, earlyDecodeCalls, qualities, cap }
  })
  expect(result.invalid).toEqual([
    expect.stringContaining('8192'),
    expect.stringContaining('damaged'),
    expect.stringContaining('15 MiB'),
    expect.stringContaining('JPEG or PNG'),
    expect.stringContaining('same one to four'),
    expect.stringContaining('same one to four'),
    expect.stringContaining('two or three'),
    expect.stringContaining('same one to four'),
    expect.stringContaining('not a normalized photo'),
  ])
  expect(result.earlyDecodeCalls).toBe(0)
  expect(result.qualities).toEqual([0.85, 0.7, 0.55, 0.4, 0.25])
  expect(result.cap).toContain('384 KiB')
})

test('collage releases its canvas after success, frame failure and encoder failure', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const path = '/src/lib/media/index.ts'
    const { composeCollage, normalizeUpload } = await import(path) as typeof import('../src/lib/media/index')
    const source = document.createElement('canvas')
    const png = await new Promise<Blob>((resolve) => source.toBlob((value) => resolve(value!), 'image/png'))
    const frame = await normalizeUpload(png)

    const createElement = document.createElement.bind(document)
    const canvases: HTMLCanvasElement[] = []
    document.createElement = ((tag: string, options?: ElementCreationOptions) => {
      const element = createElement(tag, options)
      if (element instanceof HTMLCanvasElement) canvases.push(element)
      return element
    }) as typeof document.createElement
    const encode = HTMLCanvasElement.prototype.toBlob
    const qualities: (number | undefined)[] = []
    let failEncode = false
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      qualities.push(quality)
      if (failEncode) callback(null)
      else encode.call(this, callback, type, quality)
    }
    const output = await composeCollage([frame, frame], 2, 1)
    const invalidFrame = await composeCollage([frame, png], 2, 1).catch((error: Error) => error.message)
    failEncode = true
    const failedEncode = await composeCollage([frame, frame], 2, 1).catch((error: Error) => error.message)
    return { type: output.type, invalidFrame, failedEncode, qualities, sizes: canvases.map(({ width, height }) => [width, height]) }
  })
  expect(result.type).toBe('image/jpeg')
  expect(result.invalidFrame).toContain('Frame 2 is not a normalized photo')
  expect(result.failedEncode).toContain('Could not save this photo as a JPEG')
  expect(result.qualities).toEqual([0.9, 0.9])
  expect(result.sizes).toEqual([[0, 0], [0, 0], [0, 0]])
})

test('capture preserves a good frame after an invalid replacement and stops stale camera requests', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const upload = page.locator('input[type=file]')
  await upload.setInputFiles({ name: 'valid.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  const preview = page.getByRole('img', { name: 'Frame 1 square crop' })
  await expect(preview).toBeVisible()
  const before = await preview.getAttribute('src')
  await upload.setInputFiles({ name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a JPEG') })
  await expect(page.getByRole('alert')).toContainText('Frame 1')
  await expect(preview).toHaveAttribute('src', before!)

  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      HTMLCanvasElement.prototype.toBlob = encode
      Object.assign(window, { releaseEncode: () => encode.apply(this, args) })
    }
  })
  await upload.setInputFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  const submit = page.getByRole('button', { name: 'Submit photos' })
  await expect(submit).toBeDisabled()
  await page.waitForFunction(() => 'releaseEncode' in window)
  await page.evaluate(() => (window as Window & { releaseEncode?: () => void }).releaseEncode?.())
  await expect(submit).toBeEnabled()

  await page.evaluate(() => {
    const calls = { requested: 0, stopped: 0, release: () => {} }
    Object.assign(window, { cameraTest: calls })
    const getUserMedia = async () => {
      calls.requested++
      const stream = { getTracks: () => [{ stop: () => { calls.stopped++ } }] }
      return new Promise((resolve) => { calls.release = () => resolve(stream) })
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  })
  await page.getByRole('button', { name: 'Start camera' }).click()
  await expect(page.getByRole('button', { name: 'Cancel camera' })).toBeVisible()
  const counters = await page.evaluate(async () => {
    const calls = (window as unknown as { cameraTest: { requested: number; stopped: number; release(): void } }).cameraTest
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
    calls.release()
    await new Promise(requestAnimationFrame)
    return { requested: calls.requested, stopped: calls.stopped }
  })
  expect(counters).toEqual({ requested: 1, stopped: 1 })
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible()
})

test('a live camera can capture a row and stops on leaving capture', async ({ page }) => {
  await page.goto('/')
  test.skip(!await page.evaluate(() => 'captureStream' in HTMLCanvasElement.prototype), 'Canvas-backed test camera is unavailable')
  await page.getByRole('button', { name: 'Set up capture' }).click()
  await page.evaluate(() => {
    const getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 64
      canvas.height = 32
      const stream = canvas.captureStream(30)
      const context = canvas.getContext('2d')!
      const [track] = stream.getVideoTracks()
      Object.assign(window, { activeCamera: track })
      const paint = () => {
        if (track.readyState !== 'live') return
        context.fillStyle = performance.now() % 500 < 250 ? 'lime' : 'green'
        context.fillRect(0, 0, canvas.width, canvas.height)
        requestAnimationFrame(paint)
      }
      requestAnimationFrame(paint)
      return stream
    }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  })
  await page.getByRole('button', { name: 'Start camera' }).press('Enter')
  const shutter = page.getByRole('button', { name: 'Take photo' })
  await expect(shutter).toBeFocused()
  await shutter.press('Enter')
  await expect(page.getByRole('img', { name: 'Frame 1 square crop' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show camera' })).toBeFocused()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Change setup' }).click()
  await expect(page.getByRole('button', { name: 'Set up capture' })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { activeCamera: MediaStreamTrack }).activeCamera.readyState)).toBe('ended')
})
