import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { agentDraft } from '../utils/agentDraft.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const view = read('./Canvas.vue')
const panel = read('../components/canvas/AgentRuntimePanel.vue')
const prepareSource = view.slice(view.indexOf('async function prepareAgentCanvas('), view.indexOf('async function syncAgentSlot('))
const sendSource = panel.slice(panel.indexOf('function send(retrySlot)'), panel.indexOf('function control(run, type)'))

function fixture(mode, acquired, result = { ok: true }) {
  const calls = []
  const tab = { id: 'tab', workflowId: 'wf' }
  const canvas = { getCurrentTab: () => tab, edgesByTarget: new Map(), nodesById: new Map([
    ['pic', { id: 'pic', type: 'image', data: { prompt: '窗边的蓝色短发少女' } }]
  ]) }
  const prepareCanvas = new Function('canvasStore', 'canvasEditLease', 'collaborationWriter', 'saveCurrentWorkflowSession', 'autoSaveWorkflow',
    prepareSource + '\nreturn prepareAgentCanvas')(canvas, {
    getState: () => ({ mode }), acquire: async () => { calls.push('acquire'); return { mode: acquired } }
  }, { flush: async () => { calls.push('flush'); return result }, hasUnconfirmedWrites: () => !!tab.pending },
  () => calls.push('save'), async () => { calls.push('autosave'); return tab.save?.() })
  return { calls, prepareCanvas, canvas }
}

test('个人画布增量冲突后先完成保存再提交，未确认、团队或切换画布时不越权写回', async () => {
  for (const mode of ['saved', 'failed', 'pending', 'team', 'switched']) {
    const editor = fixture('editor', null, { ok: false, paused: true, pending: false })
    const tab = editor.canvas.getCurrentTab()
    tab.workflowSpaceType = mode === 'team' ? 'team' : 'personal'
    tab.hasChanges = true
    tab.pending = mode === 'pending'
    tab.save = () => {
      if (mode === 'switched') tab.workflowId = 'another'
      return mode !== 'failed'
    }
    if (mode === 'switched') await assert.rejects(editor.prepareCanvas(), /画布已切换/)
    else if (mode === 'saved') assert.equal(await editor.prepareCanvas(), 'wf')
    else assert.deepEqual(await editor.prepareCanvas(), { workflowId: 'wf', readOnly: true })
    assert.equal(editor.calls.includes('autosave'), !['team', 'pending'].includes(mode))
  }
})

test('他处编辑时仍可提交带图片和节点提示词的提问，不抢占或同步画布', async () => {
  const props = fixture('readonly')
  const ref = value => ({ value })
  const env = {
    props, agentDraft, active: ref(null), question: ref(false), readOnly: ref(false),
    context: ref({ tab_id: 'tab', workflow_id: 'wf' }), scopeKey: ref('tab/wf'), state: ref({ id: 'chat' }),
    selected: ref('chat'), text: ref('提示词框中写着什么'), refs: ref([{ id: 'asset', type: 'image', nodeId: 'pic' }]),
    skill: ref(null), mediaModels: ref({}), action: fn => fn(), nextTick: async () => {},
    request: async (path, body) => {
      if (path === 'runtime') return { writeCanvas: true }
      props.calls.push(path)
      assert.equal(body.text, '提示词框中写着什么')
      assert.equal(body.nodeContext[0].prompt, '窗边的蓝色短发少女')
      assert.equal(body.attachments[0].nodeId, 'pic')
    }
  }
  props.available = true
  await new Function(...Object.keys(env), 'let preparingTab;\n' + sendSource + '\nreturn send()')(...Object.values(env))
  assert.deepEqual(props.calls, ['conversations/chat/runs'])
})

test('首次获取返回只读可继续提问，编辑端仍先同步，异常状态不静默放行', async () => {
  const viewer = fixture('pending', 'readonly')
  assert.equal(await viewer.prepareCanvas(), 'wf')
  assert.deepEqual(viewer.calls, ['acquire'])
  const editor = fixture('editor')
  assert.equal(await editor.prepareCanvas(), 'wf')
  assert.deepEqual(editor.calls, ['flush', 'save'])
  const stale = fixture('editor')
  stale.canvas.getCurrentTab().collabStale = true
  assert.equal(await stale.prepareCanvas(), 'wf')
  for (const result of [{ offline: true }, { paused: true }, { ok: false }, { pending: true }]) {
    assert.deepEqual(await fixture('editor', null, result).prepareCanvas(), { workflowId: 'wf', readOnly: true })
  }
  await assert.rejects(fixture('unknown', 'unknown').prepareCanvas(), /编辑权/)
})
