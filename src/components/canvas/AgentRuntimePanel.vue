<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { ArrowUp, Plus, X, Pause, Play, Square, Paperclip, Scan, BookOpen, RotateCcw, History, ThumbsUp, ThumbsDown } from '@lucide/vue'
import { uploadCanvasFile } from '@/api/canvas/direct-upload.js'
import { saveAsset } from '@/api/canvas/assets.js'
import { agentRequest } from '@/api/canvas/agentRuntime.js'
import { getSessions, getSessionMessages } from '@/api/canvas/ai-assistant.js'
import { getCodexSessions, getCodexSessionMessages } from '@/api/codex-agent.js'
import { applyEvent, timeline } from '@/utils/agentTimeline.js'

const props = defineProps({ visible: Boolean, canvasContext: Object, available: { type: Boolean, default: true }, hasHistory: Boolean })
const emit = defineEmits(['close','width-change','open-skills','start-canvas-pick'])
const state = ref(timeline(null))
const history = ref([])
const legacy = ref([])
const selected = ref('')
const text = ref('')
const skill = ref(null)
const refs = ref([])
const busy = ref(false)
const warning = ref('')
const models = ref({})
const mediaModels = ref({})
const ordinary = ref(false)
const deep = ref(false)
const webSearch = ref(false)
const mode = ref('queue')
const list = ref()
const file = ref()
const answers = ref({})
const labels = { queued: '排队中', running: '处理中', waiting_input: '等待回答', waiting_tools: '等待任务',
  paused: '已暂停', pausing: '正在暂停', failed: '失败', cancelled: '助手已停止，已受理任务仍会核对',
  processing: '生成中', unknown: '待核对', reserved: '准备中', sending: '提交中', completed: '已完成', timeout: '已超时' }
const active = computed(() => state.value.runs.find(r => r.id === state.value.activeRunId))
const context = computed(() => props.canvasContext || {})
const scopeKey = computed(() => [context.value.workflow_id, context.value.team_id].join('/'))
const space = () => ({ teamId: context.value.team_id, spaceType: context.value.space_type || 'personal' })
const readOnly = computed(() => selected.value.startsWith('old:'))
let live
const request = (path, body, signal) => agentRequest(context.value, path, body, signal)
function scroll() {
  nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight })
}
async function open(id = '') {
  live?.abort()
  live = new AbortController()
  const { signal } = live
  selected.value = id
  state.value = timeline(null)
  refs.value = []
  answers.value = {}
  warning.value = ''
  if (!id) return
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
        if (!signal.aborted && applyEvent(state.value, event)) scroll()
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
  emit('width-change', Math.min(window.innerWidth, 416))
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
    open(selected.value || rows[0]?.id)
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
  const scope = scopeKey.value
  const body = { text: text.value, clientId: crypto.randomUUID(), skillId: skill.value?.id,
    attachments: refs.value, sourceNodeId: refs.value.find(a => a.nodeId)?.nodeId,
    mediaModels: mediaModels.value, webSearch: webSearch.value, legacy: ordinary.value, deepThink: deep.value, retrySlot }
  return action(async () => {
    let id = state.value.id
    if (!id) {
      id = (await request('conversations', { workflowId: context.value.workflow_id })).id
      if (scope !== scopeKey.value) return
      history.value.unshift({ id, title: text.value.slice(0, 40) || '图片对话' })
      open(id)
    }
    const target = active.value
    if (target && !retrySlot) await request('runs/' + target.id + '/messages', { ...body, conversationId: id, mode: mode.value })
    else await request('conversations/' + id + '/runs', body)
    if (scope !== scopeKey.value || selected.value !== id) return
    if (!retrySlot) { text.value = ''; refs.value = []; skill.value = null; mediaModels.value = {} }
    mode.value = 'queue'
  })
}
function control(run, type) {
  action(() => request('runs/' + run.id + '/' + type, { conversationId: state.value.id }))
}
function rate(run, rating) {
  action(async () => {
    await request('runs/' + run.id + '/feedback', { rating })
    run.rating = rating
  })
}
function answer(card, value) {
  action(() => request('interactions/' + card.id + '/answers', { conversationId: state.value.id, version: card.version, answer: value }))
}
function attach(item) {
  if (item.id && refs.value.length < 8) refs.value.push(item)
}
function upload(event) {
  const files = [...event.target.files]
  event.target.value = ''
  const scope = scopeKey.value
  action(async () => {
    for (const image of files) {
      if (refs.value.length >= 8 || scope !== scopeKey.value) break
      const saved = await uploadCanvasFile(image, 'image', space())
      if (scope === scopeKey.value) attach({ id: saved.assetId, type: 'image', name: image.name })
    }
  })
}
defineExpose({
  referenceSkill(value) { skill.value = value },
  addAttachmentFromUrl(url, type = 'image', name = '画布素材', nodeId) {
    const scope = scopeKey.value
    action(async () => {
      const saved = await saveAsset({ url, type, name, ...space(), source_node_id: nodeId, source_workflow_id: context.value.workflow_id })
      if (scope === scopeKey.value) attach({ id: saved.id, type, name, nodeId })
    })
  }
})
</script>

<template>
  <aside v-if="visible" class="runtime canvas-panel" aria-label="画布助手">
    <header><strong>画布助手</strong><span class="spacer" />
      <button title="新建对话" :disabled="busy" @click="open()"><Plus /></button>
      <button title="关闭" @click="emit('close')"><X /></button>
    </header>
    <nav><History /><select aria-label="历史会话" :value="selected" :disabled="busy" @change="open($event.target.value)">
      <option value="">新对话</option>
      <option v-for="h in history" :key="h.id" :value="h.id">{{ h.title || '图片对话' }}</option>
      <option v-for="h in legacy" :key="h.thread_id" :value="'old:'+h.thread_id">历史 · {{ h.summary || '旧会话' }}</option>
    </select></nav>
    <main ref="list" aria-live="polite">
      <p v-if="available && !state.messages.length" class="hint">描述想法，或从画布选取参考素材。</p>
      <template v-for="run in (readOnly ? [{id:undefined}] : state.runs)" :key="run.id">
        <p v-for="m in state.messages.filter(m => m.run_id === run.id && m.role === 'user')" :key="m.id" class="user">{{ m.text }}<small v-for="(a,i) in m.attachments" :key="i"> @图片{{ i+1 }}</small></p>
        <section v-for="card in state.cards.filter(c => c.run_id === run.id)" :key="card.id">
          <b>{{ card.question.title }}</b>
          <p v-if="card.question.type === 'approval'">{{ card.question.model }} · {{ card.question.amount }} 积分</p>
          <div v-if="card.status === 'waiting' && run.status !== 'paused'" class="row">
            <template v-if="card.question.type === 'approval'">
              <button :disabled="busy" @click="answer(card,{confirmed:false})">拒绝</button>
              <button class="solid" :disabled="busy" @click="answer(card,{confirmed:true})">确认执行</button>
            </template>
            <template v-else>
              <button v-for="option in card.question.options" :key="option" :disabled="busy" @click="answer(card,{text:option})">{{ option }}</button>
              <input v-model="answers[card.id]" aria-label="回答" placeholder="填写回答">
              <button :disabled="busy || !answers[card.id]?.trim()" @click="answer(card,{text:answers[card.id]})">回答</button>
            </template>
          </div>
          <small v-else>{{ card.answer?.text || (card.answer ? card.answer.confirmed ? '已确认' : '已拒绝' : labels[run.status]) }}</small>
        </section>
        <section v-for="slot in state.slots.filter(s => s.run_id === run.id)" :key="slot.operationId">
          <div class="row">任务 {{ slot.slot+1 }} · {{ labels[slot.status] || slot.status }}
            <button v-if="available && slot.status === 'failed'" :disabled="busy" @click="send(slot.operationId)"><RotateCcw /> 重试此项</button>
          </div>
          <small v-if="slot.writeback === 'conflict'">节点已变更，请手动查看结果</small>
          <template v-for="(url,i) in slot.outputs" :key="url">
            <button v-if="slot.type === 'image'" title="引用图片" @click="attach({id:'result:'+slot.operationId+':'+i,type:'image'})"><img :src="url" alt="生成结果"></button>
            <audio v-else-if="slot.type === 'audio'" :src="url" controls />
            <video v-else :src="url" controls />
          </template>
        </section>
        <p v-if="state.stream[run.id]">{{ state.stream[run.id].text }}</p>
        <p v-for="m in state.messages.filter(m => m.run_id === run.id && m.role === 'assistant')" :key="m.id">{{ m.text }}</p>
        <div v-if="run.id" class="row"><small>{{ labels[run.status] }} {{ run.error === 'model_revision_unavailable' ? '模型配置已变更，请恢复原配置后继续' : run.error || run.tool || '' }} {{ run.amount ? run.amount+' 积分' : '' }}</small>
          <template v-if="run.status==='completed'">
            <button title="有帮助" :aria-pressed="run.rating===1" @click="rate(run,1)"><ThumbsUp /></button>
            <button title="没帮助" :aria-pressed="run.rating===-1" @click="rate(run,-1)"><ThumbsDown /></button>
          </template>
          <button v-if="run.status==='queued'" title="取消排队" @click="control(run,'cancel')"><X /></button>
        </div>
      </template>
    </main>
    <p v-if="warning" role="alert">{{ warning }}</p>
    <p v-if="!available" role="status">助手暂未开放，可查看历史会话。</p>
    <footer v-if="!readOnly && (available || active)">
      <div v-if="active" class="row">
        <select v-if="available" v-model="mode" aria-label="发送方式"><option value="queue">排队</option><option value="steer">补充</option><option value="interrupt">打断并优先</option></select>
        <button v-if="active.status==='paused'" :disabled="busy" @click="control(active,'resume')"><Play /> 继续</button>
        <button v-else :disabled="busy" @click="control(active,'pause')"><Pause /> 暂停</button>
        <button :disabled="busy" @click="control(active,'cancel')"><Square /> 停止</button>
      </div>
      <template v-if="available">
      <div class="row">
        <button v-if="skill" @click="skill=null">{{ skill.name }} <X /></button>
        <button v-for="(a,i) in refs" :key="i" :title="a.name" @click="refs.splice(i,1)">@图片{{ i+1 }} <X /></button>
      </div>
      <textarea v-if="available" v-model="text" placeholder="输入需求，Enter 发送" aria-label="消息" @keydown.enter.exact.prevent="!$event.isComposing && (text.trim() || refs.length) && send()" />
      <div class="row">
        <select v-if="available" v-model="ordinary" aria-label="对话模式"><option :value="false">增强</option><option :value="true">普通</option></select>
        <select v-for="(items,kind) in models" :key="kind" v-model="mediaModels[kind]" :aria-label="kind">
          <option :value="undefined">{{ {image:'图片',video:'视频',audio:'音频'}[kind] }}模型</option>
          <option v-for="item in items" :key="item.name" :value="item.name">{{ item.displayName }}</option>
        </select>
      </div>
      <div class="row">
        <input ref="file" hidden type="file" multiple accept="image/*" @change="upload">
        <button title="上传图片" :disabled="busy" @click="file.click()"><Paperclip /></button>
        <button title="从画布选取" @click="emit('start-canvas-pick')"><Scan /></button>
        <button title="技能市场" @click="emit('open-skills')"><BookOpen /></button>
        <button :aria-pressed="webSearch" @click="webSearch=!webSearch">联网</button>
        <button :aria-pressed="deep" @click="deep=!deep">深度思考</button>
        <span class="spacer" />
        <button title="发送" class="solid" :disabled="busy || (!text.trim() && !refs.length)" @click="send()"><ArrowUp /></button>
      </div>
      </template>
    </footer>
    <footer v-else-if="readOnly">历史记录只读 <button v-if="available" @click="open()">新建对话</button></footer>
  </aside>
</template>

<style scoped>
.runtime{position:fixed;inset:0 0 0 auto;width:min(416px,100vw);z-index:9000;display:flex;flex-direction:column;background:var(--canvas-bg-secondary);color:var(--canvas-text-primary);border-left:1px solid var(--canvas-border-subtle);font:13px/1.6 system-ui;box-shadow:-4px 0 20px #0001}
header,nav,.row,button{display:flex;align-items:center;gap:6px}
header,nav{padding:10px 16px;border-bottom:1px solid var(--canvas-border-subtle)}
.row{flex-wrap:wrap;margin:5px 0}
.spacer,nav select{flex:1}
main{flex:1;min-height:0;overflow:auto;padding:16px}
p{white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0}
.user{margin:14px 0 10px auto;padding:8px 12px;border-radius:12px;width:fit-content;max-width:90%;background:var(--canvas-bg-tertiary)}
.hint,small{color:var(--canvas-text-secondary)}
.hint{text-align:center;margin:25vh auto}
footer,section{border:1px solid var(--canvas-border-subtle);border-radius:12px;margin:10px 0;padding:10px}
footer,[role=alert]{margin:10px 14px}
button,select,input,textarea{font:inherit;color:inherit;background:transparent;border:1px solid transparent;border-radius:7px;padding:5px;max-width:100%}
textarea{resize:vertical;width:100%;min-height:68px;box-sizing:border-box}
button,select{cursor:pointer}
select,input,button:hover,button[aria-pressed=true]{background:var(--canvas-bg-tertiary)}
footer select{max-width:30%}
option{background:var(--canvas-bg-secondary)}
button:disabled{cursor:default;opacity:.45}
button.solid{background:var(--canvas-text-primary);color:var(--canvas-bg-secondary)}
:focus-visible{outline:2px solid currentColor;outline-offset:2px}
svg{width:16px;height:16px}
img,video,audio{max-width:100%;max-height:200px;border-radius:8px}
</style>
