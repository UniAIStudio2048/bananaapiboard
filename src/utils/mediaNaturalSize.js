// 节点标题右侧显示的原图分辨率：按原图地址测量并缓存，避免重复下载。
const sizeCache = new Map()

export function formatResolution(width, height) {
  const w = Math.round(Number(width))
  const h = Math.round(Number(height))
  return w > 0 && h > 0 ? `${w} × ${h}` : ''
}

export function loadImageNaturalSize(url, { createImage = () => new Image() } = {}) {
  if (!url) return Promise.resolve(null)
  if (sizeCache.has(url)) return sizeCache.get(url)
  const pending = new Promise(resolve => {
    const image = createImage()
    image.decoding = 'async'
    image.onload = () => resolve(image.naturalWidth > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : null)
    image.onerror = () => {
      sizeCache.delete(url)
      resolve(null)
    }
    image.src = url
  })
  sizeCache.set(url, pending)
  return pending
}
