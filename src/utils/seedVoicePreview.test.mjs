import test from 'node:test'
import assert from 'node:assert/strict'
import { requestSeedVoicePreview } from './seedVoicePreview.js'

test('按音色 ID 提交短样音并复用音频任务查询与团队计费', async () => {
  const requests = []
  const client = {
    post: async (url, body) => { requests.push({ url, body }); return { task_id: 'sample-task' } },
    get: async url => {
      requests.push({ url })
      return requests.length === 2 ? { status: 'processing' } : { status: 'completed', data: { audio_url: 'https://example.com/sample.mp3' } }
    }
  }
  const url = await requestSeedVoicePreview(client, {
    model: 'tenant-seed', speaker: 'zh_female_tuanzi_uranus_bigtts', spaceType: 'team', teamId: 'team-1'
  }, async () => {})
  assert.equal(url, 'https://example.com/sample.mp3')
  assert.deepEqual(requests[0], { url: '/api/audio/generate', body: {
    model: 'tenant-seed', speaker: 'zh_female_tuanzi_uranus_bigtts', mode: 'generate', output_format: 'mp3',
    prompt: '用参考音色自然地读：“你好，这是一段音色试听。” 不添加音乐或音效。',
    spaceType: 'team', teamId: 'team-1'
  } })
  assert.deepEqual(requests.slice(1), [{ url: '/api/audio/query/sample-task' }, { url: '/api/audio/query/sample-task' }])
})

test('无效 ID 不提交，后端失败不重试提交', async () => {
  let submitCount = 0
  const client = {
    post: async () => { submitCount++; return { task_id: 'failed-task' } },
    get: async () => ({ status: 'failed', data: { error_message: '音色不可用' } })
  }
  await assert.rejects(requestSeedVoicePreview(client, { model: 'seed', speaker: 'https://invalid' }), /音色 ID 无效/)
  assert.equal(submitCount, 0)
  await assert.rejects(requestSeedVoicePreview(client, { model: 'seed', speaker: 'file-v-missing' }, async () => {}), /音色不可用/)
  assert.equal(submitCount, 1)
})

test('系统音色走租户样音接口，首次提交后只查询状态', async () => {
  const { requestSeedSystemVoicePreview, listSeedSystemVoicePreviews } = await import('./seedVoicePreview.js')
  const speaker = 'zh_female_tuanzi_uranus_bigtts'
  const audioUrl = 'https://example.com/shared.mp3'
  const path = '/api/audio/seed/system-voice-previews'
  const requests = []
  const client = {
    post: async (url, body) => { requests.push([url, body]); return { status: 'processing' } },
    get: async url => {
      requests.push([url])
      return url.includes(speaker)
        ? { status: 'completed', audioUrl }
        : { previews: { [speaker]: audioUrl } }
    }
  }
  assert.equal(await requestSeedSystemVoicePreview(client, { model: 'tenant seed', speaker }, async () => {}), audioUrl)
  assert.deepEqual(await listSeedSystemVoicePreviews(client, 'tenant seed'), { [speaker]: audioUrl })
  assert.deepEqual(requests, [
    [path + '/' + speaker, { model: 'tenant seed' }],
    [path + '/' + speaker + '?model=tenant%20seed'],
    [path + '?model=tenant%20seed']
  ])
})

test('系统样音命中缓存后无需轮询', async () => {
  const { requestSeedSystemVoicePreview } = await import('./seedVoicePreview.js')
  const client = {
    post: async () => ({ status: 'completed', audioUrl: 'https://example.com/hit.mp3' }),
    get: () => assert.fail('缓存命中不查询状态')
  }
  assert.equal(await requestSeedSystemVoicePreview(client, {
    model: 'seed', speaker: 'zh_female_tuanzi_uranus_bigtts'
  }, () => assert.fail('缓存命中不等待')), 'https://example.com/hit.mp3')
})
