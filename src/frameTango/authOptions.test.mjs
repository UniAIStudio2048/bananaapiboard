import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameAuthOptions, checkResult } from './authOptions.js'

test('refresh, missing policy or policy failure never exposes stale capabilities', () => {
  const policy = { registration_enabled: true, registration_mode: 'email', turnstile_enabled: false,
    email_registration_enabled: true, email_send_enabled: true, google_enabled: true, google_client_id: 'public-id' }
  for (const result of [frameAuthOptions(null), frameAuthOptions(policy, true), frameAuthOptions(policy, false, true)]) {
    assert.deepEqual(result, { register: false, recover: false, google: false, auto: false, blocked: true })
  }
})

const policy = { registration_mode: 'email', registration_enabled: true, google_enabled: true,
  google_client_id: 'public-id', google_auto_register: true, turnstile_enabled: false,
  email_registration_enabled: false, email_send_enabled: false }

test('Google is independent from mail and its creation policy is separate from sign-in', () => {
  assert.deepEqual(frameAuthOptions(policy), { google: true, auto: true, register: false, recover: false, blocked: false })
  for (const changes of [{ registration_enabled: false }, { google_auto_register: false }]) {
    const options = frameAuthOptions({ ...policy, ...changes })
    assert.ok(options.google && !options.auto)
  }
  assert.equal(frameAuthOptions({ ...policy, google_client_id: '' }).google, false)
})

test('no unverified email sign-up or fallback through missing capability flags', () => {
  const mail = { ...policy, email_send_enabled: true, email_registration_enabled: true }
  assert.ok(frameAuthOptions(mail).register)
  assert.ok(frameAuthOptions({ ...mail, registration_enabled: false }).recover)
  for (const changes of [{ email_send_enabled: false }, { email_registration_enabled: undefined },
    { registration_mode: 'none' }, { registration_enabled: false }, { turnstile_enabled: undefined }]) {
    assert.equal(frameAuthOptions({ ...mail, ...changes }).register, false)
  }
  const gated = { ...mail, turnstile_enabled: true, turnstile_ready: true, turnstile_site_key: 'public-site' }
  assert.equal(frameAuthOptions(gated).blocked, false)
  for (const changes of [{ turnstile_ready: false }, { turnstile_site_key: '' }, { turnstile_enabled: 'false' }]) {
    assert.ok(frameAuthOptions({ ...gated, ...changes }).blocked)
  }
})

test('never accept incomplete success responses', () => {
  for (const action of ['google', 'login', 'register']) {
    assert.throws(() => checkResult(action, { success: true }))
    assert.throws(() => checkResult(action, { token: 'mock' }))
    checkResult(action, { token: 'mock', user: { id: 1 } })
  }
  for (const action of ['email_register', 'email_reset', 'reset_password']) {
    assert.throws(() => checkResult(action, {}))
    checkResult(action, { success: true })
  }
})
