import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(__dirname, 'Canvas.vue'), 'utf8')

assert.match(source, /const showCanvasMiniMap = ref\(false\)/, 'Canvas should own the minimap open state')
assert.match(source, /provide\('showCanvasMiniMap', showCanvasMiniMap\)/, 'Canvas should provide minimap state to CanvasBoard')
assert.match(source, /function toggleCanvasMiniMap\(\)/, 'Canvas should expose a minimap toggle handler')
assert.match(source, /showCanvasMiniMap\.value = !showCanvasMiniMap\.value/, 'Minimap toggle should open and collapse the map')
assert.match(source, /class="canvas-control-btn canvas-map-toggle-btn"/, 'Bottom-left controls should include a dedicated map button')
assert.match(source, /:class="\{ active: showCanvasMiniMap \}"/, 'Map button should expose active state for styling')
assert.match(source, /@click="toggleCanvasMiniMap"/, 'Map button should toggle the minimap')
assert.match(source, /data-tooltip="小地图（M）[^"]*"/, 'Map tooltip should include the shortcut')
assert.match(source, /<MapPinned class="map-icon" aria-hidden="true" \/>/, 'Map button should use a pin over a map')

console.log('Canvas minimap toggle tests passed')
