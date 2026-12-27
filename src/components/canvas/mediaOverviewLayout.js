// 与完整节点保持一致。未加载、空卡片和多图网格仍使用保存的卡片高度。
export function getOverviewLayout(data, video, source, loadedSource) {
  if (!source || loadedSource !== source) return null
  const { nodeRole, sourceImages, output } = data
  if (video) {
    if (!output?.url) return null
    const { videoWidth, videoHeight, aspectRatio } = data
    const [w, h] = videoWidth > 0 && videoHeight > 0
      ? [videoWidth, videoHeight]
      : String(aspectRatio || '').split(':').map(Number)
    return { type: 'video', aspectRatio: w > 0 && h > 0 ? `${w} / ${h}` : '16 / 9' }
  }
  if (nodeRole === 'source' && sourceImages?.[0]) return { type: 'source' }
  const single = output?.urls ? output.urls.length === 1 : output?.url
  return single ? { type: 'single' } : null
}
