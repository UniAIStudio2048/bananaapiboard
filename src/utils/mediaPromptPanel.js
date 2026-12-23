// 空节点和可编辑的上传源图保留生成入口，其余已有媒体只看当前入线。
export function canShowMediaPrompt({ id, data }, kind, edges) {
  if (data._dataLost || data.uploadFailed) return true

  const output = data.output?.url
  let media
  if (kind === 'image') {
    // 本地上传和左侧「参考图」创建的源图即使没有入线也可输入提示词。
    if (data.nodeRole === 'source' && !data.readonly && !data.fromAsset && !data.fromHistory && !data.isGenerated) return true
    media = data.sourceImages?.some(Boolean) || data.output?.urls?.some(Boolean) || output
  } else if (kind === 'audio') {
    media = data.audioUrl || data.audioData || output
  } else {
    media = data.sourceVideo || output
  }

  return !media || edges.some(edge => edge.target === id)
}
