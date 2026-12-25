import test from 'node:test'
import { mentionLabel } from '../../../utils/promptMediaBindings.js'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { speechInput } from '../../../utils/speechInput.js'
import { applySeedToolResult } from '../../../utils/seedMediaTools.js'
import { stripHtmlToText } from '../../../utils/textNodeLlmMessages.js'
const source = readFileSync(new URL('./AudioNode.vue', import.meta.url), 'utf8')
const ref = value => ({ value })
const speechSetup = source.slice(source.indexOf('const SPEECH_REFERENCE_TAG'), source.indexOf('const speechError = computed'))
const computed = read => ({ get value() { return read() } })

for (const mode of ['generate','video_voiceover','video_dubbing','separate','design','clone','tts']) {
  test('audio node submits and restores ' + mode, async () => {
    const provider = ['tts','design','clone'].includes(mode) ? 'qwen' : 'seed'
    const model = 'tenant-model'
    const input = speechInput(provider, { mode, name: '音色', description: '温和女声' }, { audio: 'sample', video: mode.startsWith('video_') ? 'clip' : undefined }, '测试文案')
    const data = {}
    let body
    const context = {
      speech: ref(input), cloneSample: async () => 'wav',
      props: { id: 'a', data }, canGenerateCurrentAudio: ref(true), userPoints: ref(100), musicPointsCost: ref(1),
      currentMusicModelConfig: ref({ provider }), selectedMusicModel: ref(model), isGeneratingMusic: ref(false),
      isRunningHubAudio: ref(false), isMiniMaxAudio: ref(false), isFishAudio: ref(false),
      applySeedToolResult,
      canvasStore: {
        nodes: [{ id: 'a', data, position: { x: 0, y: 0 } }], edges: [],
        addNode(node) { this.nodes.push(node); return node },
        updateNodeData: (_, patch) => Object.assign(data, patch)
      },
      teamStore: { getSpaceParams: () => ({ spaceType: 'personal' }) },
      apiClient: {
        post: async (_, request) => { body = request; return { task_id: 'new', capability: mode } },
        get: async () => ({ status: 'completed', data: { audio_url: 'first', video_url: 'video', subtitle_url: 'srt',
          results: [{ audio_url: 'first' }, { audio_url: 'second' }] } })
      },
      window: { dispatchEvent() {} }, CustomEvent: class {}
    }
    const code = source.slice(source.indexOf('async function handleGenerateCozeAudio()'), source.indexOf('const isSavingDesignedVoice'))
    await vm.runInNewContext(code + '\nhandleGenerateCozeAudio()', context)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(body.mode, mode)
    assert.equal(body.model, model)
    if (mode === 'clone') {
      assert.equal(body.consent, true)
      assert.equal(body.wav, 'wav')
      assert.ok(!('audio' in body))
    }
    assert.equal(data.audioProvider, provider)
    assert.equal(data.status, 'success')
    assert.equal(data.output.url, 'first')
    if (mode === 'separate') {
      assert.equal(data.speechResult.results.length, 1)
      assert.equal(context.canvasStore.nodes[1].data.output.url, 'second')
    } else {
      assert.equal(data.speechResult.results[1].audio_url, 'second')
      assert.equal(data.speechResult.video_url, 'video')
      assert.equal(data.speechResult.subtitle_url, 'srt')
    }
    assert.ok(!JSON.stringify(data).includes('wav'))
  })
}

test('Seed 音频生成与视频配音的工具栏可插入时间戳，鼠标按下时保留提示词选区', () => {
  const toolbar = source.slice(source.indexOf('<div class="control-bar">'), source.indexOf('<!-- 生成按钮 -->'))
  const timestamp = toolbar.slice(toolbar.indexOf('ref="speechToolbarTarget"'), toolbar.indexOf('<!-- 字数统计 -->'))
  assert.match(timestamp, /v-if="speechProvider === 'seed' && \['generate', 'video_voiceover'\]\.includes\(speech.mode\)"/)
  assert.match(timestamp, /:disabled="props.data\?\.readonly"/)
  assert.match(timestamp, /@mousedown\.prevent/)
  assert.match(timestamp, /@click\.stop="insertMusicEditorPlainText\('\[0\.0s:3\.0s\]'\)"/)
})

test('时间戳从提示词选区插入，保留前后文本与滚动位置，并随生成提示词提交', () => {
  const text = '街道 声音 结尾'
  const musicPrompt = ref(text)
  const editor = { scrollTop: 12, scrollLeft: 3, focus() {} }
  const restored = []
  const template = source.match(/@click\.stop="insertMusicEditorPlainText\('(\[.*?\])'\)"/)?.[1]
  assert.equal(template, '[0.0s:3.0s]')
  const context = {
    musicPrompt, promptTextareaRef: ref(editor), promptEditorRenderKey: ref(0),
    nextTick: run => run(),
    serializePromptEditorContent: () => text,
    getPromptEditorSelectionRange: () => ({ start: 3, end: 5 }),
    removePromptEditorOrphanTextNodes() {},
    restorePromptEditorSelection: (_, ...selection) => restored.push(selection),
    autoResizeTextarea: () => { editor.scrollTop = 0; editor.scrollLeft = 0 }
  }
  const insert = source.slice(source.indexOf('function insertMusicEditorPlainText('), source.indexOf('function insertSpeechTone('))
  vm.runInNewContext(insert + '\ninsertMusicEditorPlainText(' + JSON.stringify(template) + ')', context)
  assert.equal(musicPrompt.value, '街道 [0.0s:3.0s] 结尾')
  assert.deepEqual(restored, [[3 + template.length, 3 + template.length]])
  assert.equal(editor.scrollTop, 12)
  assert.equal(editor.scrollLeft, 3)
  assert.equal(speechInput('seed', {}, {}, musicPrompt.value).prompt, musicPrompt.value)
})

test('Seed 视频输入只从连入音频节点的上游视频读取', async () => {
  const { getVideoQuickActionSourceUrl } = await import('../../../utils/canvasVideoQuickActions.js')
  const canvasStore = {
    nodes: [
      { id: 'clip', type: 'video-input', data: { output: { urls: ['https://example.com/clip.mp4'] } } },
      { id: 'new-clip', type: 'video-input', data: { output: { url: 'https://example.com/new.mp4' } } },
      { id: 'image', type: 'image-input', data: { output: { url: 'https://example.com/image.jpg' } } }
    ],
    edges: [{ source: 'image', target: 'audio' }, { source: 'clip', target: 'another-node' }]
  }
  const speech = vm.runInNewContext(speechSetup + '\nspeech', { mentionLabel, currentLanguage: ref('zh-CN'),
    computed,
    props: { id: 'audio' }, canvasStore, getVideoQuickActionSourceUrl, AUDIO_REFERENCE_NODE_TYPES: ['audio', 'audio-input'],
    inheritedAudioUrl: ref(''), speechProvider: ref('seed'), musicPrompt: ref('台词'),
    speechOptions: ref({ mode: 'video_voiceover', video: 'https://example.com/obsolete.mp4' }),
    speechInput
  })
  assert.equal(speech.value.video, undefined)
  canvasStore.edges.push({ source: 'clip', target: 'audio', sourceHandle: 'output', targetHandle: 'input' })
  assert.equal(speech.value.video, 'https://example.com/clip.mp4')
  canvasStore.edges.push({ source: 'new-clip', target: 'audio', sourceHandle: 'output', targetHandle: 'input' })
  assert.equal(speech.value.video, 'https://example.com/new.mp4')
  canvasStore.edges.pop()
  assert.equal(speech.value.video, 'https://example.com/clip.mp4')
  canvasStore.edges.pop()
  assert.equal(speech.value.video, undefined)
})

test('Qwen 克隆使用最近添加的录音和对应标题，断开后恢复原有连线', () => {
  const canvasStore = {
    nodes: ['原录音', '新录音'].map(id => ({ id, type: 'audio-input', data: { title: id, audioUrl: id + '.wav' } })),
    edges: ['原录音', '新录音'].map(source => ({ source, target: 'target' }))
  }
  const speech = vm.runInNewContext(speechSetup + '\nspeech', { mentionLabel, currentLanguage: ref('zh-CN'),
    computed, canvasStore, props: { id: 'target' },
    speechProvider: ref('qwen'), speechOptions: ref({ mode: 'clone' }), musicPrompt: ref('台词'),
    AUDIO_REFERENCE_NODE_TYPES: ['audio-input', 'audio'], speechInput
  })
  assert.equal(speech.value.audio, '新录音.wav')
  assert.equal(speech.value.name, '新录音')
  canvasStore.edges.pop()
  assert.equal(speech.value.audio, '原录音.wav')
  assert.equal(speech.value.name, '原录音')
})

test('添加参考文件生成独立的上游素材节点，并连到音频节点左侧', async () => {
  const start = source.indexOf('async function addSeedAudioReference')
  const end = source.indexOf('const SPEECH_REFERENCE_TAG', start)
  assert.ok(start >= 0 && end > start)
  const target = { id: 'seed', position: { x: 500, y: 100 } }
  const added = []
  const connected = []
  const selected = []
  const uploads = []
  const canvasStore = {
    activeTabId: 'tab-1', selectedNodeId: target.id, nodes: [target], edges: [],
    addNode: node => { added.push(node); return { id: 'new-input' } },
    addEdge: edge => connected.push(edge),
    selectNode: id => selected.push(id)
  }
  const context = { canvasStore, props: { id: target.id, data: {} }, uploadCanvasMedia: async (file, kind, meta) => {
    uploads.push([file.name, kind, meta.tabId])
    return { url: 'https://example.com/ref.mp4' }
  } }
  const fn = vm.runInNewContext(source.slice(start, end) + '\naddSeedAudioReference', context)
  await fn({ name: 'ref.mp4' }, 'video')
  assert.deepEqual(uploads, [['ref.mp4', 'video', 'tab-1']])
  assert.equal(added[0].type, 'video-input')
  assert.ok(added[0].position.x < target.position.x)
  assert.equal(added[0].data.output.url, 'https://example.com/ref.mp4')
  assert.equal(connected[0].source, 'new-input')
  assert.equal(connected[0].target, target.id)
  assert.equal(connected[0].targetHandle, 'input')
  assert.deepEqual(selected, [target.id])
})

test('参考卡片使用实际提交的素材，文本引用在提交时展开', () => {
  const nodes = [
    { id: 'old', type: 'audio-input', data: { audioUrl: 'old.wav' } },
    { id: 'new', type: 'audio-input', data: { audioUrl: 'new.wav' } },
    { id: 'image', type: 'image-input', data: { sourceImages: ['reference.png'] } },
    { id: 'text', type: 'text-input', data: { text: '<p>今天出发</p>' } }
  ]
  const edges = nodes.map(node => ({ id: 'edge-' + node.id, source: node.id, target: 'target' }))
  const { speech, speechReferenceCards } = vm.runInNewContext(speechSetup + ';\n({ speech, speechReferenceCards })', { mentionLabel, currentLanguage: ref('zh-CN'),
    computed, canvasStore: { nodes, edges }, props: { id: 'target' }, stripHtmlToText,
    speechProvider: ref('seed'), speechOptions: ref({ mode: 'generate' }),
    musicPrompt: ref('@音频1@图片1旁白：@文本1'),
    AUDIO_REFERENCE_NODE_TYPES: ['audio-input', 'audio'], speechInput
  })
  assert.deepEqual(Array.from(speechReferenceCards.value, card => [card.tag, card.edgeId]), [
    ['@音频1', 'edge-old'], ['@音频2', 'edge-new'], ['@图片1', 'edge-image'], ['@文本1', 'edge-text']
  ])
  assert.deepEqual(Array.from(speech.value.audio), ['old.wav', 'new.wav'])
  assert.equal(speech.value.image, 'reference.png')
  assert.equal(speech.value.prompt, '@音频1旁白：今天出发')
  edges.splice(1, 1)
  assert.equal(speechReferenceCards.value[0].url, 'old.wav')
})

test('non-Chinese audio cards use English tags and accept bilingual speech references', () => {
  const { speech, speechReferenceCards } = vm.runInNewContext(speechSetup + ';\n({ speech, speechReferenceCards })', {
    computed, mentionLabel, currentLanguage: ref('de'), props: { id: 'target' }, stripHtmlToText,
    canvasStore: { nodes: [{ id: 'script', type: 'text', data: { text: 'hello' } }], edges: [{ target: 'target', source: 'script' }] },
    speechProvider: ref('seed'), speechOptions: ref({ mode: 'generate' }),
    musicPrompt: ref('@Audio1@图片1@Video1@Text1'), AUDIO_REFERENCE_NODE_TYPES: [], speechInput
  })
  assert.equal(speech.value.prompt, 'hello')
  assert.equal(speechReferenceCards.value[0].tag, '@Text1')
})

test('多段参考随视频自动切换，双语音频编号与提交顺序一致，移除时重排', async () => {
  const { mentionType } = await import('../../../utils/promptMediaBindings.js')
  const nodes = ['a', 'b', 'c'].map(id => ({ id, type: 'audio-input', data: { audioUrl: id + '.wav' } }))
  nodes.push({ id: 'v', type: 'video-input', data: { videoUrl: 'movie.mp4' } })
  const edges = nodes.map(node => ({ id: node.id, source: node.id, target: 'target' }))
  const musicPrompt = ref('@Audio1 问，@音頻2 答，@音频3 旁白，参考 @视频1')
  const remove = source.slice(source.indexOf('function removeSpeechReference('), source.indexOf('function handleSpeechReferenceHover('))
  const { speech, speechReferenceCards, removeSpeechReference } = vm.runInNewContext(
    speechSetup + remove + ';\n({speech, speechReferenceCards, removeSpeechReference})', {
      computed, mentionLabel, mentionType, currentLanguage: ref('zh-CN'), props: {id: 'target', data:{}},
      canvasStore: {nodes, edges, removeEdge(id) { edges.splice(edges.findIndex(e => e.id === id), 1) }},
      speechProvider: ref('seed'), speechOptions: ref({ mode: 'generate' }), musicPrompt,
      AUDIO_REFERENCE_NODE_TYPES: ['audio-input'], speechInput, getVideoQuickActionSourceUrl: n => n.data.videoUrl
    })
  assert.equal(speech.value.mode, 'video_voiceover')
  assert.equal(speech.value.prompt, '@音频1 问，@音频2 答，@音频3 旁白，参考 ')
  removeSpeechReference(speechReferenceCards.value.find(item => item.edgeId === 'b'))
  assert.deepEqual(Array.from(speech.value.audio), ['a.wav', 'c.wav'])
  assert.equal(musicPrompt.value, '@Audio1 问， 答，@音频2 旁白，参考 @视频1')
  edges.pop()
  assert.equal(speech.value.mode, 'generate')
})
