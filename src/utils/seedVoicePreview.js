const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const systemPreviewPath = '/api/audio/seed/system-voice-previews'

export async function listSeedSystemVoicePreviews(client, model) {
  const result = await client.get(systemPreviewPath + '?model=' + encodeURIComponent(model))
  return result.previews || {}
}

export async function requestSeedSystemVoicePreview(client, { model, speaker }, wait = sleep) {
  const path = systemPreviewPath + '/' + encodeURIComponent(speaker)
  const statusUrl = path + '?model=' + encodeURIComponent(model)
  let result = await client.post(path, { model })
  for (let attempt = 0; result.status === 'processing' && attempt < 320; attempt++) {
    await wait(2500)
    result = await client.get(statusUrl)
  }
  if (result.status === 'completed' && result.audioUrl) return result.audioUrl
  if (result.status === 'processing') throw new Error('样音仍在生成，请稍后再点试听')
  throw new Error(result.error || '试听生成失败')
}

export async function requestSeedVoicePreview(client, { model, speaker, spaceType, teamId }, wait = sleep) {
  if (!/^[\w.-]{1,128}$/.test(speaker || '')) throw new Error('音色 ID 无效')
  const chinese = /(?:^|_)zh_(?:female|male)_/.test(speaker)
  const sample = chinese ? '你好，这是一段音色试听。' : 'Hello, this is a short voice preview.'
  const { task_id: taskId } = await client.post('/api/audio/generate', {
    model,
    mode: 'generate',
    speaker,
    prompt: '用参考音色自然地读：“' + sample + '” 不添加音乐或音效。',
    output_format: 'mp3',
    spaceType,
    ...(teamId ? { teamId } : {})
  })
  if (!taskId) throw new Error('试听任务未返回编号，请查看生成历史')
  for (let attempt = 0; attempt < 120; attempt++) {
    await wait(2500)
    const result = await client.get('/api/audio/query/' + encodeURIComponent(taskId), { seedAudio: model === 'seed-audio' })
    if (result.status === 'completed' && result.data?.audio_url) return result.data.audio_url
    if (result.status === 'failed') throw new Error(result.data?.error_message || '试听生成失败')
    if (result.status === 'completed') throw new Error('试听任务未返回音频')
  }
  throw new Error('试听仍在生成，请在生成历史中查看')
}
