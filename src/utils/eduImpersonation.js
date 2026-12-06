// 老师「以学生身份查看」：同一浏览器切换到学生会话，并暂存老师会话以便一键返回。
export const EDU_RETURN_KEY = 'edu_return_session'

export function readReturnSession(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(EDU_RETURN_KEY) || 'null')
    return value?.token && value.user?.id ? value : null
  } catch {
    return null
  }
}

// 当前登录的是被代登录的学生时返回暂存信息，否则返回 null。
export function activeImpersonation(currentUserId, storage = globalThis.localStorage) {
  const stash = readReturnSession(storage)
  return stash && currentUserId && stash.user.id !== currentUserId ? stash : null
}

export async function startImpersonation({ studentId, request, persistSession, storage = globalThis.localStorage }) {
  const teacherToken = storage.getItem('token')
  let teacherUser = null
  try { teacherUser = JSON.parse(storage.getItem('user') || 'null') } catch {}
  if (!teacherToken || !teacherUser?.id) throw new Error('teacher_session_missing')
  const issued = await request(`/api/edu/students/${encodeURIComponent(studentId)}/impersonate`, { method: 'POST' })
  if (!issued?.token || !issued.user?.id) throw new Error('impersonation_failed')
  storage.setItem(EDU_RETURN_KEY, JSON.stringify({ token: teacherToken, user: teacherUser, student: { id: issued.user.id, username: issued.user.username || '' }, started_at: Date.now() }))
  persistSession(issued.token, issued.user)
  return issued
}

export async function endImpersonation({ request, persistSession, getMe, storage = globalThis.localStorage }) {
  const stash = readReturnSession(storage)
  // 作废学生会话为尽力而为：失败也继续恢复老师会话。
  try { await request('/api/edu/impersonation/end', { method: 'POST' }) } catch {}
  storage.removeItem(EDU_RETURN_KEY)
  if (!stash) {
    persistSession(null)
    return { restored: false }
  }
  persistSession(stash.token, stash.user)
  let me = null
  try { me = await getMe(true) } catch {}
  if (!me || me.id !== stash.user.id) {
    persistSession(null)
    return { restored: false }
  }
  return { restored: true }
}
