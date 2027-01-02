import test from 'node:test'
import assert from 'node:assert/strict'
import { placeVideoText, isVideoTextVisible } from './videoTextPlacement.js'
import { getCanvasNodeBounds } from './canvasRenderProjection.js'

const video = { type: 'video-input', position: { x: 575, y: 0 } }
const image = { type: 'image-input', position: { x: 0, y: 0 } }
const text = { type: 'text-input' }

test('390px 窄屏下展开面板换行后仍给图片标题留出 32px', () => {
  const view = { left: 900, right: 1347, top: -70, bottom: 820, narrow: true }
  const { y } = placeVideoText(video, [video, image], 0.63, view)
  const wrappedPanelBottom = y + 335.5 + 12 + 325.5
  assert.ok((image.position.y - wrappedPanelBottom) * 0.63 >= 32)
})

test('60% 缩放、图片与视频间隔 575，原列上下都不可见时优先使用其他可见空位', () => {
  const view = { left: -700, right: 1100, top: -80, bottom: 800 }
  const nodes = [image, video]
  const before = structuredClone(nodes)
  const p = placeVideoText(video, nodes, 0.6, view)
  assert.ok(isVideoTextVisible(p, view))
  assert.ok(p.x + 400 <= image.position.x - 120)
  assert.equal(p.y, 0)
  assert.deepEqual(nodes, before)
})

test('可见上方或下方、右侧唯一空位均可用，视口过窄时保留安全回退', () => {
  const nodes = [image, video]
  for (const zoom of [0.39, 0.54, 0.6, 1, 2]) {
    for (const view of [
      { left: -80, right: 1100, top: -820, bottom: 500 },
      { left: -80, right: 1100, top: -20, bottom: 1300 },
      { left: 0, right: 1900, top: 0, bottom: 400 }
    ]) {
      const p = placeVideoText(video, nodes, zoom, view)
      assert.ok(isVideoTextVisible(p, view))
      assert.ok(p.y < -650 || p.y > 700 || p.x > 1090)
    }
    const narrow = { left: 500, right: 850, top: 0, bottom: 400 }
    const p = placeVideoText(video, nodes, zoom, narrow)
    assert.equal(isVideoTextVisible(p, narrow), false)
    assert.ok(p.y < -650 || p.y > 700)
  }
})

test('文生视频默认在左侧同高创建文本，保留控制柄间距', () => {
  const p = placeVideoText(video, [video])
  assert.equal(p.y, 0)
  assert.ok(p.x + 400 <= video.position.x - 100)
})

test('密集画布重复创建只占用空位，保留固定缩放面板和原始坐标', () => {
  const zoom = 0.6
  const nodes = [video, image]
  const view = { left: -1800, right: 2400, top: -1300, bottom: 1400 }
  const original = structuredClone(nodes)
  let visible = 0
  for (let i = 0; i < 20; i++) {
    const position = placeVideoText(video, nodes, zoom, view, 1 / zoom)
    if (isVideoTextVisible(position, view)) visible++
    const a = getCanvasNodeBounds({ ...text, position })
    for (const b of nodes.map(getCanvasNodeBounds)) {
      const dx = Math.max(a.left - b.right, b.left - a.right)
      const dy = Math.max(a.top - b.bottom, b.top - a.bottom)
      assert.ok(dx >= 450 || dy >= 559)
    }
    nodes.push({ ...text, position })
  }
  assert.ok(visible > 0 && visible < 20)
  assert.deepEqual(nodes.slice(0, 2), original)
})

test('图片相距 575、缩放、实测尺寸及上下拥挤时避让标题和操作区，不移动已有节点', () => {
  for (const zoom of [0.5, 1, 2]) {
    const nodes = [video, image, { ...image, dimensions: { width: 850, height: 470 }, position: { x: -700, y: -620 } }]
    const before = structuredClone(nodes)
    for (let i = 0; i < 12; i++) {
      const position = placeVideoText(video, nodes, zoom)
      const a = getCanvasNodeBounds({ ...text, position })
      for (const b of nodes.map(getCanvasNodeBounds)) {
        assert.ok(a.right + 96 <= b.left || b.right + 96 <= a.left ||
          a.top >= b.bottom + 300 || a.bottom + 300 <= b.top)
      }
      nodes.push({ ...text, position })
    }
    assert.deepEqual(nodes.slice(0, 3), before)
  }
})

test('选中文本时，空卡标题和展开面板与下方图片至少相距 32 屏幕像素', () => {
  const below = { ...image, position: { x: 0, y: 460 } }
  for (const zoom of [0.5, 0.75, 1, 1.5, 2]) {
    const { y } = placeVideoText(video, [video, image, below], zoom)
    // Chromium: 335.5-unit titled card, 12-unit offset and 289.5-unit panel.
    const panelBottom = y + 335.5 + 12 + 289.5
    assert.ok((image.position.y - panelBottom) * zoom >= 32, String(zoom))
  }
})
