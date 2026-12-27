<script setup>
import { computed, ref } from 'vue'
import { FileText, Image, Music2, Video, X } from '@lucide/vue'
import { useImageHoverPreview } from '@/composables/useImageHoverPreview'
import { getMentionPreviewImageSrc } from '@/utils/promptMention'

const props = defineProps({ item: { type: Object, required: true } })
const emit = defineEmits(['remove'])
const { onHoverStart, onVideoHoverStart, onAudioHoverStart, onHoverEnd } = useImageHoverPreview()
const failed = ref(false)
const preview = computed(() => {
  if (failed.value) return props.item.type === 'image' ? props.item.url : ''
  return getMentionPreviewImageSrc(props.item)
})

function hover(event) {
  const { url, type } = props.item
  if (!url) return
  if (type === 'video') onVideoHoverStart(url, event)
  else if (type === 'audio') onAudioHoverStart(url, event)
  else onHoverStart(url, event)
}
</script>

<template>
  <div class="panel-frame-item" :title="item.type === 'text' ? item.content : undefined"
    @mouseenter="hover" @mouseleave="onHoverEnd">
    <template v-if="item.type === 'text'">
      <FileText :size="16" aria-hidden="true" />
      <span class="excerpt">{{ item.content }}</span>
    </template>
    <Music2 v-else-if="item.type === 'audio'" :size="18" aria-hidden="true" />
    <img v-else-if="preview" :src="preview" alt="" draggable="false" @error="failed = true">
    <video v-else-if="item.type === 'video' && item.url" :src="item.url" muted playsinline
      preload="metadata" @loadeddata="$event.target.currentTime = 0.1"></video>
    <component v-else :is="item.type === 'video' ? Video : Image" :size="18" aria-hidden="true" />
    <span class="panel-frame-label">{{ item.index }}</span>
    <span class="panel-frame-tag-badge">{{ item.label }}</span>
    <button type="button" class="panel-frame-remove" :aria-label="'移除' + item.label"
      @click.stop="onHoverEnd(); emit('remove')"><X :size="12" aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
.panel-frame-item {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 60px;
  height: 60px;
  box-sizing: border-box;
  overflow: hidden;
  border: 2px solid var(--canvas-border-default);
  border-radius: 8px;
  background: var(--canvas-bg-tertiary);
  color: var(--canvas-text-primary);
  user-select: none;
}
.panel-frame-item:hover, .panel-frame-item:focus-within { border-color: var(--canvas-border-active); }
img, video { width: 100%; height: 100%; object-fit: cover; }
.excerpt { position: absolute; bottom: 19px; max-width: 90%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9px; line-height: 12px; }
.panel-frame-item > svg { margin-bottom: 8px; }
.panel-frame-item > svg:has(+ .excerpt) { margin-bottom: 28px; }
.panel-frame-label, .panel-frame-tag-badge {
  position: absolute;
  line-height: 1;
  color: white;
  white-space: nowrap;
  pointer-events: none;
}
.panel-frame-label { top: 4px; left: 4px; padding: 2px 6px; border-radius: 999px; font-size: 10px; background: #0009; }
.panel-frame-tag-badge { bottom: 4px; padding: 2px 5px; border-radius: 3px; font-size: 9px; background: #000a; }
.panel-frame-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  padding: 0;
  color: white;
  background: #000b;
  border: none;
  border-radius: 50%;
  cursor: pointer;
}
.panel-frame-remove:focus-visible { outline: 2px solid white; }
@media (hover: hover) {
  .panel-frame-item:not(:hover):not(:focus-within) .panel-frame-remove { opacity: 0; }
}
</style>
