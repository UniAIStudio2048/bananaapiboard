import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { frameTango } from '../../scripts/frameTango.mjs'

const plugin = frameTango('bananaapiboard')
const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const build = (path, src = read(path)) => plugin.transform(src, '/board/' + path)?.code ?? src

test('FrameTango has branded HTML, router fallback and all default homepage references', () => {
  assert.match(plugin.transformIndexHtml(read('index.html')), /<title>FrameTango \| AI Image & Video Canvas<\/title>/)
  for (const [path, count] of [['src/router/index.js', 1], ['src/utils/defaultHomeContent.js', 3]]) {
    const result = build(path)
    assert.equal(result.split('FrameTango').length - read(path).split('FrameTango').length, count)
    assert.doesNotMatch(result, /Nano Banana/)
  }
})

for (const [path, fields] of [
  ['src/components/canvas/PackageModal.vue', ['pkg.price', 'card.amount']],
  ['src/components/canvas/UserProfilePanel.vue', ['pkg.price', 'card.amount', 'amount', 'selectedPackage.price']],
  ['src/views/Packages.vue', ['pkg.price', 'card.amount']],
  ['src/views/User.vue', ['card.amount']]
]) {
  test(path + ' only gives the nine targeted cent amounts two decimal places', () => {
    const result = build(path)
    for (const field of fields) {
      const prefix = '(' + field + ' / 100).toFixed('
      const formula = text => text.slice(text.indexOf(prefix), text.indexOf(prefix) + prefix.length + 2)
      const original = formula(read(path))
      const branded = formula(result)
      assert.equal(original, prefix + '0)')
      assert.equal(branded, prefix + '2)')
      for (const [cents, expected] of [[1, '0.01'], [25, '0.25'], [199, '1.99'], [200, '2.00']]) {
        const context = { amount: cents, pkg: { price: cents }, card: { amount: cents }, selectedPackage: { price: cents } }
        assert.equal(runInNewContext(branded, context), expected)
        assert.equal(runInNewContext(original, context), (cents / 100).toFixed(0))
      }
    }
    if (path.endsWith('UserProfilePanel.vue')) assert.match(result, /rebate_rate .*?toFixed\(0\)/)
  })
}

const audio = 'src/components/canvas/nodes/AudioNode.vue'
function estimate(source, { usd, rate = 1, operation = 'single', maxMode = false, group = 1, model = {} }) {
  const declarations = ['isRunningHubAudio', 'isRunningHubMusic', 'isRunningHubSuno6'].map(
    name => source.split('\n').find(line => line.startsWith('const ' + name + ' = computed(')))
  const body = source.match(/const musicPointsCost = computed\([\s\S]*?\n}\)/)[0]
  const check = source.match(/if \((userPoints.value < musicPointsCost.value)\) \{\s+await showInsufficientPointsDialog/)[1]
  const instance = { value: { apiType: 'runninghub-audio', sunoV6: true, pointsCost: 7, usdToCny: rate, ...model } }
  return runInNewContext([...declarations, body, '({ cost: musicPointsCost.value, insufficient: userPoints => ' + check + ' })'].join('\n;'), {
    computed: fn => ({ value: fn() }), currentMusicModelConfig: instance, audioCapability: { value: 'music' },
    sunoV6Operation: { value: { usd } }, sunoV6Params: { operation, maxMode }, getUserNodeRate: () => group
  })
}

test('Suno 6 rounds before scaling once, then applies eligible Max and group rate before checking balance', () => {
  const branded = build(audio)
  for (const [options, base, ft] of [
    [{ usd: 0.0001 }, 1, 10], [{ usd: 0.2 }, 3, 30], [{ usd: 0.200001 }, 4, 40],
    [{ usd: 0.25 }, 4, 40], [{ usd: 0.25, operation: 'custom', maxMode: 'true', group: 1.125 }, 9, 90],
    [{ usd: 0.25, maxMode: true, group: 0.75 }, 3, 30],
    [{ usd: 'invalid' }, 7, 7], [{}, 7, 7], [{ usd: Infinity }, 7, 7],
    [{ usd: 0.25, model: { sunoV6: false, actualModel: 'other' } }, 7, 7],
    [{ usd: 0.25, model: { provider: 'seed' } }, 7, 7]
  ]) {
    for (const [source, expected] of [[read(audio), base], [branded, ft]]) {
      const { cost, insufficient } = estimate(source, options)
      assert.equal(cost, expected)
      assert.equal(insufficient({ value: expected - 0.01 }), true)
      assert.equal(insufficient({ value: expected }), false)
      assert.equal(insufficient({ value: expected + 0.01 }), false)
    }
  }
  const patched = read(audio).replace('Math.ceil(usd * rate * 15)', 'Math.ceil(usd * rate * 15) * 10')
  assert.equal(estimate(build(audio, patched), { usd: 0.25 }).cost, 40)
})

test('unknown or duplicate Suno formulas stop the brand build', () => {
  const source = read(audio)
  const formula = 'Math.ceil(usd * rate * 15) : Number(cost)'
  assert.throws(() => build(audio, source.replace(formula, 'Number(cost)')), /Unexpected FrameTango source/)
  assert.throws(() => build(audio, source + formula), /Unexpected FrameTango source/)
})
