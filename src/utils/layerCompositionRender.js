import { isEditableTextLayer, layerColorFilter, layerColorValues } from './layerComposition.js'
import { loadLayerTextFont, paintLayerText } from './layerText.js'
import { loadStoryboardImageForCanvas } from './storyboardCanvasImage.js'

function createContext(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas rendering is unavailable')
  return context
}

async function loadLayerImage(layer) {
  if (isEditableTextLayer(layer)) {
    const context = createContext(layer.width, layer.height)
    paintLayerText(context, layer, await loadLayerTextFont(layer))
    return context.canvas
  }

  const image = await loadStoryboardImageForCanvas(layer.url)
  const filter = layerColorFilter(layer)
  if (filter === 'none') return image

  const context = createContext(layer.width, layer.height)
  const { width, height } = context.canvas
  if (typeof context.filter === 'string') {
    context.filter = filter
    context.drawImage(image, 0, 0, width, height)
    return context.canvas
  }

  // Safari versions without Canvas 2D filters can still render the same filters in SVG.
  context.drawImage(image, 0, 0, width, height)
  const { hue, saturation, brightness } = layerColorValues(layer)
  const transfer = ['R', 'G', 'B'].map(channel => `<feFunc${channel} type="linear" slope="${brightness / 100}"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <filter id="color" color-interpolation-filters="sRGB">
      <feColorMatrix type="hueRotate" values="${hue}"/>
      <feColorMatrix type="saturate" values="${saturation / 100}"/>
      <feComponentTransfer>${transfer}</feComponentTransfer>
    </filter>
    <image width="${width}" height="${height}" href="${context.canvas.toDataURL()}" filter="url(#color)"/>
  </svg>`
  return loadStoryboardImageForCanvas(`data:image/svg+xml,${encodeURIComponent(svg)}`)
}

function drawLayer(context, image, layer, left = 0, top = 0) {
  const { x, y, width, height, rotation, flipX, flipY } = layer
  context.save()
  context.translate(x + width / 2 - left, y + height / 2 - top)
  context.rotate((rotation || 0) * Math.PI / 180)
  context.scale(flipX ? -1 : 1, flipY ? -1 : 1)
  context.drawImage(image, -width / 2, -height / 2, width, height)
  context.restore()
}

function renderedPsdLayer(image, layer) {
  const { x, y, width, height, rotation } = layer
  const angle = (rotation || 0) * Math.PI / 180
  const halfWidth = (Math.abs(width * Math.cos(angle)) + Math.abs(height * Math.sin(angle))) / 2
  const halfHeight = (Math.abs(width * Math.sin(angle)) + Math.abs(height * Math.cos(angle))) / 2
  const cx = x + width / 2
  const cy = y + height / 2
  const left = Math.floor(cx - halfWidth + 1e-8)
  const top = Math.floor(cy - halfHeight + 1e-8)
  const context = createContext(Math.ceil(cx + halfWidth - 1e-8) - left, Math.ceil(cy + halfHeight - 1e-8) - top)
  drawLayer(context, image, layer, left, top)
  return { name: layer.label, left, top, canvas: context.canvas, hidden: layer.visible === false }
}

async function renderComposition(composition, children, names = {}) {
  const context = createContext(composition.width, composition.height)
  const { width, height } = context.canvas
  const { background } = composition
  const layers = background?.url
    ? [{ ...background, x: 0, y: 0, width, height, label: names.background }, ...composition.layers]
    : composition.layers
  for (const layer of layers) {
    if (!layer.url && !isEditableTextLayer(layer)) continue
    if (!children && layer.visible === false) continue
    const image = await loadLayerImage(layer)
    if (layer.visible !== false) drawLayer(context, image, layer)
    if (children) children.push(renderedPsdLayer(image, { ...layer, label: layer.label || names.layer }))
  }
  return context.canvas
}

function asPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png')
  })
}

export async function renderLayerPng(layer) {
  const image = await loadLayerImage(layer)
  const context = createContext(layer.width, layer.height)
  context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height)
  return asPng(context.canvas)
}

export async function renderLayerCompositionPng(composition) {
  return asPng(await renderComposition(composition))
}

export async function renderLayerCompositionPsd(composition, names) {
  const { writePsdUint8Array } = await import('ag-psd')
  const children = []
  const canvas = await renderComposition(composition, children, names)
  const { width, height } = canvas
  const buffer = writePsdUint8Array({ width, height, canvas, children }, { trimImageData: true })
  return new Blob([buffer], { type: 'image/vnd.adobe.photoshop' })
}
