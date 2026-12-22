// 进入与退出使用不同阈值，触控板在分界线附近微调时不反复卸载编辑组件。
export function overviewLevel(zoom, previous) {
  return zoom <= (previous ? 0.85 : 0.76) ? zoom : 0
}

// Vue Flow 逐帧平移。只在越过缓冲区的一部分时，更新需要挂载的节点集合。
// 最大步长 9% + 反向时的预测误差 8% 小于总览每侧 20% 的缓冲区。
export function sampleProjection(previous, { x, y, zoom }, { width, height }, time, tab) {
  const sample = { x, y, zoom, anchorX: x, anchorY: y, time, tab, width, height }
  if (!previous || previous.tab !== tab || previous.zoom !== zoom ||
      previous.width !== width || previous.height !== height || !width || !height) return sample
  const dx = x - previous.anchorX
  const dy = y - previous.anchorY
  if (Math.abs(dx) < width * 0.09 && Math.abs(dy) < height * 0.09) return previous
  if (Math.abs(dx) >= width || Math.abs(dy) >= height) return sample

  const lead = 120 / Math.max(16, time - previous.time)
  sample.x += Math.max(-width * 0.08, Math.min(width * 0.08, dx * lead))
  sample.y += Math.max(-height * 0.08, Math.min(height * 0.08, dy * lead))
  return sample
}

// 总览下卡片间距可能小于吸附半径，直接命中的卡片优先于相邻端口。
export function resolveOverviewSnap(snap, pointed, sourceId) {
  if (pointed && pointed.id !== sourceId && pointed.type !== 'group' && pointed.id !== snap?.nodeId) return null
  return snap
}
