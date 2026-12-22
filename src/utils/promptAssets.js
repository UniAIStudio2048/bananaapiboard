import { getCanvasNodeMedia } from './canvasDirectory.js'

function canReference(asset) {
  if (asset?.type === 'text') return !!asset.content?.trim()
  return ['image', 'video', 'audio'].includes(asset?.type) && !!asset.url
}

export async function loadPromptAssets(getAssets, type, space, pageSize = 100, cancelled = () => false) {
  const items = new Map()
  for (let page = 1; !cancelled(); page++) {
    const { assets = [] } = await getAssets({ ...space, type, page, pageSize })
    const before = items.size
    for (const asset of assets) items.set(asset.id, asset)
    if (assets.length < pageSize || before === items.size) break
  }
  return [...items.values()].filter(asset => asset.type === type && canReference(asset))
}

export function groupPromptAssets(assets) {
  const groups = new Map()
  for (const asset of assets) {
    const tags = new Set((asset.tags || []).map(tag => tag.trim()).filter(Boolean))
    if (!tags.size) tags.add('未分类')
    for (const name of tags) {
      if (!groups.has(name)) groups.set(name, [])
      groups.get(name).push(asset)
    }
  }
  return [{ name: '全部', items: assets }, ...Array.from(groups, ([name, items]) => ({ name, items }))]
}

export function connectPromptAsset(store, targetId, asset, insert) {
  const target = store.nodes.find(node => node.id === targetId)
  if (!target || target.data?.readonly || !canReference(asset)) return null

  // 不能把目标自身或其下游节点复用为输入。
  const downstream = new Set([targetId])
  const outgoing = new Map()
  for (const edge of store.edges) {
    if (!outgoing.has(edge.source)) outgoing.set(edge.source, [])
    outgoing.get(edge.source).push(edge.target)
  }
  for (const id of downstream) {
    for (const child of outgoing.get(id) || []) downstream.add(child)
  }
  const incoming = new Set(store.edges.filter(e => e.target === targetId).map(e => e.source))
  const matches = store.nodes.filter(node => {
    if (downstream.has(node.id)) return false
    const media = getCanvasNodeMedia(node)
    if (media?.kind !== asset.type) return false
    return asset.type === 'text'
      ? node.data.assetId === asset.id && media.text === asset.content.trim()
      : media.url === asset.url
  })
  let source = matches.find(node => incoming.has(node.id)) || matches.find(node => node.data.assetId === asset.id) || matches[0]
  if (!source) {
    const x = target.position.x - 500
    let y = target.position.y
    const column = store.nodes.filter(node => Math.abs(node.position?.x - x) < 420)
      .sort((a, b) => a.position.y - b.position.y)
    for (const node of column) {
      const bottom = node.position.y + (node.dimensions?.height || node.data?.height || 320) + 40
      if (node.position.y < y + 360 && bottom > y) y = bottom
    }
    source = insert(asset, { x, y })
  }
  if (!source) return null
  if (!incoming.has(source.id)) {
    store.addEdge({ source: source.id, target: targetId, sourceHandle: 'output', targetHandle: 'input' })
  }
  store.selectNode(targetId)
  return source
}
