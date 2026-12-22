import { getCurrentScope, onScopeDispose } from 'vue'

// 相同的节点 ID 可以同时存在于原稿、复制品和历史版本中。
export function captureNodeWrite(store, id, source) {
  const tabId = store.activeTabId
  const node = store.nodes.find(item => item.id === id)
  const initial = node && source(node.data)
  let disposed = false
  if (getCurrentScope()) onScopeDispose(() => { disposed = true })
  return () => {
    if (disposed || !node || tabId !== store.activeTabId || !store.nodes.includes(node)) return null
    return source(node.data) === initial ? node.data : null
  }
}
