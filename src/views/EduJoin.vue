<script setup>
import { onMounted, ref } from 'vue'
import { GraduationCap } from '@lucide/vue'
import { t as translateUi, currentLanguage } from '@/i18n'
import { getMe } from '@/api/client'
import { eduApi } from '@/api/edu'
import '@/styles/canvas.css'
import '@/styles/canvas-chrome.css'
import '@/styles/edu-console.css'

const code = ref('')
const preview = ref(null)
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const accepted = ref(null)

const date = value => new Date(Number(value)).toLocaleString(currentLanguage.value)

async function accept() {
  busy.value = true
  error.value = ''
  try { accepted.value = await eduApi.acceptInvitation(code.value) }
  catch (e) { error.value = e.message || translateUi('edu.genericError') }
  finally { busy.value = false }
}

onMounted(async () => {
  code.value = new URLSearchParams(window.location.hash.slice(1)).get('code') || ''
  try {
    const me = await getMe(true)
    document.documentElement.classList.toggle('canvas-theme-light', me?.preferences?.canvas?.theme === 'light')
    if (!me) { error.value = translateUi('edu.join.needLogin'); return }
    preview.value = await eduApi.previewInvitation(code.value)
  } catch (e) {
    error.value = e.status === 404 ? translateUi('edu.join.invalid') : e.message || translateUi('edu.genericError')
  } finally { loading.value = false }
})
</script>

<template>
  <div class="edu-page">
    <header class="edu-topbar">
      <div class="edu-title"><GraduationCap :size="17" aria-hidden="true" /><span>{{ translateUi('edu.join.title') }}</span></div>
    </header>
    <main class="edu-join">
      <div class="edu-card">
        <p v-if="loading" class="edu-empty" role="status">{{ translateUi('edu.join.loading') }}</p>
        <template v-else-if="accepted">
          <div class="edu-card-head"><h2>{{ translateUi('edu.join.accepted', { name: accepted.class_name }) }}</h2></div>
          <RouterLink to="/canvas" class="edu-btn primary">{{ translateUi('edu.join.goCanvas') }}</RouterLink>
        </template>
        <template v-else-if="preview">
          <div class="edu-card-head"><h2>{{ translateUi('edu.join.title') }}</h2></div>
          <dl>
            <dt>{{ translateUi('edu.join.org') }}</dt><dd>{{ preview.org_name }}</dd>
            <dt>{{ translateUi('edu.join.class') }}</dt><dd>{{ preview.class_name }}</dd>
            <dt>{{ translateUi('edu.join.inviter') }}</dt><dd>{{ preview.inviter_name || '—' }}</dd>
          </dl>
          <p class="edu-muted" style="font-size: 13px; line-height: 1.7; margin-bottom: 8px">{{ translateUi('edu.join.consent') }}</p>
          <p class="edu-muted">{{ translateUi('edu.join.expires', { time: date(preview.expires_at) }) }}</p>
          <div v-if="error" class="edu-alert error" role="alert" style="margin-bottom: 12px">{{ error }}</div>
          <div v-if="preview.joined" class="edu-alert" role="status" style="margin-bottom: 12px">{{ translateUi('edu.join.joined') }}</div>
          <div v-else-if="!preview.eligible" class="edu-alert error" role="alert" style="margin-bottom: 12px">{{ translateUi(`edu.join.reasons.${preview.reason}`) }}</div>
          <div class="edu-toolbar" style="margin: 0">
            <RouterLink to="/canvas" class="edu-btn">{{ translateUi('edu.join.goCanvas') }}</RouterLink>
            <button v-if="preview.eligible && !preview.joined" type="button" class="edu-btn primary" :disabled="busy" @click="accept">{{ translateUi('edu.join.accept') }}</button>
          </div>
        </template>
        <div v-else class="edu-alert error" role="alert">{{ error }}</div>
      </div>
    </main>
  </div>
</template>
