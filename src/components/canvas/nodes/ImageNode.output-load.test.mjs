import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./ImageNode.vue', import.meta.url), 'utf8')
const handler = source.match(/function handleOutputImageError\([\s\S]*?\n}/)[0]

function fixture(src, original) {
  const failed = new Set()
  const pending = []
  const img = { src, dataset: {}, isConnected: true, getAttribute: () => img.src }
  const onError = Function('getOriginalImageUrl', 'setTimeout', 'failedOutputs', 'props', handler + '\nreturn handleOutputImageError')(
    () => original, fn => pending.push(fn), { value: failed }, { id: 'node' }
  )
  return { failed, pending, img, fail: () => onError({ target: img }, original, 0) }
}

test('thumbnail falls back to the exact signed original, then reports a bounded failure', () => {
  const original = 'https://storage.invalid/image?signature=fixed'
  const { img, fail, failed, pending } = fixture('thumb', original)
  fail()
  assert.equal(img.src, original)
  assert.equal(failed.size, 0)
  fail()
  pending.shift()?.()
  assert.equal(img.src, original)
  fail()
  assert.ok(failed.has(original))
  assert.equal(pending.length, 0)
  assert.doesNotMatch(handler, /handleGenerate|updateNodeData|console\./)
})

test('a late retry never overwrites a different preview or a detached node', () => {
  for (const changed of [true, false]) {
    const { img, fail, pending } = fixture('/media/result.png', '/media/result.png')
    fail()
    if (changed) img.src = '/media/next.png'
    else img.isConnected = false
    const expected = img.src
    pending.shift()()
    assert.equal(img.src, expected)
  }
})
