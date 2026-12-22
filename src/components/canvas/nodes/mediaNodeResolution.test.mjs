import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

for (const [kind, icon] of Object.entries({ text: 'Type', image: 'Image', video: 'Film', audio: 'AudioLines' })) {
  test(`${kind} 左侧类型与选择器一致，标题居中，分辨率靠右`, () => {
    const name = kind[0].toUpperCase() + kind.slice(1) + 'Node'
    const source = readFileSync(new URL(`./${name}.vue`, import.meta.url), 'utf8')
    const style = kind === 'text' ? 'cardStyle' : 'contentStyle'
    assert.ok(source.includes(`<NodeLabelRow kind="${kind}" :width="${style}.width"`))
    const row = source.match(/<NodeLabelRow[\s\S]*?<\/NodeLabelRow>/)[0]
    assert.ok(row.includes('{{ localLabel }}') && row.includes('v-model="localLabel"'))
    assert.equal(row.includes(':resolution="mediaResolutionText"'), ['image', 'video'].includes(kind))
    const header = readFileSync(new URL('../NodeLabelRow.vue', import.meta.url), 'utf8')
    assert.ok(header.includes(`${kind}: ${icon}`))
    assert.match(header, /padding-inline: 88px;/)
    assert.match(header, /left: 2px;/)
    assert.match(header, /right: 2px;/)
    assert.match(header, /text-overflow: ellipsis;/)
  })
}

test('图片标题优先显示当前原图实测尺寸，缩放不使用节点宽高', async () => {
  const { runInNewContext } = await import('node:vm')
  const { formatResolution } = await import('../../../utils/mediaNaturalSize.js')
  const source = readFileSync(new URL('./ImageNode.vue', import.meta.url), 'utf8')
  const start = source.indexOf('const mediaResolutionText = computed(')
  const props = { data: { width: 380, height: 200, imageWidth: 384, imageHeight: 216 } }
  const resolve = runInNewContext(source.slice(start, source.indexOf('\n})', start) + 3) + ';mediaResolutionText', {
    props, computed: fn => fn, formatResolution, currentImageUrl: { value: '/a.png' },
    layerComposition: {}, getOriginalImageUrl: url => url, measuredImageSize: { value: { url: '/a.png', width: 3840, height: 2160 } }
  })
  for (const width of [280, 640, 1000]) {
    props.data.width = width
    assert.equal(resolve(), '3840 × 2160')
  }
})
