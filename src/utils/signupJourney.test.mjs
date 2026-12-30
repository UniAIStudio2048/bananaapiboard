import test from 'node:test'
import assert from 'node:assert/strict'
import { installSiteAnalytics, trackSignup } from './siteAnalytics.js'
import { captureSignupSource, getSignupAttribution } from './signupSource.js'
import { signupFailureStep, eligibleForGuide } from './signupJourney.js'

test('首次路由延迟发送和隐私存储拒写时，注册、步骤及 PV 使用同一匿名访客', () => {
  const sent = []
  let route, flush
  const storage = { getItem() {throw Error()}, setItem(){throw Error()} }
  captureSignupSource({href:'https://example.com/',storage})
  installSiteAnalytics({afterEach(fn){route=fn}}, {send:p=>sent.push(p),storage,defer:fn=>flush=fn})
  route({path:'/'})
  trackSignup('auth_open', 'private')
  const vid = getSignupAttribution(storage).visitorId
  flush()
  assert.match(vid,/^v_/)
  assert.deepEqual(sent[0],{step:'auth_open',v:vid})
  assert.equal(sent[1].v,vid)
  assert.equal(sent[1].n,true)
})
test('注册失败仅分类，登录、过期用户不触发引导', () => {
  assert.equal(signupFailureStep('invalid_sms_code'),'verify_failed')
  assert.equal(signupFailureStep('invalid_email_code'),'verify_failed')
  assert.equal(signupFailureStep('person@example.org'),'submit_failed')
  assert.equal(eligibleForGuide({role:'user',id:'a',created_at:20},30),true)
  assert.equal(eligibleForGuide({role:'user',id:'a',created_at:20},20+7*86400000),false)
  assert.equal(eligibleForGuide({role:'admin',id:'b',created_at:20},30),false)
})

test('邮箱验证码在校验邀请码与用户名之前已消费，提示重新获取且不自动重试', async () => {
  const { consumedEmailCode, submitSignup } = await import('./signupJourney.js')
  assert.equal(consumedEmailCode('username_exists'),true)
  assert.equal(consumedEmailCode('invalid_invite_code'),true)
  assert.equal(consumedEmailCode('email_already_registered'),false)
  const requests = []
  const response = await submitSignup(async () => {
    requests.push('request')
    return new Response(JSON.stringify({error:'username_exists'}),{status:409})
  }, true)
  assert.equal((await response.json()).error,'username_exists')
  assert.equal(requests.length,1)
})
