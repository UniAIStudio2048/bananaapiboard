/**
 * 前端图片压缩工具
 * 在上传前自动压缩大图片，减少上传体积和时间
 */

const DEFAULT_OPTIONS = {
  maxLongSide: 1280,
  quality: 0.85,
  minQuality: 0.3,
  maxSizeMB: 10,
  mimeType: 'image/jpeg',
  preservePng: true,
  maxPixels: 0
}

export function getImageFileDimensions(file) {
  if (!file?.type?.startsWith('image/')) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: img.naturalWidth || img.width, height: img.naturalHeight || img.height })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}

/**
 * 压缩单张图片
 * @param {File} file - 原始文件
 * @param {Object} options - 压缩选项
 * @returns {Promise<File>} 压缩后的文件
 */
export async function compressImage(file, options = {}) {
  if (!file.type.startsWith('image/')) return file
  // Animated GIFs are resized by Sharp before model submission to retain all frames.
  if (file.type === 'image/gif') return file

  if (!options.maxLongSide && !options.maxPixels && file.size <= Math.min(options.maxSizeMB || 10, 10) * 1024 * 1024) return file
  const opts = { ...DEFAULT_OPTIONS, ...options }
  const maxBytes = Math.min(opts.maxSizeMB, 10) * 1024 * 1024
  const maxSide = Math.min(opts.maxLongSide, 4096)
  const img = new Image()
  const url = URL.createObjectURL(file)
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = () => reject(new Error('无法读取图片，请更换图片后重试'))
      img.src = url
    })
    const width = img.naturalWidth || img.width
    const height = img.naturalHeight || img.height
    let scale = Math.min(1, maxSide / Math.max(width, height))
    if (opts.maxPixels > 0) scale = Math.min(scale, Math.sqrt(opts.maxPixels / (width * height)))
    if (scale === 1 && file.size <= maxBytes) return file

    const canvas = document.createElement('canvas')
    const outputType = opts.preservePng && file.type === 'image/png' ? 'image/png'
      : file.type === 'image/webp' ? 'image/webp' : opts.mimeType
    for (let attempt = 0; attempt < 10; attempt++) {
      canvas.width = Math.max(1, Math.floor(width * scale))
      canvas.height = Math.max(1, Math.floor(height * scale))
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
      const quality = Math.max(opts.minQuality, opts.quality - attempt * 0.08)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, outputType, quality))
      if (!blob) break
      if (blob.size <= maxBytes) {
        const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1]
        const name = blob.type === file.type ? file.name : file.name.replace(/\.[^.]+$/, '') + '.' + ext
        return new File([blob], name, { type: blob.type, lastModified: file.lastModified })
      }
      scale *= Math.min(0.9, Math.sqrt(maxBytes / blob.size) * 0.95)
    }
    throw new Error('图片压缩失败，请更换图片后重试')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * 批量压缩图片
 * @param {File[]} files - 文件列表
 * @param {Object} options - 压缩选项
 * @returns {Promise<File[]>} 压缩后的文件列表
 */
export async function compressImages(files, options = {}) {
  return Promise.all(files.map(f => compressImage(f, options)))
}
