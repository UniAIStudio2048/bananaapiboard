import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { computed, ref } from 'vue'

const source = readFileSync(new URL('./SkillsPanel.vue', import.meta.url), 'utf8')
const script = source.split('<script setup>')[1].split('</script>')[0]
  .replace(/^import .*$/gm, '').replaceAll('import.meta.env.VITE_FRAMETANGO', "'1'")

function panel(api) {
  return runInNewContext(script + '\n;({ loadSkills, loading, error, activeKey, markdownPreview, agentInstallPrompt, packagePayload })', {
    computed, ref, onMounted() {}, defineEmits() {}, translateUi: name => name,
    window: { location: { origin: 'https://frametango.com' } }, navigator: {}, ...api
  })
}

const key = { id: 'example', status: 'active' }
const pkg = { key, markdown: 'example', package: { files: { 'SKILL.md': 'example' } } }

test('first load waits for keys, ignores overlapping refresh and uses only the package to provision', async () => {
  const calls = []
  const p = panel({
    async getSkillKeys() { calls.push('list'); return { keys: [] } },
    async getSkillPackage() { calls.push('package'); return pkg },
    async createSkillKey() { calls.push('create') }
  })
  const pending = p.loadSkills()
  assert.deepEqual(calls, ['list'])
  await Promise.all([pending, p.loadSkills()])
  assert.deepEqual(calls, ['list', 'package'])
  assert.equal(p.activeKey.value.id, key.id)
  assert.equal(p.markdownPreview.value, pkg.markdown)
  assert.equal(p.error.value, '')
})

test('failed list never requests a package and retry recovers', async () => {
  let count = 0
  let fail = true
  const p = panel({
    async getSkillKeys() { if (fail) throw Error('list failed'); return { keys: [key] } },
    async getSkillPackage() { count++; return pkg }
  })
  await p.loadSkills()
  assert.equal(count, 0)
  assert.equal(p.error.value, 'list failed')
  assert.equal(p.agentInstallPrompt.value, '')
  fail = false
  await p.loadSkills()
  assert.equal(p.markdownPreview.value, pkg.markdown)
  assert.equal(p.error.value, '')
})

test('failed or malformed package clears stale downloads and loading without dropping listed key', async () => {
  let response = async () => pkg
  const p = panel({ getSkillKeys: async () => ({ keys: [key] }), getSkillPackage: () => response() })
  await p.loadSkills()
  for (response of [async () => { throw Error('package denied') }, async () => ({})]) {
    await p.loadSkills()
    assert.ok(p.error.value)
    assert.equal(p.activeKey.value.id, key.id)
    assert.equal(p.loading.value, false)
    assert.equal(p.packagePayload.value, null)
    assert.doesNotMatch(p.markdownPreview.value, /m81ca0a483f3e|example/)
  }
})
