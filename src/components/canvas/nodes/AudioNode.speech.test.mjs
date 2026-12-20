import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { speechInput } from '../../../utils/speechInput.js'
const source = readFileSync(new URL('./AudioNode.vue', import.meta.url), 'utf8')
const ref = value => ({ value })

for (const mode of ['generate','video_voiceover','video_dubbing','separate','design','clone','tts']) {
  test('audio node submits and restores ' + mode, async () => {
    const provider = ['tts','design','clone'].includes(mode) ? 'qwen' : 'seed'
    const model = 'tenant-model'
    const input = speechInput(provider, { mode, name: '音色', description: '温和女声' }, { audio: 'sample', video: 'clip' }, '测试文案')
    const data = {}
    let body
    const context = {
      speech: ref(input), cloneConsent: ref(true), cloneSample: async () => 'wav',
      props: { id: 'a', data }, canGenerateCurrentAudio: ref(true), userPoints: ref(100), musicPointsCost: ref(1),
      currentMusicModelConfig: ref({ provider }), selectedMusicModel: ref(model), isGeneratingMusic: ref(false),
      isRunningHubAudio: ref(false), isMiniMaxAudio: ref(false), isFishAudio: ref(false),
      canvasStore: { nodes: [{ id: 'a', data }], updateNodeData: (_, patch) => Object.assign(data, patch) },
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
    assert.equal(data.speechResult.results[1].audio_url, 'second')
    assert.equal(data.speechResult.video_url, 'video')
    assert.equal(data.speechResult.subtitle_url, 'srt')
    assert.ok(!JSON.stringify(data).includes('wav'))
  })
}
