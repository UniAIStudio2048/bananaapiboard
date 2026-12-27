import { stripHtmlToText } from './textNodeLlmMessages.js'

export function upstreamTextReferences(store, targetId) {
  const items = []
  for (const edge of store.edgesByTarget.get(targetId) || []) {
    const node = store.nodesById.get(edge.source)
    if (node?.type !== 'text' && node?.type !== 'text-input') continue
    const data = node.data
    items.push({ edgeId: edge.id, text: stripHtmlToText(data?.llmResponse || data?.output?.content || data?.text) })
  }
  return items
}
