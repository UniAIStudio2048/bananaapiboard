import { getCanvasNodeBounds } from './canvasRenderProjection.js'

const { width, height } = getCanvasNodeBounds({ type: 'text-input' })
const cardHeight = height + 56

export function isVideoTextVisible({ x, y }, view) {
  return x >= view.left && x + width <= view.right && y >= view.top && y + cardHeight <= view.bottom
}

// All coordinates are in flow units. Leave room for handles on the sides,
// and for the title/toolbar above and prompt panel below each card.
export function placeVideoText(video, nodes, zoom = 1, view, panelScale = 1) {
  // The prompt panel is up to 780 units wide and extends 302 below the card.
  const side = Math.max(120, 64 / zoom, (780 * panelScale - width) / 2 + 32 / zoom)
  // Narrow panels wrap their controls onto a second row.
  const panelHeight = view?.narrow ? 350 : 302
  const vertical = 56 + panelHeight * panelScale + Math.max(48, 32 / zoom)
  const x = video.position.x - width - side
  const y = video.position.y
  const blocks = nodes.map(getCanvasNodeBounds).map(b => ({
    left: b.left - width - side, right: b.right + side,
    top: b.top - height - vertical, bottom: b.bottom + vertical
  })).sort((a, b) => a.top - b.top)

  // Along one column the closest free point is at the desired height or
  // just outside a merged interval. Keep both ends for asymmetric viewports.
  function candidates(column, start, obstacles) {
    let above = start
    let below = start
    const hits = obstacles.filter(b => column > b.left && column < b.right)
    for (const b of hits) {
      if (below > b.top && below < b.bottom) below = b.bottom
    }
    for (const b of hits.reverse()) {
      if (above > b.top && above < b.bottom) above = b.top
    }
    return [below, above].sort((a, b) => Math.abs(a - y) - Math.abs(b - y))
      .map(row => ({ x: column, y: row }))
  }

  if (view && view.right - view.left >= width && view.bottom - view.top >= cardHeight) {
    const right = view.right - width
    const bottom = view.bottom - cardHeight
    const visible = blocks.filter(b => b.right > view.left && b.left < right && b.bottom > view.top && b.top < bottom)
    // Only crossing an obstacle boundary can open a new gap.
    const columns = new Set([Math.max(view.left, Math.min(x, right))])
    for (const b of visible) {
      if (b.left >= view.left) columns.add(b.left)
      if (b.right <= right) columns.add(b.right)
    }
    const start = Math.max(view.top, Math.min(y, bottom))
    for (const column of [...columns].sort((a, b) => Math.abs(a - x) - Math.abs(b - x))) {
      const free = candidates(column, start, visible).find(p => isVideoTextVisible(p, view))
      if (free) return free
    }
  }
  return candidates(x, y, blocks)[0]
}
