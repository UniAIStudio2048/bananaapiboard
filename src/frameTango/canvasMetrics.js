import { signupMetrics } from './metrics.js'
import { frameApiOrigin } from './gateway.js'

// Memory only. A reload cannot reconstruct proof of submission from a saved node.
export function createObserver(consent, send) {
  const pending = new Map()
  const key = (kind,tab,node) => JSON.stringify([kind,tab,node])
  function begin(kind,tab,node) {
    const entry = consent()
    if (!entry || !tab || !node) return
    const id = key(kind,tab,node)
    const record = { visit:entry.visit, submittedAt:Date.now() }
    pending.set(id,record)
    setTimeout(() => { if (pending.get(id) === record) pending.delete(id) },1800000).unref?.()
    return task => { record.task = task }
  }
  function result(kind,tab,node,task,url) {
    const record = pending.get(key(kind,tab,node))
    if (!task || record?.task !== task || !url || record.url) return
    try {
      const parsed = new URL(url,globalThis.location?.origin)
      if (/^https?:$/.test(parsed.protocol)) record.url = parsed.href
    } catch { /* no usable output */ }
  }
  function display(kind,tab,node,task,media) {
    const id = key(kind,tab,node)
    const record = pending.get(id)
    if (!task || record?.task !== task || !record.url || record.url !== media?.currentSrc ||
        !media.isConnected || media.error || media.hidden) return
    if (kind === 'image') {
      if (!media.complete || !(media.naturalWidth > 0 && media.naturalHeight > 0)) return
    } else {
      if (media.paused || media.seeking || media.readyState < 2 || !media.videoWidth || !media.videoHeight) return
      const frames = media.getVideoPlaybackQuality?.().totalVideoFrames ?? media.webkitDecodedFrameCount
      const progressed = media.currentTime > record.time && frames > record.frames
      record.time = media.currentTime
      record.frames = frames
      if (!progressed) return
    }
    pending.delete(id)
    const entry = consent()
    if (entry?.visit === record.visit) send({ ...entry, kind, task, submittedAt:record.submittedAt })
  }
  return { begin, result, display }
}

async function sendReady(body) {
  try {
    const { getTenantHeaders } = await import('../config/tenant.js')
    const headers = getTenantHeaders()
    if (headers['X-Tenant-ID'] !== 'default-tenant-001' || signupMetrics()?.visit !== body.visit) return
    const token = localStorage.getItem('token')
    if (!token) return
    await fetch(frameApiOrigin + '/api/user/frametango-ready', {
      method:'POST', mode: frameApiOrigin ? 'cors' : 'same-origin', redirect:'error', referrerPolicy:'no-referrer', credentials:'omit',
      headers:{ 'X-Tenant-ID':headers['X-Tenant-ID'], 'Content-Type':'application/json', Authorization:'Bearer ' + token },
      body:JSON.stringify(body)
    })
  } catch { /* optional telemetry */ }
}

export const observer = import.meta.env?.VITE_FRAMETANGO === '1' ? createObserver(signupMetrics,sendReady) : null
