import test from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createMetrics} from './metrics.js'
import {startPaidCheck} from './paidCheck.js'
import {metricsBoundary} from '../../scripts/frameTangoMetrics.mjs'

const tid = 'default-tenant-001'
function fixture() {
  const data = new Map([['token',crypto.randomUUID()]])
  const calls = []
  const storage = { getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k) }
  const w = {
    location:new URL('https://frametango.com/pricing'), navigator:{onLine:true}, document:{}, crypto,
    localStorage:storage, sessionStorage:storage,
    fetch:async(url,options)=>{
      if (url.endsWith('ready')) calls.push({url,body:JSON.parse(options.body),auth:options.headers.Authorization==='Bearer '+data.get('token'),credentials:options.credentials,mode:options.mode,ref:options.referrerPolicy})
      return {status:204}
    }
  }
  const metrics=createMetrics(w,true,true)
  const open=()=>startPaidCheck(()=>({'X-Tenant-ID':tid}),w,metrics.signupMetrics)
  const paid=()=>{
    const t=Date.now()
    return {id:'current',created_at:t,paid_at:t,status:'paid',attempts:[
      {id:'winner',checkout_id:'current',tenant_id:tid,created_at:t,status:'paid',paid_at:t,is_extra:0,paid_fen:500,module:'Fixture'}
    ]}
  }
  async function allow(){
    metrics.setMetricsConsent(true)
    await metrics.trackPublic('landing')
  }
  return {open,w,data,calls,metrics,paid,allow}
}

test('the paid module requires all three build flags',()=>{
  for(const brand of ['0','1']) for(const stats of ['0','1']) for(const paid of ['0','1']){
    const boundary=metricsBoundary({VITE_FRAMETANGO:brand,VITE_FT_METRICS:stats,VITE_FT_METRICS_PAID:paid})
    const code=boundary.load(resolve('src/frameTango/paidCheck.js'))
    if(brand+stats+paid==='111')assert.equal(code,undefined)
    else assert.match(code,/null/)
  }
})

test('a new scope requires explicit consent, existing analytics consent is insufficient',async()=>{
  const f=fixture()
  const old=createMetrics(f.w,true,false)
  old.setMetricsConsent(true)
  await old.trackPublic('landing')
  assert.equal(f.open(),undefined)
  await f.allow()
  assert.equal(old.signupMetrics(),null)
  const check=f.open()
  const order=f.paid()
  await check(order)
  await check(order)
  assert.equal(f.calls.length,1)
  const [c]=f.calls
  assert.equal(c.url,'/api/user/frametango-ready')
  assert.deepEqual(c.body,{event:'paid_check',consent:true,visit:f.metrics.signupMetrics().visit,checkedAt:c.body.checkedAt,proof:c.body.proof})
  assert.match(c.body.proof,/^[a-f0-9]{64}$/)
  assert.doesNotMatch(JSON.stringify(c.body),/current|winner|paid_fen/)
  assert.ok(Number.isSafeInteger(c.body.checkedAt))
  assert.deepEqual([c.auth,c.credentials,c.mode,c.ref],[true,'omit','same-origin','no-referrer'])
})

test('ineligible settlements, stale sessions, expired consent and offline never trigger a check',async()=>{
  for (const mutate of [
    (o)=>delete o.attempts[0].id, (o)=>o.attempts.push({...o.attempts[0],id:'second'}),
    (o)=>o.status='pending', (o)=>o.attempts=[], (o)=>o.attempts[0].status='pending',
    (o)=>o.attempts[0].paid_fen=0, (o)=>o.attempts[0].is_extra=1, (o)=>o.attempts[0].checkout_id='other',
    (o)=>o.attempts[0].tenant_id='other', (o)=>o.attempts[0].paid_at--,
    (o)=>{o.paid_at=o.attempts[0].paid_at=Date.now()-60001},
    (_,f)=>f.data.set('token',crypto.randomUUID()), (_,f)=>f.data.delete('token'),
    (_,f)=>f.w.navigator.onLine=false, (_,f)=>f.w.navigator.globalPrivacyControl=true,
    (_,f)=>f.w.location.hostname='www.example.org',
    (_,f)=>f.metrics.setMetricsConsent(false),
    async (_,f)=>{await f.metrics.setMetricsConsent(false);await f.allow()},
    (_,f)=>{const v=JSON.parse(f.data.get('ft_visit'));v.lastAt=Date.now()-1800000;f.data.set('ft_visit',JSON.stringify(v))}
  ]){
    const f=fixture()
    await f.allow()
    const check=f.open()
    const order=f.paid()
    await mutate(order,f)
    await check(order)
    assert.equal(f.calls.length,0,String(mutate))
  }
})

test('an unconfirmed landing, missing credentials and blocked storage fail closed',async()=>{
  const f=fixture()
  f.metrics.setMetricsConsent(true)
  assert.equal(f.open(),undefined)
  await f.metrics.trackPublic('landing')
  f.data.delete('token')
  assert.equal(f.open(),undefined)
  f.w.localStorage.getItem=()=>{throw Error('blocked')}
  assert.equal(f.open(),undefined)
})

test('withdrawal during digest computation cancels the outgoing check',async()=>{
  const f=fixture()
  await f.allow()
  const sent=f.open()(f.paid())
  await f.metrics.setMetricsConsent(false)
  await sent
  assert.equal(f.calls.length,0)
})
