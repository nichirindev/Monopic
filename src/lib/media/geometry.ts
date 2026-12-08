const wasmURL = new URL('../../../geometry/target/wasm32-unknown-unknown/release/monopic_geometry.wasm', import.meta.url)

type GeometryExports = {
  geometry_crop(width: number, height: number): bigint
  geometry_collage(people: number, photosPerPerson: number, frameCount: number): bigint
}

let geometry: Promise<GeometryExports> | undefined

async function loadGeometry() {
  geometry ??= (async () => {
    const response = await fetch(wasmURL)
    if (!response.ok) throw new Error('Photo processing could not load. Try again.')
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
    return instance.exports as GeometryExports
  })().catch(() => {
    geometry = undefined
    throw new Error('Photo processing could not load. Try again.')
  })
  return geometry
}

function unpack(value: bigint) {
  const packed = Number(value)
  return [
    packed % 65536,
    Math.floor(packed / 65536) % 65536,
    Math.floor(packed / 4294967296),
  ] as const
}

export async function cropSquare(width: number, height: number) {
  const { geometry_crop } = await loadGeometry()
  const crop = geometry_crop(width, height)
  if (!crop) throw new Error('Choose a photo no larger than 32 megapixels or 8192 pixels on either side.')
  return unpack(crop)
}

export async function collageLayout(people: number, photosPerPerson: number, frameCount: number) {
  const invalidLayout = 'A collage needs two or three contributors and the same one to four photos from each.'
  // Reject values that would be truncated or wrapped by the WASM integer conversion.
  if (people !== (people >>> 0) || photosPerPerson !== (photosPerPerson >>> 0)) {
    throw new Error(invalidLayout)
  }
  const { geometry_collage } = await loadGeometry()
  const layout = geometry_collage(people, photosPerPerson, frameCount)
  if (!layout) throw new Error(invalidLayout)
  return unpack(layout)
}
