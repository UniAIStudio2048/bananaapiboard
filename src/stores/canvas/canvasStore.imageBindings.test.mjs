import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { syncPastedNodeSelection } from '../../utils/canvasPasteSelection.js'
import * as mentions from '../../utils/promptMediaBindings.js'

const source = readFileSync(new URL('./canvasStore.js', import.meta.url), 'utf8')
for (const operation of ['pasteNodes', 'mergeWorkflowToCanvas']) {
  test(operation + ' remaps copied image IDs even if the consumer precedes its sources', () => {
    const bindings = {
      'image:node:src:1': { type: 'image', label: '图片1', url: 'a.png' },
      'image:node:external:2': { type: 'image', label: '图片2', url: 'b.png' }
    }
    const clipboard = { value: {
      nodes: [
        { id: 'target', type: 'image', data: { promptMentionBindings: bindings }, position: {x:0,y:0} },
        { id: 'src', type: 'image', data: {}, position: {x:1,y:1} }
      ],
      edges: [{ source: 'src', target: 'target' }]
    } }
    const nodes = { value: [] }, edges = { value: [] }
    let id = 0
    const code = source.match(new RegExp('  function ' + operation + '[(][^]*?\\n  }'))[0]
    const run = runInNewContext('(' + code + ')', {
      ...mentions, nodes, edges, clipboard, selectedNodeIds: {}, selectedNodeId: {}, workflowTabs: {value:[{}]},
      generateId: () => 'new-' + ++id, syncPastedNodeSelection,
      cleanNodeDataForPaste() {}, markCurrentTabChanged() {}, saveHistory() {}
    })
    run(operation === 'pasteNodes' ? null : clipboard.value)
    const copied = nodes.value[0].data.promptMentionBindings
    assert.equal(copied['image:node:' + edges.value[0].source + ':1']?.url, 'a.png')
    assert.equal(copied['image:node:external:2'].url, 'b.png')
    assert.equal(copied['image:node:src:1'], undefined)
    assert.equal(bindings['image:node:src:1'].url, 'a.png')
  })
}
