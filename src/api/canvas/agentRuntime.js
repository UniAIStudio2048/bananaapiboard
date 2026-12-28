import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { canvasEditLease } from './editLease.js'

export async function agentRequest(context, path, body, signal, onEvent) {
  const token = localStorage.getItem('token')
  const query = new URLSearchParams()
  if (context.team_id) query.set('teamId', context.team_id)
  if (context.workflow_id) query.set('workflowId', context.workflow_id)
  const url = '/api/canvas/agent/' + path + (path.includes('?') ? '&' : '?') + query
  const response = await fetch(getApiUrl(url), {
    method: body ? 'POST' : 'GET', signal, credentials: 'include',
    headers: { ...getTenantHeaders(), ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json', ...canvasEditLease.getLeaseHeaders(body.canvasReadOnly ? null : context.workflow_id) }) },
    body: body ? JSON.stringify(body) : undefined
  })
  if (!response.ok) throw Object.assign(new Error((await response.json().catch(() => ({}))).error || '请求失败'), { status: response.status })
  if (!onEvent) return response.json()
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read()
      if (done) return
      buffer += value
      const parts = buffer.split(/\r?\n\r?\n/)
      buffer = parts.pop()
      for (const part of parts) {
        const line = part.split('\n').find(row => row.startsWith('data: '))
        if (line) onEvent(JSON.parse(line.slice(6)))
      }
    }
  } finally { await reader.cancel() }
}
