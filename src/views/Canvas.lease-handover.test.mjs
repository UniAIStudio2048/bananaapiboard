import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'
import test from 'node:test'

const source = readFileSync(new URL('./Canvas.vue', import.meta.url), 'utf8')
function setup(space = 'personal') {
  const tab = { id: 'tab1', workflowId: 'wf', workflowSpaceType: space, hasChanges: true }
  const actions = []
  const context = {
    canvasStore: {
      workflowTabs: [tab], activeTabId: tab.id, nodes: [{ id: 'audio' }], edges: [], viewport: { zoom: 2 },
      getCurrentTab: () => tab,
      exportWorkflowForSave: () => ({ nodes: context.canvasStore.nodes, edges: [] }),
      markCurrentTabSaved: () => { tab.hasChanges = false },
      openWorkflowInNewTab: wf => actions.push(['open', wf.nodes[0].data.status, wf.viewport])
    },
    getCurrentLeaseWorkflowId: () => tab.workflowId,
    canvasEditLease: { isReadonly: () => false },
    nextTick: async () => {}, _isCanvasDragging: false,
    findBlockingCanvasUploads: () => [],
    saveCurrentWorkflowSession() {},
    collaborationWriter: {
      flush: async id => { actions.push(['flush', id]); return { ok: true } },
      hasUnconfirmedWrites: () => false
    },
    teamStore: { getSpaceParams: () => ({ spaceType: space }) },
    saveWorkflowRaw: async () => { actions.push(['save']) },
    serializeWorkflow: async payload => ({ json: JSON.stringify(payload), size: 15 }),
    lastAutoSave: {}, displayToast() {}, translateUi: key => key,
    loadWorkflowFromServer: async id => ({ workflow: { id, nodes: [{ data: { status: 'success' } }], edges: [], viewport: { zoom: 1 } } })
  }
  for (const name of ['autoSaveWorkflow', 'saveBeforeYield', 'reloadLeaseWorkflow']) {
    const start = source.indexOf('async function ' + name + '(')
    assert.ok(start >= 0, name)
    const code = source.slice(start, source.indexOf('\n}', start) + 2)
      .replace("import('@/api/canvas/workflow')", 'globalThis')
      .replace("import('@/utils/workflowSerializer')", 'globalThis')
    runInNewContext(code, context)
  }
  return { context, tab, actions }
}

test('个人交接先清空增量再保存，接管加载音频最新结果且保留当前视口', async () => {
  const { context, tab, actions } = setup()
  assert.equal(await context.saveBeforeYield('wf'), true)
  assert.deepEqual(actions, [['flush', 'wf'], ['save']])
  await context.reloadLeaseWorkflow('wf')
  assert.equal(tab.viewport.zoom, 2)
  assert.deepEqual(actions.at(-1), ['open', 'success', undefined])
})

test('团队交接只刷对应工作流，未确认的更改不能让出', async () => {
  const { context, actions } = setup('team')
  assert.equal(await context.saveBeforeYield('wf'), true)
  assert.deepEqual(actions, [['flush', 'wf']])
  context.collaborationWriter.flush = async () => ({ paused: true })
  assert.equal(await context.saveBeforeYield('wf'), false)
})

test('上传中不确认交接，错误的快照不能覆盖当前画布', async () => {
  const { context, actions } = setup()
  context.findBlockingCanvasUploads = () => ['audio']
  assert.equal(await context.saveBeforeYield('wf'), false)
  context.loadWorkflowFromServer = async () => ({ workflow: { id: 'another', nodes: [], edges: [] } })
  await assert.rejects(context.reloadLeaseWorkflow('wf'))
  assert.ok(!actions.some(([action]) => action === 'open' || action === 'save'))
})

test('交接时只读端的旧节点更新不会排队到新令牌下提交', async () => {
  const { createIncrementalWriter } = await import('../stores/canvas/incrementalWriter.js')
  let readonly = true
  const sent = []
  const writer = createIncrementalWriter({
    api: { postWorkflowOps: async (id, ops) => sent.push(...ops) },
    storage: {}, workflowIdRef: () => 'wf',
    options: { canEnqueue: id => id === 'wf' && !readonly }
  })
  const op = { op: 'update', target: 'node', id: 'audio', payload: { data: { status: 'processing' } } }
  writer.enqueue(op)
  readonly = false
  await writer.flush()
  writer.dispose()
  assert.equal(sent.length, 0)
})
