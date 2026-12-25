import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { parse } from '@vue/compiler-sfc'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const controls = parse(read('./SpeechControls.vue')).descriptor
const node = parse(read('./nodes/AudioNode.vue')).descriptor.template.content

test('音色和参数入口位于模型选择器之后、字数统计之前', () => {
  const bar = node.slice(node.indexOf('<div class="control-bar">'), node.indexOf('<!-- 生成按钮 -->'))
  assert.match(bar, /class="model-selector"[\s\S]*ref="speechToolbarTarget"[\s\S]*class="char-count"/)
  assert.match(controls.template.content, /<Teleport v-if="provider && toolbarTarget" :to="toolbarTarget"/)
  assert.match(controls.template.content, /popover="auto"/)
})

test('已连接的语音参考使用可插入 @ 引用的缩略图卡片', () => {
  const template = controls.template.content
  assert.match(template, /v-for="reference in references"/)
  assert.match(template, /class="speech-reference-tag">\{\{ reference.tag \}\}/)
  assert.match(template, /@click="emit\('insertReference', reference.tag\)"/)
  assert.match(template, /<img[\s\S]*<video[\s\S]*<AudioLines[\s\S]*<FileText/)
  assert.doesNotMatch(template, /class="reference-label"/)
  assert.doesNotMatch(template, /我已获声音使用授权|emit\('consent'|accept="audio\/\*"|可提交 3–60 秒/)
  assert.doesNotMatch(node, /cloneConsent/)
  assert.match(node, /:references="speechReferenceCards"/)
})

test('音色设计隐藏名称并保留描述，和声音克隆共用底栏语言选择', () => {
  const [head, toolbar] = controls.template.content.split('class="speech-toolbar')
  assert.doesNotMatch(head, /音色名称|样本语言/)
  assert.match(node, /v-if="speech.mode === 'design'" class="prompt-area[^"]*">\s*<textarea[^>]+class="prompt-textarea"[^>]+:value="speechOptions.description"/)
  assert.match(node, /updateSpeechOptions\(\{ description: \$event.target.value \}\)/)
  const buttons = toolbar.slice(0, toolbar.indexOf('ref="parametersPanel"'))
  assert.match(buttons, /parametersLabel[\s\S]+v-if="mode === 'clone' \|\| mode === 'design'"[\s\S]+aria-label="样本语言"/)
  assert.match(buttons, /options.language \|\| 'zh'/)
  assert.match(buttons, /update\('language', \$event.target.value\)/)
  assert.match(buttons, /value="en">英文/)
})

test('音色库提供名称和 ID 搜索、真实元数据筛选及自定义 ID', () => {
  const library = parse(read('./SpeechVoiceLibrary.vue')).descriptor
  assert.match(library.template.content, /搜索名称或音色 ID/)
  assert.match(library.template.content, /v-model="language"/)
  assert.match(library.template.content, /@click="gender = id"/)
  assert.match(library.template.content, /自定义音色 ID/)
  assert.match(library.scriptSetup.content, /voice\.name, voice\.id/)
})

test('Qwen 语音合成复用音色库、数字编号和输出规格入口，提交原始 voice', () => {
  const source = controls.scriptSetup.content
  assert.ok(source.includes('getQwenVoices(catalog.value)'))
  assert.ok(source.includes('MP3 · 24 kHz'))
  assert.ok(controls.template.content.includes('v-if="speak || mode === \'tts\'" class="parameter-field"'))
  const code = source.slice(source.indexOf('function updateReferenceVoice'), source.indexOf('watch(mode'))
  const calls = []
  const setVoice = new Function('seed', 'voices', 'update', code + '\nreturn updateReferenceVoice')(
    { value: false }, { value: [{ displayId: '200005', id: 'yuxiaoyun_v3.1' }] }, (...args) => calls.push(args))
  for (const value of ['200005', 'private-voice']) setVoice({ target: { value, reportValidity: () => true } })
  assert.deepEqual(calls, [['voice', 'yuxiaoyun_v3.1'], ['voice', 'private-voice']])
})

test('空文案和未连视频的提示隐藏，其他错误仍可见', () => {
  const source = controls.scriptSetup.content
  const start = source.indexOf('const speechNotice = computed')
  const end = source.indexOf('\nconst update =', start)
  assert.ok(start >= 0 && end > start)
  const renderNotice = new Function('computed', 'props', 'error', 'video',
    source.slice(start, end) + '\nreturn speechNotice.value')
  const notice = (issue, error = '', video = false) =>
    renderNotice(read => ({ value: read() }), { issue }, { value: error }, { value: video })

  assert.equal(notice('请填写文案'), '')
  assert.equal(notice('请从节点左侧连接视频', '', true), '')
  assert.equal(notice('请从节点左侧连接视频', '请求失败', true), '请求失败')
  assert.equal(notice('请从节点左侧连接音频'), '请从节点左侧连接音频')
  assert.match(notice('', '', true), /翻配需带对白/)
  assert.equal(notice('请填写文案', '上传失败'), '上传失败')
  assert.match(controls.template.content, /v-if="provider && speechNotice"\s*>\{\{ speechNotice \}\}/)
})

test('Seed 四种模式都有单独的空态示例，翻配保留只读提示', () => {
  const audioNode = parse(read('./nodes/AudioNode.vue')).descriptor
  const source = audioNode.scriptSetup.content
  const placeholder = source.slice(source.indexOf('const audioPromptPlaceholder'), source.indexOf('const audioPromptLimit'))
  const selectExample = new Function('computed', 'speechProvider', 'speech', placeholder + '\nreturn audioPromptPlaceholder.value')
  const modes = ['generate', 'video_voiceover', 'video_dubbing', 'separate']
  const examples = modes.map(mode => selectExample(read => ({ value: read() }), { value: 'seed' }, { value: { mode } }))
  assert.equal(new Set(examples).size, modes.length)
  assert.ok(examples.every(example => example.startsWith('示例：')))
  assert.match(node, /v-if="speech.mode === 'video_dubbing'" class="prompt-area">\s*<p class="speech-mode-example">\{\{ audioPromptPlaceholder \}\}/)
  assert.match(node, /v-show="speech.mode !== 'video_dubbing'" class="prompt-area"/)
  const css = audioNode.styles.map(style => style.content).join('\n')
  assert.match(css, /\.prompt-textarea\.is-empty:empty::before\s*\{[^}]*color: var\(--canvas-text-placeholder\)/)
  assert.match(css, /\.speech-mode-example\s*\{[^}]*color: var\(--canvas-text-placeholder\)/)
})

test('音色库和自定义 ID 使用同一试听入口，生成样音需要单独确认', () => {
  const library = parse(read('./SpeechVoiceLibrary.vue')).descriptor.template.content
  assert.match(library, /v-if="previewUrl\(voice\) \|\| generatePreview"/)
  assert.match(library, /value="preview"/)
  assert.match(library, /预计消耗.*积分/)
  assert.match(library, /@click="confirmPreview"/)
})

test('音色缓存列表返回前点击试听，复用列表里已有的样音', async () => {
  const source = controls.scriptSetup.content
  const code = source.slice(source.indexOf('const previewUrls ='), source.indexOf('const selectedVoiceId ='))
  const list = Promise.withResolvers()
  const voice = 'zh_female_tuanzi_uranus_bigtts'
  const url = '/api/audio/seed/system-voice-previews/media/sample.mp3'
  const ui = new Function('props', 'seed', 'reactive', 'ref', 'apiClient', 'listSeedSystemVoicePreviews', 'requestSeedSystemVoicePreview',
    code + '\nreturn { loadPreview, previewUrls }'
  )({ model: 'seed-audio' }, { value: true }, value => value, value => ({ value }), {},
    () => list.promise, () => assert.fail('缓存命中时不应提交生成'))
  const playback = ui.loadPreview(voice, true)
  list.resolve({ [voice]: url })
  await playback
  assert.equal(ui.previewUrls.get(voice), url)
})

test('系统音色可直接试听，自定义音色先确认，重播使用已有样音', async () => {
  const source = parse(read('./SpeechVoiceLibrary.vue')).descriptor.scriptSetup.content
  const controls = source.slice(source.indexOf('function stopPreview()'), source.indexOf('const customVoice'))
  const urls = new Map()
  const submissions = []
  const played = []
  const speaker = { id: 'file-v-custom', name: '自定义音色' }
  const system = { id: 'zh_female_tuanzi_uranus_bigtts', name: '团子 2.0', isSystem: true }
  let stops = 0
  class AudioMock {
    constructor(url) { this.url = url }
    async play() { played.push(this.url) }
    pause() { stops++ }
  }
  const props = {
    previewUrls: urls,
    generatingPreviewId: '',
    generatePreview: async (id, shared) => {
      submissions.push([id, Boolean(shared)])
      urls.set(id, 'https://example.com/sample.mp3')
    }
  }
  const makeRef = value => ({ value })
  const ui = new Function('props', 'Audio', 'ref', 'tab', 'closed',
    "const pendingVoice = ref(null), playingId = ref(''), previewError = ref(''); let audio;\n" +
    controls + '\nreturn { previewVoice, confirmPreview, pendingVoice }'
  )(props, AudioMock, makeRef, makeRef('custom'), false)
  await ui.previewVoice(speaker)
  assert.equal(ui.pendingVoice.value, speaker)
  assert.equal(submissions.length, 0)
  await ui.confirmPreview()
  assert.deepEqual(submissions, [[speaker.id, false]])
  assert.deepEqual(played, ['https://example.com/sample.mp3'])
  await ui.previewVoice(speaker)
  assert.equal(stops, 1)
  await ui.previewVoice(speaker)
  assert.equal(played.length, 2)
  assert.equal(submissions.length, 1)
  await ui.previewVoice(system)
  assert.equal(ui.pendingVoice.value, null)
  assert.deepEqual(submissions[1], [system.id, true])
  assert.equal(played.length, 3)
})

test('音色库显示和搜索数字编号，选中与试听均使用原音色 ID', async () => {
  const library = parse(read('./SpeechVoiceLibrary.vue')).descriptor
  assert.match(library.template.content, /ID：\{\{ voice.displayId \|\| voice.id \}\}/)
  const script = library.scriptSetup.content
  const search = script.slice(script.indexOf('const visibleVoices = computed'), script.indexOf('const pageCount'))
  const submit = script.slice(script.indexOf('const customVoice'), script.indexOf('function selectVoice'))
  const makeRef = value => ({ value })
  const computed = readValue => ({ get value() { return readValue() } })
  const calls = []
  const props = { voices: [{ id: 'zh_female_vv_uranus_bigtts', name: 'Vivi 2.0', displayId: '100002', scenes: ['通用场景'], description: '旅行旁白' }] }
  const scene = makeRef('')
  const tab = makeRef('library')
  const query = makeRef('100002')
  const ui = new Function('props', 'computed', 'query', 'scene', 'language', 'gender', 'customId', 'previewVoice', 'selectVoice', 'tab',
    search + '\n' + submit + '\nreturn { filtered, submitCustomVoice }'
  )(props, computed, query, scene, makeRef(''), makeRef(''), makeRef('100002'),
    voice => calls.push(['preview', voice.id]), id => calls.push(['select', id]), tab)
  assert.deepEqual(ui.filtered.value, props.voices)
  scene.value = '视频配音'
  assert.deepEqual(ui.filtered.value, [])
  scene.value = '通用场景'
  query.value = '旁白'
  assert.deepEqual(ui.filtered.value, props.voices)
  ui.submitCustomVoice({ submitter: { value: 'preview' } })
  ui.submitCustomVoice({ submitter: { value: '' } })
  assert.deepEqual(calls, [['preview', props.voices[0].id], ['select', props.voices[0].id]])
  assert.match(library.template.content, /我的音色/)
  props.voices.push({ id: 'my-voice', name: '我的旁白', personal: true })
  scene.value = ''
  assert.deepEqual(ui.filtered.value.map(v => v.id), [props.voices[0].id])
  tab.value = 'mine'
  assert.deepEqual(ui.filtered.value.map(v => v.id), ['my-voice'])
})

test('视频翻配的语言和对白增强位于模型后面的参数弹层里', () => {
  const [header, toolbar] = controls.template.content.split('<Teleport v-if="provider && toolbarTarget"')
  assert.doesNotMatch(header, /update\('(target_language|dialogue_enhancement)'/)
  const panel = toolbar.slice(toolbar.indexOf('popover="auto"'))
  assert.match(panel, /<section v-if="mode === 'video_dubbing'" class="parameter-section">[\s\S]*?<h3>视频翻配<\/h3>/)
  assert.match(panel, /update\('target_language', \$event.target.value\)/)
  assert.match(panel, /update\('dialogue_enhancement', \$event.target.value\)/)
  assert.match(header, /<video v-else-if="reference.type === 'video'" :src="reference.url"/)
})

test('Seed 与 Qwen 的参考区共用一个添加按钮，媒体交给上游节点流程', () => {
  const template = controls.template.content
  assert.match(template, /<div class="row">\s*<div v-for="reference in references"/)
  assert.equal(template.match(/class="speech-reference-add"/g)?.length, 1)
  assert.match(template, /ref="referenceFileInput"[^>]+:accept="referenceFileAccept"[^>]+@change="upload\(\$event\)"/)
  assert.match(controls.scriptSetup.content, /await props\.addReference\(file, mediaType\)/)
  assert.match(node, /:add-reference="addSeedAudioReference"/)
})

test('Qwen 添加文案保留原文，超长文本不写入，克隆只接收录音', async () => {
  const source = controls.scriptSetup.content
  const code = source.slice(source.indexOf('const refs ='), source.indexOf('const languages =')) +
    source.slice(source.indexOf('async function upload('))
  const mode = { value: 'design' }
  const error = { value: '' }
  const texts = []
  const uploads = []
  const props = { input: { text: '原文' }, addReference: (_, type) => uploads.push(type) }
  const ui = new Function('props', 'mode', 'computed', 'ref', 'busy', 'error', 'emit',
    code + '\nreturn { upload, referenceFileAccept }')(props, mode, read => ({ get value() { return read() } }),
    value => ({ value }), { value: '' }, error, (event, value) => { if (event === 'importText') texts.push(value) })
  const add = (name, type, content) => ui.upload({ target: { files: [{ name, type, text: async () => content }] } })
  assert.match(ui.referenceFileAccept.value, /\.txt/)
  await add('示例.txt', 'text/plain', '台词')
  assert.deepEqual(texts, ['原文\n台词'])
  await add('长文.txt', 'text/plain', '文'.repeat(200))
  assert.match(error.value, /200/)
  assert.equal(texts.length, 1)
  mode.value = 'tts'
  await add('长文.txt', 'text/plain', '文'.repeat(200))
  assert.equal(texts.length, 2)
  mode.value = 'clone'
  assert.equal(ui.referenceFileAccept.value, 'audio/*')
  await add('台词.txt', 'text/plain', '台词')
  assert.equal(texts.length, 2)
  await add('录音.wav', 'audio/wav')
  assert.deepEqual(uploads, ['audio'])
})

test('Seed 普通生成支持上传三类参考，配乐参考明确告知分析方式', () => {
  assert.match(controls.scriptSetup.content, /generate: \['audio', 'image', 'video'\]/)
  assert.match(controls.template.content, /aria-label="音频用途"/)
  assert.match(controls.template.content, /update\('referenceUse',/)
  assert.match(controls.template.content, /配乐参考/)
  assert.match(controls.template.content, /本地分析/)
})
