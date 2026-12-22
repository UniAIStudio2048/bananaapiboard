import test from 'node:test'
import assert from 'node:assert/strict'
import { createPromptEditHistory } from './promptEditHistory.js'

const state = (text, start = text.length, end = start) => ({ text, start, end })

test('每次粘贴独立撤回，恢复原选区、引用和滚动位置', () => {
  const h = createPromptEditHistory()
  const a = { ...state('看@图片1和@视频1', 1, 5), scrollTop: 90, bindings: { image: '图片1' } }
  const b = state('看第一行\n第二行和@视频1', 8)
  const c = state('看第一行\n第二行！和@视频1', 9)
  h.record(a, b.text, 'insertFromPaste')
  h.record(b, c.text, 'insertFromPaste')
  assert.deepEqual(h.undo(c), b)
  assert.deepEqual(h.undo(b), a)
  assert.equal(h.undo(a), undefined)
  assert.deepEqual(h.redo(a), b)
  assert.deepEqual(h.redo(b), c)
})

test('连续输入按时间、光标和编辑方向分段，粘贴与后续输入分开', () => {
  const h = createPromptEditHistory()
  const changes = [
    [state(''), 'A', 'insertFromPaste', 0],
    [state('A'), 'Ab', 'insertText', 100],
    [state('Ab'), 'Abc', 'insertText', 900],
    [state('Abc'), 'Abcd', 'insertText', 1701],
    [state('Abcd', 1), 'Axbcd', 'insertText', 1800],
    [state('Axbcd', 2), 'Abcd', 'deleteContentBackward', 1900],
    [state('Abcd', 1), 'bcd', 'deleteContentBackward', 2000],
    [state('bcd', 0), 'cd', 'deleteContentForward', 2100],
    [state('cd', 0), 'd', 'deleteContentForward', 2200]
  ]
  for (const edit of changes) h.record(...edit)
  let current = state('d', 0)
  for (const index of [7, 5, 4, 3, 1, 0]) {
    current = h.undo(current)
    assert.deepEqual(current, changes[index][0])
  }
  assert.equal(h.undo(current), undefined)
})

test('中文上屏、换行、覆盖选区和引用独立成步，撤回后新编辑清空重做', () => {
  const h = createPromptEditHistory()
  const steps = [
    [state(''), '中文', 'composition'],
    [state('中文'), '中文输入', 'composition'],
    [state('中文输入'), '中文输入\n', 'insertLineBreak'],
    [state('中文输入\n'), '中文输入\n@图片1', 'mention'],
    [state('中文输入\n@图片1', 0, 4), '新\n@图片1', 'insertText'],
    [state('新\n@图片1', 1), '新a\n@图片1', 'insertText']
  ]
  for (const edit of steps) h.record(...edit)
  let current = state(steps.at(-1)[1])
  for (const [before] of steps.reverse()) {
    current = h.undo(current)
    assert.deepEqual(current, before)
  }
  h.record(current, '', 'insertText')
  assert.equal(h.redo(current).text, '中文')
  h.record(state('中文'), '新的', 'insertFromPaste')
  assert.equal(h.redo(state('新的')), undefined)
})

test('每个节点只保留最近 50 步，节点间没有共享历史', () => {
  const h = createPromptEditHistory()
  for (let i = 0; i < 55; i++) h.record(state(String(i)), String(i + 1), 'insertFromPaste')
  let current = state('55')
  assert.equal(createPromptEditHistory().undo(current), undefined)
  for (let i = 0; i < 50; i++) current = h.undo(current)
  assert.equal(current.text, '5')
  assert.equal(h.undo(current), undefined)
})
