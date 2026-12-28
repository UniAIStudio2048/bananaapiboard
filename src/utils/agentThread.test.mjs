import test from 'node:test'
import assert from 'node:assert/strict'
import { agentTurns, runNotice } from './agentThread.js'
import { timeline } from './agentTimeline.js'

test('引用仅在当前轮展示，未写进正文的素材单独排在前面，保留原始反馈对象', () => {
  const run = { id: 'a', status: 'completed' }
  const state = timeline('one', { runs: [run, { id: 'b' }], messages: [
    { run_id: 'a', role: 'user', text: '修改@图片2', attachments: [{ type: 'image', id: 'a', url: '/1', nodeId: 'source' }, { type: 'image', id: 'result:op:0' }] },
    { run_id: 'a', role: 'assistant', text: '**完成**' },
    { run_id: 'b', role: 'user', text: '@图片1' }
  ], slots: [{ run_id: 'a', type: 'image', operationId: 'op', outputs: ['/2'] }] })
  const [a, b] = agentTurns(state)
  assert.equal(a.run, run)
  assert.deepEqual(a.users[0].chips.map(p => p.media.url), ['/1'])
  assert.equal(a.users[0].chips[0].nodeId, 'source')
  assert.deepEqual(a.users[0].parts.map(p => p.text), ['修改', '@图片2'])
  assert.equal(a.users[0].parts[1].media.url, '/2')
  assert.equal(a.replies[0].text, '**完成**')
  assert.deepEqual(b.users[0].parts, [{ text: '@图片1' }])
  assert.equal(b.slots.length, 0)
})

test('只读历史按原对话顺序显示，失败说明保留已生成的结果', () => {
  const state = timeline(null, { messages: ['user', 'assistant', 'user', 'assistant'].map((role, id) => ({ id, role, text: String(id) })) })
  assert.deepEqual(agentTurns(state, true).flatMap(turn => [...turn.users, ...turn.replies].map(m => m.text)), ['0','1','2','3'])
  const failed = { status: 'failed', error: 'runtime_failed' }
  assert.equal(runNotice(failed, [{ status: 'completed', outputs: ['/image'] }]), '结果已生成，助手回复中断')
  assert.equal(runNotice(failed, []), '本次对话未完成')
  assert.equal(runNotice({ status: 'completed' }, []), '')
})
