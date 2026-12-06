<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { X } from '@lucide/vue'
import { t as translateUi } from '@/i18n'

defineProps({ title: { type: String, default: '' }, wide: { type: Boolean, default: false } })
const emit = defineEmits(['close'])
const onKey = event => { if (event.key === 'Escape') emit('close') }
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="edu-modal-mask" @click.self="emit('close')">
    <section class="edu-modal" :class="{ wide }" role="dialog" aria-modal="true" :aria-label="title">
      <header class="edu-modal-head">
        <h3>{{ title }}</h3>
        <button type="button" class="edu-icon-btn" :aria-label="translateUi('edu.close')" :title="translateUi('edu.close')" @click="emit('close')">
          <X :size="16" aria-hidden="true" />
        </button>
      </header>
      <div class="edu-modal-body"><slot /></div>
      <footer v-if="$slots.footer" class="edu-modal-foot"><slot name="footer" /></footer>
    </section>
  </div>
</template>
