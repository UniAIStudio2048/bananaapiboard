import { orderReferenceImages } from './promptMediaBindings.js'
import { stripHtmlToText } from './textNodeLlmMessages.js'

const labels = { text: '文本', image: '图片', video: '视频', audio: '音频' }

function editorPrompt({ type, data }) {
  if (type.startsWith('audio')) return data.musicPrompt ?? ''
  if (type === 'text' || type === 'text-input') return data.llmInputText ?? data.prompt ?? ''
  return data.prompt ?? ''
}

export function applyAgentPrompt(canvas, workflowId, patch) {
  const { nodeId, field, before, prompt, version } = patch
  const node = canvas?.nodesById.get(nodeId)
  if (workflowId !== patch.workflowId || !node?.data || node.version > version ||
      editorPrompt(node) !== before) return
  if (node.data.__collabDirty) {
    // 仅回显服务端已保存的字段，保留其他本地变更及其待同步标记。
    node.data = { ...node.data, [field]: prompt }
    return
  }
  canvas.applyIncrementalNode({ id: nodeId, data: { [field]: prompt }, version }, { remote: true })
}

function nodeDetail({ id, type, data }) {
  const prompt = editorPrompt({ type, data })
  const text = stripHtmlToText(data.llmResponse || (type.startsWith('text') && data.output?.content) || data.text)
  return { nodeId: id, type, title: data.title || data.label, prompt, text: text || undefined }
}

// 只看本次引用的直接输入。图片编号沿用节点编辑器内的顺序，地址仅用来排序。
function nodeInputs(node, canvas) {
  const inputs = []
  const images = []
  for (const { source } of canvas.edgesByTarget.get(node.id) || []) {
    const upstream = canvas.nodesById.get(source)
    if (!upstream?.data) continue
    const detail = nodeDetail(upstream)
    const { nodeRole, sourceImages, output } = upstream.data
    const urls = nodeRole === 'source' && sourceImages?.length ? sourceImages
      : output?.urls?.length ? output.urls : output?.url ? [output.url] : sourceImages
    if (upstream.type.startsWith('image') && Array.isArray(urls) && urls.length) {
      urls.forEach((url, imageIndex) => images.push({ url, imageIndex, detail }))
    } else inputs.push(detail)
  }
  const ordered = orderReferenceImages(images.map(item => item.url), node.data)
  ordered.forEach((url, i) => {
    const [{ detail, imageIndex }] = images.splice(images.findIndex(item => item.url === url), 1)
    inputs.push({ ...detail, imageIndex, label: '@图片' + (i + 1) })
  })
  return inputs
}

export function agentDraft(text, refs, canvas) {
  const attachments = []
  const excerpts = []
  const nodeContext = []
  const cards = refs.map(item => {
    const { type, id, nodeId } = item
    // Agent 按媒体附件在请求中的顺序编号，文本随正文发送。
    const index = (type === 'text' ? excerpts : attachments).length + 1
    const label = '@' + labels[type] + index
    const node = nodeId && canvas?.nodesById.get(nodeId)
    let content = item.content
    if (node?.data) {
      const detail = nodeDetail(node)
      if (type === 'text' && /^(image|video|audio|text-to-)/.test(node.type)) content = detail.prompt ?? content
      if (type === 'text' && /^(text|text-input)$/.test(node.type)) content = detail.text ?? content
      nodeContext.push({ ...detail, label, inputs: nodeInputs(node, canvas) })
    }
    if (type === 'text') excerpts.push(label + '\n' + content)
    else attachments.push({ id, type, ...(nodeId && { nodeId }) })
    return { ...item, index, label }
  })
  const selection = canvas?.selectedNodeIds
  const selectedNodeId = selection?.length ? (selection.length === 1 ? selection[0] : null) : canvas?.selectedNodeId
  const useSelection = !refs.length && selectedNodeId && /提示[词詞]|prompt|写回.*节点/i.test(text)
  return { cards, payload: {
    text: [text, ...excerpts].filter(Boolean).join('\n\n'),
    attachments,
    ...(nodeContext.length && { nodeContext }),
    ...(useSelection && { selectedNodeId }),
    sourceNodeId: attachments.find(a => a.nodeId)?.nodeId
  } }
}
