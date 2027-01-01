import test from 'node:test'
import assert from 'node:assert/strict'
import { computed, reactive } from 'vue'
import { readFileSync } from 'node:fs'
import { upstreamTextReferences } from './upstreamTextReferences.js'

test('文本卡按入边顺序独立编号，实时更新并只移除对应的引用', () => {
  const store = reactive({
    edgesByTarget: new Map([['target', ['image', 'b', 'missing', 'a', 'empty'].map(source => ({ source, id: 'e-' + source }))]]),
    nodesById: new Map([
      ['a', { type: 'text-input', data: { text: '<p>你好</p>' } }],
      ['b', { type: 'text', data: { llmResponse: '回复', text: '输入' } }],
      ['image', { type: 'image', data: { text: '不应出现' } }],
      ['empty', { type: 'text-input', data: {} }]
    ])
  })
  const items = computed(() => upstreamTextReferences(store, 'target'))
  assert.deepEqual(items.value, [
    { edgeId: 'e-b', text: '回复' }, { edgeId: 'e-a', text: '你好' }, { edgeId: 'e-empty', text: '' }
  ])
  store.nodesById.get('a').data.text = '第一行<br>第二行'
  store.edgesByTarget.get('target').splice(1, 1)
  assert.deepEqual(items.value[0], { edgeId: 'e-a', text: '第一行\n第二行' })
  store.nodesById.get('empty').data.output = { content: '结果' }
  assert.equal(items.value[1].text, '结果')
  store.edgesByTarget.delete('target')
  assert.deepEqual(items.value, [])
})

test('四类节点的参考栏都接入文本卡，保留只读和按边断开', () => {
  for (const type of ['Image', 'Video', 'Text', 'Audio']) {
    const node = readFileSync(new URL(`../components/canvas/nodes/${type}Node.vue`, import.meta.url), 'utf8')
    const list = { Text: 'reference-images', Audio: 'audio-reference-list' }[type] || 'panel-frames-list'
    assert.ok(node.includes('class="' + list + '">\n          <TextReferenceCards') ||
      node.includes('class="' + list + '">\n            <TextReferenceCards'), type)
    assert.ok(node.includes('upstreamTextReferences(canvasStore, props.id)'))
    assert.ok(node.includes(':readonly="props.data.readonly" @remove="canvasStore.removeEdge"'))
  }
})

test('图片预览和引用卡保留旧编辑器换行、空行和字面标签，重开后只解码一次', () => {
  const source = readFileSync(new URL('../components/canvas/nodes/ImageNode.vue', import.meta.url), 'utf8')
  for (const [text, expected] of [
    ['第一行 😊<div>第二行 🌅</div>', '第一行 😊\n第二行 🌅'],
    ['甲<div><br></div><div><br></div><div>乙</div>', '甲\n\n\n乙'],
    ['<p><strong>甲</strong></p><p>乙<br>丙</p>', '甲\n乙\n丙'],
    ['甲\r\n\r\n\r\n乙', '甲\n\n\n乙'],
    ['&lt;div&gt; &amp;lt;br&amp;gt; &lt;img onerror=oops&gt;', '<div> &lt;br&gt; <img onerror=oops>'],
    ['<div><br></div><div>内容</div><div><br></div>', '\n内容\n'],
    ['1 < 2 && 3 > 2', '1 < 2 && 3 > 2']
  ]) {
    const data = JSON.parse(JSON.stringify({ text }))
    const store = { edgesByTarget: new Map([['i', [{ source: 'a', id: 'e' }]]]), nodesById: new Map([['a', { type: 'text-input', data }]]) }
    assert.equal(upstreamTextReferences(store, 'i')[0].text, expected)
  }
  assert.match(source, /editorPlainText\(props\.data\.inheritedData\.content\)/)
  assert.match(source, /\.prompt-preview\s*\{[^}]*white-space: pre-wrap/)
  assert.doesNotMatch(source, /tempDiv\.innerHTML = content/)
})
