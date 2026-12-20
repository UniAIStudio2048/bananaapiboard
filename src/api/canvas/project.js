import { t as translateUi } from '../../i18n/index.js'
/**
 * Canvas 项目 API
 */
import { getApiUrl, getTenantHeaders } from '@/config/tenant'

function getAuthHeaders() {
  const token = localStorage.getItem('token')
  return {
    'Content-Type': 'application/json',
    ...getTenantHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

// 只保留最近一个空间的选项。完整列表始终走原请求，保存弹窗可复用其结果。
let projectOptions = null

function optionRows(result) {
  return result.data.map(({ id, name, is_default }) => ({ id, name, is_default }))
}

export async function getProjectList(params = {}) {
  const headers = getAuthHeaders()
  const key = JSON.stringify([headers['X-Tenant-ID'], headers.Authorization, params.spaceType, params.teamId || ''])
  if (params.optionsOnly && projectOptions?.key === key) {
    const { pending, rows, expires } = projectOptions
    if (pending) return { success: true, data: optionRows(await pending) }
    if (Date.now() < expires) return { success: true, data: [...rows] }
  }

  const entry = { key, pending: requestProjectList(params, headers) }
  projectOptions = entry
  try {
    const result = await entry.pending
    entry.rows = optionRows(result)
    entry.expires = Date.now() + 5 * 60 * 1000
    return params.optionsOnly ? { success: true, data: [...entry.rows] } : result
  } catch (error) {
    if (projectOptions === entry) projectOptions = null
    throw error
  } finally {
    entry.pending = null
  }
}

async function requestProjectList(params, headers) {
  const queryParams = new URLSearchParams()
  if (params.spaceType) queryParams.set('spaceType', params.spaceType)
  if (params.teamId) queryParams.set('teamId', params.teamId)

  if (params.optionsOnly) queryParams.set('optionsOnly', '1')
  const qs = queryParams.toString()
  const response = await fetch(getApiUrl(`/api/canvas/projects${qs ? '?' + qs : ''}`), {
    method: 'GET',
    credentials: 'include',
    headers
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.mbdb2ee185726'))
  }
  return response.json()
}

/** 创建项目 */
export async function createProject(data) {
  const response = await fetch(getApiUrl(`/api/canvas/projects`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.mbd71a5a12e6c'))
  }
  projectOptions = null
  return response.json()
}

/** 获取项目详情 */
export async function getProject(id) {
  const response = await fetch(getApiUrl(`/api/canvas/projects/${id}`), {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.m549bee683c76'))
  }
  return response.json()
}

/** 更新项目 */
export async function updateProject(id, data) {
  const response = await fetch(getApiUrl(`/api/canvas/projects/${id}`), {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.mccea400ddf6e'))
  }
  projectOptions = null
  return response.json()
}

/** 删除项目 */
export async function deleteProject(id) {
  const response = await fetch(getApiUrl(`/api/canvas/projects/${id}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.m0fc85039279b'))
  }
  projectOptions = null
  return response.json()
}

/** 移动工作流到项目 */
export async function moveWorkflowToProject(workflowId, projectId) {
  const response = await fetch(getApiUrl(`/api/canvas/workflows/${workflowId}/move`), {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ projectId })
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.m372bcad96156'))
  }
  return response.json()
}

/** 将单个工作流移动到其他空间/项目 */
export async function transferWorkflowSpace(workflowId, data) {
  const response = await fetch(getApiUrl(`/api/canvas/workflows/${workflowId}/transfer-space`), {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.mfc63ada5a92c'))
  }
  return response.json()
}

/** 将整个项目及其中工作流移动到其他空间 */
export async function transferProjectSpace(projectId, data) {
  const response = await fetch(getApiUrl(`/api/canvas/projects/${projectId}/transfer-space`), {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.m2811a114e863'))
  }
  projectOptions = null
  return response.json()
}

/** 创建工作流副本到其他空间/项目 */
export async function copyWorkflowToSpace(workflowId, data) {
  const response = await fetch(getApiUrl(`/api/canvas/workflows/${workflowId}/copy-space`), {
    method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.m937d719c9475'))
  }
  return response.json()
}

/** 创建项目副本到其他空间 */
export async function copyProjectToSpace(projectId, data) {
  const response = await fetch(getApiUrl(`/api/canvas/projects/${projectId}/copy-space`), {
    method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json()
    throw new Error(error.message || translateUi('uiMessages.m1e1f490cb27e'))
  }
  projectOptions = null
  return response.json()
}
