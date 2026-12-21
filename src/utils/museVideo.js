const modes = [
  { value: 'text2video', label: '文生', desc: '仅使用提示词' },
  { value: 'image2video_first_last', label: '首尾帧', desc: '首帧必填，可追加尾帧' },
  { value: 'multimodal_ref', label: '多参', desc: '参考图片、视频或音频' },
  { value: 'video_edit', label: '编辑', desc: '编辑参考视频，可搭配图片或音频' }
]

export function museModes(config) {
  return config.actualModel === 'muse-video' ? modes.slice(0, 3) : modes
}

export function museDurations(config, mode) {
  const extra = ['multimodal_ref', 'video_edit'].includes(mode) ? [40, 50, 60] : [35, 40, 45, 50, 55, 60]
  const seconds = config.actualModel === 'muse-video'
    ? [5, 6, 7, 8, 9, 10, 15, 20, 30, 40, 50, 60]
    : [...Array.from({ length: 28 }, (_, i) => i + 3), ...extra]
  return seconds.filter(s => !config.durations || config.durations.some(d => Number(d) === s)).map(String)
}

export function museInputError(config, mode, seconds, images, videos, audios) {
  if (!museDurations(config, mode).includes(String(seconds))) return '该模式没有可用的所选时长'
  if (config.actualModel === 'muse-video' && (videos || audios || mode === 'video_edit')) return '旧版 Muse 仅支持图片参考'
  if (mode === 'text2video' && (images || videos || audios)) return '文生模式仅支持提示词，请移除参考素材或切换模式'
  if (mode === 'image2video_first_last' && (images < 1 || images > 2 || videos || audios)) return '请连接一张首帧图，可再连接一张尾帧图'
  if (mode === 'multimodal_ref' && !(images || videos || audios)) return '多参模式请至少连接一个参考素材'
  if (mode === 'video_edit' && !videos) return '编辑模式请连接参考视频'
  if (images > (config.actualModel === 'muse-video' ? 9 : 20) || videos > 5 || audios > 5) return '参考素材数量超出 Muse 限制'
}

export function appendMuseMedia(form, images, { wan3Mode, referenceVideos, referenceAudios }) {
  form.set('seedance_mode', wan3Mode)
  if (wan3Mode === 'image2video_first_last') {
    form.set('first_frame_image', images[0])
    if (images[1]) form.set('last_frame_image', images[1])
    return
  }
  if (images.length) form.set('reference_images', JSON.stringify(images))
  if (referenceVideos.length) form.set('reference_videos', JSON.stringify(referenceVideos))
  if (referenceAudios.length) form.set('reference_audios', JSON.stringify(referenceAudios))
}
