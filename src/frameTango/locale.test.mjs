import test from 'node:test'
import assert from 'node:assert/strict'
import { LANGUAGE_CODES } from '../i18n/index.js'
import { countryLanguage, detectLanguage, manualLanguage, countries } from './locale.js'

test('all product languages are reachable, including regional and script variants', () => {
  assert.deepEqual(new Set(Object.values(countries).flat()), new Set(LANGUAGE_CODES))
  for (const [country, lang] of Object.entries({ JP:'ja', KR:'ko', TW:'zh-TW', HK:'zh-TW', MO:'zh-TW',
    CN:'zh-CN', DE:'de', MX:'es', BR:'pt', AE:'ar', RU:'ru', FR:'fr', US:'en', XX:'en', ZZ:'en' })) {
    assert.equal(countryLanguage(country, ['it']), lang, country)
  }
  assert.equal(countryLanguage('CN', ['ug-CN']), 'ug')
  assert.equal(countryLanguage('CA', ['ja','fr-CA']), 'fr')
  assert.equal(countryLanguage('CA', ['ja']), 'en')
  assert.equal(countryLanguage('CH', ['fr','de']), 'fr')
  assert.equal(countryLanguage('TW', ['zh-Hans']), 'zh-TW')
  assert.equal(countryLanguage('JP', ['ko']), 'ja')
  assert.equal(countryLanguage('SG', ['zh-Hans-SG']), 'zh-CN')
  for (const invalid of ['__proto__','constructor','US-JP','',null]) assert.equal(countryLanguage(invalid, ['ja']), 'en')
})

test('only same-origin uncached edge responses can select a country', async () => {
  const trace = text => async (url, options) => {
    assert.equal(url, '/cdn-cgi/trace')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.referrerPolicy, 'no-referrer')
    return new Response(text, {headers:{'Content-Type':'text/plain'}})
  }
  assert.equal(await detectLanguage(trace('fl=abc\nloc=KR\n'), ['ja']), 'ko')
  for (const read of [trace('loc=JP\nloc=CN'),trace('loc=ZZ'),trace('invalid'),async()=>new Response('loc=DE',{status:403}),
    async()=>new Response('loc=DE',{headers:{'content-type':'text/html'}}),async()=>{ throw Error() }]) {
    assert.equal(await detectLanguage(read, ['zh-CN']), 'en')
  }
})

test('old public route values are ambiguous, new manual choices are explicit', () => {
  const stored = (language, choice) => ({getItem: key => key === 'language' ? language : choice})
  for (const legacy of ['zh-CN','en',null,'XX']) assert.equal(manualLanguage(stored(legacy), LANGUAGE_CODES), undefined)
  for (const lang of LANGUAGE_CODES) assert.equal(manualLanguage(stored('en',lang), LANGUAGE_CODES),lang)
  assert.equal(manualLanguage(stored('ja'),LANGUAGE_CODES),'ja')
  assert.equal(manualLanguage({getItem(){throw Error()}},LANGUAGE_CODES), undefined)
})

test('multilingual regions only use a locally supported browser language', () => {
  for (const [country, preferred, expected] of [
    ['GQ', 'pt-PT', 'pt'], ['PR', 'en-US', 'en'], ['CF', 'fr', 'fr'], ['RW', 'fr', 'fr'],
    ['BI', 'fr', 'fr'], ['SC', 'fr', 'fr'], ['VU', 'fr', 'fr'], ['MU', 'fr', 'fr'],
    ['SS', 'en', 'en'], ['ER', 'ar', 'ar'], ['EH', 'ar', 'ar'], ['GW', 'de', 'pt'],
    ['CN', 'ug-Arab-CN', 'ug'], ['KZ', 'ru', 'ru'], ['XX', 'pt', 'en']
  ]) assert.equal(countryLanguage(country, [preferred]), expected, country)
})
