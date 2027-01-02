import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const client = readFileSync(new URL('./client.js', import.meta.url), 'utf8')
function harness(response, brand = '1') {
  const source = client.match(/export async function downloadCanvasVideo\([^]*?\n\}\s+export async function fetchPrivateCanvasVideo\([^]*?\n\}/)?.[0]
  assert.ok(source)
  const requests = [], saved = [], legacy = []
  const download = new Function('getApiUrl', 'getHeaders', 'fetch', 'triggerBlobDownload', 'smartDownload', 'correctFilenameExtension',
    source.replaceAll('export ', '').replace('import.meta.env.VITE_FRAMETANGO', JSON.stringify(brand)) + '\nreturn downloadCanvasVideo')(
    path => 'https://api.example.test' + path, () => ({ Authorization: 'Bearer fixture' }),
    async (...args) => { requests.push(args); return response }, (...args) => saved.push(args), (...args) => legacy.push(args), name => name)
  return { download, requests, saved, legacy }
}

test('both video node actions save only authenticated video bytes, without query credentials', async () => {
  for (const path of ['nodes/VideoNode.vue', 'NodeContextMenu.vue']) {
    assert.match(readFileSync(new URL('../components/canvas/' + path, import.meta.url), 'utf8'), /await downloadCanvasVideo\(/)
  }
  const { download, requests, saved, legacy } = harness(new Response('payload', { headers: { 'Content-Type': 'video/mp4' } }))
  await download('https://cdn.example.test/a.mp4?signature=private#extra', 'clip.mp4')
  const [[url, init]] = requests
  assert.equal(url, 'https://api.example.test/api/videos/download')
  assert.equal(init.method, 'POST')
  assert.equal(init.redirect, 'error')
  assert.equal(init.headers.Authorization, 'Bearer fixture')
  assert.deepEqual(JSON.parse(init.body), { url: 'https://cdn.example.test/a.mp4' })
  assert.equal(await saved[0][0].text(), 'payload')
  assert.equal(saved[0][1], 'clip.mp4')
  assert.equal(legacy.length, 0)
})

test('no navigation or fallback for denial, empty or non-video responses', async () => {
  for (const result of [new Response('denied', { status: 401 }), new Response('html'), new Response('', { headers: { 'Content-Type': 'video/mp4' } })]) {
    const { download, saved, legacy } = harness(result)
    await assert.rejects(download('https://cdn.example.test/a.mp4', 'a.mp4'))
    assert.deepEqual([saved.length, legacy.length], [0, 0])
  }
})

test('non-brand browser downloads keep the previous flow', async () => {
  const { download, requests, legacy } = harness(null, '0')
  await download('https://cdn.example.test/a.mp4', 'a.mp4')
  assert.deepEqual(legacy, [['https://cdn.example.test/a.mp4', 'a.mp4']])
  assert.equal(requests.length, 0)
})
