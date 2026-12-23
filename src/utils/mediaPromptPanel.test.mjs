import test from 'node:test'
import { computed, reactive } from 'vue'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canShowMediaPrompt } from './mediaPromptPanel.js'

for (const [kind, media] of Object.entries({
  image: { nodeRole: 'source', sourceImages: ['/local.png'] },
  video: { output: { type: 'video', url: '/local.mp4' } },
  audio: { audioUrl: '/local.mp3' }
})) {
  const show = (data, edges = []) => canShowMediaPrompt({ id: 'selected', data }, kind, edges)
  test(`${kind} 本地上传、连线与清空时的面板显示`, () => {
    const completed = { uploadId: '1', uploadStatus: 'completed' }
    const local = { ...media, ...completed }
    assert.equal(show({}), true)
    assert.equal(show(completed), true)
    assert.equal(show({ ...media, isUploading: true }), kind === 'image')
    assert.equal(show(local), kind === 'image')
    assert.equal(show(local, [{ source: 'selected', target: 'other' }]), kind === 'image')
    assert.equal(show(local, [{ source: 'other', target: 'selected' }]), true)
    assert.equal(show({ ...local, _dataLost: true }), true)
    assert.equal(show({ ...media, isGenerated: true }), false)
    assert.equal(show({ output: { type: kind, url: '/result' } }), false)
    const name = kind[0].toUpperCase() + kind.slice(1)
    const source = readFileSync(new URL(`../components/canvas/nodes/${name}Node.vue`, import.meta.url), 'utf8')
    assert.ok(source.includes(`canShowMediaPrompt(props, '${kind}', canvasStore.edges)`))
  })

  for (const [origin, data] of Object.entries({
    local: { ...media, uploadStatus: 'completed' },
    asset: { ...media, fromAsset: true },
    history: { ...media, fromHistory: true },
    generated: { isGenerated: true, output: { type: kind, url: '/result' } },
    empty: {}
  })) {
    test(`${kind} ${origin} 断开最后一条入线及重新连接时即时更新，无需重新选择`, () => {
      const store = reactive({ edges: [
        { source: 'a', target: 'selected' },
        { source: 'b', target: 'selected' },
        { source: 'selected', target: 'downstream' }
      ] })
      const visible = computed(() => show(data, store.edges))
      assert.equal(visible.value, true)
      store.edges.splice(0, 1)
      assert.equal(visible.value, true)
      store.edges = store.edges.filter(edge => edge.source !== 'b')
      assert.equal(visible.value, origin === 'empty' || (kind === 'image' && origin === 'local'))
      store.edges.push({ source: 'c', target: 'selected' })
      assert.equal(visible.value, true)
    })
  }
}

test('左侧参考图仅有出线或断线时保留面板，只读图仍隐藏', () => {
  const node = { id: 'ref', data: { nodeRole: 'source', sourceImages: ['/ref.png'] } }
  const edges = [{ source: 'ref', target: 'image' }]
  assert.equal(canShowMediaPrompt(node, 'image', edges), true)
  node.data.prompt = '保留背景'
  assert.equal(canShowMediaPrompt(node, 'image', []), true)
  node.data.readonly = true
  assert.equal(canShowMediaPrompt(node, 'image', edges), false)
})
