import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = path => readFileSync(new URL(path, import.meta.url), 'utf8')

test('节点工具栏最左侧添加当前节点，保持媒体类型、节点 ID 和单选条件', () => {
  for (const [node, toolbar, value] of [
    ['Image', 'image-toolbar', 'currentImageUrl'], ['Video', 'video-toolbar', 'data.output?.url'],
    ['Text', 'format-toolbar', 'localText'], ['Audio', 'audio-toolbar', 'audioUrl'],
    ['Storyboard', 'storyboard-toolbar', 'outputImageUrl'], ['SeedanceCharacter', 'character-toolbar', 'data.assetUrl']
  ]) {
    const vue = source('./nodes/' + node + 'Node.vue')
    const first = vue.split('class="' + toolbar)[1].split('>').slice(1, 2)[0].trim()
    assert.ok(first.startsWith('<AddToAgentButton '), node)
    assert.ok(first.includes(':node-id="id"') && first.includes(value), node)
  }
})

test('媒体结果优先，只有提示词时转文本，忽略空内容和内部占位 URL', async () => {
  const { agentNodeReference } = await import('../../utils/agentNodeReference.js')
  for (const type of ['image', 'audio', 'video']) {
    const media = { type, nodeId: 'node', url: '/uploads/file' }
    assert.deepEqual(agentNodeReference({ ...media, text: '提示词' }), media)
    assert.deepEqual(agentNodeReference({ type, nodeId: 'node', text: ' 参考 ' }), { type: 'text', nodeId: 'node', text: '参考' })
  }
  assert.deepEqual(agentNodeReference({ type: 'text', nodeId: 't', text: '<div>你好</div>画布' }),
    { type: 'text', nodeId: 't', text: '你好\n画布' })
  assert.equal(agentNodeReference({ type: 'text', text: '<p><br></p>' }), null)
  assert.equal(agentNodeReference({ type: 'image', url: 'asset://in-progress' }), null)
})

test('打开助手加载历史时保留刚添加的引用，仍允许切换会话时清空', () => {
  const panel = source('./AgentRuntimePanel.vue')
  assert.match(panel, /if \(!keepDraft\) refs\.value = \[\]/)
  assert.match(panel, /open\(selected\.value \|\| rows\[0\]\?\.id, true\)/)
  const button = source('./AddToAgentButton.vue')
  assert.match(button, /@pointerdown\.stop/)
  assert.match(button, /@click\.stop/)
  assert.doesNotMatch(button, /\.send\(|agentRequest|\/runs/)
})
