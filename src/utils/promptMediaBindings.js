import { normalizeModelImageUrl } from './canvasModelMedia.js'

const MEDIA_TYPE_LABELS = {
  image: '图片',
  video: '视频',
  audio: '音频',
  text: '文本'
}

const ENGLISH_LABELS = { image: 'Image', video: 'Video', audio: 'Audio', text: 'Text' }
const LABEL_TYPE_MAP = {
  文本: 'text', text: 'text',
  图片: 'image', 圖片: 'image', image: 'image', picture: 'image',
  视频: 'video', 視頻: 'video', video: 'video',
  音频: 'audio', 音頻: 'audio', audio: 'audio'
}

// 引用语法独立于界面翻译。保留用户输入的语言，只更新编号。
export function mentionLabel(type, index, language) {
  const labels = language?.startsWith('zh') ? MEDIA_TYPE_LABELS : ENGLISH_LABELS
  return labels[type] + index
}

export function mediaMentionPattern() {
  return /【?@(图片|圖片|视频|視頻|音频|音頻|Image|Picture|Video|Audio)([ \t]*)(\d+)】?/gi
}

export function mentionType(label) {
  return LABEL_TYPE_MAP[label.toLowerCase()]
}

export function promptTagMedia(text, items) {
  const match = mediaMentionPattern().exec(text)
  if (!match || match[0] !== text) return null
  return items.find(item => item.type === mentionType(match[1]) && item.index === Number(match[3])) || null
}

export function normalizeMediaMentionLabel(label) {
  return String(label || '')
    .replace(/^[【\u3010]?@/, '')
    .replace(/[】\u3011]$/, '')
}

// 持久化的绑定使用统一键，@Image1 和 @图片1 可以同时引用同一张图。
function bindingLabel(label) {
  const raw = normalizeMediaMentionLabel(label)
  const match = mediaMentionPattern().exec('@' + raw)
  return match ? MEDIA_TYPE_LABELS[mentionType(match[1])] + match[3] : raw
}

export function getMediaMentionKey(item = {}) {
  const url = String(item.url || '')
  return `${item.type || ''}:${url}`
}

export function buildMediaMentionItems(groups = {}) {
  const items = []
  for (const type of ['video', 'image', 'audio']) {
    const urls = groups[`${type}s`] || []
    const labelPrefix = MEDIA_TYPE_LABELS[type]
    urls.forEach((url, index) => {
      items.push({
        type,
        index: index + 1,
        url,
        label: `${labelPrefix}${index + 1}`,
        key: getMediaMentionKey({ type, url })
      })
    })
  }
  return items
}

export function bindMediaMention(bindings = {}, media) {
  if (!media?.type || !media?.url || !media?.label) return bindings || {}
  const key = media.key || getMediaMentionKey(media)
  return {
    ...(bindings || {}),
    [key]: {
      type: media.type,
      label: bindingLabel(media.label),
      ...(key.includes(':node:') ? { url: media.url } : {})
    }
  }
}

export function resolveMediaMentionItem(media, mediaItems = []) {
  if (!media) return null
  if (media.url && media.key) return media

  const items = Array.isArray(mediaItems) ? mediaItems : []
  const byKey = media.key ? items.find(item => item.key === media.key) : null
  if (byKey) return byKey

  const type = media.type
  const index = Number(media.index)
  if (type && Number.isFinite(index)) {
    const byTypeIndex = items.find(item => item.type === type && item.index === index)
    if (byTypeIndex) return byTypeIndex
  }

  const label = bindingLabel(media.label)
  if (type && label) {
    const byLabel = items.find(item => item.type === type && bindingLabel(item.label) === label)
    if (byLabel) return byLabel
  }

  return media.url ? media : null
}

export function isPromptMediaReady(nodeId, nodes = [], edges = []) {
  const requiredIds = new Set([nodeId, ...edges.filter(edge => edge.target === nodeId).map(edge => edge.source)])
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  return [...requiredIds].every(id => {
    const data = nodeById.get(id)?.data
    return data && !data._shellLoading && !data._mediaLoading && !data.isUploading
  })
}

function findBoundMedia(key, binding, mediaItems) {
  const nodeKey = key.match(/^(image|video|audio):node:(.+):\d+$/)
  if (nodeKey) {
    const prefix = `${nodeKey[1]}:node:${nodeKey[2]}:`
    const candidates = mediaItems.filter(item => item.key?.startsWith(prefix))
    const sameUrl = binding.url && candidates.find(item => item.url === binding.url)
    if (sameUrl) return sameUrl
    if (candidates.length === 1) return candidates[0]
    // 旧绑定尚未保存 URL；首次完整加载时迁移，之后按 URL 区分同节点的多张图。
    if (binding.url) return undefined
  }
  return mediaItems.find(item => (item.key || getMediaMentionKey(item)) === key || getMediaMentionKey(item) === key)
}

function imageKey(url) {
  return typeof url === 'string' && normalizeModelImageUrl(url).replace(/\/cdn-cgi\/image\/[^/]+\//, '/')
}

// 已保存的排序（包括手动拖动）优先。旧画布可能只保存了前几张，
// 对剩余位置先用提交时的引用绑定补齐，再按连线顺序追加新图片。
export function orderReferenceImages(images, data) {
  const remaining = images.map(url => ({ url, key: imageKey(url) }))
  const slots = []
  function place(url, index) {
    if (!url || slots[index]) return
    const key = imageKey(url)
    const match = remaining.findIndex(item => item.key === key)
    if (match >= 0) slots[index] = remaining.splice(match, 1)[0].url
  }
  const order = Array.isArray(data.imageOrder) ? data.imageOrder : []
  order.forEach(place)
  for (const [key, binding] of Object.entries(data.promptMentionBindings || {})) {
    const label = bindingLabel(binding?.label)
    const index = Number(label.match(/^图片(\d+)$/)?.[1]) - 1
    if (binding?.type !== 'image' || !(index >= 0 && index < images.length)) continue
    const url = binding.url || (key.startsWith('image:node:') ? '' : key.slice(6))
    if (!order.some(saved => imageKey(saved) === imageKey(url))) place(url, index)
  }
  for (let i = 0; i < images.length && remaining.length; i++) {
    if (!slots[i]) slots[i] = remaining.shift().url
  }
  return slots.filter(Boolean)
}

export function imageMentionsReady(text, bindings, mediaItems) {
  for (const [, label, , number] of (text || '').matchAll(mediaMentionPattern())) {
    if (mentionType(label) !== 'image') continue
    const item = mediaItems.find(media => media.type === 'image' && media.index === Number(number))
    if (!item) return false
    const bound = Object.entries(bindings).find(([, value]) => value?.type === 'image' &&
      bindingLabel(value.label) === '图片' + number)
    if (bound && findBoundMedia(bound[0], bound[1], mediaItems) !== item) return false
  }
  return true
}

export function syncPromptMediaMentions(text, bindings = {}, mediaItems = [], { mediaReady = true, previousMediaItems, nodeData } = {}) {
  if (!mediaReady) return { text, bindings }
  text = text || ''
  const mediaByTypeIndex = new Map(mediaItems.map(item => [`${item.type}:${item.index}`, item]))
  const nextBindings = {}
  const originalLabels = new Map()
  let unresolved = false

  const nextText = text.replace(mediaMentionPattern(), (raw, label, space, rawIndex) => {
    const type = mentionType(label)
    const oldLabel = MEDIA_TYPE_LABELS[type] + rawIndex
    const boundEntry = Object.entries(bindings || {}).find(([, value]) => {
      return value?.type === type && bindingLabel(value?.label) === oldLabel
    })
    // 只有明确移除素材的入口才提供操作前列表，不能把加载中的空列表当作删除。
    const previous = previousMediaItems && (boundEntry
      ? findBoundMedia(boundEntry[0], boundEntry[1], previousMediaItems)
      : previousMediaItems.find(item => item.type === type && item.index === Number(rawIndex)))
    if (previous && !mediaItems.some(item => item.type === previous.type && item.url === previous.url)) return ''

    const media = previous
      ? findBoundMedia(previous.key || getMediaMentionKey(previous), previous, mediaItems)
      : boundEntry
        ? findBoundMedia(boundEntry[0], boundEntry[1], mediaItems)
        : mediaByTypeIndex.get(`${type}:${Number(rawIndex || 1)}`)

    if (!media) {
      unresolved = true
      return raw
    }

    const key = media.key || getMediaMentionKey(media)
    if (originalLabels.has(key) && originalLabels.get(key) !== oldLabel) {
      unresolved = true
      return raw
    }
    originalLabels.set(key, oldLabel)
    nextBindings[key] = bindMediaMention({}, media)[key]
    return `@${label}${space}${media.index}`
  })

  // 整体提交编号变化，避免部分图片恢复时把两个不同角色合并到同一编号。
  if (unresolved) return { text, bindings }
  const result = { text: nextText, bindings: nextBindings }
  if (nodeData && !nodeData.readonly) {
    const urls = mediaItems.filter(item => item.type === 'image').map(item => item.url)
    const saved = nodeData.imageOrder || []
    if (urls.length && urls.every(url => url && !/^(blob:|data:)/i.test(url)) &&
        (urls.length !== saved.length || urls.some((url, index) => url !== saved[index]))) {
      result.imageOrder = urls
    }
  }
  return result
}

export function escapePromptMediaMentions(text) {
  if (!text) return text
  return text.replace(mediaMentionPattern(), (match, type, space, num) => {
    const label = `@${type}${space}${num}`
    return ` ${label} `
  }).replace(/ {2,}/g, ' ').trim()
}

export function findMissingVideoMention(prompt, videoCount) {
  const mentions = /<<<video_(\d+)>>>|@(?:视频|視頻|Video)[ \t]*(\d+)|视频([0-9]{1,2})(?![\da-z])|\bVideo\s+(\d+)\b/gi
  for (const match of String(prompt || '').matchAll(mentions)) {
    const index = Number(match[1] ?? match[2] ?? match[3] ?? match[4])
    if (index < 1 || index > videoCount) return index
  }
  return null
}
