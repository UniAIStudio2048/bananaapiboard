import { inject, onBeforeUnmount, onMounted, watch } from 'vue'

// 只有主画布提供执行表，预览窗口中同 ID 的节点不参与执行。
export function useGroupExecutor(id, execute) {
  const executors = inject('canvasGroupExecutors', null)
  if (!executors) return
  onMounted(() => executors.set(id, execute))
  onBeforeUnmount(() => {
    if (executors.get(id) === execute) executors.delete(id)
  })
}

const busy = new Set(['processing', 'pending', 'running', 'queued'])

// 先监听再派发，旧的 completed 不能作为新一轮的结果。
// 后台任务在提交后返回，由后续节点状态完成等待。
export function runGroupNode(execute, status, stopped, timeout = 900000) {
  if (stopped()) return Promise.resolve('aborted')
  const running = busy.has(status())
  if (!running && !execute) return Promise.resolve('error')
  return new Promise(resolve => {
    const finish = result => {
      clearTimeout(timer)
      stop()
      resolve(result)
    }
    const timer = setTimeout(() => finish('timeout'), timeout)
    const stop = watch([status, stopped], ([value, abort]) => {
      if (abort) finish('aborted')
      else if (value === 'completed' || value === 'success') finish('completed')
      else if (!busy.has(value)) finish('error')
    }, { flush: 'sync' })
    if (running) return
    try {
      Promise.resolve(execute()).then(result => {
        if (result === 'completed') finish('completed')
        else if (!busy.has(status())) finish('error')
      }, () => finish('error'))
    } catch {
      finish('error')
    }
  })
}

// 异步组件首次加载可能跨越多次 Vue 更新，不能只等一次 nextTick。
export function waitForGroupExecutor(get, stopped, timeout = 15000) {
  if (get() || stopped()) return Promise.resolve(stopped() ? null : get())
  return new Promise(resolve => {
    const finish = value => {
      clearTimeout(timer)
      stop()
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), timeout)
    const stop = watch([get, stopped], ([executor, abort]) => {
      if (abort || executor) finish(abort ? null : executor)
    }, { flush: 'post' })
  })
}
