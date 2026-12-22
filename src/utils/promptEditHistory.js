const MAX_STEPS = 50
const GROUP_MS = 800

export function createPromptEditHistory() {
  const past = []
  const future = []
  let group

  function record(before, text, type, now = Date.now()) {
    if (before.text === text) return
    const delta = text.length - before.text.length
    const typing = type === 'insertText' && delta > 0
    const deleting = (type === 'deleteContentBackward' || type === 'deleteContentForward') && delta === -1
    const mergeable = before.start === before.end && (typing || deleting)
    const merge = mergeable && group?.type === type &&
      group.cursor === before.start && now - group.time <= GROUP_MS

    if (!merge) {
      past.push(before)
      if (past.length > MAX_STEPS) past.shift()
    }
    future.length = 0
    group = mergeable ? {
      type, time: now,
      cursor: type === 'deleteContentForward' ? before.start : before.start + delta
    } : null
  }

  function move(from, to, current) {
    group = null
    if (!from.length) return
    to.push(current)
    return from.pop()
  }

  return {
    record,
    undo: current => move(past, future, current),
    redo: current => move(future, past, current)
  }
}
