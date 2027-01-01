import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse } from '@vue/compiler-sfc'
import { compile, createSSRApp, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMetrics } from './metrics.js'

// Deliberately no browser, credentials, transport or account. Resolve each
// simulated withdrawal independently, including in the opposite tab order.
function storage() {
  const data = new Map()
  return {
    data,
    getItem(key) { if (this.unreadable) throw Error(); return data.get(key) ?? null },
    setItem(key,value) { if (this.blocked) throw Error(); if (!this.silent) data.set(key,value) },
    removeItem(key) { if (this.blocked) throw Error(); if (!this.silent) data.delete(key) }
  }
}
function fixture(host = 'frametango.com') {
  const local = storage(), channels = new Set(), events = [], waiting = new Map()
  class Broadcast {
    constructor() { channels.add(this) }
    postMessage(data) {
      for (const peer of channels) if (peer !== this) peer.onmessage?.({data})
    }
  }
  function tab(session = storage(), location = new URL('https://'+host+'/templates/train')) {
    const listeners = new Map()
    const emit = (name,e = {}) => listeners.get(name)?.forEach(fn => fn(e))
    const w = {
      localStorage:local, sessionStorage:session, document:{ addEventListener() {} },
      location, navigator:{}, crypto,
      addEventListener(name,fn) {
        if (!listeners.has(name)) listeners.set(name,[])
        listeners.get(name).push(fn)
      },
      dispatchEvent: e => emit(e.type,e),
      BroadcastChannel:Broadcast,
      fetch(_,opts) {
        const body=JSON.parse(opts.body)
        events.push(body)
        if (body.event !== 'withdraw') return Promise.resolve({status:204})
        return new Promise(resolve=>{
          if (!waiting.has(body.visit)) waiting.set(body.visit,[])
          waiting.get(body.visit).push(resolve)
        })
      }
    }
    const m = createMetrics(w,true)
    async function allow() {
      m.setMetricsConsent(true)
      await m.trackPublic('landing')
      return m.signupMetrics()?.visit
    }
    return {w,session,emit,allow,...m}
  }
  async function respond(visit,status) {
    assert.ok(waiting.get(visit)?.length, 'withdrawal was sent for this visit')
    for (const done of waiting.get(visit)) done({status})
    waiting.delete(visit)
    await new Promise(resolve=>setImmediate(resolve))
  }
  return { local, events, tab, respond, waiting }
}

// Render the real consent template with its real setup handlers and a fake window.
const {descriptor} = parse(readFileSync(new URL('./StudioConsent.vue',import.meta.url),'utf8'))
const render = compile(descriptor.template.content)
function view(metrics,zh) {
  const raw = descriptor.scriptSetup.content.replace(/^import .*$/gm,'')
  const state = runInNewContext(raw+'\n;({consent,allowed,status,blocked,preferenceFailed,inherited,restricted,cleanupFailed,queueFailed})',{
    ref,metrics,window:metrics.w,defineProps(){},onMounted:fn=>fn(),onUnmounted(){}
  })
  return {click:state.consent, html:()=>renderToString(createSSRApp({setup:()=>({...state,metrics,zh}),render}))}
}

for (const host of ['frametango.com','www.frametango.com']) {
  test(host+' never trusts old handoffs, a reload, a restored page or a new tab',async()=>{
    const f=fixture(host), a=f.tab()
    const first=await a.allow()
    assert.ok(first)
    a.emit('pagehide')
    const b=f.tab(a.session)
    await b.trackPublic('landing')
    assert.equal(b.signupMetrics(),null)
    assert.equal(b.consentState().chosen,false)
    assert.equal(f.tab().metricsAllowed(),false)
    a.emit('pageshow',{persisted:true})
    assert.equal(a.metricsAllowed(),false)
    const next=await b.allow()
    assert.ok(next && next!==first)
    assert.deepEqual(f.events.map(e=>e.event),['landing','landing'])
  })

  test(host+' stale storage cannot revive a failed denial even after writes recover',async()=>{
    const f=fixture(host), a=f.tab()
    const revision=crypto.randomUUID()
    const old='visit-v2:'+revision
    f.local.setItem('ft_analytics',old)
    a.session.setItem('ft_tab_grant',old)
    f.local.blocked=a.session.blocked=true
    await a.setMetricsConsent(false)
    f.local.blocked=a.session.blocked=false
    const reopened=f.tab(a.session)
    await reopened.trackPublic('landing')
    assert.equal(reopened.metricsAllowed(),false)
    assert.equal(f.events.length,0)
  })

  test(host+' two tabs stop synchronously, only the matching 204 confirms the deletion',async()=>{
    const f=fixture(host), a=f.tab(), b=f.tab()
    const en=view(a,false), zh=view(b,true)
    const x=await a.allow(), y=await b.allow()
    assert.ok(x && y && x!==y)
    en.click(false)
    b.emit('storage',{key:'ft_analytics',newValue:'no'})
    assert.equal(a.signupMetrics(),null)
    assert.equal(b.signupMetrics(),null)
    assert.match(await en.html(),/Off/)
    assert.match(await zh.html(),/关闭/)
    assert.match(await en.html(),/pending/i)
    assert.match(await zh.html(),/尚未确认/)
    await f.respond(y,204)
    assert.match(await zh.html(),/已确认处理/)
    assert.doesNotMatch(await en.html(),/acknowledged the deletion request/)
    await f.respond(x,503)
    assert.doesNotMatch(await en.html(),/acknowledged the deletion request/)
    assert.match(await en.html(),/unconfirmed/i)
    assert.equal(a.consentState().status,'failed')
    assert.equal(b.consentState().status,'confirmed')
    const retry=a.retryWithdrawals()
    await f.respond(x,204)
    await retry
    assert.match(await en.html(),/acknowledged the deletion request/)
    assert.equal(a.metricsAllowed(),false)
    assert.equal(b.metricsAllowed(),false)
    assert.equal(f.events.filter(e=>e.event==='withdraw').length,3)
  })
}

test('failure to save denial broadcasts a stop before an unresolved delete',async()=>{
  const f=fixture(), a=f.tab(), b=f.tab()
  const x=await a.allow(), y=await b.allow()
  f.local.blocked=true
  const done=a.setMetricsConsent(false)
  assert.equal(a.consentState().preferenceFailed,true)
  assert.equal(a.consentState().chosen,false)
  assert.equal(b.consentState().chosen,false)
  await b.trackPublic('preview','train')
  await a.trackPublic('landing')
  assert.deepEqual(f.events.map(e=>e.event),['landing','landing','withdraw','withdraw'])
  await f.respond(y,204)
  assert.equal(a.consentState().status,'pending')
  await f.respond(x,204)
  await done
  assert.equal(a.consentState().status,'confirmed')
  assert.equal(a.consentState().preferenceFailed,true)
})

test('storage read failure and a missing active visit permanently suspend a document',async()=>{
  for (const key of ['local','session','missing','expired','privacy']) {
    const f=fixture(), a=f.tab()
    await a.allow()
    const raw=a.session.getItem('ft_visit')
    if(key==='local')f.local.unreadable=true
    if(key==='session')a.session.unreadable=true
    if(key==='missing')a.session.removeItem('ft_visit')
    if(key==='expired')a.session.setItem('ft_visit',JSON.stringify({...JSON.parse(raw),lastAt:Date.now()-1800000}))
    if(key==='privacy')a.w.navigator.globalPrivacyControl=true
    assert.equal(a.consentState().chosen,false,key)
    f.local.unreadable=a.session.unreadable=a.w.navigator.globalPrivacyControl=false
    a.session.setItem('ft_visit',raw)
    await a.trackPublic('landing')
    assert.equal(a.signupMetrics(),null,key)
    assert.equal(f.events.length,1,key)
  }
})

test('denial without a visit does not acknowledge an unrelated request',async()=>{
  const f=fixture()
  const previous=crypto.randomUUID()
  f.local.setItem('ft_delete',JSON.stringify([{visit:previous,expiresAt:Date.now()+5000}]))
  const a=f.tab()
  await a.setMetricsConsent(false)
  await f.respond(previous,204)
  assert.notEqual(a.consentState().status,'confirmed')
  assert.equal(a.metricsAllowed(),false)
})

test('an expired unconfirmed delete cannot become success when a different visit succeeds',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1900000000000})
  const f=fixture(), a=f.tab()
  const x=await a.allow()
  const done=a.setMetricsConsent(false)
  t.mock.timers.tick(86400001)
  await f.respond(x,503)
  await done
  assert.notEqual(a.consentState().status,'confirmed')
  assert.equal(a.metricsAllowed(),false)
})

test('decline without a visit creates no identifier or deletion success',async()=>{
  const f=fixture(), a=f.tab()
  await a.setMetricsConsent(false)
  await a.trackPublic('landing')
  assert.equal(a.metricsAllowed(),false)
  assert.equal(a.session.data.size,0)
  assert.deepEqual(f.events,[])
  assert.notEqual(a.consentState().status,'confirmed')
})

test('a repeated refusal while waiting never hides or duplicates the pending deletion',async()=>{
  const f=fixture(), a=f.tab()
  const id=await a.allow()
  const request=a.setMetricsConsent(false)
  a.setMetricsConsent(false)
  a.emit('storage',{key:'ft_analytics',newValue:'no'})
  assert.equal(a.consentState().status,'pending')
  assert.equal(f.events.filter(e=>e.event==='withdraw').length,1)
  await f.respond(id,200)
  await request
  assert.equal(a.consentState().status,'failed')
  assert.equal(a.metricsAllowed(),false)
})

test('losing the session store cannot prevent local stop or deletion of the in-memory visit',async()=>{
  const f=fixture(), a=f.tab()
  const id=await a.allow()
  a.session.unreadable=a.session.blocked=true
  const request=a.setMetricsConsent(false)
  assert.equal(a.metricsAllowed(),false)
  assert.equal(a.consentState().status,'pending')
  await f.respond(id,204)
  await request
  assert.equal(a.consentState().status,'confirmed')
  a.session.unreadable=a.session.blocked=false
  assert.equal(f.tab(a.session).signupMetrics(),null)
})

test('permission expires at 30 minutes even without a page navigation',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1900000000000})
  const f=fixture(), a=f.tab()
  await a.allow()
  t.mock.timers.tick(1799999)
  assert.equal(a.consentState().chosen,true)
  t.mock.timers.tick(1)
  assert.equal(a.consentState().chosen,false)
  await a.trackPublic('landing')
  assert.equal(f.events.length,1)
})

test('the storage event alone stops a document before any new action', async()=>{
  const f=fixture(), a=f.tab()
  const id=await a.allow()
  f.local.setItem('ft_analytics','no')
  a.emit('storage',{key:'ft_analytics',newValue:'no'})
  assert.equal(a.metricsAllowed(),false)
  assert.equal(a.signupMetrics(),null)
  await a.trackPublic('preview','train')
  await f.respond(id,204)
  assert.deepEqual(f.events.map(e=>e.event),['landing','withdraw'])
})

test('a late confirmation for a previous deletion cannot confirm the latest withdrawal',async()=>{
  const f=fixture(), a=f.tab()
  const x=await a.allow()
  const first=a.setMetricsConsent(false)
  const y=await a.allow()
  const second=a.setMetricsConsent(false)
  await f.respond(x,204)
  await first
  assert.equal(a.consentState().status,'pending')
  await f.respond(y,502)
  await second
  assert.equal(a.consentState().status,'failed')
})

test('withdrawal cancels outstanding optional work but keeps its deletion request live',async()=>{
  const f=fixture(), a=f.tab()
  const signals=[], original=a.w.fetch
  let late
  a.w.fetch=(url,opts)=>{
    signals.push(opts.signal)
    if(JSON.parse(opts.body).event==='landing')return new Promise(done=>{late=done})
    return original(url,opts)
  }
  a.setMetricsConsent(true)
  const landing=a.trackPublic('landing')
  const deletion=a.setMetricsConsent(false)
  assert.equal(signals[0].aborted,true)
  assert.equal(signals[1].aborted,false)
  late({status:204})
  await landing
  assert.equal(a.signupMetrics(),null)
  await f.respond(f.events[0].visit,204)
  await deletion
  assert.equal(a.consentState().status,'confirmed')
})

test('a new grant never displays an earlier deletion confirmation',async()=>{
  const f=fixture(), a=f.tab()
  const panel=view(a,false)
  const x=await a.allow()
  const request=a.setMetricsConsent(false)
  await f.respond(x,204)
  await request
  assert.match(await panel.html(),/acknowledged the deletion request/)
  await a.allow()
  assert.doesNotMatch(await panel.html(),/acknowledged the deletion request/)
})

test('a stored confirmation cannot turn a rejected landing into signup attribution',async()=>{
  const f=fixture(), a=f.tab()
  a.w.fetch=async()=>({status:409})
  assert.equal(await a.allow(),undefined)
  const v=JSON.parse(a.session.getItem('ft_visit'))
  a.session.setItem('ft_visit',JSON.stringify({...v,confirmed:true}))
  assert.equal(a.signupMetrics(),null)
  assert.equal(a.metricsAllowed(),false)
})

test('a simulated logout stops attribution without signing the document in again',async()=>{
  const f=fixture(), a=f.tab()
  await a.allow()
  a.emit('auth-session-cleared')
  await a.trackPublic('landing')
  assert.equal(a.signupMetrics(),null)
  assert.equal(a.consentState().chosen,false)
  assert.deepEqual(f.events.map(e=>e.event),['landing'])
})

test('readable stale choices cannot bypass silent allow writes or a blocked store',async()=>{
  for(const failure of ['silent','blocked','unreadable']) {
    const f=fixture(), a=f.tab()
    await a.allow()
    f.local[failure]=true
    const b=f.tab()
    const panel=view(b,false)
    await b.allow()
    assert.equal(b.metricsAllowed(),false)
    assert.match(await panel.html(),/Could not verify permission/)
    assert.equal(f.events.length,1)
  }
})

test('a new decline without a visit clears an earlier confirmation',async()=>{
  const f=fixture(), a=f.tab(), panel=view(a,false)
  const x=await a.allow()
  const first=a.setMetricsConsent(false)
  await f.respond(x,204)
  await first
  assert.match(await panel.html(),/acknowledged the deletion request/)
  panel.click(false)
  assert.doesNotMatch(await panel.html(),/acknowledged the deletion request/)
  assert.equal(f.events.length,2)
})

test('an inactive reloaded tab can still delete its previous visit on withdrawal',async()=>{
  const f=fixture(), a=f.tab()
  const x=await a.allow()
  a.emit('pagehide')
  const b=f.tab(a.session)
  b.emit('storage',{key:'ft_analytics',newValue:'no'})
  assert.equal(b.metricsAllowed(),false)
  await f.respond(x,204)
  assert.equal(b.consentState().status,'confirmed')
  assert.equal(b.session.getItem('ft_visit'),null)
  assert.deepEqual(f.events.map(e=>e.event),['landing','withdraw'])
})

test('the consent panel updates on the expiry timer even without further events',async()=>{
  const f=fixture(), a=f.tab(), panel=view(a,true)
  let expire
  a.w.setTimeout=(fn,ms)=>{ assert.equal(ms,1800000); expire=fn }
  await a.allow()
  assert.match(await panel.html(),/已允许/)
  expire()
  assert.match(await panel.html(),/关闭，本页不采集/)
  assert.equal(a.signupMetrics(),null)
})

test('read-only storage after allow stops further collection even when old values remain readable',async()=>{
  for (const scope of ['local','session']) for (const failure of ['silent','blocked']) {
    const f=fixture(), a=f.tab()
    await a.allow()
    const store=scope==='local'?f.local:a.session
    store[failure]=true
    await a.trackPublic('preview','train')
    store[failure]=false
    assert.equal(a.signupMetrics(),null)
    assert.equal(a.metricsAllowed(),false)
    assert.deepEqual(f.events.map(e=>e.event),['landing'])
  }
})

for (const host of ['frametango.com','www.frametango.com']) for (const zh of [false,true]) {
  const label = host + (zh ? ' zh' : ' en')
  const retry = zh ? /重试删除/ : /Retry deletion/
  const queued = zh ? /本地排队/ : /queued locally/i
  const pending = zh ? /已发出.*尚未确认/ : /sent.*pending/i
  const failed = zh ? /未收到删除确认/ : /unconfirmed/i
  const receipt = zh ? /已确认处理/ : /acknowledged the deletion request/i
  const residue = zh ? /无法确认.*本地.*清理/ : /could not verify local cleanup/i
  const warning = zh ? /无法确认.*保存.*队列/ : /could not verify.*queue.*saved/i
  const url = path => new URL('https://'+host+(zh?'/zh':'')+path)

  test(label+' queued 503 refresh, second 503 and matching retry with a 204',async()=>{
    const f=fixture(host), a=f.tab()
    const visit=await a.allow()
    const sent=a.setMetricsConsent(false)
    await f.respond(visit,503)
    await sent
    assert.deepEqual(Object.keys(JSON.parse(f.local.getItem('ft_delete'))[0]).sort(),['expiresAt','visit'])
    const b=f.tab(a.session), ui=view(b,zh)
    assert.equal(b.metricsAllowed(),false)
    assert.match(await ui.html(),pending)
    await f.respond(visit,503)
    assert.match(await ui.html(),retry)
    assert.match(await ui.html(),failed)
    const done=b.retryWithdrawals()
    assert.match(await ui.html(),pending)
    await f.respond(visit,204)
    await done
    const html=await ui.html()
    assert.match(html,receipt)
    assert.doesNotMatch(html,retry)
    assert.ok(!html.includes(visit))
    assert.equal(f.local.getItem('ft_delete'),null)
    assert.equal(b.signupMetrics(),null)
    assert.deepEqual(f.events.map(e=>e.event),['landing','withdraw','withdraw','withdraw'])
  })

  test(label+' sensitive route queues locally and cannot send or show unrelated activity',async()=>{
    const f=fixture(host), a=f.tab(), ui=view(a,zh)
    const visit=await a.allow()
    a.w.location=url('/tools/restricted-example')
    await a.trackPublic('landing')
    await a.setMetricsConsent(false)
    await a.retryWithdrawals()
    a.emit('online')
    assert.match(await ui.html(),queued)
    assert.doesNotMatch(await ui.html(),pending)
    assert.doesNotMatch(await ui.html(),retry)
    assert.ok(!(await ui.html()).includes(visit))
    assert.equal(f.events.length,1)
    a.w.location=url('/pricing')
    await a.trackPublic('landing')
    assert.equal(a.signupMetrics(),null)
    assert.match(await ui.html(),retry)
    a.emit('online')
    assert.match(await ui.html(),pending)
    await f.respond(visit,204)
    assert.match(await ui.html(),receipt)
    a.w.location=url('/tools/restricted-example')
    await a.trackPublic('landing')
    assert.doesNotMatch(await ui.html(),receipt)
    assert.deepEqual(f.events.map(e=>e.event),['landing','withdraw'])
  })

  test(label+' cold sensitive document does not expose or send existing work',async()=>{
    const f=fixture(host), old=crypto.randomUUID()
    f.local.setItem('ft_delete',JSON.stringify([{visit:old,expiresAt:Date.now()+60000}]))
    const a=f.tab(storage(),url('/tools/restricted-example'))
    const ui=view(a,zh)
    await a.trackPublic('landing')
    await a.retryWithdrawals()
    a.emit('online')
    assert.equal(a.consentState().status,'')
    assert.doesNotMatch(await ui.html(),retry)
    assert.ok(!(await ui.html()).includes(old))
    assert.equal(f.events.length,0)
  })

  test(label+' old attribution is stripped after storage recovery, never consenting on reload',async()=>{
    const f=fixture(host), a=f.tab(), ui=view(a,zh)
    const x=await a.allow()
    await a.trackPublic('preview','train')
    const legacy={...JSON.parse(a.session.getItem('ft_visit')),source:'google',page:'/templates/train',preview:['train']}
    a.session.setItem('ft_visit',JSON.stringify(legacy))
    a.session.blocked=true
    const stop=a.setMetricsConsent(false)
    await f.respond(x,503)
    await stop
    assert.equal(a.signupMetrics(),null)
    assert.match(await ui.html(),residue)
    assert.ok(a.session.getItem('ft_visit').includes('google'))
    a.session.blocked=false
    const b=f.tab(a.session)
    assert.equal(a.session.getItem('ft_visit'),null)
    await f.respond(x,204)
    assert.equal(b.signupMetrics(),null)
    await b.trackPublic('landing')
    assert.equal(f.events.filter(e=>e.event==='landing').length,1)
  })

  test(label+' failed local queue persistence remains visible even when denial succeeded',async()=>{
    const f=fixture(host), a=f.tab(), ui=view(a,zh)
    const x=await a.allow()
    const set=f.local.setItem.bind(f.local)
    f.local.setItem=(key,value)=>{ if(key!=='ft_delete')set(key,value) }
    const stop=a.setMetricsConsent(false)
    await f.respond(x,503)
    await stop
    assert.equal(f.local.getItem('ft_delete'),null)
    assert.match(await ui.html(),warning)
    assert.match(await ui.html(),retry)
    f.local.setItem=set
    const again=a.retryWithdrawals()
    await f.respond(x,503)
    await again
    assert.equal(JSON.parse(f.local.getItem('ft_delete'))[0].visit,x)
    assert.doesNotMatch(await ui.html(),warning)
    assert.equal(a.metricsAllowed(),false)
  })

  test(label+' offline deferral, expiry and late connectivity do not imply a receipt',async t=>{
    t.mock.timers.enable({apis:['Date'],now:1900000000000})
    const f=fixture(host), a=f.tab(), ui=view(a,zh)
    await a.allow()
    a.w.navigator.onLine=false
    const stop=a.setMetricsConsent(false)
    assert.equal(f.events.length,1)
    await stop
    assert.match(await ui.html(),queued)
    assert.match(await ui.html(),retry)
    assert.equal(f.events.length,1)
    t.mock.timers.tick(86400000)
    a.w.navigator.onLine=true
    a.emit('online')
    assert.equal(f.events.length,1)
    assert.doesNotMatch(await ui.html(),receipt)
    assert.doesNotMatch(await ui.html(),retry)
    assert.equal(f.local.getItem('ft_delete'),null)
  })

  test(label+' retry starts the latest request without waiting behind an older deletion',async()=>{
    const f=fixture(host), a=f.tab(), ui=view(a,zh)
    const x=await a.allow()
    const first=a.setMetricsConsent(false)
    await f.respond(x,503)
    await first
    const y=await a.allow()
    const second=a.setMetricsConsent(false)
    await f.respond(y,503)
    await second
    const both=a.retryWithdrawals()
    assert.ok(f.waiting.has(y))
    await f.respond(y,503)
    await f.respond(x,204)
    await both
    assert.doesNotMatch(await ui.html(),receipt)
    assert.match(await ui.html(),retry)
    assert.deepEqual(JSON.parse(f.local.getItem('ft_delete')).map(p=>p.visit),[y])
  })

  test(label+' signup redirect needs a fresh choice and cannot backfill earlier actions',async()=>{
    const f=fixture(host), a=f.tab()
    const old=await a.allow()
    await a.trackPublic('preview','train')
    a.w.location=new URL('https://'+host+'/auth')
    assert.equal(a.signupMetrics().visit,old)
    a.emit('pagehide')
    const b=f.tab(a.session,new URL('https://'+host+'/?scene=train'))
    await b.trackPublic('landing')
    await b.trackPublic('reuse','train')
    assert.equal(b.signupMetrics(),null)
    const fresh=await b.allow()
    assert.ok(fresh && fresh!==old)
    await b.trackPublic('reuse','train')
    assert.deepEqual(f.events.map(e=>e.event),['landing','preview','landing','reuse'])
    assert.equal(f.events[2].source,'unknown')
    assert.equal(f.events[3].visit,fresh)
    assert.match(await view(b,zh).html(),zh?/href="\/privacy#zh"/:/href="\/privacy"/)
  })
}

test('an old attribution record is minimized when restored and a matching withdrawal can still be requested',async()=>{
  const f=fixture(), session=storage()
  const old={id:crypto.randomUUID(),version:crypto.randomUUID(),lastAt:Date.now(),page:'/templates/train',source:'google',preview:['train'],confirmed:true}
  session.setItem('ft_visit',JSON.stringify(old))
  session.setItem('ft_tab_grant','visit-v3:'+old.version)
  f.local.setItem('ft_analytics','visit-v3:'+old.version)
  const a=f.tab(session)
  assert.equal(a.signupMetrics(),null)
  assert.deepEqual(JSON.parse(session.getItem('ft_visit')),{id:old.id,lastAt:old.lastAt})
  assert.equal(session.getItem('ft_tab_grant'),null)
  assert.equal(f.events.length,0)
  const request=a.setMetricsConsent(false)
  await f.respond(old.id,204)
  await request
  assert.equal(session.getItem('ft_visit'),null)
})

test('silent session cleanup failure remains separate from server acknowledgement until storage recovers',async()=>{
  const f=fixture(), a=f.tab(), ui=view(a,false)
  const x=await a.allow()
  await a.trackPublic('preview','train')
  assert.deepEqual(Object.keys(JSON.parse(a.session.getItem('ft_visit'))).sort(),['id','lastAt'])
  a.session.silent=true
  const first=a.setMetricsConsent(false)
  await f.respond(x,204)
  await first
  assert.match(await ui.html(),/acknowledged the deletion request/i)
  assert.match(await ui.html(),/could not verify local cleanup/i)
  a.session.silent=false
  a.emit('online')
  assert.equal(a.session.getItem('ft_visit'),null)
  assert.doesNotMatch(await ui.html(),/could not verify local cleanup/i)
  assert.equal(a.metricsAllowed(),false)
  assert.equal(f.events.filter(e=>e.event==='withdraw').length,1)
})

test('restored mixed receipts cannot confirm the whole queue or expose any visit details',async()=>{
  const f=fixture(), x=crypto.randomUUID(), y=crypto.randomUUID()
  f.local.setItem('ft_delete',JSON.stringify([x,y].map(visit=>({visit,expiresAt:Date.now()+45000}))))
  const a=f.tab(), ui=view(a,false)
  await f.respond(x,204)
  await f.respond(y,503)
  const html=await ui.html()
  assert.match(html,/Retry deletion/)
  assert.doesNotMatch(html,/acknowledged the deletion request/i)
  assert.ok(!html.includes(x) && !html.includes(y))
  assert.equal(a.metricsAllowed(),false)
})

test('temporary queue read failure cannot lose an in-flight retry or its original expiry',async()=>{
  const f=fixture(), a=f.tab(), ui=view(a,false)
  const x=await a.allow()
  const first=a.setMetricsConsent(false)
  const original=f.local.getItem('ft_delete')
  f.local.unreadable=true
  await f.respond(x,503)
  await first
  assert.match(await ui.html(),/Retry deletion/)
  f.local.unreadable=false
  const again=a.retryWithdrawals()
  assert.equal(f.local.getItem('ft_delete'),original)
  await f.respond(x,204)
  await again
  assert.equal(f.local.getItem('ft_delete'),null)
  assert.match(await ui.html(),/acknowledged the deletion request/)
})

test('a previous request acknowledged after a new allow and decline cannot confirm that decline',async()=>{
  const f=fixture(), a=f.tab(), ui=view(a,false)
  const x=await a.allow()
  const first=a.setMetricsConsent(false)
  a.setMetricsConsent(true)
  await a.setMetricsConsent(false)
  await f.respond(x,204)
  await first
  assert.doesNotMatch(await ui.html(),/acknowledged the deletion request/)
})

test('the retry timer removes the button at expiry and never initiates a request',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1900000000000})
  const f=fixture(), a=f.tab(), ui=view(a,true)
  const x=await a.allow()
  let timer
  a.w.setTimeout=(fn,ms)=>{ assert.equal(ms,86400000); timer=fn }
  const first=a.setMetricsConsent(false)
  await f.respond(x,503)
  await first
  assert.match(await ui.html(),/重试删除/)
  t.mock.timers.tick(86400000)
  timer()
  assert.doesNotMatch(await ui.html(),/重试删除|已确认处理/)
  assert.match(await ui.html(),/未收到删除确认/)
  assert.equal(f.local.getItem('ft_delete'),null)
  assert.deepEqual(f.events.map(e=>e.event),['landing','withdraw'])
})

test('a visit already 24 hours old cannot start a new deletion window',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1900000000000})
  const f=fixture(), a=f.tab()
  await a.allow()
  t.mock.timers.tick(86400000)
  a.setMetricsConsent(false)
  assert.equal(a.consentState().status,'')
  assert.equal(f.local.getItem('ft_delete'),null)
  assert.deepEqual(f.events.map(e=>e.event),['landing'])
})

test('an unreadable preference cannot prevent minimizing readable old attribution',()=>{
  const f=fixture(), session=storage()
  session.setItem('ft_visit',JSON.stringify({id:crypto.randomUUID(),version:crypto.randomUUID(),lastAt:Date.now(),
    page:'/templates/train',source:'google',preview:['train']}))
  f.local.unreadable=true
  const a=f.tab(session)
  assert.doesNotMatch(session.getItem('ft_visit')||'',/google|train/)
  assert.equal(a.metricsAllowed(),false)
  assert.equal(f.events.length,0)
})

test('a disabled non-brand client needs no location, storage or transport to read the off state',()=>{
  const client=createMetrics({},false)
  const state=client.consentState()
  assert.equal(state.chosen,false)
  assert.equal(state.status,'')
})
