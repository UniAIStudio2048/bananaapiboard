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
    if (id.startsWith('@/')) return { shortCircuit: true, url: 'data:text/javascript,export let completeSmsAuthentication,getApiUrl,getTenantHeaders,trackSignup,getSignupAttribution,completeSignupSurvey,consumedEmailCode,submitSignup' }
    if (['./language', './authOptions', './providers'].includes(id)) return next(id + '.js', context)
    return next(id, context)
  },
  load(url, context, next) {
    if (!new URL(url).pathname.endsWith('.vue')) return next(url, context)
    const { descriptor } = parse(readFileSync(new URL(url), 'utf8'), { filename: url })
    const source = compileScript(descriptor, { id: url, inlineTemplate: true }).content
    return { format: 'module', shortCircuit: true, source: `import.meta.env = { DEV: ${url.endsWith('?local')}, VITE_FRAMETANGO_LOCAL: '1' };\n` + source }
  }
})
const { default: Form } = await import('./FrameAuthForm.vue')
const { default: LocalForm } = await import('./FrameAuthForm.vue?local')
hooks.deregister()

function render(publicPage, google, locale, component = Form) {
  language.value = locale
  const policy = { google_enabled: google, google_client_id: 'test', google_auto_register: true,
    registration_enabled: true, registration_mode: 'email', email_registration_enabled: true, email_send_enabled: true,
    turnstile_enabled: true, turnstile_ready: true, turnstile_site_key: 'test' }
  return renderToString(createSSRApp(component, { publicPage, policy, access: frameAuthOptions(policy) }))
}

test('local preview sends sign-in to the official site without collecting credentials', async () => {
  for (const publicPage of [true, false]) {
    const html = await render(publicPage, true, 'zh-CN', LocalForm)
    assert.match(html, /href="https:\/\/frametango\.com\/auth".*Google 登录/s)
    assert.match(html, /<fieldset disabled[^>]*>.*type="password".*使用邮箱注册.*忘记密码/s)
    assert.doesNotMatch(html, /google-button/)
    assert.doesNotMatch(await render(publicPage, false, 'en', LocalForm), /Google/)
  }
})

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
