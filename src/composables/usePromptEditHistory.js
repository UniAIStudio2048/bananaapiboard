import { nextTick, watch } from 'vue'
import { createPromptEditHistory } from '../utils/promptEditHistory.js'
import {
  applyPromptEditorTextInput, capturePromptEditorSelection,
  restorePromptEditorSelection, sanitizePromptEditorText
} from '../utils/promptMention.js'

// 输入框随 renderKey 重建，历史跟随节点实例。只记录提示词，不回退节点或连线。
export function usePromptEditHistory({ text, editor, renderKey, bindings, setBindings, closeMenu }) {
  let history = createPromptEditHistory()
  let pending
  let composing = false
  let restoring = false

  function snapshot(value = text.value) {
    const el = editor.value
    const selection = capturePromptEditorSelection(el) || { start: value.length, end: value.length }
    return {
      text: value, ...selection, bindings: bindings?.value,
      scrollTop: el.scrollTop, scrollLeft: el.scrollLeft
    }
  }

  function begin(type) {
    pending = { type, before: snapshot() }
  }

  // DOM 改动前捕获选区，Vue 更新前只提交一次。菜单插入引用等程序化编辑独立成步。
  watch(text, (value, previous) => {
    const edit = pending
    pending = null
    if (restoring) {
      restoring = false
      return
    }
    if (!editor.value) {
      history = createPromptEditHistory()
      return
    }
    history.record(edit?.before ?? snapshot(previous), value, edit?.type)
  })

  function apply(state) {
    closeMenu()
    text.value = state.text
    if (bindings && state.bindings !== bindings.value) setBindings(state.bindings)
    renderKey.value++
    nextTick(() => {
      const el = editor.value
      if (!el) return
      restorePromptEditorSelection(el, state.start, state.end)
      el.scrollTop = state.scrollTop
      el.scrollLeft = state.scrollLeft
    })
  }

  function navigate(event, redo) {
    event.preventDefault()
    event.stopImmediatePropagation()
    pending = null
    const current = snapshot()
    const state = redo ? history.redo(current) : history.undo(current)
    if (!state) return
    restoring = state.text !== current.text
    apply(state)
  }

  function paste(event) {
    event.preventDefault()
    const data = sanitizePromptEditorText(event.clipboardData?.getData('text/plain'))
    if (!data) return
    begin('insertFromPaste')
    const { before } = pending
    const next = applyPromptEditorTextInput({ text: before.text, selection: before, data })
    if (next.text === before.text) pending = null
    apply({ ...before, text: next.text, start: next.cursor, end: next.cursor })
  }

  function keydownCapture(event) {
    if (composing || event.isComposing) return
    const key = event.key.toLowerCase()
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      navigate(event, key === 'y' || event.shiftKey)
      return
    }
    // 节点可能自行处理换行和引用删除，浏览器不会再发送 beforeinput。
    if (key === 'enter' || key === 'backspace' || key === 'delete') begin('keyboard')
  }

  function beforeinputCapture(event) {
    if (composing || event.isComposing) return
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      navigate(event, event.inputType === 'historyRedo')
      return
    }
    begin(event.inputType)
  }

  return {
    paste, keydownCapture, beforeinputCapture,
    compositionstartCapture() {
      composing = true
      begin('composition')
    },
    compositionendCapture() { composing = false }
  }
}
