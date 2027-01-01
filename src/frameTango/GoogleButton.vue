<script setup>
import { computed, ref, watch } from 'vue'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { language } from './language'
import { loadProvider } from './providers'

const props = defineProps({ clientId: String, busy: Boolean })
const emit = defineEmits(['credential'])
const zh = computed(() => language.value === 'zh-CN')
const button = ref(null)
const failed = ref(false)
const attempt = ref(0)
// Changing locale must not rotate the nonce cookie during a pending human check.
const buttonLanguage = computed(previous => props.busy ? previous : language.value)

// A nonce belongs to one button. Discard late callbacks after retry, locale change or closing the modal.
watch([button, buttonLanguage, attempt], async ([element, locale], _, cleanup) => {
  if (!element) return
  let active = true
  let expires
  const request = new AbortController()
  cleanup(() => {
    active = false
    request.abort()
    clearTimeout(expires)
    element.replaceChildren()
  })
  failed.value = false
  try {
    const api = await loadProvider('https://accounts.google.com/gsi/client', () => window.google?.accounts?.id)
    if (!active) return
    const response = await fetch(getApiUrl('/api/auth/google/nonce'), {
      credentials: 'include', redirect: 'error', cache: 'no-store', headers: getTenantHeaders({ includeLanguage: true }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)])
    })
    const { nonce, csrfToken, expiresIn } = await response.json()
    if (!active) return
    if (!response.ok || !nonce || !csrfToken || !(expiresIn > 0)) throw new Error()
    api.initialize({
      client_id: props.clientId, nonce, auto_select: false, ux_mode: 'popup',
      callback: result => {
        if (!active || props.busy) return
        active = false
        clearTimeout(expires)
        if (!result?.credential) failed.value = true
        else emit('credential', { credential: result.credential, csrfToken })
      }
    })
    api.renderButton(element, {
      type: 'standard', theme: 'outline', size: 'large', text: 'continue_with',
      locale, width: Math.min(400, element.clientWidth)
    })
    expires = setTimeout(() => {
      active = false
      failed.value = true
    }, expiresIn * 1000)
  } catch {
    if (active) failed.value = true
    active = false
  }
}, { flush: 'post' })
</script>

<template>
  <div v-show="!failed" ref="button" class="google-button" :inert="busy" />
  <div v-if="failed" role="alert">
    {{ zh ? 'Google 登录暂时不可用或已过期。' : 'Google sign-in is unavailable or has expired.' }}
    <button type="button" class="underline" :disabled="busy" @click="attempt++">{{ zh ? '重试' : 'Retry' }}</button>
  </div>
</template>

<style scoped>
.google-button { min-height: 40px; width: 100%; overflow: hidden; }
</style>
