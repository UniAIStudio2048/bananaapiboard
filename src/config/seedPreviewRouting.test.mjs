import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('本机试听开关只在开发环境覆盖 Seed 系统音色的请求地址', () => {
  const source = readFileSync(new URL('./tenant.js', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('export const getApiUrl ='), source.indexOf('\n}', source.indexOf('export const getApiUrl =')) + 2)
  const remote = 'https://api.example.test'
  const resolve = env => new Function('viteEnv', 'config', body.replace('export ', '') + '\nreturn getApiUrl')(env, { apiBase: remote })
  const local = resolve({ DEV: true, VITE_LOCAL_SEED_PREVIEWS: '1' })
  const route = '/api/audio/seed/system-voice-previews'
  for (const path of [route + '?model=seed-audio', route + '/zh_female_tuanzi_uranus_bigtts']) {
    assert.equal(local(path), path)
    assert.equal(resolve({ DEV: false, VITE_LOCAL_SEED_PREVIEWS: '1' })(path), remote + path)
    assert.equal(resolve({ DEV: true })(path), remote + path)
  }
  for (const path of ['/api/user/me', '/api/audio/generate', route + '-other']) {
    assert.equal(local(path), remote + path)
  }
})
