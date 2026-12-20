import test from 'node:test'
import assert from 'node:assert/strict'
import { seedVoices, resolveSeedVoiceId } from './seedVoices.js'

test('每个内置音色都有场景和用途，按固定编号匹配多场景与语言', async () => {
  const { seedVoiceDetails } = await import('./seedVoiceDetails.js')
  for (const [, name, number] of seedVoices) {
    const entry = seedVoiceDetails[number]
    assert.ok(entry?.description.trim(), name)
    assert.ok(entry.scenes.length && entry.language, name)
    assert.equal(new Set(entry.scenes).size, entry.scenes.length)
  }
  assert.deepEqual(seedVoiceDetails[100001].scenes, ['通用场景'])
  assert.deepEqual(seedVoiceDetails[100009].scenes, ['角色扮演'])
  assert.deepEqual(seedVoiceDetails[100014].scenes, ['视频配音'])
  assert.ok(seedVoiceDetails[100439].scenes.includes('有声阅读'))
  assert.ok(seedVoiceDetails[100439].scenes.includes('客服场景'))
  assert.equal(seedVoiceDetails[100439].language, '菲律宾语')
})

test('Seed 音色有固定且唯一的数字编号', () => {
  assert.deepEqual(seedVoices.slice(0, 3), [
    ['zh_female_tuanzi_uranus_bigtts', '团子 2.0', 100001],
    ['zh_female_vv_uranus_bigtts', 'Vivi 2.0', 100002],
    ['zh_female_xiaohe_uranus_bigtts', '小何 2.0', 100003]
  ])
  const numbers = seedVoices.map(([, , number]) => number)
  assert.ok(numbers.every(Number.isInteger))
  assert.equal(new Set(numbers).size, seedVoices.length)
})

test('数字编号解析为原音色 ID，自定义与已有工作流保存的 ID 保持兼容', () => {
  assert.equal(resolveSeedVoiceId('100002'), 'zh_female_vv_uranus_bigtts')
  assert.equal(resolveSeedVoiceId('zh_female_vv_uranus_bigtts'), 'zh_female_vv_uranus_bigtts')
  assert.equal(resolveSeedVoiceId('file-v-custom'), 'file-v-custom')
  assert.equal(resolveSeedVoiceId(''), '')
})
