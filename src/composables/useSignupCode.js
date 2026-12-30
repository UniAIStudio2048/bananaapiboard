import { computed, onUnmounted, ref, watch } from 'vue'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { currentLanguage, t } from '@/i18n'
import { consumedEmailCode } from '@/utils/signupJourney'
import { trackSignup } from '@/utils/siteAnalytics'

// 一个倒计时只属于一次打开的表单、一个收件地址和一种用途。服务端始终负责限流。
export function useSignupCode(fullEmail, emailCode, error, mode, resetMode, visible = () => true) {
  const sendingCode = ref(false)
  const countdown = ref(0)
  const codeSent = computed(() => countdown.value > 0)
  const sent = ref(false)
  let timer, version = 0
  function reset() {
    version++
    clearInterval(timer)
    countdown.value = 0
    sendingCode.value = sent.value = false
    emailCode.value = ''
  }
  watch([fullEmail, mode, resetMode, visible], reset)
  onUnmounted(reset)

  function start(seconds) {
    const until = Date.now() + seconds * 1000
    countdown.value = seconds
    clearInterval(timer)
    timer = setInterval(() => {
      countdown.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      if (!countdown.value) clearInterval(timer)
    }, 500)
  }

  async function sendVerificationCode() {
    if (sendingCode.value || codeSent.value) return
    const email = fullEmail.value
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      error.value = t('auth.invalidEmail')
      return
    }
    const current = version
    const type = resetMode.value ? 'reset_password' : 'register'
    sendingCode.value = true
    sent.value = false
    error.value = ''
    if (type === 'register') trackSignup('code_request')
    try {
      const response = await fetch(getApiUrl('/api/email/send-verification-code'), {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: { ...getTenantHeaders({ includeLanguage: true }), 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, type })
      })
      const data = response.ok ? null : await response.json().catch(() => ({}))
      if (current !== version) return
      if (!response.ok) {
        const limited = response.status === 429
        if (type === 'register') trackSignup(limited ? 'send_limited' : 'send_failed')
        if (limited) start(Number(data?.retry_after) || 60)
        error.value = data?.message || t('auth.networkError')
        return
      }
      if (type === 'register') trackSignup('code_sent')
      sent.value = true
      emailCode.value = ''
      start(60)
    } catch {
      if (current !== version) return
      if (type === 'register') trackSignup('send_failed')
      error.value = t('auth.networkError')
    } finally {
      if (current === version) sendingCode.value = false
    }
  }
  const sentHint = computed(() => currentLanguage.value === 'zh-CN' && !resetMode.value
    ? '验证码已发送，请检查收件箱和垃圾邮件。倒计时结束后可重新发送。'
    : t('uiMessages.m4d111e7693c1'))

  function showCodeError(data) {
    const invalid = data.error === 'invalid_email_code'
    if (!invalid && !consumedEmailCode(data.error)) return false
    emailCode.value = ''
    sent.value = false
    const reason = data.message || t(invalid ? 'auth.invalidEmailCode' : 'auth.operationFailed')
    const hint = invalid ? '请核对最新邮件，过期后可重新发送。' : '修改后请重新获取验证码。'
    error.value = currentLanguage.value === 'zh-CN' ? reason + '。' + hint : reason
    return true
  }
  return { sendVerificationCode, sendingCode, countdown, codeSent, sent, sentHint, showCodeError }
}
