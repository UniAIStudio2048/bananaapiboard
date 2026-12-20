import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('首页仅租户级展示内容省去会话校验，个性化内容仍使用当前账号', async () => {
  const source = readFileSync(new URL('./community.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '')
  const requests = []
  const tenant = { 'X-Tenant-ID': 'demo', 'X-Tenant-Key': 'demo-key' }
  const load = new Function('fetch', 'getApiUrl', 'getTenantHeaders', 'localStorage', source +
    '\nreturn [getBanners, getHomeNotices, getCategories, getTemplates, getSectionNames, getWorks, getMyFavorites]')
  const calls = load(async (url, { headers }) => {
    requests.push(headers)
    return { ok: true, headers: new Headers(), text: async () => '' }
  }, path => path, () => ({ ...tenant }), { getItem: () => 'example' })
  for (const fn of calls) await fn()
  assert.deepEqual(requests.slice(0, 5), Array(5).fill(tenant))
  assert.deepEqual(requests.slice(5), Array(2).fill({ ...tenant, Authorization: 'Bearer example' }))
})

test('启动时直接复用用户信息中的邀请码，登录事件监听不等待首页请求', () => {
  const app = readFileSync(new URL('../App.vue', import.meta.url), 'utf8')
  assert.equal(app.includes('/api/user/invite-code'), false)
  assert.ok(app.includes('me.value?.invite_code'))
  const mounted = app.slice(app.indexOf('onMounted('), app.indexOf('onUnmounted(() =>'))
  assert.ok(mounted.includes("addEventListener('auth-session-updated'"))
  assert.equal(mounted.split("addEventListener('auth-session-updated'")[0].includes('await Promise.all'), false)
})
