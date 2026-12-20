/**
 * Phase 2.5 — 前端增量写流水线
 *
 * 职责：
 *   - 接收 `node.add` / `node.update` / `node.delete` / `edge.add` / `edge.update` / `edge.delete` 操作
 *   - 同节点 update 在 500ms 窗口内合并（只保留最新 payload + 累计 patch）
 *   - 批量打包 POST /ops；失败指数退避重试
 *   - 多次重试仍失败 / 离线时落 IndexedDB 缓冲
 *   - 重连或下次启动时回放缓冲
 *
 * 设计约束：
 *   - 纯 JS，依赖通过参数注入：{ api, storage }，方便单测
 *   - 不直接耦合 Vue/Pinia，调用方在 store 的 mutation 里 enqueue
 */

const DEFAULT_DEBOUNCE_MS = 500
const DEFAULT_MAX_BATCH = 200
const DEFAULT_MAX_RETRY = 3
const DEFAULT_BACKOFF_BASE_MS = 500

function genId() {
  // 不需要密码学安全
  return `op_${Date.now().toString(36)}_${Math.floor(Math.random() * 0xffffff).toString(36)}`
}

function nowMs() { return Date.now() }

/**
 * 把同一 (target, id) 的 update 操作合并：保留最新 payload，
 * 并把所有 patch 字段浅合并；add/delete 不合并。
 */
function coalesceOps(ops) {
  /** @type {Map<string, any>} */
  const updateIndex = new Map() // key: target:id -> op
  const result = []

  for (const op of ops) {
    if (op.op === 'update' && op.id) {
      const key = `${op.target}:${op.id}`
      const existing = updateIndex.get(key)
      if (existing) {
        // Node data is itself a patch. A later duration update must not discard the generated URLs.
        const previous = existing.payload?.data
        existing.payload = { ...(existing.payload || {}), ...(op.payload || {}) }
        if (op.target === 'node' && previous && op.payload?.data) {
          existing.payload.data = { ...previous, ...op.payload.data }
        }
        existing.ts = op.ts // 取最新时间戳
        // baseVersion 保留最早的（用于乐观锁）
        continue
      }
      updateIndex.set(key, op)
      result.push(op)
      continue
    }
    result.push(op)
  }
  return result
}

/**
 * 简易 IndexedDB 包装；如果 indexedDB 不可用，自动退化为 in-memory 缓存。
 *
 * 表结构（按 workflowId 分键）：
 *   key: workflowId
 *   value: { ops: Op[] }
 */
export class WriterStorage {
  constructor({ dbName = 'banana-canvas-writer', storeName = 'pending_ops' } = {}) {
    this.dbName = dbName
    this.storeName = storeName
    this._memory = new Map()
    this._db = null
    this._ready = null
  }

  isPersistent() {
    return typeof indexedDB !== 'undefined'
  }

  async _open() {
    if (!this.isPersistent()) return null
    if (this._db) return this._db
    if (!this._ready) {
      this._ready = new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, 1)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName)
          }
        }
        req.onsuccess = () => { this._db = req.result; resolve(this._db) }
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'))
      })
    }
    return this._ready
  }

  async save(workflowId, ops) {
    if (!workflowId) return
    if (!this.isPersistent()) {
      this._memory.set(workflowId, { ops: [...ops] })
      return
    }
    const db = await this._open()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite')
      tx.objectStore(this.storeName).put({ ops }, workflowId)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }

  async load(workflowId) {
    if (!workflowId) return []
    if (!this.isPersistent()) return this._memory.get(workflowId)?.ops ?? []
    const db = await this._open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readonly')
      const req = tx.objectStore(this.storeName).get(workflowId)
      req.onsuccess = () => resolve(req.result?.ops ?? [])
      req.onerror = () => reject(req.error)
    })
  }

  async clear(workflowId) {
    if (!workflowId) return
    if (!this.isPersistent()) { this._memory.delete(workflowId); return }
    const db = await this._open()
    await new Promise((resolve, reject) => {
      const tx = db.transaction(this.storeName, 'readwrite')
      tx.objectStore(this.storeName).delete(workflowId)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }
}

/**
 * 创建一个写流水线实例。每个工作流一个；切工作流时调用 dispose() 释放。
 *
 * @param {object} deps
 * @param {{ postWorkflowOps: (id, ops) => Promise<any> }} deps.api
 * @param {WriterStorage} deps.storage
 * @param {() => string} deps.workflowIdRef
 * @param {object} [deps.options]
 */
export function createIncrementalWriter({
  api,
  storage,
  workflowIdRef,
  options = {}
}) {
  if (!api || typeof api.postWorkflowOps !== 'function') {
    throw new Error('createIncrementalWriter: api.postWorkflowOps required')
  }
  if (!storage) throw new Error('createIncrementalWriter: storage required')

  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
  const maxBatch = options.maxBatch ?? DEFAULT_MAX_BATCH
  const maxRetry = options.maxRetry ?? DEFAULT_MAX_RETRY
  const backoffBase = options.backoffBaseMs ?? DEFAULT_BACKOFF_BASE_MS
  const onFlushResult = typeof options.onFlushResult === 'function' ? options.onFlushResult : null
  const onError = typeof options.onError === 'function' ? options.onError : null
  const collaboration = options.collaboration || null
  const allowOfflineReplay = options.allowOfflineReplay !== false
  const isOnline = typeof options.isOnline === 'function'
    ? options.isOnline
    : () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)

  /** @type {any[]} */
  let queue = []
  let timer = null
  let flushing = false
  let inFlight = null
  let inFlightWorkflowId = null
  const retryBatches = new Map()

  function getWorkflowId() {
    if (typeof workflowIdRef === 'function') return workflowIdRef()
    if (workflowIdRef && 'value' in workflowIdRef) return workflowIdRef.value
    return workflowIdRef
  }

  function scheduleFlush() {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      flushPendingWorkflows().catch(err => {
        if (onError) onError(err)
      })
    }, debounceMs)
    if (typeof timer.unref === 'function') timer.unref()
  }

  async function flushPendingWorkflows() {
    const workflowIds = new Set([getWorkflowId(), ...retryBatches.keys(), ...queue.map(item => item._workflowId)])
    for (const workflowId of workflowIds) {
      if (workflowId) await flush(workflowId)
    }
  }

  /**
   * 入队一个增量操作。
   *
   * @param {object} op
   *   { op: 'add'|'update'|'delete', target: 'node'|'edge', id?: string, payload?: any, baseVersion?: number }
   */
  function enqueue(op) {
    if (!op || !op.op || !op.target) return
    const workflowId = getWorkflowId()
    if (options.canEnqueue?.(workflowId) === false) return
    const opId = genId()
    queue.push({
      _id: opId,
      opId,
      _workflowId: workflowId || null,
      op: op.op,
      target: op.target,
      id: op.id,
      payload: op.payload,
      baseVersion: op.baseVersion,
      ts: nowMs()
    })
    scheduleFlush()
  }

  /**
   * 立即 flush（如：用户主动保存 / 切 tab）。
   * 已有批次在发送时等它完成，再把期间新排队的 op 发出去：整份保存前的 flush 必须真正落库，
   * 否则高延迟下新状态（如视频重新生成的 processing）留在队列里，保存冲突时会被服务端旧结果覆盖。
   */
  async function flush(workflowId = getWorkflowId()) {
    if (inFlight) {
      const sameWorkflow = inFlightWorkflowId === workflowId
      const previous = await inFlight
      if (sameWorkflow && (!hasPendingOps(workflowId) || previous?.paused || previous?.offline || previous?.ok === false)) return previous
      return flush(workflowId)
    }
    inFlightWorkflowId = workflowId
    inFlight = (async () => {
      let result
      do {
        result = await flushQueue(workflowId)
      } while (result?.ok === true && hasPendingOps(workflowId))
      return result
    })().finally(() => {
      inFlight = null
      inFlightWorkflowId = null
    })
    return inFlight
  }

  function hasPendingOps(workflowId) {
    return retryBatches.has(workflowId) || queue.some(item => !item._workflowId || item._workflowId === workflowId)
  }

  async function flushQueue(workflowId) {
    if (!hasPendingOps(workflowId)) {
      // 看看 IndexedDB 里有没有上次失败的，趁机回放
      return await replayPersisted(workflowId)
    }

    flushing = true
    try {
      const wfId = workflowId
      if (!wfId) return { skipped: true, reason: 'no_workflow' }

      const online = isOnline()
      if (!online && !allowOfflineReplay) {
        const error = new Error('画布尚未同步，恢复网络后将重试提交。')
        if (onError) onError(error, wfId)
        return { offline: true, persisted: 0, paused: true }
      }

      // 先 coalesce 当前队列
      let batch = retryBatches.get(wfId)
      if (!batch) {
        const currentQueue = queue.filter(item => !item._workflowId || item._workflowId === wfId)
        const otherQueue = queue.filter(item => item._workflowId && item._workflowId !== wfId)
        const coalesced = coalesceOps(currentQueue)
        batch = coalesced.slice(0, maxBatch)
        queue = [...otherQueue, ...coalesced.slice(maxBatch)]
      }

      if (!online) {
        // 离线 -> 全部落 IndexedDB
        const leftover = queue.filter(item => !item._workflowId || item._workflowId === wfId)
        const persisted = await storage.load(wfId)
        await storage.save(wfId, persisted.concat(batch, leftover))
        queue = queue.filter(item => item._workflowId && item._workflowId !== wfId)
        return { offline: true, persisted: batch.length + leftover.length }
      }

      const result = await sendWithRetry(wfId, batch)
      retryBatches.delete(wfId)
      if (result.success) {
        if (onFlushResult) onFlushResult({ ok: true, count: batch.length, response: result.response, workflowId: wfId })
        return { ok: true, count: batch.length }
      } else {
        if (!allowOfflineReplay) {
          // 响应可能丢在服务端提交之后。保留原批次与 opId，后续编辑另起批次提交。
          const status = result.error?.status
          const pending = (!status && !result.error?.code) || status === 408 || status === 429 || status >= 500
          if (pending) retryBatches.set(wfId, batch)
          if (onError) onError(result.error, wfId)
          return { ok: false, persistedToStorage: false, paused: true, pending, count: batch.length }
        }
        // 重试耗尽 -> 落 IndexedDB
        try {
          const persisted = await storage.load(wfId)
          await storage.save(wfId, persisted.concat(batch))
        } catch (storeErr) {
          if (onError) onError(storeErr)
        }
        if (onError) onError(result.error)
        return { ok: false, persistedToStorage: true, count: batch.length }
      }
    } finally {
      flushing = false
    }
  }

  async function sendWithRetry(workflowId, ops) {
    let lastErr
    for (let i = 0; i <= maxRetry; i++) {
      try {
        const metadata = typeof collaboration === 'function' ? collaboration(workflowId) : collaboration
        const response = await api.postWorkflowOps(workflowId, ops, metadata || {})
        return { success: true, response }
      } catch (err) {
        lastErr = err
        if (err?.status === 409 || ['workflow_revision_conflict', 'workflow_epoch_conflict', 'version_conflict', 'resync_required'].includes(err?.body?.code || err?.code)) break
        if (i >= maxRetry) break
        const wait = backoffBase * Math.pow(2, i) + Math.random() * 200
        await new Promise(r => setTimeout(r, wait))
      }
    }
    return { success: false, error: lastErr }
  }

  /**
   * 回放 IndexedDB 中尚未发送成功的 ops。
   */
  async function replayPersisted(wfId = getWorkflowId()) {
    // 禁用离线回放不代表写入暂停，空队列 flush 仍可正常进入任务提交。
    if (!allowOfflineReplay) return { replayed: 0 }
    if (!wfId) return { replayed: 0 }
    let persisted = []
    try { persisted = await storage.load(wfId) } catch { return { replayed: 0 } }
    if (!persisted || persisted.length === 0) return { replayed: 0 }
    if (!isOnline()) return { replayed: 0, offline: true }

    const batch = persisted.slice(0, maxBatch)
    const leftover = persisted.slice(maxBatch)
    const result = await sendWithRetry(wfId, batch)
    if (result.success) {
      // 成功 -> 清掉本次 batch；如果还有 leftover，写回 storage
      if (leftover.length > 0) {
        try { await storage.save(wfId, leftover) } catch {}
        scheduleFlush()
      } else {
        try { await storage.clear(wfId) } catch {}
      }
      if (onFlushResult) onFlushResult({ ok: true, replayed: batch.length, response: result.response, workflowId: wfId })
      return { ok: true, replayed: batch.length }
    } else {
      if (onError) onError(result.error)
      return { ok: false, replayed: 0 }
    }
  }

  /** 队列长度（调试用） */
  function pendingCount() {
    return queue.length + [...retryBatches.values()].reduce((count, batch) => count + batch.length, 0)
  }

  function hasUnconfirmedWrites(workflowId) {
    return (Boolean(inFlight) && inFlightWorkflowId === workflowId) || hasPendingOps(workflowId)
  }

  /** 释放资源 */
  function dispose() {
    if (timer) { clearTimeout(timer); timer = null }
    queue = []
    retryBatches.clear()
  }

  return {
    enqueue,
    flush,
    flushPendingWorkflows,
    replayPersisted,
    pendingCount,
    hasUnconfirmedWrites,
    dispose,
    // 调试
    _state: () => ({ queue: queue.length, flushing })
  }
}

export const __test__ = { coalesceOps }
