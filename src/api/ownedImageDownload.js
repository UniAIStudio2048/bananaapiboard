import { getTenantId } from '@/config/tenant'
import { privateImageResultPath } from '../utils/privateCanvasImage.js'
import { startStreamDownload, triggerBlobDownload } from './client.js'

export async function downloadCanvasImageFile(url, filename, data) {
  const path = privateImageResultPath(url, data, getTenantId())
  if (!path.includes('/images/ft-owned-')) return startStreamDownload(url, filename)
  const token = localStorage.getItem('token')
  if (!token) throw new Error('image_session_required')
  const response = await fetch(path, {
    headers: { Authorization: 'Bearer ' + token },
    credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer'
  })
  if (response.status !== 200 || response.headers.get('content-type') !== 'image/png') {
    throw new Error('image_download_failed')
  }
  const blob = await response.blob()
  if (!blob.size || token !== localStorage.getItem('token')) throw new Error('image_download_failed')
  triggerBlobDownload(blob, filename)
}
