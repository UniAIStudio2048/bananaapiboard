import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { frameTango } from '../../scripts/frameTango.mjs'

test('only the brand board emits the studio mark after the tenant-managed icon', () => {
  const index = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  for (const app of ['bananaapiboard', 'bananatenantadmin', 'bananatenantmanager']) {
    const plugin = frameTango(app)
    const files = {}
    plugin.generateBundle.call({ emitFile: f => { files[f.fileName] = f.source } })
    const html = plugin.transformIndexHtml(index)
    if (app !== 'bananaapiboard') {
      assert.deepEqual(files, {})
      assert.doesNotMatch(html, /ft-mark/)
      continue
    }
    for (const page of [html, files['privacy.html'], files['terms.html']]) {
      assert.deepEqual([...page.matchAll(/<link rel="icon"[^>]*href="([^"]+)"/g)].map(m => m[1]),
        ['/favicon.ico', '/assets/ft-mark-v1.svg'])
    }
    const svg = String(files['assets/ft-mark-v1.svg'])
    const studio = readFileSync(new URL('FrameStudio.vue', import.meta.url), 'utf8')
    assert.ok(svg.includes(studio.match(/<path d="M12 2 [^"]+"/)[0]))
    assert.match(svg, /stroke="#f9c272"/)
    assert.equal(files['favicon.ico'].readUInt16LE(2), 1)
    assert.equal(files['favicon.ico'].readUInt16LE(4), 4)
  }
})
