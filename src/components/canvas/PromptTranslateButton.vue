<script setup>
import { t as translateUi } from '@/i18n'

import { computed, ref } from 'vue'
import { showToast } from '@/composables/useCanvasDialog'
import { translatePrompt } from '@/api/canvas/prompt-translation'

const props = defineProps({
  text: { type: String, default: '' },
  disabled: { type: Boolean, default: false }
})

const emit = defineEmits(['translated'])
const loading = ref(false)
const isDisabled = computed(() => props.disabled || loading.value || !props.text.trim())

async function handleTranslate() {
  if (isDisabled.value) return
  loading.value = true
  try {
    const result = await translatePrompt(props.text)
    if (!result?.result) throw new Error(translateUi('uiMessages.ma6a3815cc6b0'))
    emit('translated', result.result)
    showToast(translateUi('uiMessages.m53b7b81a23fa'), 'success')
  } catch (error) {
    showToast(error.message || translateUi('uiMessages.mf8a6d6373b85'), 'error')
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <button
    type="button"
    class="prompt-translate-button nodrag"
    :disabled="isDisabled"
    :title="translateUi('uiMessages.me78da556bda2')"
    :aria-label="translateUi('uiMessages.me78da556bda2')"
    @mousedown.stop
    @pointerdown.stop
    @click.stop="handleTranslate"
  >
    <span v-if="loading" class="prompt-translate-loading" aria-hidden="true">…</span>
    <svg
      v-else
      class="prompt-translate-icon"
      viewBox="0 0 352 352"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M120 34h26v32h93v24h-40q-14 47-49 87l35 34-10 25-42-41-67 66-18-19 67-65q-23-26-40-61h28q13 24 30 43 26-30 39-69H28V66h92Z" />
      <path fill-rule="evenodd" d="M231 142h29l60 161h-27l-16-42h-63l-15 42h-27Zm15 27-25 70h50Z" />
    </svg>
  </button>
</template>

<style>
.prompt-translate-button {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  border: 0;
  border-radius: 8px;
  color: #cbd5e1;
  background: #3a3a3a;
  cursor: pointer;
  pointer-events: auto;
  transition: background-color .15s ease, color .15s ease, opacity .15s ease;
}

.prompt-translate-button:hover:not(:disabled) {
  color: #f8fafc;
  background: #555;
}

.prompt-translate-button:disabled {
  opacity: .45;
  cursor: not-allowed;
}

.prompt-translate-icon {
  width: 22px;
  height: 22px;
  display: block;
  flex: 0 0 22px;
  pointer-events: none;
}

:root.canvas-theme-light .prompt-translate-button {
  border: 1px solid #d1d5db;
  color: #1f2937;
  background: #fff;
}

:root.canvas-theme-light .prompt-translate-button:hover:not(:disabled) {
  color: #111827;
  background: #f3f4f6;
}

.prompt-translate-loading {
  font-size: 20px;
  line-height: 1;
}
</style>
