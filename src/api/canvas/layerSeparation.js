import { t as translateUi } from '../../i18n/index.js'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { useTeamStore } from '@/stores/team'

function headers() {
  const token = localStorage.getItem('token')
  return {
    ...getTenantHeaders(),
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

function spaceParams() {
  const params = useTeamStore().getSpaceParams('current')
  return { spaceType: params.spaceType, ...(params.teamId ? { teamId: params.teamId } : {}) }
}

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(getApiUrl(path), {
    method,
    headers: headers(),
    cache: 'no-store',
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(data.message || data.error || translateUi('layerSeparation.requestFailed'))
    error.code = data.error
    error.status = response.status
    throw error
  }
  return data
}

export function getLayerSeparationConfig() {
  return request('/api/canvas/layer-separation/config')
}

export function startLayerSeparation({ image, selections, prompt }) {
  return request('/api/canvas/layer-separation', { method: 'POST', body: { image, selections, prompt, ...spaceParams() } })
}

export function startLayerRedraw({ image, prompt, label, text }) {
  return request('/api/canvas/layer-separation/redraw', { method: 'POST', body: { image, prompt, label, text, ...spaceParams() } })
}

export function getLayerSeparationJob(jobId) {
  return request(`/api/canvas/layer-separation/jobs/${encodeURIComponent(jobId)}`)
}

export function mergeLayerComposition(payload) {
  return request('/api/canvas/layer-separation/merge', { method: 'POST', body: payload })
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// 轮询直到任务结束；onProgress 收到每次查询的任务快照
export async function waitForLayerJob(jobId, { onProgress, interval = 3000, signal } = {}) {
  while (!signal?.aborted) {
    const job = await getLayerSeparationJob(jobId)
    onProgress?.(job)
    if (job.status === 'succeeded') return job
    if (job.status === 'failed') throw new Error(job.error || translateUi('layerSeparation.splitFailed'))
    await sleep(interval)
  }
  throw new Error(translateUi('layerSeparation.cancelled'))
}
