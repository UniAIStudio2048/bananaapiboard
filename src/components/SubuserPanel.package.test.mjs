import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from '@vue/compiler-sfc'
import { computed, ref } from 'vue'

const { descriptor } = parse(readFileSync(new URL('./SubuserPanel.vue', import.meta.url), 'utf8'))
const source = descriptor.scriptSetup.content.replace(/^import .*$/gm, '')

function setup() {
  const writes = []
  const props = { async request(url, options) {
    if (options?.method) writes.push({ url, ...options.body })
    return { summary: { permanent_points: 5, package_points: 100, package_points_expires_at: Date.now() + 60000 } }
  } }
  const ui = new Function('ref', 'computed', 'onMounted', 'defineProps', 'translateUi', 'uiLanguage',
    source + '; return { load, open, submit, form, error }')(ref, computed, () => {}, () => props, key => key, ref('zh-CN'))
  return { ...ui, writes }
}

test('package selection for first and subsequent allocations never sends a user-defined cutoff', async () => {
  for (const mode of ['create', 'allocate']) {
    const ui = setup()
    await ui.load()
    await ui.open(mode, mode === 'allocate' ? { id: 'child' } : null)
    Object.assign(ui.form.value, { amount: 70, source_type: 'package', permanent: false, expires: '' })
    await ui.submit()
    assert.equal(ui.error.value, '')
    assert.equal(ui.writes[0].source_type, 'package')
    assert.equal(ui.writes[0].expires_at, undefined)
    assert.equal(ui.writes[0].amount, 70)
  }
})

test('a single source cannot be overdrawn or silently use another balance', async () => {
  const ui = setup()
  await ui.load()
  await ui.open('allocate', { id: 'child' })
  Object.assign(ui.form.value, { amount: 6, source_type: 'permanent' })
  await ui.submit()
  assert.equal(ui.writes.length, 0)
  assert.ok(ui.error.value)
  ui.form.value.amount = 5
  await ui.submit()
  assert.equal(ui.writes[0].source_type, 'permanent')
  assert.equal(ui.writes[0].expires_at, 0)
})
