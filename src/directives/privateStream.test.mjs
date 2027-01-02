import test from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateStream } from './privateStream.js'
import { createStreamVideoPlayback } from '../utils/streamVideoPlayback.js'

const url = 'https://frametango.com/media/t/videos/test.mp4'
const ready = { width:562, height:748, status: 'ready', playbackUrl: 'https://customer-test.cloudflarestream.com/signed/manifest/video.m3u8',
  posterUrl: 'https://customer-test.cloudflarestream.com/signed/thumbnails/thumbnail.jpg' }
const next = () => new Promise(resolve => setImmediate(resolve))
function player() {
  const listeners = {}
  return { dataset:{}, removeAttribute() {}, poster: '', paused: true, load() {}, canPlayType: () => 'maybe',
    addEventListener(type, fn) { listeners[type] = fn }, removeEventListener(type) { delete listeners[type] },
    fail() { listeners.error?.() } }
}
test('preview uses signed native stream and falls back only via authenticated blob on error', async () => {
  const play = createPrivateStream(async () => ready)
  const el = player()
  let count = 0
  const stop = play(el, url, 'owner', false, () => true, () => count++)
  await next()
  assert.equal(el.src, ready.playbackUrl)
  assert.equal(el.poster, ready.posterUrl)
  assert.equal(el.crossOrigin, 'anonymous')
  assert.equal(el.dataset.streamWidth, '562')
  el.fail()
  assert.equal(el.dataset.streamWidth, undefined)
  assert.equal(count, 1)
  assert.notEqual(el.src, url)
  stop()
})
test('cards request only the poster and share in-flight resolution, never between owners', async () => {
  let calls = 0
  const play = createPrivateStream(async () => { calls++; return ready })
  const a = player(), b = player()
  const stop = play(a, url, 'one', true, () => true, assert.fail)
  play(b, url, 'one', true, () => true, assert.fail)
  play(player(), url, 'two', true, () => true, assert.fail)
  stop()
  await next()
  assert.equal(calls, 2)
  assert.equal(a.poster, '')
  assert.equal(b.poster, ready.posterUrl)
  assert.equal(b.src, undefined)
})
test('pending, unavailable and unsupported players use the private fallback, stale sessions do nothing', async () => {
  for (const resolve of [async () => ({ status:'encoding' }), async () => { throw Error() }, async () => ready]) {
    const play = createPrivateStream(resolve)
    let calls = 0
    const el = player()
    el.canPlayType = () => ''
    play(el, url, 'user', false, () => true, () => calls++)
    play(player(), url, 'user', false, () => false, assert.fail)
    await next()
    await next()
    assert.equal(calls, 1)
    assert.equal(el.src, undefined)
  }
})
test('fatal HLS errors never install the original private URL', async () => {
  let fail, calls = 0
  class Hls {
    static isSupported() { return true }
    static Events = { ERROR: 'error' }
    on(_, fn) { fail = fn }
    loadSource() {}
    attachMedia() {}
    destroy() {}
  }
  const el = player()
  el.canPlayType = () => ''
  const control = createStreamVideoPlayback(el, url, { resolve: async () => ready,
    loadHls: async () => Hls, onFallback: () => calls++ })
  await control.start()
  fail(null, {fatal:true})
  assert.equal(calls, 1)
  assert.equal(el.src, undefined)
})
