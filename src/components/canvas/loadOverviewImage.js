import { enqueueCanvasImage } from '../../utils/canvasMediaBudget.js'

// 总览尺寸固定，直接在最终显示的元素上解码，不再为每张小图创建预加载器。
export function loadOverviewImage(img, url, originalUrl) {
  let cancelled = false
  async function load(src) {
    if (typeof img.decode === 'function') {
      img.src = src
      return img.decode()
    }
    return new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = src
    })
  }
  const release = enqueueCanvasImage(async () => {
    try {
      await load(url)
    } catch {
      if (cancelled) return
      const original = originalUrl(url)
      if (original && original !== url) await load(original).catch(() => {})
    } finally {
      release()
    }
  })
  return () => {
    cancelled = true
    img.onload = img.onerror = null
    img.removeAttribute('src')
    release()
  }
}
