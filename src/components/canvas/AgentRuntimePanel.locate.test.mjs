import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getOrganizationNodeSize } from '../../utils/canvasOrganization.js'

const source = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const board = source('./CanvasBoard.vue')
const body = board.slice(board.indexOf('async function focusCanvasNode('), board.indexOf('async function organizeCanvas('))

function harness(zoom, measured) {
  const node = { id: 'target', type: 'image', position: { x: 5200, y: -430 } }
  const store = { nodes: [node], updateViewport(viewport) { this.viewport = viewport } }
  const focus = new Function('canvasStore', 'canvasBoardSize', 'findNode', 'getOrganizationNodeSize',
    'getViewport', 'clampCanvasZoom', 'setCenter', 'markViewportMoving', body + '\nreturn focusCanvasNode')(
    store, { value: { width: 1358, height: 882 } }, () => measured && { ...node, dimensions: measured },
    getOrganizationNodeSize, () => ({ zoom }), z => Math.min(5, Math.max(0.1, z)),
    (x, y, options) => { store.directory = { x, y, ...options } }, () => {})
  return { focus, store, node }
}

test('助手定位从远景放大并按实测竖图尺寸居中，扣除当前面板宽度', async () => {
  for (const panelWidth of [416, 660]) {
    const { focus, store, node } = harness(0.1, { width: 380, height: 584 })
    await focus(node.id, { agentPanelWidth: panelWidth })
    const { x, y, zoom } = store.viewport
    assert.ok(zoom >= 1 && zoom * 584 <= 882 - 120)
    assert.equal(x + (node.position.x + 190) * zoom, (1358 - panelWidth) / 2)
    assert.equal(y + (node.position.y + 292) * zoom, 441)
  }
})

test('未挂载的节点用默认尺寸；已删除节点、普通目录定位不触发助手视口', async () => {
  const { focus, store, node } = harness(0.3)
  assert.equal(await focus('missing', { agentPanelWidth: 416 }), false)
  await focus(node.id)
  assert.equal(store.directory.zoom, 0.3)
  assert.equal(store.viewport, undefined)
  await focus(node.id, { agentPanelWidth: 0 })
  assert.ok(store.viewport.zoom >= 1)
  assert.equal(store.viewport.x + (node.position.x + 190) * store.viewport.zoom, 679)
})

test('助手与目录分别定位，图片内使用独立的定位和引用 SVG 按钮', () => {
  const view = source('../../views/Canvas.vue')
  assert.match(view, /<AgentRuntimePanel[^>]+@locate="handleAgentLocate"/)
  assert.match(view, /@locate="handleDirectoryLocate"/)
  const panel = source('./AgentRuntimePanel.vue')
  for (const label of ['定位到画布', '再次引用']) {
    assert.match(panel, new RegExp('<button[^>]*aria-label="' + label + '"[^>]*>\\s*<svg'))
  }
})
