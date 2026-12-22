import test from 'node:test'
import assert from 'node:assert/strict'
import { shareNodeRequest } from './nodeRequests.js'

test('同一挂载批次跨帧共享，账号、租户、资源和接口隔离，失败不缓存', async () => {
  let calls = 0
  const load = async () => ++calls
  const get = (path = 'a', user = 'u', tenant = 't') => shareNodeRequest(path, { user, tenant }, load)
  assert.deepEqual(await Promise.all([get(), get()]), [1, 1])
  assert.equal(await get(), 1)
  assert.equal(await get('b'), 2)
  assert.equal(await get('a', 'v'), 3)
  assert.equal(await get('a', 'u', 'other'), 4)
  await assert.rejects(shareNodeRequest('retry', {}, async () => { throw new Error('retry') }))
  assert.equal(await shareNodeRequest('retry', {}, load), 5)
})
