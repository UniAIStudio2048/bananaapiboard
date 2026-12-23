import test from 'node:test'
import assert from 'node:assert/strict'
import * as refs from './promptMediaBindings.js'
import { applyOrderedMediaReplacements } from './videoReferenceOrdering.js'

const images = ['hall', 'noah', 'ryan', 'layout', 'megan', 'olivia']
const text = '诺亚 @图片2 奥利维娅 @图片6 瑞安 @图片3 梅根 @图片5 站位 @图片4 场景 @图片1'
function items(urls) {
  return urls.map((url, i) => ({ type: 'image', url, key: 'image:node:' + url + ':' + (i + 1), index: i + 1, label: '图片' + (i + 1) }))
}
const bindings = items(images).reduce(refs.bindMediaMention, {})
const legacy = { imageOrder: images.slice(0, 4), promptMentionBindings: bindings }
const shuffled = ['layout', 'olivia', 'ryan', 'noah', 'megan', 'hall']

test('legacy four-slot order restores both bound actors and persists all six slots once', () => {
  const ordered = refs.orderReferenceImages(shuffled, legacy)
  assert.deepEqual(ordered, images)
  const patch = refs.syncPromptMediaMentions(text, bindings, items(ordered), { nodeData: legacy })
  assert.equal(patch.text, text)
  assert.deepEqual(patch.imageOrder, images)
  const saved = JSON.parse(JSON.stringify({ ...legacy, imageOrder: patch.imageOrder }))
  const reopened = refs.orderReferenceImages([...images].reverse(), saved)
  assert.deepEqual(reopened, images)
  assert.equal(refs.syncPromptMediaMentions(text, bindings, items(reopened), { nodeData: saved }).imageOrder, undefined)
  const assets = shuffled.slice().map(url => ({ sourceUrls: [url], replacementUrl: 'asset://' + url }))
  assert.deepEqual(applyOrderedMediaReplacements(reopened, assets), images.map(url => 'asset://' + url))
})

test('missing source never borrows another identity or rewrites order while reconnecting', () => {
  const partial = items(images.filter(url => url !== 'megan'))
  const result = refs.syncPromptMediaMentions(text, bindings, partial, { nodeData: legacy })
  assert.equal(result.imageOrder, undefined)
  assert.equal(refs.imageMentionsReady('梅根 @图片5', bindings, partial), false)
  assert.deepEqual(refs.orderReferenceImages([...partial.map(item => item.url), 'megan'], legacy), images)
  assert.equal(refs.imageMentionsReady(text, bindings, items(images)), true)
})

test('explicit drag wins and remaps mentions once, including after a tab round trip', () => {
  const drag = [...images.slice(0, 4), 'olivia', 'megan']
  const data = { ...legacy, imageOrder: drag }
  const ordered = refs.orderReferenceImages(shuffled, data)
  const patch = refs.syncPromptMediaMentions(text, bindings, items(ordered), { nodeData: data })
  assert.match(patch.text, /奥利维娅 @图片5 瑞安 @图片3 梅根 @图片6/)
  assert.deepEqual(refs.orderReferenceImages(images, { ...data, promptMentionBindings: patch.bindings }), drag)
})

test('unbound new edges append once, transient media and readonly views never publish order', () => {
  const ordered = refs.orderReferenceImages(['c', 'b', 'a'], { imageOrder: ['a', 'b'] })
  assert.deepEqual(ordered, ['a', 'b', 'c'])
  const sync = (urls, nodeData, mediaReady = true) => refs.syncPromptMediaMentions('', {}, items(urls), { nodeData, mediaReady }).imageOrder
  assert.deepEqual(sync(ordered, {}), ordered)
  assert.equal(sync(ordered, { readonly: true }), undefined)
  assert.equal(sync(ordered, {}, false), undefined)
  assert.equal(sync(['a', 'blob:local'], {}), undefined)
})

test('preview transformations keep the original slot and duplicate URLs retain multiplicity', () => {
  const a = 'https://files.test/a.png'
  const preview = 'https://files.test/cdn-cgi/image/width=1024,fit=scale-down/a.png'
  assert.deepEqual(refs.orderReferenceImages(['b', preview, 'b'], { imageOrder: [a, 'b', 'b'] }), [preview, 'b', 'b'])
})

test('switching display language preserves the identity and canonical submission label', () => {
  const localized = items(images).map(item => ({ ...item, label: 'Picture' + item.index }))
  const result = refs.syncPromptMediaMentions(text, bindings, localized)
  assert.equal(result.text, text)
  assert.deepEqual(result.bindings, bindings)
  const previous = { 'image:node:megan:5': { type: 'image', label: 'Picture5', url: 'megan' } }
  assert.equal(refs.syncPromptMediaMentions('梅根 @Picture5', previous, items(shuffled)).text, '梅根 @Picture5')
  assert.equal(refs.syncPromptMediaMentions('梅根 @Picture5', previous, items(images.slice().reverse())).text, '梅根 @Picture2')
})

test('English and Chinese mentions share node identities and retain their typed language', () => {
  const mixed = 'A @Image5 B @图片6 C @picture5 D @IMAGE 6 @Video1 @Audio1'
  const list = [...items([...images.slice(0,4), 'olivia', 'megan']), ...refs.buildMediaMentionItems({ videos: ['v'], audios: ['a'] })]
  const result = refs.syncPromptMediaMentions(mixed, bindings, list)
  assert.equal(result.text, 'A @Image6 B @图片5 C @picture6 D @IMAGE 5 @Video1 @Audio1')
  assert.equal(refs.imageMentionsReady(result.text, result.bindings, list), true)
  assert.equal(refs.imageMentionsReady('@Image7', result.bindings, list), false)
  for (const tag of ['@Image6','@图片6','@Picture6','@IMAGE 6']) assert.equal(refs.promptTagMedia(tag, list).url, 'megan')
  assert.equal(refs.promptTagMedia('@VIDEO1', list).url, 'v')
  assert.equal(refs.promptTagMedia('@audio1', list).url, 'a')
  assert.equal(refs.escapePromptMediaMentions('A@Image6,B@Audio1'), 'A @Image6 ,B @Audio1')
})

test('only Chinese and English reference labels are inserted, regardless of UI language', () => {
  for (const locale of ['en', 'de', 'es', 'ja', 'ko', 'ru', 'ug', 'ar', 'fr', 'pt']) {
    assert.equal(refs.mentionLabel('image', 2, locale), 'Image2')
    assert.equal(refs.mentionLabel('video', 1, locale), 'Video1')
    assert.equal(refs.mentionLabel('audio', 1, locale), 'Audio1')
  }
  assert.equal(refs.mentionLabel('image', 2, 'zh-CN'), '图片2')
  assert.equal(refs.mentionLabel('image', 2, 'zh-TW'), '图片2')
  assert.equal(refs.promptTagMedia('@Bild1', items(images)), null)
})
