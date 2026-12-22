import test from 'node:test'
import assert from 'node:assert/strict'
import { overviewLevel, sampleProjection } from './canvasPan.js'
import { readFileSync } from 'node:fs'

test('高密度画布缩放分档有回差，近景仍使用编辑节点', () => {
  assert.ok(overviewLevel(0.5, 0))
  assert.ok(overviewLevel(0.82, 0.7))
  assert.equal(overviewLevel(0.87, 0.82), 0)
  assert.equal(overviewLevel(0.82, 0), 0)
  assert.ok(overviewLevel(0.75, 0))
})
test('短距离平移复用投影，快速平移沿运动方向提前覆盖，反向、缩放和切图立即纠正', () => {
  const size = { width: 1000, height: 600 }
  const take = (prev, x, time, zoom = 0.5, tab = 'a') =>
    sampleProjection(prev, { x, y: 0, zoom }, size, time, tab)
  const a = take(null, 0, 0)
  assert.equal(take(a, 80, 20), a)
  const b = take(a, -150, 100)
  assert.ok(b.x < -150 && b.x >= -230)
  assert.ok(take(a, -150, 900).x > b.x)
  assert.ok(take(b, 0, 200).x > 0)
  assert.equal(take(b, -150, 210, 0.9).x, -150)
  assert.equal(take(b, -150, 220, 0.5, 'b').x, -150)
  assert.equal(take(a, 5000, 20).x, 5000)
})
test('挂载不测量原图，平移不强制替换已有预览', () => {
  for (const name of ['ImageNode', 'VideoNode']) {
    const src = readFileSync(new URL('../components/canvas/nodes/' + name + '.vue', import.meta.url), 'utf8')
    assert.doesNotMatch(src, /preferLowQuality: isCanvasMediaMoving/)
    assert.doesNotMatch(src, /loadImageNaturalSize\(target\)/)
  }
})

test('连线吸附只遍历已投影节点，跳过缺失坐标的旧节点，提交前记录可独立撤销的历史', () => {
  const source = readFileSync(new URL('../components/canvas/CanvasBoard.vue', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('function getSnapHandlePosition('), source.indexOf('// 监听 store 中的拖拽状态变化'))
  const resolve = new Function('findNode', 'getHandlePosition', body + '\nreturn getSnapHandlePosition')
  const snap = resolve(() => undefined, () => assert.fail('不应读取未挂载节点的坐标'))
  assert.equal(snap('missing', 'input'), null)
  const hit = resolve(() => ({
    computedPosition: { x: 10, y: 20 },
    handleBounds: { target: [{ x: 1, y: 2, width: 10, height: 10 }] }
  }))
  assert.deepEqual(hit('visible', 'input'), { x: 16, y: 27 })
  assert.match(source, /nodes: renderedFlowNodes\.value,\s+getHandlePosition: getSnapHandlePosition/)
  assert.match(source, /canvasStore\.saveHistory\(\{ force: true \}\)\s+const connected = canvasStore\.endDragConnection/)
})

test('加号按下到拖动阈值之间，即使移出悬停区域也保留源节点编辑器', () => {
  const source = readFileSync(new URL('../components/canvas/CanvasBoard.vue', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('function holdConnectionEditor('), source.indexOf('const renderProjectionActiveIds ='))
  const listeners = new Map()
  const win = { addEventListener: (k, fn) => listeners.set(k, fn), removeEventListener: k => listeners.delete(k) }
  const pressed = { value: null }
  const hold = new Function('window', 'pressedEditorId', body + '\nreturn holdConnectionEditor')(win, pressed)
  const target = { closest: query => query === '.node-add-btn' ? {} : { dataset: { id: 'node' } } }
  hold({ button: 1, target })
  assert.equal(pressed.value, null)
  for (const release of ['mouseup', 'blur']) {
    hold({ button: 0, target })
    assert.equal(pressed.value, 'node')
    listeners.get(release)()
    assert.equal(pressed.value, null)
    assert.equal(listeners.size, 0)
  }
  assert.match(source, /@mousedown\.capture="holdConnectionEditor"/)
  assert.match(source, /ids\.add\(pressedEditorId\.value\)/)
})

test('总览下临近的端口不抢走直接指向的卡片，空白区域和编组内仍可吸附', async () => {
  const { resolveOverviewSnap } = await import('./canvasPan.js')
  const snap = { nodeId: 'near' }
  assert.equal(resolveOverviewSnap(snap, { id: 'direct' }, 'source'), null)
  assert.equal(resolveOverviewSnap(snap, { id: 'near' }, 'source'), snap)
  assert.equal(resolveOverviewSnap(snap, null, 'source'), snap)
  assert.equal(resolveOverviewSnap(snap, { id: 'source' }, 'source'), snap)
  assert.equal(resolveOverviewSnap(snap, { id: 'group', type: 'group' }, 'source'), snap)
})
