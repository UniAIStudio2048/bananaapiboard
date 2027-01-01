import test from 'node:test'
import assert from 'node:assert/strict'
import { privateCanvasImagePath, requestPrivateImage } from './privateCanvasImage.js'

const base = 'https://site.example/media'
const path = '/media/tenant/images/one.png'
const approved = value => privateCanvasImagePath(value, 'tenant', base)

test('only configured image results become same-origin paths', () => {
  assert.equal(approved('https://site.example' + path), path)
  assert.equal(approved(path), path)
  assert.equal(approved('/api/images/file/task-1'), '/api/images/file/task-1')
  assert.equal(privateCanvasImagePath(path, 'tenant', ''), '')
})

test('external, signed, cross-tenant and ambiguous paths never receive auth', () => {
  for (const input of ['https://other.example' + path, 'https://site.example.evil' + path,
    '//site.example' + path, 'https://user@site.example' + path, path + '?x=1', path + '#x',
    path.replace('tenant', 'other'), path.replace('one', '../one'), path.replace('one', '%2e%2e/one'),
    path.replace('one', 'one\\two'), '/api/images/download?url=other', '/api/images/file/../me',
    '/media/tenant/videos/one.mp4', 'blob:demo', 'data:image/png,a', null]) assert.equal(approved(input), '')
})

test('root and www share paths but other deployments do not inherit access', () => {
  for (const origin of ['https://site.example', 'https://www.site.example']) {
    for (const src of [path, 'https://site.example' + path, 'https://www.site.example' + path]) {
      assert.equal(privateCanvasImagePath(src, 'tenant', base, origin), path)
    }
  }
  for (const origin of ['https://other.example', 'https://site.example:444', 'http://site.example']) {
    assert.equal(privateCanvasImagePath(path, 'tenant', base, origin), '')
  }
  for (const src of [path + '/', path + '\n', path + '%00', path + '?signature=x',
    'https://www.site.example.evil' + path, 'https://site.example:9443' + path,
    '/api/images/file/id?preview=true', '/api/images/file/id#hash', path.replace('/images/', '/images//')]) {
    assert.equal(approved(src), '')
  }
})

test('only the fra dev server can resolve FrameTango images through the local API', () => {
  const local = 'http://127.0.0.1:3002'
  const media = 'https://frametango.com/media'
  const src = 'https://frametango.com' + path
  assert.equal(privateCanvasImagePath(src, 'tenant', media, local), '')
  assert.equal(privateCanvasImagePath(src, 'tenant', media, local, true), path)
  assert.equal(privateCanvasImagePath(src, 'tenant', media, 'http://127.0.0.1:3001', true), '')
  assert.equal(privateCanvasImagePath(path, 'tenant', base, local, true), '')
  assert.equal(privateCanvasImagePath(src, 'other', media, local, true), '')
  assert.equal(privateCanvasImagePath(src + '?url=other', 'tenant', media, local, true), '')
})

test('private images opt in to the files redirect and retry the original path once on network failure', async () => {
  const calls = []
  const ok = await requestPrivateImage(path, async url => {
    calls.push(url)
    if (calls.length === 1) throw new TypeError('Failed to fetch')
    return 'image'
  })
  assert.equal(ok, 'image')
  assert.deepEqual(calls, [path + '?delivery=files', path])
  await assert.rejects(requestPrivateImage(path, async url => {
    calls.push(url)
    throw new TypeError('offline')
  }), /offline/)
  assert.equal(calls.length, 4)
})

test('no storage retry for authorization failures, cancellation, or local API requests', async () => {
  const calls = []
  for (const status of [200, 401, 403, 404]) {
    const result = await requestPrivateImage(path, async url => {
      calls.push(url)
      return { status }
    })
    assert.equal(result.status, status)
  }
  await assert.rejects(requestPrivateImage(path, async url => {
    calls.push(url)
    throw new DOMException('cancelled', 'AbortError')
  }), { name: 'AbortError' })
  assert.deepEqual(calls, Array(5).fill(path + '?delivery=files'))
  for (const api of ['/api/images/file/task-1', '/api/images/download?url=local']) {
    await assert.rejects(requestPrivateImage(api, async url => {
      calls.push(url)
      throw new TypeError('offline')
    }), /offline/)
  }
  assert.deepEqual(calls.slice(5), ['/api/images/file/task-1', '/api/images/download?url=local'])
})
