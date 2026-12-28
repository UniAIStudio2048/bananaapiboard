function referenceMedia(attachment, slots) {
  if (!attachment.id.startsWith('result:')) return attachment.url ? attachment : undefined
  const [, operationId, index] = attachment.id.split(':')
  const slot = slots.find(s => s.operationId === operationId && s.type === attachment.type)
  const url = slot?.outputs?.[index]
  if (url) return { type: attachment.type, url }
}

export function agentMessageParts({ text = '', attachments = [] }, slots) {
  if (!attachments?.length) return [{ text }]
  const labels = { image: '图片', video: '视频', audio: '音频' }
  const references = new Map(attachments.map((item, i) => {
    const label = '@' + labels[item.type] + (i + 1)
    return [label, { text: label, mention: true, nodeId: item.nodeId, media: referenceMedia(item, slots) }]
  }))
  const parts = []
  const used = new Set()
  let start = 0
  for (const match of text.matchAll(/@(?:图片|视频|音频)\d+/g)) {
    const tag = references.get(match[0])
    if (!tag) continue
    if (match.index > start) parts.push({ text: text.slice(start, match.index) })
    parts.push(tag)
    used.add(tag)
    start = match.index + tag.text.length
  }
  if (start < text.length) parts.push({ text: text.slice(start) })
  for (const tag of references.values()) if (!used.has(tag)) parts.push({ ...tag, appended: true })
  return parts
}
