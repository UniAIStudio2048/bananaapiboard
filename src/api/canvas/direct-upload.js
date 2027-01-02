import { t as translateUi } from '../../i18n/index.js'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { useTeamStore } from '@/stores/team'
import { compressImage, getImageFileDimensions } from '@/utils/imageCompress'
import { createCanvasDirectUploader } from '@/utils/canvasDirectUpload'
import { createCanvasUploadCheckpointStore } from '@/utils/canvasUploadCheckpoint'
import { createCanvasUploadCancellationRegistry } from './canvasUploadCancellation.js'

function authHeaders() {
  const token = localStorage.getItem('token')
  return {
    'Content-Type': 'application/json',
    ...getTenantHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
}

async function apiFetch(path, options = {}) {
  const rawBody = options.rawBody === true
  const response = await fetch(getApiUrl(path), {
    method: options.method || 'GET',
    credentials: 'include',
    headers: authHeaders(),
    body: rawBody ? options.body : (options.body == null ? undefined : JSON.stringify(options.body)),
    signal: options.signal
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || translateUi('uiMessages.mb32003bfa97f', { value1: (response.status) }))
    error.code = payload.error || 'canvas_upload_api_failed'
    error.status = response.status
    throw error
  }
  return payload
}

function directFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    credentials: 'omit'
  })
}

const uploader = createCanvasDirectUploader({
  apiFetch,
  directFetch,
  checkpointStore: createCanvasUploadCheckpointStore()
})
const uploadCancellation = createCanvasUploadCancellationRegistry()

export function cancelCanvasUpload(nodeId, tabId) {
  return uploadCancellation.cancel(nodeId, tabId)
}

export function cancelAllCanvasUploads() {
  uploadCancellation.cancelAll()
}

function currentSpaceOptions(options) {
  if (options.spaceType) return options
  try {
    const space = useTeamStore().getSpaceParams('current')
    return {
      ...options,
      spaceType: space.spaceType,
      teamId: space.teamId || null
    }
  } catch {
    return options
  }
}

export async function uploadCanvasFile(file, mediaType, options = {}) {
  if (!['image', 'video', 'audio'].includes(mediaType)) {
    throw new Error(translateUi('uiMessages.m0b7b2c2a0831', { value1: (mediaType) }))
  }
  const controller = uploadCancellation.begin(options.nodeId, options.tabId)
  const abortUpload = () => controller.abort()
  if (options.signal?.aborted) abortUpload()
  else options.signal?.addEventListener('abort', abortUpload, { once: true })

  try {
    if (mediaType === 'image') {
      controller.signal.throwIfAborted()
      // Canvas would flatten an animated GIF. Send oversized GIFs to Sharp before storage.
      if (file.type === 'image/gif') {
        const size = await getImageFileDimensions(file)
        if (!size || Math.max(size.width, size.height) > 4096 || file.size > 10 * 1024 * 1024) {
          const body = new FormData()
          body.append('images', file)
          const headers = authHeaders()
          delete headers['Content-Type']
          const response = await fetch(getApiUrl('/api/images/upload'), {
            method: 'POST', credentials: 'include', headers, body, signal: controller.signal
          })
          const data = await response.json()
          if (!response.ok || !data.urls?.[0]) throw new Error(data.message || 'canvas_upload_api_failed')
          return { url: data.urls[0], contentType: file.type, isCloud: /^https?:/.test(data.urls[0]) }
        }
      }
      file = await compressImage(file, { maxLongSide: 4096 })
      controller.signal.throwIfAborted()
    }
    const result = await uploader.upload(file, {
      ...currentSpaceOptions(options),
      mediaType,
      signal: controller.signal
    })
    return {
      url: result.url,
      status: result.status,
      isCloud: true,
      assetId: result.assetId,
      uploadId: result.uploadId,
      key: result.key,
      contentType: result.contentType,
      size: result.size
    }
  } finally {
    options.signal?.removeEventListener('abort', abortUpload)
    uploadCancellation.finish(options.nodeId, options.tabId, controller)
  }
}

// Wan3 参考文档使用独立入口，避免变更现有图片、视频和音频上传的兼容范围。
export async function uploadCanvasDocument(file, options = {}) {
  const controller = uploadCancellation.begin(options.nodeId, options.tabId)
  const abortUpload = () => controller.abort()
  if (options.signal?.aborted) abortUpload()
  else options.signal?.addEventListener('abort', abortUpload, { once: true })

  try {
    const result = await uploader.upload(file, {
      ...currentSpaceOptions(options),
      mediaType: 'document',
      signal: controller.signal
    })
    return {
      url: result.url,
      status: result.status,
      isCloud: true,
      assetId: result.assetId,
      uploadId: result.uploadId,
      key: result.key,
      contentType: result.contentType,
      size: result.size
    }
  } finally {
    options.signal?.removeEventListener('abort', abortUpload)
    uploadCancellation.finish(options.nodeId, options.tabId, controller)
  }
}
