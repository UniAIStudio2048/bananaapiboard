import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('./project.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '')

function fixture() {
  const state = { token: 'a', tenant: 't', calls: [], rows: [{ id: 'p', name: '默认', is_default: 1, cover_url: 'image' }] }
  const api = new Function('getApiUrl', 'getTenantHeaders', 'localStorage', 'fetch', source +
    '\nreturn { getProjectList, createProject, updateProject, deleteProject, copyProjectToSpace, transferProjectSpace }')(
    path => path, () => ({ 'X-Tenant-ID': state.tenant }), { getItem: () => state.token },
    async (url, options) => {
      state.calls.push(url)
      const data = state.rows
      if (state.delay && options.method === 'GET') await state.delay
      if (state.fail) throw new Error('offline')
      return { ok: true, json: async () => ({ success: true, data }) }
    })
  return { api, state }
}
const personal = { spaceType: 'personal', optionsOnly: true }

test('保存复用首页正在加载或刚加载完成的项目，完整列表仍可正常刷新', async () => {
  const { api, state } = fixture()
  const [home, save] = await Promise.all([api.getProjectList({ spaceType: 'personal' }), api.getProjectList(personal)])
  assert.equal(state.calls.length, 1)
  assert.equal(home.data[0].cover_url, 'image')
  assert.deepEqual(save.data, [{ id: 'p', name: '默认', is_default: 1 }])
  save.data.push({ id: 'other' })
  assert.equal((await api.getProjectList(personal)).data.length, 1)
  await api.getProjectList({ spaceType: 'personal' })
  assert.equal(state.calls.length, 2)
})

test('选择列表独立请求轻量字段，隔离租户、账号及团队', async () => {
  const { api, state } = fixture()
  await Promise.all([api.getProjectList(personal), api.getProjectList(personal)])
  assert.equal(state.calls.length, 1)
  assert.match(state.calls[0], /optionsOnly=1/)
  state.tenant = 'b'
  await api.getProjectList(personal)
  state.token = 'another'
  await api.getProjectList(personal)
  for (const teamId of ['1', '2']) await api.getProjectList({ ...personal, spaceType: 'team', teamId })
  assert.equal(state.calls.length, 5)
})

test('失败后可重试，项目变更后旧请求不能回填选项', async () => {
  const { api, state } = fixture()
  state.fail = true
  await assert.rejects(api.getProjectList(personal))
  state.fail = false
  const pending = Promise.withResolvers()
  state.delay = pending.promise
  const first = api.getProjectList(personal)
  await api.createProject({ name: 'new' })
  state.delay = null
  state.rows = [{ id: 'new' }]
  assert.equal((await api.getProjectList(personal)).data[0].id, 'new')
  pending.resolve()
  await first
  assert.equal((await api.getProjectList(personal)).data[0].id, 'new')
  for (const action of ['updateProject', 'deleteProject', 'copyProjectToSpace', 'transferProjectSpace']) {
    const count = state.calls.length
    await api[action]('p', {})
    await api.getProjectList(personal)
    assert.equal(state.calls.length, count + 2)
  }
})

test('超过五分钟的列表会重新读取', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { api, state } = fixture()
  await api.getProjectList(personal)
  t.mock.timers.tick(300001)
  state.rows = [{ id: 'updated' }]
  assert.equal((await api.getProjectList(personal)).data[0].id, 'updated')
})
