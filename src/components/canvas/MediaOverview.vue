<script setup>
import { computed, ref, watch } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { Image as ImageIcon, Video } from '@lucide/vue'
import { useNodeVisibility } from '@/composables/useNodeVisibility'
import { canvasDisplayUrl } from '@/utils/canvasMediaBudget'
import { getCanvasWebpThumbnailUrl, getOriginalImageUrl, toSameOriginUrl } from '@/utils/canvasThumbnail'
import { loadOverviewImage } from './loadOverviewImage.js'

const props = defineProps({ data: Object, type: String, zoom: Number })
const root = ref(null)
const { isVisible } = useNodeVisibility(root)
const video = computed(() => props.type.includes('video'))
const width = computed(() => Number(props.data.width) || (video.value ? 420 : 380))
const height = computed(() => Number(props.data.height) || (video.value ? 280 : 320))
const preview = computed(() => {
  const d = props.data
  const out = d.output || {}
  const url = video.value
    ? out.cover_url || out.coverUrl || out.thumbnailUrl || out.thumbnail_url || out.thumbnail || d.cover_url || d.thumbnailUrl
    : out.urls?.[0] || out.url || d.sourceImages?.[0]
  if (typeof url !== 'string' || !url) return ''
  const pixels = width.value * props.zoom * (window.devicePixelRatio || 1)
  const size = pixels <= 96 ? 96 : pixels <= 192 ? 192 : 384
  const small = canvasDisplayUrl(url, size)
  return small !== url ? small : getCanvasWebpThumbnailUrl(toSameOriginUrl(url), size)
})
const image = ref(null)
watch([image, preview], ([el, url], _, onCleanup) => {
  if (el && url) onCleanup(loadOverviewImage(el, url, getOriginalImageUrl))
}, { flush: 'post' })
</script>

<template>
  <div ref="root" class="media-overview" :style="{ width: width + 'px', height: height + 'px' }">
    <Handle id="input" type="target" :position="Position.Left" class="node-handle node-handle-hidden" />
    <img v-if="isVisible && preview" ref="image" :alt="data.title || ''" decoding="async" />
    <component v-else-if="!preview" :is="video ? Video : ImageIcon" :size="56" aria-hidden="true" />
    <Handle id="output" type="source" :position="Position.Right" class="node-handle node-handle-hidden" />
  </div>
</template>

<style scoped>
.media-overview {
  position: relative;
  display: grid;
  place-items: center;
  border: 1px solid var(--canvas-border, #777);
  background: var(--canvas-bg-secondary, #1a1a1a);
  color: var(--canvas-text-secondary, #999);
  border-radius: 14px;
}
.media-overview img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: inherit;
  background: inherit;
  pointer-events: none;
}
</style>
