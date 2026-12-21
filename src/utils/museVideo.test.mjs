import test from 'node:test'
import assert from 'node:assert/strict'
import { museModes, museDurations } from './museVideo.js'
test('Muse mode and tenant duration intersection', () => {
  const model = {actualModel:'muse-video-v2',durations:[2,3,6,31,35,40,45,50,55,60]}
  assert.deepEqual(museModes(model).map(x => x.value), ['text2video','image2video_first_last','multimodal_ref','video_edit'])
  for (const mode of ['multimodal_ref','video_edit']) assert.deepEqual(museDurations(model,mode),['3','6','40','50','60'])
  assert.deepEqual(museDurations(model,'image2video_first_last'),['3','6','35','40','45','50','55','60'])
  assert.deepEqual(museDurations({...model,durations:[35]},'video_edit'),[])
  assert.equal(museModes({actualModel:'muse-video'}).length,3)
})

import { appendMuseMedia, museInputError } from './museVideo.js'
import { resolveVideoRequestModel } from './videoGenerationMode.js'
test('Muse preserves internal routing and captured frame order', () => {
  const model = { apiType:'zyg-muse', actualModel:'muse-video-v2' }
  assert.equal(resolveVideoRequestModel(model, 'zyg-muse'), 'zyg-muse')
  const form = new FormData()
  appendMuseMedia(form, ['a','b'], {wan3Mode:'image2video_first_last'})
  assert.equal(form.get('first_frame_image'),'a')
  assert.equal(form.get('last_frame_image'),'b')
  assert.ok(museInputError(model,'video_edit',6,1,0,0))
  assert.ok(museInputError(model,'multimodal_ref',35,2,0,0))
  assert.equal(museInputError(model,'multimodal_ref',40,2,1,1),undefined)
})

import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ref, computed } from 'vue'
import { resolveVideoResolutionPricing, calculateVideoResolutionPrice } from './videoResolutionPricing.js'

test('Muse preview matches the server charge for odd durations', () => {
  const source = readFileSync(new URL('../components/canvas/nodes/VideoNode.vue', import.meta.url), 'utf8')
  const start = source.indexOf('const basePointsCost = computed(')
  const end = source.indexOf('// VEO 模型：使用当前模式的积分配置', start)
  const price = runInNewContext(source.slice(start, end) + '}); basePointsCost.value', {
    computed, resolveVideoResolutionPricing, calculateVideoResolutionPrice,
    isMotionTransferModel: ref(false), isLongCatModel: ref(false), isWan3Model: ref(false),
    isRouterBeeWan3Model: ref(false), shouldApplyVideoInputMultiplier: ref(false),
    currentModelConfig: ref({apiType:'zyg-muse',resolutionPricing:{'720p':{enabled:true,costPerSecond:1.5}}}),
    genericVideoResolution: ref('720p'), selectedDuration: ref('5')
  })
  assert.equal(price, 7.5)
})
