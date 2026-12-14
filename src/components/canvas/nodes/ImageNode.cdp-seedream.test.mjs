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
