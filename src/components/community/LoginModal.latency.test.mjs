import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./LoginModal.vue', import.meta.url), 'utf8')
const submit = source.slice(source.indexOf('async function submit()'), source.indexOf('async function sendResetCode()'))

test('密码登录成功即通知页面并关闭，失败保留表单，不依赖定时器', async () => {
  for (const ok of [true, false]) {
    const events = []
    let request
    const values = {
      mode: { value: 'login' }, account: { value: 'demo' }, password: { value: 'example' },
      hasWhitelist: {}, error: {}, loading: {}, message: {}, loginCountry: { value: 'CN' },
      getApiUrl: url => url, getTenantHeaders: () => ({}), translateUi: key => key,
      fetch: async (url, options) => {
        request = { url, priority: options.priority }
        return { ok, json: async () => ok ? { token: 'test', user: {} } : { error: 'invalid_credentials' } }
      },
      completeSignupSurvey: async () => {}, persistAuthSession: (token, user, options) => events.push(options?.verified ? 'verified' : 'session'),
      localStorage: { removeItem() {} }, clearWorkflowSession: () => events.push('cleared'),
      emit: name => events.push(name), close: () => events.push('close'), setTimeout: () => events.push('timer')
    }
    await new Function(...Object.keys(values), submit + '\nreturn submit()')(...Object.values(values))
    assert.deepEqual(request, { url: '/api/auth/login', priority: 'high' })
    assert.deepEqual(events, ok ? ['verified', 'cleared', 'login-success', 'close'] : [])
    assert.equal(values.loading.value, false)
    if (!ok) assert.equal(values.error.value, 'auth.invalidCredentials')
  }
})

test('首页打开登录弹窗就异步预加载画布，不阻塞登录提交', () => {
  const onOpen = source.slice(source.indexOf('watch(() => props.modelValue'), source.indexOf('// 加载注册设置'))
  assert.match(onOpen, /window\.location\.pathname === '\/'/)
  assert.match(onOpen, /void import\('@\/views\/Canvas\.vue'\)\.catch/)
  assert.doesNotMatch(submit, /await import\('@\/views\/Canvas\.vue'\)/)
})
