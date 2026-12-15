import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getAvailableImageResolutionOptions } from '../../../utils/canvasImageResolutionOptions.js'

const source = readFileSync(new URL('./ImageNode.vue', import.meta.url), 'utf8')
const block = source.slice(source.indexOf('const imageSizes = computed('), source.indexOf('const showResolutionOption = computed('))

function options(actualModel, resolutionEnabled) {
  const model = { value: 'test', actualModel, apiType: 'seedream', resolutionEnabled,
    pointsCost: { '1k': 1, '1.5k': 2, '2k': 3, '3k': 4, '4k': 5 } }
  const context = {
    modelLookupList: { value: [model] }, selectedModel: { value: 'test' }, computed: fn => fn(),
    isSeedream55Model: {}, isWan27Model: {}, isGptImage26Model: {},
    checkIsSeedream50Lite: () => false, checkIsSeedream45: () => false, getAvailableImageResolutionOptions
  }
  return new Function(...Object.keys(context), block + '\nreturn imageSizes.map(item => item.value)')(...Object.values(context))
}

test('Seedream resolution menu respects provider limits and tenant switches', () => {
  assert.deepEqual(options('doubao-seedream-5-0-pro-260628'), ['1K', '1.5K', '2K'])
  assert.deepEqual(options('doubao-seedream-5-5-261028'), ['1K', '1.5K', '2K', '4K'])
  assert.deepEqual(options('doubao-seedream-5-5-261028', { '1.5k': false }), ['1K', '2K', '4K'])
})

test('CDP 5.5 estimates per input including the first, with 4K, batch and rate support', async () => {
  const { normalizeModelImageUrls } = await import('../../../utils/canvasModelMedia.js')
  const pricing = source.slice(source.indexOf('const basePointsCost = computed('), source.indexOf('// 节点尺寸', source.indexOf('const basePointsCost = computed(')))
  const model = { value: 'renamed', apiType: 'seedream', actualModel: 'doubao-seedream-5-5-261028', pointsCost: { '4k': 4 }, referenceImagePointsCost: 0.8 }
  const context = {
    modelLookupList: { value: [model] }, selectedModel: { value: model.value }, computed: fn => ({ get value() { return fn() } }),
    isSeedream55Model: { value: false }, imageSize: { value: '4K' }, normalizeModelImageUrls,
    referenceImages: { value: [] }, showResolutionOption: { value: true }, getImageResolutionCost: () => 4,
    enableGroupGeneration: { value: false }, selectedPresetPointsCost: { value: 0 }, selectedCount: { value: 1 },
    roundPoints: x => Math.round(x * 100) / 100, getUserNodeRate: () => 1.5
  }
  const total = new Function(...Object.keys(context), pricing + '\nreturn currentPointsCost')(...Object.values(context))
  assert.equal(total.value, 6)
  context.referenceImages.value = ['a']
  assert.equal(total.value, 7.2)
  context.referenceImages.value = ['a', 'b']
  context.selectedCount.value = 2
  assert.equal(total.value, 16.8)
  model.actualModel = 'doubao-seedream-5-0-pro-260628'
  assert.equal(total.value, 12)
})
