import test from 'node:test'
import assert from 'node:assert/strict'
import { applyEvent, timeline } from './agentTimeline.js'

test('A04 同会话重连、跨画布、重复事件、游标缺口', () => {
  const state = timeline('A', { cursor: 2 })
  const add = { conversation_id: 'A', run_id: 'r', seq: 3, type: 'message.delta', data: { text: '蓝色', round: 1 } }
  assert.equal(applyEvent(state, { ...add, conversation_id: 'B' }), false)
  applyEvent(state, add)
  applyEvent(state, add)
  assert.equal(state.stream.r.text, '蓝色')
  assert.throws(() => applyEvent(state, { ...add, seq: 5 }), /cursor_gap/)
})

test('A06 更旧槽位、交互卡重复投递不会覆盖最新结果', () => {
  const state = timeline('A', { cursor: 6, slots: [{ operationId: 'k', version: 3, status: 'completed' }] })
  const add = (type, data) => applyEvent(state, { conversation_id: 'A', run_id: 'run', seq: state.cursor + 1, type, data })
  add('slot.updated', { operationId: 'k', version: 1, status: 'processing' })
  add('interaction.required', { id: '1', question: {}, version: 1 })
  add('interaction.answered', { id: '1', version: 2, status: 'answered' })
  add('interaction.required', { id: '1', version: 1 })
  assert.equal(state.slots[0].status, 'completed')
  assert.equal(state.cards[0].status, 'answered')
  assert.deepEqual(state.cards[0].question, {})
})

test('模型变更暂停显示原因，恢复后清除', () => {
  const state = timeline('A', { runs: [{ id: 'r' }] })
  const send = (type, data) => applyEvent(state, { conversation_id: 'A', run_id: 'r', seq: state.cursor + 1, type, data })
  send('run.paused', { code: 'model_revision_unavailable' })
  assert.equal(state.runs[0].error, 'model_revision_unavailable')
  send('run.resumed', { status: 'queued' })
  assert.equal(state.runs[0].error, null)
})
