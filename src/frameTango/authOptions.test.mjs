import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameAuthOptions } from './authOptions.js'

test('registration is explicit and independent of password recovery', () => {
  const closed = { registration_enabled: false, registration_mode: 'none', sms: { retrieve: [] } }
  assert.deepEqual(frameAuthOptions(closed), { register: false, recover: false })
  assert.deepEqual(frameAuthOptions({ ...closed, registration_enabled: true }), { register: true, recover: false })
  assert.deepEqual(frameAuthOptions({ ...closed, registration_mode: 'email', sms: { retrieve: ['US'] } }), { register: false, recover: true })
})
test('refresh or policy failure never exposes stale capabilities', () => {
  const policy = { registration_enabled: true, sms: { retrieve: ['US'] } }
  for (const result of [frameAuthOptions(null), frameAuthOptions(policy, true), frameAuthOptions(policy, false, true)]) {
    assert.deepEqual(result, { register: false, recover: false })
  }
})
