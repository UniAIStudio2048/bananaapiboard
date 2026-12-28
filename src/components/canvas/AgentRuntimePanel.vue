<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useClipboard, useResizeObserver, useWindowSize } from '@vueuse/core'
import { useAgentPanelResize } from './useAgentPanelResize.js'
import { ArrowDown, ArrowUp, SquarePen, X, Pause, Play, ListEnd, CornerDownRight, Trash2, RotateCcw, ThumbsUp, ThumbsDown,
  Check, Copy, ChevronDown, ChevronRight, CircleAlert, CircleCheck, LoaderCircle, Scan } from '@lucide/vue'
import AgentReply from './AgentReply.vue'
import AgentComposerTools from './AgentComposerTools.vue'
import AgentReferenceCard from './AgentReferenceCard.vue'
import { agentDraft, applyAgentPrompt } from '@/utils/agentDraft.js'
import PromptMediaTag from './PromptMediaTag.vue'
import { useImageHoverPreview } from '@/composables/useImageHoverPreview'
import { agentTurns, runNotice } from '@/utils/agentThread.js'
import { uploadCanvasFile } from '@/api/canvas/direct-upload.js'
import { saveAsset } from '@/api/canvas/assets.js'
import { agentRequest } from '@/api/canvas/agentRuntime.js'
import { getSessions, getSessionMessages } from '@/api/canvas/ai-assistant.js'
import { getCodexSessions, getCodexSessionMessages } from '@/api/codex-agent.js'
import { applyEvent, timeline } from '@/utils/agentTimeline.js'

const props = defineProps({ canvas: Object, prepareCanvas: Function, visible: Boolean, canvasContext: Object, available: { type: Boolean, default: true }, hasHistory: Boolean })
const emit = defineEmits(['canvas-slot','locate','close','width-change','open-skills','start-canvas-pick'])
const { width: viewportWidth } = useWindowSize()
const { panelWidth, minWidth, maxWidth, startResize, resize, setWidth } = useAgentPanelResize(viewportWidth)
watch([panelWidth, () => props.visible], ([width, visible]) => {
  emit('width-change', visible ? width : 0)
}, { immediate: true })
const preview = useImageHoverPreview()
const { onHoverEnd } = preview
function onHoverStart(media, event) {
  if (!media?.url) return
  if (media.type === 'video') preview.onVideoHoverStart(media.url, event)
  else if (media.type === 'audio') preview.onAudioHoverStart(media.url, event)
  else preview.onHoverStart(media.url, event)
}
const state = ref(timeline(null))
const history = ref([])
const legacy = ref([])
const selected = ref('')
const text = ref('')
const skill = ref(null)
const refs = ref([])
const draft = computed(() => agentDraft(text.value, refs.value))
const hasDraft = computed(() => Boolean(text.value.trim() || refs.value.length))
const busy = ref(false)
const warning = ref('')
const models = ref({})
const mediaModels = ref({})
const list = ref()
const file = ref()
const answers = ref({})
const labels = { queued: '排队中', running: '处理中', waiting_input: '等待回答', waiting_tools: '等待任务',
  paused: '已暂停', pausing: '正在暂停', failed: '失败', cancelled: '助手已停止，已受理任务仍会核对',
  processing: '生成中', unknown: '待核对', reserved: '准备中', sending: '提交中', completed: '已完成', timeout: '已超时' }
const active = computed(() => state.value.runs.find(r => r.id === state.value.activeRunId))
const question = computed(() => active.value?.status === 'waiting_input' && state.value.cards.find(card =>
  card.run_id === active.value.id && card.status === 'waiting' && card.question.type !== 'approval'))
const context = computed(() => props.canvasContext || {})
const scopeKey = computed(() => [context.value.tab_id, context.value.workflow_id, context.value.team_id].join('/'))
let preparingTab = null
const space = () => ({ teamId: context.value.team_id, spaceType: context.value.space_type || 'personal' })
const readOnly = computed(() => selected.value.startsWith('old:'))
const thread = computed(() => agentTurns(state.value, readOnly.value))
const turns = computed(() => thread.value.filter(turn => !turn.queued))
const queued = computed(() => thread.value.filter(turn => turn.queued).map(({ run, users }) => ({
  run, preview: users[0]?.text?.trim() || users[0]?.chips.map(chip => chip.text).join(' ') || '附件'
})))
const title = computed(() => history.value.find(h => h.id === selected.value)?.title ||
  legacy.value.find(h => 'old:' + h.thread_id === selected.value)?.summary || (selected.value ? '图片对话' : '画布助手'))
const mediaLabels = { image: '图片', video: '视频', audio: '音频', processing: '视频处理' }
const input = ref()
const atBottom = ref(true)
const { copy, copied } = useClipboard({ legacy: true })
const copiedId = ref()
async function copyReply(message) {
  try {
    await copy(message.text)
    copiedId.value = message.id
  } catch { warning.value = '复制失败，请选中文字复制' }
}
function referenceResult(slot, url, index) {
  if (!canAttach()) return
  attach({ id: 'result:' + slot.operationId + ':' + index, type: 'image', url, nodeId: slot.nodeId })
  input.value?.focus()
}
let live
const request = (path, body, signal) => agentRequest(context.value, path, body, signal)
function scroll() {
  atBottom.value = true
  nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight })
}
function trackScroll() {
  const el = list.value
  atBottom.value = el.scrollHeight - el.scrollTop - el.clientHeight < 36
}
useResizeObserver(list, () => {
  if (atBottom.value) scroll()
})
async function open(id = '', keepDraft = false) {
  atBottom.value = true
  live?.abort()
  live = new AbortController()
  const { signal } = live
  selected.value = id
  state.value = timeline(null)
  if (!keepDraft) refs.value = []
  answers.value = {}
  warning.value = ''
  if (!id) {
    if (!keepDraft) nextTick(() => input.value?.focus())
    return
  }
  if (readOnly.value) {
    try {
      const data = id.startsWith('old:personal:') && !context.value.team_id
        ? await getSessionMessages(encodeURIComponent(id.slice(13)), space())
        : await getCodexSessionMessages(id.slice(4), space())
      if (!signal.aborted) state.value.messages = data.messages.filter(m => ['assistant','user'].includes(m.role))
        .map((m, index) => ({ role: m.role, text: typeof m.content === 'string' ? m.content : m.text, id: index }))
    } catch { if (!signal.aborted) warning.value = '历史会话读取失败' }
    return
  }
  const path = 'conversations/' + id
  while (!signal.aborted) {
    try {
      if (!state.value.id) {
        const snapshot = await request(path + '/timeline', null, signal)
        if (signal.aborted) return
        state.value = timeline(id, snapshot)
        scroll()
      }
      warning.value = ''
      await agentRequest(context.value, path + '/events?after=' + state.value.cursor, null, signal, event => {
        if (!signal.aborted && applyEvent(state.value, event)) {
          if (event.type === 'node.prompt_updated') {
            applyAgentPrompt(props.canvas, context.value.workflow_id, event.data)
          }
          if (event.type === 'slot.updated' && event.data.nodeId) emit('canvas-slot', event.data)
          if (atBottom.value || event.type === 'message.created' && event.data.role === 'user') scroll()
        }
      })
    } catch (error) {
      if (signal.aborted) return
      if (error.message === 'cursor_gap' || error.message === 'invalid_cursor') state.value = timeline(null)
      warning.value = '连接中断，正在重连'
      await new Promise(resolve => setTimeout(resolve, 1500))
    }
  }
}
watch([scopeKey, () => props.visible, () => props.available, () => props.hasHistory], async ([scope, visible], old) => {
  if (visible && preparingTab && preparingTab === context.value.tab_id && context.value.workflow_id && scope !== old?.[0]) {
    history.value = history.value.filter(row => row.id === selected.value)
    return
  }
  live?.abort()
  if (scope !== old?.[0]) {
    text.value = ''
    skill.value = null
    refs.value = []
    mediaModels.value = {}
    history.value = []
    legacy.value = []
    selected.value = ''
    state.value = timeline(null)
  }
  if (!visible) return
  const current = () => scope === scopeKey.value && props.visible
  if (props.available) request('models').then(data => { if (current()) models.value = data }).catch(() => {})
  Promise.all([getCodexSessions(space()).catch(() => ({})),
    context.value.team_id ? {} : getSessions(space()).catch(() => ({}))]).then(([enhanced, personal]) => {
    if (current()) legacy.value = [...(enhanced.sessions || []), ...(personal.sessions || []).map(row =>
      ({ thread_id: 'personal:' + row.id, summary: row.title }))]
  })
  if (!props.available && !props.hasHistory) {
    if (selected.value) open(selected.value)
    return
  }
  try {
    const rows = await request('conversations')
    if (!current()) return
    history.value = rows
    open(selected.value || rows[0]?.id, true)
  } catch { if (current()) warning.value = '会话列表读取失败' }
}, { immediate: true })
onUnmounted(() => live?.abort())

async function action(fn) {
  if (busy.value) return
  busy.value = true
  warning.value = ''
  try { await fn() } catch (error) { warning.value = '操作未完成 · ' + error.message }
  finally { busy.value = false }
}
function send(retrySlot) {
  if (!props.available || readOnly.value) return
  if (!retrySlot && question.value && text.value.trim()) {
    return answer(question.value, { text: text.value }, true)
  }
  const tab = context.value.tab_id
  const { payload } = agentDraft(text.value, refs.value, retrySlot ? undefined : props.canvas)
  const body = { ...payload, clientId: crypto.randomUUID(), skillId: skill.value?.id,
    mediaModels: mediaModels.value, retrySlot }
  return action(async () => {
    if (body.nodeContext && JSON.stringify(body.nodeContext).length > 32000) throw new Error('引用节点内容过长，请减少引用')
    if (body.text.length > 12000) throw new Error('消息和引用文本合计不能超过 12000 字')
    if (props.prepareCanvas && !active.value && (await request('runtime')).writeCanvas) {
      if (tab !== context.value.tab_id) return
      preparingTab = context.value.workflow_id ? null : tab
      try {
        const prepared = await props.prepareCanvas()
        await nextTick()
        if (prepared?.readOnly) body.canvasReadOnly = true
        if ((prepared?.workflowId ?? prepared) !== context.value.workflow_id) throw new Error('画布已切换')
      } finally { preparingTab = null }
    }
    if (tab !== context.value.tab_id) return
    const scope = scopeKey.value
    let id = state.value.id
    if (!id) {
      id = (await request('conversations', { workflowId: context.value.workflow_id })).id
      if (scope !== scopeKey.value) return
      history.value.unshift({ id, title: text.value.slice(0, 40) || '图片对话' })
      open(id)
    }
    const target = active.value
    if (target && !retrySlot) await request('runs/' + target.id + '/messages', { ...body, conversationId: id, mode: 'queue' })
    else await request('conversations/' + id + '/runs', body)
    if (scope !== scopeKey.value || selected.value !== id) return
    if (!retrySlot) { text.value = ''; refs.value = []; skill.value = null; mediaModels.value = {} }
  })
}
function control(run, type) {
  action(() => request('runs/' + run.id + '/' + type, {
    conversationId: state.value.id, ...(type === 'guide' && { activeRunId: active.value?.id })
  }))
}
async function rate(run, rating) {
  if (run.pendingRating || run.rating === rating) return
  run.pendingRating = rating
  run.ratingError = false
  try {
    await request('runs/' + run.id + '/feedback', { rating })
    run.rating = rating
  } catch {
    run.ratingError = true
  } finally {
    run.pendingRating = null
  }
}
function answer(card, value, fromComposer = false) {
  const conversationId = state.value.id
  return action(async () => {
    if (value.text != null && !value.text.trim()) return
    if (value.text?.length > 4000) throw new Error('回答不能超过 4000 字')
    await request('interactions/' + card.id + '/answers', { conversationId, version: card.version, answer: value })
    if (state.value.id !== conversationId) return
    if (fromComposer && text.value === value.text) text.value = ''
    delete answers.value[card.id]
  })
}
function attach(item) {
  if (item.id && refs.value.length < 8) refs.value.push(item)
}
function upload(event) {
  const files = [...event.target.files]
  event.target.value = ''
  const scope = scopeKey.value
  action(async () => {
    for (const file of files) {
      if (refs.value.length >= 8 || scope !== scopeKey.value) break
      if (file.type === 'text/plain' || /\.txt$/i.test(file.name)) {
        if (file.size > 48000) throw new Error('引用文本不能超过 12000 字')
        const content = await file.text()
        if (scope === scopeKey.value) addText(content)
        continue
      }
      const type = file.type.split('/')[0]
      const saved = await uploadCanvasFile(file, type, space())
      if (scope === scopeKey.value) attach({ id: saved.assetId, type, url: saved.url })
    }
  })
}
function canAttach() {
  if (readOnly.value) open()
  if (refs.value.length < 8) return true
  warning.value = '最多添加 8 个参考素材'
  return false
}
function addText(content, nodeId) {
  if (!canAttach()) return
  if (!content?.trim()) { warning.value = '引用文本为空'; return }
  if (content.length > 12000) { warning.value = '引用文本不能超过 12000 字'; return }
  warning.value = ''
  attach({ id: crypto.randomUUID(), type: 'text', content, nodeId })
}
defineExpose({
  addText,
  referenceSkill(value) { skill.value = value },
  addAttachmentFromUrl(url, type = 'image', name = '画布素材', nodeId) {
    if (!canAttach()) return
    if (busy.value) { warning.value = '正在处理，请稍后再试'; return }
    const scope = scopeKey.value
    return action(async () => {
      const saved = await saveAsset({ url, type, name, ...space(), source_node_id: nodeId, source_workflow_id: context.value.workflow_id })
      if (scope === scopeKey.value) attach({ id: saved.id, type, url, nodeId })
    })
  }
})
</script>

<template>
  <aside v-if="visible" class="runtime canvas-panel" aria-label="画布助手" :style="{ width: panelWidth + 'px' }">
    <div v-if="maxWidth > minWidth" class="resize-handle" role="separator" tabindex="0"
      aria-label="调整画布助手宽度" aria-orientation="vertical" title="拖动调整助手宽度"
      :aria-valuemin="minWidth" :aria-valuemax="maxWidth" :aria-valuenow="panelWidth"
      @pointerdown.stop.prevent="startResize" @pointermove.stop="resize" @click.stop
      @keydown.left.stop.prevent="setWidth(panelWidth + 16)" @keydown.right.stop.prevent="setWidth(panelWidth - 16)"
      @keydown.home.stop.prevent="setWidth(minWidth)" @keydown.end.stop.prevent="setWidth(maxWidth)" />
    <header>
      <label class="thread-title" title="历史会话">
        <span>{{ title }}</span><ChevronDown />
        <select aria-label="历史会话" :value="selected" :disabled="busy" @change="open($event.target.value)">
          <option value="">新对话</option>
          <option v-for="h in history" :key="h.id" :value="h.id">{{ h.title || '图片对话' }}</option>
          <option v-for="h in legacy" :key="h.thread_id" :value="'old:'+h.thread_id">历史 · {{ h.summary || '旧会话' }}</option>
        </select>
      </label>
      <span class="spacer" />
      <button title="新建对话" aria-label="新建对话" :disabled="busy" @click="open()"><SquarePen /></button>
      <button title="关闭" aria-label="关闭" @click="emit('close')"><X /></button>
    </header>
    <div class="thread-body">
      <main ref="list" aria-live="polite" @scroll.passive="trackScroll">
        <div v-if="available && !selected && !turns.length" class="empty">
          <strong>想对画布做什么？</strong>
          <button @click="emit('start-canvas-pick')"><Scan />从画布选择参考素材</button>
        </div>
        <article v-for="{ key, run, users, replies, slots, cards } in turns" :key="key">
          <div v-for="m in users" :key="m.id" class="user">
            <template v-for="(parts, group) in [m.chips, m.parts]" :key="group">
              <div v-if="parts.length" :class="group ? 'user-text' : 'chips'">
                <template v-for="(part, i) in parts" :key="i">
                  <PromptMediaTag v-if="part.mention" inline :text="part.appended ? part.text.slice(1).replace(/\d+$/, ' $&') : part.text" :media="part.media"
                    :tabindex="part.media || part.nodeId ? 0 : undefined"
                    :role="part.nodeId ? 'button' : undefined" :title="part.nodeId ? '定位到画布' : undefined"
                    @click="part.nodeId && emit('locate', part.nodeId)"
                    @keydown.enter.stop.prevent="part.nodeId && emit('locate', part.nodeId)"
                    @keydown.space.stop.prevent="part.nodeId && emit('locate', part.nodeId)"
                    @mouseenter="onHoverStart(part.media, $event)" @mouseleave="onHoverEnd"
                    @focus="onHoverStart(part.media, $event)" @blur="onHoverEnd" @keydown.esc.stop="onHoverEnd" />
                  <template v-else>{{ part.text }}</template>
                </template>
              </div>
            </template>
          </div>
          <section v-for="card in cards" :key="card.id" class="question">
            <strong>{{ card.question.title }}</strong>
            <p v-if="card.question.type === 'approval'">{{ card.question.model }} · {{ card.question.amount }} 积分</p>
            <div v-if="card.status === 'waiting' && run.status !== 'paused'" class="choices">
              <template v-if="card.question.type === 'approval'">
                <button :disabled="busy" @click="answer(card,{confirmed:false})">拒绝</button>
                <button class="solid" :disabled="busy" @click="answer(card,{confirmed:true})">确认执行</button>
              </template>
              <template v-else>
                <button v-for="option in card.question.options" :key="option" :disabled="busy" @click="answer(card,{text:option})">{{ option }}</button>
                <input v-model="answers[card.id]" aria-label="回答" placeholder="填写回答"
                  @keydown.enter.exact.prevent="!$event.isComposing && answers[card.id]?.trim() && answer(card,{text:answers[card.id]})">
                <button :disabled="busy || !answers[card.id]?.trim()" @click="answer(card,{text:answers[card.id]})">回答</button>
              </template>
            </div>
            <small v-else>{{ card.answer?.text || (card.answer ? card.answer.confirmed ? '已确认' : '已拒绝' : labels[run.status]) }}</small>
          </section>
          <section v-for="slot in slots" :key="slot.operationId" class="activity">
            <div class="activity-line">
              <details>
                <summary>
                  <CircleCheck v-if="slot.status === 'completed'" />
                  <CircleAlert v-else-if="['failed','timeout','cancelled'].includes(slot.status)" />
                  <LoaderCircle v-else class="working" />
                  {{ mediaLabels[slot.type] || '任务' }}{{ slot.status === 'failed' ? '生成失败' : labels[slot.status] || '处理中' }}
                  <ChevronRight class="chevron" />
                </summary>
                <p>任务 {{ slot.slot + 1 }}<template v-if="slot.nodeId && slot.writeback === 'written'"> · 已写入画布</template>
                  <template v-if="slot.type === 'image' && slot.amount > 0"> · {{ slot.points > 0 ? '消耗 ' + slot.points : '预估 ' + slot.amount }} 积分</template>
                </p>
              </details>
              <button v-if="available && slot.status === 'failed'" :disabled="busy" aria-label="重试此项" @click="send(slot.operationId)"><RotateCcw />重试</button>
              <small v-else-if="slot.points > 0">{{ slot.points }} 积分</small>
            </div>
            <small v-if="slot.writeback === 'conflict'">节点已变更，请手动查看结果</small>
            <div v-for="(url,i) in slot.outputs" :key="url" class="result" :class="{ 'image-result': slot.type === 'image' }">
              <button v-if="slot.type === 'image'" class="image" title="引用图片" aria-label="引用图片"
                :disabled="!available" @click="referenceResult(slot,url,i)">
                <img :src="url" alt="生成结果" @load="atBottom && scroll()">
              </button>
              <audio v-else-if="slot.type === 'audio'" :src="url" controls />
              <video v-else :src="url" controls @loadedmetadata="atBottom && scroll()" />
              <div class="result-actions">
                <button v-if="slot.nodeId && slot.writeback !== 'conflict'" title="定位到画布" aria-label="定位到画布"
                  @click="emit('locate', slot.nodeId)">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3" />
                    <circle cx="12" cy="12" r="4" />
                  </svg>
                </button>
                <button v-if="available && slot.type === 'image'" title="再次引用" aria-label="再次引用"
                  @click="referenceResult(slot,url,i)">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 4 3 10l6 6M3 10h10a8 8 0 0 1 8 8v2" />
                  </svg>
                </button>
              </div>
            </div>
          </section>
          <p v-if="state.stream[run.id]" class="stream">{{ state.stream[run.id].text }}</p>
          <AgentReply v-for="m in replies" :key="m.id" :text="m.text" :plain="!!run.promptLookup" />
          <details v-if="runNotice(run, slots)" class="notice">
            <summary><CircleAlert />{{ runNotice(run, slots) }}<ChevronRight class="chevron" /></summary>
            <p>{{ run.error || '请稍后重试' }}</p>
          </details>
          <div v-if="run.id" class="row">
            <button v-if="replies.length" title="复制回复" aria-label="复制回复" @click="copyReply(replies.at(-1))">
              <Check v-if="copied && copiedId === replies.at(-1).id" /><Copy v-else />
            </button>
            <span v-if="run.status === 'completed'" class="feedback">
              <button title="有帮助" aria-label="有帮助" :aria-pressed="(run.pendingRating ?? run.rating) === 1"
                :disabled="!!run.pendingRating || run.rating === 1" @click="rate(run, 1)"><ThumbsUp /></button>
              <button title="没帮助" aria-label="没帮助" :aria-pressed="(run.pendingRating ?? run.rating) === -1"
                :disabled="!!run.pendingRating || run.rating === -1" @click="rate(run, -1)"><ThumbsDown /></button>
              <small role="status">
                <template v-if="run.pendingRating">保存中…</template>
                <template v-else-if="run.ratingError">保存失败，请重试</template>
                <template v-else-if="run.rating">已反馈 · {{ run.rating === 1 ? '有帮助' : '没帮助' }}</template>
              </small>
            </span>
            <small v-else-if="run.status !== 'failed' && !run.error && !slots.some(s => ['sending','processing'].includes(s.status))" :title="run.tool">
              {{ labels[run.status] }}
            </small>
            <button v-if="run.status==='queued'" title="取消排队" @click="control(run,'cancel')"><X /></button>
            <small v-if="run.amount" class="cost">对话 {{ run.amount }} 积分</small>
          </div>
        </article>
      </main>
      <button v-if="!atBottom" class="jump" title="回到最新消息" aria-label="回到最新消息" @click="scroll"><ArrowDown /></button>
    </div>
    <p v-if="warning" role="alert">{{ warning }}</p>
    <p v-if="!available" role="status">助手暂未开放，可查看历史会话。</p>
    <section v-if="queued.length" class="outbox" aria-label="待发消息">
      <div v-for="{ run, preview } in queued" :key="run.id" class="pending-message">
        <ListEnd aria-hidden="true" />
        <span :title="preview">{{ preview }}</span>
        <button title="打断当前任务并优先执行这条消息" aria-label="引导" :disabled="busy || !active" @click="control(run, 'guide')">
          <CornerDownRight />引导
        </button>
        <button title="删除待发消息" aria-label="删除待发消息" :disabled="busy" @click="control(run, 'discard')"><Trash2 /></button>
      </div>
    </section>
    <footer v-if="!readOnly && (available || active)" @keydown.tab.stop>
      <div v-if="available && (skill || refs.length)" class="chips draft">
        <button v-if="skill" @click="skill=null">{{ skill.name }} <X /></button>
        <AgentReferenceCard v-for="(item, i) in draft.cards" :key="item.id + ':' + i" :item="item" @remove="refs.splice(i, 1)" />
      </div>
      <textarea v-if="available" ref="input" v-model="text" rows="2" :placeholder="question ? '输入回答，按回车提交' : '描述你想做的调整'" aria-label="消息" @keydown.enter.exact.prevent="!$event.isComposing && hasDraft && send()" />
      <div class="composer-actions">
        <template v-if="available">
          <input ref="file" hidden type="file" multiple accept="image/*,video/*,audio/*,text/plain,.txt" @change="upload">
          <AgentComposerTools v-model="mediaModels" :models="models" :disabled="busy || refs.length >= 8"
            @local="file.click()" @canvas="emit('start-canvas-pick')" @skills="emit('open-skills')" />
        </template>
        <span class="spacer" />
        <button v-if="available && (!active || hasDraft)" title="发送" aria-label="发送" class="solid" :disabled="busy || !hasDraft" @click="send()"><ArrowUp /></button>
        <button v-else-if="active?.status === 'paused'" class="solid" title="继续" aria-label="继续" :disabled="busy" @click="control(active,'resume')"><Play /></button>
        <button v-else-if="active" class="solid" title="暂停" aria-label="暂停" :disabled="busy || active.status === 'pausing'" @click="control(active,'pause')"><Pause /></button>
      </div>
    </footer>
    <footer v-else-if="readOnly">历史记录只读 <button v-if="available" @click="open()">新建对话</button></footer>
  </aside>
</template>

<style scoped>
.runtime {
  --ink: var(--canvas-chrome-strong);
  --muted: var(--canvas-chrome-muted);
  --line: var(--canvas-chrome-border);
  --paper: var(--canvas-chrome-surface);
  --soft: color-mix(in srgb, var(--ink) 5.5%, var(--paper));
  position: fixed;
  inset: 0 0 0 auto;
  z-index: 9000;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  border: 0;
  border-left: 1px solid var(--line);
  border-radius: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--canvas-chrome-text);
  container-type: inline-size;
}
.resize-handle{position:absolute;inset:0 auto 0 -8px;width:14px;z-index:1;display:grid;place-items:center;cursor:ew-resize;touch-action:none;user-select:none}
.resize-handle::before{content:'';width:4px;height:42px;border-radius:4px;background:var(--canvas-text-secondary);opacity:.5;transition:opacity .12s}
.resize-handle:is(:hover,:active,:focus-visible)::before{opacity:1;background:var(--canvas-text-primary)}
.resize-handle:focus-visible{outline:none}
.resize-handle:focus-visible::before{outline:1px solid var(--canvas-text-primary);outline-offset:3px}
header, .thread-title, button, .row, .feedback, .choices, .chips, .activity-line, summary, .composer-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
button, select, textarea, input {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  max-width: 100%;
  min-width: 0;
}
button, select, summary { cursor: pointer; }
button { justify-content: center; padding: 6px; min-height: 28px; border-radius: 7px; transition: background .12s; }
button:hover:not(:disabled), .thread-title:hover { background: var(--canvas-chrome-hover); color: var(--ink); }
button:disabled { cursor: default; opacity: .45; }
button.solid, button.solid:hover:not(:disabled) { background: var(--ink); color: var(--paper); }
button.solid:hover:not(:disabled) { opacity: .85; }
:focus-visible, .thread-title:has(:focus-visible) { outline: 2px solid currentColor; outline-offset: 2px; }
svg { flex: none; width: 16px; height: 16px; stroke-width: 1.8; }
.spacer { flex: 1; }
small { font-size: 12px; color: var(--muted); }
header { flex: none; border-bottom: 1px solid var(--line); padding: 9px 12px; gap: 4px; color: var(--ink); }
header button { width: 30px; height: 30px; }
header svg { width: 17px; height: 17px; }
.thread-title { position: relative; min-width: 0; border-radius: 7px; font-size: 14px; font-weight: 600; padding: 4px 6px; }
.thread-title span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.thread-title svg { width: 14px; color: var(--muted); }
.thread-title select { position: absolute; inset: 0; width: 100%; opacity: 0; }
option { color: var(--ink); background: var(--paper); }
.thread-body { flex: 1; min-height: 0; position: relative; }
main { height: 100%; overflow: auto; overscroll-behavior: contain; padding: 18px 18px 12px; }
article { display: grid; grid-template-columns: minmax(0, 1fr); gap: 9px; overflow-wrap: anywhere; font-size: 14px; }
article + article { margin-top: 21px; }
.empty { display: grid; justify-items: center; gap: 10px; padding-top: 30vh; }
.empty strong { color: var(--ink); font-size: 17px; font-weight: 550; }
.empty button { border: 1px solid var(--line); border-radius: 20px; padding: 6px 12px; font-size: 12px; }
.jump { position: absolute; bottom: 6px; left: 50%; transform: translateX(-50%); border-radius: 50%; background: var(--paper); border: 1px solid var(--line); box-shadow: var(--canvas-shadow-md); }
.user { justify-self: end; max-width: 92%; border-radius: 15px; padding: 9px 13px; color: var(--ink); background: var(--soft); }
.user:not(:last-child) { margin-bottom: 10px; }
.user-text, .stream { white-space: pre-wrap; user-select: text; }
.chips, .choices, .row { flex-wrap: wrap; }
.chips + .user-text { margin-top: 7px; }
.runtime .user :deep(.prompt-media-inline) {
  display: inline-flex;
  align-items: center;
  padding: 3px 7px 3px 4px;
  font-size: 12px;
  border: 1px solid var(--line);
  background: var(--paper);
  color: var(--canvas-chrome-text);
  border-radius: 8px;
  vertical-align: middle;
  line-height: 20px;
  margin: 0;
}
.user :deep(.prompt-media-tag-thumb) { width: 20px; height: 20px; margin-right: 5px; border-radius: 4px; }
.user-text :deep(.prompt-media-inline) { margin-inline: 3px; }
.user .prompt-media-inline[tabindex] { cursor: zoom-in; }
.user .prompt-media-inline[role=button] { cursor: pointer; }
.user .prompt-media-inline:hover { border-color: var(--canvas-border-active); }
.question { border: 1px solid var(--line); border-radius: 12px; padding: 12px; font-size: 13px; }
.question p { color: var(--muted); margin-top: 4px; }
.choices { margin-top: 10px; }
.choices input, .choices button { border: 1px solid var(--line); border-radius: 8px; padding: 5px 10px; }
.choices input { flex: 1 1 120px; }
.activity-line, .notice { color: var(--muted); font-size: 13px; }
.activity-line { justify-content: space-between; align-items: baseline; }
.activity-line button { font-size: 12px; color: var(--canvas-chrome-text); }
.activity-line button svg, .chevron { width: 13px; height: 13px; }
summary { width: fit-content; min-height: 26px; gap: 7px; list-style: none; }
summary::-webkit-details-marker { display: none; }
summary:hover, details[open] summary { color: var(--ink); }
summary .chevron { margin-left: -3px; }
details[open] .chevron { transform: rotate(90deg); }
details p { padding: 4px 0 5px 23px; font-size: 12px; user-select: text; }
@media (prefers-reduced-motion: no-preference) {
  .working { animation: rotate 1.2s linear infinite; }
  @keyframes rotate { to { transform: rotate(360deg); } }
}
.result { display: flex; align-items: flex-end; gap: 8px; margin-top: 9px; }
.image-result { position: relative; width: fit-content; max-width: 100%; }
.image { padding: 0; border-radius: 10px; overflow: hidden; }
.image:disabled { opacity: 1; }
.image img, video, audio { display: block; max-width: 100%; max-height: min(36vh, 380px); border-radius: 10px; }
video, audio { min-width: 0; }
.result-actions { display: flex; gap: 4px; flex: none; }
.result-actions button { border: 1px solid var(--line); }
.result-actions svg { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
.image-result .result-actions { position: absolute; bottom: 8px; right: 8px; }
@media (hover: hover) and (pointer: fine) {
  .image-result:not(:hover):not(:has(:focus-visible)) .result-actions {
    opacity: 0;
    pointer-events: none;
  }
}
.image-result .result-actions button {
  width: 30px;
  height: 30px;
  color: #fff;
  background: rgb(0 0 0 / 56%);
  border-color: rgb(255 255 255 / 22%);
  border-radius: 8px;
  backdrop-filter: blur(10px);
}
.image-result .result-actions button:hover { background: rgb(0 0 0 / 78%); }
.image-result .result-actions button:focus-visible { box-shadow: 0 0 0 3px #0009; }
.row { gap: 2px; color: var(--muted); font-size: 12px; }
.row:not(:has(> *)) { display: none; }
.feedback { gap: 1px; }
.feedback button[aria-pressed=true] { color: var(--ink); background: var(--soft); opacity: 1; }
.feedback button[aria-pressed=true] svg { fill: currentColor; }
.row svg { width: 15px; height: 15px; }
.cost { margin-left: auto; }
[role=alert], .runtime > [role=status] { padding: 5px 18px; font-size: 12px; overflow-wrap: anywhere; }
.outbox {
  margin: 10px 26px -12px;
  padding: 2px 5px 14px 11px;
  max-height: min(25vh, 136px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--line);
  border-radius: 15px 15px 0 0;
  background: var(--paper);
  color: var(--muted);
}
.pending-message { display: flex; align-items: center; gap: 5px; min-height: 34px; }
.pending-message + .pending-message { border-top: 1px solid var(--line); }
.pending-message span { flex: 1; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pending-message button { flex: none; gap: 4px; font-size: 12px; }
.pending-message svg { width: 14px; height: 14px; }
.outbox + footer { margin-top: 0; }
footer { position: relative; margin: 10px 12px 14px; padding: 11px; border-radius: 18px; border: 1px solid var(--line); background: var(--paper); box-shadow: 0 2px 9px #0000000b, var(--canvas-shadow-sm); }
footer:focus-within { border-color: var(--canvas-border-active); }
.draft { margin: 0 0 8px; max-height: 20vh; overflow-y: auto; }
.draft > button { border-radius: 8px; background: var(--soft); padding: 4px 8px; }
textarea { display: block; width: 100%; field-sizing: content; resize: none; min-height: 48px; max-height: 25vh; padding: 1px 3px; font-size: 14px; }
textarea:focus, .choices input:focus { box-shadow: none; outline: none; }
.choices input:focus-visible { outline: 1px solid var(--muted); }
textarea::placeholder { color: var(--muted); }
.composer-actions { margin-top: 7px; gap: 5px; }
.composer-actions .solid { flex: none; width: 30px; height: 30px; border-radius: 50%; }
.composer-actions .solid:focus-visible { outline-color: var(--ink); }
.composer-actions .solid svg { width: 18px; height: 18px; stroke-width: 2; }
.composer-actions .solid :is(.lucide-pause, .lucide-play) { width: 14px; height: 14px; fill: currentColor; }
@container (max-width: 380px) {
  main { padding-inline: 15px; }
}
</style>
