const WAN_LIMITS = { maxDuration: 30, maxImages: 10, maxVideos: 5, maxAudios: 5, maxMediaSeconds: 15 }
const HAPPY_LIMITS = { maxDuration: 45, maxImages: 50, maxVideos: 10, maxAudios: 10, maxMediaSeconds: 45 }

export function getGrsaiVideoLimits(config) {
  if (config?.apiType !== 'grsai-wan3') return null
  return config.actualModel === 'happywan' ? HAPPY_LIMITS : WAN_LIMITS
}

export function grsaiModeAcceptsVideo(mode) {
  return ['multimodal_ref', 'image2video_first', 'image2video_first_last'].includes(mode)
}

export function isGrsaiVideoReference(url) {
  if (/^data:/i.test(url)) return /^data:video\/mp4;/i.test(url)
  const path = String(url).split(/[?#]/, 1)[0]
  return !/\.(mov|webm|avi|mkv|m4v|wmv|mpg|mpeg|flv|3gp)$/i.test(path)
}
