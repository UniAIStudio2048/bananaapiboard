<script setup>
import { ref, watch } from 'vue'
import { getTenantId } from '@/config/tenant'
import { t } from '@/i18n'
import { privateCanvasImagePath } from '@/utils/privateCanvasImage'
import { enqueueCanvasImage } from '@/utils/canvasMediaBudget'

defineOptions({ inheritAttrs: false })
const props = defineProps({ src: String })
const display = ref('')
const failed = ref(false)
const retry = ref(0)

watch([() => props.src, retry], ([src], _, cleanup) => {
  const path = privateCanvasImagePath(src, getTenantId())
  const token = localStorage.getItem('token')
  failed.value = !path || !token
  const events = ['auth-session-updated', 'auth-session-cleared', 'storage', 'pageshow']
  for (const event of events) window.addEventListener(event, checkSession)
  cleanup(() => {
    for (const event of events) window.removeEventListener(event, checkSession)
    clear()
  })

  const controller = new AbortController()
  let release
  function clear() {
    controller.abort()
    release?.()
    if (display.value) URL.revokeObjectURL(display.value)
    display.value = ''
  }
  function checkSession() {
    if (token === localStorage.getItem('token')) return
    // Never replay a previous account's request under the new session.
    clear()
    failed.value = true
  }
  if (failed.value) return

  release = enqueueCanvasImage(async () => {
    // The queue can outlive the session that scheduled this image.
    await Promise.resolve()
    try {
      checkSession()
      if (controller.signal.aborted) return
      // Native Fetch strips Authorization on a cross-origin storage redirect.
      const response = await fetch(new URL(path, window.location.origin), {
        credentials: 'omit',
        headers: { Authorization: 'Bearer ' + token },
        signal: controller.signal, cache: 'no-store', referrerPolicy: 'no-referrer'
      })
      if (!response.ok) throw new Error('media_unavailable')
      const blob = await response.blob()
      if (!blob.type.startsWith('image/')) throw new Error('invalid_media')
      checkSession()
      if (!controller.signal.aborted) {
        display.value = URL.createObjectURL(blob)
      }
    } catch {
      if (!controller.signal.aborted) failed.value = true
    } finally {
      release()
    }
  })
}, { immediate: true })
</script>

<template>
  <button v-if="failed" type="button" class="private-image-error nodrag" @click.stop="retry++">
    {{ t('uiMessages.m572993f5820a') }} · {{ t('common.retry') }}
  </button>
  <img v-else-if="display" :key="display" v-bind="$attrs" :src="display" @error="failed = true" />
</template>

<style scoped>
.private-image-error {
  min-height: 160px;
  width: 100%;
  color: var(--canvas-text-secondary, #999);
  background: var(--canvas-bg-secondary, #1a1a1a);
  border-radius: 12px;
  font-size: 13px;
}
</style>
