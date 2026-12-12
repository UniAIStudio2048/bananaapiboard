import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ref } from 'vue'
import { WAN3_MODES, resolveVideoRequestModel } from '../../../utils/videoGenerationMode.js'
import { getGrsaiVideoLimits, grsaiModeAcceptsVideo, isGrsaiVideoReference } from '../../../utils/grsaiVideo.js'
import { estimateWan3Points } from '../../../utils/wan3Billing.js'
const source = readFileSync(new URL('./VideoNode.vue', import.meta.url), 'utf8')

test('Grsai retains internal model routing and four selectable modes', () => {
  assert.equal(resolveVideoRequestModel({ apiType: 'grsai-wan3', actualModel: 'wan-3.0' }, 'grsai-wan3'), 'grsai-wan3')
  const start = source.indexOf('  if (isWan3Model.value) {', source.indexOf('const activeVideoModeSelector'))
  const end = source.indexOf('\n  if (isWanModel.value)', start)
  const selector = runInNewContext(`(() => { ${source.slice(start, end)} })()`, {
    isWan3Model: ref(true), currentModelConfig: ref({ apiType: 'grsai-wan3' }), selectedWan3Mode: ref('multimodal_ref'), WAN3_MODES
  })
  assert.deepEqual(Array.from(selector.options, item => item.value), ['text2video', 'image2video_first', 'image2video_first_last', 'multimodal_ref'])
})

test('Grsai sends captured references and audio settings without overriding model parameters', () => {
  const start = source.indexOf("  if (['wan3', 'atlascloud-wan3', 'wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(capturedState.apiType))")
  assert.ok(start > 0)
  const end = source.indexOf("\n  if (capturedState.apiType === 'routerbee-wan3')", start)
  const formData = new FormData()
  const limits = getGrsaiVideoLimits({ apiType: 'grsai-wan3' })
  runInNewContext(source.slice(start, end), { formData, grsaiModeAcceptsVideo, finalImages: ['https://example.com/cup.png'],
    capturedState: { apiType: 'grsai-wan3', grsaiLimits: limits, wan3Mode: 'multimodal_ref', grsaiSeed: 0, grsaiAudio: false,
      grsaiReferenceTaskType: 'auto', referenceAudios: ['https://example.com/audio.wav'], referenceVideos: ['https://example.com/motion.mp4'] },
    currentModelConfig: ref({ apiType: 'grsai-wan3' }), selectedWan3Mode: ref('text2video'), referenceVideos: ref([]), referenceAudios: ref([]), console: { log() {} }
  })
  assert.equal(formData.get('seedance_mode'), 'multimodal_ref')
  assert.equal(formData.has('seed'), false)
  assert.deepEqual(JSON.parse(formData.get('reference_images')), ['https://example.com/cup.png'])
  assert.deepEqual(JSON.parse(formData.get('reference_audios')), ['https://example.com/audio.wav'])
  assert.deepEqual(JSON.parse(formData.get('reference_videos')), ['https://example.com/motion.mp4'])
  assert.equal(formData.get('wan3_audio'), 'false')
  assert.equal(formData.has('grsai_reference_task_type'), false)
  assert.doesNotMatch(source, /v-model="grsai(?:Seed|ReferenceTaskType)"/)
})

test('GR canvas uses provider limits and quotes the sum of reference and output seconds', () => {
  const config = { apiType: 'grsai-wan3', actualModel: 'happywan', resolutionPricing: { '720p': { enabled: true, costPerSecond: 7 } }, videoInputMultipliers: [3, 3] }
  assert.deepEqual(getGrsaiVideoLimits(config), { maxDuration: 45, maxImages: 50, maxVideos: 10, maxAudios: 10, maxMediaSeconds: 45 })
  assert.equal(isGrsaiVideoReference('https://example.com/video.mov?download=1'), false)
  assert.equal(isGrsaiVideoReference('data:video/mp4;base64,AAAA'), true)
  assert.equal(estimateWan3Points(config, '720p', 2, [1, 2]), 35)
})
