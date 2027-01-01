<script setup>
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { Image as ImageIcon, Video } from '@lucide/vue'
import { useNodeVisibility } from '@/composables/useNodeVisibility'
import { canvasDisplayUrl } from '@/utils/canvasMediaBudget'
import { getCanvasWebpThumbnailUrl, getOriginalImageUrl, toSameOriginUrl } from '@/utils/canvasThumbnail'
import PrivateCanvasImage from './PrivateCanvasImage.vue'
import { privateCanvasImagePath } from '@/utils/privateCanvasImage'
import { getTenantId } from '@/config/tenant'
import { loadOverviewImage } from './loadOverviewImage.js'
import { getOverviewLayout } from './mediaOverviewLayout.js'

const props = defineProps({ data: Object, type: String, zoom: Number })
const root = ref(null)
const stableZoom = inject('canvasStableZoom', null)
const firstZoom = props.zoom
const { isVisible } = useNodeVisibility(root)
const video = computed(() => props.type.includes('video'))
const width = computed(() => Number(props.data.width) || (video.value ? 420 : 380))
const height = computed(() => Number(props.data.height) || (video.value ? 280 : 320))
const source = computed(() => {
  const d = props.data
  if (!video.value && d.nodeRole === 'source' && d.sourceImages?.[0]) return d.sourceImages[0]
  const out = d.output || {}
  const url = video.value
    ? out.cover_url || out.coverUrl || out.thumbnailUrl || out.thumbnail_url || out.thumbnail || d.cover_url || d.thumbnailUrl
    : out.urls?.[0] || out.url || d.sourceImages?.[0]
  return typeof url === 'string' ? url : ''
})
const preview = computed(() => {
  const url = source.value
  if (!url) return ''
  // fitView 前默认缩放为 1，不能据此为整张图请求高清缩略图。
  const stable = stableZoom?.value
  const zoom = stable && stable <= 0.85 ? stable : firstZoom
  const pixels = width.value * zoom * (window.devicePixelRatio || 1)
  const size = pixels <= 96 ? 96 : pixels <= 192 ? 192 : pixels <= 384 ? 384 : pixels <= 768 ? 768 : 1280
  const small = canvasDisplayUrl(url, size)
  return small !== url ? small : getCanvasWebpThumbnailUrl(toSameOriginUrl(url), size)
})
const loadedSource = ref('')
const previewLayout = computed(() => getOverviewLayout(props.data, video.value, source.value, loadedSource.value))
const image = ref(null)
let stopLoading
watch([image, preview, source], ([el, url, src], [previous, , previousSrc]) => {
  if (el !== previous || src !== previousSrc) loadedSource.value = ''
  stopLoading?.(el === previous && src === previousSrc && el?.naturalWidth > 0)
  stopLoading = el && url ? loadOverviewImage(el, url, getOriginalImageUrl) : null
}, { flush: 'post' })
onBeforeUnmount(() => stopLoading?.())
</script>

<template>
  <div ref="root" class="media-overview" :class="{ 'is-placeholder': !preview }" :data-image-node="video ? null : ''"
    :data-layout="previewLayout?.type" :style="{ width: width + 'px', height: previewLayout ? 'auto' : height + 'px' }">
    <Handle id="input" type="target" :position="Position.Left" class="node-handle node-handle-hidden" />
    <PrivateCanvasImage v-if="isVisible && privateCanvasImagePath(source, getTenantId())"
      :src="source" :alt="data.title || ''" :style="{ aspectRatio: previewLayout?.aspectRatio }"
      @load="loadedSource = source" />
    <img v-else-if="isVisible && preview" ref="image" :alt="data.title || ''" decoding="async"
      :style="{ aspectRatio: previewLayout?.aspectRatio }"
      @load="loadedSource = source" />
    <component v-else-if="!preview" :is="video ? Video : ImageIcon" :size="56" aria-hidden="true" />
    <Handle id="output" type="source" :position="Position.Right" class="node-handle node-handle-hidden" />
  </div>
</template>

<style scoped>
.media-overview {
  position: relative;
  display: grid;
  place-items: center;
  color: var(--canvas-text-secondary, #999);
  border-radius: 14px;
}
.media-overview.is-placeholder {
  border: 1px solid var(--canvas-border, #777);
  background: var(--canvas-bg-secondary, #1a1a1a);
}
.media-overview img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: inherit;
  pointer-events: none;
}
/* 标题行留在卡片外，避免悬停时将标题高度重复计入 --overview-hit-height。 */
.media-overview[data-layout] {
  grid-template-columns: 100%;
  margin-top: calc(13px * 1.5 + 16px);
}
/* 对齐 ImageNode 的 .node-content 和图片选中边框。 */
.media-overview[data-layout="single"] {
  padding: 16px;
  min-height: 240px;
}
.media-overview[data-layout] img {
  position: static;
  height: auto;
}
.media-overview[data-layout="source"] img,
.media-overview[data-layout="single"] img {
  border: 2px solid transparent;
}
.node-handle-hidden {
  opacity: 0;
  pointer-events: none;
  top: 50%;
  transform: translateY(-50%);
}
.node-handle-hidden.target { left: -34px; }
.node-handle-hidden.source { right: -34px; }
</style>
