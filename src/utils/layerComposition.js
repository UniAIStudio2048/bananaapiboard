// 图层分离结果（layerComposition）的纯数据操作，坐标均为原图像素。
const MIN_LAYER_SIZE = 4

export function buildLayerComposition(result = {}, extra = {}) {
  return {
    status: 'ready',
    width: Number(result.width) || 1,
    height: Number(result.height) || 1,
    sourceUrl: result.sourceUrl || '',
    background: result.background?.url
      ? { url: result.background.url, visible: true, fallback: result.background.fallback === true }
      : null,
    layers: (result.layers || []).map((layer, index) => normalizeLayer(layer, index)),
    failedLayers: Array.isArray(result.failedLayers) ? result.failedLayers : [],
    ...extra
  }
}

export function normalizeLayer(layer = {}, index = 0) {
  return {
    id: String(layer.id || `layer_${index + 1}`),
    label: String(layer.label || ''),
    type: layer.type || 'object',
    text: String(layer.text || ''),
    description: String(layer.description || ''),
    url: String(layer.url || ''),
    x: Number(layer.x) || 0,
    y: Number(layer.y) || 0,
    width: Math.max(MIN_LAYER_SIZE, Number(layer.width) || MIN_LAYER_SIZE),
    height: Math.max(MIN_LAYER_SIZE, Number(layer.height) || MIN_LAYER_SIZE),
    rotation: Number(layer.rotation) || 0,
    flipX: layer.flipX === true,
    flipY: layer.flipY === true,
    visible: layer.visible !== false
  }
}

// layers 数组从底到顶排列：up/down 交换相邻，top/bottom 移到两端
export function reorderLayer(layers, id, direction) {
  const index = layers.findIndex(layer => layer.id === id)
  if (index < 0) return layers
  const next = layers.slice()
  const [layer] = next.splice(index, 1)
  const target = {
    up: Math.min(layers.length - 1, index + 1),
    down: Math.max(0, index - 1),
    top: layers.length - 1,
    bottom: 0
  }[direction]
  if (target === undefined || target === index) return layers
  next.splice(target, 0, layer)
  return next
}

export function duplicateLayer(layers, id, offset = 24) {
  const index = layers.findIndex(layer => layer.id === id)
  if (index < 0) return { layers, id: null }
  const source = layers[index]
  const copy = { ...source, id: `${source.id.replace(/_copy\d+$/, '')}_copy${Date.now().toString(36)}`, x: source.x + offset, y: source.y + offset }
  const next = layers.slice()
  next.splice(index + 1, 0, copy)
  return { layers: next, id: copy.id }
}

export function updateLayer(layers, id, patch) {
  return layers.map(layer => layer.id === id ? { ...layer, ...(typeof patch === 'function' ? patch(layer) : patch) } : layer)
}

// 等比缩放到画布内并居中
export function fitLayerToCanvas(layer, canvasWidth, canvasHeight) {
  const scale = Math.min(canvasWidth / layer.width, canvasHeight / layer.height)
  const width = Math.round(layer.width * scale)
  const height = Math.round(layer.height * scale)
  return { ...layer, width, height, x: Math.round((canvasWidth - width) / 2), y: Math.round((canvasHeight - height) / 2) }
}

// 拖动四角缩放：默认保持比例，对角固定。dx/dy 为原图像素增量。
export function resizeLayerFromCorner(start, corner, dx, dy, keepRatio = true) {
  const signX = corner.includes('left') ? -1 : 1
  const signY = corner.includes('top') ? -1 : 1
  let width = Math.max(MIN_LAYER_SIZE, start.width + signX * dx)
  let height = Math.max(MIN_LAYER_SIZE, start.height + signY * dy)
  if (keepRatio) {
    const ratio = start.width / start.height
    const scale = Math.max(width / start.width, height / start.height)
    width = Math.max(MIN_LAYER_SIZE, start.width * scale)
    height = Math.max(MIN_LAYER_SIZE, width / ratio)
  }
  const x = signX < 0 ? start.x + start.width - width : start.x
  const y = signY < 0 ? start.y + start.height - height : start.y
  return { ...start, x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

export function rotateLayer(layer, degrees = 90) {
  return { ...layer, rotation: (((Number(layer.rotation) || 0) + degrees) % 360 + 360) % 360 }
}

// 提交合并时只带服务端需要的字段
export function toMergePayload(composition) {
  return {
    width: composition.width,
    height: composition.height,
    background: composition.background ? { url: composition.background.url, visible: composition.background.visible !== false } : null,
    layers: composition.layers.map(({ url, x, y, width, height, rotation, flipX, flipY, visible }) => ({ url, x, y, width, height, rotation, flipX, flipY, visible }))
  }
}

export function layerTransformStyle(layer, scale) {
  return {
    left: `${layer.x * scale}px`,
    top: `${layer.y * scale}px`,
    width: `${layer.width * scale}px`,
    height: `${layer.height * scale}px`,
    transform: `rotate(${layer.rotation || 0}deg) scale(${layer.flipX ? -1 : 1}, ${layer.flipY ? -1 : 1})`
  }
}
