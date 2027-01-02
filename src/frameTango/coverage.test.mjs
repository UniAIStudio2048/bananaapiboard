import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { LANGUAGE_CODES, currentLanguage } from '../i18n/index.js'
import { localizeComponent } from '../../scripts/frameTango.mjs'
import english from './labels.json' with { type: 'json' }
import zh from './zh-CN.json' with { type: 'json' }
import en from './en.json' with { type: 'json' }
import { loadOverlay, ui, formatLabel } from './ui.js'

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
