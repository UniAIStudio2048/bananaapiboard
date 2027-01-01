import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { frameAuthOptions } from './authOptions.js'
import { language } from './language.js'

const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) return { shortCircuit: true, url: 'data:text/javascript,export let completeSmsAuthentication,getTenantHeaders,trackSignup,getSignupAttribution,completeSignupSurvey,consumedEmailCode,submitSignup' }
    if (['./language', './authOptions', './providers'].includes(id)) return next(id + '.js', context)
    return next(id, context)
  },
  load(url, context, next) {
    if (!url.endsWith('.vue')) return next(url, context)
    const { descriptor } = parse(readFileSync(new URL(url), 'utf8'), { filename: url })
    return { format: 'module', shortCircuit: true, source: compileScript(descriptor, { id: url, inlineTemplate: true }).content }
  }
})
const { default: Form } = await import('./FrameAuthForm.vue')
hooks.deregister()

function render(publicPage, google, locale) {
  language.value = locale
  const policy = { google_enabled: google, google_client_id: 'test', google_auto_register: true,
    registration_enabled: true, registration_mode: 'email', email_registration_enabled: true, email_send_enabled: true,
    turnstile_enabled: true, turnstile_ready: true, turnstile_site_key: 'test' }
  return renderToString(createSSRApp(Form, { publicPage, policy, access: frameAuthOptions(policy) }))
}

test('public sign-in places policies and Google outside the password form before account links', async () => {
  for (const locale of ['en', 'zh-CN']) {
    const html = await render(true, true, locale)
    assert.match(html, /type="submit".*<\/form>.*class="divider".*<nav.*\/privacy.*\/terms.*google-button.*<div class="links"/s)
    assert.match(html, locale === 'en' ? />or<.*first verified Google/s : />或<.*首次通过 Google/s)
    assert.equal(html.match(/google-button/g)?.length, 1)
    assert.equal(html.match(/<nav/g)?.length, 1)
    assert.doesNotMatch(html, /Cloudflare Turnstile/)
  }
})

test('public password-only sign-in keeps policy links without a divider or idle verification notice', async () => {
  const html = await render(true, false, 'en')
  assert.match(html, /\/privacy.*\/terms/s)
  assert.doesNotMatch(html, /google-button|divider|Cloudflare Turnstile/)
})

test('the community modal retains Google first and its verification notice', async () => {
  assert.match(await render(false, true, 'en'), /<nav.*google-button.*Or use a password.*<form.*Cloudflare Turnstile/s)
})
