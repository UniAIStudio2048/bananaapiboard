<script setup>
import { computed, reactive, ref, useId, watch } from 'vue'
import { Settings2, ChevronDown, X, FileText, Film, AudioLines, Plus } from '@lucide/vue'
import apiClient from '@/api/client'
import { seedVoices, resolveSeedVoiceId } from '@/config/seedVoices'
import { seedVoiceDetails } from '@/config/seedVoiceDetails'
import { getQwenVoices, loadQwenCatalog } from '@/config/qwenVoices'
import { listSeedSystemVoicePreviews, requestSeedSystemVoicePreview } from '@/utils/seedVoicePreview'
import { seedLanguages } from '@/utils/seedMediaTools'
import { seedModes, qwenModes } from '@/utils/speechInput'
import { getMentionPreviewImageSrc } from '@/utils/promptMention'
import SpeechVoiceLibrary from './SpeechVoiceLibrary.vue'

const props = defineProps(['provider', 'model', 'input', 'options', 'issue', 'result', 'selectedUrl', 'toolbarTarget', 'previewCost', 'generatePreview', 'addReference', 'readonly', 'references', 'availableMedia', 'prompt', 'separation'])
const emit = defineEmits(['patch', 'busy', 'select', 'splitTracks', 'importText', 'insertReference', 'removeReference', 'hoverReference', 'leaveReference'])
const seed = computed(() => props.provider === 'seed')
const mode = computed(() => props.input.mode)
const video = computed(() => mode.value?.startsWith('video_'))
const speak = computed(() => ['generate', 'video_voiceover'].includes(mode.value))
const refs = { generate: ['audio', 'image', 'video'], video_voiceover: ['video', 'audio'], video_dubbing: ['video'], separate: ['audio'], clone: ['audio'] }
const acceptsText = computed(() => ['tts', 'design'].includes(mode.value))
const referenceFileInput = ref(null)
const availableTypes = computed(() => (refs[mode.value] || []).filter(kind =>
  props.provider !== 'seed' || props.availableMedia.includes(kind)))
const referenceFileAccept = computed(() => acceptsText.value ? '.txt,text/plain' : availableTypes.value.map(kind => kind + '/*').join(','))
const languages = seedLanguages
const sliders = computed(() => seed.value
  ? [['speech_rate','语速',-50,100,1,0],['loudness_rate','音量',-50,100,1,0],['pitch_rate','音调',-12,12,1,0]]
  : [['rate','语速',0.5,2,0.1,1],['pitch','音调',0.5,2,0.1,1],['volume','音量',0,100,1,50]])
const voiceLibraryOpen = ref(false)
const parametersId = useId()
const parametersTrigger = ref(null)
const parametersPanel = ref(null)
const parametersOpen = ref(false)
const panelStyle = ref({})
const outputFormats = { wav: 'WAV', mp3: 'MP3', ogg_opus: 'Opus' }
const busy = ref('')
const error = ref('')
const catalog = ref({})
const catalogRefresh = ref(0)
const catalogLoading = ref(false)
const personalVoicesUnavailable = ref(false)
const voices = computed(() => {
  if (seed.value) {
    return seedVoices.map(([id, name, number]) => {
      const gender = id.match(/_(female|male)_/)?.[1]
      return { id, name, displayId: String(number), gender, isSystem: true, ...seedVoiceDetails[number] }
    })
  }
  return getQwenVoices(catalog.value)
})
const previewUrls = reactive(new Map())
const generatingPreviewId = ref('')
const previewListReady = preloadVoicePreviews()

async function preloadVoicePreviews() {
  if (!seed.value) return
  try {
    const previews = await listSeedSystemVoicePreviews(apiClient, props.model)
    for (const [id, url] of Object.entries(previews)) previewUrls.set(id, url)
  } catch {
    // 单条试听仍可在点击时读取缓存或显示接口错误。
  }
}

async function loadPreview(id, isSystem) {
  if (generatingPreviewId.value) throw new Error('已有试听在生成，请稍候')
  generatingPreviewId.value = id
  try {
    if (isSystem) {
      await previewListReady
      if (previewUrls.has(id)) return
    }
    const url = isSystem
      ? await requestSeedSystemVoicePreview(apiClient, { model: props.model, speaker: id })
      : await props.generatePreview(id)
    previewUrls.set(id, url)
  } finally {
    generatingPreviewId.value = ''
  }
}

const selectedVoiceId = computed(() => seed.value ? props.options.speaker || '' : props.input.voice || '')
const selectedVoice = computed(() => voices.value.find(voice => voice.id === selectedVoiceId.value))
const selectedVoiceLabel = computed(() => selectedVoice.value?.name ||
  selectedVoiceId.value)
const parametersLabel = computed(() => seed.value
  ? outputFormats[props.input.output_format] + ' · ' + (props.input.sample_rate || 44100) / 1000 + ' kHz'
  : mode.value === 'tts' ? 'MP3 · 24 kHz' : '声音参数')
const speechNotice = computed(() => {
  if (error.value) return error.value
  if (props.input?.mode === 'design' && (!props.input.description?.trim() || !props.input.text?.trim())) return ''
  if (props.input?.mode === 'clone' && props.issue === '请从节点左侧连接音频') return ''
  if (props.issue === '请从节点左侧连接视频') return ''
  return (props.issue === '请填写文案' ? '' : props.issue) ||
    (video.value ? '请使用 4–360 秒视频，翻配需带对白' : '')
})
const update = (key, value) => emit('patch', { [key]: value })

function positionParameters(event) {
  if (event.newState !== 'open') return
  const rect = parametersTrigger.value.getBoundingClientRect()
  const width = Math.min(310, window.innerWidth - 24)
  const above = rect.top - 20
  const below = window.innerHeight - rect.bottom - 20
  const openAbove = above >= Math.min(380, below)
  panelStyle.value = {
    left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) + 'px',
    width: width + 'px',
    maxHeight: Math.max(0, openAbove ? above : below) + 'px',
    ...(openAbove ? { bottom: window.innerHeight - rect.top + 8 + 'px' } : { top: rect.bottom + 8 + 'px' })
  }
}

function selectOutputFormat(format) {
  emit('patch', { output_format: format, sample_rate: format === 'ogg_opus' ? 48000 : props.options.sample_rate })
}

function updateReferenceVoice(event) {
  if (!event.target.reportValidity()) return
  const value = event.target.value.trim()
  const id = seed.value
    ? value.split(/[,，;]/).map(item => resolveSeedVoiceId(item.trim())).join(',')
    : voices.value.find(voice => voice.displayId === value)?.id || value
  event.target.value = voices.value.find(voice => voice.id === id)?.displayId || id
  update(seed.value ? 'speaker' : 'voice', id)
}

watch(mode, () => {
  parametersPanel.value?.hidePopover()
  voiceLibraryOpen.value = false
})

watch([() => props.model, mode, () => props.result?.voice_id, catalogRefresh], async (_, __, onCleanup) => {
  error.value = ''
  if (!props.provider || seed.value || mode.value !== 'tts') return
  personalVoicesUnavailable.value = false
  catalogLoading.value = true
  let active = true
  onCleanup(() => { active = false })
  try {
    const data = await loadQwenCatalog(apiClient, props.model)
    if (active) catalog.value = data
  } catch {
    if (active) personalVoicesUnavailable.value = true
  } finally {
    if (active) catalogLoading.value = false
  }
}, { immediate: true })

async function upload(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy.value || props.readonly) return
  const mediaType = acceptsText.value ? 'text' : file.type.split('/')[0]
  if (acceptsText.value ? !/\.txt$/i.test(file.name) : !props.addReference || !availableTypes.value.includes(mediaType)) {
    error.value = '请选择当前模式支持的参考素材'
    return
  }
  busy.value = mediaType
  emit('busy', true)
  error.value = ''
  try {
    if (acceptsText.value) {
      const limit = mode.value === 'design' ? 200 : 5000
      if (file.size > limit * 4 + 3) throw new Error('文案不能超过 ' + limit + ' 字')
      const content = (await file.text()).trim()
      if (!content) throw new Error('文本文件为空')
      const expandedText = [props.input.text, content].filter(Boolean).join('\n')
      if ([...expandedText].length > limit) throw new Error('文案不能超过 ' + limit + ' 字')
      const text = [props.prompt ?? props.input.text, content].filter(Boolean).join('\n')
      emit('importText', text)
    } else {
      await props.addReference(file, mediaType)
    }
  } catch (e) {
    error.value = e.message || '上传失败'
  } finally {
    busy.value = ''
    emit('busy', false)
  }
}
</script>

<template>
  <div class="speech nodrag nowheel" @keydown.stop @click.stop>
    <template v-if="provider">
      <div v-if="seed && !speak" class="row">
        <strong>{{ mode === 'video_dubbing' ? '视频翻配' : '音频分轨' }}</strong>
        <button type="button" :disabled="readonly || !!busy" @click="update('mode', 'generate')">切换到音频生成</button>
      </div>
      <div v-else class="tabs" role="group" aria-label="声音模式">
        <button v-for="(label, id) in seed ? seedModes : qwenModes" :key="id" type="button"
          :aria-pressed="mode === id" :disabled="!!busy" @click="update('mode', id)">{{ label }}</button>
      </div>
      <div class="row">
        <div v-for="reference in references" :key="reference.tag" class="speech-reference-card"
          @mouseenter="emit('hoverReference', reference, $event)" @mouseleave="emit('leaveReference')">
          <button class="speech-reference-thumb" type="button"
            :title="reference.text || reference.tag" :aria-label="reference.tag"
            :disabled="readonly || mode === 'video_dubbing'"
            @mousedown.prevent @click="emit('insertReference', reference.tag)">
            <img v-if="reference.type === 'image'" :src="getMentionPreviewImageSrc(reference)" alt="" loading="lazy" />
            <video v-else-if="reference.type === 'video'" :src="reference.url" muted playsinline
              preload="metadata" @loadeddata="$event.target.currentTime = 0.1" />
            <AudioLines v-else-if="reference.type === 'audio'" :size="24" aria-hidden="true" />
            <span v-else class="speech-reference-text"><FileText :size="14" aria-hidden="true" />{{ reference.text }}</span>
            <span class="speech-reference-tag">{{ reference.tag }}</span>
          </button>
          <button v-if="!readonly" type="button" class="speech-reference-remove"
            :aria-label="'移除 ' + reference.tag" @click="emit('removeReference', reference)">
            <X :size="12" aria-hidden="true" />
          </button>
        </div>
        <input ref="referenceFileInput" type="file" class="speech-reference-file"
          :accept="referenceFileAccept" @change="upload($event)" />
        <button type="button" class="speech-reference-add" :disabled="readonly || !!busy || (seed && !availableTypes.length)"
          :title="acceptsText ? '添加 TXT 文案到下方输入框' : mode === 'clone' ? '添加参考录音' : '添加参考素材'"
          @click="referenceFileInput?.click()">
          <Plus :size="18" aria-hidden="true" />
          <span>{{ busy ? '添加中…' : '添加' }}</span>
        </button>
      </div>
      <div v-if="speak && input.audio" class="row">
        <select aria-label="音频用途" :value="options.referenceUse || 'auto'" :disabled="readonly || !!busy"
          @change="update('referenceUse', $event.target.value)">
          <option value="auto">{{ options.referenceUse && options.referenceUse !== 'auto' ? '自动' : input.musicReference ? '自动 · 配乐参考' : '自动 · 人声参考' }}</option>
          <option value="voice">人声参考</option>
          <option value="music">配乐参考</option>
        </select>
        <small v-if="input.musicReference">本地分析前 30 秒的节奏、明暗和强弱，生成原创配乐。</small>
        <small v-else>每段需有 2–30 秒清晰人声，参考录音和音色合计最多 6 个。</small>
      </div>
      <small v-else-if="speak && input.image">按图片中的人物匹配音色，移除图片后恢复原音色。</small>
    </template>
    <small v-else>已保留生成结果。请在租户后台启用原模型或选择其他模型。</small>
    <div v-if="result?.results?.length > 1 || result?.video_url || result?.subtitle_url" class="row">
      <button v-if="separation && result?.results?.length > 1" :disabled="readonly" type="button"
        @click.stop="emit('splitTracks')">拆为 {{ result.results.length }} 个音频节点</button>
      <template v-else-if="result?.results?.length > 1">
        <button v-for="track in result.results" :key="track.audio_url" :aria-pressed="track.audio_url === selectedUrl" @click="emit('select', track)">{{ track.title }}</button>
      </template>
      <a v-if="result.video_url" :href="result.video_url" target="_blank" rel="noopener"><Film :size="14" />合成视频</a>
      <a v-if="result.subtitle_url" :href="result.subtitle_url" target="_blank" rel="noopener"><FileText :size="14" />字幕 SRT</a>
    </div>
    <small v-if="provider && speechNotice">{{ speechNotice }}</small>
  </div>
  <Teleport v-if="provider && toolbarTarget" :to="toolbarTarget">
    <div class="speech-toolbar nodrag nowheel" @keydown.stop @click.stop>
      <button v-if="speak || mode === 'tts'" type="button" class="toolbar-button voice-trigger" aria-haspopup="dialog"
        :disabled="!!input.image" :title="selectedVoiceLabel || (seed ? '自动音色' : '选择音色')" @click="voiceLibraryOpen = true">
        <AudioLines :size="15" /><span>{{ input.image ? '图片匹配音色' : selectedVoiceLabel || (seed ? '自动音色' : '选择音色') }}</span>
      </button>
      <SpeechVoiceLibrary v-if="voiceLibraryOpen" :voices="voices" :selected-id="selectedVoiceId" :allow-auto="seed"
        :show-personal="provider === 'qwen'" :loading="catalogLoading" @refresh="catalogRefresh++"
        :personal-voices-unavailable="personalVoicesUnavailable"
        :preview-urls="previewUrls" :generating-preview-id="generatingPreviewId"
        :preview-cost="previewCost" :generate-preview="generatePreview ? loadPreview : undefined"
        @select="update(seed ? 'speaker' : 'voice', $event)" @close="voiceLibraryOpen = false" />
      <button v-if="mode !== 'design'" ref="parametersTrigger" type="button" class="toolbar-button"
        :popovertarget="parametersId" :aria-expanded="parametersOpen" aria-haspopup="dialog">
        <Settings2 :size="15" /><span>{{ parametersLabel }}</span>
      </button>
      <label v-if="mode === 'clone' || mode === 'design'" class="sample-language">
        <select aria-label="样本语言" class="toolbar-button" :value="options.language || 'zh'"
          @change="update('language', $event.target.value)">
          <option value="zh">中文</option><option value="en">英文</option>
        </select>
        <ChevronDown :size="13" aria-hidden="true" />
      </label>
      <div v-if="mode !== 'design'" :id="parametersId" ref="parametersPanel" class="speech-parameters nodrag nowheel"
        popover="auto" role="dialog" aria-label="声音参数" :style="panelStyle" @beforetoggle="positionParameters"
        @toggle="parametersOpen = $event.newState === 'open'" @wheel.stop>
        <section v-if="mode === 'video_dubbing'" class="parameter-section">
          <h3>视频翻配</h3>
          <label class="parameter-row"><span>目标语言</span>
            <select :value="options.target_language || 'en'" @change="update('target_language', $event.target.value)">
              <option v-for="(label, id) in languages" :key="id" :value="id">{{ label }}</option>
            </select>
          </label>
          <label class="parameter-row"><span>对白增强</span>
            <select :value="options.dialogue_enhancement || 'off'" @change="update('dialogue_enhancement', $event.target.value)">
              <option v-for="(label, id) in {off:'关',low:'低',medium:'中',high:'高'}" :key="id" :value="id">{{ label }}</option>
            </select>
          </label>
        </section>
        <section v-if="speak || !seed" class="parameter-section">
          <h3>音色</h3>
          <label v-if="speak || mode === 'tts'" class="parameter-field">参考音色 ID
            <input type="text" :required="!seed" :disabled="!!input.image" :maxlength="seed ? 773 : 128"
              :pattern="seed ? '[A-Za-z0-9_.\\-]{1,128}([,，;] *[A-Za-z0-9_.\\-]{1,128}){0,5}' : '[A-Za-z0-9_.\\-]{1,128}'"
              :value="selectedVoice?.displayId || selectedVoiceId" :placeholder="seed ? '多个音色 ID 用逗号分隔' : '输入数字编号或音色 ID'" @change="updateReferenceVoice" />
          </label>
          <div v-if="mode === 'clone' && options.audio && options.audio === input.audio" class="parameter-row">
            <span>已上传的录音</span>
            <button type="button" @click="update('audio', '')">移除</button>
          </div>
          <label v-if="mode === 'clone'" class="range-row" title="可用 3–60 秒单人录音，推荐 10–20 秒。此处限制预处理后用于克隆的时长。">
            <span>参考时长上限</span>
            <input type="range" min="3" max="30" step="0.5" :value="input.max_prompt_audio_length"
              @input="update('max_prompt_audio_length', +$event.target.value)" />
            <output>{{ input.max_prompt_audio_length }} 秒</output>
          </label>
          <label v-for="[id,label,min,max,step,initial] in sliders" :key="id" class="range-row">
            <span>{{ label }}</span>
            <input type="range" :min="min" :max="max" :step="step" :value="options[id] ?? initial"
              @input="update(id,+$event.target.value)" />
            <output>{{ options[id] ?? initial }}{{ seed && id !== 'pitch_rate' ? '%' : '' }}</output>
          </label>
          <label v-if="!seed" class="parameter-field">语气指令
            <input type="text" maxlength="500" placeholder="可选" :value="options.instruction" @input="update('instruction', $event.target.value)" />
          </label>
        </section>
        <section v-if="seed && mode !== 'separate'" class="parameter-section">
          <h3>字幕</h3>
          <label class="parameter-row"><span>输出 SRT 字幕</span>
            <input type="checkbox" :checked="options.subtitles" @change="update('subtitles', $event.target.checked)" />
          </label>
        </section>
        <section v-if="seed" class="parameter-section">
          <h3>输出</h3>
          <div class="parameter-row">
            <span>音频格式</span>
            <div class="format-options" role="group" aria-label="音频格式">
              <button v-for="(label, id) in outputFormats" :key="id" type="button"
                :aria-pressed="input.output_format === id" @click="selectOutputFormat(id)">{{ label }}</button>
            </div>
          </div>
          <label class="parameter-row"><span>采样率</span>
            <select :disabled="input.output_format === 'ogg_opus'" :value="input.sample_rate || 44100" @change="update('sample_rate', +$event.target.value)">
              <option v-for="n in [8000,16000,24000,32000,44100,48000]" :key="n" :value="n">{{ n / 1000 }} kHz</option>
            </select>
          </label>
          <label v-if="video" class="parameter-row"><span>合成视频</span>
            <input type="checkbox" :checked="options.include_video" @change="update('include_video', $event.target.checked)" />
          </label>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.speech, .speech-toolbar { color:var(--canvas-text-primary); font:13px/1.45 system-ui,sans-serif; --line:var(--canvas-border-default,#444); --tint:color-mix(in srgb,currentColor 7%,transparent); }
.speech { display:grid; gap:10px; padding:16px 18px 6px; }
.tabs,.row,label,button,a { display:flex; align-items:center; gap:6px; }
.row { flex-wrap:wrap; gap:8px; }
.tabs { width:fit-content; max-width:calc(100% - 38px); overflow:auto; gap:2px; padding:3px; border-radius:10px; background:var(--tint); }
button,a,select,input[type=text] { background:transparent; border:1px solid var(--line); border-radius:7px; padding:5px 9px; color:inherit; white-space:nowrap; cursor:pointer; font:inherit; }
.tabs button { border:none; color:var(--canvas-text-secondary); }
button:hover,a:hover,select:hover { background:var(--tint); }
button[aria-pressed=true] { background:var(--canvas-bg-elevated,#222); color:var(--canvas-text-primary); box-shadow:0 1px 4px #0002; font-weight:600; }
select,option { max-width:180px; background-color:var(--canvas-bg-elevated,#222); }
input[type=text] { cursor:text; white-space:pre-wrap; min-width:0; }
input { accent-color:currentColor; }
input[type=range] { width:90px; }

small { color:var(--canvas-text-secondary); font-size:12px; }
:disabled { opacity:.5; cursor:not-allowed; }
:focus-visible { outline:2px solid currentColor; outline-offset:1px; }
.speech-reference-file { display: none; }
.speech-reference-add {
  box-sizing: border-box;
  width: 60px;
  height: 60px;
  flex: 0 0 60px;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  padding: 0;
  border: 1px dashed var(--canvas-border-default);
  border-radius: 8px;
  color: var(--canvas-text-secondary);
  font-size: 11px;
}
.speech-reference-add:hover:not(:disabled) {
  border-color: var(--canvas-border-active);
  color: var(--canvas-text-primary);
}
.speech-reference-card { position: relative; flex: 0 0 60px; }
.speech-reference-thumb {
  position: relative;
  box-sizing: border-box;
  width: 60px;
  height: 60px;
  justify-content: center;
  padding: 0;
  overflow: hidden;
  border-radius: 8px;
  background: var(--canvas-bg-elevated);
  color: var(--canvas-text-secondary);
}
.speech-reference-thumb:hover { border-color: var(--canvas-border-active); }
.speech-reference-thumb:disabled { opacity: 1; cursor: default; }
.speech-reference-thumb img, .speech-reference-thumb video { width: 100%; height: 100%; object-fit: cover; }
.speech-reference-text {
  align-self: start;
  padding: 4px;
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  white-space: normal;
  overflow-wrap: anywhere;
  text-align: left;
  font-size: 10px;
}
.speech-reference-text svg { vertical-align: middle; margin-right: 2px; }
.speech-reference-tag {
  position: absolute;
  bottom: 3px;
  padding: 1px 4px;
  border-radius: 3px;
  background: rgba(0, 0, 0, .7);
  color: #fff;
  font-size: 10px;
}
.speech-reference-remove {
  position: absolute;
  top: -5px;
  right: -5px;
  padding: 2px;
  background: var(--canvas-bg-elevated);
  opacity: 0;
}
.speech-reference-card:hover .speech-reference-remove,
.speech-reference-card:focus-within .speech-reference-remove { opacity: 1; }
.speech-toolbar { display: flex; align-items: center; gap: 6px; }
.toolbar-button { min-height: 34px; background: var(--canvas-bg-elevated); }
.toolbar-button svg { flex-shrink: 0; }
.sample-language { position: relative; }
.sample-language select { appearance: none; padding-right: 26px; }
.sample-language svg { position: absolute; right: 8px; color: var(--canvas-text-secondary); pointer-events: none; }
.voice-trigger span { max-width: 108px; overflow: hidden; text-overflow: ellipsis; }
.speech-parameters {
  box-sizing: border-box;
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 4px 12px;
  overflow: auto;
  overscroll-behavior: contain;
  color: var(--canvas-text-primary);
  background: var(--canvas-bg-elevated);
  border: 1px solid var(--canvas-border-default);
  border-radius: 10px;
  box-shadow: var(--canvas-shadow-lg);
}
.parameter-section { display: grid; gap: 8px; padding: 10px 0; }
.parameter-section + .parameter-section { border-top: 1px solid var(--canvas-border-subtle); }
.parameter-section h3 { margin: 0; color: var(--canvas-text-secondary); font-size: 12px; font-weight: 500; }
.parameter-field { display: grid; gap: 5px; }
.parameter-field input { width: 100%; box-sizing: border-box; }
.parameter-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.range-row { display: grid; grid-template-columns: auto minmax(45px,1fr) 42px; align-items: center; gap: 8px; }
.range-row input { width: 100%; margin: 0; }
.range-row output { color: var(--canvas-text-secondary); text-align: right; font-variant-numeric: tabular-nums; }
.format-options { display: flex; gap: 3px; }
.format-options button { padding: 3px 6px; }
</style>
