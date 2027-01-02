import test from 'node:test'
import assert from 'node:assert/strict'
import { compressImage } from './imageCompress.js'

function mockCanvas(t, width, height, size = 128) {
  const canvas = { getContext: () => ({ drawImage() {} }), toBlob(cb, type) {
    cb(size ? new Blob([new Uint8Array(size)], { type }) : null)
  } }
  globalThis.Image = class {
    width = width
    height = height
    set src(value) { queueMicrotask(() => this.onload()) }
  }
  globalThis.document = { createElement: () => canvas }
  t.after(() => { delete globalThis.Image; delete globalThis.document })
  return canvas
}

test('generation uploads resize even if original is smaller than re-encoded file', async t => {
  const canvas = mockCanvas(t, 8192, 256)
  const file = new File(['x'], 'a.png', { type: 'image/png' })
  const result = await compressImage(file, { maxLongSide: 6000, maxSizeMB: 30 })
  assert.notEqual(result, file)
  assert.deepEqual([canvas.width, canvas.height], [4096, 128])
  assert.equal(result.type, 'image/png')
})
test('exact boundary is a no-op', async t => {
  mockCanvas(t, 4096, 128)
  const file = new File([new Uint8Array(10 * 1024 * 1024)], 'a.jpg', { type: 'image/jpeg' })
  assert.equal(await compressImage(file, { maxLongSide: 4096 }), file)
})
test('model restrictions and byte-only overflow apply together', async t => {
  const canvas = mockCanvas(t, 1024, 2048)
  const file = new File([new Uint8Array(11 * 1024 * 1024)], 'a.jpg', { type: 'image/jpeg' })
  assert.ok((await compressImage(file, { maxSizeMB: 30, maxLongSide: 6000 })).size <= 10 * 1024 * 1024)
  await compressImage(file, { maxLongSide: 1200, maxPixels: 500000 })
  assert.deepEqual([canvas.width, canvas.height], [500, 1000])
})
test('failed encoder cannot send the oversized original', async t => {
  mockCanvas(t, 8000, 128, 0)
  await assert.rejects(compressImage(new File(['x'], 'a.png', { type: 'image/png' }), { maxLongSide: 4096 }))
})
