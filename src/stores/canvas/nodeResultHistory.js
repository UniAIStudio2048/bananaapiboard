import { downstreamMediaPatch } from './mediaUploadCommit.js'

const kinds = {
  text: ['text-input', 'text'],
  image: ['image-input', 'image', 'image-gen', 'text-to-image', 'image-to-image', 'grid-preview'],
  video: ['video-input', 'video', 'video-gen', 'text-to-video', 'image-to-video'],
  audio: ['audio-input', 'audio']
}

const metadata = {
  image: ['imageWidth', 'imageHeight', 'isTransparent'],
  video: ['videoWidth', 'videoHeight', 'videoDuration', 'duration', 'thumbnailUrl', 'thumbnail_url', 'coverUrl', 'cover_url'],
  audio: ['duration', 'audioDuration', 'voiceId', 'speechResult', 'runninghubMusicResults', 'audioProvider', 'audioCapability', 'audioModel'],
  text: []
}

function persistent(url) {
  return typeof url === 'string' && /^(https?:\/\/|\/)/i.test(url)
}

export function currentResult(node) {
  const data = node.data || {}
  const type = Object.keys(kinds).find(key => kinds[key].includes(node.type))
  if (!type || data.isUploading || ['processing', 'streaming', 'queued', 'error', 'failed'].includes(data.status)) return null
  const output = data.output || {}
  if (type === 'text') {
    const content = data.llmResponse || output.content
    return typeof content === 'string' && content.trim() ? { type, content } : null
  }
  if (type === 'image') {
    const sources = data.nodeRole === 'source' && data.sourceImages?.length ? data.sourceImages : output.urls
    const urls = sources?.length ? sources : [output.url || data.sourceImages?.[0]]
    return Array.isArray(urls) && urls.every(persistent) ? { type, urls: [...urls], url: urls[0] } : null
  }
  const url = type === 'audio' ? data.audioUrl || output.url || data.audioData : output.url || data.sourceVideo
  return persistent(url) ? { ...output, type, url } : null
}

export function sameResult(a, b) {
  if (!a || !b || a.type !== b.type) return false
  if (a.type === 'text') return a.content === b.content
  if (a.type === 'image') return a.urls.length === b.urls.length && a.urls.every((url, i) => url === b.urls[i])
  return a.url === b.url
}

function snapshot(data, output, createdAt) {
  const fields = {}
  for (const key of metadata[output.type]) fields[key] = data[key] ?? null
  return { output, fields, createdAt }
}

export function getResultVersions(node) {
  const history = node.data?.nodeResultHistory
  const versions = history?.nodeId === node.id ? history.versions : []
  const output = currentResult(node)
  if (!output || versions.some(version => sameResult(version.output, output))) return versions
  return [snapshot(node.data, output, null), ...versions].slice(0, 10)
}

export function withResultHistory(node, patch) {
  if (!patch || patch.nodeResultHistory || !('output' in patch || 'llmResponse' in patch || 'audioUrl' in patch ||
    'sourceImages' in patch || 'sourceVideo' in patch || patch.status === 'processing')) return patch

  let versions = getResultVersions(node)
  const data = { ...node.data, ...patch }
  const output = currentResult({ ...node, data })
  if (output && !sameResult(output, currentResult(node)) && !versions.some(v => sameResult(v.output, output))) {
    versions = [snapshot(data, output, Date.now()), ...versions].slice(0, 10)
  }
  if (!versions.length || versions === node.data?.nodeResultHistory?.versions) return patch
  return { ...patch, nodeResultHistory: { nodeId: node.id, versions } }
}

export function restoreResult(version, data = {}) {
  const { output, fields } = version
  const patch = { ...fields, output, status: 'success', error: null, progress: null, taskId: null, soraTaskId: null }
  if (output.type === 'text') patch.llmResponse = output.content
  if (output.type === 'image' && data.nodeRole === 'source') patch.sourceImages = output.urls
  if (output.type === 'audio') {
    patch.audioUrl = output.url
    patch.audioData = output.url
  }
  if (output.type === 'video') {
    patch.videoUrl = output.url
    if (data.nodeRole === 'source' || data.sourceVideo) patch.sourceVideo = output.url
    patch.seedanceDraft = false
    patch.videoEditDraft = null
  }
  return patch
}

function referencePatch(target, previous, next) {
  if (!previous || previous.type !== next.type || next.type === 'text') return null
  if (next.type !== 'image' || (previous.urls.length === 1 && next.urls.length === 1)) {
    return downstreamMediaPatch(target, next.type, previous.url, next.url)
  }

  // 批量图片按原槽位一次性替换，防止两张图片交换顺序时被连续替换成同一张。
  const patch = {}
  for (const field of ['imageOrder', 'referenceImages']) {
    const values = target.data[field]
    if (!Array.isArray(values) || !values.some(url => previous.urls.includes(url))) continue
    patch[field] = values.flatMap(url => {
      const index = previous.urls.indexOf(url)
      if (index < 0) return [url]
      return index === previous.urls.length - 1 ? next.urls.slice(index) : next.urls.slice(index, index + 1)
    })
  }
  return patch
}

export function switchNodeResult(store, source, version) {
  const original = source.data._mediaLoading && source.data._originalMedia
  const previous = currentResult(original ? { ...source, data: { ...source.data, ...original } } : source)
  const patch = restoreResult(version, source.data)
  if (original) {
    patch._mediaLoading = false
    patch._originalMedia = null
    if (original.sourceImages) patch.sourceImages ??= original.sourceImages
  }
  store.updateNodeData(source.id, patch, { skipStoryboardBindingSync: true })
  for (const edge of store.edges.filter(edge => edge.source === source.id)) {
    const target = store.nodes.find(node => node.id === edge.target)
    if (!target) continue
    if (target.type !== 'storyboard') {
      const references = referencePatch(target, previous, version.output)
      if (references && Object.keys(references).length) {
        store.updateNodeData(target.id, references, { skipStoryboardBindingSync: true })
      }
      // 多路输入时保留其他来源的继承内容，例如同时连接的文本提示词。
      if (target.data.inheritedFrom && target.data.inheritedFrom !== source.id &&
          store.edges.some(item => item.target === target.id && item.source === target.data.inheritedFrom)) continue
    }
    store.propagateData(source.id, edge.target, edge.targetHandle)
  }
}
