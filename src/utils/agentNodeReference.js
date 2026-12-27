import { stripHtmlToText } from './textNodeLlmMessages.js'

export function agentNodeReference({ type, nodeId, url, text }) {
  if (url && ['image', 'video', 'audio'].includes(type)) {
    if (typeof url !== 'string' || /^(asset|blob|data):/i.test(url)) return null
    return { type, nodeId, url }
  }
  const content = type === 'text' ? stripHtmlToText(text) : text?.trim()
  return content ? { type: 'text', nodeId, text: content } : null
}
