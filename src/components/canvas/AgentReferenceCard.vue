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
    @mouseenter="hover" @mouseleave="onHoverEnd" @focusin="hover" @focusout="onHoverEnd" @keydown.esc.stop="onHoverEnd">
    <template v-if="item.type === 'text'">
      <FileText :size="16" aria-hidden="true" />
      <span class="excerpt">{{ item.content }}</span>
    </template>
    <Music2 v-else-if="item.type === 'audio'" :size="18" aria-hidden="true" />
    <img v-else-if="preview" :src="preview" alt="" draggable="false" @error="failed = true">
    <video v-else-if="item.type === 'video' && item.url" :src="item.url" muted playsinline
      preload="metadata" @loadeddata="$event.target.currentTime = 0.1"></video>
    <component v-else :is="item.type === 'video' ? Video : Image" :size="18" aria-hidden="true" />
    <span>{{ item.label.slice(1, -1) }} {{ item.index }}</span>
    <button type="button" class="panel-frame-remove" :aria-label="'移除' + item.label"
      @click.stop="onHoverEnd(); emit('remove')"><X :size="12" aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
.panel-frame-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 4px;
  border-radius: 8px;
  background: var(--canvas-chrome-hover);
  color: var(--canvas-chrome-text);
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}
img, video { width: 20px; height: 20px; object-fit: cover; border-radius: 4px; }
.excerpt { max-width: 8em; overflow: hidden; text-overflow: ellipsis; color: var(--canvas-chrome-muted); }
.panel-frame-remove {
  display: grid;
  place-items: center;
  padding: 0;
  width: 19px;
  height: 19px;
  border: none;
  border-radius: 5px;
  color: var(--canvas-chrome-text);
  background: transparent;
  cursor: pointer;
}
.panel-frame-remove:hover { background: var(--canvas-chrome-border); }
.panel-frame-remove:focus-visible { outline: 1px solid currentColor; }
</style>
