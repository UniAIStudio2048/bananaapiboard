import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { sameResult, switchNodeResult } from '../../stores/canvas/nodeResultHistory.js'

const source = readFileSync(new URL('./NodeResultHistory.vue', import.meta.url), 'utf8')

test('节点历史入口随卡片悬停或键盘聚焦显示，选中节点不会常显', () => {
  const css = source.split('<style scoped>')[1]
  assert.match(css, /\.history-trigger\s*\{[^}]*opacity: 0;[^}]*pointer-events: none;/)
  assert.match(css, /\.node-wrapper:hover \.history-trigger,/)
  assert.match(css, /\.text-node-card-wrapper:hover \.history-trigger,/)
  assert.match(css, /\.history-trigger:focus-visible\s*\{[^}]*opacity: 1;/)
  assert.doesNotMatch(css, /\.selected \.history-trigger|\.history-trigger\[aria-expanded/)
  const image = readFileSync(new URL('./nodes/ImageNode.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(image, /:deep\(\.history-trigger\)\s*\{[^}]*(opacity: 1|pointer-events: auto)/)
})

test('历史列表紧贴节点右上角，靠近窗口边缘时仍可见', () => {
  const start = source.indexOf('function positionHistory(')
  assert.ok(start >= 0)
  const position = runInNewContext(source.slice(start, source.indexOf('\n}', start) + 2) + '\npositionHistory', {
    window: { innerWidth: 900, innerHeight: 600 }
  })
  const panel = { offsetWidth: 240, offsetHeight: 100, style: {} }
  position({ right: 400, top: 100 }, panel)
  assert.deepEqual(panel.style, { left: '408px', top: '100px' })
  position({ right: 820, top: 560 }, panel)
  assert.deepEqual(panel.style, { left: '652px', top: '492px' })
})

test('点击历史项直接切换当前结果并同步下游，可连续切换', () => {
  assert.doesNotMatch(source, /showModal|恢复此版本/)
  assert.match(source, /@click="restore\(version\)"/)
  const start = source.indexOf('function restore(')
  const node = { id: 'a', type: 'text-input', data: {} }
  const saved = []
  const propagated = []
  const store = {
    nodes: [node, { id: 'b', data: {} }], edges: [{ source: 'a', target: 'b' }],
    updateNodeData: (_, patch) => Object.assign(node.data, patch),
    propagateData: () => propagated.push(node.data.llmResponse)
  }
  const versions = ['第一版', '第二版'].map(content => ({ output: { type: 'text', content } }))
  const restore = runInNewContext(source.slice(start, source.indexOf('\n}', start) + 2) + '\nrestore', {
    props: node, store, busy: { value: false }, trigger: { value: null },
    current: { get value() { return node.data.output } }, versions: { value: versions }, sameResult, switchNodeResult,
    persistNodeResult: () => saved.push(node.data.output.content)
  })
  for (const version of [...versions, versions[0]]) restore(version)
  assert.deepEqual(propagated, ['第一版', '第二版', '第一版'])
  assert.deepEqual(saved, propagated)
})

test('切换立即保存会话并提交对应工作流，首次建草稿时连续切换只创建一次', async () => {
  const canvas = readFileSync(new URL('../../views/Canvas.vue', import.meta.url), 'utf8')
  const start = canvas.indexOf('const historyDraftSaves =')
  assert.ok(start >= 0)
  const tab = { id: 'a' }
  const writes = []
  const persist = runInNewContext(canvas.slice(start, canvas.indexOf("provide('persistNodeResult'", start)) + '\npersistNodeResult', {
    canvasStore: { getCurrentTab: () => tab },
    nextTick: async () => {},
    saveCurrentWorkflowSession: () => writes.push('session'),
    collaborationWriter: { flush: async id => { writes.push(id); return { ok: true } } },
    autoSaveWorkflow: async () => {
      writes.push('draft')
      await new Promise(resolve => setImmediate(resolve))
      tab.workflowId = 42
    }
  })
  await Promise.all([persist(), persist()])
  assert.equal(writes.filter(item => item === 'draft').length, 1)
  assert.ok(writes.includes(42))
  writes.length = 0
  await persist()
  assert.deepEqual(writes, ['session', 42])
})

test('视频历史逐个尝试本版本封面，失败后显示视频首帧，不串用当前封面', () => {
  const start = source.indexOf('function videoPoster(')
  assert.ok(start >= 0)
  const failed = new Set()
  const version = { output: { url: '/old.mp4', thumbnail: '/bad.jpg' }, fields: { thumbnail_url: '/old.jpg' } }
  const props = { data: { output: { url: '/new.mp4', cover_url: '/new.jpg' } } }
  const poster = runInNewContext(source.slice(start, source.indexOf('\n}', start) + 2) + '\nvideoPoster', {
    props, failedPosters: { value: failed }, toSameOriginUrl: url => url, getVideoPosterUrl: url => url + '.jpg'
  })
  assert.equal(poster(version), '/bad.jpg')
  failed.add('/bad.jpg')
  assert.equal(poster(version), '/old.jpg')
  failed.add('/old.jpg')
  assert.equal(poster(version), '/old.mp4.jpg')
  failed.add('/old.mp4.jpg')
  assert.equal(poster(version), undefined)
  assert.equal(poster({ output: { url: '/new.mp4' } }), '/new.jpg')
  assert.match(source, /<video[^>]+toSameOriginUrl\(version.output.url\)[^>]+muted[^>]+playsinline/)
})
