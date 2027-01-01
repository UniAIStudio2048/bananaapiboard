import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const host = 'nsfw.frametango.com'
const origin = 'https://' + host
const pages = ['/', '/tools/nsfw-ai-image-generator', '/tools/nsfw-ai-video-generator']

test('requires both the brand and dedicated host, outputs only the isolated guide', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ft-guide-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const out = join(dir, 'site')
  const run = (brand, target) => spawnSync(process.execPath,
    [fileURLToPath(new URL('build.mjs', import.meta.url)), out],
    { env: { VITE_FRAMETANGO: brand, FRAMETANGO_ADULT_HOST: target }, encoding: 'utf8' })
  for (const args of [['0', host], ['1', 'frametango.com'], ['1', '']]) {
    assert.notEqual(run(...args).status, 0)
    assert.equal(existsSync(out), false)
  }
  const build = run('1', host)
  assert.equal(build.status, 0, build.stderr)
  assert.notEqual(run('1', host).status, 0)
  const read = path => readFileSync(join(out, path), 'utf8')
  assert.ok(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'))
  assert.deepEqual([...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]), pages.map(p => origin + p))
  for (const p of pages) {
    const html = read(p === '/' ? 'index.html' : p + '.html')
    assert.ok(html.includes('<link rel="canonical" href="' + origin + p + '">'))
    assert.doesNotMatch(html, /NSFW Studio|Open the (image|video) canvas/i)
    for (const tag of ['og:image', 'twitter:image']) {
      assert.ok(html.includes(tag + '" content="' + origin + '/FrameTango-share.jpg"'))
      assert.ok(html.includes(tag + ':alt" content="FrameTango, 18+. Same account. Same canvas.'))
    }
    assert.match(html, /src="\/FrameTango-hero.webp"/)
    assert.equal(html.includes('<video '), p === '/')
    assert.ok(html.includes('Open FrameTango canvas'))
    assert.ok(html.includes('打开 FrameTango 画布'))
    for (const key of ['og:title', 'og:description', 'twitter:title', 'twitter:description']) {
      const fields = [...html.matchAll(new RegExp(key + '" content="([^"]+)"', 'g'))]
      assert.equal(fields.length, 2)
      assert.match(fields[0][1], /canvas/i)
      assert.match(fields[1][1], /画布/)
    }
    assert.match(html, /name="rating" content="adult"/)
    assert.doesNotMatch(html, /noindex|nosnippet|Seedance 2\.0|unrestricted|uncensored|href="[^"]*\/canvas/i)
    assert.match(html, /frametango\.com\/terms/)
    assert.match(html, /frametango\.com\/privacy/)
    const faq = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1])
    assert.equal(faq.url, origin + p)
    assert.equal(faq.isFamilyFriendly, false)
    assert.ok(faq.mainEntity.length >= 2)
    for (const q of faq.mainEntity) {
      assert.ok(html.includes(q.name))
      assert.ok(html.includes(q.acceptedAnswer.text))
    }
    if (p === pages[2]) assert.match(html, /id="image-to-video"/)
  }
  assert.match(read('gate.js'), /canvas.href = 'https:\/\/frametango\.com\/canvas'/)
  assert.doesNotMatch(read('gate.js'), /localStorage|sessionStorage|cookie|fetch\(|sendBeacon|location\.search/)
})
