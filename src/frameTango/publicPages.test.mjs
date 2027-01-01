import assert from 'node:assert/strict'
import test from 'node:test'
import { pages, headTags, studioRoutes } from './publicPages.js'
import { scenePrompts } from './landing.js'

test('each public view has a unique URL, title and description and a reciprocal language pair', () => {
  assert.equal(pages.length, 36)
  for (const field of ['path', 'title', 'description', 'h1']) {
    assert.equal(new Set(pages.map(p => p[field])).size, pages.length, field)
  }
  assert.equal(studioRoutes({}).length, 36)
  for (const p of pages) {
    assert.equal(pages.find(q => q.path === p.peer)?.peer, p.path)
    assert.ok(headTags(p).includes('href="https://frametango.com' + p.path + '"'))
    assert.ok(!headTags(p).includes('name="rating"'))
    for (const link of [...p.links || [], p.cta].filter(Boolean)) {
      const url = link.href.split('#')[0]
      assert.ok(['/privacy', '/terms'].includes(url) || pages.some(q => q.path === url), url)
    }
    if (p.scene) assert.deepEqual(scenePrompts(p.scene, {}), [p.scene.prompt, p.scene.motionPrompt])
  }
})

test('14 distinct practice prompts support defaults and edits, with no implicit generation', () => {
  const exercises = pages.filter(p => p.workflow)
  assert.equal(exercises.length, 14)
  assert.equal(new Set(exercises.map(p => p.workflow.prompt)).size, 14)
  for (const { workflow: w, shots, scene, path } of exercises) {
    const render = (s, key) => s.replace(/{{(\w+)}}/g, (_, k) =>
      k === key ? 'OVERRIDE' : w.variables.find(v => v.key === k).value)
    const source = [w.promptTemplate, w.motionPromptTemplate].filter(Boolean)
    assert.deepEqual(source.map(s => render(s)), [w.prompt, w.motionPrompt].filter(Boolean), path)
    for (const { key } of w.variables) {
      assert.ok(source.some(s => render(s, key).includes('OVERRIDE')), path + ' ' + key)
    }
    if (shots) {
      assert.deepEqual(shots.map(s => [s.startSeconds, s.endSeconds]), [[0, 2], [2, 5], [5, 8]])
      for (const shot of shots) assert.doesNotMatch(render(shot.motionPromptTemplate), /{{|}}/)
    }
    assert.equal(Boolean(scene), path.includes('/templates/'))
  }
})

test('the sitemap contains exactly the bilingual studio, six template pairs and legal pages', async () => {
  const { frameTango } = await import('../../scripts/frameTango.mjs')
  const plugin = frameTango('bananaapiboard')
  const files = {}
  plugin.generateBundle.call({ emitFile: f => { files[f.fileName] = f.source } })
  const urls = [...files['sitemap.xml'].matchAll(/<loc>https:\/\/frametango\.com([^<]+)<\/loc>/g)].map(m => m[1])
  assert.deepEqual(urls, [...pages.map(p => p.path), '/privacy', '/terms'])
  assert.equal(urls.length, 38)
  for (const prefix of ['', '/zh']) {
    const templates = urls.filter(path => path.startsWith(prefix + '/templates/'))
    assert.equal(templates.length, 6)
    assert.deepEqual(urls.filter(path => path.startsWith(prefix + '/tools/')), [prefix + '/tools/ai-product-video-generator'])
  }
})

test('product and sneaker briefs use the reviewed shot directions', () => {
  for (const p of pages) {
    if (p.id === 'product') {
      assert.match(p.example, p.zh ? /8 秒/ : /eight-second/)
      assert.match(p.imageToVideo.example, p.zh ? /左缘/ : /left edge/)
      assert.doesNotMatch(p.answer + p.example, /sneaker|shoe|跑鞋/)
    }
    if (p.id === 'sneaker') {
      assert.match(p.title, p.zh ? /从鞋跟到鞋带/ : /Heel to Laces/)
      assert.doesNotMatch(JSON.stringify(p.workflow), /cushion|缓震/i)
    }
    if (p.id === 'amber') {
      assert.match(p.scene.prompt, p.zh ? /左边留空/ : /left side clear/)
      assert.match(p.scene.motionPrompt, p.zh ? /左边缘上行/ : /up the left edge/)
    }
  }
})
