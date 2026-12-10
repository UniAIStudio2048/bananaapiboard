import test from 'node:test'
import assert from 'node:assert/strict'
import { formatResolution, loadImageNaturalSize } from './mediaNaturalSize.js'

test('resolution is formatted as width × height and empty when unknown', () => {
  assert.equal(formatResolution(790, 1382), '790 × 1382')
  assert.equal(formatResolution(1920.4, '1080'), '1920 × 1080')
  assert.equal(formatResolution(0, 100), '')
  assert.equal(formatResolution(undefined, undefined), '')
})

test('natural size is measured once per url and failures are not cached', async () => {
  let created = 0
  const fake = (result) => () => {
    created++
    const image = {}
    Object.defineProperty(image, 'src', { set() { queueMicrotask(() => result === 'error' ? image.onerror() : (Object.assign(image, result), image.onload())) } })
    return image
  }
  const ok = fake({ naturalWidth: 790, naturalHeight: 1382 })
  assert.deepEqual(await loadImageNaturalSize('a.png', { createImage: ok }), { width: 790, height: 1382 })
  assert.deepEqual(await loadImageNaturalSize('a.png', { createImage: ok }), { width: 790, height: 1382 })
  assert.equal(created, 1)
  assert.equal(await loadImageNaturalSize('b.png', { createImage: fake('error') }), null)
  assert.deepEqual(await loadImageNaturalSize('b.png', { createImage: fake({ naturalWidth: 10, naturalHeight: 20 }) }), { width: 10, height: 20 })
})
