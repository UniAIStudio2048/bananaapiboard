import { agentMessageParts } from './agentMessageParts.js'

function userMessage(message, slots) {
  const parts = agentMessageParts(message, slots)
  return { ...message, chips: parts.filter(p => p.appended), parts: parts.filter(p => !p.appended) }
}

export function agentTurns(state, readOnly = false) {
  // 旧会话没有 run_id，按消息顺序展示，避免把多轮问题堆在全部回复之前。
  const currentId = state.activeRunId || state.runs.find(r => r.status === 'queued')?.id
  const turns = readOnly
    ? state.messages.map(m => ({ key: m.id, run: {}, messages: [m] }))
    : state.runs.filter(run => !run.discarded).map(run => ({ key: run.id, run, messages: state.messages.filter(m => m.run_id === run.id) }))
  return turns.map(({ key, run, messages }) => ({
    key, run, queued: run.status === 'queued' && run.id !== currentId,
    users: messages.filter(m => m.role === 'user').map(m => userMessage(m, state.slots)),
    replies: messages.filter(m => m.role === 'assistant'),
    slots: state.slots.filter(s => s.run_id === run.id),
    cards: state.cards.filter(c => c.run_id === run.id)
  }))
}

export function runNotice(run, slots) {
  if (run.error === 'model_revision_unavailable') return '模型配置已变更，请恢复原配置后继续'
  if (run.error === 'cost_limit') return '超出本轮预算，未提交本次请求'
  if (run.status !== 'failed') return ''
  return slots.some(slot => slot.status === 'completed' && slot.outputs?.length)
    ? '结果已生成，助手回复中断' : '本次对话未完成'
}
