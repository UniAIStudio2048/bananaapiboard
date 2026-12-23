// 统一使用画布主选状态，避免媒体更新、断线或 Vue Flow 瞬时选中变化卸载输入框。
export function canShowMediaPrompt({ id, data }, store) {
  return store.selectedNodeId === id && store.selectedNodeIds.length <= 1 && !data.readonly
}
