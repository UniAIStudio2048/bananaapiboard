const labels = { text: '文本', image: '图片', video: '视频', audio: '音频' }

export function agentDraft(text, refs) {
  const attachments = []
  const excerpts = []
  const cards = refs.map(item => {
    const { type, id, nodeId } = item
    // Agent 按媒体附件在请求中的顺序编号，文本随正文发送。
    const index = (type === 'text' ? excerpts : attachments).length + 1
    const label = '@' + labels[type] + index
    if (type === 'text') excerpts.push(label + '\n' + item.content)
    else attachments.push({ id, type, ...(nodeId && { nodeId }) })
    return { ...item, index, label }
  })
  return { cards, payload: {
    text: [text, ...excerpts].filter(Boolean).join('\n\n'),
    attachments,
    sourceNodeId: attachments.find(a => a.nodeId)?.nodeId
  } }
}
