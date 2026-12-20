import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computed, reactive, ref } from 'vue'
import { buildAudioModelGroups } from './audioModels.js'

const v4 = { value: 'chirp-v4', kind: 'music' }
const v45 = { value: 'chirp-v4-5', kind: 'music' }
const tts = { value: 'tts', kind: 'audio-model' }
const models = [v4, v45, tts]
const display = { musicLabel: '音乐', ungroupedLabel: '音频' }
const membership = groups => groups.map(group => [group.name, group.models.map(model => model.value)])

test('从未设置分组的租户保留默认模型列表', () => {
  assert.deepEqual(membership(buildAudioModelGroups(models, [], display)), [
    ['音乐', ['chirp-v4', 'chirp-v4-5']],
    ['音频', ['tts']]
  ])
})

test('画布按后台分组顺序展示音乐和语音，移出的模型直接隐藏', () => {
  assert.deepEqual(membership(buildAudioModelGroups(models, [
    { id: 'voice', name: '声音', logo: 'V', models: ['chirp-v4-5', 'tts', 'unknown', 'tts'] },
    { id: 'builtin-music', name: '配乐', models: [] }
  ], display)), [
    ['声音', ['chirp-v4-5', 'tts']]
  ])
})

test('旧版已配置分组也仅展示显式加入的模型', () => {
  const result = buildAudioModelGroups(models, [
    { id: 'old-music', name: '音乐', logo: 'M', models: ['tts'] }
  ], display)
  assert.deepEqual(membership(result), [['音乐', ['tts']]])
  assert.equal(result[0].logo, 'M')
})

test('配置保留分组但清空全部成员时不恢复任何模型', () => {
  assert.deepEqual(buildAudioModelGroups(models, [
    { id: 'builtin-music', name: '音乐', models: [] }
  ], display), [])
})

test('节点只从可见模型中选择默认值，隐藏原先选择的模型且不自动替换', () => {
  const source = readFileSync(new URL('../components/canvas/nodes/AudioNode.vue', import.meta.url), 'utf8')
  const setup = source.slice(source.indexOf('const musicModels = computed'), source.indexOf('const customMode ='))
  const activeModel = source.slice(source.indexOf('const currentMusicModelConfig ='), source.indexOf('const isMiniMaxAudio ='))
  const mount = (data, config) => new Function(
    'computed', 'ref', 'getAvailableMusicModels', 'getAvailableAudioModels', 'buildAudioModelGroups', 'config', 'translateUi', 'props',
    `${setup}
${activeModel}
return { selectedMusicModel, currentMusicModelConfig, currentAudioGroupModels }`
  )(computed, ref, () => [v4, v45], () => [tts], buildAudioModelGroups, config, key => key, { data })

  const config = reactive({ audio_model_groups: [{ id: 'voice', name: '声音', models: ['tts'] }] })
  assert.equal(mount({}, config).selectedMusicModel.value, 'tts')
  const existing = mount({ musicModel: 'chirp-v4' }, config)
  assert.equal(existing.currentMusicModelConfig.value, undefined)
  assert.deepEqual(existing.currentAudioGroupModels.value.map(model => model.value), ['tts'])
  config.audio_model_groups[0].models = []
  assert.deepEqual(existing.currentAudioGroupModels.value, [])
  assert.equal(existing.selectedMusicModel.value, 'chirp-v4')
  assert.equal(mount({}, config).selectedMusicModel.value, '')
  assert.match(source, /const canGenerateCurrentAudio = computed\(\(\) => \{\s*if \(!currentMusicModelConfig.value\) return false/)
  assert.match(source, /async function handleGenerateMusic\(\) \{\s*if \(!currentMusicModelConfig.value\)/)
})
