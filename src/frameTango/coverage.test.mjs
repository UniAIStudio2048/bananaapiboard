import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { LANGUAGE_CODES, currentLanguage } from '../i18n/index.js'
import { localizeComponent } from '../../scripts/frameTango.mjs'
import english from './labels.json' with { type: 'json' }
import zh from './zh-CN.json' with { type: 'json' }
import en from './en.json' with { type: 'json' }
import { loadOverlay, ui, formatLabel, validationMessage } from './ui.js'

function flat(catalog, prefix = '', out = {}) {
  for (const [name, value] of Object.entries(catalog)) {
    if (typeof value === 'string') out[prefix + name] = value
    else if (value && typeof value === 'object') flat(value, prefix + name + '.', out)
  }
  return out
}
const pack = async lang => flat((await import(`../i18n/locales/${lang}.js`)).default)
const reference = { ...await pack('zh-CN'), ...zh }
const placeholders = text => text.match(/\{\w+\}|@@/g)?.sort() ?? []
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const copy = new Set()
const files = ['views/Auth.vue', 'views/Canvas.vue', 'views/User.vue', 'views/Packages.vue']
for (const dir of ['components/auth', 'components/canvas', 'components/payment']) {
  for (const file of readdirSync(new URL('../' + dir, import.meta.url), { recursive: true })) {
    if (file.endsWith('.vue')) files.push(dir + '/' + file)
  }
}
for (const file of files) {
  const { code } = localizeComponent(read(file), 'bananaapiboard/src/' + file)
  for (const [, key] of code.matchAll(/(?:\$ft|ftUi|ftFormat|\$ftFormat)\('((?:\\.|[^'\\])*)'/g)) {
    copy.add(key.replaceAll('\\n', '\n').trim())
  }
}
for (const file of ['FrameAuthForm', 'GoogleButton']) {
  for (const [, key] of read('frameTango/' + file + '.vue').matchAll(/\bui\('([^']+)'\)/g)) copy.add(key)
}

for (const lang of LANGUAGE_CODES) {
  test(`${lang}: FrameTango catalog and ${copy.size} literal labels from ${files.length} components`, async () => {
    const base = await pack(lang)
    const extra = lang === 'zh-CN' ? zh : lang === 'en' ? en : await loadOverlay(lang)
    const messages = { ...base, ...extra }
    for (const [key, source] of Object.entries(reference)) {
      assert.ok(messages[key]?.trim(), key)
      if (!/^user\.(exchangeRateHint|enterTransferAmount|minTransferAmount|customAmountHint|minRechargeAmount|maxRechargeAmount)$/.test(key)) {
        assert.deepEqual(placeholders(messages[key]), placeholders(source), key)
      }
    }
    for (const [key, text] of Object.entries(messages)) assert.ok(!text.includes('¥'), key)
    currentLanguage.value = lang
    const labels = lang === 'zh-CN' ? null : lang === 'en' ? english :
      (await import(`./locales/${lang}.js`)).default.labels
    for (const key of copy) {
      if (labels) assert.ok(labels[key]?.trim(), key)
      assert.deepEqual(placeholders(ui(key)), placeholders(key), key)
    }
    if (!lang.startsWith('zh') && lang !== 'ja') assert.doesNotMatch(ui('画布助手'), /\p{Script=Han}/u)
    if (lang !== 'en') assert.notEqual(ui('使用邮箱注册'), english['使用邮箱注册'])
    assert.equal(ui('Seedance 2.0'), 'Seedance 2.0')
    assert.equal(ui('My project · 我的作品'), 'My project · 我的作品')
    assert.ok(formatLabel('@@', '用户的原始提示词').includes('用户的原始提示词'))
  })
}

test('brand overlays translate dynamic model, director, agent, account and safety copy', async () => {
  for (const lang of LANGUAGE_CODES.filter(l => !['zh-CN', 'en'].includes(l))) {
    currentLanguage.value = lang
    const extra = await loadOverlay(lang)
    const messages = { ...await pack(lang), ...extra }
    const enMessages = { ...await pack('en'), ...en }
    for (const key of ['canvas.nodeConfig.directorStudio.label', 'canvas.nodeConfig.directorStudio.desc',
      'uiMessages.md329f1d67585', 'uiMessages.mc54d2d8aaf79', 'frameSafety.edit', 'frameSafety.categories']) {
      assert.ok(messages[key]?.trim(), lang + ' ' + key)
      assert.notEqual(messages[key], enMessages[key], lang + ' ' + key)
    }
    for (const key of ['关闭', '已超时', '历史会话读取失败', '整理画布 Shift+Alt+F', '书架', '出租车', '病房',
      '伸手握手', '1 张图片作为首帧', 'Seedance 视频编辑模式至少需要一个参考视频', '音轨', '参考']) {
      assert.notEqual(ui(key), english[key], lang + ' ' + key)
    }
    assert.match(ui('整理画布 Shift+Alt+F'), /Shift\+Alt\+F/)
    assert.doesNotMatch(ui('操作未完成 · E_TEST_429'), /操作未完成|Action failed/)
    assert.match(ui('操作未完成 · E_TEST_429'), /E_TEST_429/)
    assert.equal(ui('network_error'), ui('网络错误'))
    assert.equal(ui('invalid_credentials'), ui('用户名或密码错误'))
    assert.equal(ui('Seedance 2.5 · NSFW Support').split(' · ')[0], 'Seedance 2.5')
    if (!lang.startsWith('zh') && lang !== 'ja') {
      const { labels } = (await import(`./locales/${lang}.js`)).default
      for (const [key, text] of Object.entries({ ...messages, ...labels })) assert.doesNotMatch(text, /\p{Script=Han}/u, key)
    }
  }
})

test('open Seedance validations follow language changes and preserve real quantities and required words', async () => {
  const count = validationMessage('参考图片数量不能超过12张，当前15张')
  const keyword = validationMessage('Seedance 2.5 视频编辑提示词需包含“编辑视频、增加/加上、删除/去掉、修改/替换/改成”等关键词')
  for (const lang of LANGUAGE_CODES) {
    if (!['zh-CN', 'en'].includes(lang)) await loadOverlay(lang)
    currentLanguage.value = lang
    assert.match(count.value, /12.*15/)
    assert.match(keyword.value, /编辑视频/)
    if (lang !== 'en') assert.doesNotMatch(count.value, /number of references/)
    for (const model of ['Seedance 2.5  （支持真人角色库）', 'Fish Audio 声音克隆', 'Qwen 语音合成']) {
      assert.ok(ui(model).startsWith(model.split(' ')[0]))
      if (lang !== 'en') assert.notEqual(ui(model), english[model])
    }
  }
})
