import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
const guardSource = source.slice(source.indexOf('router.beforeEach('), source.indexOf('export default router'))
  .replace("import('@/api/client')", 'client')

function enterWithPendingCheck({ verified = true, name = 'canvas', requiresAdmin = false } = {}) {
  let token = 'login'
  const response = Promise.withResolvers()
  const actions = []
  const client = {
    hasRecentCanvasAuth: value => verified && value === token,
    fetchMeShared: () => response.promise,
    clearAuthSession() { actions.push('clear'); token = null }
  }
  const router = { beforeEach: fn => fn, replace: () => actions.push('redirect') }
  const guard = new Function('router', 'localStorage', 'client', 'console', `
    const getBrand = () => ({}), setPageTitle = () => {}, isIndexableRoute = () => false
    const isDefaultHomepage = () => false, getTenantId = () => 'tenant'
    return ${guardSource}
  `)(router, { getItem: () => token, removeItem() {} }, client, { error() {}, log() {}, warn() {} })
  const done = guard({ name, meta: { requiresAuth: true, requiresAdmin }, path: '/canvas' }, { meta: {} },
    value => actions.push(value ? 'redirect' : 'enter'))
  return { actions, response, done, changeAccount: () => { token = 'new' } }
}

for (const status of [200, 401, 'timeout']) {
  test(`账号切换后旧会话校验 ${status} 不应进入旧画布或清除新账号`, async () => {
    const ctx = enterWithPendingCheck({ verified: false })
    await new Promise(resolve => setImmediate(resolve))
    ctx.changeAccount()
    if (status === 'timeout') ctx.response.reject(new Error('timeout'))
    else ctx.response.resolve({ status, ok: status === 200 })
    await ctx.done
    assert.deepEqual(ctx.actions, ['redirect'])
  })
}

test('刚登录后进入画布无需等待第二次资料请求，后台 401 仍清理并跳转', async () => {
  const ctx = enterWithPendingCheck()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(ctx.actions, ['enter'])
  ctx.response.resolve({ status: 401 })
  await ctx.done
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(ctx.actions, ['enter', 'clear', 'redirect'])
})

test('后台校验超时或切换账号后的旧 401 都不会清除会话', async () => {
  for (const change of [false, true]) {
    const ctx = enterWithPendingCheck()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(ctx.actions, ['enter'])
    if (change) {
      ctx.changeAccount()
      ctx.response.resolve({ status: 401 })
    } else ctx.response.reject(new Error('timeout'))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(ctx.actions, ['enter'])
  }
})

test('冷启动、非画布和管理员页面仍等待服务端校验', async () => {
  for (const options of [{ verified: false }, { name: 'workflows' }, { requiresAdmin: true }]) {
    const ctx = enterWithPendingCheck(options)
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(ctx.actions, [])
    ctx.response.resolve({ status: 401 })
    await ctx.done
    assert.deepEqual(ctx.actions, ['clear', 'redirect'])
  }
})
