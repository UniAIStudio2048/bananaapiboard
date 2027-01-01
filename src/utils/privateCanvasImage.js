// Validate the raw result before any thumbnail or URL normalization.
// Only the configured site and its www alias may use this gateway.
export function privateCanvasImagePath(value, tenantId, base = import.meta.env?.VITE_CANVAS_PRIVATE_MEDIA_BASE, origin = globalThis.location?.origin) {
  if (!base || !tenantId || typeof value !== 'string') return ''
  const host = /^https:\/\/([\w.-]+)\/media\/?$/.exec(base)?.[1]
  if (!host) return ''
  const sites = ['https://' + host, 'https://www.' + host]
  if (origin && !sites.includes(origin)) return ''
  if (/^\/api\/images\/file\/[\w-]+$/.test(value)) return value
  const site = sites.find(site => value.startsWith(site + '/media/'))
  const path = site ? value.slice(site.length) : value
  if (!path.startsWith('/media/' + tenantId + '/images/')) return ''
  return /^\/media\/[\w-]+\/images\/[\w-]+\.(png|jpe?g|webp|gif|avif)$/i.test(path) ? path : ''
}
