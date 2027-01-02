import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createCanvasVideo, privateVideoUrl } from './canvasVideo.js'

const base = 'https://frametango.com/media'
const url = base + '/default-tenant-001/videos/a.mp4'
const tick = () => new Promise(resolve => setImmediate(resolve))
function harness() {
  const requests = [], streams = []
  let session = 'owner'
  const directive = createCanvasVideo({
    base, session: () => session,
    stream: { mounted(el, binding) { el.src = binding.value; streams.push(el.src) }, beforeUnmount() {} },
    fetchVideo(source, signal) {
      return new Promise((resolve, reject) => requests.push({ source, signal, resolve, reject }))
    }
  })
  function mount(value = url, modifiers = {}) {
    const el = { removeAttribute() { delete this.src }, load() {} }
    directive.mounted(el, { value, modifiers })
    return el
  }
  return { mount, requests, streams, directive, login(value) { session = value } }
}

test('private playback is scoped to the configured media base, public and blob sources stay direct', () => {
  assert.equal(privateVideoUrl(url, ''), '')
  assert.equal(privateVideoUrl(url + '?q=x#t', base), url)
  assert.equal(privateVideoUrl('/media/canvas/t/uploads/a.mov', base), base + '/canvas/t/uploads/a.mov')
  assert.equal(privateVideoUrl('https://frametango.com.evil/media/t/videos/a.mp4', base), '')
  const h = harness()
  const publicUrl = 'https://files.bananahub.cc/t/videos/a.mp4'
  assert.equal(h.mount(publicUrl).src, publicUrl)
  assert.equal(h.mount(publicUrl, { direct: true }).src, publicUrl)
  assert.equal(h.mount('blob:local').src, 'blob:local')
  assert.deepEqual(h.streams, [publicUrl])
  assert.equal(h.requests.length, 0)
})

test('node and preview share bytes until last release, never between sessions', async () => {
  const h = harness()
  const a = h.mount(), b = h.mount()
  assert.equal(a.src, undefined)
  assert.equal(h.requests.length, 1)
  h.requests[0].resolve(new Blob(['video']))
  await tick()
  assert.match(a.src, /^blob:/)
  assert.equal(a.src, b.src)
  const original = b.src
  h.login('other')
  const c = h.mount()
  assert.equal(c.src, undefined)
  assert.equal(h.requests.length, 2)
  h.directive.beforeUnmount(a)
  assert.equal(await (await fetch(original)).text(), 'video')
  h.directive.beforeUnmount(b)
  await assert.rejects(fetch(original))
  h.directive.beforeUnmount(c)
  assert.equal(h.requests[1].signal.aborted, true)
})

test('replacement, stale responses and denial never expose private URLs or trigger public fallback', async () => {
  const h = harness()
  const el = h.mount()
  h.directive.updated(el, { value: url.replace('a.mp4', 'b.mp4'), oldValue: url, modifiers: {} })
  assert.equal(h.requests[0].signal.aborted, true)
  h.requests[0].resolve(new Blob(['old']))
  h.requests[1].reject(new Error('denied'))
  await tick()
  assert.equal(el.src, undefined)
  assert.deepEqual(h.streams, [])
  h.login('')
  assert.equal(h.mount().src, undefined)
  assert.equal(h.requests.length, 2)
})

test('canvas video previews do not bind a raw src before authentication', () => {
  for (const name of ['nodes/VideoNode', 'HistoryPanel', 'AssetPreviewModal']) {
    const text = readFileSync(new URL('../components/canvas/' + name + '.vue', import.meta.url), 'utf8')
    const players = text.match(/<video\s[^>]*?v-canvas-video[^>]*>/g) || []
    assert.ok(players.length >= 2, name)
    for (const tag of players) assert.doesNotMatch(tag, /:src=/)
  }
})

test('offscreen history cards release resources and ignore old intersection callbacks', async t => {
  const callbacks = []
  globalThis.IntersectionObserver = class {
    constructor(callback) { callbacks.push(callback) }
    observe() {}
    disconnect() {}
  }
  t.after(() => { delete globalThis.IntersectionObserver })
  const h = harness()
  const el = h.mount(url, { lazy: true })
  assert.equal(h.requests.length, 0)
  callbacks[0]([{ isIntersecting: true }])
  h.requests[0].resolve(new Blob(['video']))
  await tick()
  const original = el.src
  callbacks[0]([{ isIntersecting: false }])
  assert.equal(el.src, undefined)
  await assert.rejects(fetch(original))
  h.directive.beforeUnmount(el)
  callbacks[0]([{ isIntersecting: true }])
  assert.equal(h.requests.length, 1)
})
