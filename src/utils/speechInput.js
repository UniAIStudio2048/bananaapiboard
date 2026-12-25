export const seedModes = { generate: '音频生成', video_voiceover: '视频配音' }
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
  const { mode = 'generate', output_format = 'mp3', sample_rate, target_language, dialogue_enhancement, speaker, speech_rate, pitch_rate, loudness_rate, subtitles, include_video, referenceUse = 'auto' } = options
  const video = refs.video
  const input = { mode: mode === 'generate' && video ? 'video_voiceover' : mode, output_format, sample_rate }
  if (mode === 'video_dubbing') return { ...input, video, target_language, dialogue_enhancement, include_video, subtitles }
  if (mode === 'separate') return { ...input, audio: refs.audio, prompt }
  const audio = refs.audio || options.audio
  const image = refs.image || (mode === 'generate' && !video ? options.image : undefined)
  const musicReference = audio && (referenceUse === 'music' || (referenceUse === 'auto' &&
    /配乐|配樂|音乐|音樂|伴奏|纯器乐|\b(bgm|soundtrack|music|instrumental)\b/i.test(prompt) &&
    !/音色|旁白|对白|对话|台词|配音|说话|朗读|声线|voice|speech|narrat|dialogue/i.test(prompt)))
  return { ...input, prompt, speaker: image ? undefined : speaker, audio, image, speech_rate, pitch_rate, loudness_rate, subtitles,
    ...(musicReference ? { musicReference: true } : {}),
    ...(input.mode === 'video_voiceover' ? { video, include_video } : {}) }
}

export function speechIssue(input) {
  const { mode, audio, video, image, speaker, name, description, consent } = input
  const count = Array.isArray(audio) ? audio.length : audio ? 1 : 0
  if (image && (audio || speaker || video || mode === 'video_voiceover')) return '图片不能与音频或视频同时参考，请移除冲突的素材'
  if (mode === 'separate' && count > 1) return '音频分轨只能使用 1 段音频'
  if (['video_voiceover', 'video_dubbing'].includes(mode) && !video) return '请从节点左侧连接视频'
  const voices = speaker ? speaker.split(/[,，;\n]/).length : 0
  if (count + voices > 6) return '参考音频和音色合计最多 6 个'
  if (mode === 'generate' || mode === 'video_voiceover') {
    const prompt = input.prompt || ''
    for (const [tag, index] of prompt.matchAll(/@音频(\d+)/g)) {
      if (Number(index) < 1 || Number(index) > count + (input.musicReference ? 0 : voices)) return '请检查缺少的参考 ' + tag
    }
    if (!prompt.replace(/@音频\d+/g, '').trim()) return '请填写文案'
  }
  if (mode === 'separate' && !audio) return '请从节点左侧连接音频'
  if (mode === 'clone' && !audio) return '请从节点左侧连接音频'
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
