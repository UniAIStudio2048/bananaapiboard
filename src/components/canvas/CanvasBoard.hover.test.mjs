import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const board = readFileSync(new URL('./CanvasBoard.vue', import.meta.url), 'utf8')

test('总览切换保持命中高度，同节点重入和旧节点离开不会卸载当前编辑器', () => {
  const body = board.slice(board.indexOf('let hoverTimer'), board.indexOf('const miniMapViewportBounds'))
  const hovered = { value: null }
  let timer, frame, inside = true, height
  const el = {
    matches: () => inside,
    querySelector: () => ({ offsetHeight: 300 }),
    style: { setProperty: (_, v) => { height = v }, removeProperty: () => { height = null } }
  }
  const api = new Function('hoverCandidate', 'props', 'canvasVirtualization', 'setTimeout', 'clearTimeout',
    'requestAnimationFrame', 'cancelAnimationFrame', body + '\nreturn { prepareNodeEditor, leaveNodeEditor }')(
    hovered, {}, { overviewZoom: { value: 0.415 } }, fn => { timer = fn }, () => { timer = null },
    fn => { frame = fn }, () => { frame = null })
  const payload = { node: { id: 'a' }, event: { currentTarget: el } }
  api.prepareNodeEditor(payload)
  timer()
  assert.equal(height, '300px')
  api.leaveNodeEditor(payload)
  frame()
  api.prepareNodeEditor(payload)
  api.leaveNodeEditor({ node: { id: 'b' } })
  assert.equal(hovered.value, 'a')
  assert.equal(height, '300px')
  inside = false
  api.leaveNodeEditor(payload)
  frame()
  assert.equal(hovered.value, null)
  assert.equal(height, null)
  assert.match(board, /min-height: var\(--overview-hit-height/)
})

test('只在真实加号范围内让出提示框，磁吸扩展区不抢编辑', () => {
  const body = board.slice(board.indexOf('function coveredPort('), board.indexOf('function handleCanvasPointerMove('))
  const button = { matches: () => true, getBoundingClientRect: () => ({ left: 10, right: 46, top: 20, bottom: 56 }) }
  const hit = new Function('document', body + '\nreturn coveredPort')({ elementsFromPoint: () => [button] })
  assert.equal(hit(28, 38), button)
  assert.equal(hit(50, 38), undefined)
  assert.equal(hit(28, 18), undefined)
  assert.match(board, /clip-path: path\(evenodd/)
  assert.doesNotMatch(board, /\.port-overlap[^{}]*\{[^{}]*pointer-events: none/)
  assert.match(board, /is-connecting .*\.config-panel/)
})
