<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, Play, RefreshCw, Search, Square, X } from '@lucide/vue'

const props = defineProps({
  voices: { type: Array, required: true },
  selectedId: { type: String, default: '' },
  allowAuto: Boolean,
  showPersonal: Boolean,
  loading: Boolean,
  personalVoicesUnavailable: Boolean,
  previewUrls: { type: Map, default: () => new Map() },
  generatingPreviewId: { type: String, default: '' },
  previewCost: Number,
  generatePreview: Function
})
const emit = defineEmits(['select', 'close', 'refresh'])
const dialog = ref(null)
const tab = ref(props.showPersonal && props.voices.some(v => v.personal && v.id === props.selectedId) ? 'mine' : 'library')
const query = ref('')
const scene = ref('')
const language = ref('')
const gender = ref('')
const customId = ref(props.voices.find(voice => voice.id === props.selectedId)?.displayId || props.selectedId)
const page = ref(1)
const pageSize = 12
const playingId = ref('')
const previewError = ref('')
const pendingVoice = ref(null)
let audio
let closed = false

const visibleVoices = computed(() => props.voices.filter(voice => Boolean(voice.personal) === (tab.value === 'mine')))
const scenes = computed(() => [...new Set(visibleVoices.value.flatMap(voice => voice.scenes || []))])
const languages = computed(() => [...new Set(visibleVoices.value.map(voice => voice.language).filter(Boolean))])
const genders = { female: '女', male: '男' }
const hasGender = computed(() => visibleVoices.value.some(voice => voice.gender))
const filtered = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  return visibleVoices.value.filter(voice =>
    (!scene.value || voice.scenes?.includes(scene.value)) &&
    (!language.value || voice.language === language.value) &&
    (!gender.value || voice.gender === gender.value) &&
    [voice.name, voice.id, voice.displayId, voice.description, voice.language, ...(voice.scenes || [])]
      .some(value => value?.toLowerCase().includes(keyword))
  )
})
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const pageVoices = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize))

function stopPreview() {
  audio?.pause()
  audio = undefined
  playingId.value = ''
}

function previewUrl(voice) {
  return voice.previewUrl || props.previewUrls.get(voice.id)
}

async function previewVoice(voice) {
  const wasPlaying = playingId.value === voice.id
  stopPreview()
  pendingVoice.value = null
  previewError.value = ''
  if (wasPlaying) return
  const url = previewUrl(voice)
  if (!url) {
    if (props.generatePreview && !props.generatingPreviewId) {
      if (voice.isSystem) await generateAndPlay(voice)
      else pendingVoice.value = voice
    }
    return
  }
  const preview = new Audio(url)
  audio = preview
  playingId.value = voice.id
  preview.onended = () => { if (audio === preview) stopPreview() }
  try {
    await preview.play()
  } catch (error) {
    if (audio === preview) {
      stopPreview()
      previewError.value = error.name === 'NotAllowedError' ? '样音已就绪，请再点一次试听' : '试听加载失败'
    }
  }
}

async function confirmPreview() {
  const voice = pendingVoice.value
  if (!voice || props.generatingPreviewId) return
  pendingVoice.value = null
  await generateAndPlay(voice)
}

async function generateAndPlay(voice) {
  const startedOnTab = tab.value
  try {
    await props.generatePreview(voice.id, voice.isSystem)
    if (!closed && tab.value === startedOnTab && !audio && previewUrl(voice)) await previewVoice(voice)
  } catch (error) {
    if (!closed) previewError.value = error.message || '试听生成失败'
  }
}

const customVoice = computed(() => props.voices.find(voice => voice.id === customId.value || voice.displayId === customId.value) ||
  { id: customId.value, name: customId.value })
function submitCustomVoice(event) {
  if (event.submitter?.value === 'preview') previewVoice(customVoice.value)
  else selectVoice(customVoice.value.id)
}

function selectVoice(id) {
  emit('select', id)
  dialog.value?.close()
}

watch(tab, next => {
  query.value = scene.value = language.value = gender.value = previewError.value = ''
  page.value = 1
  if (next === 'mine' && !props.loading) emit('refresh')
})
watch([query, scene, language, gender], () => { page.value = 1 })
watch(pageCount, count => { page.value = Math.min(page.value, count) })
watch([tab, pageVoices, customId], () => {
  stopPreview()
  pendingVoice.value = null
})
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => {
  closed = true
  stopPreview()
})
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="voice-library nodrag nowheel" aria-label="音色选择"
      @close="emit('close')" @click.self="dialog.close()" @keydown.stop>
      <div class="library-content">
        <header class="library-header">
          <h2>音色选择</h2>
          <button type="button" aria-label="关闭音色库" @click="dialog.close()"><X :size="16" /></button>
        </header>
        <div class="library-toolbar">
          <div class="library-tabs" role="group" aria-label="音色来源">
            <button type="button" :aria-pressed="tab === 'library'" @click="tab = 'library'">音色库</button>
            <button v-if="showPersonal" type="button" :aria-pressed="tab === 'mine'" @click="tab = 'mine'">我的音色</button>
            <button type="button" :aria-pressed="tab === 'custom'" @click="tab = 'custom'">自定义音色 ID</button>
          </div>
          <label v-if="tab !== 'custom'" class="voice-search">
            <Search :size="14" />
            <input v-model="query" type="search" aria-label="搜索音色"
              :placeholder="tab === 'mine' ? '搜索名称或试听文案' : scenes.length ? '搜索名称、ID 或用途' : '搜索名称或音色 ID'" />
          </label>
        </div>
        <div v-if="pendingVoice" class="preview-confirm">
          <p>为「{{ pendingVoice.name }}」生成短样音，预计消耗 {{ previewCost }} 积分，样音将出现在生成历史。</p>
          <div class="voice-actions">
            <button type="button" @click="pendingVoice = null">取消</button>
            <button type="button" class="choose-voice" @click="confirmPreview">生成试听</button>
          </div>
        </div>
        <p v-if="generatingPreviewId" class="library-message" role="status">正在生成试听…</p>
        <p v-if="previewError" class="library-message" role="status">{{ previewError }}</p>
        <template v-if="tab !== 'custom'">
          <div v-if="tab === 'mine'" class="library-filters">
            <span class="library-message" role="status">{{ loading ? '正在加载我的音色…' : personalVoicesUnavailable ? '个人音色加载失败，请重试' : '音色设计和声音克隆成功后，会自动保存到这里。' }}</span>
            <button type="button" class="auto-voice" :disabled="loading" @click="emit('refresh')">
              <RefreshCw :size="13" />{{ personalVoicesUnavailable ? '重试' : '刷新' }}
            </button>
          </div>
          <div v-else-if="scenes.length || languages.length || hasGender || allowAuto" class="library-filters">
            <label v-if="scenes.length" class="filter-select">
              <select v-model="scene" aria-label="按场景筛选">
                <option value="">全部场景</option>
                <option v-for="item in scenes" :key="item" :value="item">{{ item }}</option>
              </select>
              <ChevronDown :size="14" />
            </label>
            <label v-if="languages.length" class="filter-select">
              <select v-model="language" aria-label="按语言筛选">
                <option value="">全部语言</option>
                <option v-for="item in languages" :key="item" :value="item">{{ item }}</option>
              </select>
              <ChevronDown :size="14" />
            </label>
            <div v-if="hasGender" class="library-tabs" role="group" aria-label="按性别筛选">
              <button v-for="(label, id) in { '': '全部', ...genders }" :key="id" type="button"
                :aria-pressed="gender === id" @click="gender = id">{{ label }}</button>
            </div>
            <button v-if="allowAuto" type="button" class="auto-voice" :aria-pressed="!selectedId"
              @click="selectVoice('')">自动音色</button>
          </div>
          <ul v-if="pageVoices.length" :key="[tab, page, scene, language, gender, query].join(':')" class="voice-list" @wheel.stop>
            <li v-for="voice in pageVoices" :key="voice.id" class="voice-option" :class="{ selected: selectedId === voice.id }">
              <div class="voice-info">
                <div class="voice-title">
                  <strong>{{ voice.name }}</strong>
                  <small v-if="!voice.personal">ID：{{ voice.displayId || voice.id }}</small>
                  <span v-for="tag in voice.scenes" :key="tag" class="scene-tag">{{ tag }}</span>
                </div>
                <p v-if="voice.description" class="voice-description">{{ voice.description }}</p>
              </div>
              <div class="voice-actions">
                <span v-if="voice.language">{{ voice.language }}</span>
                <span v-if="voice.gender">{{ genders[voice.gender] }}</span>
                <button v-if="previewUrl(voice) || generatePreview" type="button"
                  :disabled="!previewUrl(voice) && !!generatingPreviewId" @click="previewVoice(voice)">
                  <Square v-if="playingId === voice.id" :size="13" /><Play v-else :size="13" />
                  {{ playingId === voice.id ? '停止' : '试听' }}
                </button>
                <button type="button" class="choose-voice" @click="selectVoice(voice.id)">
                  {{ selectedId === voice.id ? '已选' : '选择' }}
                </button>
              </div>
            </li>
          </ul>
          <p v-else class="library-message voice-empty">{{ tab === 'mine' && !query.trim()
            ? loading || personalVoicesUnavailable ? '' : '暂无个人音色'
            : '未找到音色' }}</p>
          <footer class="library-footer">
            <span>共 {{ filtered.length }} 条</span>
            <div v-if="pageCount > 1" class="pagination">
              <button type="button" :disabled="page === 1" @click="page--">上一页</button>
              <span>{{ page }} / {{ pageCount }}</span>
              <button type="button" :disabled="page === pageCount" @click="page++">下一页</button>
            </div>
          </footer>
        </template>
        <form v-else class="custom-voice" @submit.prevent="submitCustomVoice">
          <label>音色 ID
            <input v-model.trim="customId" type="text" required pattern="[A-Za-z0-9_.\-]{1,128}" maxlength="128"
              placeholder="输入音色 ID" />
          </label>
          <button type="submit" class="choose-voice">使用此音色</button>
          <button v-if="generatePreview || previewUrl(customVoice)" type="submit" value="preview"
            :disabled="!customId || (!previewUrl(customVoice) && !!generatingPreviewId)">
            <Square v-if="playingId && playingId === customVoice.id" :size="13" /><Play v-else :size="13" />
            {{ playingId && playingId === customVoice.id ? '停止' : '试听' }}
          </button>
        </form>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.voice-library {
  box-sizing: border-box;
  width: min(780px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  margin: auto;
  padding: 0;
  overflow: auto;
  color: var(--canvas-text-primary);
  background: var(--canvas-bg-elevated);
  border: 1px solid var(--canvas-border-default);
  border-radius: 12px;
  box-shadow: var(--canvas-shadow-lg);
  font: 13px/1.45 system-ui, sans-serif;
}
.voice-library::backdrop { background: rgb(0 0 0 / 48%); }
.library-content { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 18px; }
.library-header, .library-toolbar, .library-filters, .voice-option, .voice-actions, .library-footer, .pagination {
  display: flex;
  align-items: center;
  gap: 8px;
}
.library-header, .library-toolbar, .voice-option, .library-footer { justify-content: space-between; }
.library-toolbar, .library-filters, .voice-actions { flex-wrap: wrap; }
.library-header { padding-bottom: 10px; border-bottom: 1px solid var(--canvas-border-subtle); }
.library-header h2 { margin: 0; font-size: 15px; font-weight: 600; }
.voice-search { position: relative; width: min(230px, 100%); }
.voice-search svg { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--canvas-text-secondary); pointer-events: none; }
.voice-search input { width: 100%; padding-left: 31px; }
.filter-select { position: relative; min-width: 114px; }
.filter-select select { width: 100%; appearance: none; padding-right: 28px; cursor: pointer; }
.filter-select svg { position: absolute; right: 9px; top: 50%; transform: translateY(-50%); color: var(--canvas-text-secondary); pointer-events: none; }
.library-tabs { display: flex; gap: 3px; }
.library-tabs button[aria-pressed=true], .auto-voice[aria-pressed=true] { background: var(--canvas-border-subtle); font-weight: 600; }
.auto-voice { margin-left: auto; }
button, input, select {
  padding: 5px 8px;
  color: inherit;
  background: var(--canvas-bg-elevated);
  border: 1px solid var(--canvas-border-default);
  border-radius: 6px;
  font: inherit;
}
button { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; white-space: nowrap; }
button:hover:not(:disabled) { border-color: var(--canvas-border-active); }
button:disabled { opacity: .45; cursor: not-allowed; }
:focus-visible { outline: 2px solid var(--canvas-text-primary); outline-offset: 2px; }
.voice-list, .voice-empty { height: min(54dvh, 480px); }
.voice-empty { display: grid; place-items: center; }
.library-footer { min-height: 31px; }
.voice-list { display: grid; align-content: start; gap: 6px; overflow: auto; overscroll-behavior: contain; margin: 0; padding: 0; }
.voice-option { padding: 10px 12px; border: 1px solid var(--canvas-border-subtle); border-radius: 8px; }
.voice-option:hover { border-color: var(--canvas-border-default); }
.voice-option.selected { background: var(--canvas-border-subtle); border-color: var(--canvas-border-active); }
.voice-info { display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.voice-title { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px; }
.voice-title strong { font-size: 14px; font-weight: 600; }
.voice-title small { font-variant-numeric: tabular-nums; }
.scene-tag { font-size: 11px; border-radius: 4px; padding: 2px 6px; background: color-mix(in srgb, var(--canvas-text-primary) 8%, transparent); }
.voice-description { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.voice-info small, .voice-description, .voice-actions span, .library-footer, .library-message { color: var(--canvas-text-secondary); font-size: 12px; }
.voice-option .voice-actions { flex: none; }
.voice-actions { justify-content: flex-end; }
.choose-voice { color: var(--canvas-bg-elevated); background: var(--canvas-text-primary); }
.preview-confirm { display: grid; gap: 8px; padding: 8px 10px; border: 1px solid var(--canvas-border-default); border-radius: 7px; }
.preview-confirm p, .library-message { margin: 0; }
.custom-voice { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; }
.custom-voice label { display: grid; flex: 1; gap: 6px; }
.custom-voice input { min-width: 0; }
@media (max-width: 640px) {
  .library-content { padding: 12px; }
  .voice-option { flex-direction: column; align-items: stretch; }
  .voice-actions button:first-of-type { margin-left: auto; }
  .voice-search { width: 100%; }
  .filter-select { flex: 1; min-width: 110px; }
}
</style>
