<script setup>
import { computed, ref } from 'vue'
import { AudioLines, Mic, Music, Headphones, Pencil, X, ArrowUp } from '@lucide/vue'
import { useCanvasStore } from '@/stores/canvas'
import { useTeamStore } from '@/stores/team'
import { config, getAvailableAudioModels } from '@/config/tenant'
import { buildAudioModelGroups } from '@/config/audioModels'
import { applyNodeRateToPoints, getUserNodeRate } from '@/utils/userGroupRate'
import { formatPoints } from '@/utils/format'
import apiClient from '@/api/client'
import { seedLanguages, seedStemOptions, buildSeedToolJobs, submitSeedToolJobs } from '@/utils/seedMediaTools'

const props = defineProps({ kind: String, nodeId: String, url: String })
const canvas = useCanvasStore()
const team = useTeamStore()
const video = computed(() => props.kind === 'video')
const label = computed(() => video.value ? '视频翻配' : '音频分轨')
const models = computed(() => buildAudioModelGroups(getAvailableAudioModels(), config.audio_model_groups || [], {})
  .flatMap(group => group.models).filter(model => model.provider === 'seed'))
const selectedModel = ref(models.value[0]?.value || '')
const model = computed(() => models.value.find(item => item.value === selectedModel.value) || models.value[0])
const dialog = ref(null)
const busy = ref(false)
const languages = ref([])
const enhancement = ref('medium')
const subtitles = ref(false)
const stem = ref('voice')
const icons = { voice: Mic, background: Music, effects: Headphones, all: AudioLines, custom: Pencil }
const description = ref('')
const format = ref('mp3')
const rate = ref(44100)
const unavailable = computed(() => !model.value ? '暂无可用的 Seed 音频模型' :
  !/^https?:\/\//i.test(props.url) ? '请等待素材上传完成' : '')
const jobs = computed(() => buildSeedToolJobs({
  kind: props.kind, url: props.url, model: model.value?.value, space: team.getSpaceParams('current'),
  languages: languages.value, enhancement: enhancement.value, subtitles: subtitles.value,
  stem: stem.value, description: description.value, format: format.value, rate: rate.value
}))
const cost = computed(() => applyNodeRateToPoints(model.value?.pointsCost, getUserNodeRate('audio')) * Math.max(1, jobs.value.length))

async function submit() {
  if (busy.value || !jobs.value.length || unavailable.value) return
  busy.value = true
  dialog.value.close()
  try {
    await submitSeedToolJobs(canvas, props.nodeId, jobs.value, body => apiClient.post('/api/audio/generate', body))
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <slot :open="() => dialog.showModal()" :disabled="busy || !!unavailable" :title="unavailable || label" />
  <Teleport to="body">
    <dialog ref="dialog" class="seed-tool nodrag nopan nowheel" :aria-label="label"
      @pointerdown.stop @mousedown.stop @click.stop @keydown.stop @keydown.esc.prevent="dialog.close()" @wheel.stop>
      <header>
        <strong>{{ label }}</strong>
        <button type="button" :aria-label="'关闭' + label" @click="dialog.close()"><X :size="16" /></button>
      </header>
      <template v-if="video">
        <p>请选择目标语言。每种语言生成一个新视频，原视频需有对白，时长 4–360 秒。</p>
        <div class="languages">
          <div role="group" aria-label="可选语言">
            <label v-for="(name, code) in seedLanguages" :key="code">
              <input v-model="languages" type="checkbox" :value="code" />{{ name }}
            </label>
          </div>
          <div>
            <header><span aria-live="polite">已选 {{ languages.length }} 种语言</span>
              <button type="button" :disabled="!languages.length" @click="languages = []; dialog.focus()">清空</button>
            </header>
            <button v-for="code in languages" :key="code" type="button" :aria-label="'移除' + seedLanguages[code]"
              @click="languages = languages.filter(item => item !== code); dialog.focus()">{{ seedLanguages[code] }}<X :size="14" /></button>
          </div>
        </div>
        <div class="options">
          <label>人声增强
            <select v-model="enhancement"><option v-for="(name, level) in {off:'关',low:'低',medium:'中',high:'高'}" :key="level" :value="level">{{ name }}</option></select>
          </label>
          <label><input v-model="subtitles" type="checkbox" />输出 SRT 字幕</label>
        </div>
      </template>
      <template v-else>
        <div class="stems" role="group" aria-label="分轨方式">
          <button v-for="(option, key) in seedStemOptions" :key="key" type="button" :aria-pressed="stem === key" @click="stem = key">
            <component :is="icons[key]" :size="15" />{{ option.label }}
          </button>
        </div>
        <textarea v-if="stem === 'custom'" v-model="description" rows="3" maxlength="10000"
          aria-label="分轨描述" placeholder="描述要提取的声音，例如只保留雨声和脚步声"></textarea>
        <p v-else>{{ stem === 'all' ? '分离人声、背景音和音效，每条音轨生成一个独立的音频节点。' : seedStemOptions[stem].prompt }}</p>
      </template>
      <div class="options">
        <label>音频格式
          <select v-model="format"><option value="mp3">MP3</option><option value="wav">WAV</option><option value="ogg_opus">Opus</option></select>
        </label>
        <label>采样率
          <select :value="format === 'ogg_opus' ? 48000 : rate" :disabled="format === 'ogg_opus'" @change="rate = Number($event.target.value)">
            <option v-for="n in [8000,16000,24000,32000,44100,48000]" :key="n" :value="n">{{ n / 1000 }} kHz</option>
          </select>
        </label>
      </div>
      <footer>
        <select v-if="models.length > 1" v-model="selectedModel" aria-label="音频模型">
          <option v-for="item in models" :key="item.value" :value="item.value">{{ item.label }}</option>
        </select>
        <span v-else>{{ model?.label }}</span>
        <span>{{ formatPoints(cost) }} 积分{{ video && !languages.length ? ' / 语言' : '' }}</span>
        <button type="button" class="submit" :disabled="busy || !jobs.length || !!unavailable" @click="submit">
          <ArrowUp :size="15" />{{ video ? '开始翻配' : '开始分轨' }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.seed-tool {
  position: fixed; inset: 0; margin: auto; width: min(580px, calc(100vw - 32px)); max-height: calc(100vh - 32px);
  padding: 16px; border: 1px solid var(--canvas-border-default); border-radius: 14px;
  background: var(--canvas-bg-elevated); color: var(--canvas-text-primary); box-shadow: var(--canvas-shadow-lg);
  font: 13px/1.5 system-ui, sans-serif; overflow: auto;
}
.seed-tool[open] { display: grid; gap: 12px; }
.seed-tool::backdrop { background: #0005; }
.seed-tool :is(header,footer,label,button,.options,.stems) { display: flex; align-items: center; gap: 6px; }
header { justify-content: space-between; }
strong { font-size: 15px; }
p, footer, .languages header { color: var(--canvas-text-secondary); margin: 0; }
.seed-tool :is(button,select,textarea) { border-radius: 7px; padding: 6px 8px; font: inherit; color: inherit; cursor: pointer; background: transparent; }
.seed-tool button { border: 0; white-space: nowrap; }
.seed-tool :is(textarea,select) { background: var(--canvas-bg-elevated); border: 1px solid var(--canvas-border-default); }
.seed-tool textarea { width: 100%; resize: vertical; cursor: text; }
.seed-tool :is(button:hover:not(:disabled),button[aria-pressed=true],.languages label:hover) { background: color-mix(in srgb,currentColor 10%,transparent); }
.seed-tool :disabled { opacity: .45; cursor: not-allowed; }
.seed-tool :focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.languages { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.languages > div { height: 210px; overflow: auto; overscroll-behavior: contain; border-radius: 9px; padding: 6px; background: var(--canvas-bg-secondary); }
.languages label { padding: 6px; border-radius: 6px; cursor: pointer; }
.seed-tool input[type=checkbox] { appearance: auto; accent-color: var(--canvas-text-primary); width: 15px; height: 15px; cursor: pointer; box-shadow: none; }
.seed-tool select { appearance: auto; background-image: none; }
.languages button { width: 100%; justify-content: space-between; }
.languages header button { width: auto; }
.seed-tool .options, .seed-tool .stems, .seed-tool footer { flex-wrap: wrap; }
.seed-tool .options { gap: 16px; }
.seed-tool footer { padding-top: 12px; gap: 12px; border-top: 1px solid var(--canvas-border-default); }
footer > :first-child { margin-right: auto; }
.seed-tool .submit, .seed-tool .submit:hover:not(:disabled) { color: var(--canvas-bg-primary); background: var(--canvas-text-primary); padding: 7px 12px; }
.seed-tool .submit:hover:not(:disabled) { opacity: .85; }
</style>
