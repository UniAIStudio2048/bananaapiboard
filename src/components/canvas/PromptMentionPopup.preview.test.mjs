import { orderReferenceImages, mentionLabel, promptTagMedia } from '../../utils/promptMediaBindings.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const image = read('./nodes/ImageNode.vue')
const popup = read('./PromptMentionPopup.vue')

test('图片节点开放音频入口，音频按左侧连线独立编号，不进入参考图片', () => {
  assert.ok(!image.includes(`:asset-types="['text', 'image', 'video']"`))
  const nodes = [
    { id: 'a', type: 'audio-input', data: { output: { url: 'one.mp3' } } },
    { id: 'i', type: 'image-input', data: { sourceImages: ['pic.png'] } },
    { id: 'b', type: 'audio', data: { audioUrl: 'two.wav' } }
  ]
  const ctx = {
    computed: fn => ({ get value() { return fn() } }), props: { id: 't', data: {} },
    canvasStore: { nodesById: new Map(nodes.map(n => [n.id, n])), edgesByTarget: new Map([['t', nodes.map(n => ({ source: n.id, id: n.id }))]]) },
    referenceVideos: { value: [] }, VIDEO_NODE_TYPES: ['video'], translateUi: (_, p) => '音频' + p.value1,
    getReferenceMediaKey: (type, url, index, source) => type + ':' + source,
    orderReferenceImages, mentionLabel, promptTagMedia, currentLanguage: { value: 'zh-CN' }
  }
  for (const name of ['referenceImageSources', 'referenceImages', 'referenceAudios', 'referenceMediaList']) {
    const block = image.match(new RegExp('const ' + name + ' = computed[^]*?\\n}[)]'))?.[0]
    assert.ok(block, name)
    runInNewContext(block, ctx)
  }
  runInNewContext(image.match(/function getMediaForPromptTag\(text\)[^]*?\n}/)[0], ctx)
  assert.deepEqual([...runInNewContext('referenceImages.value', ctx)], ['pic.png'])
  assert.equal(ctx.getMediaForPromptTag('@音频2').url, 'two.wav')
  ctx.canvasStore.edgesByTarget.get('t').shift()
  assert.equal(ctx.getMediaForPromptTag('@音频1').url, 'two.wav')
})

test('菜单媒体行悬停打开无边框预览，移出和卸载均停止播放', () => {
  assert.ok(popup.includes('@mouseenter="') && popup.includes('@mouseleave="stopPreview"'))
  assert.ok(/<video[^>]+autoplay/.test(popup))
  assert.ok(/<audio[^>]+autoplay/.test(popup))
  assert.ok(/\.mention-hover-preview\s*\{[^}]*border:\s*0/.test(popup))
  assert.ok(/onBeforeUnmount\(\(\) => \{[^}]*stopPreview\(\)/.test(popup))
})

test('明确移除音频时保留操作前的引用顺序以同步编号', () => {
  const previous = [{ type: 'audio', url: 'one.mp3' }]
  const ctx = {
    referenceMediaList: { value: previous },
    props: { id: 'target' },
    canvasStore: {
      edges: [{ id: 'edge1', target: 'target' }],
      removeEdge(id) { this.edges = this.edges.filter(edge => edge.id !== id) },
      updateNodeData(id, data) { this.hasUpstream = data.hasUpstream }
    },
    syncPromptMentionsWithMedia({ previousMediaItems }) { assert.deepEqual([...previousMediaItems], previous) }
  }
  const block = image.match(/function removeReferenceAudio\(edgeId\)[^]*?\n}/)?.[0]
  assert.ok(block)
  runInNewContext(block, ctx)
  ctx.removeReferenceAudio('edge1')
  assert.equal(ctx.canvasStore.edges.length, 0)
  assert.equal(ctx.canvasStore.hasUpstream, false)
})

test('菜单紧贴光标，按实际宽高避让屏幕边缘，不预留左侧预览空间', () => {
  const block = popup.match(/function positionAtCaret\(\)[^]*?\n}/)?.[0]
  assert.ok(block)
  const rect = { left: 47, top: 436, bottom: 453, height: 17 }
  const menu = { offsetHeight: 110, offsetWidth: 320 }
  const ctx = {
    popupRef: { value: menu }, caretPosition: { value: null },
    window: { innerWidth: 700, innerHeight: 610 },
    document: { getSelection: () => ({ rangeCount: 1, getRangeAt: () => ({ getBoundingClientRect: () => rect }) }) }
  }
  runInNewContext(block, ctx)
  ctx.positionAtCaret()
  assert.equal(ctx.caretPosition.value.left, 47)
  assert.equal(ctx.caretPosition.value.top, 459)
  menu.offsetHeight = 190
  ctx.positionAtCaret()
  assert.equal(ctx.caretPosition.value.top + menu.offsetHeight, rect.top - 6)
  rect.left = 690
  ctx.positionAtCaret()
  assert.equal(ctx.caretPosition.value.left + menu.offsetWidth, 692)
})
