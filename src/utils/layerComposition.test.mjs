import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLayerComposition,
  reorderLayer,
  duplicateLayer,
  fitLayerToCanvas,
  resizeLayerFromCorner,
  rotateLayer,
  toMergePayload,
  updateLayer
} from './layerComposition.js'

const layers = ['a', 'b', 'c'].map((id, index) => ({ id, x: index, y: 0, width: 10, height: 10 }))

test('composition is built from a job result with defaults', () => {
  const composition = buildLayerComposition({ width: 100, height: 50, background: { url: 'bg.png' }, layers: [{ url: 'l.png', width: 0 }] }, { jobId: 'j' })
  assert.equal(composition.status, 'ready')
  assert.deepEqual(composition.background, { url: 'bg.png', visible: true, fallback: false })
  assert.equal(composition.layers[0].id, 'layer_1')
  assert.equal(composition.layers[0].width, 4)
  assert.equal(composition.layers[0].visible, true)
  assert.equal(composition.jobId, 'j')
})

test('layers reorder within bounds', () => {
  assert.deepEqual(reorderLayer(layers, 'a', 'up').map(l => l.id), ['b', 'a', 'c'])
  assert.deepEqual(reorderLayer(layers, 'c', 'down').map(l => l.id), ['a', 'c', 'b'])
  assert.deepEqual(reorderLayer(layers, 'a', 'top').map(l => l.id), ['b', 'c', 'a'])
  assert.deepEqual(reorderLayer(layers, 'c', 'bottom').map(l => l.id), ['c', 'a', 'b'])
  assert.equal(reorderLayer(layers, 'c', 'up'), layers)
})

test('duplicate inserts an offset copy above the source', () => {
  const { layers: next, id } = duplicateLayer(layers, 'a')
  assert.equal(next.length, 4)
  assert.equal(next[1].id, id)
  assert.equal(next[1].x, 24)
  assert.equal(updateLayer(next, id, { visible: false })[1].visible, false)
})

test('fit and resize keep aspect ratio and anchor the opposite corner', () => {
  assert.deepEqual(fitLayerToCanvas({ x: 0, y: 0, width: 20, height: 10 }, 100, 100), { x: 0, y: 25, width: 100, height: 50 })
  const resized = resizeLayerFromCorner({ x: 10, y: 10, width: 20, height: 10 }, 'top-left', -20, 0)
  assert.deepEqual(resized, { x: -10, y: 0, width: 40, height: 20 })
  assert.deepEqual(resizeLayerFromCorner({ x: 0, y: 0, width: 20, height: 10 }, 'bottom-right', 10, 30, false), { x: 0, y: 0, width: 30, height: 40 })
})

test('rotation wraps and merge payload strips editor-only fields', () => {
  assert.equal(rotateLayer({ rotation: 270 }).rotation, 0)
  const payload = toMergePayload({ width: 1, height: 1, background: { url: 'bg', visible: false, fallback: true }, layers: [{ url: 'u', x: 1, y: 2, width: 3, height: 4, rotation: 0, flipX: true, flipY: false, visible: true, label: 'x' }] })
  assert.deepEqual(payload.background, { url: 'bg', visible: false })
  assert.equal('label' in payload.layers[0], false)
})
