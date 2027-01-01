import test from 'node:test'
import assert from 'node:assert/strict'
import { placeVideoText } from './videoTextPlacement.js'
import { getCanvasNodeBounds } from './canvasRenderProjection.js'

const video = { type: 'video-input', position: { x: 575, y: 0 } }
const image = { type: 'image-input', position: { x: 0, y: 0 } }
const text = { type: 'text-input' }

test('文生视频默认在左侧同高创建文本，保留控制柄间距', () => {
  const p = placeVideoText(video, [video])
  assert.equal(p.y, 0)
  assert.ok(p.x + 400 <= video.position.x - 100)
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
