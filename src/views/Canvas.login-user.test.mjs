import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readCanvasSessionUser } from '../stores/canvas/canvasAuthSession.js'

const source = readFileSync(new URL('./Canvas.vue', import.meta.url), 'utf8')
const user = { id: 'a', username: 'alice', points: 42, team_points: 51 }
function fixture(getMe) {
  const state = { token: 'a-token', user: JSON.stringify(user), username: user.username, user_id: 'a', userId: 'a' }
  const localStorage = { getItem: k => state[k] ?? null }
  const me = { value: readCanvasSessionUser(localStorage) }
  const deps = {
    getMe, me, localStorage, readCanvasSessionUser, loading: {}, sessionStorage: { getItem() {}, setItem() {} },
    teamStore: { setCurrentUserId() {}, restoreSpaceState: async () => {}, globalTeamId: { value: null }, reset() {} },
    router: { replace() {}, push() {} }, console: { log() {}, warn() {}, error(e, err) { throw err } }
  }
  const script = source.slice(source.indexOf('// 加载用户信息\nasync function loadUserInfo'), source.indexOf('// 🔧 处理浏览器后退'))
  const fns = new Function(...Object.keys(deps), script + '\nreturn { loadUserInfo, handleSpaceSwitched, handleUserInfoUpdated }')(...Object.values(deps))
  return { ...deps, ...fns, state }
}

test('登录资料可立即显示，个人空间不沿用旧团队积分，刷新超时不清空用户', async () => {
  const ctx = fixture(async () => null)
  assert.equal(ctx.me.value.username, 'alice')
  assert.equal(ctx.me.value.team_points, 0)
  await ctx.loadUserInfo()
  await ctx.handleUserInfoUpdated()
  await ctx.handleSpaceSwitched({ detail: { teamId: null } })
  assert.equal(ctx.me.value.points, 42)
})

test('没有会话、资料损坏或账号不一致时不使用本地资料', () => {
  for (const patch of [{ token: '' }, { user: '{' }, { user_id: 'b' }, { userId: 'b' }, { username: 'bob' }]) {
    const ctx = fixture()
    Object.assign(ctx.state, patch)
    assert.equal(readCanvasSessionUser(ctx.localStorage), null)
  }
})

test('后台更新无需阻塞已登录账号进入画布，过期响应不会覆盖新账号', async () => {
  const pending = Promise.withResolvers()
  const ctx = fixture(() => pending.promise)
  await Promise.race([ctx.loadUserInfo(), new Promise(resolve => setImmediate(resolve))])
  assert.equal(ctx.loading.value, false)
  ctx.state.token = 'b-token'
  ctx.me.value = { id: 'b', username: 'bob' }
  pending.resolve(user)
  await pending.promise
  assert.equal(ctx.me.value.id, 'b')
})

test('画布启动时将个人空间列表移出等待路径', async () => {
  const ctx = fixture(async () => user)
  let options
  ctx.teamStore.restoreSpaceState = async value => { options = value }
  await ctx.loadUserInfo()
  assert.equal(options?.deferPersonalLists, true)
})

test('切回个人空间后不接收延迟返回的团队积分', async () => {
  const pending = Promise.withResolvers()
  const ctx = fixture(() => pending.promise)
  ctx.teamStore.globalTeamId.value = 'team-a'
  const update = ctx.handleUserInfoUpdated()
  ctx.teamStore.globalTeamId.value = null
  pending.resolve(user)
  await update
  assert.equal(ctx.me.value.team_points, 0)
})
