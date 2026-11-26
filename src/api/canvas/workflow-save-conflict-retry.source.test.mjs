import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('./workflow.js', import.meta.url), 'utf8')

test('save failures expose server error code and node versions for conflict recovery', () => {
  assert.match(
    source,
    /err\.code = data\.code/,
    'non-2xx saves should surface the backend error code (e.g. version_conflict)'
  )
  assert.match(
    source,
    /err\.nodeVersions = data\.node_versions/,
    'non-2xx saves should carry node_versions when the server reports them'
  )
})

test('raw and structured saves use the shared conflict-retry wrapper', () => {
  assert.match(
    source,
    /export async function saveWorkflowRaw\(jsonBody\)[\s\S]*?await saveWorkflowWithConflictRetry\(jsonBody\)/
  )
  assert.match(
    source,
    /export async function saveWorkflow\(\w+\)[\s\S]*?await saveWorkflowWithConflictRetry\(JSON\.stringify\(\w+\)\)/
  )
})

test('a conflict retry rebases its snapshot without applying media to another canvas', async () => {
  const patches = []
  const tab = { id: 'tab-a', workflowId: 'workflow-a' }
  const body = { id: tab.workflowId, clientTabId: tab.id, nodes: [{ id: 'media', data: {} }] }
  const output = { url: 'https://example.com/result.png' }
  const rebaseSource = source.slice(source.indexOf('async function rebaseConflictingNodes'), source.indexOf('export function normalizeLoadedWorkflow'))
    .replace("const { useCanvasStore } = await import('@/stores/canvas/canvasStore')", '')
  const rebase = runInNewContext(`(${rebaseSource})`, {
    SERVER_OWNED_FIELDS: ['output'],
    getWorkflowNodesBatch: async () => {
      tab.id = 'tab-b'
      tab.workflowId = 'workflow-b'
      return { nodes: [{ id: 'media', version: 2, data: { output } }] }
    },
    isStaleTaskResultForInFlightNode: () => false,
    useCanvasStore: () => ({ getCurrentTab: () => tab, applyIncrementalNode: patch => patches.push(patch) })
  })

  await rebase(body, { media: 2 })

  assert.equal(body.nodes[0].data.output.url, output.url)
  assert.deepEqual(patches, [])
})
