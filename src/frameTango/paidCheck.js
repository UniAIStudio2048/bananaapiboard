import { signupMetrics } from './metrics.js'
import { frameApiOrigin } from './gateway.js'

async function digest(w, values) {
  const bytes = new TextEncoder().encode(values.join(':'))
  const hash = await w.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

const tenant = 'default-tenant-001'

// Created only for a new checkout. The controller supplies a fresh server order
// before any DOM events. Only a visit-scoped digest leaves this check, never a raw order ID or amount.
export function startPaidCheck(getTenantHeaders, w = globalThis, attribution = signupMetrics) {
  try {
    const visit = attribution()?.visit
    if (!visit || w.navigator.onLine === false || getTenantHeaders()['X-Tenant-ID'] !== tenant) return
    const token = w.localStorage.getItem('token')
    if (!token) return
    const openedAt = Date.now()
    let consumed = false
    return async order => {
      if (consumed) return
      consumed = true
      try {
        if (attribution()?.visit !== visit || w.navigator.onLine === false ||
            w.localStorage.getItem('token') !== token || getTenantHeaders()['X-Tenant-ID'] !== tenant) return
        const checkedAt = Date.now()
        const created = Number(order.created_at)
        const paid = Number(order.paid_at)
        if (!order.id || order.status !== 'paid' || !Number.isSafeInteger(created) || created < openedAt ||
            !Number.isSafeInteger(paid) || paid < created || paid > checkedAt || checkedAt - paid > 60000) return
        const settled = order.attempts?.filter(a =>
          a.checkout_id === order.id && a.tenant_id === tenant && a.status === 'paid' &&
          [0, false, '0'].includes(a.is_extra) && Number(a.paid_at) === paid &&
          Number(a.created_at) >= created && Number(a.created_at) <= paid &&
          Number.isSafeInteger(Number(a.paid_fen)) && Number(a.paid_fen) > 0)
        if (settled?.length !== 1 || ![order.id,settled[0].id].every(id =>
          typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id))) return
        const visitKey = await digest(w,[tenant,w.location.host,visit])
        const proof = await digest(w,['ft2',visitKey,order.id,settled[0].id,paid,checkedAt])
        if (attribution()?.visit !== visit || w.navigator.onLine === false ||
            w.localStorage.getItem('token') !== token || getTenantHeaders()['X-Tenant-ID'] !== tenant ||
            Date.now() < checkedAt || Date.now() - checkedAt > 15000) return
        w.fetch(frameApiOrigin + '/api/user/frametango-ready', {
          method:'POST', mode: frameApiOrigin ? 'cors' : 'same-origin', redirect:'error', referrerPolicy:'no-referrer',
          credentials:'omit', signal:AbortSignal.timeout(8000),
          headers:{'X-Tenant-ID':tenant,'Content-Type':'application/json',Authorization:'Bearer ' + token},
          body:JSON.stringify({event:'paid_check',visit,consent:true,checkedAt,proof})
        }).catch(() => {})
      } catch { /* Optional. Never interrupt the checkout or retry a check. */ }
    }
  } catch { /* Missing access to consent or authentication. */ }
}
