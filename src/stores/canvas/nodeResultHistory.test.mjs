import test from 'node:test'
import assert from 'node:assert/strict'
import { withResultHistory, getResultVersions, restoreResult, switchNodeResult, currentResult } from './nodeResultHistory.js'
import { applyNodeDataPatchToTabs } from './tabNodePatch.js'

for (const kind of ['text', 'image', 'video', 'audio']) {
  test(kind + ' 最近十版可跨刷新恢复，重复回调和恢复不会挤掉旧版', () => {
    const node = { id: 'a', type: kind + '-input', data: { prompt: 'keep' } }
    const update = patch => Object.assign(node.data, withResultHistory(node, patch))
    for (let i = 0; i < 12; i++) {
      update({ status: 'processing', output: null })
      const url = '/media/' + i
      const output = kind === 'text' ? { type: kind, content: '文案' + i }
        : kind === 'image' ? { type: kind, urls: [url, url + '-2'] } : { type: kind, url }
      update({ status: 'success', output })
      update({ status: 'success', output })
    }
    node.data = JSON.parse(JSON.stringify(node.data))
    const versions = getResultVersions(node)
    assert.equal(versions.length, 10)
    const restored = restoreResult(versions.at(-1))
    update(restored)
    assert.deepEqual(getResultVersions(node), versions)
    assert.equal(node.data.prompt, 'keep')
    if (kind === 'text') assert.equal(node.data.llmResponse, '文案2')
    if (kind === 'audio') assert.equal(node.data.audioUrl, '/media/2')
    if (kind === 'image') assert.deepEqual(node.data.output.urls, ['/media/2', '/media/2-2'])
    if (kind === 'video') assert.equal(node.data.output.url, '/media/2')
    assert.equal(getResultVersions({ ...node, id: 'copy' }).length, 1)
  })
}

test('跨标签页保留旧结果，排除失败和临时地址', () => {
  const node = { id: 'a', type: 'video', data: { output: { type: 'video', url: '/old' } } }
  const tabs = [{ id: 'bg', nodes: [node] }]
  const update = patch => applyNodeDataPatchToTabs(tabs, 'other', 'a', patch)
  update({ status: 'processing', output: null })
  update({ status: 'error' })
  update({ status: 'success', output: { type: 'video', url: 'blob:temp' } })
  update({ status: 'success', output: { type: 'video', url: '/new' } })
  assert.deepEqual(getResultVersions(node).map(v => v.output.url), ['/new', '/old'])
})

for (const type of ['image', 'video', 'audio']) {
  test(type + ' 切换保留多路参考顺序，重新加载后源节点和下游都指向选中版本', () => {
    const source = { id: 'a', type, data: {} }
    const order = type + 'Order'
    const references = { image: 'referenceImages', video: 'referenceVideos', audio: 'referenceAudios' }[type]
    const target = { id: 'b', type: 'video', data: {
      [order]: ['/latest', '/other'], [references]: ['/other', '/latest'], output: { url: '/own' }
    } }
    const store = {
      nodes: [source, target], edges: [{ source: 'a', target: 'b' }],
      updateNodeData(id, patch) {
        const node = this.nodes.find(n => n.id === id)
        Object.assign(node.data, withResultHistory(node, patch))
      },
      propagateData() { target.data.inheritedData = source.data.output }
    }
    for (const url of ['/old', '/latest']) store.updateNodeData('a', { status: 'success', output: { type, url } })
    source.data._mediaLoading = true
    source.data._originalMedia = { output: source.data.output }
    source.data.output = { type, url: null, urls: [] }
    switchNodeResult(store, source, getResultVersions(source)[1])
    const [reloaded, downstream] = JSON.parse(JSON.stringify(store.nodes))
    assert.equal(currentResult(reloaded).url, '/old')
    assert.ok(!reloaded.data._originalMedia && !reloaded.data._mediaLoading)
    assert.equal(getResultVersions(reloaded)[0].output.url, '/latest')
    assert.deepEqual(downstream.data[order], ['/old', '/other'])
    assert.deepEqual(downstream.data[references], ['/other', '/old'])
    assert.equal(downstream.data.inheritedData.url, '/old')
    assert.equal(downstream.data.output.url, '/own')
  })
}
