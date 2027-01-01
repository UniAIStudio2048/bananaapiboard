import test from 'node:test'
import assert from 'node:assert/strict'
import * as refs from './promptMediaBindings.js'

const item = (source, index, url) => ({
  type: 'image', index, label: '图片' + index, url, key: 'image:node:' + source + ':' + index
})
const original = [item('a', 1, 'a.png'), item('b', 2, 'b.png')]
const prompt = '人物 @图片1 背景 @Image2 再次 @图片1'
const swapped = '人物 @图片2 背景 @Image1 再次 @图片2'
const bind = items => items.reduce(refs.bindMediaMention, {})
function sync(before, after, text = prompt, bindings = bind(before)) {
  return refs.syncPromptMediaMentions(text, bindings, after, { nodeData: { imageOrder: before.map(i => i.url) } })
}

test('reopening copied nodes recovers by unique image even after reorder and CDN transforms', () => {
  const before = [item('a', 1, 'https://test/a.png'), original[1]]
  const after = [item('copy-b', 1, 'b.png'), item('copy-a', 2, 'https://test/cdn-cgi/image/width=1024/a.png')]
  const result = sync(before, after)
  assert.equal(result.text, swapped)
  assert.deepEqual(result.bindings, bind(after))
  assert.equal(refs.imageMentionsReady(result.text, result.bindings, after), true)
  assert.deepEqual(sync(after, after, result.text, result.bindings), { text: swapped, bindings: result.bindings })
})

test('one disconnected input and one replacement remap only the missing role', () => {
  const after = [item('b', 1, 'b.png'), item('new', 2, 'replacement.png')]
  const result = sync(original, after)
  assert.equal(result.text, swapped)
  assert.deepEqual(result.bindings, bind(after))
  assert.deepEqual(result.imageOrder, ['b.png', 'replacement.png'])
  assert.equal(sync(original, after, '@图片1', bind([original[0]])).text, '@图片2')
})

test('partial, ambiguous and transient inputs never take over a missing binding', () => {
  for (const after of [
    [item('b', 1, 'b.png')],
    [item('c', 1, 'c.png'), item('d', 2, 'd.png')],
    [item('c', 1, 'a.png'), item('d', 2, 'a.png')],
    [item('b', 1, 'b.png'), item('c', 2, 'blob:pending')]
  ]) {
    const bindings = bind([original[0]])
    const result = sync(original, after, '@图片1', bindings)
    assert.deepEqual(result, { text: '@图片1', bindings })
    assert.equal(refs.imageMentionsReady(result.text, result.bindings, after), false)
  }
})

test('one output of a multi-image source can change without taking a remaining sibling', () => {
  const before = [item('a', 1, 'a.png'), item('a', 2, 'b.png')]
  const partial = [item('a', 1, 'b.png')]
  const onlyFirst = bind([before[0]])
  assert.deepEqual(sync(before, partial, '@图片1', onlyFirst), { text: '@图片1', bindings: onlyFirst })
  assert.equal(refs.imageMentionsReady('@图片1', onlyFirst, partial), false)
  const after = [...partial, item('a', 2, 'new.png')]
  assert.equal(sync(before, after).text, swapped)
})

test('same URL in copied sources stays attached to each source through sorting and replacement', () => {
  const sources = [{ source: { id: 'a' }, url: 'a.png' }, { source: { id: 'copy' }, url: 'a.png' }]
  const other = { source: { id: 'b' }, url: 'b.png' }
  assert.deepEqual(refs.orderReferenceImages([...sources, other], { imageOrder: ['b.png', 'a.png', 'a.png'] }), [other, ...sources])
  const before = [original[0], item('copy', 2, 'a.png')]
  const after = [item('copy', 1, 'a.png'), item('a', 2, 'new.png')]
  assert.equal(sync(before, after).text, swapped)
})

test('editing and upload completion can update imageOrder before the mention watcher', () => {
  const after = [item('a', 1, 'edited.png'), original[1]]
  const result = sync(after, after, prompt, bind(original))
  assert.deepEqual(result.bindings, bind(after))
  assert.equal(refs.imageMentionsReady(prompt, result.bindings, after), true)
})

test('a disconnected copy must not steal a surviving identical image', () => {
  const before = [original[0], item('copy', 2, 'a.png')]
  const bindings = bind([before[0]])
  const after = [item('copy', 1, 'a.png')]
  const result = sync(before, after, '@图片1', bindings)
  assert.deepEqual(result, { text: '@图片1', bindings })
  assert.equal(refs.imageMentionsReady(result.text, result.bindings, after), false)
})

test('a legacy binding without a URL can recover the copied source from saved order', () => {
  const after = [item('new-b', 1, 'b.png'), item('new-a', 2, 'a.png')]
  const legacy = { 'image:node:a:1': { type: 'image', label: '图片1' } }
  assert.equal(sync(original, after, '@图片1', legacy).text, '@图片2')
})

test('replacing an image with a copy of another input keeps both sources separate', () => {
  const after = [item('a', 1, 'b.png'), original[1]]
  assert.deepEqual(sync(original, after).bindings, bind(after))
})
