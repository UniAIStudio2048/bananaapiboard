import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

function readNodeSource(fileName) {
  return readFileSync(join(__dirname, fileName), 'utf8')
}

for (const [kind, panel] of Object.entries({
  Image: 'showConfigPanel && !showLayerEditor && !showLayerSeparationPanel',
  Video: 'isSoloSelected',
  Audio: 'showConfigPanel && !showSpeedEditor'
})) {
  test(`${kind} prompt panel uses the shared store selection and respects temporary editors`, () => {
    const source = readNodeSource(`${kind}Node.vue`)
    const name = panel.split(' ')[0]
    assert.ok(source.includes(`const ${name} = computed(() => canShowMediaPrompt(props, canvasStore))`))
    assert.ok(source.includes(`v-${kind === 'Audio' ? 'show' : 'if'}="${panel}"`))
  })
}
