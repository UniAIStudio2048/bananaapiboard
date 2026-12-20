import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as icons from '@lucide/vue'

for (const type of ['Image', 'Video', 'Text']) {
  test(`${type} node uses SVG actions and paired panel controls`, () => {
    const source = readFileSync(new URL(`./${type}Node.vue`, import.meta.url), 'utf8')
    const imports = source.match(/import \{([^}]+)\} from '@lucide\/vue'/)[1]
    for (const name of imports.split(',')) {
      assert.ok(icons[name.trim().split(' as ')[0]], name)
    }
    for (const name of ['Plus', 'Maximize2', 'Minimize2', 'ArrowUp', 'Loader2']) {
      assert.ok(source.includes('<' + name + ' '), name)
    }
    if (type === 'Text') {
      assert.ok(source.includes('btn.isFullscreenBtn && isFullscreen ? Minimize : btn.icon'))
      assert.ok(source.includes('icon: Bold'))
    } else {
      assert.match(source, /handleToolbarDownload"[^>]*>\s*<Download /)
      assert.match(source, /handleToolbarPreview"[^>]*>\s*<Maximize /)
    }
  })
}
