import test from 'node:test'
import assert from 'node:assert/strict'
import { createMetrics } from './metrics.js'

function sample() {
  const data = new Map(), sent = []
  const storage = {
    getItem: key => data.get(key),
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  }
  const w = {
    localStorage: storage, sessionStorage: storage, navigator: {}, crypto,
    location: new URL('https://frametango.com/templates/amber?secret=private#title'),
    addEventListener: (name,fn) => { if (name === 'pagehide') w.leave = fn },
    document: { addEventListener() {}, referrer: 'https://gemini.google.com/search?q=private' },
    fetch(url, options) { sent.push({ url, options, ...JSON.parse(options.body) }); return Promise.resolve({ status: 204 }) }
  }
  return { w, data, sent, ...createMetrics(w, true) }
}

test('no opt-in, DNT, GPC, wrong host, blocked storage or non-brand build fails closed', async () => {
  const m = sample()
  await m.trackPublic('landing')
  assert.equal(m.data.size, 0)
  m.setMetricsConsent(true)
  m.w.navigator.doNotTrack = '1'
  await m.trackPublic('landing')
  m.w.navigator = { globalPrivacyControl: true }
  await m.trackPublic('landing')
  m.w.navigator = {}
  createMetrics(m.w, false).trackPublic('landing')
  m.w.location.hostname = 'frametango.com.example'
  await m.trackPublic('landing')
  m.w.location.hostname = 'frametango.com'
  m.w.localStorage.getItem = () => { throw Error() }
  await m.trackPublic('landing')
  assert.equal(m.sent.length, 0)
})

test('one entry across in-document navigation, hash and language. No free text or private URLs', async () => {
  const m = sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  for (const path of ['/templates/amber', '/zh/templates/amber', '/templates/amber']) {
    m.w.location.pathname = path
    await m.trackPublic('landing')
    await m.trackPublic('preview', 'amber')
    await m.trackPublic('reuse', 'amber')
    await m.trackPublic('reuse', 'private')
  }
  m.w.location.pathname = '/canvas/private'
  await m.trackPublic('landing')
  await m.trackPublic('preview', 'train')
  assert.deepEqual(m.sent.map(e => e.event), ['landing','preview','reuse'])
  assert.equal(m.sent[0].source, 'gemini')
  assert.equal(m.sent[0].page, '/templates/amber')
  assert.equal(m.sent[0].options.referrerPolicy, 'no-referrer')
  assert.equal(m.sent[0].options.credentials, 'omit')
  assert.doesNotMatch(JSON.stringify([m.sent, [...m.data]]), /secret|private|https:|title/)
  await m.setMetricsConsent(false)
  assert.equal(m.signupMetrics(), null)
  assert.equal(m.data.size, 1)
})

test('sensitive visits cannot persist or share a visit key', async () => {
  const m = sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  m.w.location.pathname = '/zh/tools/restricted-example'
  await m.trackPublic('landing')
  await m.trackPublic('landing')
  await m.trackPublic('preview','amber')
  assert.equal(m.sent.length, 1)
  assert.equal(m.signupMetrics(), null)
  assert.doesNotMatch(JSON.stringify([...m.data]), /restricted-example|amber/)
})

test('unknown retained, no keyword inference or paid search mislabeling', async () => {
  for (const [ref, source] of [['','unknown'],['https://www.frametango.com/','unknown'],
    ['https://google.com.evil.test', 'other'], ['https://www.google.com/search?q=private','google'],
    ['https://chatgpt.com/', 'chatgpt'], ['https://www.bing.com', 'bing']]) {
    const m = sample()
    m.w.document.referrer = ref
    m.setMetricsConsent(true)
    await m.trackPublic('landing')
    assert.equal(m.sent[0].source, source)
    m.w.sessionStorage.removeItem('ft_visit')
    m.w.location.search = '?gclid=private'
    await m.trackPublic('landing')
    assert.equal(m.sent.at(-1).source, source)
  }
})

test('AI tags without a referrer remain unknown and guide anchors are ignored',async()=>{
  const m = sample()
  m.w.location = new URL('https://www.frametango.com/zh/guide/ai-infinite-canvas?utm_source=chatgpt.com&q=private#image-to-video')
  m.w.document.referrer = ''
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  assert.equal(m.sent[0].source,'unknown')
  assert.equal(m.sent[0].page,'/zh/guide/ai-infinite-canvas')
  assert.doesNotMatch(JSON.stringify(m.sent),/chatgpt\.com|utm|private|image-to-video/)
})

test('preview and successful reuse deduplicate per template, not per button',async()=>{
  const m=sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  for (const slug of ['train','amber','train']) {
    await m.trackPublic('preview',slug)
    await m.trackPublic('reuse',slug)
  }
  assert.deepEqual(m.sent.slice(1).map(e=>e.template),['train','train','amber','amber'])
})

test('withdrawal stops local collection even when a preference write fails', async () => {
  const m = sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  m.w.localStorage.setItem = () => { throw Error('quota') }
  await m.setMetricsConsent(false)
  await m.trackPublic('preview', 'amber')
  assert.equal(m.metricsAllowed(), false)
  assert.deepEqual(m.sent.map(x => x.event), ['landing', 'withdraw'])
  assert.equal(m.signupMetrics(), null)
  assert.equal(m.data.size, 0)
})

test('landing waits for 204, retries immutable payload and actions only deduplicate on success', async () => {
  const m = sample()
  m.setMetricsConsent(true)
  const calls = []
  const statuses = [409, 204, 503, 204]
  m.w.fetch = async (_, opts) => { calls.push(JSON.parse(opts.body));return {status:statuses.shift()} }
  await m.trackPublic('landing')
  assert.equal(m.signupMetrics(), null)
  await m.trackPublic('preview','train')
  assert.equal(calls.length, 1)
  m.w.location.pathname = '/zh/templates/train'
  m.w.document.referrer = ''
  await m.trackPublic('landing')
  assert.deepEqual(calls[0], calls[1])
  assert.ok(Number.isInteger(calls[0].startedAt))
  assert.equal(m.signupMetrics().visit, calls[0].visit)
  for(let i=0;i<3;i++) await m.trackPublic('preview','train')
  assert.equal(calls.length, 4)
})

test('late landing cannot restore revoked consent and offline deletion survives reload',async () => {
  const m=sample()
  let done
  const requests=[]
  m.w.fetch=(_,opts)=>{
    const body=JSON.parse(opts.body)
    requests.push(body)
    return body.event==='landing'?new Promise(resolve=>{done=resolve}):Promise.reject(Error('offline'))
  }
  m.setMetricsConsent(true)
  const pending=m.trackPublic('landing')
  await m.setMetricsConsent(false)
  done({status:204})
  await pending
  assert.equal(m.signupMetrics(),null)
  assert.equal(m.data.has('ft_visit'),false)
  assert.deepEqual(requests[1],{event:'withdraw',visit:requests[0].visit})
  m.w.fetch=async (_,opts)=>{requests.push(JSON.parse(opts.body));return {status:204}}
  const next=createMetrics(m.w,true)
  await next.retryWithdrawals()
  assert.deepEqual(requests[2],requests[1])
  assert.equal(next.metricsAllowed(),false)
  next.setMetricsConsent(true)
  await next.trackPublic('landing')
  assert.notEqual(requests[3].visit,requests[0].visit)
})

test('stale tab cannot reuse old visit even if another tab accepts again', async () => {
  const m=sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  const old=m.signupMetrics().visit
  const tab=createMetrics({...m.w,sessionStorage:sample().w.sessionStorage},true)
  await tab.setMetricsConsent(false)
  tab.setMetricsConsent(true)
  assert.equal(m.signupMetrics(),null)
  await m.trackPublic('landing')
  assert.equal(m.signupMetrics(),null)
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  assert.notEqual(m.signupMetrics().visit,old)
})

test('a 30-minute expired visit is not renewed and can still be withdrawn with DNT', async () => {
  const m=sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  const v=JSON.parse(m.data.get('ft_visit'))
  m.data.set('ft_visit',JSON.stringify({...v,lastAt:Date.now()-1800000}))
  assert.equal(m.signupMetrics(),null)
  await m.trackPublic('landing')
  await m.trackPublic('reuse','amber')
  m.w.navigator.doNotTrack='1'
  await m.setMetricsConsent(false)
  assert.deepEqual(m.sent.map(x=>x.event),['landing','withdraw'])
  assert.equal(m.sent[1].visit,v.id)
  assert.equal(m.consentState().status,'confirmed')
})

test('revoked visits never send beyond the retry window', async () => {
  const m=sample()
  m.data.set('ft_delete', JSON.stringify([{visit:crypto.randomUUID(), expiresAt:Date.now()-1}]))
  await m.retryWithdrawals()
  assert.equal(m.data.has('ft_delete'),false)
  assert.equal(m.sent.length,0)
})

test('duplication while in flight and late action writes are rejected', async () => {
  const m=sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  let done, sent=0
  m.w.fetch=(_,opts)=>{
    if(JSON.parse(opts.body).event==='withdraw')return Promise.resolve({status:204})
    sent++
    return new Promise(resolve=>{done=resolve})
  }
  const pending=m.trackPublic('preview','amber')
  await m.trackPublic('preview','amber')
  await m.setMetricsConsent(false)
  done({status:204})
  await pending
  assert.equal(sent,1)
  assert.equal(m.data.has('ft_visit'),false)
})

test('failed preference write and removal cannot revive a readable old grant after refresh or reopen',async()=>{
  for (const silent of [false,true]) {
    const m=sample()
    const local=sample().w.localStorage
    m.w.localStorage=local
    m.setMetricsConsent(true)
    await m.trackPublic('landing')
    const before=local.getItem('ft_analytics')
    local.setItem=local.removeItem=()=>{if (!silent) throw Error('blocked')}
    await m.setMetricsConsent(false)
    assert.equal(local.getItem('ft_analytics'),before)
    assert.ok(before)
    for (const sessionStorage of [m.w.sessionStorage,sample().w.sessionStorage]) {
      const next=createMetrics({...m.w,sessionStorage},true)
      await next.trackPublic('landing')
      assert.equal(next.signupMetrics(),null)
      assert.equal(next.metricsAllowed(),false)
    }
    assert.equal(m.consentState().preferenceFailed,true)
    assert.deepEqual(m.sent.map(x=>x.event),['landing','withdraw'])
  }
})

test('an opener clone cannot inherit, track or withdraw the parent visit',async()=>{
  const parent=sample(), child=sample()
  parent.setMetricsConsent(true)
  await parent.trackPublic('landing')
  const original=parent.signupMetrics()
  for(const [k,v] of parent.data)child.data.set(k,v)
  const w={...child.w,localStorage:parent.w.localStorage,opener:parent.w}
  const opened=createMetrics(w,true)
  assert.equal(opened.signupMetrics(),null)
  await opened.trackPublic('preview','amber')
  await opened.setMetricsConsent(false)
  assert.equal(child.data.has('ft_visit'),false)
  assert.deepEqual(parent.signupMetrics(),original)
  assert.equal(child.sent.length,0)
  const reload=createMetrics({...w,opener:null},true)
  await reload.trackPublic('landing')
  assert.equal(reload.metricsAllowed(),false)
})

test('new tabs and failed session grant writes require explicit confirmation',async()=>{
  const m=sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  const store=sample().w.sessionStorage
  const tab=createMetrics({...m.w,sessionStorage:store},true)
  await tab.trackPublic('landing')
  assert.equal(tab.metricsAllowed(),false)
  store.setItem=()=>{}
  tab.setMetricsConsent(true)
  assert.equal(tab.metricsAllowed(),false)
  assert.equal(m.sent.length,1)
})

test('if both stores become read-only during withdrawal the next document is still off',async()=>{
  const m=sample()
  m.setMetricsConsent(true)
  await m.trackPublic('landing')
  m.w.localStorage.removeItem=m.w.localStorage.setItem=()=>{throw Error('blocked')}
  await m.setMetricsConsent(false)
  const next=createMetrics(m.w,true)
  assert.equal(next.metricsAllowed(),false)
  assert.equal(next.signupMetrics(),null)
  await next.trackPublic('preview','train')
  assert.deepEqual(m.sent.map(x=>x.event),['landing','withdraw'])
})
