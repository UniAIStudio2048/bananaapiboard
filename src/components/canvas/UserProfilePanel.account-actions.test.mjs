import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse as parseScript } from '@babel/parser'
import { parse, compile } from '@vue/compiler-dom'
import { parse as parseSfc } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { createCheckoutController } from '../../utils/checkoutController.js'
import { paymentGroups } from '../../frameTango/cryptoCheckout.js'

const profile = readFileSync(new URL('./UserProfilePanel.vue', import.meta.url), 'utf8')
const modal = readFileSync(new URL('./PackageModal.vue', import.meta.url), 'utf8')
const canvas = readFileSync(new URL('../../views/Canvas.vue', import.meta.url), 'utf8')

function functionSource(source, name) {
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)?.[1] ?? source
  const ast = parseScript(script, { sourceType: 'module' })
  const fn = ast.program.body.map(node => node.declaration || node).find(node => node.type === 'FunctionDeclaration' && node.id.name === name)
  assert.ok(fn, `${name} must exist`)
  return script.slice(fn.start, fn.end)
}

function findElement(source, predicate) {
  const template = parseSfc(source).descriptor.template.content
  const visit = node => {
    if (node.type === 1 && predicate(node)) return node
    for (const child of node.children || []) {
      const found = visit(child)
      if (found) return found
    }
  }
  const node = visit(parse(template))
  assert.ok(node, 'expected account entry in the template')
  return node
}

for (const [label, action] of [['user.permanentPoints', 'convert'], ['user.packagePoints', 'packages'], ['user.recharge', 'recharge']]) {
  test(`${label} opens the matching existing card and closes the profile`, () => {
    const node = findElement(profile, node => node.tag === 'button' && node.loc.source.includes(`t('${label}')`) && (action !== 'recharge' || node.loc.source.includes('recharge-entry-btn')))
    const calls = []
    const render = runInNewContext(`(function () { ${compile(node.loc.source).code} })()`, { Vue })
    const vnode = render({
      t: key => key, icons: {}, userInfo: {}, formatPoints: () => '0', getPermanentUserPoints: () => 0, getDisplayedPackagePoints: () => 0,
      openAccountAction: value => calls.push(value), closePanel: () => calls.push('close')
    }, [])
    vnode.props.onClick()
    assert.deepEqual(calls.sort(), [action, 'close'].sort())
    assert.equal(vnode.props.type, 'button')
  })
}

test('canvas routes all three actions to its existing shopping cart instance', () => {
  const calls = []
  const context = {
    packageModalRef: { value: { openConvertModal: () => calls.push('convert'), openRechargeModal: () => calls.push('recharge') } },
    openPackageModal: () => calls.push('packages')
  }
  runInNewContext(`${functionSource(canvas, 'openAccountAction')}; openAccountAction('convert'); openAccountAction('recharge'); openAccountAction('packages')`, context)
  assert.deepEqual(calls, ['convert', 'recharge', 'packages'])
})

for (const [name, shown, resetFields] of [
  ['openConvertModal', 'showConvertModal', { convertAmount: '', convertError: '', convertSuccess: '' }],
  ['openRechargeModal', 'showRechargeModal', { rechargeAmount: null, customAmount: '', rechargeError: '', selectedRechargeCard: null }]
]) {
  test(`${name} refreshes account data on direct entry and resets previous input on reopening`, async () => {
    let loads = 0
    const context = {
      props: { visible: false }, [shown]: { value: false },
      ...Object.fromEntries(Object.keys(resetFields).map(key => [key, { value: 'previous input' }])),
      loadPackages: async () => { loads++ }, rechargeCards: { value: [] },
      apiRequest: async () => ({ recharge_cards: [{ id: 1, amount: 1000 }] })
    }
    const open = runInNewContext(`${functionSource(modal, name)}; ${name}`, context)
    await open()
    assert.equal(loads, 1)
    assert.equal(context[shown].value, true)
    for (const [key, value] of Object.entries(resetFields)) assert.equal(context[key].value, value)
    context.props.visible = true
    await open()
    assert.equal(loads, 1, 'the shopping cart already has current account data')
  })
}

test('a direct modal stays visible without rendering the shopping cart underneath', () => {
  const overlay = findElement(modal, node => node.props.some(prop => prop.name === 'class' && prop.value?.content === 'package-modal-overlay'))
  const condition = overlay.props.find(prop => prop.name === 'if').exp.content
  assert.equal(runInNewContext(condition, { visible: false, showConvertModal: true, showRechargeModal: false }), true)
  assert.equal(runInNewContext(condition, { visible: false, showConvertModal: false, showRechargeModal: true }), true)
  assert.equal(runInNewContext(condition, { visible: false, showConvertModal: false, showRechargeModal: false }), false)
  const catalog = findElement(modal, node => node.props.some(prop => prop.name === 'class' && prop.value?.content === 'package-modal-container'))
  assert.equal(catalog.props.find(prop => prop.name === 'if')?.exp.content, 'visible')
})

const client = readFileSync(new URL('../../api/client.js', import.meta.url), 'utf8')
const requestSource = ['getHeaders', 'apiRequest'].map(name => functionSource(client, name)).join('\n')

for (const [source, entry, custom, amount, submit] of [
  [modal, 'openRechargeModal', 'customAmount', 'getRechargeAmountInCents', 'confirmRecharge'],
  [profile, 'openRechargePanel', 'rechargeCustomAmount', 'getFinalRechargeAmount', 'submitRecharge']
]) {
  test(entry + ' loads authenticated cards, distinguishes empty and error, and retries with the latest token', async () => {
    let token = 'first'
    let cards = [{ id: 7, amount: 500 }]
    const calls = []
    const context = {
      props: { visible: true }, showRechargeModal: {}, showRechargePanel: {}, rechargeAmount: {},
      [custom]: {}, rechargeError: {}, selectedRechargeCard: {}, rechargeCards: {},
      translateUi: key => key, getApiUrl: path => path, isLocalSeedRequest: () => false,
      getTenantHeaders: () => ({ 'X-Tenant-ID': 'default-tenant-001' }),
      localStorage: { getItem: key => key === 'token' ? token : null },
      fetch: async (url, { headers, method = 'GET' }) => {
        calls.push([method, url, headers['X-Tenant-ID'], headers.Authorization])
        if (!headers.Authorization) return Response.json({ error: 'unauthorized' }, { status: 401 })
        if (cards === null) return Response.json({ error: 'unavailable' }, { status: 503 })
        return Response.json({ recharge_cards: cards })
      }
    }
    const open = runInNewContext(requestSource + '\n' + functionSource(source, entry) + '; ' + entry, context)
    await open()
    assert.deepEqual(calls[0], ['GET', '/api/recharge-cards', 'default-tenant-001', 'Bearer first'])
    assert.deepEqual(context.rechargeCards.value, cards)
    token = null
    await open()
    assert.equal(calls[1][3], undefined)
    assert.equal(context.rechargeCards.value.length, 0)
    assert.match(context.rechargeError.value, /mc54d2d8aaf79 \(401\)/)
    token = 'renewed'
    cards = []
    await open()
    assert.equal(calls[2][3], 'Bearer renewed')
    assert.equal(context.rechargeError.value, '')
    assert.equal(context.rechargeCards.value.length, 0)
    cards = undefined
    await open()
    assert.match(context.rechargeError.value, /mc54d2d8aaf79/)
    cards = null
    await open()
    assert.match(context.rechargeError.value, /503/)
    cards = [{ id: 8, amount: 200 }]
    await open()
    assert.deepEqual(context.rechargeCards.value, cards)
    assert.equal(context.rechargeError.value, '')
    assert.equal(calls.length, 6)
  })

  test(entry + ' switches from a card to $1 custom Crypto checkout without a card ID or order', async () => {
    const method = { module: 'Bitcart', name: 'USDT · TRON (TRC20)', id: 'mock' }
    const controller = createCheckoutController({ api: { methods: async () => [method] } })
    const input = findElement(source, node => node.tag === 'input' && node.loc.source.includes('v-model="' + custom + '"'))
    const onInput = input.props.find(prop => prop.name === 'on' && prop.arg.content === 'input').exp.content
    const state = { selectedRechargeCard: { id: 7, amount: 500 }, rechargeAmount: 500 }
    runInNewContext(onInput, state)
    let payload
    const context = {
      selectedRechargeCard: { value: state.selectedRechargeCard }, rechargeAmount: { value: state.rechargeAmount },
      [custom]: { value: '1' }, rechargeLimits: { value: { minAmount: 1, maxAmount: 500 } },
      closeRechargeModal() {}, showRechargePanel: {}, openCheckout: value => { payload = value; return controller.open(value) }
    }
    await runInNewContext(functionSource(source, amount) + '\n' + functionSource(source, submit) + '; ' + submit + '()', context)
    assert.deepEqual({ ...payload }, { kind: 'recharge', amount: 100 })
    assert.deepEqual(paymentGroups(controller.state.methods, true).crypto, [method])
    assert.equal(controller.state.order, null)
    controller.close()
  })
}
