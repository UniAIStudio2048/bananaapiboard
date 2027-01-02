<script setup>
import { computed, inject, ref, unref } from 'vue'
import { CirclePlus, LoaderCircle } from '@lucide/vue'
import { ui } from '@/frameTango/ui.js'
import { currentLanguage } from '@/i18n'
import { agentNodeReference } from '@/utils/agentNodeReference.js'

const props = defineProps({ nodeId: String, type: String, url: String, text: String, compact: Boolean, standalone: Boolean })
const addToAgent = inject('addToCanvasAgent', null)
const readonly = inject('canvasReadonlyPreview', false)
const item = computed(() => agentNodeReference(props))
const pending = ref(false)
const label = computed(() => import.meta.env?.VITE_FRAMETANGO === '1' ? ui('添加到 Agent') : currentLanguage.value.startsWith('zh') ? '添加到 Agent' : 'Add to Agent')

async function add() {
  if (pending.value || !item.value || !addToAgent?.value || unref(readonly)) return
  pending.value = true
  try { await addToAgent.value(item.value) }
  finally { pending.value = false }
}
</script>

<template>
  <button v-if="addToAgent && !readonly && item" type="button"
    class="add-to-agent nodrag nopan" :class="{ compact, standalone }"
    :title="label" :aria-label="label" :disabled="pending"
    @pointerdown.stop @mousedown.stop.prevent @dblclick.stop @click.stop="add">
    <LoaderCircle v-if="pending" :size="15" class="animate-spin" aria-hidden="true" />
    <CirclePlus v-else :size="15" aria-hidden="true" />
    <span v-if="!compact">{{ label }}</span>
  </button>
</template>

<style scoped>
button.add-to-agent {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 9px;
  white-space: nowrap;
  border: 0;
  border-radius: 6px;
  font: 500 12px/1 system-ui;
  color: var(--canvas-text-secondary);
  background: transparent;
  cursor: pointer;
}
button.compact { width: 28px; padding: 0; }
button.standalone {
  position: absolute;
  bottom: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 1000;
  height: 36px;
  border-radius: 18px;
  border: 1px solid var(--canvas-border-default);
  background: var(--canvas-bg-secondary);
  box-shadow: 0 4px 12px #0003;
}
button.add-to-agent:hover:not(:disabled) { background: var(--canvas-bg-tertiary); color: var(--canvas-text-primary); }
button.add-to-agent:focus-visible { outline: 2px solid var(--canvas-text-primary); outline-offset: 1px; }
button.add-to-agent:disabled { opacity: .5; cursor: wait; }
</style>
