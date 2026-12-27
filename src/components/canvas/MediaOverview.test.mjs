import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { getOverviewLayout } from './mediaOverviewLayout.js'
import { loadOverviewImage } from './loadOverviewImage.js'

test('缩放进入总览时，已加载的源图、单图和视频沿用完整节点布局，空卡片和多图保留原高度', () => {
  const source = readFileSync(new URL('./MediaOverview.vue', import.meta.url), 'utf8')
  const layout = (data, video = false, loaded = 'a') =>
    getOverviewLayout(data, video, 'a', loaded)?.type ?? null
  assert.equal(layout({ nodeRole: 'source', sourceImages: ['a'] }), 'source')
  assert.equal(layout({ output: { url: 'a' } }), 'single')
  assert.equal(layout({ output: { urls: ['a'] } }), 'single')
  assert.equal(layout({ output: { url: 'movie' } }, true), 'video')
  assert.equal(layout({ output: { urls: ['a', 'b'] } }), null)
  assert.equal(layout({}), null)
  assert.equal(layout({ output: { url: 'a' } }, false, 'previous'), null)
  assert.match(source, /height: previewLayout \? 'auto' : height \+ 'px'/)
  assert.match(source, /\.media-overview\[data-layout\] img \{[^}]*height: auto/)
})

test('视频封面与完整节点一样优先采用视频尺寸，缺失时使用配置比例或 16:9', () => {
  const ratio = data => getOverviewLayout({ ...data, output: { url: 'movie' } }, true, 'cover', 'cover').aspectRatio
  assert.equal(ratio({ videoWidth: 720, videoHeight: 1280, aspectRatio: '1:1' }), '720 / 1280')
  assert.equal(ratio({ aspectRatio: '9:16' }), '9 / 16')
  assert.equal(ratio({ aspectRatio: 'adaptive' }), '16 / 9')
  assert.equal(ratio({}), '16 / 9')
})

test('总览用显示元素本身解码，取消时不再发起原图重试', async () => {
  const img = { removeAttribute() { this.src = '' }, decode: async () => { throw Error('cancel') } }
  const stop = loadOverviewImage(img, 'small', () => 'original')
  assert.equal(img.src, 'small')
  stop()
  await Promise.resolve()
  assert.equal(img.src, '')
})
test('缩略图失败时同一名额最多重试一次原图', async () => {
  const requests = []
  const img = { removeAttribute() { this.src = '' }, decode: async () => {
    requests.push(img.src)
    throw Error('failed')
  } }
  const stop = loadOverviewImage(img, 'small', () => 'original')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(requests, ['small', 'original'])
  stop()
  assert.equal(img.src, '')
})
test('总览仅保留一个显示图片和原有的连接点', () => {
  const source = readFileSync(new URL('./MediaOverview.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /CanvasNodeImage|new Image\(/)
  assert.match(source, /<Handle id="input"/)
  assert.match(source, /<Handle id="output"/)
})

test('无 decode 的浏览器等到图片加载完再释放名额', async () => {
  const img = { removeAttribute() { this.src = '' } }
  const stop = loadOverviewImage(img, 'small', () => 'original')
  assert.equal(typeof img.onload, 'function')
  img.onload()
  await Promise.resolve()
  stop()
  assert.equal(img.onload, null)
})

test('同素材切换清晰度，原图保留到下一档解码完成；取消后不允许迟到覆盖', async () => {
  let finish
  const img = { src: 'old', removeAttribute() { this.src = '' } }
  const loader = { decode: () => new Promise(resolve => { finish = resolve }) }
  const stop = loadOverviewImage(img, 'next', () => '', () => loader)
  assert.equal(img.src, 'old')
  assert.equal(loader.src, 'next')
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(img.src, 'next')
  stop(true)
  assert.equal(img.src, 'next')
  const cancel = loadOverviewImage(img, 'late', () => '', () => loader)
  cancel()
  finish()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(img.src, '')
})

test('图片和视频总览仅在没有预览时显示占位边框和底色', () => {
  const source = readFileSync(new URL('./MediaOverview.vue', import.meta.url), 'utf8')
  assert.match(source, /:class="\{ 'is-placeholder': !preview \}"/)
  assert.doesNotMatch(source.match(/\.media-overview \{([^}]+)\}/)[1], /border:|background:/)
  assert.match(source, /\.media-overview\.is-placeholder \{[^}]*border:[^}]*background:/)
  assert.match(source, /\.media-overview img \{[^}]*object-fit: contain/)
})
