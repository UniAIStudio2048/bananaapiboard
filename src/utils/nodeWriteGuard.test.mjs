import assert from 'node:assert/strict'
import test from 'node:test'
import { captureNodeWrite } from './nodeWriteGuard.js'

test('异步初始化只允许更新原画布的原节点，切图、重建、修改来源后放弃旧响应', () => {
  const item = { id: 'a', data: { assetId: 1 } }
  const store = { activeTabId: 'one', nodes: [item] }
  const current = captureNodeWrite(store, 'a', d => d.assetId)
  assert.equal(current(), item.data)
  store.activeTabId = 'two'
  assert.equal(current(), null)
  store.activeTabId = 'one'
  store.nodes = [{ ...item }]
  assert.equal(current(), null)
  store.nodes = [item]
  item.data = { assetId: 2 }
  assert.equal(current(), null)
  store.nodes = []
  assert.equal(captureNodeWrite(store, 'a', d => d.assetId)(), null)
})
