import { getCanvasNodeBounds } from './canvasRenderProjection.js'

// All coordinates are in flow units. Leave room for handles on the sides,
// and for the title/toolbar above and prompt panel below each card.
export function placeVideoText(video, nodes, zoom = 1) {
  const { width, height } = getCanvasNodeBounds({ type: 'text-input' })
  const side = Math.max(120, 64 / zoom)
  // The new node has no measured dimensions yet. Its title adds 56 units
  // to the stored card height, and the open prompt panel takes another 302.
  const vertical = 56 + 302 + Math.max(48, 32 / zoom)
  const x = video.position.x - width - side
  const y = video.position.y
  const column = nodes.map(getCanvasNodeBounds)
    .filter(b => b.left < x + width + side && b.right > x - side)
    .sort((a, b) => a.top - b.top)

  // Walk both ways through overlapping exclusion intervals, without a retry cap.
  let above = y
  let below = y
  for (const b of column) {
    if (below + height + vertical > b.top && below < b.bottom + vertical) below = b.bottom + vertical
  }
  for (const b of column.reverse()) {
    if (above + height + vertical > b.top && above < b.bottom + vertical) above = b.top - height - vertical
  }
  return { x, y: below - y <= y - above ? below : above }
}
