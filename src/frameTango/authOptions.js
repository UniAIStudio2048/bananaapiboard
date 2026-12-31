// The brand gateway blocks email resets. Email verification settings only describe sign-up.
export function frameAuthOptions(policy, loading, error) {
  const ready = !loading && !error
  return {
    register: ready && policy?.registration_enabled === true,
    recover: ready && Array.isArray(policy?.sms?.retrieve) && policy.sms.retrieve.length > 0
  }
}
