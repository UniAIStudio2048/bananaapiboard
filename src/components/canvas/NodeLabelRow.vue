<script setup>
import { AudioLines, Film, Image, Type } from '@lucide/vue'
import { t } from '@/i18n'

defineProps({ kind: String, width: String, resolution: String })
const icons = { text: Type, image: Image, video: Film, audio: AudioLines }
</script>

<template>
  <div class="node-label-row" :class="{ 'has-resolution': resolution }" :style="{ width }">
    <span class="node-type">
      <component :is="icons[kind]" :size="14" :stroke-width="1.75" aria-hidden="true" />
      {{ t('canvas.nodes.' + kind) }}
    </span>
    <slot />
    <span v-if="resolution" class="node-resolution">{{ resolution }}</span>
  </div>
</template>

<style scoped>
.node-label-row {
  position: relative;
  align-self: center;
  box-sizing: border-box;
  display: flex;
  justify-content: center;
  padding-inline: 60px;
}

.node-label-row.has-resolution {
  padding-inline: 88px;
}

.node-type, .node-resolution {
  position: absolute;
  top: 4px;
  line-height: 20px;
  font-size: 12px;
  white-space: nowrap;
  color: var(--canvas-text-secondary, #a0a0a0);
  pointer-events: none;
  user-select: none;
}

.node-type {
  left: 2px;
  display: flex;
  gap: 4px;
  align-items: center;
}

.node-resolution {
  right: 2px;
  font-variant-numeric: tabular-nums;
}

.node-label-row :slotted(div) {
  box-sizing: border-box;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.node-label-row :slotted(input) {
  box-sizing: border-box;
  max-width: min(200px, 100%);
}
</style>
