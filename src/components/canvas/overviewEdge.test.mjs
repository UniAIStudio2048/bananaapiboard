import test from 'node:test'
import assert from 'node:assert/strict'
import { getBezierPath, getSmoothStepPath, Position, BezierEdge } from '@vue-flow/core'
import { overviewEdge } from './overviewEdge.js'

const edge = {
  id: 'a', sourceX: 4, sourceY: 7, targetX: 100, targetY: 300,
  sourcePosition: Position.Right, targetPosition: Position.Left,
  style: { opacity: 0 }, interactionWidth: 32, markerEnd: 'url(#end)',
  sourceNode: { data: { big: true } }, targetNode: {}, events: {}
}

test('总览沿用 Vue Flow 几何和点选热区，不向 SVG 透传节点对象', () => {
  for (const [type, getPath] of [['bezier', getBezierPath], ['smoothstep', getSmoothStepPath]]) {
    const [path, hit] = overviewEdge({ ...edge, type })
    assert.equal(path.props.d, getPath(edge)[0])
    assert.equal(path.props.id, edge.id)
    assert.equal(hit.props.d, path.props.d)
    assert.equal(hit.props['stroke-width'], 32)
    assert.equal(path.props['marker-end'], edge.markerEnd)
    assert.equal(path.props.style.opacity, 0)
    assert.ok(!('sourceNode' in path.props))
    assert.ok(!('events' in path.props))
  }
})
test('带文字的边沿用原组件，禁用交互的边不增加热区', () => {
  assert.equal(overviewEdge({ ...edge, label: 'a' }).type, BezierEdge)
  assert.equal(overviewEdge({ ...edge, interactionWidth: 0 }).length, 1)
})

test('Canvas 批绘只接管普通边，保留几何热区及选中、带标记、带文字连线', async () => {
  const { createBatchedEdge } = await import('./overviewEdge.js')
  const draw = createBatchedEdge(() => true)
  const plain = { ...edge, style: {}, markerEnd: undefined }
  const paths = draw(plain)
  assert.equal(paths.length, 1)
  assert.equal(paths[0].props.d, getBezierPath(plain)[0])
  assert.equal(paths[0].props['stroke-width'], 32)
  assert.equal(paths[0].props['data-batch-edge'], 'a')
  assert.equal(draw({ ...plain, selected: true }).length, 2)
  assert.equal(draw(edge).length, 2)
  assert.equal(draw({ ...plain, label: 'a' }).type, BezierEdge)
  assert.equal(createBatchedEdge(() => false)(plain).length, 2)
})
