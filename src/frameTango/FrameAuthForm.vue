<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { createReusableTemplate } from '@vueuse/core'
import { completeSmsAuthentication } from '@/api/sms'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { trackSignup } from '@/utils/siteAnalytics'
import { getSignupAttribution } from '@/utils/signupSource'
import { completeSignupSurvey } from '@/utils/signupSurvey'
import { consumedEmailCode, submitSignup } from '@/utils/signupJourney'
import { ui } from './ui.js'
import { language } from './language'
import { checkResult } from './authOptions'
import { verifyHuman } from './providers'
import GoogleButton from './GoogleButton.vue'

const props = defineProps({ publicPage: Boolean, policy: Object, access: Object, loading: Boolean, failed: Boolean, inviteCode: String })
const emit = defineEmits(['authenticated', 'reload', 'mode'])
const zh = computed(() => language.value === 'zh-CN')
const localPreview = import.meta.env?.DEV && import.meta.env.VITE_FRAMETANGO_LOCAL === '1'
const mode = ref('login')
const login = computed(() => mode.value === 'login')
const publicLogin = computed(() => props.publicPage && login.value)
const passwordFirst = computed(() => publicLogin.value && props.access.google)
const [DefineSignInOptions, SignInOptions] = createReusableTemplate()
const register = computed(() => mode.value === 'register')
const account = ref('')
const username = ref('')
const password = ref('')
const invite = ref(props.inviteCode || '')
const code = ref('')
const emailField = ref(null)
const challenge = ref(null)
const verifying = ref(false)
const busy = ref(false)
const googleAttempt = ref(0)
const error = ref('')
const sent = ref(false)
const reset = ref(false)
const cooldown = ref(0)
const lifetime = new AbortController()
let timer
function clearCode() {
  clearInterval(timer)
  cooldown.value = 0
  code.value = ''
  sent.value = false
}
function countdown(seconds) {
  clearInterval(timer)
  const until = Date.now() + seconds * 1000
  cooldown.value = seconds
  timer = setInterval(() => {
    cooldown.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
    if (!cooldown.value) clearInterval(timer)
  }, 500)
}
onBeforeUnmount(() => {
  lifetime.abort()
  clearInterval(timer)
})
watch(account, clearCode)
watch(() => props.policy, () => {
  if ((register.value && !props.access.register) || (mode.value === 'reset_password' && !props.access.recover)) switchMode('login')
  error.value = ''
})
function switchMode(next) {
  mode.value = next
  emit('mode', next)
  clearCode()
  error.value = password.value = ''
  reset.value = false
  if (next === 'register') {
    trackSignup('register_click')
    trackSignup('form_open')
  }
}
const problem = computed(() => {
  const key = error.value
  if (key.startsWith('turnstile')) return ui('人机验证未完成，请重新提交。')
  if (['google_link_required', 'google_link_conflict', 'email_exists'].includes(key))
    return ui('此邮箱已关联其他登录方式。请用原有方式登录，账号不会自动合并。')
  if (['google_registration_disabled', 'registration_disabled', 'email_registration_disabled'].includes(key))
    return ui('该注册方式已关闭，请使用已有账号登录。')
  if (key === 'google_email_unverified') return ui('请先在 Google 验证邮箱。')
  if (key.startsWith('google_') || key === 'csrf_invalid') return ui('Google 验证失败，请重新登录。')
  if (['invalid_credentials', 'not_found'].includes(key)) return ui('账号或密码错误。')
  if (['account_unavailable', 'disabled'].includes(key)) return ui('此账号不可用。')
  if (['invalid_code', 'invalid_email_code', 'email_code_required'].includes(key))
    return ui('验证码无效或已过期，请核对或重新获取。')
  if (key === 'username_exists') return ui('用户名已存在，请更换后重新获取验证码。')
  if (key.includes('invite')) return ui('请填写有效邀请码后重试。')
  if (key === 'invalid_username') return ui('用户名应为 1 至 64 个字符。')
  if (key === 'weak_password') return ui('密码应为 6 至 256 个字符。')
  if (['email_not_whitelisted', 'email_blocked'].includes(key)) return ui('此邮箱不符合注册要求，请更换邮箱。')
  if (key === 'invalid_email') return ui('请检查邮箱地址。')
  if (['rate_limited', 'too_many_requests'].includes(key)) return ui('操作过于频繁，请稍后重试。')
  if (key.startsWith('email_')) return ui('邮件服务暂不可用，请稍后重试。')
  return ui('请求未完成，请检查网络后重试。')
})

async function submit(action, identity) {
  const sending = action === 'email_register' || action === 'email_reset'
  if (localPreview || busy.value || props.access.blocked || props.loading || props.failed) return
  if (sending && (cooldown.value || !emailField.value.reportValidity())) return
  if (action === 'google' && (!props.access.google || !identity?.credential)) return
  if (['register', 'email_register'].includes(action) && !props.access.register) return
  if (['reset_password', 'email_reset'].includes(action) && !props.access.recover) return
  busy.value = true
  error.value = ''
  reset.value = false
  const email = account.value.trim()
  const signup = () => ({ ...(invite.value ? { invite_code: invite.value.trim() } : {}), signup_attribution: getSignupAttribution() })
  const body = sending ? { email, type: mode.value }
    : action === 'google' ? { ...identity, ...signup() }
    : action === 'login' ? { email, username: email, password: password.value }
    : action === 'reset_password' ? { email, code: code.value, new_password: password.value }
    : { username: username.value.trim(), email, password: password.value, email_code: code.value, ...signup() }
  const path = sending ? '/api/email/send-verification-code' : '/api/auth/' + action.replace('_', '-')
  const { signal } = lifetime
  let finished = false
  try {
    if (props.policy.turnstile_enabled) {
      verifying.value = true
      await nextTick()
      challenge.value.scrollIntoView({ block: 'nearest' })
      body.turnstileToken = await verifyHuman(challenge.value, action, props.policy.turnstile_site_key, language.value, signal)
      verifying.value = false
    }
    signal.throwIfAborted()
    if (action === 'email_register') trackSignup('code_request')
    const request = () => fetch(getApiUrl(path), {
      method: 'POST', credentials: 'include', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      headers: { ...getTenantHeaders({ includeLanguage: true }), 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const response = action === 'register' ? await submitSignup(request, true) : await request()
    const data = await response.json()
    if (signal.aborted) return
    if (!response.ok) {
      const limited = response.status === 429
      if (action === 'email_register') trackSignup(limited ? 'send_limited' : 'send_failed')
      if (sending && limited) countdown(Number(data.retry_after) || 60)
      if (action === 'register' && consumedEmailCode(data.error)) code.value = ''
      error.value = limited ? 'rate_limited' : String(data.error || 'failed')
      return
    }
    checkResult(action, data)
    if (sending) {
      if (action === 'email_register') trackSignup('code_sent')
      code.value = ''
      sent.value = true
      countdown(60)
    } else if (action === 'reset_password') {
      switchMode('login')
      reset.value = true
    } else {
      await completeSignupSurvey(data)
      if (signal.aborted) return
      completeSmsAuthentication(data)
      finished = true
      emit('authenticated', action === 'register')
    }
  } catch {
    error.value = verifying.value ? 'turnstile_failed' : 'failed'
  } finally {
    verifying.value = false
    if (!finished) {
      busy.value = false
      if (action === 'google') googleAttempt.value++
    }
  }
}
</script>

<template>
  <div class="frame-access">
    <DefineSignInOptions>
      <div v-if="passwordFirst" class="divider">{{ ui('或') }}</div>
      <nav class="links" :aria-label="ui('政策与条款')">
        <a :href="zh ? '/privacy#zh' : '/privacy'" target="_blank" rel="noopener noreferrer">{{ ui('隐私政策') }}</a>
        <a :href="zh ? '/terms#zh' : '/terms'" target="_blank" rel="noopener noreferrer">{{ ui('服务条款') }}</a>
      </nav>
      <div v-if="login && access.google" class="space-y-3">
        <p>{{ ui('我们使用 Google 账号标识和已验证的邮箱登录，绑定后会保存账号标识和邮箱。') }}</p>
        <a v-if="localPreview" class="flex items-center justify-center rounded-lg border border-current font-medium py-2.5 hover:underline" href="https://frametango.com/auth" target="_blank" rel="noopener noreferrer">
          {{ ui('前往官网使用 Google 登录') }}
        </a>
        <GoogleButton v-else :key="googleAttempt" :client-id="policy.google_client_id" :busy="busy" @credential="submit('google', $event)" />
        <p>{{ access.auto ? (ui('首次通过 Google 验证将自动创建账号。')) : (ui('仅限已绑定 Google 的账号。')) }}</p>
        <div v-if="!passwordFirst" class="divider">{{ ui('或使用密码') }}</div>
      </div>
    </DefineSignInOptions>
    <SignInOptions v-if="!passwordFirst" />
    <div v-if="loading" role="status">{{ ui('正在加载登录方式…') }}</div>
    <div v-else-if="failed || access.blocked" role="alert">
      {{ ui('登录配置或人机验证暂不可用，请稍后重试。') }}
      <button type="button" @click="emit('reload')">{{ ui('重试') }}</button>
    </div>
    <template v-else>
      <p v-if="localPreview">
        {{ ui('本地仅预览表单。登录、注册和找回密码请前往') }}
        <a class="underline" href="https://frametango.com/auth" target="_blank" rel="noopener noreferrer">frametango.com</a>{{ ui('。登录状态仅在官网生效。') }}
      </p>
      <div v-if="login && policy.google_enabled && !access.google" role="alert">
        {{ ui('Google 登录尚未就绪，可使用密码登录。') }}
        <button type="button" :disabled="busy" @click="emit('reload')">{{ ui('重试') }}</button>
      </div>
      <form @submit.prevent="submit(mode)">
        <fieldset :disabled="localPreview || busy" class="space-y-4">
          <label v-if="register">{{ ui('用户名') }}
            <input v-model.trim="username" maxlength="64" autocomplete="username" required>
          </label>
          <label v-if="login">{{ ui('邮箱或用户名') }}
            <input v-model.trim="account" autocomplete="username" required>
          </label>
          <template v-else>
            <label>{{ ui('邮箱') }}
              <input ref="emailField" v-model.trim="account" type="email" maxlength="128" autocomplete="email" required>
            </label>
            <div class="code-row">
              <label>{{ ui('邮箱验证码') }}
                <input v-model.trim="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
              </label>
              <button type="button" :disabled="!account || !!cooldown" @click="submit(register ? 'email_register' : 'email_reset')">
                {{ cooldown ? cooldown + 's' : sent ? (ui('重新发送')) : (ui('发送验证码')) }}
              </button>
            </div>
            <p v-if="sent && !error" role="status">{{ ui('验证码已发送，5 分钟内有效。请检查收件箱和垃圾邮件。') }}</p>
          </template>
          <label>{{ mode === 'reset_password' ? (ui('新密码')) : (ui('密码')) }}
            <input v-model="password" type="password" :autocomplete="login ? 'current-password' : 'new-password'" :minlength="login ? undefined : 6" :maxlength="login ? undefined : 256" required>
          </label>
          <label v-if="register || (login && error.includes('invite'))">{{ ui('邀请码（如有）') }}
            <input v-model.trim="invite" autocomplete="off">
          </label>
          <button type="submit" class="primary">{{ login ? (ui('登录')) : register ? (ui('注册')) : (ui('重置密码')) }}</button>
        </fieldset>
      </form>
      <SignInOptions v-if="passwordFirst" />
      <div v-if="policy.turnstile_enabled" v-show="!publicLogin || verifying" class="verification">
        <p v-if="!publicLogin">{{ ui('提交时将进行 Cloudflare Turnstile 人机验证。') }}</p>
        <div v-show="verifying" ref="challenge" />
      </div>
      <div v-if="busy" role="status">{{ ui('处理中…') }}</div>
      <div v-else-if="error" role="alert">{{ problem }}
        <button type="button" @click="emit('reload')">{{ ui('重新加载登录方式') }}</button>
      </div>
      <div v-else-if="reset" role="status">{{ ui('密码已更新，请重新登录。') }}</div>
      <div class="links">
        <button v-if="login && access.register" type="button" :disabled="busy" @click="switchMode('register')">{{ ui('使用邮箱注册') }}</button>
        <button v-if="login && access.recover" type="button" :disabled="busy" @click="switchMode('reset_password')">{{ ui('忘记密码？') }}</button>
        <button v-if="!login" type="button" :disabled="busy" @click="switchMode('login')">{{ ui('返回登录') }}</button>
      </div>
      <p v-if="login && policy.registration_enabled && !access.register">
        {{ ui('邮箱注册暂不可用。') }}
        <button type="button" :disabled="busy" @click="emit('reload')">{{ ui('重试') }}</button>
      </p>
    </template>
  </div>
</template>

<style scoped>
.frame-access { font: 14px/1.5 system-ui, sans-serif; display: grid; gap: 16px; grid-template-columns: minmax(0,1fr); color: #fafafa; }
.frame-access p, .divider { color: #c4c4c4; font-size: 13px; }
.divider { display: flex; align-items: center; gap: 10px; }
.divider::before, .divider::after { content: ''; flex: 1; height: 1px; background: #ffffff30; }
label { display: block; min-width: 0; }
input { margin-top: 5px; padding: 10px; border: 1px solid #555; background: #0c0c0b; width: 100%; border-radius: 9px; font-size: 16px; color: white; }
button { color: #f9c272; min-height: 36px; }
button:hover { text-decoration: underline; }
button:disabled { opacity: .55; cursor: default; }
button:focus-visible, input:focus-visible { outline: 2px solid #f9c272; outline-offset: 2px; }
.primary { min-height: 44px; background: #f9c272; font-weight: 600; color: #171717; width: 100%; border-radius: 10px; }
.code-row, .links { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; justify-content: space-between; }
.code-row label { flex: 1; }
.code-row button { min-height: 45px; }
.links a { color: #f9c272; text-decoration: underline; text-underline-offset: 3px; padding-block: 6px; }
.links a:hover, .links a:focus-visible { color: white; }
.links:empty { display: none; }
[role="alert"] { color: #ffbdbd; }
</style>
