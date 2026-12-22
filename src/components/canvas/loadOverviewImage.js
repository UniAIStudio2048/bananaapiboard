import { enqueueCanvasImage } from '../../utils/canvasMediaBudget.js'

// 首次展示直接在原元素解码；同一素材切档时，等新图就绪再替换旧图。
export function loadOverviewImage(img, url, originalUrl, createImage = () => new Image()) {
  let cancelled = false
  let target
  function load(src) {
    if (typeof target.decode === 'function') {
      target.src = src
      return target.decode()
    }
    return new Promise((resolve, reject) => {
      target.onload = resolve
      target.onerror = reject
      target.src = src
    })
  }
  const release = enqueueCanvasImage(async () => {
    target = img.src ? createImage() : img
    let src = url
    try {
      try {
        await load(src)
      } catch {
        if (cancelled || target !== img) return
        src = originalUrl(url)
        if (!src || src === url) return
        await load(src).catch(() => {})
      }
      if (!cancelled && target !== img) img.src = src
    } finally {
      release()
    }
  })
  return (keepCurrent = false) => {
    cancelled = true
    if (target) target.onload = target.onerror = null
    if (target && target !== img) target.removeAttribute?.('src')
    if (!keepCurrent) img.removeAttribute('src')
    release()
  }
}
