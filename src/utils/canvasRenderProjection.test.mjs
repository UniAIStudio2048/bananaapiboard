import assert from 'node:assert/strict'
import {
  getCanvasNodeBounds,
  getCanvasViewportBounds,
  projectCanvasRenderState
} from './canvasRenderProjection.js'

const containerRect = { width: 1000, height: 800 }
const viewport = { x: 0, y: 0, zoom: 1 }

function node(id, x, y, type = 'image', data = {}) {
  return { id, type, position: { x, y }, width: 100, height: 80, data }
}

assert.deepEqual(
  getCanvasNodeBounds(node('a', 10, 20)),
  { left: 10, top: 20, right: 110, bottom: 100, width: 100, height: 80 }
)

assert.deepEqual(
  getCanvasViewportBounds({ viewport, containerRect, bufferRatio: 1 }),
  { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 }
)

{
  const nodes = [node('a', 0, 0)]
  const edges = [{ id: 'e-a', source: 'a', target: 'a' }]
  const result = projectCanvasRenderState({
    nodes,
    edges,
    viewport,
    containerRect,
    threshold: 220
  })
  assert.equal(result.enabled, false)
  assert.equal(result.nodes, nodes, 'normal-size projections must return the original node array so Vue Flow keeps selection state')
  assert.equal(result.edges, edges, 'normal-size projections must return the original edge array so Vue Flow keeps selection state')
  assert.deepEqual(result.nodes, nodes)
  assert.deepEqual(result.edges, edges)
}

{
  const nodes = [
    node('visible', 100, 100),
    node('far', 5000, 5000),
    node('selected-far', 6000, 6000),
    node('group-visible', 80, 80, 'group', { width: 300, height: 300 }),
    node('child-in-group', 120, 120, 'image', { groupId: 'group-visible' })
  ]
  const edges = [
    { id: 'e-visible', source: 'visible', target: 'child-in-group' },
    { id: 'e-far', source: 'far', target: 'selected-far' }
  ]
  const result = projectCanvasRenderState({
    nodes,
    edges,
    viewport,
    containerRect,
    selectedIds: new Set(['selected-far']),
    activeIds: new Set(),
    performanceMode: 'minimal',
    threshold: 3,
    bufferRatio: 1
  })
  assert.equal(result.enabled, true)
  assert.deepEqual(result.nodeIds.sort(), ['child-in-group', 'group-visible', 'selected-far', 'visible'].sort())
  assert.deepEqual(result.edgeIds.sort(), ['e-visible'].sort())
  assert.equal(result.minimapItems.length, nodes.length)
  assert.equal(
    result.minimapItems.find(item => item.id === 'child-in-group')?.groupId,
    'group-visible',
    'minimap projections must preserve group membership for grouped-node styling'
  )
}

{
  const nodes = [node('a', 0, 0), node('b', 5000, 5000)]
  const result = projectCanvasRenderState({
    nodes,
    edges: [{ id: 'e-hidden', source: 'a', target: 'b' }],
    viewport,
    containerRect,
    selectedIds: new Set(),
    activeIds: new Set(),
    performanceMode: 'minimal',
    threshold: 1,
    bufferRatio: 1
  })
  assert.deepEqual(result.nodeIds, ['a'])
  assert.deepEqual(result.edgeIds, [])
}

{
  const nodes = Array.from({ length: 1000 }, (_, index) => node(`n-${index}`, index * 500, 0))
  const result = projectCanvasRenderState({
    nodes,
    edges: [],
    viewport,
    containerRect,
    selectedIds: new Set(),
    activeIds: new Set(['n-999']),
    performanceMode: 'minimal',
    threshold: 200,
    bufferRatio: 1
  })
  assert.equal(result.enabled, true)
  assert.ok(result.nodes.length < 20, `projection should bound rendered nodes, got ${result.nodes.length}`)
  assert.ok(result.nodeIds.includes('n-999'), 'active nodes should stay mounted even outside the viewport')
  assert.equal(result.minimapItems.length, 1000)
}

{
  const nodes = [node('dragged', 10000, 10000), node('visible', 100, 100)]
  const result = projectCanvasRenderState({
    nodes,
    edges: [],
    viewport,
    containerRect,
    selectedIds: new Set(),
    activeIds: new Set(['dragged']),
    positionOverrides: new Map([['dragged', { x: 120, y: 140 }]]),
    threshold: 1,
    bufferRatio: 1
  })
  assert.deepEqual(
    result.nodes.find(item => item.id === 'dragged')?.position,
    { x: 120, y: 140 },
    'a projected node must keep Vue Flow\'s live drag position when the store still has its old position'
  )
}


// 低缩放裁剪不能卸载还在排队、提取视频帧或者选中的节点。
{
  const nodes = [
    node('near', 10500, 0), node('far', 12100, 0),
    node('queue', 13000, 0, 'video', { status: 'queued' }),
    node('frame', 14000, 0, 'image', { needsFrameExtraction: true }),
    node('selected', 15000, 0)
  ]
  const edges = [{ id: 'far-edge', source: 'far', target: 'near' }]
  const result = projectCanvasRenderState({
    nodes, edges, viewport: { ...viewport, zoom: 0.1 }, containerRect,
    threshold: 0, bufferRatio: 1.06, selectedIds: new Set(['selected'])
  })
  assert.deepEqual(result.nodeIds, ['near', 'queue', 'frame', 'selected'])
  assert.deepEqual(result.edgeIds, [])
  assert.equal(result.minimapItems.length, nodes.length)
  assert.equal(edges.length, 1)
}

console.log('canvasRenderProjection tests passed')
