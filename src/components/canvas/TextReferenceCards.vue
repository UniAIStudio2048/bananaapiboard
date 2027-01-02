<script setup>
import { ref } from 'vue'
import { FileText, X } from '@lucide/vue'
import { useI18n } from '@/i18n'
import { mentionLabel } from '@/utils/promptMediaBindings'

defineProps({ items: { type: Array, required: true }, readonly: Boolean })
defineEmits(['remove'])
const { t, currentLanguage } = useI18n()
const preview = ref(null)

function show(edgeId, event) {
  const rect = event.currentTarget.getBoundingClientRect()
  const above = rect.top > 220
  preview.value = { edgeId, style: {
    left: Math.max(8, Math.min(rect.left + rect.width / 2 - 140, window.innerWidth - 288)) + 'px',
    [above ? 'bottom' : 'top']: (above ? window.innerHeight - rect.top : rect.bottom) + 8 + 'px'
  } }
}
</script>

<template>
  <div v-for="(item, i) in items" :key="item.edgeId" class="text-reference-card nodrag"
    @mousedown.stop @click.stop @mouseleave="preview = null" @keydown.esc.stop="preview = null">
    <div class="text-reference-body" tabindex="0" @mouseenter="show(item.edgeId, $event)"
      @focus="show(item.edgeId, $event)" @blur="preview = null">
      <span class="order">{{ i + 1 }}</span>
      <FileText :size="14" aria-hidden="true" />
      <span class="excerpt">{{ item.text || ($frameTango ? $ft('待生成') : currentLanguage.startsWith('zh') ? '待生成' : 'Pending') }}</span>
      <span class="badge">@{{ mentionLabel('text', i + 1, currentLanguage) }}</span>
    </div>
    <button v-if="!readonly" type="button" class="remove"
      :aria-label="t('uiMessages.mfd0c1b223325', { value1: mentionLabel('text', i + 1, currentLanguage) })"
      @click.stop="preview = null; $emit('remove', item.edgeId)">
      <X :size="12" aria-hidden="true" />
    </button>
    <Teleport v-if="preview?.edgeId === item.edgeId && item.text" to="body">
      <div class="text-reference-preview" role="tooltip" :style="preview.style">{{ item.text }}</div>
    </Teleport>
  </div>
</template>

<style scoped>
.text-reference-card {
  flex: none;
  position: relative;
  width: 60px;
  height: 60px;
  color: var(--canvas-text-primary);
}
.text-reference-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-evenly;
  width: 100%;
  height: 100%;
  border-radius: 8px;
  border: 1px solid var(--canvas-border-default);
  background: var(--canvas-bg-tertiary);
  box-sizing: border-box;
  cursor: default;
}
.text-reference-body:hover { border-color: var(--canvas-border-active); }
.excerpt { max-width: 90%; font: 11px/14px system-ui; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.order, .badge { color: white; background: #000a; font: 10px/1 system-ui; border-radius: 3px; padding: 2px 4px; }
.order { position: absolute; top: 4px; left: 4px; border-radius: 12px; }
.remove {
  position: absolute;
  top: 2px;
  right: 2px;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #000b;
  color: white;
  cursor: pointer;
}
@media (hover: hover) {
  .text-reference-card:not(:hover):not(:focus-within) .remove { opacity: 0; }
}
.text-reference-card :focus-visible { outline: 2px solid var(--canvas-text-primary); outline-offset: 1px; }
.text-reference-preview {
  position: fixed;
  z-index: 99999;
  pointer-events: none;
  width: min(280px, calc(100vw - 16px));
  box-sizing: border-box;
  padding: 10px 12px;
  background: var(--canvas-bg-elevated, var(--canvas-bg-secondary));
  color: var(--canvas-text-primary);
  border-radius: 8px;
  box-shadow: 0 4px 20px #0003;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: 13px/1.55 system-ui;
  display: -webkit-box;
  -webkit-line-clamp: 9;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
</style>
