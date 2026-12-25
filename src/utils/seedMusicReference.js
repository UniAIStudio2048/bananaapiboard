// Seed reference_audio accepts speech only. Summarize broad acoustic properties
// in the browser, without sending a recording or deriving notes or a melody.
export function describeMusic(samples, rate) {
  const frame = Math.round(rate / 100)
  const levels = []
  let power = 0
  let difference = 0
  for (let start = 0; start + frame <= samples.length; start += frame) {
    let energy = 0
    for (let i = start; i < start + frame; i++) {
      energy += samples[i] ** 2
      if (i) difference += (samples[i] - samples[i - 1]) ** 2
    }
    levels.push(Math.sqrt(energy / frame))
    power += energy
  }
  if (!levels.length || power < samples.length * 1e-8) throw new Error('参考音频接近静音，请换一段可听清的配乐。')

  // Autocorrelation of positive energy changes, 60–180 BPM. Omit weak estimates.
  const onsets = levels.map((level, i) => Math.max(0, level - (levels[i - 1] ?? 0)))
  const total = onsets.reduce((sum, value) => sum + value ** 2, 0)
  let best = 0.3
  let tempo = ''
  for (let lag = 34; lag <= 100 && lag * 3 <= levels.length; lag++) {
    let score = 0
    for (let i = lag; i < onsets.length; i++) score += onsets[i] * onsets[i - lag]
    if (score > total * best) {
      best = score / total
      tempo = '节奏约 ' + Math.round(6000 / lag) + ' BPM，'
    }
  }
  levels.sort((a, b) => a - b)
  const dynamics = levels[Math.floor(levels.length * 0.9)] > 3 * levels[Math.floor(levels.length * 0.1)]
  const brightness = difference / power
  return tempo + (brightness > 0.4 ? '音色明亮' : brightness < 0.06 ? '音色偏暖' : '音色均衡') +
    (dynamics ? '，强弱起伏明显' : '，音量较平稳')
}

async function analyzeMusic(url) {
  let decoded
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new Error()
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > 15 * 1024 * 1024) throw new Error()
    decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes)
  } catch {
    throw new Error('无法读取配乐参考，请重新上传 15 MB 以内的 MP3 或 WAV 文件。')
  }
  const channel = decoded.getChannelData(0)
  return describeMusic(channel.subarray(0, decoded.sampleRate * 30), decoded.sampleRate)
}

export async function prepareMusicReference(input, analyze = analyzeMusic) {
  const { audio, musicReference, ...body } = input
  const descriptions = []
  for (const url of [audio].flat()) descriptions.push(await analyze(url))
  const prompt = input.prompt.replace(/@音频(\d+)/g, (_, n) => '配乐特征' + n)
  body.prompt = [prompt, '根据下列声音特征创作原创配乐，使用全新的旋律，勿朗读说明。',
    ...descriptions.map((text, i) => '配乐特征' + (i + 1) + '：' + text)].join('\n')
  if ([...body.prompt].length > 10000) throw new Error('添加配乐特征后超过 10000 字，请缩短提示词。')
  return body
}
