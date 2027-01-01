// Text nodes store contenteditable markup. Decode entities only after removing
// formatting so pasted literal tags remain text, including when reopened.
export function editorPlainText(value) {
  if (!value) return ''
  return String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/(<(?:div|p)\b[^>]*>)<br\s*\/?>(?=<\/(?:div|p)>)/gi, '$1')
    .replace(/^<(?:p|div|li|h[1-6])\b[^>]*>|<\/(?:p|div|li|h[1-6])>$/gi, '')
    .replace(/<\/(?:p|div|li|h[1-6])>(?=<(?:p|div|li|h[1-6])\b)/gi, '')
    .replace(/<\/?(?:p|div|li|h[1-6])\b[^>]*>|<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
}

export function escapeEditorText(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function upstreamTextReferences(store, targetId) {
  const items = []
  for (const edge of store.edgesByTarget.get(targetId) || []) {
    const node = store.nodesById.get(edge.source)
    if (node?.type !== 'text' && node?.type !== 'text-input') continue
    const data = node.data
    items.push({ edgeId: edge.id, text: editorPlainText(data?.llmResponse || data?.output?.content || data?.text) })
  }
  return items
}
