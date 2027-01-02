import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { privateCanvasImagePath } from '../utils/privateCanvasImage.js'

test('only owned images download with same-origin bearer and no redirect or fallback after denial', async () => {
  const source = readFileSync(new URL('./ownedImageDownload.js', import.meta.url), 'utf8')
  const site = 'https://frametango.com'
  const calls = []
  let token = 'test', status = 200
  const run = new Function('privateCanvasImagePath', 'getTenantId', 'startStreamDownload', 'triggerBlobDownload', 'fetch', 'localStorage',
    source.replace(/^import .*$/gm, '').replace('export async function', 'return async function'))(
    (url, tenant) => privateCanvasImagePath(url, tenant, site + '/media', site), () => 'default-tenant-001',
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
