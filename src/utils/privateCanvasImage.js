// Validate the raw result before any thumbnail or URL normalization.
// Production accepts only the configured site and its www alias.
export function privateCanvasImagePath(value, tenantId, base = import.meta.env?.VITE_CANVAS_PRIVATE_MEDIA_BASE,
  origin = globalThis.location?.origin, localFra = import.meta.env?.DEV && import.meta.env.VITE_FRAMETANGO_LOCAL === '1') {
  if (!base || !tenantId || typeof value !== 'string') return ''
  const host = /^https:\/\/([\w.-]+)\/media\/?$/.exec(base)?.[1]
  if (!host) return ''
  const sites = ['https://' + host, 'https://www.' + host]
  const local = localFra && host === 'frametango.com' && origin === 'http://127.0.0.1:3002'
  if (origin && !sites.includes(origin) && !local) return ''
  if (/^\/api\/images\/file\/[\w-]+$/.test(value)) return value
  const site = sites.find(site => value.startsWith(site + '/media/'))
  const path = site ? value.slice(site.length) : value
  if (!path.startsWith('/media/' + tenantId + '/images/')) return ''
  return /^\/media\/[\w-]+\/images\/[\w-]+\.(png|jpe?g|webp|gif|avif)$/i.test(path) ? path : ''
}

// Only new clients opt into the files host. Older tabs still have the previous CSP.
export async function requestPrivateImage(path, request) {
  if (!path.startsWith('/media/')) return request(path)
  try {
    return await request(path + '?delivery=files')
  } catch (error) {
    // Fetch rejects on DNS/TLS/CORS failure. Never retry an HTTP denial or cancellation.
    if (!(error instanceof TypeError)) throw error
    return request(path)
  }
}

// An expired external result may have an owner-only history copy. Never forward its URL.
export function privateImageResultPath(value, data, tenantId, base = import.meta.env?.VITE_CANVAS_PRIVATE_MEDIA_BASE,
  origin = globalThis.location?.origin) {
  const path = privateCanvasImagePath(value, tenantId, base, origin)
  if (path || base !== 'https://frametango.com/media' || tenantId !== 'default-tenant-001') return path
  if (!/^https:\/\//.test(value) || data?.status !== 'success' || data.output?.url !== value ||
      data.output.urls?.length !== 1 || data.output.urls[0] !== value ||
      !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data.taskId)) return ''
  return privateCanvasImagePath('/media/' + tenantId + '/images/ft-owned-' + data.taskId + '.png', tenantId, base, origin)
}
