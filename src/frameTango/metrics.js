import { resolveSession } from '../utils/siteAnalytics.js'
import { frameApiOrigin } from './gateway.js'

const hosts = ['frametango.com', 'www.frametango.com']
const templates = ['amber', 'train', 'paper', 'sneaker', 'botanical', 'orbital']
const pages = new Set(['/', '/docs', '/pricing', '/community/templates', '/community/tvshow',
  '/tools/ai-product-video-generator',
  ...templates.map(t => '/templates/' + t), ...['ai-infinite-canvas', 'ai-4k-image', 'image-layer-separation',
    'ai-product-image', 'ai-storyboard', 'ai-comic'].map(g => '/guide/' + g)])
const referrals = {
  'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt', 'gemini.google.com': 'gemini',
  'perplexity.ai': 'perplexity', 'claude.ai': 'claude', 'copilot.microsoft.com': 'copilot',
  'grok.com': 'grok', 'deepseek.com': 'deepseek', 'kimi.com': 'kimi', 'doubao.com': 'doubao',
  'google.com': 'google', 'google.co.uk': 'google', 'google.co.jp': 'google', 'google.com.hk': 'google',
  'google.de': 'google', 'google.fr': 'google', 'bing.com': 'bing', 'baidu.com': 'baidu',
  'duckduckgo.com': 'duckduckgo', 'search.yahoo.com': 'yahoo', 'yandex.ru': 'yandex'
}

function source(w) {
  try {
    const url = new URL(w.document.referrer)
    if (!/^https?:$/.test(url.protocol) || hosts.includes(url.hostname)) return 'unknown'
    const host = url.hostname.replace(/^www\./, '')
    return Object.hasOwn(referrals, host) ? referrals[host] : 'other'
  } catch { return 'unknown' }
}

const choice = 'ft_analytics'
const key = 'ft_visit'
const grant = 'ft_tab_grant'
const visitTTL = 30 * 60 * 1000
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const deletionKey = 'ft_delete'
const deletionTTL = 24 * 60 * 60 * 1000

export const paidEnabled = import.meta.env?.VITE_FT_METRICS_PAID === '1'

export function createMetrics(w, brand, includePaid = paidEnabled) {
  // Shared storage can invalidate an active choice. It can never grant one.
  const scope = includePaid ? 'paid-v3:' : 'visit-v3:'
  const hostOK = () => brand && w.location?.protocol === 'https:' && hosts.includes(w.location.host)
  const sensitive = () => {
    const path = w.location.pathname.replace(/^\/zh\//, '/').replace(/\/$/, '')
    return path.includes('/tools/') && !pages.has(path)
  }
  const inFlight = new Set()
  let activeGrant = null
  let ownedVisit = null
  let expiry
  let preferenceFailed = false
  let blocked = false
  let channel
  // A same-origin popup receives a copy of the opener's session storage.
  // Clear only the copy. Never send a withdrawal for its parent's visit.
  let inherited = false
  if (hostOK()) {
    try {
      inherited = Boolean(w.opener)
      if (inherited) {
        w.sessionStorage.removeItem(grant)
        w.sessionStorage.removeItem(key)
      }
    } catch { inherited = true }
  }
  let retryQueue = []
  let showQueueReceipt = true
  let deletionTarget = null
  const jobs = new Map()
  let cleanupFailed = false
  let queueFailed = false
  let localDeferral = false
  let retryExpiry
  const notify = () => {
    w.dispatchEvent?.(new Event('ft-consent-change'))
  }
  function preference() {
    try {
      if (inherited || !hostOK()) return null
      const raw = w.localStorage.getItem(choice)
      if (!raw?.startsWith(scope)) return null
      const id = raw.slice(scope.length)
      return uuid.test(id) ? id : null
    } catch { return null }
  }
  function permitted() {
    return hostOK() && !inherited && !sensitive() && !w.navigator.globalPrivacyControl &&
      w.navigator.doNotTrack !== '1' && w.doNotTrack !== '1'
  }
  function version() {
    if (!activeGrant) return null
    try {
      const now = Date.now()
      const snapshot = activeGrant.snapshot
      if (permitted() && preference() === activeGrant.id &&
          (w.sessionStorage.getItem(key) ?? null) === (ownedVisit ? JSON.stringify(ownedVisit) : null) &&
          (!ownedVisit || (now >= ownedVisit.lastAt && !resolveSession(snapshot,now,()=>null).isEntry)) &&
          now >= activeGrant.start && now - activeGrant.start < visitTTL) return activeGrant.id
    } catch { /* unreadable state invalidates this choice */ }
    stopTab()
    notify()
    return null
  }
  // No identifier is needed to check a readable store that may silently ignore writes.
  function checkStorage() {
    for (const store of [w.localStorage,w.sessionStorage]) {
      const probe = store.getItem(grant) === '1' ? '0' : '1'
      store.setItem(grant,probe)
      if (store.getItem(grant) !== probe) throw Error()
      store.removeItem(grant)
      if (store.getItem(grant) != null) throw Error()
    }
  }
  function metricsAllowed() {
    if (!version()) return false
    try {
      checkStorage()
      return true
    } catch {
      stopTab()
      blocked = true
      notify()
      return false
    }
  }
  async function post(body) {
    try {
      const timeout = AbortSignal.timeout(8000)
      const signal = body.event === 'withdraw' ? timeout : AbortSignal.any([timeout,activeGrant.controller.signal])
      const response = await w.fetch(frameApiOrigin + '/api/analytics/collect/frametango', {
        method: 'POST', mode: frameApiOrigin ? 'cors' : 'same-origin', credentials: 'omit', referrerPolicy: 'no-referrer',
        redirect: 'error', keepalive: true, signal,
        headers: { 'Content-Type': 'application/json', 'X-Tenant-ID': 'default-tenant-001' },
        body: JSON.stringify(body)
      })
      return response.status === 204
    } catch { return false }
  }
  function savedVisit() {
    try {
      const v = JSON.parse(w.sessionStorage.getItem(key) || 'null')
      return v && uuid.test(v.id) && Number.isSafeInteger(v.lastAt) &&
        v.lastAt <= Date.now() && Date.now() - v.lastAt < deletionTTL ? {id:v.id,lastAt:v.lastAt} : null
    } catch { return null }
  }
  function cleanSession(discard = false) {
    if (activeGrant) return
    try {
      const store = w.sessionStorage
      const raw = store.getItem(key) ?? null
      const v = !discard && savedVisit()
      let keep = v && !jobs.has(v.id)
      if (keep) {
        try { keep = w.localStorage.getItem(choice) !== 'no' } catch { keep = false }
      }
      const data = keep ? JSON.stringify(v) : null
      if (data !== raw) {
        if (data) store.setItem(key,data)
        else store.removeItem(key)
      }
      if (store.getItem(grant) != null) store.removeItem(grant)
      cleanupFailed = (store.getItem(key) ?? null) !== data || store.getItem(grant) != null
    } catch { cleanupFailed = true }
  }
  function saveVisit(v) {
    activeGrant.snapshot = JSON.stringify(v)
    // Attribution and landing acknowledgements stay in this document only.
    w.sessionStorage.setItem(key,JSON.stringify(ownedVisit))
    // Silent write failure is also loss of continuity.
    return Boolean(version())
  }
  function current() {
    return version() && ownedVisit ? JSON.parse(activeGrant.snapshot) : null
  }
  function signupMetrics() {
    const v = current()
    return v?.confirmed && metricsAllowed() ? { consent: true, visit: v.id } : null
  }

  // A deletion request can outlive a visit. Never retain its source, account or page.
  function deletions() {
    const now = Date.now()
    const queue = queueFailed ? retryQueue.slice() : []
    try {
      for (const item of JSON.parse(w.localStorage.getItem(deletionKey) || '[]')) {
        if (uuid.test(item?.visit) && Number.isSafeInteger(item.expiresAt) && item.expiresAt <= now + deletionTTL &&
            !queue.some(p => p.visit === item.visit)) queue.push({visit:item.visit,expiresAt:item.expiresAt})
      }
    } catch {
      // Never replace an unreadable queue. Keep known deadlines in this document.
      queueFailed = true
      retryQueue = retryQueue.filter(p => p.expiresAt > now && jobs.get(p.visit) !== 'confirmed')
      return retryQueue.slice()
    }
    const live = queue.filter(p => p.expiresAt > now && jobs.get(p.visit) !== 'confirmed')
    retryQueue = live
    if (live.length !== queue.length || queueFailed) saveDeletions(live)
    return live
  }
  function saveDeletions(queue) {
    retryQueue = queue
    queueFailed = true
    try {
      w.localStorage.getItem(deletionKey) // Never overwrite an unreadable shared queue.
      const data = queue.length ? JSON.stringify(queue) : null
      if (data) w.localStorage.setItem(deletionKey,data)
      else w.localStorage.removeItem(deletionKey)
      if ((w.localStorage.getItem(deletionKey) ?? null) === data) {
        queueFailed = false
      }
    } catch { /* retry in this document only */ }
  }
  // A shared queue has no tab ownership. Only show a collective acknowledgement
  // on reload, and only if every restored request received its own 204 here.
  function deletionStatus() {
    const own = jobs.get(deletionTarget)
    if (sensitive()) return localDeferral && own === 'queued' ? 'queued' : ''
    if (own) return own
    if (activeGrant || !jobs.size) return ''
    const states = new Set(jobs.values())
    for (const state of ['pending','failed','queued','unconfirmed']) {
      if (states.has(state)) return state
    }
    return showQueueReceipt ? 'queueConfirmed' : ''
  }
  function syncQueue(queue) {
    for (const {visit} of queue) {
      if (!jobs.has(visit) || jobs.get(visit) === 'unconfirmed') jobs.set(visit,'queued')
    }
    for (const [visit,state] of jobs) {
      if ((state === 'queued' || state === 'failed') && !queue.some(p => p.visit === visit)) {
        jobs.set(visit,'unconfirmed')
      }
    }
    w.clearTimeout?.(retryExpiry)
    if (queue.length) {
      const next = Math.min(...queue.map(p => p.expiresAt))
      retryExpiry = w.setTimeout?.(() => {
        syncQueue(deletions())
        notify()
      },Math.max(0,next-Date.now()))
    }
  }
  async function sendDeletion({visit,expiresAt}) {
    if (inFlight.has(visit) || jobs.get(visit) === 'confirmed' || inherited || !hostOK() || sensitive() ||
        w.navigator.onLine === false || expiresAt <= Date.now()) return
    inFlight.add(visit)
    const request = post({event:'withdraw',visit})
    jobs.set(visit,'pending')
    notify()
    const ok = await request
    inFlight.delete(visit)
    jobs.set(visit,ok ? 'confirmed' : 'failed')
    const queue = deletions()
    syncQueue(queue)
    notify()
  }
  async function retryWithdrawals() {
    if (inherited || !hostOK() || sensitive()) return
    const queue = deletions()
    syncQueue(queue)
    cleanSession()
    notify()
    // The current visit need not wait behind other tabs' older requests.
    const target = queue.find(p => p.visit === deletionTarget)
    const currentRequest = target && sendDeletion(target)
    for (const item of queue) {
      if (item !== target) await sendDeletion(item)
    }
    await currentRequest
  }
  function discardVisit(v) {
    ownedVisit = null
    cleanSession(true)
    if (!v || v.id === deletionTarget || jobs.has(v.id) || Date.now() - v.lastAt >= deletionTTL || v.lastAt > Date.now()) {
      notify()
      return
    }
    deletionTarget = v.id
    localDeferral = sensitive()
    const queue = deletions()
    let target = queue.find(p => p.visit === v.id)
    if (!target) {
      target = {visit:v.id,expiresAt:Date.now()+deletionTTL}
      queue.push(target)
      saveDeletions(queue)
    }
    syncQueue(queue)
    notify()
    return sendDeletion(target)
  }
  function stopTab() {
    const old = activeGrant
    activeGrant = null
    old?.controller.abort()
    w.clearTimeout?.(expiry)
  }
  function denyPreference() {
    try {
      w.localStorage.setItem(choice,'no')
      if (w.localStorage.getItem(choice) === 'no') return true
    } catch { /* try removal */ }
    try {
      w.localStorage.removeItem(choice)
      return w.localStorage.getItem(choice) == null
    } catch { return false }
  }
  function setMetricsConsent(value) {
    if (!hostOK() || inherited) return
    showQueueReceipt = false
    if (value === true) {
      if (version()) return
      try {
        if (!permitted()) throw Error()
        const id = preference() || w.crypto.randomUUID()
        checkStorage()
        w.sessionStorage.removeItem(key)
        w.localStorage.setItem(choice,scope + id)
        if (w.sessionStorage.getItem(key) != null || preference() !== id) throw Error()
        activeGrant = { id, start:Date.now(), snapshot:null, controller:new AbortController() }
        deletionTarget = null
        cleanupFailed = false
        localDeferral = false
        ownedVisit = null
        expiry = w.setTimeout?.(() => { stopTab(); notify() },visitTTL)
        preferenceFailed = blocked = false
      } catch { stopTab(); blocked = true }
      notify()
      return
    }
    stopTab()
    blocked = false
    if (jobs.get(deletionTarget) === 'confirmed') deletionTarget = null
    preferenceFailed = !denyPreference()
    try { channel?.postMessage('stop') } catch { /* still request deletion */ }
    notify()
    return discardVisit(ownedVisit || savedVisit())
  }

  async function trackPublic(event, template) {
    try {
      if (sensitive()) {
        stopTab()
        if (hostOK() && !inherited) cleanSession(true)
        notify()
        return
      }
      if (!metricsAllowed()) {
        if (event === 'landing' && hostOK() && !inherited) {
          localDeferral = false
          syncQueue(deletions())
          cleanSession()
          notify()
        }
        return
      }
      const page = w.location.pathname.replace(/\/$/, '') || '/'
      const path = page.replace(/^\/zh(?=\/|$)/, '') || '/'
      if (!pages.has(path)) return
      let v = current()
      let body
      if (event === 'landing') {
        if (v?.confirmed) return
        if (!v) {
          // Never silently renew an expired visit or reuse an older consent decision.
          const revision = version()
          if (!revision || ownedVisit) return
          v = {id:w.crypto.randomUUID(),lastAt:Date.now(),version:revision,page,source:source(w)}
          ownedVisit = {id:v.id,lastAt:v.lastAt}
          if (!saveVisit(v)) return
        }
        const base = v.page.replace(/^\/zh(?=\/|$)/, '') || '/'
        if (!pages.has(base) || ![...Object.values(referrals),'other','unknown'].includes(v.source)) return
        body = { consent:true,event,visit:v.id,startedAt:v.lastAt,page:v.page,source:v.source }
      } else {
        if (!v?.confirmed || !['preview','reuse'].includes(event) || !templates.includes(template) || v[event]?.includes(template)) return
        body = { consent:true,event,visit:v.id,template }
      }
      const request = [v.id,event,template].join('/')
      if (inFlight.has(request)) return
      inFlight.add(request)
      const ok = await post(body)
      inFlight.delete(request)
      const latest = current()
      if (!ok || latest?.id !== v.id) return
      if (event === 'landing') latest.confirmed = true
      else latest[event] = [...(latest[event] || []),template]
      saveVisit(latest)
    } catch { stopTab(); notify() }
  }
  if (!inherited && brand && w.addEventListener && hostOK()) {
    w.addEventListener('pagehide', stopTab)
    w.addEventListener('pageshow', e => {
      if (e.persisted) { stopTab(); notify() }
    })
    const stopOtherTab = () => {
      stopTab()
      notify()
      // After reload the old visit is only a possible deletion target.
      const previous = ownedVisit || savedVisit()
      if (previous) discardVisit(previous)
    }
    try {
      channel = new w.BroadcastChannel('ft-withdraw')
      channel.onmessage = e => { if (e.data === 'stop') stopOtherTab() }
    } catch { /* storage events remain available */ }
    w.addEventListener('storage', e => {
      if (e.key !== choice && e.key !== null) return
      if (e.key === null || !e.newValue?.startsWith(scope)) stopOtherTab()
      else version() // A different allow can invalidate this one, never enable it.
    })
    const resume = () => {
      const v = current()
      if (v && !v.confirmed) trackPublic('landing')
    }
    w.addEventListener('online', () => { retryWithdrawals(); resume() })
    w.document.addEventListener('visibilitychange', () => {
      if (w.document.visibilityState === 'visible' && !sensitive()) {
        cleanSession()
        notify()
        resume()
      }
    })
    // A logout or external account switch must not carry attribution to another identity.
    const invalidate = () => {
      stopTab()
      notify()
    }
    w.addEventListener('auth-session-cleared', invalidate)
    w.addEventListener('storage', e => { if (e.key === 'token' && e.oldValue && e.oldValue !== e.newValue) invalidate() })
    retryWithdrawals()
  }
  return { metricsAllowed, setMetricsConsent, trackPublic, signupMetrics, retryWithdrawals,
    consentState: () => ({ chosen:metricsAllowed(), status:hostOK() ? deletionStatus() : '', blocked, preferenceFailed, inherited,
      cleanupFailed, queueFailed:queueFailed && (!sensitive() || localDeferral), restricted:Boolean(hostOK() && sensitive()) }) }
}

export const { metricsAllowed, setMetricsConsent, trackPublic, signupMetrics, retryWithdrawals, consentState } =
  createMetrics(globalThis, import.meta.env?.VITE_FRAMETANGO === '1')
