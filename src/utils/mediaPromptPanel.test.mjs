import test from 'node:test'
import { computed, reactive } from 'vue'
import assert from 'node:assert/strict'
import { canShowMediaPrompt } from './mediaPromptPanel.js'

for (const [kind, media] of Object.entries({
  image: { sourceImages: ['/local.png'], output: { urls: ['/local.png'] } },
  video: { sourceVideo: '/local.mp4' },
  audio: { audioUrl: '/local.mp3', audioData: 'data:audio/mp3' }
})) {
  for (const [origin, data] of Object.entries({
    empty: {},
    legacy: media,
    uploading: { ...media, isUploading: true },
    local: { ...media, nodeRole: 'source', uploadStatus: 'completed' },
    asset: { ...media, fromAsset: true },
    history: { ...media, fromHistory: true },
    generated: { isGenerated: true, output: { type: kind, url: '/result' } },
    derived: { nodeRole: 'result', output: { url: '/derived' } }
  })) {
    test(`${kind} ${origin} 仅在可编辑且单选时显示，连线变化不影响输入`, () => {
      const node = reactive({ id: 'selected', data: { ...data } })
      const store = reactive({ selectedNodeId: null, selectedNodeIds: [], edges: [] })
      const visible = computed(() => canShowMediaPrompt(node, store))
      assert.equal(visible.value, false)
      store.selectedNodeId = node.id
      store.selectedNodeIds = [node.id]
      assert.equal(visible.value, true)
      store.edges.push({ source: node.id, target: 'downstream' })
      assert.equal(visible.value, true)
      store.edges.push({ source: 'upstream', target: node.id })
      assert.equal(visible.value, true)
      node.data.readonly = true
      assert.equal(visible.value, false)
      store.edges.pop()
      assert.equal(visible.value, false)
      node.data.readonly = false
      assert.equal(visible.value, true)
      store.selectedNodeIds.push('other')
      assert.equal(visible.value, false)
    })
  }
}
