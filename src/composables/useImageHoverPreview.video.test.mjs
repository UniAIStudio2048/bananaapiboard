import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(__dirname, 'useImageHoverPreview.js'), 'utf8')

test('顶部引用的预览在下方展开，正常位置仍在上方，靠右不越界', () => {
  const previewEl = { offsetWidth: 280, offsetHeight: 280, style: {} }
  const position = runInNewContext('(' + source.match(/function positionAbove\(rect\) \{[\s\S]*?\n\}/)[0] + ')',
    { window: { innerWidth: 1597, innerHeight: 883 }, previewEl, GAP: 8 })
  position({ left: 1500, width: 65, top: 149, bottom: 167 })
  assert.equal(previewEl.style.top, '175px')
  assert.equal(previewEl.style.left, '1309px')
  position({ left: 1500, width: 65, top: 410, bottom: 428 })
  assert.equal(previewEl.style.top, '122px')
})

test('video hover preview retries playback when hovering the same video URL again', () => {
  assert.match(
    source,
    /function\s+playVideoPreview\(\)\s*\{[\s\S]*?videoEl\.play\(\)\.catch\(\(\)\s*=>\s*\{\}\)/,
    'video preview playback should be centralized so it can be retried'
  )
  assert.match(
    source,
    /else\s+if\s*\(\s*type\s*===\s*['"]video['"]\s*\)\s*\{[\s\S]*?playVideoPreview\(\)/,
    'doShow should resume playback even when the preview URL did not change'
  )
})
