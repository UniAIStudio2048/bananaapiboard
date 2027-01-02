import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { privateImageResultPath } from '../utils/privateCanvasImage.js'

test('only owned images download with same-origin bearer and no redirect or fallback after denial', async () => {
  const source = readFileSync(new URL('./ownedImageDownload.js', import.meta.url), 'utf8')
  const site = 'https://frametango.com'
  const calls = []
  let token = 'test', status = 200
  const run = new Function('privateImageResultPath', 'getTenantId', 'startStreamDownload', 'triggerBlobDownload', 'fetch', 'localStorage',
    source.replace(/^import .*$/gm, '').replace('export async function', 'return async function'))(
    (url, data, tenant) => privateImageResultPath(url, data, tenant, site + '/media', site), () => 'default-tenant-001',
    url => calls.push(url), blob => calls.push(blob.size), (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer test')
      assert.equal(options.redirect, 'error')
      calls.push(url)
      return new Response('png', { status, headers: { 'content-type': 'image/png' } })
    }, { getItem: () => token })
  const path = '/media/default-tenant-001/images/ft-owned-00000000-0000-4000-8000-000000000001.png'
  await run(site + path, 'a.png')
  await run('https://elsewhere.example' + path)
  status = 403
  await assert.rejects(run(path))
  token = ''
  await assert.rejects(run(path))
  assert.deepEqual(calls, [path, 3, 'https://elsewhere.example' + path, path])
})

test('a legacy single output resolves locally by exact task without sending the source link', async () => {
  const taskId = '00000000-0000-4000-8000-000000000001'
  const url = 'https://provider.example/temporary.png?test=1'
  const data = { taskId, status: 'success', output: { url, urls: [url] } }
  const tenant = 'default-tenant-001'
  const site = 'https://frametango.com'
  const resolve = (src, node, origin = site) => privateImageResultPath(src, node, tenant, site + '/media', origin)
  assert.equal(resolve(url, data), '/media/' + tenant + '/images/ft-owned-' + taskId + '.png')
  assert.equal(resolve(url, data, 'https://other.example'), '')
  assert.equal(resolve(url, { ...data, taskId: '../other' }), '')
  assert.equal(resolve(url + '2', data), '')
  assert.equal(resolve(url, { ...data, output: { url, urls: [url, url] } }), '')
  assert.equal(resolve(url, { ...data, status: 'processing' }), '')
  assert.equal(data.output.url, url)
})

test('image preview, toolbar and selection download all use the authenticated image reader', () => {
  const source = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
  const node = source('components/canvas/nodes/ImageNode.vue')
  assert.match(node, /await downloadCanvasImageFile\(imageUrl, filename, previewNode\?\.data/)
  assert.match(node, /privatePreviewPath.value = privateImageResultPath\(currentImageUrl.value, props.data/)
  assert.match(node, /privatePreviewPath.value = privateImageResultPath\(nextItem.url,/)
  assert.match(source('components/canvas/ImageToolbar.vue'), /downloadCanvasImageFile\(url, filename, props.imageNode\?\.data/)
  assert.match(source('views/Canvas.vue'), /downloadCanvasImageFile\(media.url, fileName, media.kind === 'image'/)
})
