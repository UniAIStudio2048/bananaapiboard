import test from 'node:test'
import assert from 'node:assert/strict'
import { connectPromptAsset, groupPromptAssets, loadPromptAssets } from './promptAssets.js'

const image = { id: 'i', type: 'image', name: '人像', url: 'face.png', tags: ['人物', '参考', '人物'] }
const video = { id: 'v', type: 'video', url: 'movie.mp4' }
const audio = { id: 'a', type: 'audio', url: 'sound.mp3' }
const text = { id: 't', type: 'text', content: '室内场景' }

test('按类型和空间分页，过滤不可引用文件，不漏后页', async () => {
  const calls = []
  const list = await loadPromptAssets(async params => {
    calls.push(params)
    return { assets: params.page === 1 ? [image, video] : [{ ...image, id: '2' }] }
  }, 'image', { spaceType: 'team', teamId: 'team1' }, 2)
  assert.deepEqual(list.map(a => a.id), ['i', '2'])
  assert.deepEqual(calls[1], { type: 'image', page: 2, pageSize: 2, spaceType: 'team', teamId: 'team1' })
})

test('同一资产可归入多个标签文件夹，无标签归入未分类', () => {
  const folders = groupPromptAssets([image, { ...image, tags: [], id: 'j' }])
  assert.deepEqual(folders.map(f => [f.name, f.items.length]), [['全部', 2], ['人物', 1], ['参考', 1], ['未分类', 1]])
})

function fixture() {
  const target = { id: 'target', position: { x: 500, y: 100 }, data: {} }
  const store = {
    nodes: [target], edges: [],
    addEdge(edge) { this.edges.push(edge) },
    selectNode(id) { this.selected = id }
  }
  function insert(asset, position) {
    const node = { id: 'new-' + asset.id, type: asset.type + '-input', position,
      data: { assetId: asset.id, text: asset.content, sourceImages: asset.type === 'image' ? [asset.url] : [], audioUrl: asset.type === 'audio' ? asset.url : '', output: { url: asset.url } } }
    store.nodes.push(node)
    return node
  }
  return { store, target, add: asset => connectPromptAsset(store, target.id, asset, insert) }
}

test('选择资产在左侧建节点并接入 input，重复引用复用节点和连线，保持目标选中', () => {
  const { store, target, add } = fixture()
  for (const asset of [image, video, audio, text]) {
    const node = add(asset)
    assert.ok(node.position.x < target.position.x)
    assert.equal(add(asset).id, node.id)
    assert.equal(store.selected, target.id)
    assert.deepEqual(store.edges.at(-1), { source: node.id, target: target.id, sourceHandle: 'output', targetHandle: 'input' })
  }
  assert.equal(store.edges.length, 4)
  assert.equal(store.nodes.length, 5)
  assert.equal(new Set(store.nodes.slice(1).map(n => n.position.y)).size, 4)
})

test('不产生自环、反向环或无效连线', () => {
  const { store, target, add } = fixture()
  Object.assign(target, { type: 'image-input', data: { sourceImages: [image.url] } })
  store.nodes.push({ id: 'downstream', type: 'image-input', data: { sourceImages: [image.url] } })
  store.edges.push({ source: target.id, target: 'downstream' })
  assert.equal(add({ ...image, url: '' }), null)
  assert.equal(add({ type: 'file', url: 'a' }), null)
  assert.equal(add(image).id, 'new-i')
  assert.equal(store.edges.length, 2)
  target.data.readonly = true
  assert.equal(add(audio), null)
})

test('四类节点的 @ 菜单连接到画布，未连线时仍可选择我的资产', async () => {
  const { readFileSync } = await import('node:fs')
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  assert.ok(read('views/Canvas.vue').includes("provide('connectPromptAsset'"))
  for (const name of ['Image', 'Video', 'Text', 'Audio']) {
    const node = read('components/canvas/nodes/' + name + 'Node.vue')
    assert.ok(/<PromptMentionPopup[^>]*:target-id="props.id"/.test(node), name)
    assert.ok(!node.includes('atIndex !== -1 && referenceMediaList.value.length > 0'), name)
  }
  const popup = read('components/canvas/PromptMentionPopup.vue')
  assert.ok(popup.includes('loadPromptAssets('))
  assert.ok(popup.includes('groupPromptAssets('))
  assert.ok(popup.includes('item.type === asset.type && item.url === asset.url'))
})
