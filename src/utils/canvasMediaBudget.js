// 只处理海外公开图片。签名、下载和外部来源保持原样。
export function canvasDisplayUrl(url, width, host = import.meta.env?.VITE_CANVAS_THUMB_HOST) {
  if (!host || !width || typeof url !== 'string' || !url.startsWith('https://' + host + '/')) return url
  if (/[?#]/.test(url) || !/\.(?:jpe?g|png|webp|avif)$/i.test(url)) return url
  const path = url.slice(('https://' + host).length).replace(/^\/cdn-cgi\/image\/[^/]+\//, '/')
  return `https://${host}/cdn-cgi/image/width=${width},fit=scale-down,format=webp,quality=80${path}`
}

const overviewTypes = new Set([
  'image', 'image-input', 'image-gen', 'image-to-image', 'text-to-image',
  'video', 'video-input', 'video-gen', 'image-to-video', 'text-to-video'
])

export function canUseOverview({ type, data, selected, dragging, resizing }) {
  return overviewTypes.has(type) && !selected && !dragging && !resizing &&
    !data?.isUploading && !data?.needsFrameExtraction && !data?.uploadFailed &&
    !['processing', 'running', 'pending', 'queued', 'error'].includes(data?.status)
}

const waiting = new Set()
let active = 0

// 每个页面共享四个下载/解码名额。返回的函数既能取消排队，也能释放已占用的名额。
export function enqueueCanvasImage(start) {
  let done = false
  const run = () => {
    active++
    start()
  }
  if (active < 4) run()
  else waiting.add(run)
  return () => {
    if (done) return
    done = true
    if (waiting.delete(run)) return
    active--
    // 等当前批次的卸载完成，避免切后台时逐一启动即将取消的下载。
    if (waiting.size) queueMicrotask(() => {
      if (active >= 4 || !waiting.size) return
      const next = waiting.values().next().value
      waiting.delete(next)
      next()
    })
  }
}
