import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { frameTango } from '../../scripts/frameTango.mjs'

function assets(app) {
  const files = {}
  frameTango(app).generateBundle.call({ emitFile: file => { files[file.fileName] = file.source } })
  return files
}

test('only the FrameTango public board publishes the policies', () => {
  for (const app of ['bananatenantmanager', 'bananatenantadmin']) {
    assert.deepEqual(assets(app), {})
  }
})

test('the static homepage links to both policies without JavaScript', () => {
  const index = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  const html = frameTango('bananaapiboard').transformIndexHtml(index)
  const fallback = html.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] || ''
  assert.match(fallback, /FrameTango/)
  assert.match(fallback, /href="\/privacy"/)
  assert.match(fallback, /href="\/terms"/)
  assert.doesNotMatch(frameTango('bananatenantmanager').transformIndexHtml(index), /href="\/(privacy|terms)"/)
})

test('policies are bilingual, public, canonical and independently readable', () => {
  const files = assets('bananaapiboard')
  for (const path of ['privacy', 'terms']) {
    const html = files[path + '/index.html']
    assert.ok(html, path)
    assert.equal(html, files[path + '.html'])
    const canonical = 'https://frametango.com/' + path
    assert.ok(html.includes('<link rel="canonical" href="' + canonical + '">'))
    assert.ok(files['sitemap.xml'].includes('<loc>' + canonical + '</loc>'))
    assert.doesNotMatch(files['robots.txt'], /Disallow: \/(privacy|terms)/)
    assert.match(html, /<html lang="en">/)
    assert.match(html, /lang="zh-CN"/)
    assert.match(html, /href="#zh"/)
    assert.match(html, /href="#en"/)
    assert.match(html, /mailto:support@frametango.com/)
    assert.match(html, /Effective date/)
    assert.match(html, /生效日期/)
    assert.doesNotMatch(html, /noindex|<script|\/api\/|Banana|draft|待核准|草案|under review/i)
  }
  assert.match(files['privacy.html'], /Cloudflare Turnstile/)
  assert.match(files['privacy.html'], /myaccount.google.com\/connections/)
  assert.match(files['privacy.html'], /permanently deleted/)
  assert.match(files['privacy.html'], /永久删除/)
})
