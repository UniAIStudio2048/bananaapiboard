<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Eye, Undo2 } from '@lucide/vue'
import { t as translateUi } from '@/i18n'
import { apiRequest, getMe, persistAuthSession } from '@/api/client'
import { activeImpersonation, endImpersonation } from '@/utils/eduImpersonation'

const route = useRoute()
const active = ref(null)
const returning = ref(false)

function currentUserId() {
  try { return JSON.parse(localStorage.getItem('user') || 'null')?.id || localStorage.getItem('user_id') || '' } catch { return '' }
}
function refresh() { active.value = activeImpersonation(currentUserId()) }

async function back() {
  returning.value = true
  try {
    const result = await endImpersonation({ request: apiRequest, persistSession: persistAuthSession, getMe })
    window.location.assign(result.restored ? '/edu' : '/')
  } finally { returning.value = false }
}

watch(() => route.fullPath, refresh)
onMounted(() => {
  refresh()
  window.addEventListener('auth-user-updated', refresh)
  window.addEventListener('storage', refresh)
})
onBeforeUnmount(() => {
  window.removeEventListener('auth-user-updated', refresh)
  window.removeEventListener('storage', refresh)
})
</script>

<template>
  <div v-if="active" class="edu-impersonation-banner" role="status">
    <Eye :size="14" aria-hidden="true" />
    <span>{{ translateUi('edu.banner', { name: active.student?.username || '' }) }}</span>
    <button type="button" :disabled="returning" @click="back">
      <Undo2 :size="14" aria-hidden="true" />
      {{ returning ? translateUi('edu.bannerReturning') : translateUi('edu.bannerReturn') }}
    </button>
  </div>
</template>

<style scoped>
.edu-impersonation-banner {
  position: fixed;
  /* 放在画布顶栏和全站导航下方，避免遮挡空间切换、积分等按钮 */
  top: 72px;
  left: 50%;
  z-index: 10000;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px 5px 12px;
  transform: translateX(-50%);
  border: 1px solid #303030;
  border-radius: 999px;
  background: #1b1b1b;
  color: #dedede;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  font-size: 13px;
  white-space: nowrap;
}
.edu-impersonation-banner button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: #fff;
  color: #171717;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.edu-impersonation-banner button:disabled { opacity: 0.6; cursor: wait; }
.edu-impersonation-banner button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
</style>
