import { trackSignup } from './siteAnalytics.js'

// 邮箱注册服务在校验邀请码和账号冲突之前已消费验证码。短信注册事务会回滚。
export function consumedEmailCode(code) {
  return ['invite_code_required', 'invalid_invite_code_format', 'invalid_invite_code', 'username_exists', 'email_exists'].includes(code)
}

export function signupFailureStep(code) {
  return ['invalid_sms_code', 'invalid_email_code', 'email_code_required'].includes(code)
    ? 'verify_failed' : 'submit_failed'
}

// 验证和注册共用一个请求。只记录明确的验证结果，其他错误不推断为验证码错误。
export async function submitSignup(request, needsCode) {
  trackSignup('submit')
  if (needsCode) trackSignup('verify')
  try {
    const result = await request()
    if (result.ok === false) {
      const data = await result.clone().json().catch(() => ({}))
      trackSignup(signupFailureStep(data.error))
    } else if (needsCode) trackSignup('verified')
    return result
  } catch (error) {
    trackSignup(signupFailureStep(error.code))
    throw error
  }
}

export function eligibleForGuide(user, now = Date.now()) {
  const at = Number(user?.created_at)
  return !!user?.id && user.role === 'user' && !user.disabled && at > 0 && at <= now && now-at < 7*86400000
}
