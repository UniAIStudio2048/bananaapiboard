import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { orderReferenceImages } from '../../../utils/promptMediaBindings.js'

const source = readFileSync(new URL('./ImageNode.vue', import.meta.url), 'utf8')

test('image references have one ordered source list', () => {
  assert.equal([...source.matchAll(/const referenceImageSources = computed/g)].length, 1)
})

test('image reference mentions resolve connected images without crashing', () => {
  const match = source.match(/const referenceImageSources = computed[^]*?\n}[)]/)
  assert.ok(match)
  const uploaded = { id: 'source', type: 'image', data: { nodeRole: 'source', sourceImages: ['uploaded'] } }
  const generated = { id: 'generated', type: 'image', data: { output: { urls: ['generated', 'extra'] } } }
  const single = { id: 'single', type: 'image-input', data: { output: { url: 'single' } } }
  const video = { id: 'video', type: 'video', data: { output: { url: 'video-frame' } } }
  const disconnected = { id: 'disconnected', type: 'image', data: { sourceImages: ['disconnected'] } }
  const nodes = [uploaded, generated, single, video, disconnected]
  const context = {
    props: { id: 'target', data: {} }, computed: fn => fn(), orderReferenceImages, VIDEO_NODE_TYPES: ['video'],
    canvasStore: {
      nodesById: new Map(nodes.map(node => [node.id, node])),
      edgesByTarget: new Map([['target', [uploaded, generated, single, video].map(node => ({ source: node.id, target: 'target' }))]])
    }
  }
  const images = vm.runInNewContext(match[0] + '\nreferenceImageSources', context)
  const find = url => images.find(item => item.url === url)?.source || null
  assert.equal(find('uploaded'), uploaded)
  assert.equal(find('generated'), generated)
  assert.equal(find('extra'), generated)
  assert.equal(find('single'), single)
  assert.equal(find('video-frame'), null)
  assert.equal(find('disconnected'), null)
  assert.equal(find('missing'), null)
})
