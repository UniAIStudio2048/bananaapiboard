import assert from 'node:assert/strict'
import test from 'node:test'
import { paymentGroups, statusPath, paymentDetails } from './cryptoCheckout.js'
const wallet = { module:'Wallet', id:'wallet' }
const old = { module:'Bitcart', name:'Crypto · USDT / USDC / TRX / LTC', id:'1' }
const options = ['USDT · TRON (TRC20)','USDT · Ethereum (ERC20)','USDT · BNB Smart Chain (BEP20)','USDC · Ethereum (ERC20)','TRX · TRON','LTC · Litecoin'].map((name,i)=>({ id:String(i+2), name, module:'Bitcart' }))
test('one dropdown uses enabled fixed options and preserves wallet and other deployments', () => {
  const input = [wallet, old, ...options.slice(0,5)]
  assert.deepEqual(paymentGroups(input,true), { regular:[wallet], crypto:options.slice(0,5) })
  assert.deepEqual(paymentGroups(input,false), { regular:input, crypto:[] })
  assert.deepEqual(paymentGroups([old],true), { regular:[old], crypto:[] })
  assert.equal(paymentGroups(options,true).crypto.length,6)
})
test('only fetch a same-site quote for this checkout and display the exact wallet destination', () => {
  const path = '/pay/crypto/' + 'b'.repeat(32)
  assert.equal(statusPath('https://frametango.com'+path),path+'/status')
  for(const url of ['https://other.example'+path, 'https://frametango.com'+path+'?foo', '/pay/crypto/busy']) assert.equal(statusPath(url),null)
  const data={state:'pending',remaining:50000,attempt:'a',amount:'20.10',address:'T'+'1'.repeat(33),symbol:'USDT',network:'TRON (TRC20)'}
  assert.equal(paymentDetails(data,'a',options[0].name).amount,'20.10')
  for(const change of [{attempt:'b'},{network:'TRON'},{amount:'20.101'},{address:'https://example.com'},{remaining:0}])
    assert.throws(()=>paymentDetails({...data,...change},'a',options[0].name))
})
