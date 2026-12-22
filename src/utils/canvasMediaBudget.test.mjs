import test from 'node:test'
import assert from 'node:assert/strict'
import { enqueueCanvasImage, canvasDisplayUrl, canUseOverview } from './canvasMediaBudget.js'

test('只为指定域名的未签名静态图设置缩放档位，不嵌套处理参数', () => {
  const host = 'files.bananahub.cc'
  const raw = 'https://' + host + '/canvas/item.png'
  const small = canvasDisplayUrl(raw, 96, host)
  assert.match(small, /image\/width=96,.*\/canvas\/item.png$/)
  assert.equal(canvasDisplayUrl(small, 384, host), canvasDisplayUrl(raw, 384, host))
  for (const url of [raw + '?token=a', raw.replace(host, 'other.test'), raw + '.mp4', raw + '.gif', 'blob:test']) {
    assert.equal(canvasDisplayUrl(url, 96, host), url)
  }
  assert.equal(canvasDisplayUrl(raw, 96, ''), raw)
})
test('活动任务和交互中的节点保留完整组件', () => {
  const node = { type: 'image-input', data: { sourceImages: ['x'] } }
  assert.ok(canUseOverview(node))
  for (const key of ['selected', 'dragging', 'resizing']) assert.ok(!canUseOverview({ ...node, [key]: true }))
  assert.ok(!canUseOverview({ ...node, data: { status: 'processing' } }))
  assert.ok(!canUseOverview({ ...node, type: 'text-input' }))
})
test('最多同时解码四张，取消等待任务、取消运行任务和重复释放不破坏限流', async () => {
  const started = []
  const release = Array.from({ length: 8 }, (_, i) => enqueueCanvasImage(() => started.push(i)))
  assert.deepEqual(started, [0,1,2,3])
  release[4]()
  release[0]()
  release[0]()
  await Promise.resolve()
  assert.deepEqual(started, [0,1,2,3,5])
  release.forEach(stop => stop())
  await Promise.resolve()
  assert.deepEqual(started, [0,1,2,3,5], '整批卸载时不启动下一个请求')
})
