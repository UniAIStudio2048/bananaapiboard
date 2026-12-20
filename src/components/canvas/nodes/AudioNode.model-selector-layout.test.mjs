import { localizedPattern } from '../../../i18n/sourceAssertions.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('./AudioNode.vue', import.meta.url), 'utf8')

test('audio model selector uses a single grouped dropdown', () => {
  assert.match(source, /const currentAudioGroupModels = computed/)
  assert.match(source, /class="model-dropdown-list"[\s\S]*class="audio-group-column"[\s\S]*class="audio-model-column"/)
  assert.doesNotMatch(source, /class="type-selector"/)
  assert.doesNotMatch(source, /class="audio-group-selector"/)
})

test('audio prompt area includes a reference audio add entry', () => {
  assert.match(source, /class="audio-reference-section"/)
  assert.match(source, localizedPattern(/>参考音频</))
  assert.match(source, /class="audio-reference-add[^\"]*"[\s\S]*handleAddLeftClick/)
})

test('audio prompt panel matches the video node compact dimensions and point display', () => {
  assert.match(source, /width:\s*min\(max\(100%, 780px\), 90vw\);/)
  assert.match(source, /\.prompt-textarea\s*\{[\s\S]*?min-height:\s*63px;/)
  assert.doesNotMatch(source, /<span class="points-icon">/)
})

test('the inline audio prompt panel stays below the selected node', () => {
  assert.match(source, /\.config-panel\s*\{[^}]*top:\s*calc\(100% \+ 12px\);/)
  assert.doesNotMatch(source, /speech-above/)
})

test('an overflowing audio prompt panel pans the canvas up at the current zoom', () => {
  const start = source.indexOf('const inlineConfigPanel = computed')
  assert.ok(start >= 0, 'The inline prompt panel needs viewport overflow handling')
  const end = source.indexOf('watch(showConfigPanel,', start)
  const positions = []
  const observed = []
  const container = { getBoundingClientRect: () => ({ top: 40, bottom: 640 }) }
  let rect = { top: 460, bottom: 600, height: 140 }
  const panel = { closest: () => container, getBoundingClientRect: () => rect }
  let resize
  let cleanup
  let disconnected = false
  runInNewContext(source.slice(start, end), {
    computed: get => ({ get value() { return get() } }),
    showConfigPanel: { value: true },
    showSpeedEditor: { value: false },
    isConfigPanelExpanded: { value: false },
    configPanelRef: { value: panel },
    watch: (target, callback) => callback(target.value, null, stop => { cleanup = stop }),
    ResizeObserver: class {
      constructor(callback) { resize = callback }
      observe(element) { observed.push(element) }
      disconnect() { disconnected = true }
    },
    getViewport: () => ({ x: 30, y: 50, zoom: 0.7 }),
    setViewport: viewport => positions.push({ ...viewport })
  })
  assert.deepEqual(observed, [panel, container])
  resize()
  assert.deepEqual(positions, [])

  rect = { top: 540, bottom: 720, height: 180 }
  resize()
  assert.deepEqual(positions.pop(), { x: 30, y: -54, zoom: 0.7 })

  rect = { top: 130, bottom: 830, height: 700 }
  resize()
  assert.deepEqual(positions.pop(), { x: 30, y: -16, zoom: 0.7 })

  cleanup()
  assert.equal(disconnected, true)
})

test('audio model options show average generation duration instead of points cost', () => {
  assert.match(source, /class="model-duration-text"/)
  assert.doesNotMatch(source, /class="model-item-points"/)
})

test('audio uses a compact model control and keeps send actions on the right', () => {
  assert.match(source, /\.model-selector\s*\{[^}]*flex:\s*0 1 150px;[^}]*max-width:\s*150px;/)
  assert.match(source, /<button\s+type="button"\s+class="model-trigger"[\s\S]*?:aria-expanded="isMusicModelDropdownOpen"/)
  assert.match(source, /\.model-trigger\s*\{[^}]*min-height:\s*32px;/)
  assert.match(source, /\.model-name\s*\{[^}]*text-overflow:\s*ellipsis;/)
  assert.match(source, /class="audio-send-controls"[\s\S]*class="gen-btn"/)
  assert.match(source, /\.audio-send-controls\s*\{[^}]*margin-inline-start:\s*auto;/)
})

test('audio toolbar and read-only dubbing area match the video editor spacing', () => {
  assert.match(source, /\.control-bar\s*\{[^}]*padding:\s*8px 12px;[^}]*min-height:\s*48px;/)
  assert.match(source, /\.speech-mode-example\s*\{[^}]*min-height:\s*63px;/)
})
