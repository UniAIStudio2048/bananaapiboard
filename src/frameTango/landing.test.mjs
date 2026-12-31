import assert from 'node:assert/strict'
import test from 'node:test'
import copy from './copy.json' with { type: 'json' }
import { scenePrompts, sceneWorkflow, publicPrices } from './landing.js'
import { guides } from './guides.js'
import { frameTango } from '../../scripts/frameTango.mjs'

for (const language of ['en', 'zh']) {
  test(language + ' renders and customizes six editable workflows without starting a generation', () => {
    const { templates } = copy[language]
    assert.deepEqual(Object.keys(templates), ['amber', 'train', 'paper', 'sneaker', 'botanical', 'orbital'])
    for (const scene of Object.values(templates)) {
      assert.deepEqual(scenePrompts(scene, {}), [scene.prompt, scene.motionPrompt])
      const values = Object.fromEntries(scene.variables.map(v => [v.key, v.example]))
      const prompts = scenePrompts(scene, values)
      assert.doesNotMatch(prompts.join(' '), /{{|}}|undefined/)
      for (const v of scene.variables) assert.ok(prompts.join(' ').includes(v.example))
      const draft = sceneWorkflow(scene, prompts)
      assert.equal(draft.id, undefined)
      assert.equal(draft.spaceType, 'personal')
      assert.deepEqual(draft.nodes.map(n => n.type), ['image-input', 'video-input'])
      assert.deepEqual(draft.nodes.map(n => n.data.prompt), prompts)
      assert.ok(draft.nodes.every(n => n.data.status === 'idle' && n.data.nodeRole === 'generator'))
      assert.equal(draft.edges[0].source, draft.nodes[0].id)
      assert.equal(draft.edges[0].target, draft.nodes[1].id)
    }
  })
}

test('prices require verified USD config and valid enabled offers, including fractional dollars', () => {
  const usd = { currency_unit: 'USD', exchange_rate_points_per_currency: 100 }
  const offer = { enabled: true, duration_days: 1, price: 25, points: 25 }
  assert.equal(publicPrices({}, [offer]), null)
  assert.equal(publicPrices({ ...usd, currency_unit: 'CNY' }, [offer]), null)
  assert.equal(publicPrices(usd, null), null)
  const prices = publicPrices(usd, [offer, { ...offer, enabled: false }, { ...offer, price: null }])
  assert.deepEqual(prices, { rate: 100, plans: [{ days: 1, amount: '$0.25', credits: 25 }] })
})

test('crawler files include only public FrameTango routes and six localized guides', () => {
  const files = {}
  frameTango('bananaapiboard').generateBundle.call({ emitFile: f => { files[f.fileName] = f.source } })
  assert.match(files['robots.txt'], /Sitemap: https:\/\/frametango.com\/sitemap.xml/)
  assert.equal(guides.length, 6)
  for (const { slug, en, zh } of guides) {
    assert.ok(en.length >= 4 && zh.length === en.length)
    assert.ok(files['sitemap.xml'].includes('https://frametango.com/guide/' + slug + '</loc>'))
  }
  assert.match(files['sitemap.xml'], /\/pricing<\/loc>/)
  assert.doesNotMatch(files['sitemap.xml'], /\/auth|\/canvas|banana/i)
})

test('scene defaults and image descriptions follow the delivered artwork', () => {
  for (const { templates } of Object.values(copy)) {
    assert.match(templates.botanical.prompt, /dahlia|大丽花/)
    assert.match(templates.sneaker.prompt, /amber|琥珀/)
    assert.doesNotMatch(JSON.stringify(templates), /ticket|fern|车票|蕨叶/i)
    for (const scene of Object.values(templates)) assert.ok(scene.alt.length > 4)
  }
})

test('the exterior establishing shot and carriage template have distinct directions', () => {
  for (const { templates, gallery } of Object.values(copy)) {
    const exterior = gallery.train
    assert.notEqual(exterior.id, templates.train.id)
    for (const text of [exterior.alt, exterior.caption, ...scenePrompts(exterior, {})]) {
      assert.match(text, /coast|海岸/i)
      assert.doesNotMatch(text, /seat|lamp|座椅|台灯/i)
    }
    for (const text of [templates.train.alt, templates.train.caption, ...scenePrompts(templates.train, {})]) {
      assert.match(text, /seat|座椅/i)
    }
    const prompts = scenePrompts(exterior, Object.fromEntries(exterior.variables.map(v => [v.key, v.example])))
    for (const variable of exterior.variables) assert.ok(prompts.join(' ').includes(variable.example))
  }
})
