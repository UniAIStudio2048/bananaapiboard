import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { compile } from '@vue/compiler-dom'
import * as Vue from 'vue'
import { renderToString } from '@vue/server-renderer'
import { formatPoints, formatMoney } from './utils/format.js'
import * as points from './utils/points.js'

const { template, styles } = parse(readFileSync(new URL('./App.vue', import.meta.url), 'utf8')).descriptor
const nav = template.content.match(/<nav v-if="isGlobalNavVisible"[\s\S]*?<\/nav>/)[0]

test('顶栏按可用空间收纳，文字对比度不依赖渐变背景', () => {
  assert.equal(/max-w-7xl|gradient-text|bg-gradient-|text-white/.test(nav), false)
  assert.match(styles[0].content, /var\(--theme-text-primary\)/)
  assert.match(nav, /:aria-expanded=/)
  assert.match(nav, /@keydown\.esc/)
})

async function render(me, menu) {
  const app = Vue.createSSRApp({
    render: new Function('Vue', compile(nav, { prefixIdentifiers: true }).code)(Vue),
    setup: () => ({
      me, menu, dismissMenu: () => {}, isGlobalNavVisible: true, route: { path: '/generate' },
      brandConfig: { name: 'Example Studio', logo: '/custom.svg' },
      t: key => key, translateUi: key => key, currentTheme: 'light',
      currentLanguage: 'en', LANGUAGES: { en: { nativeName: 'English' } }, LANGUAGE_CODES: ['en'],
      generateMenuItems: [], currentGenerate: { label: 'Image Generation' },
      formatPoints, formatMoney, ...points
    })
  })
  app.config.warnHandler = () => {}
  app.component('RouterLink', { props: ['to'], setup: (props, { slots }) => () => Vue.h('a', { href: props.to }, slots.default()) })
  return renderToString(app)
}

test('主导航和个人菜单保留动态品牌、完整金额及账户权限', async () => {
  const user = { id: 17, balance: 12345678901, points: 42, role: 'admin', has_subusers: true }
  const html = await render(user, 'user')
  assert.match(html, /Example Studio/)
  assert.match(html, /custom\.svg/)
  assert.equal(html.split('123456789.01').length - 1, 2)
  for (const path of ['/adminboard', '/user', '/community/users/17', '/packages', '/subuser', '/inspiration']) {
    assert.ok(html.includes('href="' + path + '"'), path)
  }
  const guest = await render(null, 'user')
  assert.match(guest, /nav.loginOrRegister/)
  assert.doesNotMatch(guest, /href="\/(adminboard|user|packages|subuser)"|nav.voucher/)
})
