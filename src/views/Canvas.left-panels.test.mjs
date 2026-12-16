import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { findCanvasReferenceAssetNode, isCanvasReferenceSource } from '../utils/canvasReferenceSelection.js'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(__dirname, 'Canvas.vue'), 'utf8')

assert.match(source, /function toggleLeftPanel\(panel\)/, 'Canvas should use a shared left-panel toggle helper')
assert.match(source, /function closeLeftPanels\(\)/, 'Canvas should use a shared left-panel close helper')

for (const [name, state] of [
  ['workflow', 'showWorkflowPanel'],
  ['asset', 'showAssetPanel'],
  ['history', 'showHistoryPanel']
]) {
  const functionMatch = source.match(new RegExp(`function open${name[0].toUpperCase()}${name.slice(1)}Panel\\(\\) \\{([\\s\\S]*?)\\n\\}`))
  assert.ok(functionMatch, `${name} panel opener should exist`)
  assert.match(functionMatch[1], new RegExp(`toggleLeftPanel\\('${name}'\\)`), `${name} panel opener should route through toggleLeftPanel`)
  assert.doesNotMatch(functionMatch[1], new RegExp(`${state}\\.value\\s*=\\s*!${state}\\.value`), `${name} panel should not toggle independently`)
}

const toggleBody = source.match(/function toggleLeftPanel\(panel\) \{([\s\S]*?)\n\}/)?.[1] || ''
for (const [name, state] of [
  ['workflow', 'showWorkflowPanel'],
  ['asset', 'showAssetPanel'],
  ['history', 'showHistoryPanel']
]) {
  assert.match(toggleBody, new RegExp(`${state}\\.value\\s*=\\s*panel\\s*===\\s*'${name}'\\s*&&\\s*!wasOpen`), `${name} panel should close when another left panel opens`)
}

assert.match(source, /:nodes="canvasStore\.nodes"/)
assert.match(source, /:selected-node-id="canvasStore\.selectedNodeId"/)
assert.match(source, /:selected-node-ids="canvasStore\.selectedNodeIds"/)
assert.match(source, /:workflow-key="canvasStore\.activeTabId \|\| ''"/)
assert.match(source, /@select-locate="handleAssetPanelNodeSelect"/)
assert.match(source, /@select-reference-asset="handleReferenceAssetSelect"/)
assert.match(source, /@close="closeAssetPanel"/)
assert.match(source, /@pane-click="handlePaneClick"/)
assert.match(source, /@locate="handleDirectoryLocate"/)
assert.match(source, /@rename="handleDirectoryRename"/)
assert.match(source, /@duplicate="handleDirectoryDuplicate"/)
assert.match(source, /@download="handleDirectoryDownload"/)
assert.match(source, /@move-to-group="handleDirectoryMoveToGroup"/)
assert.match(source, /async function downloadNodeFile\(nodeId\)/)
assert.match(source, /function downloadSelectedNodeFile\(\)[\s\S]*downloadNodeFile\(canvasStore\.selectedNodeId\)/)

test('参考模式可连续选择画布节点和库内资产，点击空白或关闭后恢复普通定位', () => {
  const edges = []
  const selected = []
  const located = []
  const saves = []
  const context = {
    showTemplates: {}, showWorkflowPanel: {}, showHistoryPanel: {},
    showAssetPanel: {}, referenceTargetNodeId: {},
    isCanvasReferenceSource, findCanvasReferenceAssetNode,
    canvasStore: {
      nodes: [
        { id: 'target', position: { x: 0, y: 0 } },
        { id: 'image', type: 'image-input', data: { sourceImages: ['a.png'] } }
      ],
      edges,
      addEdge: edge => edges.push(edge),
      selectNode: id => selected.push(id)
    },
    handleAssetInsert: asset => ({ id: asset.id, type: 'audio-input', data: { audioUrl: asset.url } }),
    autoSaveWorkflow: options => saves.push(options.reason),
    handleDirectorySelectLocate: id => located.push(id)
  }
  for (const name of ['openReferencePicker', 'closeLeftPanels', 'closeAssetPanel', 'handlePaneClick',
    'connectReferenceSource', 'handleAssetPanelNodeSelect', 'handleReferenceAssetSelect']) {
    const declaration = source.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))[0]
    runInNewContext(declaration, context)
  }

  context.openReferencePicker('target')
  context.handleAssetPanelNodeSelect('image')
  assert.equal(context.showAssetPanel.value, true)
  context.handleReferenceAssetSelect({ id: 'audio', type: 'audio', url: 'b.mp3' })
  assert.equal(context.showAssetPanel.value, true)
  assert.equal(context.referenceTargetNodeId.value, 'target')
  assert.deepEqual(edges.map(edge => [edge.source, edge.target]), [['image', 'target'], ['audio', 'target']])
  assert.deepEqual(selected, ['target', 'target'])
  assert.deepEqual(saves, ['reference-picker', 'reference-picker'])

  context.handlePaneClick()
  assert.equal(context.showAssetPanel.value, false)
  assert.equal(context.referenceTargetNodeId.value, null)
  context.openReferencePicker('target')
  context.closeAssetPanel()
  assert.equal(context.showAssetPanel.value, false)
  context.handleAssetPanelNodeSelect('image')
  assert.deepEqual(located, ['image'])
})
