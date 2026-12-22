<script setup>
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({ viewport: Object, size: Object })
const emit = defineEmits(['ready'])
const layer = ref(null)
let context, observer, frame

// 与节点共享 Vue Flow 的变换，平移时复用位图。只读 SVG 热区，几何始终以 Vue Flow 为准。
function paint() {
  frame = null
  const canvas = layer.value
  const { width, height } = props.size
  if (!context || !width || !height) return
  const { x, y, zoom } = props.viewport
  const w = width * 1.4
  const h = height * 1.4
  const dx = x + width * 0.2
  const dy = y + height * 0.2
  const ratio = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(8000000 / (w * h)))
  if (canvas.width !== Math.ceil(w * ratio)) canvas.width = Math.ceil(w * ratio)
  if (canvas.height !== Math.ceil(h * ratio)) canvas.height = Math.ceil(h * ratio)
  Object.assign(canvas.style, {
    left: -dx / zoom + 'px', top: -dy / zoom + 'px',
    width: w / zoom + 'px', height: h / zoom + 'px'
  })
  context.resetTransform()
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.setTransform(ratio * zoom, 0, 0, ratio * zoom, ratio * dx, ratio * dy)
  context.strokeStyle = getComputedStyle(canvas).getPropertyValue('--canvas-edge-default').trim() || '#5a5a5a'
  context.lineWidth = 2
  const paths = new Path2D()
  for (const el of canvas.parentElement.querySelectorAll('[data-batch-edge]')) {
    paths.addPath(new Path2D(el.getAttribute('d')))
  }
  context.stroke(paths)
}

function schedulePaint() {
  if (context && !frame) frame = requestAnimationFrame(paint)
}

watch(() => [props.viewport, props.size], schedulePaint, { flush: 'post' })
onMounted(() => {
  if (typeof Path2D === 'undefined' || !Path2D.prototype.addPath) return
  context = layer.value.getContext('2d')
  if (!context) return
  observer = new MutationObserver(records => {
    if (records.some(({ target }) => target === document.documentElement ||
        target === layer.value.parentElement || target.closest('.vue-flow__edges'))) schedulePaint()
  })
  observer.observe(layer.value.parentElement, {
    childList: true, subtree: true, attributeFilter: ['d', 'data-batch-edge']
  })
  observer.observe(document.documentElement, { attributeFilter: ['class', 'data-theme'] })
  emit('ready', true)
  schedulePaint()
})
onBeforeUnmount(() => {
  observer?.disconnect()
  cancelAnimationFrame(frame)
  emit('ready', false)
})
</script>

<template>
  <canvas ref="layer" class="overview-edges" aria-hidden="true"
    @contextlost="emit('ready', false)" @contextrestored="emit('ready', true)" />
</template>

<style scoped>
.overview-edges {
  position: absolute;
  pointer-events: none;
  z-index: -1;
}
</style>
