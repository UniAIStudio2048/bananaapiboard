// 空节点保留生成入口。已有媒体时只看当前入线，避免断线后残留的参考数据撑开面板。
export function canShowMediaPrompt({ id, data }, kind, edges) {
  if (data._dataLost || data.uploadFailed) return true

  const output = data.output?.url
  let media
  if (kind === 'image') {
    media = data.sourceImages?.some(Boolean) || data.output?.urls?.some(Boolean) || output
  } else if (kind === 'audio') {
    media = data.audioUrl || data.audioData || output
  } else {
    media = data.sourceVideo || output
  }

  return !media || edges.some(edge => edge.target === id)
}
