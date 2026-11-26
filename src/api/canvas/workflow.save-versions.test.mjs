import { t as translateUi, currentLanguage } from '../../i18n/index.js'
currentLanguage.value = 'zh-CN'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse } from '@babel/parser'
import { prepareWorkflowSaveBody } from '../../utils/workflowMediaUpload.js'
import { isStaleTaskResultForInFlightNode } from '../../utils/canvasTaskResultGuard.js'

const source = readFileSync(new URL('./workflow.js', import.meta.url), 'utf8')
const ast = parse(source, { sourceType: 'module' })
function harness(ok = true, conflictNodeVersions = null, options = {}) {
  const { lease = {}, serverNodes = [], errorBody = null, conflicts = null } = options
  const flushes = []
  const applied = []
  const requests = []
  const requestHeaders = []
  const batchCalls = []
  const marks = []
  const remoteApplied = []
  const collabStates = []
  const workflow = { id: 'wf-a', client_tab_id: 'tab-a', node_versions: { media: 8 }, ...(options.workflow || {}) }
  const context = {
    getApiUrl: path => path, getAuthHeaders: () => ({}),
    prepareWorkflowSaveBody, isStaleTaskResultForInFlightNode, uploadCanvasFile: async () => { throw new Error('unexpected upload') },
    useCanvasStore: () => ({
      getCurrentTab: () => ({ id: 'tab-a', workflowId: 'wf-a' }),
      applyWorkflowSaveVersions: value => applied.push(value),
      applyIncrementalNode: (node, opts) => remoteApplied.push({ node, opts }),
      setCollaborationState: value => collabStates.push(value),
      flushIncrementalWriter: async workflowId => {
        flushes.push(requests.length)
        return options.flushResult?.(workflowId)
      }
    }),
    canvasEditLease: {
      isReadonly: () => Boolean(lease.readonly),
      getState: () => (lease.editor ? { mode: 'editor', token: 4 } : null),
      getLeaseHeaders: () => ({ 'X-Canvas-Session-Id': 'sess-1', ...(lease.editor ? { 'X-Canvas-Lease-Token': '4' } : {}) }),
      markLost: (...args) => marks.push(args)
    },
    getWorkflowNodesBatch: async (workflowId, ids) => {
      batchCalls.push({ workflowId, ids })
      return { nodes: serverNodes.filter(node => ids.includes(node.id)) }
    },
    fetch: async (_url, init = {}) => {
      requests.push(JSON.parse(init.body))
      requestHeaders.push(init.headers || {})
      const isRetry = requests.length > 1
      const responseOk = conflicts ? requests.length > conflicts.length : (ok || isRetry)
      const versions = conflicts ? conflicts[requests.length - 1] : conflictNodeVersions
      return {
        ok: responseOk,
        status: responseOk ? 200 : 409,
        text: async () => JSON.stringify(responseOk
          ? { workflow }
          : (errorBody || { error: '画布内容已更新', code: 'version_conflict', node_versions: versions }))
      }
    }
  }
  for (const name of ['requestWorkflowSave', 'saveWorkflowWithConflictRetry', 'syncSavedWorkflowVersions', 'saveWorkflowRaw', 'saveWorkflow',
    'assertWorkflowWritable', 'noteLeaseRejection', 'holdsWorkflowLease', 'rebaseConflictingNodes', 'flushIncrementalWritesBeforeSave']) {
    const node = ast.program.body.map(item => item.declaration || item).find(item => item.type === 'FunctionDeclaration' && item.id?.name === name)
    if (!node) continue
    // The Vite-only store import is provided by the test context; execute the actual API body.
    const body = source.slice(node.start, node.end).replace("const { useCanvasStore } = await import('@/stores/canvas/canvasStore')", '')
    context[name] = runInNewContext(`(${body})`, Object.assign(context, { translateUi }))
  }
  return { context, applied, workflow, requests, requestHeaders, batchCalls, marks, remoteApplied, flushes, collabStates }
}

test('successful raw autosave synchronizes the returned node versions before resolving', async () => {
  const h = harness()
  const result = await h.context.saveWorkflowRaw('{"id":"wf-a"}')
  assert.equal(result.workflow.id, 'wf-a')
  assert.deepEqual(JSON.parse(JSON.stringify(h.applied)), [h.workflow])
})

test('autosave waits for the target workflow to finish retrying pending incremental writes', async () => {
  const h = harness(true, null, {
    flushResult: workflowId => {
      assert.equal(workflowId, 'wf-a')
      return { ok: false, paused: true, pending: true }
    }
  })
  await assert.rejects(h.context.saveWorkflowRaw('{"id":"wf-a"}'), { code: 'canvas_sync_pending' })
  assert.equal(h.requests.length, 0)
})

test('a rejected save leaves the client baseline unchanged and exposes the conflict message', async () => {
  const h = harness(false)
  await assert.rejects(h.context.saveWorkflowRaw('{"id":"wf-a"}'), /画布内容已更新/)
  assert.deepEqual(h.applied, [])
})

test('successful manual save synchronizes versions so a subsequent save uses the acknowledged baseline', async () => {
  const h = harness()
  await h.context.saveWorkflow({ id: 'wf-a', baseNodeVersions: { media: 7 } })
  assert.deepEqual(JSON.parse(JSON.stringify(h.applied)), [h.workflow])
})

test('team saves without explicit protocol metadata are upgraded by the client API', async () => {
  const h = harness()
  await h.context.saveWorkflow({ id: 'team-wf', spaceType: 'team', nodes: [] })
  assert.equal(h.requests[0].protocolVersion, 2)
  assert.equal(h.requests[0].baseRevision, 0)
})

test('a rejected manual save does not advance the node baseline', async () => {
  const h = harness(false)
  await assert.rejects(h.context.saveWorkflow({ id: 'wf-a' }), /画布内容已更新/)
  assert.deepEqual(h.applied, [])
})

test('a legacy save retries once with the server node baseline', async () => {
  const h = harness(false, { media: 8 })
  await h.context.saveWorkflow({ id: 'wf-a', clientTabId: 'tab-a', baseNodeVersions: { media: 7 } })
  assert.equal(h.requests.length, 2)
  assert.deepEqual(h.requests[1].baseNodeVersions, { media: 8 })
  assert.deepEqual(JSON.parse(JSON.stringify(h.applied)), [
    { id: 'wf-a', client_tab_id: 'tab-a', node_versions: { media: 8 } },
    h.workflow
  ])
})

test('a collaborative save does not retry a stale full snapshot', async () => {
  const h = harness(false, { media: 8 })
  await assert.rejects(
    h.context.saveWorkflow({ id: 'wf-a', protocolVersion: 2, baseRevision: 3 }),
    /画布内容已更新/
  )
  assert.equal(h.requests.length, 1)
  assert.deepEqual(h.applied, [])
})

test('旧的自动保存快照遇到刚由增量写入的图像节点时不重试', async () => {
  const h = harness(false, { text: 2, image: 1 }, { lease: { editor: true } })
  await assert.rejects(h.context.saveWorkflowRaw(JSON.stringify({
    id: 'wf-a',
    baseNodeVersions: { text: 2 },
    nodes: [{ id: 'text', type: 'text-input', data: {} }]
  })), { code: 'version_conflict' })
  assert.equal(h.requests.length, 1)
  assert.deepEqual(h.applied, [])
})

test('原快照已有的节点可以在冲突重试时采用服务端版本', async () => {
  const h = harness(false, { text: 2, image: 1 }, { lease: { editor: true } })
  await h.context.saveWorkflow({
    id: 'wf-a',
    baseNodeVersions: { text: 2 },
    nodes: [{ id: 'text', type: 'text-input' }, { id: 'image', type: 'text-to-image' }]
  })
  assert.deepEqual(h.requests[1].baseNodeVersions, { text: 2, image: 1 })
  assert.equal(h.requests[1].nodes.some(node => node.id === 'image'), true)
})

test('只读会话不发保存请求，直接以 edit_lease_readonly 拒绝', async () => {
  const h = harness(true, null, { lease: { readonly: true } })
  await assert.rejects(h.context.saveWorkflow({ id: 'wf-a', nodes: [] }), err => err.code === 'edit_lease_readonly')
  assert.equal(h.requests.length, 0)
})

test('持有编辑权时保存请求携带会话与令牌', async () => {
  const h = harness(true, null, { lease: { editor: true } })
  await h.context.saveWorkflow({ id: 'wf-a', nodes: [] })
  assert.equal(h.requestHeaders[0]['X-Canvas-Session-Id'], 'sess-1')
  assert.equal(h.requestHeaders[0]['X-Canvas-Lease-Token'], '4')
})

test('服务端以 edit_lease_lost 拒绝时记录持有者并切为只读，不重试', async () => {
  const holder = { userName: '李四', device: 'Edge · Windows' }
  const h = harness(false, null, { lease: { editor: true }, errorBody: { error: '编辑权已转移', code: 'edit_lease_lost', holder } })
  await assert.rejects(h.context.saveWorkflow({ id: 'wf-a', nodes: [] }), err => err.code === 'edit_lease_lost')
  assert.equal(h.requests.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(h.marks)), [['wf-a', holder, 'edit_lease_lost', '4']])
})

test('版本冲突重试只拉取冲突节点，服务端写回字段覆盖本地，其余字段保留本地修改', async () => {
  const serverNodes = [{ id: 'video', version: 5, data: { prompt: '服务端旧提示词', output: { url: 'https://cdn/v.mp4' }, status: 'success', progress: null } }]
  const h = harness(false, { video: 5, text: 2 }, { serverNodes })
  await h.context.saveWorkflow({
    id: 'wf-a',
    baseNodeVersions: { video: 4, text: 2 },
    nodes: [
      { id: 'video', data: { prompt: '本地新提示词', status: 'processing' } },
      { id: 'text', data: { text: 'hi' } }
    ]
  })
  assert.deepEqual(JSON.parse(JSON.stringify(h.batchCalls)), [{ workflowId: 'wf-a', ids: ['video'] }])
  const retried = h.requests[1].nodes.find(node => node.id === 'video')
  assert.equal(retried.data.prompt, '本地新提示词')
  assert.deepEqual(retried.data.output, { url: 'https://cdn/v.mp4' })
  assert.equal(retried.data.status, 'success')
  assert.deepEqual(h.requests[1].baseNodeVersions, { video: 5, text: 2 })
  assert.equal(h.remoteApplied.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(h.remoteApplied[0].node.data)), { output: { url: 'https://cdn/v.mp4' }, status: 'success', progress: null })
})

test('版本冲突时服务端仍是上一次任务的成功结果，不覆盖本地正在重新生成的节点', async () => {
  const serverNodes = [{ id: 'video', version: 5, data: {
    prompt: '旧提示词', status: 'success', progress: null, taskId: 'cgt-old', processingStartedAt: 1000,
    output: { type: 'video', url: 'https://cdn/old.mp4' }
  } }]
  const h = harness(false, { video: 5 }, { serverNodes })
  await h.context.saveWorkflow({
    id: 'wf-a',
    baseNodeVersions: { video: 4 },
    nodes: [{ id: 'video', data: { prompt: '新提示词', status: 'processing', processingStartedAt: 2000, taskId: null, output: null } }]
  })
  const retried = h.requests[1].nodes.find(node => node.id === 'video')
  assert.equal(retried.data.status, 'processing')
  assert.equal(retried.data.output, null)
  assert.equal(h.remoteApplied.length, 0, '旧结果不能回写到本地画布')
  assert.deepEqual(h.requests[1].baseNodeVersions, { video: 5 })
})

test('复制粘贴出的节点重新生成：服务端仍是 idle + 旧视频时不回跳', async () => {
  const serverNodes = [{ id: 'pasted', version: 2, data: {
    status: 'idle', progress: null, taskId: null, processingStartedAt: 1000,
    output: { type: 'video', url: 'https://cdn/old.mp4' }
  } }]
  const h = harness(false, { pasted: 2 }, { serverNodes })
  await h.context.saveWorkflow({
    id: 'wf-a',
    baseNodeVersions: { pasted: 1 },
    nodes: [{ id: 'pasted', data: { status: 'processing', processingStartedAt: 2000, taskId: null, output: null } }]
  })
  const retried = h.requests[1].nodes.find(node => node.id === 'pasted')
  assert.equal(retried.data.status, 'processing')
  assert.equal(retried.data.output, null)
  assert.equal(h.remoteApplied.length, 0)
})

test('版本冲突时服务端已写回本次生成的结果，照常合并到本地', async () => {
  const serverNodes = [{ id: 'video', version: 5, data: {
    status: 'success', progress: null, taskId: 'cgt-new', processingStartedAt: 2000,
    output: { type: 'video', url: 'https://cdn/new.mp4' }
  } }]
  const h = harness(false, { video: 5 }, { serverNodes })
  await h.context.saveWorkflow({
    id: 'wf-a',
    baseNodeVersions: { video: 4 },
    nodes: [{ id: 'video', data: { status: 'processing', processingStartedAt: 2000, taskId: 'cgt-new', output: null } }]
  })
  const retried = h.requests[1].nodes.find(node => node.id === 'video')
  assert.equal(retried.data.status, 'success')
  assert.equal(retried.data.output.url, 'https://cdn/new.mp4')
  assert.equal(h.remoteApplied.length, 1)
})

test('团队协作快照在持有编辑权时允许按服务端基线重试', async () => {
  const h = harness(false, { media: 8 }, { lease: { editor: true } })
  await h.context.saveWorkflow({ id: 'wf-a', protocolVersion: 2, baseRevision: 3, baseNodeVersions: { media: 7 } })
  assert.equal(h.requests.length, 2)
  assert.deepEqual(h.requests[1].baseNodeVersions, { media: 8 })
})

test('增量写入在冲突重试期间继续推进版本时，按每次返回的最新基线最多重试 3 次', async () => {
  const h = harness(false, null, { conflicts: [{ media: 8 }, { media: 9 }] })
  await h.context.saveWorkflow({ id: 'wf-a', baseNodeVersions: { media: 7 }, nodes: [] })
  assert.equal(h.requests.length, 3)
  assert.deepEqual(h.requests[1].baseNodeVersions, { media: 8 })
  assert.deepEqual(h.requests[2].baseNodeVersions, { media: 9 })
})

test('连续冲突超过重试上限时抛出冲突错误', async () => {
  const h = harness(false, null, { conflicts: [{ media: 8 }, { media: 9 }, { media: 10 }, { media: 11 }] })
  await assert.rejects(h.context.saveWorkflow({ id: 'wf-a', baseNodeVersions: { media: 7 }, nodes: [] }), err => err.code === 'version_conflict')
  assert.equal(h.requests.length, 4)
})

test('已保存工作流整份保存前先发完排队中的增量写入', async () => {
  const h = harness()
  await h.context.saveWorkflow({ id: 'wf-a', nodes: [] })
  assert.deepEqual(h.flushes, [0], '必须在第一次保存请求之前 flush')
})

test('新建工作流保存后把 client_tab_id 随协作 epoch 一并交给 store', async () => {
  const h = harness(true, null, { workflow: { id: 'new-wf', collab_revision: 1, collab_epoch: 'epoch-new' } })
  await h.context.saveWorkflow({ nodes: [], clientTabId: 'tab-a' })
  assert.deepEqual(JSON.parse(JSON.stringify(h.collabStates)), [
    { workflowId: 'new-wf', clientTabId: 'tab-a', collabRevision: 1, collabEpoch: 'epoch-new' }
  ])
})
