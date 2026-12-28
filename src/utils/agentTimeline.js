function merge(rows, key, data) {
  const existing = rows.find(item => item[key] === data[key])
  if (!existing) rows.push(data)
  else if (!existing.version || data.version > existing.version) Object.assign(existing, data)
}

export function timeline(id, snapshot = {}) {
  const state = { id, cursor: 0, runs: [], slots: [], cards: [], messages: [], activeRunId: null, stream: {}, ...snapshot }
  for (const event of snapshot.events || []) render(state, event)
  return state
}

function render(state, { type, data, run_id: runId }) {
  const run = state.runs.find(row => row.id === runId)
  if (type === 'message.created') {
    merge(state.messages, 'id', { ...data, run_id: runId })
    if (data.role === 'assistant') delete state.stream[runId]
  } else if (type === 'message.delta') {
    if (state.stream[runId]?.round !== data.round) state.stream[runId] = { round: data.round, text: '' }
    state.stream[runId].text += data.text
  } else if (type.startsWith('interaction.')) {
    merge(state.cards, 'id', { ...data, run_id: runId })
    if (run) run.status = data.status === 'waiting' ? 'waiting_input' : 'queued'
  } else if (type === 'slot.updated') merge(state.slots, 'operationId', { ...data, run_id: runId })
  else if (type === 'run.queued') merge(state.runs, 'id', { id: runId, status: 'queued', promptLookup: data.promptLookup })
  else if (run) {
    if (type === 'tool.started') run.tool = data.name
    if (type === 'tool.completed') run.tool = null
    if (type === 'run.settled') run.amount = data.amount
    if (type === 'run.paused') run.error = data.code
    if (type === 'run.resumed') run.error = null
    if (type === 'run.promoted') state.activeRunId = runId
    if (type === 'run.started') {
      state.activeRunId = runId
      run.status = 'running'
    }
    if (['run.waiting_tools','run.paused','run.pausing','run.resumed'].includes(type)) run.status = data.status || type.slice(4)
    if (['run.completed','run.failed','run.cancelled'].includes(type)) {
      if (type === 'run.cancelled' && run.status === 'queued' && state.activeRunId !== runId) run.discarded = true
      run.status = type.slice(4)
      run.error = data.code
      if (state.activeRunId === runId) state.activeRunId = null
      delete state.stream[runId]
      for (const card of state.cards.filter(c => c.run_id === runId && c.status === 'waiting')) card.status = 'cancelled'
    }
  }
}

export function applyEvent(state, event) {
  if (event.conversation_id !== state.id || event.seq <= state.cursor) return false
  if (event.seq !== state.cursor + 1) throw new Error('cursor_gap')
  render(state, event)
  state.cursor = event.seq
  return true
}
