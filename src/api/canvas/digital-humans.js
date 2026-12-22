import { shareNodeRequest } from './nodeRequests.js'
import { t as translateUi } from '../../i18n/index.js'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { useTeamStore } from '@/stores/team'

function getHeaders() {
  const token = localStorage.getItem('token')
  return {
    'Content-Type': 'application/json',
    ...getTenantHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

async function request(path, options = {}) {
  const response = await fetch(getApiUrl(path), {
    credentials: 'include',
    headers: getHeaders(),
    ...options
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.message || data.error || translateUi('uiMessages.m27588adceb45'))
  return data
}

function withSpaceParams(input) {
  const spaceParams = useTeamStore().getSpaceParams('current')
  return {
    ...input,
    spaceType: spaceParams.spaceType,
    ...(spaceParams.teamId ? { teamId: spaceParams.teamId } : {})
  }
}

// 同屏视频节点共享正在进行的请求，响应结束后不缓存渠道配置。
const pendingChannelRequests = new Map()

export function getDigitalHumanChannels({ nodeMount = false } = {}) {
  const path = '/api/digital-humans/channels'
  const headers = getHeaders()
  if (nodeMount) return shareNodeRequest(getApiUrl(path), headers, () => getDigitalHumanChannels())
  const key = JSON.stringify([getApiUrl(path), headers])
  if (!pendingChannelRequests.has(key)) {
    pendingChannelRequests.set(key, request(path, { headers })
      .finally(() => pendingChannelRequests.delete(key)))
  }
  return pendingChannelRequests.get(key)
}

export function createDigitalHuman(input) {
  return request('/api/digital-humans', { method: 'POST', body: JSON.stringify(withSpaceParams(input)) })
}

export function getDigitalHumanTask(taskId) {
  return request(`/api/digital-humans/tasks/${encodeURIComponent(taskId)}`)
}

export function createDigitalHumanConsent(assetId) {
  return request(`/api/digital-humans/${encodeURIComponent(assetId)}/consent`, { method: 'POST', body: '{}' })
}

export function deleteDigitalHuman(assetId) {
  return request(`/api/digital-humans/${encodeURIComponent(assetId)}`, { method: 'DELETE' })
}

export function createDigitalHumanVideo(input) {
  return request('/api/digital-humans/videos', { method: 'POST', body: JSON.stringify(withSpaceParams(input)) })
}

export function createDigitalHumanLipsync(input) {
  return request('/api/digital-humans/lipsyncs', { method: 'POST', body: JSON.stringify(withSpaceParams(input)) })
}
