import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { currentLanguage, registerFrameTangoMessages } from '../../i18n/index.js'
import en from '../../i18n/locales/en.js'
import english from '../../frameTango/en.json' with { type: 'json' }
import chinese from '../../frameTango/zh-CN.json' with { type: 'json' }

const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === '@/config/tenant') return { shortCircuit: true, url: 'data:text/javascript,export const getApiUrl=()=>{},getTenantHeaders=()=>{}' }
    if (id === '@/i18n') return next(new URL('../../i18n/index.js', import.meta.url).href, context)
    if (id === '@/utils/signupSurvey') return next(new URL('../../utils/signupSurvey.js', import.meta.url).href, context)
    return next(id, context)
  },
  load(url, context, next) {
    if (!url.endsWith('/SignupSurveyDialog.vue')) return next(url, context)
    const { descriptor } = parse(readFileSync(new URL(url), 'utf8'), { filename: url })
    return { format: 'module', shortCircuit: true, source: compileScript(descriptor, { id: url, inlineTemplate: true }).content }
  }
})
const { default: Dialog } = await import('./SignupSurveyDialog.vue')
hooks.deregister()

const codes = ['search', 'ai', 'douyin', 'xiaohongshu', 'bilibili', 'xianyu', 'wechat', 'friend', 'other']
const zh = ['搜索引擎', 'AI 助手', '抖音', '小红书', 'B站', '闲鱼', '微信', '朋友推荐', '其他']
const englishSources = ['Search engine', 'AI assistant', 'Douyin', 'RedNote (Xiaohongshu)', 'Bilibili', 'Xianyu', 'WeChat', 'A friend', 'Other']

async function survey(brand, language, expected) {
  currentLanguage.value = language
  const app = createSSRApp(Dialog)
  app.config.globalProperties.$frameTango = brand
  app.component('FrameLanguage', () => null)
  const context = {}
  await renderToString(app, context)
  const html = context.teleports.body
  assert.doesNotMatch(html, /uiMessages\.|signupSurvey\.|Station B|little red book/)
  const options = [...html.matchAll(/<label[^>]*>([\s\S]*?)<\/label>/g)]
  assert.deepEqual(options.map(([, content]) => content.match(/value="([^"]+)"/)[1]), codes)
  assert.deepEqual(options.map(([, content]) => content.replace(/<[^>]+>/g, '').trim()), expected)
  assert.match(html, language === 'en' ? />Skip<.*>Submit</s : />跳过<.*>提交</s)
}

test('domestic survey keeps the original source codes and Chinese labels', () => survey(false, 'zh-CN', zh))
test('FrameTango survey localizes all nine choices without changing their values', async () => {
  registerFrameTangoMessages(en, english, chinese)
  await survey(true, 'en', englishSources)
  await survey(true, 'zh-CN', zh)
})
