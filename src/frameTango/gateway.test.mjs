import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer } from 'vite'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

test('FrameTango login and canvas API requests use the gateway together', () => {
  assert.match(read('./FrameAuthForm.vue'), /fetch\(getApiUrl\(path\)/)
  assert.match(read('./GoogleButton.vue'), /fetch\(getApiUrl\('\/api\/auth\/google\/nonce'\)/)
  assert.match(read('../components/canvas/PrivateCanvasImage.vue'), /url\.startsWith\('\/api\/'\) \? getApiUrl\(url\) : url/)
  for (const path of ['./metrics.js', './canvasMetrics.js', './paidCheck.js']) {
    assert.match(read(path), /fetch\(frameApiOrigin \+ '\/api\//)
    assert.match(read(path), /mode:\s*frameApiOrigin \? 'cors' : 'same-origin'/)
  }
})

test('FrameTango realtime uses the configured secure gateway and preserves explicit socket overrides', async t => {
  const server = await createServer({
    configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    define: {
      'import.meta.env.VITE_FRAMETANGO': JSON.stringify('1'),
      'import.meta.env.VITE_API_BASE': JSON.stringify('https://api.frametango.com/')
    }
  })
  t.after(() => server.close())
  const { createWorkflowSocket } = await server.ssrLoadModule('/src/api/canvas/workflowSocket.js')
  for (const baseUrl of [undefined, 'wss://override.test']) {
    let endpoint
    const socket = createWorkflowSocket({
      workflowId: 'demo', baseUrl, getToken: () => 'test', clientId: 'demo',
      WebSocketImpl: class { constructor(url) { endpoint = url } close() {} }
    })
    socket.connect()
    socket.disconnect()
    assert.equal(endpoint.split('?')[0], (baseUrl || 'wss://api.frametango.com') + '/ws/canvas/workflow/demo')
  }
})
