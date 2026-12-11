import test from 'node:test'
import assert from 'node:assert/strict'
import * as compositionUtils from './layerComposition.js'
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

test('free rotation follows the pointer around the layer center across the angle seam', () => {
  const { rotateLayerFromPointer } = compositionUtils
  assert.equal(rotateLayerFromPointer({ rotation: 350 }, { x: 40, y: 30 }, { x: 50, y: 30 }, { x: 40, y: 40 }).rotation, 80)
  assert.equal(rotateLayerFromPointer({ rotation: 10 }, { x: 0, y: 0 }, { x: -10, y: 1 }, { x: -10, y: -1 }).rotation, 21.4)
})

test('resizing a rotated layer respects its local axes and keeps the opposite corner fixed', () => {
  const layer = { x: 10, y: 10, width: 20, height: 10, rotation: 90 }
  assert.deepEqual(resizeLayerFromCorner(layer, 'bottom-right', -5, 10), {
    x: 3, y: 13, width: 30, height: 15, rotation: 90
  })
})

test('color adjustments default to neutral and distinguish editable text from separated text images', () => {
  const { isEditableTextLayer, layerColorFilter, needsRenderedLayerMerge } = compositionUtils
  const extracted = { type: 'text', url: 'generated.png', text: 'OCR text' }
  const text = { type: 'text', text: 'Editable' }
  assert.equal(isEditableTextLayer(extracted), false)
  assert.equal(isEditableTextLayer(text), true)
  assert.equal(layerColorFilter(extracted), 'none')
  assert.equal(layerColorFilter({ hue: 45, saturation: 125, brightness: 90 }), 'hue-rotate(45deg) saturate(125%) brightness(90%)')
  assert.equal(needsRenderedLayerMerge([extracted, { ...text, visible: false }]), false)
  assert.equal(needsRenderedLayerMerge([extracted, text]), true)
  assert.equal(needsRenderedLayerMerge([{ ...extracted, hue: 45 }]), true)
})
