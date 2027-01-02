import { t as translateUi } from '../i18n/index.js'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { logApiRequest, logApiResponse, logApiError, logAuth, logUserAction } from '@/utils/logger'
import { createPromptSafetyError } from '@/utils/promptSafetyError'
import { createInflightRequestCache } from '@/utils/inflightRequestCache'
import { isLocalSeedRequest } from './localSeedGeneration.js'
import {
  buildDirectCdnDownloadUrl,
  buildMediaProxyDownloadPath,
  buildStreamDownloadPath,
  cleanCosCdnDownloadUrl,
  cleanStreamDownloadUrl,
  isCanvasDirectCdnDownloadUrl,
  isDirectCdnDownloadUrl
} from './downloadRouting.js'

let KEY = ''
export function setApiKey(k) { KEY = k || '' }
export function getApiKey() { return KEY }

// 仅在当前页面短暂复用登录或 /me 的服务端确认，不从本地存储恢复认证结论。
let canvasAuth = null
export function hasRecentCanvasAuth(token) {
  return !!canvasAuth && canvasAuth.token === token && Date.now() < canvasAuth.expiresAt
    && token === localStorage.getItem('token')
    && canvasAuth.id === localStorage.getItem('user_id')
    && canvasAuth.id === localStorage.getItem('userId')
    && canvasAuth.username === localStorage.getItem('username')
}

export function persistAuthSession(token, user = null, { verified = false } = {}) {
  const previousToken = localStorage.getItem('token')
  canvasAuth = verified && token && user?.id && user.username
    ? { token, id: String(user.id), username: user.username, expiresAt: Date.now() + 60000 }
    : null

  if (token) {
    localStorage.setItem('token', token)
  } else {
    localStorage.removeItem('token')
  }

  if (user && typeof user === 'object') {
    localStorage.setItem('user', JSON.stringify(user))
    localStorage.setItem('username', user.username || '')
    localStorage.setItem('avatar', user.avatar || '')
    localStorage.setItem('user_id', user.id || '')
    localStorage.setItem('userId', user.id || '')
    // 用户分组（套餐折扣）倍率随用户信息更新，通知画布节点重新计算预估积分
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('auth-user-updated'))
  } else {
    localStorage.removeItem('user')
    localStorage.removeItem('username')
    localStorage.removeItem('avatar')
    localStorage.removeItem('user_id')
    localStorage.removeItem('userId')
  }

  if (token !== previousToken) invalidateMeCache()

  if (token && token !== previousToken && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('auth-session-updated'))
  }
}

export function clearAuthSession() {
  canvasAuth = null
  invalidateMeCache()
  localStorage.removeItem('token')
  localStorage.removeItem('user')
  localStorage.removeItem('username')
  localStorage.removeItem('avatar')
  localStorage.removeItem('user_id')
  localStorage.removeItem('userId')
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('auth-session-cleared'))
  }
}

// 获取带租户标识的请求头
function getHeaders(options = {}) {
  const token = localStorage.getItem('token')
  return {
    ...getTenantHeaders(),
    ...(options.json ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.extra
  }
}

export async function generateImage(payload) {
  const startTime = Date.now()
  const body = { ...payload, response_format: 'url' }
  const url = getApiUrl('/api/images/generate')
  
  logApiRequest('POST', '/api/images/generate', { 
    model: body.model, 
    aspect_ratio: body.aspect_ratio, 
    image_size: body.image_size,
    prompt_length: body.prompt?.length,
    has_reference_images: !!body.image?.length
  })
  
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: getHeaders({ json: true }),
      body: JSON.stringify(body)
    })
    
    const duration = Date.now() - startTime
    
    if (!r.ok) {
      const e = new Error('generate_failed')
      e.status = r.status
      try { 
        const errorData = await r.json()
        e.body = errorData
        e.message = errorData.message || errorData.error || 'generate_failed'
      } catch {
        try { e.body = await r.text() } catch {}
      }
      logApiError('POST', '/api/images/generate', e, { model: body.model })
      throw e
    }
    
    const j = await r.json()
    logApiResponse('POST', '/api/images/generate', r.status, duration, { 
      task_id: j.task_id || j.id,
      status: j.status
    })
    return j
  } catch (e) {
    if (!e.status) {
      logApiError('POST', '/api/images/generate', e, { model: body.model })
    }
    throw e
  }
}

export async function uploadImages(files, { onProgress, timeout = 120000 } = {}) {
  const form = new FormData()
  for (const f of files.slice(0, 9)) form.append('images', f)
  const token = localStorage.getItem('token')

  // 如果需要进度回调，使用 XMLHttpRequest
  if (onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', getApiUrl('/api/images/upload'))

      // 设置请求头
      const headers = getTenantHeaders()
      Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v))
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)

      // 超时
      xhr.timeout = timeout
      xhr.ontimeout = () => reject(new Error('upload_timeout'))

      // 进度
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress({ loaded: e.loaded, total: e.total, percent: Math.round(e.loaded / e.total * 100) })
        }
      }

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const j = JSON.parse(xhr.responseText)
            resolve(j.urls || [])
          } catch { reject(new Error('parse_error')) }
        } else {
          reject(new Error('upload_failed'))
        }
      }

      xhr.onerror = () => reject(new Error('upload_failed'))
      xhr.send(form)
    })
  }

  // 无进度回调时使用 fetch + AbortController
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeout)

  try {
    const r = await fetch(getApiUrl('/api/images/upload'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: form,
      signal: controller.signal
    })
    clearTimeout(timeoutId)
    if (!r.ok) throw new Error('upload_failed')
    const j = await r.json()
    return j.urls || []
  } catch (e) {
    clearTimeout(timeoutId)
    if (e.name === 'AbortError') throw new Error('upload_timeout')
    throw e
  }
}

/**
 * 判断是否是七牛云 CDN URL（可以直接下载，不需要走后端代理）
 * @param {string} url - 要检查的 URL
 * @returns {boolean}
 */
export function isQiniuCdnUrl(url) {
  if (!url || typeof url !== 'string') return false
  return url.includes('files.nananobanana.cn') ||  // 项目的七牛云 CDN 域名
         url.includes('oss.nananobanana.cn') ||    // 项目的七牛云源站域名
         url.includes('qiniucdn.com') || 
         url.includes('clouddn.com') || 
         url.includes('qnssl.com') ||
         url.includes('qbox.me')
}

/**
 * 🔧 生成七牛云缩略图 URL（用于列表显示，节省 CDN 流量）
 * 使用七牛云图片处理服务生成小尺寸 WebP 格式缩略图
 * 
 * @param {string} url - 原图 URL
 * @param {number} width - 缩略图宽度（默认 400px）
 * @param {string} format - 输出格式（默认 webp，体积最小）
 * @returns {string} 缩略图 URL
 */
export function getQiniuThumbnailUrl(url, width = 400, format = 'webp') {
  if (!url || typeof url !== 'string') return url
  
  // 只对七牛云 URL 进行处理
  if (!isQiniuCdnUrl(url)) return url
  
  // 先获取原图 URL（去除可能已有的处理参数）
  const originalUrl = getQiniuOriginalUrl(url)
  
  // 添加七牛云图片处理参数
  // imageView2/2/w/400 - 等比缩放，宽度限制为 400px
  // format/webp - 转 WebP 格式，体积更小（比 JPEG 小 25-35%）
  const separator = originalUrl.includes('?') ? '|' : '?'
  return `${originalUrl}${separator}imageView2/2/w/${width}/format/${format}`
}

/**
 * 获取七牛云原图 URL（去除所有图片处理参数）
 * 七牛云图片处理参数格式：
 * - ?imageView2/... - 图片基本处理
 * - ?imageMogr2/... - 图片高级处理
 * - |imageView2/... - 管道操作（多个处理连接）
 * - ?imageInfo - 获取图片信息
 * - ?exif - 获取EXIF信息
 * - ?attname=xxx - 下载时的文件名（这个需要保留）
 * 
 * @param {string} url - 可能包含处理参数的七牛云 URL
 * @returns {string} 原图 URL（不含处理参数，但保留 attname）
 */
export function getQiniuOriginalUrl(url) {
  if (!url || typeof url !== 'string') return url
  
  // 如果不是七牛云 URL，直接返回
  if (!isQiniuCdnUrl(url)) return url
  
  // 分离基础 URL 和查询参数
  const questionMarkIndex = url.indexOf('?')
  if (questionMarkIndex === -1) {
    // 没有查询参数，检查管道操作符
    const pipeIndex = url.indexOf('|')
    if (pipeIndex !== -1) {
      return url.substring(0, pipeIndex)
    }
    return url
  }
  
  const baseUrl = url.substring(0, questionMarkIndex)
  const queryString = url.substring(questionMarkIndex + 1)
  
  // 检查是否有管道操作符（在查询参数之后）
  // 例如: ?xxx|imageView2/... 或 ?imageView2/...|imageMogr2/...
  const cleanQueryString = queryString.split('|')[0]
  
  // 解析查询参数，只保留 attname 参数
  const params = new URLSearchParams(cleanQueryString)
  const attname = params.get('attname')
  
  // 检查查询参数是否以图片处理指令开头
  const imageProcessingPrefixes = [
    'imageView2', 'imageMogr2', 'imageInfo', 'exif', 
    'watermark', 'roundPic', 'imageAve', 'imageslim'
  ]
  
  const firstParam = cleanQueryString.split('&')[0]
  const isImageProcessing = imageProcessingPrefixes.some(prefix => 
    firstParam.startsWith(prefix) || firstParam.startsWith(prefix + '/')
  )
  
  // 如果是图片处理参数，返回不带参数的基础 URL
  // 如果有 attname，单独保留
  if (isImageProcessing) {
    return attname ? `${baseUrl}?attname=${encodeURIComponent(attname)}` : baseUrl
  }
  
  // 不是图片处理参数，但可能混合了其他参数和图片处理
  // 过滤掉图片处理相关的参数
  const filteredParams = []
  for (const [key, value] of params.entries()) {
    const isProcessingParam = imageProcessingPrefixes.some(prefix => 
      key.startsWith(prefix) || key === 'format'
    )
    if (!isProcessingParam) {
      filteredParams.push(`${key}=${encodeURIComponent(value)}`)
    }
  }
  
  if (filteredParams.length > 0) {
    return `${baseUrl}?${filteredParams.join('&')}`
  }
  
  return baseUrl
}

/**
 * 构建七牛云强制下载 URL（使用 attname 参数）
 * 会先去除图片处理参数，确保下载原图
 * @param {string} url - 七牛云 URL
 * @param {string} filename - 下载时的文件名
 * @returns {string}
 */
export function buildQiniuForceDownloadUrl(url, filename) {
  if (!url || !filename) return url
  
  // 🔧 修复：先去除图片处理参数，确保下载原图
  const originalUrl = getQiniuOriginalUrl(url)
  
  // 🔧 修复：确保 attname 的扩展名和原文件一致，避免 .jpg 文件用 .png 扩展名下载
  const correctedFilename = correctFilenameExtension(filename, originalUrl)
  
  const separator = originalUrl.includes('?') ? '&' : '?'
  return `${originalUrl}${separator}attname=${encodeURIComponent(correctedFilename)}`
}

/**
 * 修正下载文件名的扩展名，使其与原始 URL 的文件扩展名保持一致
 * 例如：原始 URL 是 xxx.jpg，但传入 filename 是 image_xxx.png → 修正为 image_xxx.jpg
 * @param {string} filename - 期望的文件名
 * @param {string} url - 原始文件 URL
 * @returns {string} 修正扩展名后的文件名
 */
function correctFilenameExtension(filename, url) {
  if (!filename || !url) return filename
  
  // 从 URL 中提取原始扩展名（去掉查询参数后）
  const urlPath = url.split('?')[0]
  const urlExtMatch = urlPath.match(/\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|mp3|wav|ogg|svg)$/i)
  if (!urlExtMatch) return filename
  
  const urlExt = urlExtMatch[0].toLowerCase() // e.g., '.jpg'
  
  // 从 filename 中提取扩展名
  const fnExtMatch = filename.match(/\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|mp3|wav|ogg|svg)$/i)
  if (!fnExtMatch) {
    // filename 没有扩展名，直接追加 URL 的扩展名
    return filename + urlExt
  }
  
  const fnExt = fnExtMatch[0].toLowerCase()
  
  // 如果扩展名不一致，替换为 URL 的扩展名
  if (fnExt !== urlExt) {
    return filename.replace(/\.(jpg|jpeg|png|gif|webp|mp4|webm|mov|mp3|wav|ogg|svg)$/i, urlExt)
  }
  
  return filename
}

/**
 * 构建图片下载 URL
 * - 七牛云 URL：直接使用 attname 参数下载（节省服务器出站流量）
 * - 本地文件：使用后端下载接口
 * - 其他外部 URL：走后端代理下载（解决跨域问题）
 * 
 * 🔧 修复：所有情况下都确保下载原图，去除压缩/处理参数
 * @param {string} url - 要下载的资源 URL
 * @param {string} filename - 下载时的文件名
 * @returns {string}
 */
export function buildDownloadUrl(url, filename) {
  // 本地文件路径，使用专用下载接口
  if (url && url.startsWith('/api/images/file/')) {
    const id = url.split('/').pop()
    const q = filename ? `?filename=${encodeURIComponent(filename)}` : ''
    return getApiUrl(`/api/images/download/${id}${q}`)
  }
  
  // 七牛云 URL：直接使用 attname 参数下载，不走后端代理（节省服务器流量）
  // buildQiniuForceDownloadUrl 内部会先去除图片处理参数
  if (isQiniuCdnUrl(url)) {
    return buildQiniuForceDownloadUrl(url, filename || 'download')
  }

  if (isDirectCdnDownloadUrl(url)) {
    return buildDirectCdnDownloadUrl(url, filename || 'download')
  }
  
  // 其他外部 URL：走后端代理下载
  // 后端会设置 Content-Disposition: attachment 头，解决跨域下载问题
  // 🔧 先清理可能的七牛云处理参数（以防 URL 被误分类）
  const cleanUrl = getQiniuOriginalUrl(url)
  const params = new URLSearchParams({ url: cleanUrl, filename })
  return getApiUrl(`/api/images/download?${params.toString()}`)
}

/**
 * 构建视频下载 URL
 * - 七牛云 URL：直接使用 attname 参数下载（节省服务器出站流量）
 * - 其他外部 URL：走后端代理下载（解决跨域问题）
 * 
 * 🔧 修复：所有情况下都确保下载原视频，去除处理参数
 * @param {string} url - 要下载的视频 URL
 * @param {string} filename - 下载时的文件名
 * @returns {string}
 */
export function buildVideoDownloadUrl(url, filename) {
  // 七牛云 URL：直接使用 attname 参数下载，不走后端代理（节省服务器流量）
  // buildQiniuForceDownloadUrl 内部会先去除处理参数
  if (isQiniuCdnUrl(url)) {
    return buildQiniuForceDownloadUrl(url, filename || 'video.mp4')
  }

  if (isDirectCdnDownloadUrl(url)) {
    return buildDirectCdnDownloadUrl(url, filename || 'video.mp4')
  }
  
  // 其他外部 URL：走后端代理下载
  // 后端会设置 Content-Disposition: attachment 头，解决跨域下载问题
  // 🔧 先清理可能的七牛云处理参数
  const cleanUrl = getQiniuOriginalUrl(url)
  return getApiUrl(buildMediaProxyDownloadPath(cleanUrl, filename || 'video.mp4'))
}

/**
 * 立即触发浏览器流式下载。
 * 用于用户点击下载按钮的场景，避免前端先 fetch 完整文件导致大图长时间无响应。
 */
export function startStreamDownload(url, filename) {
  if (!url) throw new Error(translateUi('uiMessages.m392b25286fe5'))

  const correctedFilename = correctFilenameExtension(filename || 'download', url)
  let cleanUrl = getQiniuOriginalUrl(url)

  if ((cleanUrl.includes('/api/cos-proxy/') || cleanUrl.includes('filescos.nananobanana.cn')) && !cleanUrl.match(/\.(mp4|webm|mov|avi)(\?|$)/i)) {
    cleanUrl = cleanUrl.split('?')[0]
  }

  cleanUrl = cleanStreamDownloadUrl(cleanUrl)

  if (cleanUrl.startsWith('data:') || cleanUrl.startsWith('blob:')) {
    triggerUrlDownload(cleanUrl, correctedFilename)
    return
  }

  if (isQiniuCdnUrl(cleanUrl)) {
    triggerUrlDownload(buildQiniuForceDownloadUrl(cleanUrl, correctedFilename), correctedFilename)
    return
  }

  if (isCanvasDirectCdnDownloadUrl(cleanUrl)) {
    triggerUrlDownload(getApiUrl(buildStreamDownloadPath(cleanUrl, correctedFilename)), correctedFilename)
    return
  }

  if ((cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) &&
      /\/api\/(cos-proxy|images\/file)\//.test(cleanUrl)) {
    const urlObj = new URL(cleanUrl)
    const apiIdx = urlObj.pathname.indexOf('/api/')
    if (apiIdx >= 0) {
      cleanUrl = `${urlObj.pathname.substring(apiIdx)}${urlObj.search}`
    }
  }

  triggerUrlDownload(getApiUrl(buildStreamDownloadPath(cleanUrl, correctedFilename)), correctedFilename)
}

// /api/user/me 请求去重：并发调用合并为一次请求，成功结果短缓存 2 秒
// 登录/登出/token 变化/资料更新时调用 invalidateMeCache() 失效
const ME_CACHE_TTL = 2000
const meRequestCache = createInflightRequestCache({ ttl: ME_CACHE_TTL })
let meRefreshRevision = { teamId: null }

export function invalidateMeCache() {
  meRequestCache.invalidate()
}

async function requestMe(url, forceRefresh) {
  // 添加超时控制，防止请求卡住
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 10000) // 10秒超时

  try {
    const r = await fetch(url, {
      headers: getHeaders(),
      priority: 'high',
      signal: controller.signal,
      cache: forceRefresh ? 'no-store' : 'default' // 强制刷新时禁用缓存
    })

    if (!r.ok) return { ok: false, status: r.status, text: '' }
    // 保留原始文本，各调用方各自解析，避免共享同一个可变对象
    return { ok: true, status: r.status, text: await r.text() }
  } finally {
    clearTimeout(timeoutId)
  }
}

// 按 token + teamId 合并请求；forceRefresh 跳过短缓存与进行中的请求
function requestMeShared(path, { forceRefresh = false, teamId } = {}) {
  const token = localStorage.getItem('token')
  if (!token) return Promise.resolve(null)
  return meRequestCache.run(`${token}|${teamId || ''}`, () => requestMe(getApiUrl(path), forceRefresh), {
    skipCache: forceRefresh,
    shouldCache: (res) => res?.ok === true
  })
}

/**
 * 共享的 /api/user/me 请求（供路由守卫使用，与 getMe() 合并）
 * @returns {Promise<{ ok: boolean, status: number, text: string } | null>} 无 token 时返回 null
 */
export function fetchMeShared() {
  return requestMeShared('/api/user/me')
}

export async function getMe(forceRefresh = false, { teamId } = {}) {
  const token = localStorage.getItem('token')
  if (!token) return null

  try {
    // 构建查询参数
    const params = new URLSearchParams()
    if (forceRefresh) params.append('_t', String(Date.now()))
    if (teamId) params.append('teamId', teamId)
    const query = params.toString()
    // 强制刷新前发出的资料请求即使迟到，也不能回写短缓存或本地会话。
    if (forceRefresh) {
      meRefreshRevision = { teamId: teamId || null }
      meRequestCache.invalidate()
    }
    const revision = meRefreshRevision
    const r = await requestMeShared(`/api/user/me${query ? '?' + query : ''}`, { forceRefresh, teamId })

    if (localStorage.getItem('token') !== token) return null
    if (revision !== meRefreshRevision) {
      if (meRefreshRevision.teamId !== (teamId || null)) return null
      return getMe(false, { teamId })
    }
    if (!r.ok) {
      if (r.status === 401) {
        if (canvasAuth?.token === token) canvasAuth = null
        console.warn('[getMe] 认证失败(401)，token可能已过期，但不主动清除session（由路由守卫统一处理）')
      }
      return null
    }
    const data = JSON.parse(r.text)
    persistAuthSession(token, data, { verified: true })
    return data
  } catch (e) {
    if (e.name === 'AbortError') {
      console.warn('[getMe] 请求超时')
    } else {
      console.error('[getMe] 请求失败:', e)
    }
    return null
  }
}

export async function updateUserPreferences(preferences) {
  const token = localStorage.getItem('token')
  if (!token) return null

  try {
    const r = await fetch(getApiUrl('/api/user/preferences'), {
      method: 'PUT',
      headers: getHeaders({ json: true }),
      body: JSON.stringify({ preferences })
    })

    if (!r.ok) {
      console.error('[updateUserPreferences] 请求失败:', r.status)
      return null
    }

    invalidateMeCache()
    const data = await r.json()
    return data
  } catch (e) {
    console.error('[updateUserPreferences] 请求失败:', e)
    return null
  }
}

export async function redeemVoucher(code) {
  const r = await fetch(getApiUrl('/api/vouchers/redeem'), {
    method: 'POST',
    headers: getHeaders({ json: true }),
    body: JSON.stringify({ code })
  })
  
  const data = await r.json()
  
  if (!r.ok) {
    const error = new Error(data.message || 'redeem_failed')
    error.status = r.status
    error.data = data
    throw error
  }
  
  invalidateMeCache()
  return data
}

// 通用 API 请求方法
export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, json = true, responseType } = options
  
  const fetchOptions = {
    method,
    headers: getHeaders({ json: json && body })
  }
  
  if (body) {
    fetchOptions.body = json ? JSON.stringify(body) : body
  }
  
  const url = isLocalSeedRequest(path, options) ? '/__local-seed' + path : getApiUrl(path)
  const r = await fetch(url, fetchOptions)
  
  if (!r.ok) {
    const error = new Error('request_failed')
    error.status = r.status
    try {
      error.data = await r.json()
    } catch {
      try { error.data = await r.text() } catch {}
    }
    if (error.data?.error === 'prompt_safety_blocked') {
      throw createPromptSafetyError(error.data)
    }
    error.message = error.data?.message || error.data?.error || 'request_failed'
    throw error
  }
  
  const contentType = r.headers.get('content-type')
  if (contentType && contentType.includes('application/json')) {
    return r.json()
  }
  if (responseType === 'blob') return r.blob()
  return r.text()
}

// FrameTango 的下载网关要求 Bearer，原生链接不能附加请求头。
export async function downloadCanvasVideo(url, filename) {
  if (import.meta.env.VITE_FRAMETANGO !== '1' || /^(blob:|data:)/.test(url)) {
    return smartDownload(url, filename)
  }
  const blob = await fetchPrivateCanvasVideo(url)
  triggerBlobDownload(blob, correctFilenameExtension(filename, url))
}

export async function fetchPrivateCanvasVideo(url, signal) {
  const response = await fetch(getApiUrl('/api/videos/download'), {
    method: 'POST',
    headers: getHeaders({ json: true }),
    body: JSON.stringify({ url: url.split(/[?#]/, 1)[0] }),
    redirect: 'error',
    cache: 'no-store',
    signal
  })
  if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('video/')) {
    throw new Error('video_download_failed')
  }
  const blob = await response.blob()
  if (!blob.size) throw new Error('empty_video')
  return blob
}

/**
 * 🔧 通用可靠下载函数
 * 用 fetch + blob 方式下载文件，彻底解决跨域 <a download> 被浏览器忽略的问题
 * 
 * 策略：
 * - 七牛云 URL：先直接 fetch（利用 CORS），失败则回退到后端代理
 * - 本地/API URL：带认证头 fetch
 * - 其他外部 URL：走后端代理
 * 
 * @param {string} url - 原始资源 URL（不含 attname 等下载参数）
 * @param {string} filename - 保存的文件名
 * @returns {Promise<void>}
 */
export async function smartDownload(url, filename) {
  if (!url) throw new Error(translateUi('uiMessages.m392b25286fe5'))

  if (typeof document !== 'undefined') {
    startStreamDownload(url, filename)
    return
  }

  const fetchWithTimeout = (fetchUrl, options = {}, timeout = 60000) => {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout)
    return fetch(fetchUrl, { ...options, signal: controller.signal })
      .finally(() => clearTimeout(timeoutId))
  }

  const MIN_IMAGE_SIZE = 1024
  const isMediaFile = /\.(png|jpg|jpeg|webp|gif|mp4|webm|mov|avi)(\?|$)/i.test(url)

  // fetch → blob → 校验完整性 → 触发下载
  async function fetchAndValidate(fetchUrl, options = {}, timeout = 120000) {
    const response = await fetchWithTimeout(fetchUrl, options, timeout)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const contentType = response.headers.get('content-type') || ''
    if (contentType.includes('application/json')) {
      const text = await response.text()
      throw new Error(translateUi('uiMessages.mfda34ecf7c5d', { value1: (text.substring(0, 200)) }))
    }
    const expectedLen = parseInt(response.headers.get('content-length'), 10)
    const blob = await response.blob()
    if (expectedLen > 0 && blob.size < expectedLen * 0.95) {
      throw new Error(translateUi('uiMessages.m29aa99514af8', { value1: (expectedLen), value2: (blob.size) }))
    }
    if (isMediaFile && blob.size < MIN_IMAGE_SIZE && blob.size > 0) {
      console.warn(`[smartDownload] blob 异常小 (${blob.size}B), 可能不是原始文件`)
    }
    return blob
  }

  // 修正文件名扩展名
  const correctedFilename = correctFilenameExtension(filename || 'download', url)

  // 获取干净的原始 URL（去除图片处理参数）
  let cleanUrl = cleanCosCdnDownloadUrl(getQiniuOriginalUrl(url))

  // COS 代理 URL 或 COS CDN URL：去除 imageMogr2 / imageView2 等缩略图处理参数，确保下载原图
  if ((cleanUrl.includes('/api/cos-proxy/') || cleanUrl.includes('filescos.nananobanana.cn')) && !cleanUrl.match(/\.(mp4|webm|mov|avi)(\?|$)/i)) {
    cleanUrl = cleanUrl.split('?')[0]
  }

  // 本地文件 URL：去除 preview / w 缩略图参数
  if (cleanUrl.includes('/api/images/file/')) {
    try {
      const urlObj = new URL(cleanUrl, window.location.origin)
      urlObj.searchParams.delete('preview')
      urlObj.searchParams.delete('w')
      cleanUrl = urlObj.pathname + (urlObj.search || '')
    } catch {
      cleanUrl = cleanUrl.replace(/[?&]preview=true/g, '').replace(/[?&]w=\d+/g, '')
    }
  }

  function buildProxyUrl(targetUrl) {
    return getApiUrl(buildMediaProxyDownloadPath(targetUrl, correctedFilename))
  }

  // 自检：通过后端代理获取原图 Content-Length（只读响应头，立即中断 body 传输）
  async function getOriginalSize(targetPath) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10000)
    try {
      const res = await fetch(buildProxyUrl(targetPath), {
        headers: getHeaders(),
        signal: controller.signal
      })
      const size = parseInt(res.headers.get('content-length'), 10)
      controller.abort()
      return size || 0
    } catch {
      return 0
    } finally {
      clearTimeout(timer)
    }
  }

  // 缓存优先下载 + 自检：先同源 Nginx 缓存取原文件，自检通过才用，否则回退后端代理
  async function cacheFirstDownload(targetPath) {
    // 对于 cos-proxy 路径，先尝试解析真实 CDN URL 并直接从 CDN 下载
    if (targetPath.includes('/api/cos-proxy/')) {
      try {
        const resolveUrl = getApiUrl(`/api/resolve-cdn-url?url=${encodeURIComponent(targetPath)}`)
        const resolveRes = await fetchWithTimeout(resolveUrl, { headers: getHeaders() }, 5000)
        if (resolveRes.ok) {
          const { cdnUrl } = await resolveRes.json()
          if (cdnUrl) {
            // 尝试 CORS fetch CDN URL
            try {
              const blob = await fetchAndValidate(cdnUrl, { mode: 'cors' }, 60000)
              triggerBlobDownload(blob, correctedFilename)
              console.log('[smartDownload] cos-proxy→CDN直接下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
              return true
            } catch (cdnErr) {
              // CORS 失败，跳过 response-content-disposition（COS 匿名 GET 不支持），走后续代理流程
              console.warn('[smartDownload] cos-proxy→CDN CORS失败，走后端代理:', cdnErr.message)
            }
          }
        }
      } catch (resolveErr) {
        console.warn('[smartDownload] CDN URL解析失败，走常规流程:', resolveErr.message)
      }
    }

    // 优先通过同源 Nginx 缓存直接下载（无 CORS、速度快）
    try {
      const blob = await fetchAndValidate(targetPath, {}, 60000)

      // 自检：对比后端代理报告的原图大小，确保缓存的不是缩略图
      const originalSize = await getOriginalSize(targetPath)
      if (originalSize > 0 && blob.size < originalSize * 0.9) {
        console.warn(`[smartDownload] 自检不通过: 缓存 ${(blob.size/1024).toFixed(0)}KB < 原图 ${(originalSize/1024).toFixed(0)}KB → 丢弃缓存`)
      } else {
        console.log('[smartDownload] Nginx缓存下载成功(自检通过):', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
        triggerBlobDownload(blob, correctedFilename)
        return true
      }
    } catch (e) {
      console.warn('[smartDownload] 缓存直取失败，回退后端代理:', e.message)
    }

    // 回退到后端代理下载（始终返回原图）
    const proxyUrl = buildProxyUrl(targetPath)
    const blob = await fetchAndValidate(proxyUrl, { headers: getHeaders() }, 180000)
    console.log('[smartDownload] 后端代理下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
    triggerBlobDownload(blob, correctedFilename)
    return true
  }

  // 完整 HTTP URL 包含我们自己的 API 路径时，提取相对路径
  if ((cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) &&
      /\/api\/(cos-proxy|images\/file)\//.test(cleanUrl)) {
    const urlObj = new URL(cleanUrl)
    const apiIdx = urlObj.pathname.indexOf('/api/')
    if (apiIdx >= 0) {
      const relativePath = urlObj.pathname.substring(apiIdx)
      await cacheFirstDownload(relativePath)
      return
    }
  }

  console.log('[smartDownload] 开始下载:', { url: cleanUrl.substring(0, 80), filename: correctedFilename })

  // dataUrl / blob 直接在前端下载
  if (cleanUrl.startsWith('data:') || cleanUrl.startsWith('blob:')) {
    const response = await fetchWithTimeout(cleanUrl)
    const blob = await response.blob()
    triggerBlobDownload(blob, correctedFilename)
    return
  }

  // 七牛云 URL：先尝试 CORS fetch，失败则直跳下载，最后后端代理兜底
  if (isQiniuCdnUrl(cleanUrl)) {
    try {
      const blob = await fetchAndValidate(cleanUrl, { mode: 'cors' })
      triggerBlobDownload(blob, correctedFilename)
      console.log('[smartDownload] 七牛云直接下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
      return
    } catch (corsErr) {
      console.warn('[smartDownload] 七牛云CORS下载失败，尝试直跳下载:', corsErr.message)
    }

    // CORS 失败：用 <a> 标签 + attname 参数直跳下载（不受 CORS 限制，速度快）
    try {
      const forceDownloadUrl = buildQiniuForceDownloadUrl(cleanUrl, correctedFilename)
      triggerUrlDownload(forceDownloadUrl, correctedFilename)
      console.log('[smartDownload] 七牛云直跳下载已触发:', correctedFilename)
      return
    } catch (jumpErr) {
      console.warn('[smartDownload] 七牛云直跳下载失败，回退后端代理:', jumpErr.message)
    }

    const proxyPath = buildProxyUrl(cleanUrl)
    const blob = await fetchAndValidate(proxyPath, { headers: getHeaders() })
    triggerBlobDownload(blob, correctedFilename)
    console.log('[smartDownload] 七牛云后端代理下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
    return
  }

  // COS CDN URL：先尝试 CORS fetch，失败则直跳下载，最后后端代理兜底
  if (isDirectCdnDownloadUrl(cleanUrl)) {
    try {
      const blob = await fetchAndValidate(cleanUrl, { mode: 'cors' })
      triggerBlobDownload(blob, correctedFilename)
      console.log('[smartDownload] COS CDN直接下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
      return
    } catch (corsErr) {
      console.warn('[smartDownload] COS CDN CORS下载失败，尝试直跳下载:', corsErr.message)
    }

    // COS 匿名 GET 不支持 response-content-disposition，直接走后端代理下载
    const proxyPath = buildProxyUrl(cleanUrl)
    const blob = await fetchAndValidate(proxyPath, { headers: getHeaders() })
    triggerBlobDownload(blob, correctedFilename)
    console.log('[smartDownload] COS CDN后端代理下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
    return
  }

  // 本地 API 相对路径（如 /api/images/file/xxx、/api/cos-proxy/...）
  if (cleanUrl.startsWith('/api/')) {
    if (/\/api\/(cos-proxy|images\/file)\//.test(cleanUrl)) {
      await cacheFirstDownload(cleanUrl)
      return
    }
    const proxyPath = buildProxyUrl(cleanUrl)
    const blob = await fetchAndValidate(proxyPath, { headers: getHeaders() })
    triggerBlobDownload(blob, correctedFilename)
    return
  }

  // 完整 HTTP(S) URL（含我们自己域名的 API URL 和其他外部 URL）
  // 走后端 /api/images/download 代理：服务端 fetch 无 CORS 限制
  if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
    const proxyPath = buildProxyUrl(cleanUrl)
    console.log('[smartDownload] 走后端代理下载:', cleanUrl.substring(0, 80))
    const blob = await fetchAndValidate(proxyPath, { headers: getHeaders() })
    triggerBlobDownload(blob, correctedFilename)
    console.log('[smartDownload] 后端代理下载成功:', correctedFilename, `(${(blob.size / 1024).toFixed(0)}KB)`)
    return
  }

  // 兜底：直接 fetch
  const blob = await fetchAndValidate(cleanUrl)
  triggerBlobDownload(blob, correctedFilename)
}

/**
 * 用 Blob URL 触发浏览器下载（同源，download 属性一定生效）
 */
export function triggerBlobDownload(blob, filename) {
  const blobUrl = URL.createObjectURL(blob)
  triggerUrlDownload(blobUrl, filename)
  setTimeout(() => {
    URL.revokeObjectURL(blobUrl)
  }, 100)
}

function triggerUrlDownload(url, filename) {
  const a = document.createElement('a')
  a.href = url
  a.download = filename || 'download'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  setTimeout(() => {
    document.body.removeChild(a)
  }, 100)
}

/**
 * 带认证头的文件下载函数
 * 解决前后端分离架构下，window.open 不带租户认证头导致的 401 错误
 * 
 * @param {string} downloadUrl - 下载 URL（完整 URL 或 API 路径）
 * @param {string} filename - 保存的文件名
 * @returns {Promise<void>}
 */
export async function downloadWithAuth(downloadUrl, filename) {
  try {
    // 🔧 修复：七牛云 URL 也使用 fetch+blob 方式，避免跨域 <a download> 被浏览器忽略
    if (isQiniuCdnUrl(downloadUrl)) {
      const cleanUrl = getQiniuOriginalUrl(downloadUrl)
      await smartDownload(cleanUrl, filename)
      return
    }

    if (isDirectCdnDownloadUrl(downloadUrl)) {
      await smartDownload(downloadUrl, filename)
      return
    }
    
    // 确保 URL 是完整路径
    const fullUrl = downloadUrl.startsWith('http') ? downloadUrl : getApiUrl(downloadUrl)
    
    // 使用 fetch 带认证头请求
    const response = await fetch(fullUrl, {
      method: 'GET',
      headers: getHeaders()
    })
    
    if (!response.ok) {
      throw new Error(translateUi('uiMessages.m35ed3b264ab0', { value1: (response.status), value2: (response.statusText) }))
    }
    
    // 获取文件 blob
    const blob = await response.blob()
    triggerBlobDownload(blob, filename || 'download')
    
    console.log('[downloadWithAuth] 下载成功:', filename)
  } catch (e) {
    console.error('[downloadWithAuth] 下载失败:', e)
    throw e
  }
}

// 导出便捷方法
export const api = {
  get: (path, options) => apiRequest(path, { method: 'GET', seedAudio: options?.seedAudio }),
  post: (path, body) => apiRequest(path, { method: 'POST', body }),
  put: (path, body) => apiRequest(path, { method: 'PUT', body }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
  delete: (path) => apiRequest(path, { method: 'DELETE' })
}

// 默认导出
export default api

/**
 * 并发下载控制 - 限制同时下载数量，防止浏览器卡顿
 */
const downloadQueue = []
let activeDownloads = 0
const MAX_CONCURRENT_DOWNLOADS = 3

export async function queuedDownload(url, filename) {
  return new Promise((resolve, reject) => {
    const task = async () => {
      activeDownloads++
      try {
        await smartDownload(url, filename)
        resolve()
      } catch (e) {
        reject(e)
      } finally {
        activeDownloads--
        // 处理队列中的下一个
        if (downloadQueue.length > 0) {
          const next = downloadQueue.shift()
          next()
        }
      }
    }

    if (activeDownloads < MAX_CONCURRENT_DOWNLOADS) {
      task()
    } else {
      downloadQueue.push(task)
    }
  })
}
