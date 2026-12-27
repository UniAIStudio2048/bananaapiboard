import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyEvent, timeline } from './agentTimeline.js'
import { compile, createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'

test('输入区四类引用卡片与发送内容一致，移除后重新编号，预览地址只用于显示', async () => {
  const { agentDraft } = await import('./agentDraft.js')
  const refs = [
    { type: 'text', id: 't', content: '白色背景' },
    { type: 'image', id: 'pic', nodeId: 'source', url: '/photo' },
    { type: 'video', id: 'v', url: '/movie' },
    { type: 'audio', id: 'a', url: '/music' }
  ]
  const { cards, payload } = agentDraft('参考', refs)
  assert.deepEqual(cards.map(c => c.label), ['@文本1', '@图片1', '@视频2', '@音频3'])
  assert.equal(cards[1].url, '/photo')
  assert.deepEqual(payload, { text: '参考\n\n@文本1\n白色背景', sourceNodeId: 'source', attachments: [
    { type: 'image', id: 'pic', nodeId: 'source' }, { type: 'video', id: 'v' }, { type: 'audio', id: 'a' }
  ] })
  assert.deepEqual(agentDraft('', refs.slice(2)).cards.map(c => c.label), ['@视频1', '@音频2'])
  const panel = readFileSync(new URL('../components/canvas/AgentRuntimePanel.vue', import.meta.url), 'utf8')
  assert.match(panel, /<AgentReferenceCard [^>]*@remove="refs.splice\(i, 1\)"/)
  assert.match(panel, /accept="image\/\*,video\/\*,audio\/\*,text\/plain,.txt"/)
})

test('画布助手引用匹配本条消息的原图和结果序号，行内引用不重复追加', async () => {
  const panel = readFileSync(new URL('../components/canvas/AgentRuntimePanel.vue', import.meta.url), 'utf8')
  assert.match(panel, /<PromptMediaTag [^>]*inline[^>]*@mouseenter="onHoverStart[^>]*@mouseleave="onHoverEnd"[^>]*@keydown\.esc\.stop="onHoverEnd"/)
  const { agentMessageParts } = await import('./agentMessageParts.js')
  const attachments = [{ type: 'image', id: 'asset', url: '/a' }, { type: 'image', id: 'result:op:1' }]
  const slots = [{ operationId: 'op', type: 'image', outputs: ['/b', '/c'] }]
  const parts = agentMessageParts({ text: '用@图片2换背景', attachments }, slots)
  assert.deepEqual(parts.map(p => p.text), ['用', '@图片2', '换背景', '@图片1'])
  assert.deepEqual(parts.filter(p => p.media).map(p => p.media.url), ['/c', '/a'])
  assert.equal(attachments[1].url, undefined)
  const missing = agentMessageParts({ text: '看@图片10', attachments }, [])
  assert.deepEqual(missing.map(p => p.text), ['看@图片10', '@图片1', '@图片2'])
  assert.equal(missing.at(-1).media, undefined)
  assert.deepEqual(agentMessageParts({ text: '@图片1' }, slots), [{ text: '@图片1' }])
})

test('画布助手按回复显示评价、保存进度和失败提示，恢复历史评价', async () => {
  const panel = readFileSync(new URL('../components/canvas/AgentRuntimePanel.vue', import.meta.url), 'utf8')
  const render = compile(panel.match(/<div v-if="run.id" class="row">[\s\S]*?<\/div>/)[0], { isCustomElement: tag => /^[A-Z]/.test(tag) })
  const row = (fields = {}) => renderToString(createSSRApp({
    render,
    data: () => ({ labels: { completed: '已完成' }, run: { id: 'r', status: 'completed', ...fields } })
  }))
  assert.doesNotMatch(await row(), /已反馈|保存中|保存失败/)
  assert.doesNotMatch(await row({ status: 'running' }), /有帮助|没帮助/)
  const pending = await row({ pendingRating: 1 })
  assert.match(pending, /保存中/)
  assert.equal(pending.match(/disabled/g)?.length, 2)
  for (const [rating, label] of [[1, '有帮助'], [-1, '没帮助']]) {
    const saved = await row({ rating })
    assert.match(saved, new RegExp('title="' + label + '"[^>]*aria-pressed="true"'))
    assert.equal(saved.match(/aria-pressed="true"/g)?.length, 1)
    assert.ok(saved.includes('已反馈 · ' + label))
  }
  const failed = await row({ rating: 1, ratingError: true })
  assert.match(failed, /保存失败，请重试/)
  assert.match(failed, /title="有帮助"[^>]*aria-pressed="true"/)
  assert.doesNotMatch(failed, /title="没帮助"[^>]*disabled/)
})

test('画布助手在发送位置切换图标，保留运行中追加消息和停用后的控制', async () => {
  const panel = readFileSync(new URL('../components/canvas/AgentRuntimePanel.vue', import.meta.url), 'utf8')
  const render = compile(panel.match(/<footer v-if=[\s\S]*?<\/footer>/)[0], { isCustomElement: tag => /^[A-Z]/.test(tag) })
  const footer = (status, hasDraft = false, available = true) => renderToString(createSSRApp({
    render,
    data: () => ({ active: status && { status }, hasDraft, available, readOnly: false, busy: false,
      text: hasDraft ? '继续' : '', mode: 'queue', refs: [], skill: null, mediaModels: {}, models: {}, upload() {} })
  }))
  const idle = await footer(null)
  assert.match(idle, /title="发送"[^>]*disabled/)
  assert.doesNotMatch(idle, /暂停|停止|发送方式/)
  for (const status of ['running', 'waiting_tools', 'waiting_input', 'paused', 'pausing']) {
    const html = await footer(status)
    const actions = html.slice(html.indexOf('composer-actions'))
    assert.match(actions, /aria-label="停止"/)
    assert.match(actions, status === 'paused' ? /<Play/ : /<Pause/)
    if (status === 'pausing') assert.match(actions, /disabled[^>]*><Pause/)
    assert.doesNotMatch(html, /title="发送"|发送方式|>\s*(暂停|继续|停止)\s*</)
  }
  const draft = await footer('running', true)
  assert.match(draft, /发送方式[\s\S]*排队[\s\S]*补充[\s\S]*打断并优先/)
  assert.match(draft, /title="发送"/)
  assert.match(draft, /aria-label="停止"/)
  const disabled = await footer('paused', false, false)
  assert.match(disabled, /aria-label="继续"/)
  assert.doesNotMatch(disabled, /title="发送"|textarea|AgentComposerTools/)
})

test('画布助手标明图片模型自动选择和超预算未提交', () => {
  const panel = readFileSync(new URL('../components/canvas/AgentRuntimePanel.vue', import.meta.url), 'utf8')
  assert.doesNotMatch(panel, /webSearch|deepThink|ordinary|对话模式|深度思考|联网/)
  assert.match(panel, /<AgentComposerTools/)
  assert.match(panel, /<footer .*@keydown\.tab\.stop/)
  assert.match(panel, /v-model="mediaModels"/)
  const tools = readFileSync(new URL('../components/canvas/AgentComposerTools.vue', import.meta.url), 'utf8')
  for (const label of ['添加附件', '从本地选择', '从画布选择', '技能市场', '图片', '视频', '音频', '自动']) {
    assert.ok(tools.includes(label), label)
  }
  assert.match(tools, /@keydown\.esc="onEscape"/)
  assert.match(tools, /if \(!menu\.value\) return\s+event\.stopPropagation\(\)/)
  assert.match(tools, /mediaModels\.value\[kind\.value\]/)
  assert.match(panel, /超出本轮预算/)
  assert.match(panel, /slot\.points/)
  assert.match(panel, /await props\.prepareCanvas\(/)
  assert.match(panel, /nodeId: slot\.nodeId/)
  const view = readFileSync(new URL('../views/Canvas.vue', import.meta.url), 'utf8')
  assert.match(view, /reason === 'agent-draft'/)
  assert.match(view, /querySelector\('\.runtime\.canvas-panel'\)/)
  assert.match(view, /edge\.target === node\.id/)
  assert.match(view, /source\.position\.x - node\.position\.x\) <= 2 \* 520/)
  assert.match(view, /:prepare-canvas="prepareAgentCanvas"/)
  assert.match(panel, /对话 /)
})

test('A04 同会话重连、跨画布、重复事件、游标缺口', () => {
  const state = timeline('A', { cursor: 2 })
  const add = { conversation_id: 'A', run_id: 'r', seq: 3, type: 'message.delta', data: { text: '蓝色', round: 1 } }
  assert.equal(applyEvent(state, { ...add, conversation_id: 'B' }), false)
  applyEvent(state, add)
  applyEvent(state, add)
  assert.equal(state.stream.r.text, '蓝色')
  assert.throws(() => applyEvent(state, { ...add, seq: 5 }), /cursor_gap/)
})

test('A06 更旧槽位、交互卡重复投递不会覆盖最新结果', () => {
  const state = timeline('A', { cursor: 6, slots: [{ operationId: 'k', version: 3, status: 'completed' }] })
  const add = (type, data) => applyEvent(state, { conversation_id: 'A', run_id: 'run', seq: state.cursor + 1, type, data })
  add('slot.updated', { operationId: 'k', version: 1, status: 'processing' })
  add('interaction.required', { id: '1', question: {}, version: 1 })
  add('interaction.answered', { id: '1', version: 2, status: 'answered' })
  add('interaction.required', { id: '1', version: 1 })
  assert.equal(state.slots[0].status, 'completed')
  assert.equal(state.cards[0].status, 'answered')
  assert.deepEqual(state.cards[0].question, {})
})

test('模型变更暂停显示原因，恢复后清除', () => {
  const state = timeline('A', { runs: [{ id: 'r' }] })
  const send = (type, data) => applyEvent(state, { conversation_id: 'A', run_id: 'r', seq: state.cursor + 1, type, data })
  send('run.paused', { code: 'model_revision_unavailable' })
  assert.equal(state.runs[0].error, 'model_revision_unavailable')
  send('run.resumed', { status: 'queued' })
  assert.equal(state.runs[0].error, null)
})
