import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

const source = readFileSync(new URL('./CanvasBoard.vue', import.meta.url), 'utf8')
test('轻量总览不预先加载完整媒体和专业编辑器', () => {
  for (const name of ['ImageNode', 'VideoNode', 'ScriptNode', 'StoryboardNode', 'DirectorStudioNode']) {
    assert.ok(source.includes(`const ${name} = lazyNode(() => import('./nodes/${name}.vue'))`), name)
  }
  assert.match(source, /loadingComponent: NodeShell, delay: 0/)
  assert.match(source, /import GroupNode from '.\/nodes\/GroupNode.vue'/)
})

test('大画布首次适配完成前暂缓生成连线，适配后才渲染投影中的边', () => {
  assert.match(source, /const renderedFlowEdges = computed\(\(\) => \{\s*if \(initialFitPending.value && canvasVirtualization.isEnabled.value\) return \[\]\s*return renderProjection.value.edges/)
})
