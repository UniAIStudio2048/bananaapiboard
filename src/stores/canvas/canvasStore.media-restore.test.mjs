import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./canvasStore.js', import.meta.url), 'utf8')
const helpers = source.slice(source.indexOf('  function safeDeepClone('), source.indexOf('  function loadWorkflow('))
const { createSkeletonNodes, restore } = new Function(`
  const nodes = { value: [] }
  ${helpers}
  return { createSkeletonNodes, restore(list) { nodes.value = list; asyncRestoreMedia() } }
`)()

test('大画布最后一个节点在首次执行时就能读到素材，原始工作流不变', () => {
  const raw = Array.from({ length: 410 }, (_, id) => ({
    id, data: { sourceImages: [String(id)], output: { url: String(id) } }
  }))
  const loaded = createSkeletonNodes(raw)
  assert.deepEqual(loaded.at(-1).data, raw.at(-1).data)
  assert.notEqual(loaded.at(-1).data, raw.at(-1).data)
})

test('旧会话只补齐缺失的媒体，不覆盖已替换的素材和生成中的结果', () => {
  const data = ['completed', 'completed', 'processing'].map(status => ({
    status, _mediaLoading: true, _originalMedia: { sourceImages: ['a'], output: { url: 'b' } }
  }))
  Object.assign(data[1], { sourceImages: ['new'], output: { url: 'new' } })
  restore(data.map((data, id) => ({ id, data })))
  assert.deepEqual(data.map(d => d.sourceImages[0]), ['a', 'new', 'a'])
  assert.deepEqual(data.map(d => d.output?.url), ['b', 'new', undefined])
  assert.ok(data.every(d => !d._mediaLoading && !d._originalMedia))
})
