import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

function simulate(status, tasks) {
  const props = { id: 'n', data: { taskId: 't', taskType: 'video', status, output: { url: 'result.mp4' }, processingStartedAt: 10 } }
  const polls = []
  const canvasStore = {
    nodes: [props], activeTabId: 'tab',
    updateNodeData: (_, patch) => Object.assign(props.data, patch)
  }
  const context = {
    props, canvasStore, getTasksByNodeId: () => tasks,
    ensureTaskPolling: task => polls.push(task.taskId), translateUi: key => key
  }
  for (const [file, name] of [['./VideoNode.vue', 'checkAndRestoreBackgroundTasks'], ['../../../views/Canvas.vue', 'updateNodeFromTask']]) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8')
    const start = source.indexOf('function ' + name + '(')
    vm.runInNewContext(source.slice(start, source.indexOf('\n}', start) + 2), context)
  }
  return { data: props.data, polls, restore: context.checkAndRestoreBackgroundTasks, update: context.updateNodeFromTask }
}

const pending = { nodeId: 'n', type: 'video', taskId: 't', status: 'processing', progress: 20 }

test('remount cannot reopen a server-completed video from pending cache', () => {
  const h = simulate('success', [pending])
  h.restore()
  assert.equal(h.data.status, 'success')
})

test('late progress cannot reopen the same completed video', () => {
  const h = simulate('success', [])
  h.update(pending)
  assert.equal(h.data.status, 'success')
})

test('late-mounted processing video rechecks its task even with a URL and no local task', () => {
  const h = simulate('processing', [])
  h.restore()
  assert.deepEqual(h.polls, ['t'])
  assert.equal(h.data.status, 'processing')
})
