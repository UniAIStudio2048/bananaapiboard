import { h } from 'vue'
import { BezierEdge, SmoothStepEdge, getBezierPath, getSmoothStepPath } from '@vue-flow/core'

// 仍由 Vue Flow 的 EdgeWrapper 负责选择、悬停和键盘操作。
// 总览的普通连线只生成路径和热区，避免为每条边再创建两层组件。
export function overviewEdge(props) {
  const smooth = props.type === 'smoothstep'
  if (props.label) return h(smooth ? SmoothStepEdge : BezierEdge, props)

  const [d] = smooth ? getSmoothStepPath(props) : getBezierPath(props)
  const paths = [h('path', {
    id: props.id, class: 'vue-flow__edge-path', d, style: props.style,
    'marker-start': props.markerStart, 'marker-end': props.markerEnd
  })]
  const width = props.interactionWidth ?? 20
  if (width) paths.push(h('path', {
    class: 'vue-flow__edge-interaction', d, fill: 'none',
    'stroke-width': width, 'stroke-opacity': 0
  }))
  return paths
}
overviewEdge.inheritAttrs = false

// Vue Flow 未配置 marker 时仍传入空的 url 引用。
function hasMarker(value) {
  return value && value !== "url('#')"
}

export function createBatchedEdge(enabled) {
  function edge(props) {
    const width = props.interactionWidth ?? 20
    if (!width || props.selected || props.animated || props.label || hasMarker(props.markerStart) ||
        hasMarker(props.markerEnd) || Object.keys(props.style || {}).length || !enabled(props.id)) {
      return overviewEdge(props)
    }

    const [d] = props.type === 'smoothstep' ? getSmoothStepPath(props) : getBezierPath(props)
    return [h('path', {
      id: props.id, 'data-batch-edge': props.id, d, fill: 'none',
      class: 'vue-flow__edge-path vue-flow__edge-interaction',
      'stroke-width': width, style: { strokeWidth: width, stroke: 'transparent' }
    })]
  }
  edge.inheritAttrs = false
  return edge
}
