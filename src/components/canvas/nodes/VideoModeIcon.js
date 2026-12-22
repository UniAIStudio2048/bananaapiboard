import { h } from 'vue'
import {
  AudioLines, Clapperboard, Contact, FileText, Gauge, Gem, Images, Link,
  UserRoundCheck, Video, WandSparkles
} from '@lucide/vue'

// 24 × 24，与 Lucide 共用线宽、端点和主题色。
const text = 'M3 7V5h11v2 M8.5 5v14 M5 19h7 M16 11l6 4-6 4z'
const first = 'M3 4v16 M7 5h14v14H7z M7 16l5-5 3 3 2-2 4 4 M16 9h.1'
const frames = 'M2 5h6v14H2z M16 5h6v14h-6z M11 10l2 2-2 2'
const multimodal = 'M3 3h10v10H3z M3 11l4-4 6 6 M17 3l5 4-5 4z M6 18v2 M10 16v6 M14 17v4 M18 15v7 M22 18v2'
const edit = 'M9 18H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2 M7 8l5 3-5 3z M12 21l1-4 7-7 3 3-7 7z'
const extend = 'M13 19H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9 M7 9l4 3-4 3z M14 12h8m-4-4 4 4-4 4'
const icons = {
  text2video: text, t2v: text, text,
  image2video: first, image2video_first: first, i2v: first, image: first,
  first_last_frame: frames, image2video_first_last: frames, 'start-end': frames,
  last_frame: 'M21 4v16 M3 5h14v14H3z M3 16l5-5 3 3 2-2 4 4 M12 9h.1',
  multimodal_ref: multimodal, r2v: multimodal, a2v: multimodal,
  video_edit: edit, videoedit: edit, video_extend: extend,
  reference: Images, multi_ref: Images, components: Images, 'fast-components': Images, multi_image: Images,
  video_reference: 'M6 3h14v14H6z M11 7l5 3-5 3z M2 7v14h14',
  subject_control: Contact, multi_shot: Clapperboard, animate_mix: UserRoundCheck,
  image_audio: AudioLines, file: FileText, link: Link, auto: WandSparkles,
  std: Gauge, 'wan-std': Gauge, pro: Gem, 'wan-pro': Gem
}

export function VideoModeIcon({ mode, selector }) {
  // Veo 的 pro 是首尾帧模式，可灵和万相的 pro 是专业档。
  const icon = selector === 'veo' && ['standard', 'fast', 'pro'].includes(mode)
    ? frames
    : Object.hasOwn(icons, mode) ? icons[mode] : Video
  const attrs = { class: 'video-mode-option-icon', 'aria-hidden': 'true' }
  if (typeof icon !== 'string') return h(icon, { ...attrs, size: 16 })
  return h('svg', {
    ...attrs, width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
  }, h('path', { d: icon }))
}

VideoModeIcon.props = ['mode', 'selector']
