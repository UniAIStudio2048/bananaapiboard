import test from 'node:test'
import assert from 'node:assert/strict'
import config from '../../vite.config.js'

test('本地开发服务启动时预编译懒加载的画布入口', () => {
  const { server } = config({ mode: 'development', command: 'serve' })
  assert.ok(server.warmup?.clientFiles.includes('./src/views/Canvas.vue'))
})
