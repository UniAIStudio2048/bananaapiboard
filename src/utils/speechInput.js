export const seedModes = { generate: '音频生成', video_voiceover: '视频配音', video_dubbing: '视频翻配', separate: '音频分轨' }
export const qwenModes = { tts: '语音合成', clone: '声音克隆', design: '音色设计' }

export function speechInput(provider, options, refs, prompt) {
  if (provider === 'qwen') {
    const { mode = 'tts', voice = 'yuxiaoyun_v3.1', name, description, language, rate, volume, pitch, instruction } = options
    const input = { mode, text: prompt, rate, volume, pitch, instruction }
    if (mode === 'tts') return { ...input, voice }
    if (mode === 'clone') return {
      ...input,
      name: name?.trim() || refs.title?.trim().slice(0, 40) || '克隆音色',
      language: language || 'zh',
      audio: refs.audio || options.audio,
      consent: true,
      max_prompt_audio_length: options.max_prompt_audio_length ?? 10
    }
    const firstLine = description?.trim().split(/[。！？!?\n]/, 1)[0].trim() || ''
    const designName = name?.trim() || Array.from(firstLine).slice(0, 20).join('') || '设计音色'
    return { mode, text: prompt, name: designName, language: language || 'zh', description }
  }
  const { mode = 'generate', output_format = 'mp3', sample_rate, target_language, dialogue_enhancement, speaker, speech_rate, pitch_rate, loudness_rate, subtitles, include_video } = options
  const input = { mode, output_format, sample_rate }
  const video = refs.video
  if (mode === 'video_dubbing') return { ...input, video, target_language, dialogue_enhancement, include_video, subtitles }
  if (mode === 'separate') return { ...input, audio: refs.audio, prompt }
  return { ...input, prompt, speaker, audio: refs.audio || options.audio, speech_rate, pitch_rate, loudness_rate, subtitles,
    ...(mode === 'video_voiceover' ? { video, include_video } : { image: refs.image || options.image }) }
}

export function speechIssue(input) {
  const { mode, audio, video, image, speaker, name, description, consent } = input
  if (['video_voiceover', 'video_dubbing'].includes(mode) && !video) return '请从节点左侧连接视频'
  if (mode === 'separate' && !audio) return '请从节点左侧连接音频'
  if (mode === 'clone' && !audio) return '请从节点左侧连接音频'
  if (image && (audio || speaker)) return '参考图片与音色只能选一种'
  if (['design', 'clone'].includes(mode) && !name?.trim()) return '请填写音色名称'
  if (mode === 'clone' && !consent) return '请确认声音使用授权'
  const length = [...(input.text || input.prompt || '').trim()].length
  if (mode === 'design' && ([...(description || '').trim()].length < 4 || length < 15 || length > 200)) return '描述至少 4 字，试听文本 15–200 字'
  if (mode !== 'video_dubbing' && !length) return '请填写文案'
  if (length > ('text' in input ? 5000 : 10000)) return '文案超长'
  return ''
}

// Convert browser-decodable audio to the 24 kHz mono PCM16 WAV accepted by enrollment.
export async function cloneSample(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('参考音频下载失败')
  const rate = 24000
  const decoded = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await response.arrayBuffer())
  if (decoded.duration < 3 || decoded.duration > 60) throw new Error('请提供 3–60 秒的单人录音，建议包含至少 5 秒连续清晰人声')
  const ctx = new OfflineAudioContext(1, decoded.length, rate)
  const source = ctx.createBufferSource()
  source.buffer = decoded
  source.connect(ctx.destination)
  source.start()
  const pcm = (await ctx.startRendering()).getChannelData(0)
  const wav = new Uint8Array(44 + pcm.length * 2)
  const view = new DataView(wav.buffer)
  const tag = (offset, text) => wav.set(new TextEncoder().encode(text), offset)
  tag(0, 'RIFF')
  view.setUint32(4, wav.length - 8, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, pcm.length * 2, true)
  pcm.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(v, 1)) * 32767, true))
  let binary = ''
  for (let i = 0; i < wav.length; i += 8192) binary += String.fromCharCode(...wav.subarray(i, i + 8192))
  return btoa(binary)
}
