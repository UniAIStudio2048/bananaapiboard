import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { privateCanvasImagePath } from '../../utils/privateCanvasImage.js'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const panel = read('./HistoryPanel.vue')
const cached = read('../CachedImage.vue')

test('private history images skip anonymous preloading, including drag thumbnails', () => {
  const line = panel.match(/const preloadUrls = freshData\s*\.filter\((.*)\)/)[1]
  const isPrivateImage = url => privateCanvasImagePath(url, 'tenant', 'https://site.example/media')
  const allows = Function('isPrivateImage', 'return ' + line)(isPrivateImage)
  assert.equal(allows({ type: 'image', url: 'https://site.example/media/tenant/images/result.png' }), false)
  assert.equal(allows({ type: 'image', url: 'https://public.example/test.png' }), true)
  assert.match(panel, /item\.thumbnail_url && !isPrivateImage\(item\.thumbnail_url\)/)
})

test('cards load private images lazily without the public cache or CSS thumbnail', () => {
  assert.match(cached, /<template v-if="privatePath">\s*<PrivateCanvasImage[\s\S]*?hasBeenVisible[\s\S]*?:src="privatePath"/)
  assert.match(cached, /async function loadImage\(url\) \{\s*if \(privatePath\.value\) return/)
  assert.match(cached, /v-else-if="progressive && isLoading && blurSrc"/)
})

test('history zoom and delete previews also select the authenticated renderer', () => {
  for (const item of ['previewItem', 'deleteTarget']) {
    assert.ok(panel.includes(`isPrivateImage(${item}.url) ? PrivateCanvasImage : 'img'`))
  }
})

test('private preview metadata does not issue anonymous HEAD or Image requests', () => {
  assert.ok(panel.includes("resolveUrl: url => isPrivateImage(url) ? '' : getMediaUrl(url)"))
})

test('node history uses the private loader without nesting a retry button inside the version button', () => {
  const versions = read('./NodeResultHistory.vue')
  assert.match(versions, /<PrivateCanvasImage[^>]*privateCanvasImagePath\(version.output.url, getTenantId\(\)\)[^>]*thumbnail/)
  assert.match(read('./PrivateCanvasImage.vue'), /v-if="failed && thumbnail"/)
})
