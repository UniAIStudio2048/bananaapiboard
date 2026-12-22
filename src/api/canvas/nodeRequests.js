const mounting = new Map()

// 只合并同一批节点初始化的读取。主动查询、轮询和重试仍走实时接口。
export function shareNodeRequest(url, headers, load) {
  const key = JSON.stringify([url, headers])
  if (!mounting.has(key)) {
    const pending = load()
    mounting.set(key, pending)
    const clear = () => mounting.delete(key)
    pending.then(() => setTimeout(clear, 2000).unref?.(), clear)
  }
  return mounting.get(key)
}
