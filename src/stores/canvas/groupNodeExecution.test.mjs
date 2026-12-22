import test from 'node:test'
import assert from 'node:assert/strict'
import { ref } from 'vue'
import { runGroupNode } from './groupNodeExecution.js'

function fixture(initial = 'completed') {
  const status = ref(initial)
  const stopped = ref(false)
  const run = execute => runGroupNode(execute, () => status.value, () => stopped.value, 80)
  return { status, stopped, run }
}

test('已有结果和未挂载的执行器都不能冒充本次执行成功', async () => {
  const { run } = fixture()
  assert.equal(await run(undefined), 'error')
  assert.equal(await run(() => {}), 'error')
  assert.equal(await run(async () => { throw Error('cancelled') }), 'error')
  assert.equal(await run(() => 'completed'), 'completed')
})
test('只有本次提交真正结束才允许下一层运行，支持同步和异步任务', async () => {
  const { run, status } = fixture()
  let ended = false
  const pending = run(() => { status.value = 'processing' }).then(s => { ended = true; return s })
  await Promise.resolve()
  assert.equal(ended, false)
  status.value = 'success'
  assert.equal(await pending, 'completed')
  assert.equal(await run(() => { status.value = 'processing'; status.value = 'success' }), 'completed')
  assert.equal(await run(() => { status.value = 'skipped' }), 'error')
})
test('切换画布、停止、移除或超时终止等待，已在执行的节点不重复提交', async () => {
  const { status, stopped, run } = fixture('idle')
  const a = run(() => { status.value = 'processing' })
  let calls = 0
  const b = run(() => { calls++ })
  assert.equal(calls, 0)
  stopped.value = true
  assert.equal(await a, 'aborted')
  assert.equal(await b, 'aborted')
  stopped.value = false
  status.value = 'idle'
  assert.equal(await run(() => { status.value = null }), 'error')
  status.value = 'idle'
  assert.equal(await run(() => { status.value = 'queued' }), 'timeout')
})
test('懒加载执行器到达才派发，停止后不派发，缺失有界退出', async () => {
  const { waitForGroupExecutor } = await import('./groupNodeExecution.js')
  const executor = ref(null)
  const cancelled = ref(false)
  const get = () => waitForGroupExecutor(() => executor.value, () => cancelled.value, 50)
  const waiting = get()
  const run = () => {}
  executor.value = run
  assert.equal(await waiting, run)
  executor.value = null
  assert.equal(await get(), null)
  const pending = get()
  cancelled.value = true
  assert.equal(await pending, null)
})
