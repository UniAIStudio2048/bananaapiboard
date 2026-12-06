import test from 'node:test'
import assert from 'node:assert/strict'
import { EDU_RETURN_KEY, activeImpersonation, endImpersonation, readReturnSession, startImpersonation } from './eduImpersonation.js'
import { canOpenEduConsole } from './eduEntry.js'

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return { getItem: key => data.has(key) ? data.get(key) : null, setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key), data }
}

function persistInto(storage) {
  return (token, user = null) => {
    if (token) storage.setItem('token', token); else storage.removeItem('token')
    if (user) storage.setItem('user', JSON.stringify(user)); else storage.removeItem('user')
  }
}

test('入口只对机构主账号和老师显示', () => {
  assert.equal(canOpenEduConsole(null), false)
  assert.equal(canOpenEduConsole({ is_subuser: false }), false)
  assert.equal(canOpenEduConsole({ is_subuser: false, edu: null }), false)
  assert.equal(canOpenEduConsole({ is_subuser: false, edu: { role: 'teacher' } }), true)
  assert.equal(canOpenEduConsole({ is_subuser: false, edu: { role: 'owner' } }), true)
  assert.equal(canOpenEduConsole({ is_subuser: true, edu: { role: 'teacher' } }), false)
  assert.equal(canOpenEduConsole({ is_subuser: false, edu: { role: 'student' } }), false)
})

test('切换到学生：先用老师会话签发，成功后才暂存老师会话并写入学生会话', async () => {
  const storage = memoryStorage({ token: 'teacher-token', user: JSON.stringify({ id: 't1', username: 'teacher' }) })
  const calls = []
  await assert.rejects(startImpersonation({ studentId: 's1', storage, persistSession: persistInto(storage), request: async () => { throw new Error('forbidden') } }))
  assert.equal(storage.getItem('token'), 'teacher-token', '签发失败不影响老师会话')
  assert.equal(readReturnSession(storage), null)

  await startImpersonation({ studentId: 's/1', storage, persistSession: persistInto(storage), request: async (path, options) => { calls.push([path, options.method, storage.getItem('token')]); return { token: 'student-token', user: { id: 's1', username: 'stu' } } } })
  assert.deepEqual(calls, [['/api/edu/students/s%2F1/impersonate', 'POST', 'teacher-token']])
  assert.equal(storage.getItem('token'), 'student-token')
  assert.equal(readReturnSession(storage).token, 'teacher-token')
  assert.equal(activeImpersonation('s1', storage).student.username, 'stu')
  assert.equal(activeImpersonation('t1', storage), null, '已回到老师账号时不显示横幅')
})

test('返回老师账号：作废学生会话并恢复老师会话；老师会话失效时退出登录', async () => {
  const storage = memoryStorage({ token: 'student-token', user: JSON.stringify({ id: 's1' }), [EDU_RETURN_KEY]: JSON.stringify({ token: 'teacher-token', user: { id: 't1' } }) })
  const ended = []
  const result = await endImpersonation({ storage, persistSession: persistInto(storage), request: async (path) => { ended.push([path, storage.getItem('token')]) }, getMe: async () => ({ id: storage.getItem('token') === 'teacher-token' ? 't1' : 'x' }) })
  assert.deepEqual(ended, [['/api/edu/impersonation/end', 'student-token']])
  assert.equal(result.restored, true)
  assert.equal(storage.getItem('token'), 'teacher-token')
  assert.equal(storage.getItem(EDU_RETURN_KEY), null)

  const expired = memoryStorage({ token: 'student-token', [EDU_RETURN_KEY]: JSON.stringify({ token: 'old', user: { id: 't1' } }) })
  const fallback = await endImpersonation({ storage: expired, persistSession: persistInto(expired), request: async () => { throw new Error('offline') }, getMe: async () => null })
  assert.equal(fallback.restored, false)
  assert.equal(expired.getItem('token'), null)
})
