import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { localizeComponent } from '../../scripts/frameTango.mjs'
import { english, ui } from './ui.js'
import { LANGUAGE_CODES, currentLanguage } from '../i18n/index.js'
import labels from './labels.json' with { type: 'json' }

test('only the three marked model labels follow the current canvas language', t => {
  const previous = currentLanguage.value
  t.after(() => { currentLanguage.value = previous })
  const names = ['Seedream 5.0 Pro', 'Seedance 2.5', 'Seedance 2.0']
  for (const lang of LANGUAGE_CODES) {
    currentLanguage.value = lang
    for (const name of names) {
      const source = name + ' · NSFW Support'
      const label = ui(source)
      assert.ok(label.startsWith(name + ' · ') && label.includes('NSFW'), lang)
      assert.equal(label === source, lang === 'en', lang)
      if (lang === 'zh-CN') assert.equal(label, name + ' · NSFW 支持')
      assert.equal(ui(label), label)
      assert.equal(ui(name), name)
    }
    for (const other of ['Seedance 2.0 （支持真人角色库）', 'Other · NSFW Support', 'seedance-2.0-stars', null]) {
      assert.equal(ui(other), lang === 'en' ? english(other) : other)
    }
  }
})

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
  assert.match(read('./FrameLanguage.vue'), /<LanguageSwitcher/)
  assert.match(read('../components/LanguageSwitcher.vue'), /LANGUAGE_CODES.map/)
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

test('Muse text2video uses a video label and leaves speech models intact', async () => {
  const { museModes } = await import('../utils/museVideo.js')
  const mode = museModes({}).find(m => m.value === 'text2video')
  assert.equal(english(mode.label), 'Text to Video')
  assert.equal(english('Breeze 2 语音合成'), 'Breeze 2 Text to Speech')
  assert.equal(english('Qwen 语音合成'), 'Qwen Text to Speech')
})

test('speech tabs, default voice and prompt examples follow the language without translating inputs', async t => {
  const previous = currentLanguage.value
  t.after(() => { currentLanguage.value = previous })
  const { seedModes, qwenModes } = await import('../utils/speechInput.js')
  const compile = file => localizeComponent(readFileSync(new URL('../components/canvas/' + file, import.meta.url), 'utf8'), 'bananaapiboard/src/components/canvas/' + file).code
  const controls = compile('SpeechControls.vue')
  const audio = compile('nodes/AudioNode.vue')
  assert.ok(controls.includes('{{ $ft(label) }}'))
  assert.ok(controls.includes("update('mode', id)"))
  assert.ok(controls.includes("$ft('自动音色')"))
  assert.ok(!controls.includes('$ft(selectedVoiceLabel)'))
  assert.ok(!audio.includes('$ft(musicPrompt)'))
  assert.equal(audio.match(/\$ft\(audioPromptPlaceholder\)/g)?.length, 3)
  const examples = [...audio.matchAll(/: '(示例：[^']+|输入 15–200[^']+|添加或连接一段单人[^']+)'/g)].map(m => m[1])
  assert.equal(examples.length, 7)
  for (const label of [...Object.values(seedModes), ...Object.values(qwenModes), '自动音色', ...examples]) {
    currentLanguage.value = 'en'
    assert.doesNotMatch(ui(label), /\p{Script=Han}/u)
    currentLanguage.value = 'zh-CN'
    assert.equal(ui(label), label)
  }
})

test('only missing node labels follow the locale, keeping edits and references intact', () => {
  for (const kind of ['Text','Video','Audio','Image']) {
    const file = 'bananaapiboard/src/components/canvas/nodes/' + kind + 'Node.vue'
    const { code } = localizeComponent('<template>{{ localLabel }} {{ data.label }} {{ prompt }}</template>', file)
    assert.ok(code.includes("data.label ? localLabel : $t('canvas.nodes." + kind.toLowerCase() + "')"))
    assert.ok(code.includes('{{ data.label }} {{ prompt }}'))
  }
})

test('only untouched FrameTango untitled tabs retain their translated title after session restore', () => {
  const read = name => readFileSync(new URL('../stores/canvas/' + name + '.js', import.meta.url), 'utf8')
  const extract = (source, name, indent) => {
    const start = source.indexOf('function ' + name + '(')
    const end = source.indexOf('\n' + ' '.repeat(indent) + '}', start)
    assert.ok(start >= 0 && end > start)
    return source.slice(start, end + indent + 2)
  }
  const store = read('canvasStore')
  const functions = ['exportWorkflowSession', 'restoreWorkflowSession', 'updateTabName'].map(name => extract(store, name, 2))
  functions.push(extract(read('workflowAutoSave'), 'buildSessionPayload', 0))
  const run = new Function('brand', `
    const workflowTabs = { value: [
      {id: 'a', name: '新建工作流', defaultTitle: '新建工作流'},
      {id: 'b', name: '新建工作流', defaultTitle: '新建工作流'},
      {id: 'c', name: '新建工作流'},
      {id: 'd', name: '新建工作流', workflowId: 3, defaultTitle: '新建工作流'}
    ] }
    const activeTabId = {value:'a'}, nodes = {value:[]}, edges = {value:[]}, viewport = {}, maxTabs = 10
    const toRaw = v => v, cleanNodeData = toRaw, cleanEdges = toRaw, getCurrentUserId = () => 1, switchToTab = () => {}
    ${functions.join('\n').replaceAll("import.meta.env?.VITE_FRAMETANGO === '1'", 'brand')}
    updateTabName('b', 'mine')
    updateTabName('b', '新建工作流')
    restoreWorkflowSession(JSON.parse(JSON.stringify(buildSessionPayload(exportWorkflowSession()))))
    return workflowTabs.value
  `)
  assert.deepEqual(run(true).map(tab => tab.defaultTitle), ['新建工作流', undefined, undefined, undefined])
  assert.ok(run(false).every(tab => !tab.defaultTitle))
})
