<script setup>
/**
 * 画布节点图片：消除 LOD 档位切换时的闪烁
 *
 * 问题：当 zoom 跨档（如 768 → 1280）时，<img :src> 变化会触发浏览器
 *      重新解码图片，期间元素短暂空白，视觉上闪一下。
 *      onload 只表示下载完成，并不代表 decode 完成 ——
 *      即使图片已在 HTTP 缓存里（"第二次访问也闪"），<img> src 切换
 *      仍会触发新一轮 decode。
 *
 * 方案：用 img.decode() API（替代 onload）确保解码完成后才切换 src。
 *      <img> 拿到 src 时浏览器内部已有 decoded raster，paint 零等待。
 *
 *      Web 标准做法（web.dev 推荐），现代浏览器支持广泛（Chrome 63+,
 *      Firefox 63+, Safari 14+），不支持时回退到 onload。
 *
 * 错误处理：
 *   - 预加载/decode 失败：仍切换 src，让 <img @error> 接管原图回退
 *   - 渲染时加载失败：autoFallback=true 时调 onCanvasImageError
 *
 * 透传：
 *   - inheritAttrs: false（避免 src 重复绑定）
 *   - 所有 attrs 透传到内部 <img>（class/loading/decoding/alt 等）
 */
import { canvasDisplayUrl, enqueueCanvasImage } from '@/utils/canvasMediaBudget'
import { selectLodWidth } from '@/utils/lodSelector'
import { ref, inject, watch, onBeforeUnmount } from 'vue'
import { onCanvasImageError } from '@/utils/canvasThumbnail'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  src: { type: String, default: '' },
  // 是否自动用 onCanvasImageError 回退到原图。
  // 父组件有自定义 @error 处理时（如 ImageNode.handleOutputImageError）应设为 false，
  // 避免自动回退后父组件又触发时间戳重试导致重复加载。
  autoFallback: { type: Boolean, default: true }
})

const emit = defineEmits(['error', 'load'])

const displaySrc = ref('')
const zoom = inject('canvasStableZoom', null)
let preloader = null
let release = null
let pendingToken = 0

function cleanupPreloader() {
  if (preloader) {
    preloader.onload = null
    preloader.onerror = null
    preloader.removeAttribute('src')
    preloader = null
  }
  release?.()
  release = null
}

watch(
  () => {
    // 已由调用端指定档位的预览保留原宽度，只补齐海外裸对象链接。
    if (!zoom || props.src?.includes('/cdn-cgi/image/')) return props.src
    return canvasDisplayUrl(props.src, selectLodWidth({
      zoom: zoom.value, devicePixelRatio: window.devicePixelRatio
    }))
  },
  (next) => {
    const token = ++pendingToken
    cleanupPreloader()
    if (!next) {
      displaySrc.value = ''
      return
    }
    if (next === displaySrc.value) return
    if (next.startsWith('blob:') || next.startsWith('data:')) {
      displaySrc.value = next
      return
    }

    release = enqueueCanvasImage(() => {
      preloader = new Image()
      preloader.src = next
      const commit = (ok) => {
        if (token !== pendingToken) return
        // 只通过最终 DOM 的 load 转发事件，避免父组件拿到没有尺寸的合成事件。
        displaySrc.value = next
        release?.()
        release = null
        if (!ok) cleanupPreloader()
      }
      if (typeof preloader.decode === 'function') {
        preloader.decode().then(() => commit(true)).catch(() => commit(false))
      } else {
        preloader.onload = () => commit(true)
        preloader.onerror = () => commit(false)
      }
    })
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  pendingToken++ // 让所有 in-flight decode promise 失效
  cleanupPreloader()
})

function handleError(event) {
  if (props.autoFallback) onCanvasImageError(event)
  emit('error', event)
}

function handleLoad(event) {
  if (event.target.getAttribute('src') === displaySrc.value && !release) cleanupPreloader()
  emit('load', event)
}
</script>

<template>
  <img
    v-if="displaySrc"
    v-bind="$attrs"
    :src="displaySrc"
    @load="handleLoad"
    @error="handleError"
  />
</template>
