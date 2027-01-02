import { test } from 'node:test'
import assert from 'node:assert/strict'
import { creditUnit, countText } from './counts.js'

test('canvas nouns agree with the count and never rewrite a supplied title', () => {
  for (const [lang, amount, unit] of [['en',1,'credit'], ['en',0,'credits'], ['ru',1,'балл'],
    ['ru',22,'балла'], ['ru',11,'баллов'], ['de',1,'Punkt'], ['fr',2,'points'], ['ar',5,'نقاط']]) {
    assert.equal(creditUnit(lang, amount, '?'), unit)
  }
  assert.equal(countText('es', 'canvas.templates.nodeCount', '{count} nodos', { count: 1 }), '{count} nodo')
  assert.equal(countText('ru', 'canvas.templates.nodeCount', '{count} узлов', { count: 22 }), '{count} узла')
  assert.equal(countText('en', 'imageGen.insufficientPointsDetail', '{count} runs: {required} credits', { count: 1, required: 2 }), '{count} run: {required} credits')
  assert.equal(countText('en', 'test', '{name} · {count} images', { name: '1 credits', count: 1 }), '{name} · {count} image')
})
