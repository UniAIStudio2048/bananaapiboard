export const seedLanguages = { en:'英语', zh:'中文', ja:'日语', ko:'韩语', de:'德语', fr:'法语', 'pt-BR':'葡萄牙语（巴西）', th:'泰语', id:'印尼语', vi:'越南语', ms:'马来语', fil:'菲律宾语', it:'意大利语', ru:'俄语', nl:'荷兰语', pl:'波兰语', tr:'土耳其语', sv:'瑞典语', 'es-ES':'西班牙语', 'es-MX':'西班牙语（墨西哥）', ar:'阿拉伯语', 'pt-PT':'葡萄牙语', fi:'芬兰语', da:'丹麦语', no:'挪威语', cs:'捷克语', hu:'匈牙利语', el:'希腊语', ro:'罗马尼亚语', hi:'印地语' }

export const seedStemOptions = {
  voice: { label: '提取人声', prompt: '单独输出对白、旁白及歌声，去掉伴奏、环境声和音效。' },
  background: { label: '提取背景音', prompt: '只保留背景配乐和持续的环境声，去除人声和独立音效。' },
  effects: { label: '提取音效', prompt: '只保留脚步、碰撞等独立音效，去除人声、配乐和环境底声。' },
  all: { label: '全部分离', prompt: '按顺序分离并输出三条独立音轨：人声、背景配乐和环境底声、独立音效。各轨与原音频对齐，空缺处保持静音，不要混音。' },
  custom: { label: '按描述提取' }
}

export function buildSeedToolJobs({ kind, url, model, space, languages, enhancement, subtitles, stem, description, format = 'mp3', rate = 44100 }) {
  if (!model || !/^https?:\/\//i.test(url)) return []
  const base = { ...space, model, output_format: format, sample_rate: format === 'ogg_opus' ? 48000 : rate }
  if (kind === 'video') {
    return [...new Set(languages)].filter(code => Object.hasOwn(seedLanguages, code)).map(code => ({
      title: '视频翻配 · ' + seedLanguages[code],
      body: { ...base, mode: 'video_dubbing', video: url, target_language: code, dialogue_enhancement: enhancement, include_video: true, subtitles }
    }))
  }
  const option = seedStemOptions[stem]
  const prompt = option?.prompt || description?.trim()
  if (!option || !prompt || [...prompt].length > 10000) return []
  return [{ title: option.label, body: { ...base, mode: 'separate', audio: url, prompt } }]
}

function resultPosition(source, nodes, width, height, columnX) {
  const x = columnX ?? source.position.x + (Number(source.data.width) || 420) + 100
  let y = source.position.y
  for (const node of nodes.filter(n => n.type !== 'group').sort((a, b) => a.position.y - b.position.y)) {
    const right = node.position.x + (Number(node.data.width) || 420)
    const bottom = node.position.y + (Number(node.data.height) || 315)
    if (x < right + 40 && x + width + 40 > node.position.x && y < bottom + 70 && y + height + 70 > node.position.y) y = bottom + 90
  }
  return { x, y }
}

export async function submitSeedToolJobs(store, sourceId, jobs, submit) {
  const tabId = store.activeTabId
  const source = store.nodes.find(node => node.id === sourceId)
  if (!source || source.data.readonly) return
  const targets = jobs.map(({ title, body }) => {
    const video = body.mode === 'video_dubbing'
    const width = video ? Number(source.data.width) || 420 : 420
    const height = video ? Number(source.data.height) || 315 : 315
    const { mode, output_format, sample_rate } = body
    const node = store.addNode({
      type: video ? 'video' : 'audio', position: resultPosition(source, store.nodes, width, height),
      data: {
        title, label: title, width, height, status: 'processing', processingStartedAt: Date.now(),
        taskType: 'audio-generation', audioProvider: 'seed', audioCapability: mode, audioModel: body.model,
        ...(video ? { detectAspectRatio: true, targetLanguage: body.target_language } : {
          musicModel: body.model, musicPrompt: body.prompt, speechOptions: { seed: { mode, output_format, sample_rate } }
        })
      }
    })
    store.addEdge({ source: sourceId, target: node.id, sourceHandle: 'output', targetHandle: 'input' })
    return { id: node.id, body }
  })
  store.clearSelection()
  const patch = (id, data) => store.activeTabId === tabId
    ? store.updateNodeData(id, data)
    : store.updateInactiveWorkflowTabNodeData(id, data, tabId)
  for (const { id, body } of targets) {
    if (store.activeTabId !== tabId || !store.nodes.some(node => node.id === id)) {
      patch(id, { status: 'error', error: '画布已切换，任务未提交' })
      continue
    }
    try {
      const result = await submit(body)
      if (!result?.task_id) throw new Error('未获取到音频任务编号')
      patch(id, { taskId: result.task_id, seedToolTaskId: result.task_id })
    } catch (error) {
      patch(id, { status: 'error', error: error.response?.data?.error || error.message || '提交失败' })
    }
  }
}

export function seedToolResult(mode, data) {
  const video = mode === 'video_dubbing'
  const url = video ? data?.video_url : data?.audio_url || data?.results?.[0]?.audio_url
  const speechResult = { results: data?.results, subtitle_url: data?.subtitle_url, video_url: data?.video_url }
  if (!url) return { status: 'error', error: video ? '未返回翻配视频，请检查原视频是否有对白' : '未返回分轨音频', speechResult }
  return {
    status: 'success', error: null, speechResult,
    output: { type: video ? 'video' : 'audio', url },
    ...(video ? {} : { audioUrl: url, audioData: url })
  }
}

// Keep the pending node (and any downstream references) for one track.
// Other tracks are siblings of that node, never inputs to each other.
export function applySeedToolResult(store, nodeId, data) {
  const target = store.nodes.find(node => node.id === nodeId)
  if (!target || target.data.readonly) return
  const current = target.data
  const mode = current.audioCapability
  const savedTracks = current.speechResult?.results
  if (current.status !== 'processing' && !(mode === 'separate' && savedTracks?.length > 1)) return
  const tracks = mode === 'separate' ? data?.results?.filter(track => track?.audio_url) : null
  if (!tracks || tracks.length < 2) {
    store.updateNodeData(nodeId, seedToolResult(mode, data))
    return
  }

  const input = store.edges.find(edge => edge.target === nodeId &&
    store.nodes.some(node => node.id === edge.source && ['audio', 'audio-input'].includes(node.type)))
  const source = store.nodes.find(node => node.id === input?.source)
  const selected = tracks.find(track => track.audio_url === current.audioUrl) || tracks[0]
  const width = Number(current.width) || 420
  const height = Number(current.height) || 315
  const { audioModel, musicModel, musicPrompt, speechOptions } = current
  for (const [index, track] of tracks.entries()) {
    const title = track.title || '音轨 ' + (index + 1)
    const result = { ...seedToolResult(mode, { results: [track] }), title, label: title }
    if (track === selected) {
      store.updateNodeData(nodeId, result)
      continue
    }
    const sibling = store.addNode({
      type: 'audio', position: resultPosition(target, store.nodes, width, height, target.position.x),
      data: { ...result, width, height, audioProvider: 'seed', audioCapability: mode,
        audioModel, musicModel, musicPrompt, speechOptions }
    })
    if (source) store.addEdge({ source: source.id, target: sibling.id, sourceHandle: input.sourceHandle, targetHandle: 'input' })
  }
}
