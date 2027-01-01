<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { createReusableTemplate } from '@vueuse/core'
import { completeSmsAuthentication } from '@/api/sms'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { trackSignup } from '@/utils/siteAnalytics'
import { getSignupAttribution } from '@/utils/signupSource'
import { completeSignupSurvey } from '@/utils/signupSurvey'
import { consumedEmailCode, submitSignup } from '@/utils/signupJourney'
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
  if (key.startsWith('turnstile')) return zh.value ? '人机验证未完成，请重新提交。' : 'Human verification failed. Please try again.'
  if (['google_link_required', 'google_link_conflict', 'email_exists'].includes(key))
    return zh.value ? '此邮箱已关联其他登录方式。请用原有方式登录，账号不会自动合并。' : 'This email already has an account. Use your original sign-in method. Accounts are never merged automatically.'
  if (['google_registration_disabled', 'registration_disabled', 'email_registration_disabled'].includes(key))
    return zh.value ? '该注册方式已关闭，请使用已有账号登录。' : 'This sign-up method is closed. Sign in with an existing account.'
  if (key === 'google_email_unverified') return zh.value ? '请先在 Google 验证邮箱。' : 'Verify your email with Google first.'
  if (key.startsWith('google_') || key === 'csrf_invalid') return zh.value ? 'Google 验证失败，请重新登录。' : 'Google verification failed. Sign in again.'
  if (['invalid_credentials', 'not_found'].includes(key)) return zh.value ? '账号或密码错误。' : 'Incorrect account or password.'
  if (['account_unavailable', 'disabled'].includes(key)) return zh.value ? '此账号不可用。' : 'This account is unavailable.'
  if (['invalid_code', 'invalid_email_code', 'email_code_required'].includes(key))
    return zh.value ? '验证码无效或已过期，请核对或重新获取。' : 'Invalid or expired code. Check it or request another.'
  if (key === 'username_exists') return zh.value ? '用户名已存在，请更换后重新获取验证码。' : 'Username taken. Choose another and request a new code.'
  if (key.includes('invite')) return zh.value ? '请填写有效邀请码后重试。' : 'Enter a valid invitation code and try again.'
  if (key === 'invalid_username') return zh.value ? '用户名应为 1 至 64 个字符。' : 'Enter a username of up to 64 characters.'
  if (key === 'weak_password') return zh.value ? '密码应为 6 至 256 个字符。' : 'Use a password of 6 to 256 characters.'
  if (['email_not_whitelisted', 'email_blocked'].includes(key)) return zh.value ? '此邮箱不符合注册要求，请更换邮箱。' : 'This address is not allowed. Use another email address.'
  if (key === 'invalid_email') return zh.value ? '请检查邮箱地址。' : 'Check your email address.'
  if (['rate_limited', 'too_many_requests'].includes(key)) return zh.value ? '操作过于频繁，请稍后重试。' : 'Too many requests. Please wait and retry.'
  if (key.startsWith('email_')) return zh.value ? '邮件服务暂不可用，请稍后重试。' : 'Email delivery is unavailable. Please try again later.'
  return zh.value ? '请求未完成，请检查网络后重试。' : 'Request failed. Check your connection and try again.'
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
      <div v-if="passwordFirst" class="divider">{{ zh ? '或' : 'or' }}</div>
      <nav class="links" :aria-label="zh ? '政策与条款' : 'Policies'">
        <a :href="zh ? '/privacy#zh' : '/privacy'" target="_blank" rel="noopener noreferrer">{{ zh ? '隐私政策' : 'Privacy Policy' }}</a>
        <a :href="zh ? '/terms#zh' : '/terms'" target="_blank" rel="noopener noreferrer">{{ zh ? '服务条款' : 'Terms of Service' }}</a>
      </nav>
      <div v-if="login && access.google" class="space-y-3">
        <p>{{ zh ? '我们使用 Google 账号标识和已验证的邮箱登录，绑定后会保存账号标识和邮箱。' : 'We use your Google ID and verified email to sign you in and keep both for linked accounts.' }}</p>
        <a v-if="localPreview" class="flex items-center justify-center rounded-lg border border-current font-medium py-2.5 hover:underline" href="https://frametango.com/auth" target="_blank" rel="noopener noreferrer">
          {{ zh ? '前往官网使用 Google 登录' : 'Continue with Google on FrameTango' }}
        </a>
        <GoogleButton v-else :key="googleAttempt" :client-id="policy.google_client_id" :busy="busy" @credential="submit('google', $event)" />
        <p>{{ access.auto ? (zh ? '首次通过 Google 验证将自动创建账号。' : 'Your first verified Google sign-in creates a FrameTango account.') : (zh ? '仅限已绑定 Google 的账号。' : 'For accounts already linked to Google.') }}</p>
        <div v-if="!passwordFirst" class="divider">{{ zh ? '或使用密码' : 'Or use a password' }}</div>
      </div>
    </DefineSignInOptions>
    <SignInOptions v-if="!passwordFirst" />
    <div v-if="loading" role="status">{{ zh ? '正在加载登录方式…' : 'Loading sign-in options…' }}</div>
    <div v-else-if="failed || access.blocked" role="alert">
      {{ zh ? '登录配置或人机验证暂不可用，请稍后重试。' : 'Sign-in settings or human verification are unavailable. Try again shortly.' }}
      <button type="button" @click="emit('reload')">{{ zh ? '重试' : 'Retry' }}</button>
    </div>
    <template v-else>
      <p v-if="localPreview">
        {{ zh ? '本地仅预览表单。登录、注册和找回密码请前往' : 'Local preview only. To sign in, register or reset your password, visit' }}
        <a class="underline" href="https://frametango.com/auth" target="_blank" rel="noopener noreferrer">frametango.com</a>{{ zh ? '。登录状态仅在官网生效。' : '. You will only be signed in there.' }}
      </p>
      <div v-if="login && policy.google_enabled && !access.google" role="alert">
        {{ zh ? 'Google 登录尚未就绪，可使用密码登录。' : 'Google sign-in is unavailable. Use your password.' }}
        <button type="button" :disabled="busy" @click="emit('reload')">{{ zh ? '重试' : 'Retry' }}</button>
      </div>
      <form @submit.prevent="submit(mode)">
        <fieldset :disabled="localPreview || busy" class="space-y-4">
          <label v-if="register">{{ zh ? '用户名' : 'Username' }}
            <input v-model.trim="username" maxlength="64" autocomplete="username" required>
          </label>
          <label v-if="login">{{ zh ? '邮箱或用户名' : 'Email or username' }}
            <input v-model.trim="account" autocomplete="username" required>
          </label>
          <template v-else>
            <label>{{ zh ? '邮箱' : 'Email' }}
              <input ref="emailField" v-model.trim="account" type="email" maxlength="128" autocomplete="email" required>
            </label>
            <div class="code-row">
              <label>{{ zh ? '邮箱验证码' : 'Email code' }}
                <input v-model.trim="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>
              </label>
              <button type="button" :disabled="!account || !!cooldown" @click="submit(register ? 'email_register' : 'email_reset')">
                {{ cooldown ? cooldown + 's' : sent ? (zh ? '重新发送' : 'Resend') : (zh ? '发送验证码' : 'Send code') }}
              </button>
            </div>
            <p v-if="sent && !error" role="status">{{ zh ? '验证码已发送，5 分钟内有效。请检查收件箱和垃圾邮件。' : 'Code sent. Check your inbox or spam folder. It expires in 5 minutes.' }}</p>
          </template>
          <label>{{ mode === 'reset_password' ? (zh ? '新密码' : 'New password') : (zh ? '密码' : 'Password') }}
            <input v-model="password" type="password" :autocomplete="login ? 'current-password' : 'new-password'" :minlength="login ? undefined : 6" :maxlength="login ? undefined : 256" required>
          </label>
          <label v-if="register || (login && error.includes('invite'))">{{ zh ? '邀请码（如有）' : 'Invitation code, if applicable' }}
            <input v-model.trim="invite" autocomplete="off">
          </label>
          <button type="submit" class="primary">{{ login ? (zh ? '登录' : 'Sign in') : register ? (zh ? '注册' : 'Create account') : (zh ? '重置密码' : 'Reset password') }}</button>
        </fieldset>
      </form>
      <SignInOptions v-if="passwordFirst" />
      <div v-if="policy.turnstile_enabled" v-show="!publicLogin || verifying" class="verification">
        <p v-if="!publicLogin">{{ zh ? '提交时将进行 Cloudflare Turnstile 人机验证。' : 'Cloudflare Turnstile verifies you are human when you submit.' }}</p>
        <div v-show="verifying" ref="challenge" />
      </div>
      <div v-if="busy" role="status">{{ zh ? '处理中…' : 'Working…' }}</div>
      <div v-else-if="error" role="alert">{{ problem }}
        <button type="button" @click="emit('reload')">{{ zh ? '重新加载登录方式' : 'Reload sign-in options' }}</button>
      </div>
      <div v-else-if="reset" role="status">{{ zh ? '密码已更新，请重新登录。' : 'Password updated. Sign in again.' }}</div>
      <div class="links">
        <button v-if="login && access.register" type="button" :disabled="busy" @click="switchMode('register')">{{ zh ? '使用邮箱注册' : 'Sign up with email' }}</button>
        <button v-if="login && access.recover" type="button" :disabled="busy" @click="switchMode('reset_password')">{{ zh ? '忘记密码？' : 'Forgot password?' }}</button>
        <button v-if="!login" type="button" :disabled="busy" @click="switchMode('login')">{{ zh ? '返回登录' : 'Back to sign in' }}</button>
      </div>
      <p v-if="login && policy.registration_enabled && !access.register">
        {{ zh ? '邮箱注册暂不可用。' : 'Email sign-up is currently unavailable.' }}
        <button type="button" :disabled="busy" @click="emit('reload')">{{ zh ? '重试' : 'Retry' }}</button>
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
