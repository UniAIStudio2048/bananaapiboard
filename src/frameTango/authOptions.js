const present = value => typeof value === 'string' && !!value.trim()

export function frameAuthOptions(policy, loading, error) {
  if (!policy || loading || error) return { blocked: true, google: false, auto: false, register: false, recover: false }
  const challenge = policy.turnstile_enabled
  const blocked = challenge !== false && !(challenge === true && policy.turnstile_ready === true && present(policy.turnstile_site_key))
  const google = !blocked && policy.google_enabled === true && present(policy.google_client_id)
  const open = policy.registration_enabled === true
  const recover = !blocked && policy.email_send_enabled === true
  return {
    blocked, google, recover,
    auto: google && open && policy.google_auto_register === true,
    register: recover && open && policy.registration_mode === 'email' && policy.email_registration_enabled === true
  }
}

export function checkResult(action, data) {
  const ok = ['google', 'login', 'register'].includes(action)
    ? present(data?.token) && data?.user?.id
    : data?.success === true
  if (!ok) throw new Error('invalid_response')
}
