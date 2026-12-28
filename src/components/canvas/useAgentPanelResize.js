import { computed, ref } from 'vue'

export function useAgentPanelResize(viewportWidth) {
  const preferredWidth = ref(416)
  // 手机横向空间不足时，保留原有的窄屏布局。
  const maxWidth = computed(() => viewportWidth.value < 540
    ? Math.min(416, viewportWidth.value)
    : Math.floor(viewportWidth.value * 2 / 3))
  const minWidth = computed(() => viewportWidth.value < 540 ? maxWidth.value : 360)
  const clamp = width => Math.min(maxWidth.value, Math.max(minWidth.value, Math.round(width)))
  const panelWidth = computed(() => clamp(preferredWidth.value))
  let anchor

  function setWidth(width) {
    preferredWidth.value = clamp(width)
  }

  function startResize(event) {
    if (!event.isPrimary || event.button !== 0) return
    anchor = event.clientX + panelWidth.value
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function resize(event) {
    // 松手或取消时浏览器自动释放捕获，无需监听整个画布。
    if (event.isPrimary && event.currentTarget.hasPointerCapture(event.pointerId)) {
      setWidth(anchor - event.clientX)
    }
  }

  return { panelWidth, minWidth, maxWidth, startResize, resize, setWidth }
}
