/**
 * useCanvasRealtimeSync 契约测试：
 *  - WebSocket 收到 ops/node_patched 时调用 store.applyIncrementalNode
 *  - 重连成功（onResync）时拉 manifest 并补齐缺失/落后版本的节点
 *  - workflowId 切换会断旧连接、建新连接
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { useCanvasRealtimeSync } from './useCanvasRealtimeSync.js'

function makeFakeStore(initialNodes = []) {
  const nodes = [...initialNodes]
  return {
    nodes,
    applied: [],
    removed: [],
    applyIncrementalNode(node) {
      this.applied.push(node)
      const idx = nodes.findIndex(n => n.id === node.id)
      if (idx >= 0) nodes[idx] = { ...nodes[idx], ...node }
      else nodes.push(node)
    },
    removeNode(id) { this.removed.push(id) }
  }
}

function makeFakeApi(manifest, nodesById = {}) {
  return {
    async getWorkflowManifest() { return manifest },
    async getWorkflowNodesBatch(_id, ids) {
      return { nodes: ids.map(id => nodesById[id]).filter(Boolean) }
    }
  }
}

function makeFakeSocketFactory() {
  const handlers = {}
  const instance = {
    connect: () => {},
    disconnect: () => {},
    clientId: 'CID',
    __trigger(name, ...args) {
      if (typeof handlers[name] === 'function') handlers[name](...args)
    }
  }
  const factory = (opts) => {
    handlers.onOps = opts.onOps
    handlers.onNodePatched = opts.onNodePatched
    handlers.onResync = opts.onResync
    handlers.onHello = opts.onHello
    handlers.onStateChange = opts.onStateChange
    handlers.onError = opts.onError
    return instance
  }
  factory.instance = instance
  factory.handlers = handlers
  return factory
}

test('node_patched -> applyIncrementalNode', () => {
  const store = makeFakeStore()
  const factory = makeFakeSocketFactory()
  const api = makeFakeApi({ nodeIndex: [] })
  useCanvasRealtimeSync({
    getWorkflowId: () => 'wf-1',
    store,
    api,
    socketFactory: factory
  })

  factory.instance.__trigger('onNodePatched', 'n9', { id: 'n9', data: { foo: 1 } }, 5, 'X')
  assert.equal(store.applied.length, 1)
  assert.equal(store.applied[0].id, 'n9')
  assert.equal(store.applied[0].data.foo, 1)
  assert.equal(store.applied[0].version, 5)
})

test('ops update 转换为 applyIncrementalNode, delete 调用 removeNode', () => {
  const store = makeFakeStore()
  const factory = makeFakeSocketFactory()
  const api = makeFakeApi({ nodeIndex: [] })
  useCanvasRealtimeSync({
    getWorkflowId: () => 'wf-1',
    store,
    api,
    socketFactory: factory
  })

  factory.instance.__trigger('onOps', [
    { op: 'update', target: 'node', payload: { id: 'a', data: { x: 1 } } },
    { op: 'add',    target: 'node', payload: { id: 'b', data: { y: 2 } } },
    { op: 'delete', target: 'node', payload: { nodeId: 'c' } }
  ], 'PEER')

  const ids = store.applied.map(n => n.id)
  assert.deepEqual(ids, ['a', 'b'])
  assert.deepEqual(store.removed, ['c'])
})

test('Agent 实时连线和断线后补回都使用远端边，避免回声', async () => {
  const store = makeFakeStore()
  const added = []
  store.addEdge = (edge, opts) => added.push([edge.id, opts.remote])
  const edge = { id: 'agent-op-edge', source: 'ref', target: 'agent-op' }
  const factory = makeFakeSocketFactory()
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => 'wf', store, socketFactory: factory,
    api: makeFakeApi({ nodeIndex: [], edgeIndex: [{ ...edge, id: 'agent-lost-edge' }] })
  })
  factory.instance.__trigger('onOps', [{ op: 'add', target: 'edge', payload: edge }])
  assert.deepEqual(added, [[edge.id, true]])
  await sync.__test__.resyncFromManifest()
  assert.deepEqual(added[1], ['agent-lost-edge', true])
})

test('onResync 拉 manifest 并补齐缺失节点', async () => {
  const store = makeFakeStore([
    { id: 'a', data: { __version: 1 } },
    { id: 'b', data: { __version: 3 } }
  ])
  const manifest = {
    nodeIndex: [
      { id: 'a', version: 1 },        // 本地已最新
      { id: 'b', version: 5 },        // 落后
      { id: 'c', version: 2 }         // 缺失
    ]
  }
  const remoteNodes = {
    b: { id: 'b', data: { __version: 5, foo: 'updated' } },
    c: { id: 'c', data: { __version: 2, bar: 'new' } }
  }
  const api = makeFakeApi(manifest, remoteNodes)
  const factory = makeFakeSocketFactory()
  useCanvasRealtimeSync({
    getWorkflowId: () => 'wf-1',
    store,
    api,
    socketFactory: factory
  })

  factory.instance.__trigger('onResync')
  await new Promise(r => setTimeout(r, 5)) // microtask flush

  // 'a' 没拉，'b' 'c' 应被 apply
  const appliedIds = store.applied.map(n => n.id).sort()
  assert.deepEqual(appliedIds, ['b', 'c'])
})

test('onResync 对超过 BATCH 的节点分批 fetch', async () => {
  // 构造 70 个落后节点（BATCH=30 -> 应该调用 3 次）
  const indexEntries = []
  const remoteNodes = {}
  const initialLocal = []
  for (let i = 0; i < 70; i++) {
    const id = 'n' + i
    indexEntries.push({ id, version: 2 })
    remoteNodes[id] = { id, data: { __version: 2 } }
    initialLocal.push({ id, data: { __version: 1 } })
  }
  const store = makeFakeStore(initialLocal)
  let batchCalls = 0
  const api = {
    async getWorkflowManifest() { return { nodeIndex: indexEntries } },
    async getWorkflowNodesBatch(_id, ids) {
      batchCalls += 1
      return { nodes: ids.map(id => remoteNodes[id]) }
    }
  }
  const factory = makeFakeSocketFactory()
  useCanvasRealtimeSync({
    getWorkflowId: () => 'wf-1',
    store,
    api,
    socketFactory: factory
  })

  factory.instance.__trigger('onResync')
  await new Promise(r => setTimeout(r, 10))

  assert.equal(batchCalls, 3, '70/30 -> 3 个 batch')
  assert.equal(store.applied.length, 70, '所有 70 个节点应被 apply')
})

test('store 必须实现 applyIncrementalNode 否则抛错', () => {
  assert.throws(() => useCanvasRealtimeSync({ getWorkflowId: () => 'x', store: {} }),
    /applyIncrementalNode required/)
})

test('connect 在缺失 workflowId 时是 no-op', () => {
  const store = makeFakeStore()
  const factory = makeFakeSocketFactory()
  let connected = false
  factory.instance.connect = () => { connected = true }
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => null,
    store,
    api: makeFakeApi({ nodeIndex: [] }),
    socketFactory: factory,
    autoConnect: true
  })
  assert.equal(connected, false)
  sync.connect() // 仍是 no-op
  assert.equal(connected, false)
})

test('disconnect 后再 connect 重建 socket', () => {
  const store = makeFakeStore()
  let count = 0
  const factory = (opts) => {
    count += 1
    return { connect: () => {}, disconnect: () => {}, clientId: 'X' + count }
  }
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => 'wf-1',
    store,
    api: makeFakeApi({ nodeIndex: [] }),
    socketFactory: factory,
    autoConnect: true
  })
  assert.equal(count, 1)
  sync.disconnect()
  sync.connect()
  assert.equal(count, 2)
})

test('租约：socket 使用传入的会话 clientId，并带 workflowId 转发租约消息', () => {
  const store = makeFakeStore()
  let captured = null
  const got = []
  const factory = (opts) => { captured = opts; return { connect() {}, disconnect() {} } }
  useCanvasRealtimeSync({
    getWorkflowId: () => 'wf-1',
    store,
    api: makeFakeApi({ nodeIndex: [] }),
    socketFactory: factory,
    clientId: 'sess-1',
    onLeaseChanged: (id, p) => got.push(['lease', id, p]),
    onHandoverRequest: (id, p) => got.push(['handover', id, p]),
    onWorkflowSaved: (id, p) => got.push(['saved', id, p])
  })
  assert.equal(captured.clientId, 'sess-1')
  captured.onLeaseChanged({ token: 2 })
  captured.onHandoverRequest({ requester: { device: 'B' } })
  captured.onWorkflowSaved({ version: 3 })
  captured.onHello({ lease: { device: 'A' } })
  assert.deepEqual(got, [
    ['lease', 'wf-1', { token: 2 }],
    ['handover', 'wf-1', { requester: { device: 'B' } }],
    ['saved', 'wf-1', { version: 3 }]
  ])
})

test('切换工作流：不沿用上一个工作流的 epoch/revision，协作状态写入对应工作流', async () => {
  const states = []
  let stale = 0
  const store = {
    ...makeFakeStore(),
    setCollaborationState(state) { states.push(state) },
    markCollaborationStale() { stale += 1 }
  }
  let wfId = 'wf-1'
  const sockets = []
  const factory = (opts) => { sockets.push(opts); return { connect() {}, disconnect() {} } }
  const manifests = { 'wf-1': { collabRevision: 50, collabEpoch: 'epoch-1' }, 'wf-2': { collabRevision: 3, collabEpoch: 'epoch-2' } }
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => wfId,
    store,
    api: { async getWorkflowManifest(id) { return manifests[id] }, async getWorkflowNodesBatch() { return { nodes: [] } } },
    socketFactory: factory
  })
  sockets[0].onHello({ collabRevision: 50, collabEpoch: 'epoch-1' })
  await new Promise(resolve => setTimeout(resolve, 0))
  wfId = 'wf-2'
  sync.connect()
  sockets[1].onHello({ collabRevision: 3, collabEpoch: 'epoch-2' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(stale, 0, '新工作流的 hello 不应与上一个工作流的 epoch 比较')
  const wf2 = states.filter(s => s.workflowId === 'wf-2')
  assert.ok(wf2.length > 0)
  for (const s of wf2) {
    assert.equal(s.collabEpoch, 'epoch-2')
    assert.equal(s.collabRevision, 3)
  }
  assert.ok(states.every(s => s.workflowId), '协作状态必须指明所属工作流')
})


test('切换后旧连接的租约消息仍属于原工作流，不能把新工作流变成只读', () => {
  let workflowId = 'wf-1'
  const sockets = []
  const events = []
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => workflowId,
    store: makeFakeStore(),
    api: makeFakeApi({ nodeIndex: [] }),
    socketFactory: opts => { sockets.push(opts); return { connect() {}, disconnect() {} } },
    onLeaseChanged: id => events.push(['lease', id]),
    onHandoverRequest: id => events.push(['handover', id]),
    onWorkflowSaved: id => events.push(['saved', id])
  })
  workflowId = 'wf-2'
  sync.connect()
  sockets[0].onLeaseChanged({ token: 100, holder: { device: 'A' } })
  sockets[0].onHandoverRequest({})
  sockets[0].onWorkflowSaved({})
  sockets[1].onLeaseChanged({ token: 2 })
  assert.deepEqual(events, [['lease', 'wf-1'], ['handover', 'wf-1'], ['saved', 'wf-1'], ['lease', 'wf-2']])
  sync.disconnect()
})

for (const switchBack of [false, true]) {
  test('切换画布丢弃在途批次和旧连接消息，切回原画布=' + switchBack, async () => {
    let active = 'B'
    const store = makeFakeStore()
    const sockets = []
    let notifyStarted, finishBatch
    const started = new Promise(resolve => { notifyStarted = resolve })
    const response = new Promise(resolve => { finishBatch = resolve })
    let batchCount = 0
    const sync = useCanvasRealtimeSync({
      getWorkflowId: () => active,
      store,
      api: {
        async getWorkflowManifest() {
          return { nodeIndex: Array.from({ length: 89 }, (_, i) => ({ id: 'b' + i, version: 1 })) }
        },
        async getWorkflowNodesBatch() {
          batchCount++
          notifyStarted()
          return response
        }
      },
      socketFactory(options) {
        sockets.push(options)
        return { connect() {}, disconnect() {} }
      }
    })
    const pending = sync.__test__.resyncFromManifest()
    await started
    active = 'A'
    sync.connect()
    if (switchBack) {
      active = 'B'
      sync.connect()
    }
    sockets[0].onNodePatched('old-patch', {}, 1)
    sockets[0].onOps([{ op: 'add', target: 'node', payload: { id: 'old-op' } }])
    finishBatch({ nodes: [{ id: 'b0' }] })
    await pending
    sockets.at(-1).onNodePatched('current-patch', {}, 1)
    assert.deepEqual(store.nodes.map(node => node.id), ['current-patch'])
    assert.equal(batchCount, 1)
    sync.disconnect()
  })
}

test('已加载的画布从快照版本续接，不回放失效的生成外链，仍接收之后的新图', () => {
  const store = makeFakeStore([{ id: 'image', data: { output: { url: '/media/current.png' } } }])
  store.getCurrentTab = () => ({ workflowId: 'wf', collabRevision: 73 })
  let socket
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => 'wf', store, api: makeFakeApi({ nodeIndex: [] }),
    socketFactory: options => {
      socket = options
      return { connect() {}, disconnect() {} }
    }
  })
  const op = (revision, url) => ({
    revision, target: 'node', op: 'update', payload: { id: 'image', data: { output: { url } } }
  })
  const old = op(67, 'https://expired.example/result.png')
  socket.onOps([old].filter(item => item.revision > socket.lastRevision))
  assert.equal(store.nodes[0].data.output.url, '/media/current.png')
  assert.equal(socket.lastRevision, 73)
  socket.onOps([op(74, '/media/new.png')])
  assert.equal(store.nodes[0].data.output.url, '/media/new.png')
  sync.disconnect()
})

test('不能将另一份画布的版本带入新连接', () => {
  const store = makeFakeStore()
  store.getCurrentTab = () => ({ workflowId: 'other', collabRevision: 73 })
  let revision
  const sync = useCanvasRealtimeSync({
    getWorkflowId: () => 'wf', store, api: makeFakeApi({ nodeIndex: [] }),
    socketFactory: opts => {
      revision = opts.lastRevision
      return { connect() {}, disconnect() {} }
    }
  })
  assert.equal(revision, 0)
  sync.disconnect()
})
