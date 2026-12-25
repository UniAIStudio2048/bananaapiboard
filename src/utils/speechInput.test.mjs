import test from 'node:test'
import assert from 'node:assert/strict'
import { speechInput, speechIssue } from './speechInput.js'

test('Seed 四种模式默认提交 MP3，保留显式选择的输出格式', () => {
  for (const mode of ['generate', 'video_voiceover', 'video_dubbing', 'separate']) {
    assert.equal(speechInput('seed', { mode }, {}, '试听').output_format, 'mp3')
    assert.equal(speechInput('seed', { mode, output_format: 'wav' }, {}, '试听').output_format, 'wav')
    assert.equal(speechInput('seed', { mode, output_format: 'ogg_opus', sample_rate: 48000 }, {}, '试听').output_format, 'ogg_opus')
  }
})

test('only Qwen cloning sends a reference length cap, including on older nodes', () => {
  const input = (mode, max_prompt_audio_length) => speechInput('qwen', { mode, max_prompt_audio_length }, { audio: 'connected' }, '试音')
  assert.equal(input('clone').max_prompt_audio_length, 10)
  assert.equal(input('clone', 3).max_prompt_audio_length, 3)
  assert.equal(input('clone', 30).audio, 'connected')
  for (const mode of ['design', 'tts']) assert.ok(!('max_prompt_audio_length' in input(mode, 3)))
  assert.ok(!('max_prompt_audio_length' in speechInput('seed', { max_prompt_audio_length: 3 }, {}, '试音')))
})

test('changing modes drops unrelated references and text', () => {
  const settings = { mode: 'video_dubbing', audio: 'a', speaker: 'x', target_language: 'en' }
  const refs = { video: 'v', image: 'i' }
  const dub = speechInput('seed', settings, refs, '上一次文案')
  assert.equal(dub.video, 'v')
  assert.ok(!dub.prompt && !dub.audio && !dub.speaker)
  const split = speechInput('seed', { ...settings, mode: 'separate' }, { ...refs, audio: 'connected-audio' }, '分轨')
  assert.equal(split.audio, 'connected-audio')
  assert.ok(!split.speaker && !split.video)
  assert.match(speechIssue({mode:'video_voiceover', prompt:'配音'}), /视频/)
  assert.match(speechIssue({mode:'clone', name:'名字', text:'台词', audio:'a'}), /授权/)
})

test('Seed 的视频配音和翻配只使用当前连线视频，断开后不会沿用历史上传', () => {
  for (const mode of ['video_voiceover', 'video_dubbing']) {
    const options = { mode, video: 'uploaded-before.mp4' }
    const connected = speechInput('seed', options, { video: 'connected.mp4' }, '台词')
    assert.equal(connected.video, 'connected.mp4')
    assert.equal(speechIssue(connected), '')
    const disconnected = speechInput('seed', options, {}, '台词')
    assert.equal(disconnected.video, undefined)
    assert.equal(speechIssue(disconnected), '请从节点左侧连接视频')
    assert.equal(options.video, 'uploaded-before.mp4')
  }
})

test('Qwen 音色设计从描述生成简短名称，默认中文，兼容原有名称及英文选择', () => {
  const design = options => speechInput('qwen', { mode: 'design', ...options }, {}, '欢迎收听今天的故事，让我们一起开始这段旅程。')
  const description = '  温暖明亮的年轻女声。语速舒缓，带一点气声。'
  const input = design({ description })
  assert.equal(input.name, '温暖明亮的年轻女声')
  assert.equal(input.description, description)
  assert.equal(input.language, 'zh')
  assert.equal(speechIssue(input), '')
  const saved = design({ description, language: 'en', name: '旧音色' })
  assert.equal(saved.name, '旧音色')
  assert.equal(saved.language, 'en')
  assert.ok(design({ description: '轻柔'.repeat(120) }).name.length <= 40)
  assert.match(speechIssue(design({})), /描述至少/)
})

test('Qwen 克隆默认开启授权、自动命名，保留旧名称和选定语言', () => {
  const clone = (options, refs) => speechInput('qwen', { mode: 'clone', ...options }, refs, '试听')
  const input = clone({ audio: 'old.wav' }, { audio: 'new.wav', title: '旁白录音' })
  assert.equal(input.audio, 'new.wav')
  assert.equal(input.name, '旁白录音')
  assert.equal(input.language, 'zh')
  assert.equal(input.consent, true)
  assert.equal(speechIssue(input), '')
  const saved = clone({ name: '原音色', language: 'en' }, { audio: 'clip' })
  assert.equal(saved.name, '原音色')
  assert.equal(saved.language, 'en')
  assert.ok(clone({}, { audio: 'clip' }).name)
  assert.match(speechIssue(clone({}, {})), /音频/)
  for (const mode of ['design', 'tts']) assert.ok(!('consent' in speechInput('qwen', { mode }, {}, '台词')))
})

test('Seed 分轨断开左侧连线后不会复用旧上传，Qwen 克隆兼容旧上传', () => {
  const options = { mode: 'separate', audio: 'previous-upload.wav' }
  const split = speechInput('seed', options, {}, '分轨')
  assert.equal(split.audio, undefined)
  assert.equal(speechIssue(split), '请从节点左侧连接音频')
  assert.equal(speechInput('qwen', { ...options, mode: 'clone' }, {}, '试听').audio, options.audio)
})

test('Seed follows connected video, suspends saved speakers for pictures and validates combinations', () => {
  const options = { mode: 'generate', speaker: 'voice' }
  const build = refs => speechInput('seed', options, refs, '旁白')
  assert.equal(build({ video: 'v', audio: 'a' }).mode, 'video_voiceover')
  assert.equal(build({ image: 'i' }).speaker, undefined)
  assert.equal(build({}).speaker, 'voice')
  assert.match(speechIssue(build({ video: 'v', image: 'i' })), /图片/)
  assert.match(speechIssue(build({ audio: Array(6).fill('a') })), /6/)
  assert.equal(speechIssue(build({ audio: Array(5).fill('a') })), '')
  assert.match(speechIssue(speechInput('seed', {mode:'separate'}, {audio:['a','b']}, '分轨')), /1/)
})

test('instrumental prompts choose local style analysis with explicit overrides and no voice misrouting', () => {
  const prompt = '参考 @音频1 生产一个类似的配乐'
  const build = (text, referenceUse) => speechInput('seed', {referenceUse}, { audio:'a' }, text)
  assert.equal(build(prompt).musicReference, true)
  assert.ok(!build(prompt, 'voice').musicReference)
  assert.ok(!build('使用 @音频1 的音色说话，背景配乐舒缓').musicReference)
  assert.equal(build('用于片尾', 'music').musicReference, true)
  assert.ok(!speechInput('seed', {mode:'separate'}, {audio:'a'}, '分离配乐').musicReference)
})

test('Seed rejects voice references whose number no longer exists', () => {
  const input = speechInput('seed', {}, { audio: 'sample' }, '@音频2 开始说话')
  assert.match(speechIssue(input), /@音频2/)
  assert.equal(speechIssue({ ...input, speaker: 'other' }), '')
  assert.match(speechIssue({ ...input, prompt:'@音频1' }), /文案/)
})
