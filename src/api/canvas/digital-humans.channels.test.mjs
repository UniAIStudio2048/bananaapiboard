import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import vm from 'node:vm'

test('视频节点只合并同账号、同租户尚未结束的渠道请求，失败后可重试', async () => {
  let token = 'a'
  let tenant = 'one'
  let calls = 0
  let ok = true
  const source = readFileSync(new URL('./digital-humans.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export /gm, '')
  const load = vm.runInNewContext(source + '\ngetDigitalHumanChannels', {
    localStorage: { getItem: () => token },
    getTenantHeaders: () => ({ tenant }),
    getApiUrl: path => path,
    fetch: async () => {
      calls++
      return { ok, json: async () => ({ message: 'retry' }) }
    }
  })
  const pending = Array.from({ length: 187 }, () => load())
  assert.equal(calls, 1)
  token = 'b'
  pending.push(load())
  tenant = 'two'
  pending.push(load())
  await Promise.all(pending)
  assert.equal(calls, 3)
  ok = false
  await assert.rejects(load(), /retry/)
  ok = true
  await load()
  assert.equal(calls, 5)
})
