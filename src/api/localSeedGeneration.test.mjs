import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLocalSeedRequest } from './localSeedGeneration.js'

test('仅本机开发开关启用时路由 Seed 和 Qwen 提交和轮询', () => {
  const env = { DEV: true, VITE_LOCAL_SEED_GENERATION: '1' }
  const submit = ['/api/audio/generate', { method: 'POST', body: { model: 'seed-audio' } }]
  const poll = ['/api/audio/query/abcd-1234', { method: 'GET', seedAudio: true }]
  const clone = [submit[0], { method: 'POST', body: { model: 'qwen-tts', mode: 'clone' } }]
  const voices = ['/api/audio/qwen-voices?model=qwen-tts', { method: 'GET' }]
  for (const args of [submit, poll, clone, voices]) {
    assert.ok(isLocalSeedRequest(...args, env))
    assert.ok(!isLocalSeedRequest(...args, { ...env, DEV: false }))
    assert.ok(!isLocalSeedRequest(...args, { DEV: true }))
  }
  assert.ok(!isLocalSeedRequest(submit[0], { method: 'POST', body: { model: 'other' } }, env))
  assert.ok(!isLocalSeedRequest(poll[0], { method: 'GET' }, env))
  assert.ok(!isLocalSeedRequest('/api/user/me', poll[1], env))
})

test('Seed 通过生成接口提交的音色样音也使用同一路由查询', async () => {
  const { requestSeedVoicePreview } = await import('../utils/seedVoicePreview.js')
  const env = { DEV: true, VITE_LOCAL_SEED_GENERATION: '1' }
  const client = {
    async post(path, body) {
      assert.ok(isLocalSeedRequest(path, { method: 'POST', body }, env))
      return { task_id: 'sample-task' }
    },
    async get(path, options) {
      assert.ok(isLocalSeedRequest(path, { method: 'GET', ...options }, env))
      return { status: 'completed', data: { audio_url: 'sample.mp3' } }
    }
  }
  await requestSeedVoicePreview(client, { model: 'seed-audio', speaker: 'file-v-example' }, async () => {})
})
