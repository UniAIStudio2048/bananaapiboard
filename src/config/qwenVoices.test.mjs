import assert from 'node:assert/strict'
import test from 'node:test'
import { getQwenVoices } from './qwenVoices.js'

test('未取得远端目录时仍可查看、筛选和试听 82 个 Qwen 系统音色', () => {
  const voices = getQwenVoices({})
  assert.equal(voices.length, 82)
  assert.equal(new Set(voices.map(v => v.displayId)).size, voices.length)
  assert.equal(new Set(voices.map(v => v.previewUrl)).size, voices.length)
  for (const voice of voices) {
    assert.match(voice.displayId, /^2\d{5}$/)
    assert.ok(voice.description && voice.scenes.length && voice.language && voice.name)
    assert.ok(['male', 'female'].includes(voice.gender))
    assert.match(voice.previewUrl, /^https:\/\/g-adoc\.alcasset\.com\/.+\.wav$/)
  }
  const selected = voices.find(voice => voice.id === 'yuxiaoyun_v3.1')
  assert.equal(selected.displayId, '200005')
  assert.equal(selected.name, '于小云')
  assert.ok(selected.scenes.includes('旁白'))
})

test('以接口返回的可用音色为准，保留原始 ID、个人样音及未收录的音色', () => {
  assert.deepEqual(getQwenVoices({ system: {} }), [])
  const [english, extra, own] = getQwenVoices({
    system: { 'Emily_v3.1': 'Emily', new_voice: '新增' },
    voices: [{ sourceVoice: 'personal-123', name: '旁白', previewUrl: '/own.mp3' }]
  })
  assert.equal(english.displayId, '200046')
  assert.equal(english.language, '英式英语')
  assert.equal(extra.id, 'new_voice')
  assert.equal(own.id, 'personal-123')
  assert.equal(own.previewUrl, '/own.mp3')
  assert.ok(own.scenes.includes('我的音色'))
  assert.equal(own.personal, true)
})

test('我的音色包含设计及克隆，提供试听文本与可复用的真实音色 ID', () => {
  const list = getQwenVoices({ system: {}, voices: [
    { sourceVoice: 'd', name: '设计', capability: 'voice_design', transcript: '一段试听', previewUrl: '/d.mp3' },
    { sourceVoice: 'c', name: '克隆', capability: 'voice_clone', previewUrl: '/c.mp3' },
    { sourceVoice: '', name: '无效' }
  ] })
  assert.deepEqual(list.map(v => [v.personal, v.id, v.scenes[0], v.previewUrl]), [
    [true, 'd', '音色设计', '/d.mp3'], [true, 'c', '声音克隆', '/c.mp3']
  ])
  assert.equal(list[0].description, '一段试听')
})

test('只有旧版接口缺失才改用当前用户的 Qwen 音色，排除其他模型和服务商', async () => {
  const { loadQwenCatalog } = await import('./qwenVoices.js')
  const paths = []
  const get = async path => {
    paths.push(path)
    if (path.includes('qwen-voices')) throw Object.assign(new Error('missing'), { status: 404 })
    return { data: [
      { provider: 'qwen', sourceVoice: 'mine' },
      { provider: 'fish', sourceVoice: 'other' },
      { provider: 'qwen', model: 'different', sourceVoice: 'different' }
    ] }
  }
  const catalog = await loadQwenCatalog({ get }, 'qwen-tts')
  assert.deepEqual(catalog.voices.map(v => v.sourceVoice), ['mine'])
  assert.deepEqual(paths, ['/api/audio/qwen-voices?model=qwen-tts', '/api/audio/user-voices?provider=qwen'])
  const denied = Object.assign(new Error('denied'), { status: 403 })
  let count = 0
  await assert.rejects(loadQwenCatalog({ get: async () => { count++; throw denied } }, 'qwen-tts'), /denied/)
  assert.equal(count, 1)
})
