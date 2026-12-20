import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ref, nextTick } from 'vue'
import { useCanvasRealtimeSync } from '../composables/useCanvasRealtimeSync.js'

const list = readFileSync(new URL('./WorkflowList.vue', import.meta.url), 'utf8')
const canvas = readFileSync(new URL('./Canvas.vue', import.meta.url), 'utf8')

test('从列表打开 A，加载完成前保留 B 的元信息', () => {
  const store = { workflowMeta: { id: 'B', name: 'B' } }
  const routes = []
  const open = list.match(/function openWorkflow\(workflow\) \{[^]*?\n\}/)[0]
  new Function('canvasStore', 'router', open + '\nopenWorkflow({ id: "A" })')(store, {
    push: path => routes.push(path)
  })
  assert.deepEqual(routes, ['/canvas?load=A'])
  assert.deepEqual(store.workflowMeta, { id: 'B', name: 'B' })
})

test('即使元信息已指向 A，同步批次也只能进入实际激活的标签', async () => {
  const active = ref('B')
  const store = {
    workflowMeta: { id: 'A' },
    getCurrentTab: () => ({ workflowId: active.value }),
    nodes: [{ id: 'B-only' }],
    applyIncrementalNode(node) { this.nodes.push(node) }
  }
  const leaseId = canvas.match(/function getCurrentLeaseWorkflowId\(\) \{[^]*?\n\}/)[0]
  const getter = canvas.match(/useCanvasRealtimeSync\(\{[^]*?getWorkflowId: (.*),/)[1]
  const getWorkflowId = new Function('canvasStore', leaseId + '\nreturn ' + getter)(store)
  const sync = useCanvasRealtimeSync({
    store, getWorkflowId,
    socketFactory: () => ({ connect() {}, disconnect() {} }),
    api: {
      async getWorkflowManifest(id) {
        return { nodeIndex: id === 'A' ? [{ id: 'group-A' }] : [] }
      },
      async getWorkflowNodesBatch(id, ids) {
        return { nodes: ids.map(id => ({ id })) }
      }
    }
  })
  try {
    await sync.__test__.resyncFromManifest()
    assert.deepEqual(store.nodes, [{ id: 'B-only' }])
    active.value = 'A'
    store.nodes = []
    await nextTick()
    await sync.__test__.resyncFromManifest()
    assert.deepEqual(store.nodes, [{ id: 'group-A' }])
  } finally {
    sync.disconnect()
  }
})
