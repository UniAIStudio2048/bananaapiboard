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
