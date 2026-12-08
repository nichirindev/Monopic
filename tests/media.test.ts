import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectSource } from '../src/lib/media/source.ts'

test('JPEG dimensions are read from the frame, ignoring the supplied MIME type', async () => {
  const data = Uint8Array.of(
    0xff, 0xd8,
    0xff, 0xc2, 0, 11, 8, 0, 9, 0, 7, 1, 1, 0x11, 0,
    0xff, 0xda, 0, 8, 1, 1, 0, 0, 0, 0,
    5, 0xff, 0, 6,
    0xff, 0xd9,
  )
  const file = new Blob([data], { type: 'image/gif' })
  assert.deepEqual(await inspectSource(file), { type: 'image/jpeg', width: 7, height: 9, marker: 0xc2 })
  await assert.rejects(inspectSource(new Blob([data.slice(0, -2)])), /damaged/)
  await assert.rejects(inspectSource(new Blob(['GIF89a'], { type: 'image/jpeg' })), /Choose a JPEG or PNG/)
})

test('source byte limit is enforced before reading the file', async () => {
  const file = new Blob([new Uint8Array(15 * 1024 * 1024 + 1)])
  file.arrayBuffer = async () => assert.fail('Oversized files must not be read')
  await assert.rejects(inspectSource(file), /15 MiB/)

  const frame = new Blob([new Uint8Array(384 * 1024 + 1)])
  await assert.rejects(inspectSource(frame, 384 * 1024), /384 KiB/)
})
