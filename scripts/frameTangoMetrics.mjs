import { resolve } from 'node:path'

// Both the visitor bundle and the prerenderer must use the same consent UI.
// Replace modules before Rollup sees their side effects or their network endpoints.
export function metricsBoundary(env) {
  const enabled = env.VITE_FRAMETANGO === '1' && env.VITE_FT_METRICS === '1'
  const paid = enabled && env.VITE_FT_METRICS_PAID === '1'
  const paymentModule = resolve('src/frameTango/paidCheck.js')
  const disabled = new Map([
    [resolve('src/frameTango/metrics.js'), 'export const signupMetrics = () => null'],
    [resolve('src/frameTango/canvasMetrics.js'), 'export const observer = null'],
    [resolve('src/frameTango/studioMetrics.js'), 'export const metrics = null, StudioConsent = null']
  ])
  return {
    name: 'frametango-optional-metrics',
    enforce: 'pre',
    load(id) {
      const path = id.split('?')[0]
      if (!paid && path === paymentModule) return 'export const startPaidCheck = null'
      if (!enabled) return disabled.get(path)
    }
  }
}
