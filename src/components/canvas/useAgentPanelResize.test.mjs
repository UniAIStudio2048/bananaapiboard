import test from 'node:test'
import assert from 'node:assert/strict'
import { ref } from 'vue'
import { useAgentPanelResize } from './useAgentPanelResize.js'

test('左边拖动可连续调整，松手后停在原处，向两边拖动均受限', () => {
  const { panelWidth, startResize, resize } = useAgentPanelResize(ref(1358))
  let captured
  const currentTarget = {
    setPointerCapture(id) { captured = id },
    hasPointerCapture(id) { return id === captured }
  }
  const pointer = { currentTarget, button: 0, pointerId: 1, isPrimary: true, clientX: 945 }
  assert.equal(panelWidth.value, 416)
  startResize(pointer)
  resize({ ...pointer, clientX: 712 })
  assert.equal(panelWidth.value, 649)
  resize({ ...pointer, pointerId: 2, clientX: 500 })
  assert.equal(panelWidth.value, 649)
  captured = undefined
  resize({ ...pointer, clientX: 300 })
  assert.equal(panelWidth.value, 649)
  startResize({ ...pointer, clientX: 712 })
  resize({ ...pointer, clientX: 10 })
  assert.equal(panelWidth.value, 905)
  resize({ ...pointer, clientX: 1300 })
  assert.equal(panelWidth.value, 360)
})

test('键盘与拖动共用边界，窗口缩小时限制宽度，放大后恢复选择', () => {
  const viewport = ref(1200)
  const { panelWidth, setWidth } = useAgentPanelResize(viewport)
  setWidth(748)
  viewport.value = 900
  assert.equal(panelWidth.value, 600)
  viewport.value = 320
  assert.equal(panelWidth.value, 320)
  viewport.value = 1200
  assert.equal(panelWidth.value, 748)
  setWidth(1300)
  assert.equal(panelWidth.value, 800)
  viewport.value = 1800
  assert.equal(panelWidth.value, 800)
})
