import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { localizeComponent } from '../../scripts/frameTango.mjs'
import { english } from './ui.js'
import labels from './labels.json' with { type: 'json' }

test('display labels are localized without modifying user data or form behavior', () => {
  const source = `<template><button title="保存" @click="submit('保存')">保存</button>
    <input v-model="name" placeholder="用户名">
    {{ prompt }} {{ user.name }} {{ project.title }} {{ model.label }}
    <option value="保存">保存</option></template>`
  const {code} = localizeComponent(source, 'bananaapiboard/src/views/Login.vue')
  assert.match(code, /\$ft\('保存'\)/)
  assert.match(code, /\$ft\(model.label\)/)
  for (const value of ['@click="submit(\'保存\')"', 'v-model="name"', '{{ prompt }}', '{{ user.name }}', '{{ project.title }}', 'value="保存"']) assert.ok(code.includes(value))
  assert.equal(english('用户名'), 'Username')
  assert.equal(english('用户名或密码错误'), 'Incorrect username or password.')
  assert.equal(english('画面中的角色'), '画面中的角色')
  assert.equal(english('model-ID_原始'), 'model-ID_原始')
  assert.equal(english('toString'), 'toString')
  for (const [source, target] of Object.entries(labels)) {
    assert.doesNotMatch(target, /\p{Script=Han}/u, source)
    assert.equal(source.split('@@').length, target.split('@@').length, source)
  }
})

test('login has an accessible language switch behind the brand flag', () => {
  const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8')
  assert.match(read('../../vite.config.js'), /VITE_FRAMETANGO/)
  assert.match(read('../components/community/LoginModal.vue'), /<FrameLanguage/)
  assert.match(read('./FrameLanguage.vue'), /type="button" lang="en" :aria-pressed/)
  assert.match(read('./FrameLanguage.vue'), /type="button" lang="zh-CN" :aria-pressed/)
})

test('new secondary nodes use localized default labels without rewriting provided titles', () => {
  const src = readFileSync(new URL('../stores/canvas/canvasStore.js', import.meta.url), 'utf8')
  const start = src.indexOf('function getDefaultTitle(')
  const end = src.indexOf('\n  }', start)
  const code = src.slice(start, end + 4)
  const getTitle = brand => new Function('t', code.replace("import.meta.env?.VITE_FRAMETANGO === '1'", String(brand)) + '\nreturn getDefaultTitle')(key => key)
  assert.equal(getTitle(true)('preview-output'), 'canvas.nodeConfig.previewOutput.label')
  assert.equal(getTitle(true)('llm'), 'canvas.templates.nodeTitle.promptOptimize')
  assert.equal(getTitle(false)('preview-output'), '预览输出')
  assert.equal(getTitle(false)('llm'), '节点')
  assert.match(src, /title: node.title \|\| getDefaultTitle\(node.type\)/)
})

test('authentication keeps the brand return without a guest template link', () => {
  const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8')
  const page = read('../views/Auth.vue')
  assert.match(page, /<RouterLink to="\/"[^>]*>← FrameTango<\/RouterLink>/)
  for (const source of [page, read('./FrameAuthForm.vue'), read('../components/community/LoginModal.vue')]) {
    assert.doesNotMatch(source, /:href="guestReturn"|访客预览模板|Preview templates as a guest/)
  }
})
