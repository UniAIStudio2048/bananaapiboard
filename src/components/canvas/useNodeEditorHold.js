import { inject, watch } from 'vue'

// 弹层经 Teleport 移入 body，鼠标离开节点不应卸载仍在交互的编辑器。
export function useNodeEditorHold(id, active) {
  const holds = inject('canvasEditorHolds', null)
  if (!holds) return
  const key = Symbol()
  watch(active, (value, _, cleanup) => {
    if (!value) return
    holds.set(key, id)
    cleanup(() => holds.delete(key))
  }, { immediate: true, flush: 'sync' })
}
