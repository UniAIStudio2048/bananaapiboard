import { t as translateUi } from '../i18n/index.js'
const MODE_TO_SD2_MODE = {
  t2v: 'text2video',
  i2v: 'image2video_first',
  a2v: 'multimodal_ref'
}

const SD2_MODE_TO_GENERATION_MODE = {
  text2video: 'text',
  image2video_first: 'image',
  image2video_first_last: 'image',
  multimodal_ref: 'image',
  video_edit: 'image',
  video_extend: 'image'
}

export const WAN_MODES = [
  { value: 't2v', get label() { return translateUi('canvas.textNode.textToVideo') }, desc: '纯文本生成视频', needsImage: false, needsVideo: false },
  { value: 'i2v', get label() { return translateUi('canvas.videoNode.imageToVideo') }, desc: '首帧图(+可选驱动音频)', needsImage: true, needsVideo: false, needsAudio: true, maxImages: 1 },
  { value: 'r2v', get label() { return translateUi('uiMessages.m282e347cee9d') }, desc: '图片/视频参考(≤5)，可带音色', needsImage: true, needsVideo: true, needsAudio: true, maxImages: 5 },
  { value: 'videoedit', get label() { return translateUi('canvas.nodeConfig.videoEdit.label') }, desc: '需连接上游视频节点', needsImage: false, needsVideo: true }
]

export const WAN3_MODES = [
  { value: 'text2video', get label() { return translateUi('canvas.textNode.textToVideo') }, desc: '纯文本提示词生成视频' },
  { value: 'image2video_first', get label() { return translateUi('uiMessages.m0eee51419641') }, desc: '1 张图片作为首帧', needsImage: true, maxImages: 1 },
  { value: 'image2video_first_last', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, desc: '2 张图片分别作为首帧和尾帧', needsImage: true, maxImages: 2 },
  { value: 'multimodal_ref', get label() { return translateUi('uiMessages.mb5ea8197a734') }, desc: '参考图片、视频或音频生成视频' },
  { value: 'video_edit', get label() { return translateUi('canvas.nodeConfig.videoEdit.label') }, desc: '编辑参考视频，可搭配图片或音频', needsVideo: true, apiType: 'wan3' },
  { value: 'video_extend', get label() { return translateUi('canvas.videoNode.videoExtend') }, desc: '延续参考视频，可在提示词中指定向前或向后延长', needsVideo: true, apiType: 'wan3' },
  { value: 'file', get label() { return translateUi('uiMessages.m39932f24fe11') }, desc: '参考文件生成视频' },
  { value: 'link', get label() { return translateUi('uiMessages.m6ff9e899b83c') }, desc: '参考网页链接生成视频' }
]

export const ROUTERBEE_WAN3_MODES = [
  { value: 'text2video', get label() { return translateUi('canvas.textNode.textToVideo') }, desc: '仅使用提示词生成视频' },
  { value: 'image2video', get label() { return translateUi('canvas.videoNode.imageToVideo') }, desc: '1 张图片作为首帧生成视频', needsImage: true, maxImages: 1 },
  { value: 'first_last_frame', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, desc: '按顺序使用 2 张图片作为首帧和尾帧', needsImage: true, maxImages: 2 },
  { value: 'multimodal_ref', get label() { return translateUi('uiMessages.mb5ea8197a734') }, desc: '按顺序参考图片、视频或音频的公开链接' }
]

export const WAN_ANIMATE_MIX_MODE = {
  value: 'animate_mix',
  get label() { return translateUi('uiMessages.m5c9ce431cab3') },
  desc: '1张人物图 + 1段参考视频',
  needsImage: true,
  needsVideo: true,
  maxImages: 1,
  maxVideos: 1
}

export function getWanModesForConfig(supportedModesConfig = null) {
  const modes = WAN_MODES.filter(mode => {
    if (!supportedModesConfig) return true
    return supportedModesConfig[mode.value] !== false
  })
  if (supportedModesConfig?.animate_mix === true) {
    modes.push(WAN_ANIMATE_MIX_MODE)
  }
  return modes.length > 0 ? modes : WAN_MODES
}

class FormEntryList {
  constructor() {
    this.entries = []
  }

  append(name, value) {
    this.entries.push([name, value])
  }

  get(name) {
    return this.entries.find(([key]) => key === name)?.[1] ?? null
  }

  getAll(name) {
    return this.entries.filter(([key]) => key === name).map(([, value]) => value)
  }

  has(name) {
    return this.entries.some(([key]) => key === name)
  }

  toArray() {
    return [...this.entries]
  }
}

function hasByteforMarker(modelConfig) {
  const fields = [
    modelConfig?.apiType,
    modelConfig?.apiBase,
    modelConfig?.provider,
    modelConfig?.name,
    modelConfig?.displayName,
    modelConfig?.actualModel
  ]

  return fields.some(value => {
    if (value === undefined || value === null) return false
    const normalized = String(value).toLowerCase()
    return normalized.includes('bytefor') || normalized.includes('byteforapi')
  })
}

export function isSeedanceSd2VideoModel(modelConfig) {
  const apiType = modelConfig?.apiType || ''
  if (hasByteforMarker(modelConfig)) return false
  return apiType === 'seedance-2.0' || apiType === 'ant' || apiType === 'happyhorse' || apiType === 'ctyun-seedance'
}

export function isWanVideoModel(modelConfig) {
  return modelConfig?.apiType === 'wan'
}

export function getWanDurationOptions({ modelDurations = [], mode = 't2v', hasVideoReference = false } = {}) {
  if (mode === 'videoedit' || mode === 'animate_mix') return []
  const maxDuration = mode === 'r2v' && hasVideoReference ? 10 : 15
  const sourceDurations = Array.isArray(modelDurations) && modelDurations.length > 0
    ? modelDurations
    : Array.from({ length: 14 }, (_, index) => index + 2)
  return sourceDurations
    .map(duration => Number(duration))
    .filter(duration => Number.isFinite(duration) && duration >= 2 && duration <= maxDuration)
}

export function getDefaultSeedance2ModeForVideoModel(modelConfig) {
  const defaultMode = modelConfig?.defaultSeedance2Mode || modelConfig?.seedanceConfig?.defaultMode
  if (defaultMode) return defaultMode
  const defaultVideoMode = modelConfig?.defaultVideoMode || modelConfig?.happyHorseConfig?.defaultVideoMode
  return MODE_TO_SD2_MODE[defaultVideoMode] || 'text2video'
}

export function getDefaultGenerationModeForVideoModel(modelConfig) {
  if (!modelConfig) return 'text'
  if (isSeedanceSd2VideoModel(modelConfig)) {
    const seedanceMode = getDefaultSeedance2ModeForVideoModel(modelConfig)
    return SD2_MODE_TO_GENERATION_MODE[seedanceMode] || 'text'
  }
  if (modelConfig.defaultVideoMode === 'i2v' || modelConfig.defaultVideoMode === 'a2v') return 'image'
  return 'text'
}

export function resolveVideoRequestModel(modelConfig, modelValue) {
  const apiType = modelConfig?.apiType || ''
  if (!apiType || apiType === 'openai') return modelValue
  if (apiType === 'bytefor' || apiType === 'zyg-muse') return modelValue
  if (apiType === 'siray-wan3' || apiType === 'grsai-wan3') return modelValue
  if (apiType === 'wan3' || apiType === 'wavespeed-wan3') return modelValue
  if (apiType === 'fdai-video' || apiType.startsWith('fdai-video:')) return modelValue
  if (apiType === 'minimax-h3' || apiType === 'atlascloud-wan3' || apiType.startsWith('atlascloud-video')) return modelValue
  if (apiType === 'seedance-2.5') return modelValue
  if (isSeedanceSd2VideoModel(modelConfig)) return modelValue
  if (apiType === 'seedance-openapi-pro' || apiType === 'seedance-openai') {
    return modelConfig?.seedanceOpenConfig?.model || modelConfig?.seedanceConfig?.model || modelConfig?.actualModel || modelValue
  }
  return modelConfig?.actualModel || modelConfig?.seedanceOpenConfig?.model || modelValue
}

export function buildVideoGenerationFormEntries({
  modelConfig,
  prompt,
  model,
  aspectRatio,
  duration,
  mode,
  imageFiles = [],
  hd = false,
  watermark = false,
  isPrivate = true,
  seedance = {}
}) {
  const entries = new FormEntryList()
  const isSeedance = isSeedanceSd2VideoModel(modelConfig)

  entries.append('prompt', prompt)
  entries.append('model', resolveVideoRequestModel(modelConfig, model))
  entries.append('aspect_ratio', aspectRatio)
  entries.append('duration', isSeedance ? String(seedance.duration) : duration)
  entries.append('hd', hd ? 'true' : 'false')
  entries.append('watermark', watermark ? 'true' : 'false')
  entries.append('private', isPrivate ? 'true' : 'false')

  if (mode === 'image') {
    for (const file of imageFiles) {
      entries.append('images', file)
    }
  }

  if (isSeedance) {
    entries.append('seedance_mode', seedance.mode)
    entries.append('seedance_resolution', seedance.resolution)
    entries.append('seedance_ratio', seedance.ratio)
    entries.append('seedance_generate_audio', seedance.generateAudio ? 'true' : 'false')
    entries.append('web_search', seedance.webSearch ? 'true' : 'false')
    entries.append('seedance_watermark', seedance.watermark ? 'true' : 'false')
  }

  return entries
}
