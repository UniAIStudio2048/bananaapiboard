import test from 'node:test'
import assert from 'node:assert/strict'
import { getAutoReviewMaterials } from './seedanceAutoReview.js'
import { resolveSeedance2Limits, isFly4kSeedanceModel } from './seedance2Limits.js'

test('数据宝默认自动审核、2.6 支持 30 秒、2.0 别名不命中 Fly4K', () => {
  assert.equal(getAutoReviewMaterials('topenrouter_asset', 'top'), true)
  assert.equal(isFly4kSeedanceModel({ actualModel: 'doubao-seedance-2.0', assetReviewProvider: 'topenrouter_asset' }), false)
  assert.equal(resolveSeedance2Limits({ actualModel: 'doubao-seedance-2-6-261215' }).maxDuration, 30)
})

test('数据宝 2.5 与 2.6 支持纯音频参考，2.0 仍需画面', async () => {
  const { validateSeedanceModeInputs } = await import('./seedanceMediaValidation.js')
  const check = model => validateSeedanceModeInputs({ mode: 'multimodal_ref', model, audioCount: 1 })
  assert.equal(check('doubao-seedance-2-6-261215'), '')
  assert.equal(check('doubao-seedance-2-5-flash-261115'), '')
  assert.ok(check('doubao-seedance-2-0-260128'))
  assert.equal(isFly4kSeedanceModel({ actualModel: 'doubao-seedance-2.0', value: 'topenrouter-doubao-seedance-2.0' }), false)
})
