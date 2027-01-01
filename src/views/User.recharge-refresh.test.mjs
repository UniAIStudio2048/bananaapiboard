import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ref, computed } from 'vue'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const user = read('./User.vue')
const orders = read('../components/payment/CheckoutOrders.vue')
const setup = vue => vue.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
const flush = () => new Promise(resolve => setImmediate(resolve))

async function fixture() {
  const timers = new Map(), calls = [], window = new EventTarget()
  const state = { token: 'fixture', balance: 0, status: 'pending', order: 'pending' }
  let mount, unmount, serial = 0
  const env = {
    window, document: new EventTarget(), ref, computed, getTheme: () => 'dark',
    localStorage: { getItem: key => key === 'token' ? state.token : null },
    getTenantHeaders: () => ({}), getApiUrl: path => path, invalidateMeCache() {},
    useRoute: () => ({ query: {} }), useTenantConfigVersion: () => ref(0),
    useCurrencyDisplay: () => ({}), useI18n: () => ({}), translateUi: key => key,
    onMounted: fn => { mount = fn }, onUnmounted: fn => { unmount = fn },
    setTimeout: fn => { timers.set(++serial, fn); return serial }, clearTimeout: id => timers.delete(id),
    fetch: async (path, options) => {
      calls.push({ path, cache: options.cache })
      const data = path.startsWith('/api/user/me') ? { balance: state.balance }
        : path.includes('/recharge/orders') ? { orders: [{ status: state.status }] } : {}
      const wait = state.wait
      const ok = !state.failure || !path.includes(state.failure)
      return { ok, json: async () => { await wait; return data } }
    }
  }
  const page = runInNewContext(setup(user) + '\n;({ me, billOrders, load, loadBillOrders, refresh: typeof refreshAccount === "function" && refreshAccount })', env)
  await mount()
  await flush()
  const child = runInNewContext(setup(orders) + '\n;({ orders, load })', {
    ...env, onMounted() {}, onBeforeUnmount() {},
    defineEmits: () => (event, ...args) => {
      assert.ok(user.includes('@' + event + '="refreshAccount"'))
      page.refresh(...args)
    },
    checkoutApi: { list: async () => {
      const status = state.order
      await state.wait
      return [{ id: 'fixture', kind: 'recharge', status }]
    } }
  })
  await child.load()
  await page.loadBillOrders()
  calls.length = 0
  return { page, child, state, calls, window, timers, unmount, async tick() {
    const [key, run] = timers.entries().next().value
    timers.delete(key)
    run()
    await flush()
  } }
}

test('order refresh displays paid before independently delayed balance and bills, then reconciles', async () => {
  const f = await fixture()
  f.state.order = 'paid'
  await f.child.load(true)
  await flush()
  assert.equal(f.child.orders.value[0].status, 'paid')
  assert.equal(f.page.me.value.balance, 0)
  assert.equal(f.page.billOrders.value[0].status, 'pending')
  assert.ok(f.timers.size)
  f.state.status = 'paid'
  await f.tick()
  assert.equal(f.page.billOrders.value[0].status, 'paid')
  assert.equal(f.page.me.value.balance, 0)
  f.state.balance = 137
  await f.tick()
  assert.equal(f.page.me.value.balance, 137)
  assert.equal(f.timers.size, 0)
})

test('manual balance and order refresh bypass cache even when paid status is unchanged', async () => {
  const f = await fixture()
  assert.match(user, /packages.accountBalance[\s\S]{0,100}@click="refreshAccount\(\)"/)
  assert.match(orders, /@click="load\(true\)"/)
  f.state.balance = 100
  f.state.status = 'paid'
  await f.page.refresh()
  await flush()
  assert.equal(f.page.me.value.balance, 100)
  assert.equal(f.page.billOrders.value[0].status, 'paid')
  f.state.balance = 50
  await f.child.load(true)
  await flush()
  assert.equal(f.page.me.value.balance, 50)
  assert.equal(f.calls.length, 4)
  assert.ok(f.calls.every(call => call.cache === 'no-store'))
})

test('older order, full profile, balance and bill responses cannot undo a newer refresh', async () => {
  const f = await fixture()
  let release
  f.state.wait = new Promise(resolve => { release = resolve })
  const slow = [f.page.load(), f.child.load(true), f.page.refresh()]
  Object.assign(f.state, { wait: null, order: 'paid', status: 'paid', balance: 100 })
  await f.child.load(true)
  await flush()
  release()
  await Promise.all(slow)
  await flush()
  assert.equal(f.page.me.value.balance, 100)
  assert.equal(f.page.billOrders.value[0].status, 'paid')
  assert.equal(f.child.orders.value[0].status, 'paid')
})

test('checkout-paid refreshes without an open orders tab and cleans up retries', async () => {
  const f = await fixture()
  f.state.balance = 100
  f.state.status = 'paid'
  const event = new CustomEvent('checkout-paid', { detail: { kind: 'recharge', status: 'paid' } })
  f.window.dispatchEvent(event)
  await flush()
  assert.equal(f.page.me.value.balance, 100)
  assert.equal(f.page.billOrders.value[0].status, 'paid')
  assert.ok(f.timers.size)
  f.unmount()
  f.window.dispatchEvent(event)
  assert.equal(f.timers.size, 0)
})

test('a failed balance request preserves the last balance and does not block fresh bills', async () => {
  const f = await fixture()
  Object.assign(f.state, { status: 'paid', balance: 100, failure: '/user/me' })
  await f.page.refresh()
  assert.equal(f.page.me.value.balance, 0)
  assert.equal(f.page.billOrders.value[0].status, 'paid')
  f.state.failure = null
  await f.page.refresh()
  assert.equal(f.page.me.value.balance, 100)
})

test('a changed session cannot receive a previous session’s delayed refresh', async () => {
  const f = await fixture()
  let release
  Object.assign(f.state, { status: 'paid', balance: 100, wait: new Promise(resolve => { release = resolve }) })
  const slow = f.page.refresh(true)
  f.state.token = 'different'
  release()
  await slow
  await f.tick()
  assert.equal(f.calls.length, 2)
  assert.equal(f.page.me.value.balance, 0)
  assert.equal(f.page.billOrders.value[0].status, 'pending')
})
