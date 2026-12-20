import { getGlobalNodeDataCache } from './nodeDataCache.js'

// 复用登录接口已保存的资料供首屏展示，不能据此跳过路由和服务端鉴权。
export function readCanvasSessionUser(storage = localStorage) {
  try {
    if (!storage.getItem('token')) return null
    const user = JSON.parse(storage.getItem('user') || 'null')
    if (!user?.id || !user.username || user.username !== storage.getItem('username')) return null
    const ids = [storage.getItem('user_id'), storage.getItem('userId')].filter(Boolean)
    if (!ids.length || ids.some(id => id !== String(user.id))) return null
    return { ...user, team_points: 0 }
  } catch {
    return null
  }
}

// 绑定在应用外壳上：离开画布后切换账号，也必须清理仍存活的 Pinia Store。
export function bindCanvasAuthSession(canvasStore, events = window) {
  let sessionToken = localStorage.getItem('token')
  const resetOnSessionChange = () => {
    const nextToken = localStorage.getItem('token')
    if (nextToken === sessionToken) return
    sessionToken = nextToken
    canvasStore.closeAllTabs()
    canvasStore.clipboard = null
    canvasStore.nodeGroups = []
    canvasStore.editingNodeId = null
    canvasStore.editTool = null
    canvasStore.editModeViewport = null
    getGlobalNodeDataCache().clear()
  }
  const eventNames = ['auth-session-cleared', 'auth-session-updated', 'storage']
  for (const name of eventNames) events.addEventListener(name, resetOnSessionChange)
  return () => {
    for (const name of eventNames) events.removeEventListener(name, resetOnSessionChange)
  }
}
