import test from 'node:test'
import assert from 'node:assert/strict'
import { agentDraft, applyAgentPrompt } from './agentDraft.js'

test('发送时读取引用节点原文、直接输入和图片顺序，不带地址、无关节点或间接输入', () => {
  const nodesById = new Map()
  const add = (id, type, data) => nodesById.set(id, { id, type, data })
  add('result', 'image', { prompt: '初稿', userPrompt: '旧稿', imageOrder: ['/b', '/a'], token: '隐私' })
  add('a', 'image-input', { nodeRole: 'source', sourceImages: ['/a'], output: { url: '/old' } })
  add('b', 'image', { title: '原图', output: { urls: ['/b'] }, prompt: '窗边' })
  add('copy', 'text-input', { text: '<p>保持构图</p>' })
  add('hidden', 'text', { text: '隐私' })
  const edgesByTarget = new Map([['result', ['a', 'copy', 'b'].map(source => ({ source }))], ['b', [{ source: 'hidden' }]]])
  const refs = [{ type: 'video', id: 'v' }, { type: 'image', nodeId: 'result', id: 'pic' }]
  const prompt = '【@图片1】蓝色短发，' + '原文'.repeat(2000) + '\n灯光不变'
  nodesById.get('result').data.prompt = prompt
  const { payload } = agentDraft('改为黄色长发，其他不变', refs, { nodesById, edgesByTarget })
  assert.equal(payload.text, '改为黄色长发，其他不变')
  const [detail] = payload.nodeContext
  assert.equal(detail.label, '@图片2')
  assert.equal(detail.prompt, prompt)
  assert.deepEqual(detail.inputs.filter(i => i.imageIndex != null).map(i => [i.nodeId, i.label]), [['b', '@图片1'], ['a', '@图片2']])
  assert.equal(detail.inputs.find(i => i.nodeId === 'copy').text, '保持构图')
  assert.doesNotMatch(JSON.stringify(payload), /隐私|初稿|旧稿|\/a|\/b|\/old/)
  assert.equal(agentDraft('普通消息', [], { nodesById, edgesByTarget }).payload.nodeContext, undefined)
})

test('只填提示词的节点保留身份，刷新已改的提示词，不恢复已清空的旧稿', () => {
  const nodesById = new Map([['p', { id: 'p', type: 'video', data: { prompt: '新稿' } }],
    ['i', { id: 'i', type: 'image', data: { prompt: '', userPrompt: '历史' } }]])
  const { payload } = agentDraft('调整', [{ type: 'text', nodeId: 'p', content: '旧稿' }, { type: 'image', id: 'asset', nodeId: 'i' }], { nodesById, edgesByTarget: new Map() })
  assert.equal(payload.text, '调整\n\n@文本1\n新稿')
  assert.equal(payload.nodeContext[0].nodeId, 'p')
  assert.doesNotMatch(JSON.stringify(payload), /历史|旧稿/)
})

test('直连的生成文本采用节点显示的正文，清理富文本，不取过时的输入草稿', () => {
  const nodesById = new Map([['result', { id: 'result', type: 'image', data: {} }],
    ['copy', { id: 'copy', type: 'text-input', data: { output: { content: '<p>保留灯光</p>' }, text: '旧内容' } }]])
  const edgesByTarget = new Map([['result', [{ source: 'copy' }]]])
  const { payload } = agentDraft('调整', [{ type: 'image', id: 'asset', nodeId: 'result' }], { nodesById, edgesByTarget })
  assert.equal(payload.nodeContext[0].inputs[0].text, '保留灯光')
})

test('Agent 提示词回执只更新原值，保留其他待保存字段，忽略过期、跨画布和手动改写后的回执', () => {
  const node = { id: 'pic', type: 'image', version: 2, data: { prompt: '蓝发', __collabDirty: true, count: 3 } }
  const canvas = { nodesById: new Map([['pic', node]]) }
  const patch = { workflowId: 'wf', nodeId: 'pic', version: 3, field: 'prompt', before: '蓝发', prompt: '黄发' }
  applyAgentPrompt(canvas, 'other', patch)
  applyAgentPrompt(canvas, 'wf', { ...patch, version: 1 })
  assert.equal(node.data.prompt, '蓝发')
  applyAgentPrompt(canvas, 'wf', patch)
  assert.deepEqual(node.data, { prompt: '黄发', __collabDirty: true, count: 3 })
  node.data.prompt = '手动改稿'
  applyAgentPrompt(canvas, 'wf', patch)
  assert.equal(node.data.prompt, '手动改稿')
})

test('图片节点未填 prompt 时，不能拿历史 userPrompt 或图片描述冒充输入框原文', () => {
  const canvas = { nodesById: new Map([['pic', { id: 'pic', type: 'image', data: {
    userPrompt: '上一次生成描述', text: '图片反推内容' } }]]), edgesByTarget: new Map() }
  const { payload } = agentDraft('写了什么提示词呢', [{ id: 'asset', type: 'image', nodeId: 'pic' }], canvas)
  assert.equal(payload.nodeContext[0].prompt, '')
})

test('没重复挂素材时，改提示词只带当前单选节点的 ID，明确引用优先', () => {
  const canvas = { nodesById: new Map([['pic', { id: 'pic', type: 'image', data: { prompt: '本地稿' } }]]),
    selectedNodeId: 'pic', selectedNodeIds: ['pic'], edgesByTarget: new Map() }
  const draft = (text, refs = []) => agentDraft(text, refs, canvas).payload
  assert.equal(draft('修改原来节点的提示词').selectedNodeId, 'pic')
  assert.equal(draft('修改这个提示词，我需要换成黄发，不要新建节点').selectedNodeId, 'pic')
  assert.equal(draft('你好').selectedNodeId, undefined)
  assert.equal(draft('改提示词', [{ type: 'video', id: 'v', nodeId: 'other' }]).selectedNodeId, undefined)
  canvas.selectedNodeIds.push('other')
  assert.equal(draft('改提示词').selectedNodeId, undefined)
})

test('四类节点的改词回执只合并对应输入字段', () => {
  for (const [type, field] of [['image','prompt'], ['video','prompt'], ['text-input','llmInputText'], ['audio','musicPrompt']]) {
    const node = { id: 'id', type, data: { [field]: '旧稿', output: { url: 'keep' } } }
    const canvas = { nodesById: new Map([['id', node]]), applyIncrementalNode(patch, options) {
      assert.deepEqual(options, { remote: true })
      assert.deepEqual(patch.data, { [field]: '新稿' })
      Object.assign(node.data, patch.data)
    } }
    applyAgentPrompt(canvas, 'wf', { workflowId: 'wf', nodeId: 'id', field, before: '旧稿', prompt: '新稿', version: 2 })
    assert.deepEqual(node.data, { [field]: '新稿', output: { url: 'keep' } })
  }
})
