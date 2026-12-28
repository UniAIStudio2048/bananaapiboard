const lastDraftValues = new WeakMap()

function getStoreCache(store) {
  let cache = lastDraftValues.get(store)
  if (!cache) {
    cache = new Map()
    lastDraftValues.set(store, cache)
  }
  return cache
}

export function persistNodePromptDraft(store, nodeId, field, value) {
  if (!store || !nodeId || !field) return false

  const cache = getStoreCache(store)
  const key = `${nodeId}:${field}`
  const normalizedValue = value ?? ''

  // 实时补丁已落库，不把相同值当成本地编辑再次提交。
  if (store.nodesById?.get(nodeId)?.data?.[field] === normalizedValue) {
    cache.set(key, normalizedValue)
    return false
  }
  if (cache.get(key) === normalizedValue) {
    return false
  }

  cache.set(key, normalizedValue)
  store.updateNodeData(nodeId, { [field]: normalizedValue })
  store.markCurrentTabChanged?.()
  return true
}
