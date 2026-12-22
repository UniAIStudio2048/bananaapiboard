import { shareNodeRequest } from './nodeRequests.js'
import { t as translateUi } from '../../i18n/index.js'
/**
 * 火山引擎 Asset API - Seedance 角色资产管理
 * 管理角色组和角色资产的 CRUD 操作
 */
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { normalizeAssetReviewStatus } from '@/utils/assetReviewStatus'

const ASSET_REQUEST_TIMEOUT_MS = 30000
const QUICK_SEEDANCE_SUBMIT_TIMEOUT_MS = 150000

function getAuthHeaders() {
  const token = localStorage.getItem('token')
  return {
    'Content-Type': 'application/json',
    ...getTenantHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

async function fetchAssetApi(url, options, timeout = ASSET_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)

  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } catch (error) {
    if (controller.signal.aborted) {
      const timeoutError = new Error(translateUi('uiMessages.mdbcc9d79382f'))
      timeoutError.code = 'TIMEOUT'
      throw timeoutError
    }
    throw error
  } finally {
    clearTimeout(timeoutId)
  }
}

async function parseAssetResponse(response, fallbackMessage) {
  const text = await response.text()
  let data = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch (error) {
      const err = new Error(translateUi('uiMessages.m6be56893eafb', { value1: (response.status) }))
      err.category = 'non_json_response'
      err.statusCode = response.status
      err.upstreamBodySnippet = text.replace(/\s+/g, ' ').trim().slice(0, 300)
      throw err
    }
  }

  if (!response.ok) {
    const err = new Error(data.message || data.error || fallbackMessage)
    err.category = data.category || data.error || 'request_failed'
    err.provider = data.provider
    err.action = data.action
    err.statusCode = data.statusCode || response.status
    err.upstreamCode = data.upstreamCode
    err.upstreamBodySnippet = data.upstreamBodySnippet
    err.timeoutMs = data.timeoutMs
    throw err
  }

  return data
}

// ========== 角色组 ==========

const providerOptionsRequests = new Map()

export async function getAssetReviewProviders({ nodeMount = false } = {}) {
  // 同批挂载的媒体节点共用进行中的请求，响应完成后重新读取，避免缓存渠道开关。
  const url = getApiUrl('/api/volcengine-asset/providers')
  const headers = getAuthHeaders()
  if (nodeMount) return shareNodeRequest(url, headers, () => getAssetReviewProviders())
  const key = JSON.stringify([url, headers])
  if (!providerOptionsRequests.has(key)) {
    const pending = fetchAssetApi(url, {
      credentials: 'include', headers
    }).then(response => parseAssetResponse(response, '获取素材渠道失败'))
      .finally(() => { providerOptionsRequests.delete(key) })
    providerOptionsRequests.set(key, pending)
  }
  return providerOptionsRequests.get(key)
}

/**
 * 创建角色组
 * @param {Object} data - { Name, Description, spaceType, teamId }
 */
export async function createAssetGroup(data) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/groups`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  return parseAssetResponse(response, '创建角色组失败')
}

/**
 * 获取角色组列表
 * @param {Object} params - 查询参数
 */
export async function listAssetGroups(params = {}) {
  const queryParams = new URLSearchParams()
  if (params.keyword) queryParams.set('keyword', params.keyword)
  if (params.groupIds) {
    const ids = Array.isArray(params.groupIds) ? params.groupIds.join(',') : params.groupIds
    queryParams.set('groupIds', ids)
  }
  if (params.page) queryParams.set('page', params.page)
  if (params.pageSize) queryParams.set('pageSize', params.pageSize)
  if (params.providerType) queryParams.set('providerType', params.providerType)
  if (params.spaceType) queryParams.set('spaceType', params.spaceType)
  if (params.teamId) queryParams.set('teamId', params.teamId)
  const qs = queryParams.toString()
  const url = getApiUrl(`/api/volcengine-asset/groups${qs ? '?' + qs : ''}`)
  const response = await fetchAssetApi(url, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.mbef4f31c388a'))
  }
  return response.json()
}

/**
 * 获取单个角色组详情
 */
export async function getAssetGroup(id) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/groups/${id}`), {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.m6620909deac1'))
  }
  return response.json()
}

/**
 * 更新角色组
 */
export async function updateAssetGroup(id, data) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/groups/${id}`), {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.mbc800fcf891e'))
  }
  return response.json()
}

/**
 * 创建真人人像角色组 - 获取 H5 认证链接
 */
export async function createLivenessSession(data = {}) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/groups/liveness/session`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.m113b5690417f'))
  }
  return response.json()
}

/**
 * 创建真人人像角色组 - 查询认证结果获取 GroupId
 */
export async function getLivenessResult(data) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/groups/liveness/result`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.m7ffae6ec22b0'))
  }
  return response.json()
}

// ========== 角色资产 ==========

/**
 * 创建角色资产
 * @param {Object} data - { GroupId, URL, AssetType, Name }
 */
export async function createAsset(data) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/assets`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  return parseAssetResponse(response, '创建角色资产失败')
}

/**
 * 快捷创建 Seedance 角色资产。
 * 后端会自动复用隐藏默认分组，并给资产写入 15 天有效期。
 * @param {Object} data - { URL, Name, sourceNodeId }
 */
export async function createQuickSeedanceCharacterAsset(data) {
  const response = await fetchAssetApi(getApiUrl(`/api/volcengine-asset/assets/quick-seedance-character`), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  }, QUICK_SEEDANCE_SUBMIT_TIMEOUT_MS)
  return parseAssetResponse(response, '快捷创建 Seedance 角色资产失败')
}

/**
 * 获取角色资产列表
 * @param {Object} params - { groupIds, status, keyword }
 */
export async function listAssets(params = {}) {
  const queryParams = new URLSearchParams()
  if (params.groupIds) queryParams.set('groupIds', params.groupIds.join(','))
  if (params.status) queryParams.set('status', params.status)
  if (params.keyword) queryParams.set('keyword', params.keyword)
  if (params.page) queryParams.set('page', params.page)
  if (params.pageSize) queryParams.set('pageSize', params.pageSize)
  if (params.providerType) queryParams.set('providerType', params.providerType)
  const qs = queryParams.toString()
  const url = getApiUrl(`/api/volcengine-asset/assets${qs ? '?' + qs : ''}`)
  const response = await fetch(url, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.m96a7fae86027'))
  }
  return response.json()
}

/**
 * 获取单个角色资产详情
 */
export async function getAsset(id, params = {}) {
  const queryParams = new URLSearchParams()
  if (params.providerType) queryParams.set('providerType', params.providerType)
  if (params.groupId) queryParams.set('groupId', params.groupId)
  const qs = queryParams.toString()
  const response = await fetchAssetApi(getApiUrl(`/api/volcengine-asset/assets/${id}${qs ? '?' + qs : ''}`), {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.me7f126b71842'))
  }
  return response.json()
}

/**
 * 更新角色资产
 */
export async function updateAsset(id, data, params = {}) {
  const queryParams = new URLSearchParams()
  if (params.providerType) queryParams.set('providerType', params.providerType)
  if (params.groupId) queryParams.set('groupId', params.groupId)
  const qs = queryParams.toString()
  const response = await fetch(getApiUrl(`/api/volcengine-asset/assets/${id}${qs ? '?' + qs : ''}`), {
    method: 'PUT',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(data)
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.m319c40cdce43'))
  }
  return response.json()
}

/**
 * 删除角色资产
 */
export async function deleteAsset(id, params = {}) {
  const queryParams = new URLSearchParams()
  if (params.groupId) queryParams.set('groupId', params.groupId)
  if (params.providerType) queryParams.set('providerType', params.providerType)
  const qs = queryParams.toString()
  const response = await fetch(getApiUrl(`/api/volcengine-asset/assets/${id}${qs ? '?' + qs : ''}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.mcc8481ae6b57'))
  }
  return response.json()
}

/**
 * 删除角色组（含组内所有资产）
 */
export async function deleteAssetGroup(id) {
  const response = await fetch(getApiUrl(`/api/volcengine-asset/groups/${id}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders()
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || translateUi('uiMessages.md830479ee985'))
  }
  return response.json()
}

// ========== 轮询工具 ==========

/**
 * 轮询资产状态直到完成或失败
 * @param {string} assetId
 * @param {Object} options - { interval, timeout, onStatusChange }
 * @returns {{ promise: Promise, cancel: Function }}
 */
export function pollAssetStatus(assetId, { interval = 5000, timeout = 2700000, onStatusChange, providerType, groupId } = {}) {
  let cancelled = false
  let timer = null

  const promise = new Promise((resolve, reject) => {
    const startTime = Date.now()
    let pollCount = 0

    async function check() {
      if (cancelled) return
      try {
        const result = await getAsset(assetId, { providerType, groupId })
        const asset = result.asset || result
        const status = normalizeAssetReviewStatus(asset.Status || asset.status)
        const normalizedAsset = { ...asset, Status: status }
        pollCount++

        if (onStatusChange) onStatusChange(status, normalizedAsset)

        if (status === 'Active') {
          resolve(normalizedAsset)
          return
        }
        if (status === 'Failed') {
          reject(new Error(normalizedAsset.FailMessage || translateUi('uiMessages.m0bf3a86f1148')))
          return
        }
        if (Date.now() - startTime > timeout) {
          reject(new Error(translateUi('uiMessages.m94d25296dccf')))
          return
        }
        // Progressive backoff: 5s for first 2min, then 15s until 10min, then 30s
        const elapsed = Date.now() - startTime
        let nextInterval = interval
        if (elapsed > 600000) nextInterval = 30000
        else if (elapsed > 120000) nextInterval = 15000
        timer = setTimeout(check, nextInterval)
      } catch (err) {
        if (!cancelled) reject(err)
      }
    }

    check()
  })

  function cancel() {
    cancelled = true
    if (timer) clearTimeout(timer)
  }

  return { promise, cancel }
}
