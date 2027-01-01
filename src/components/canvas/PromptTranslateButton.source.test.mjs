import { localizedPattern } from '../../i18n/sourceAssertions.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const componentSource = fs.readFileSync(new URL('./PromptTranslateButton.vue', import.meta.url), 'utf8')

const nodeFiles = [
  ['./nodes/ImageNode.vue', 'promptText', 'points-cost-display'],
  ['./nodes/VideoNode.vue', 'promptText', 'points-cost-display'],
  ['./nodes/AudioNode.vue', 'musicPrompt', 'points-badge'],
  ['./nodes/TextNode.vue', 'llmInputText', 'points-cost-display']
]

test('translation button has one action and calls the dedicated prompt translation API', () => {
  assert.match(componentSource, /translatePrompt/)
  assert.match(componentSource, localizedPattern(/翻译提示词（中译英 \/ 英译中）/))
  assert.match(componentSource, /class="prompt-translate-button nodrag"/)
  assert.match(componentSource, /@pointerdown\.stop/)
  assert.match(componentSource, /color: #cbd5e1/)
  assert.match(componentSource, /pointer-events: none/)
  assert.match(componentSource, /<style>\s*\.prompt-translate-button/)
  assert.match(componentSource, /:root\.canvas-theme-light \.prompt-translate-button/)
  assert.match(componentSource, /background: #fff/)
  assert.doesNotMatch(componentSource, /prompt-translate-icon-light|prompt-translate-icon-dark/)
  assert.doesNotMatch(componentSource, /select|dropdown|menu/i)
})

test('translation icon uses inline paths and inherits the button theme without image requests', () => {
  const svg = componentSource.match(/<svg\b[^>]*class="prompt-translate-icon"[\s\S]*?<\/svg>/)?.[0]
  assert.ok(svg)
  assert.match(svg, /viewBox="0 0 \d+ \d+"/)
  assert.match(svg, /fill="currentColor"/)
  assert.match(svg, /aria-hidden="true"/)
  assert.match(svg, /<path\b[^>]* d="M/)
  assert.doesNotMatch(componentSource, /<(?:img|image|use|text)\b|https?:|data:image|url\(|MutationObserver/)
  assert.match(componentSource, /:root\.canvas-theme-light \.prompt-translate-button\s*\{[^}]*color:/)
})

for (const [relativePath, promptRef, costMarker] of nodeFiles) {
  test(`${relativePath} places prompt translation before the points display`, () => {
    const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8')
    assert.match(source, new RegExp(`<PromptTranslateButton[\\s\\S]*?:text="${promptRef}"[\\s\\S]*?@translated=`))
    assert.ok(source.indexOf('<PromptTranslateButton') < source.lastIndexOf(costMarker))
  })
}
