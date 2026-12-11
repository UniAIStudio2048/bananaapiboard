import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'
import * as layerText from './layerText.js'

const flowxFamilies = [
  'Alibaba Sans', 'DOUYU Font', 'HarmonyOS Sans SC', 'IPix', 'OPPOSans',
  'Alibaba PuHuiTi', 'PangMenZhengDao', 'ZhenyanGB', 'SJ-ruihei-c'
]

test('the layer editor offers the requested families and keeps the existing default', () => {
  assert.equal(layerText.LAYER_TEXT_FONTS[0].family, 'Noto Sans SC')
  const fonts = layerText.FLOWX_LAYER_FONT_SOURCES
  assert.deepEqual(fonts.map(font => font.family), flowxFamilies)
  assert.equal(fonts.length, new Set(fonts.map(font => font.file)).size)
})

test('the public checkout offers only fonts with a bundled file', () => {
  const harmony = '../assets/layer-fonts/harmonyos-sans-sc-regular.ttf'
  const files = { [harmony]: '/assets/harmonyos.ttf' }
  assert.deepEqual(layerText.installedFlowxLayerFonts(files).map(font => font.family), ['HarmonyOS Sans SC'])
  assert.deepEqual(layerText.installedFlowxLayerFonts({}), [])
  files['../assets/layer-fonts/ipix.ttf'] = '/assets/ipix.ttf'
  assert.deepEqual(layerText.installedFlowxLayerFonts(files).map(font => font.family), ['HarmonyOS Sans SC', 'IPix'])
})

test('bundled and locally installed font files have an OpenType or TrueType signature', () => {
  const directory = new URL('../assets/layer-fonts/', import.meta.url)
  assert.ok(existsSync(new URL('harmonyos-sans-sc-regular.ttf', directory)))
  for (const { file } of layerText.FLOWX_LAYER_FONT_SOURCES) {
    const path = new URL(file, directory)
    if (!existsSync(path)) continue
    const signature = readFileSync(path).readUInt32BE()
    assert.ok(signature === 0x00010000 || signature === 0x4f54544f, file)
  }
})
