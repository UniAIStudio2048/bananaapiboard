import assert from 'node:assert/strict'
import { test } from 'node:test'
import { metricsBoundary } from '../../scripts/frameTangoMetrics.mjs'
import { resolve } from 'node:path'

test('only the explicitly opted-in brand build may load collectors', () => {
  for (const brand of [undefined, '0', '1']) for (const flag of [undefined, '0', '1']) {
    const plugin = metricsBoundary({ VITE_FRAMETANGO:brand, VITE_FT_METRICS:flag })
    const enabled = brand === '1' && flag === '1'
    for (const name of ['canvasMetrics', 'metrics', 'studioMetrics']) {
      const fallback = plugin.load(resolve('src/frameTango/' + name + '.js'))
      if (enabled) assert.equal(fallback, undefined)
      else assert.match(fallback, /null/)
    }
    assert.equal(plugin.load(resolve('src/utils/siteAnalytics.js')), undefined)
  }
})
