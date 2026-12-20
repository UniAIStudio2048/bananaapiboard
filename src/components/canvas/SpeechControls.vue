<script setup>
import { computed, ref, watch } from 'vue'
import { Settings2, Upload, X, FileText, Film } from '@lucide/vue'
import apiClient from '@/api/client'
import { uploadCanvasMedia } from '@/api/canvas/workflow'
import { seedVoices } from '@/config/seedVoices'
import { seedModes, qwenModes } from '@/utils/speechInput'

const props = defineProps(['provider', 'model', 'input', 'options', 'issue', 'nodeId', 'result', 'selectedUrl', 'consent'])
const emit = defineEmits(['patch', 'busy', 'select', 'consent'])
const seed = computed(() => props.provider === 'seed')
const mode = computed(() => props.input.mode)
const video = computed(() => mode.value.startsWith('video_'))
const speak = computed(() => ['generate', 'video_voiceover'].includes(mode.value))
const refs = { generate: ['audio', 'image'], video_voiceover: ['video', 'audio'], video_dubbing: ['video'], separate: ['audio'], clone: ['audio'] }
const labels = { audio: '音频', video: '视频', image: '图片' }
const languages = { en:'英语', zh:'中文', ja:'日语', ko:'韩语', de:'德语', fr:'法语', 'pt-BR':'葡萄牙语（巴西）', th:'泰语', id:'印尼语', vi:'越南语', ms:'马来语', fil:'菲律宾语', it:'意大利语', ru:'俄语', nl:'荷兰语', pl:'波兰语', tr:'土耳其语', sv:'瑞典语', 'es-ES':'西班牙语', 'es-MX':'西班牙语（墨西哥）', ar:'阿拉伯语', 'pt-PT':'葡萄牙语', fi:'芬兰语', da:'丹麦语', no:'挪威语', cs:'捷克语', hu:'匈牙利语', el:'希腊语', ro:'罗马尼亚语', hi:'印地语' }
const sliders = computed(() => seed.value
  ? [['speech_rate','语速',-50,100,1,0],['pitch_rate','音调',-12,12,1,0],['loudness_rate','音量',-50,100,1,0]]
  : [['rate','语速',0.5,2,0.1,1],['pitch','音调',0.5,2,0.1,1],['volume','音量',0,100,1,50]])
const advanced = ref(false)
const busy = ref('')
const error = ref('')
const catalog = ref({})
const preview = computed(() => catalog.value.voices?.find(v => v.sourceVoice === props.input.voice)?.previewUrl)
const update = (key, value) => emit('patch', { [key]: value })

watch([() => props.model, mode, () => props.result?.voice_id], async (_, __, onCleanup) => {
  error.value = ''
  if (!props.provider || seed.value || mode.value !== 'tts') return
  let active = true
  onCleanup(() => { active = false })
  try {
    const data = await apiClient.get('/api/audio/qwen-voices?model=' + encodeURIComponent(props.model))
    if (active) catalog.value = data
  } catch {
    if (active) error.value = '音色加载失败，请重新打开'
  }
}, { immediate: true })

async function upload(event, kind) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file || busy.value) return
  busy.value = kind
  emit('busy', true)
  error.value = ''
  try {
    const result = await uploadCanvasMedia(file, kind, { nodeId: props.nodeId })
    update(kind, result.url)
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
      <div class="tabs" role="group" aria-label="声音模式">
        <button v-for="(label, id) in seed ? seedModes : qwenModes" :key="id" type="button"
          :aria-pressed="mode === id" :disabled="!!busy" @click="update('mode', id)">{{ label }}</button>
      </div>
      <div class="row">
        <template v-for="kind in refs[mode]" :key="kind">
          <label class="file" :class="{ loaded: input[kind] }">
            <Upload :size="14" />{{ busy === kind ? '上传中…' : (input[kind] ? options[kind] ? '已上传' : '已连接' : '上传') + labels[kind] }}
            <input type="file" :accept="kind + '/*'" :disabled="!!busy" @change="upload($event, kind)" />
          </label>
          <button v-if="options[kind]" :aria-label="'移除' + labels[kind]" @click="update(kind, '')"><X :size="14" /></button>
        </template>
        <select v-if="speak" aria-label="Seed 音色" :value="options.speaker || ''" @change="update('speaker', $event.target.value)">
          <option value="">自动音色</option>
          <option v-for="[id, name] in seedVoices" :key="id" :value="id">{{ name }}</option>
        </select>
        <template v-if="mode === 'video_dubbing'">
          <select aria-label="目标语言" :value="options.target_language || 'en'" @change="update('target_language', $event.target.value)">
            <option v-for="(label, id) in languages" :key="id" :value="id">译为{{ label }}</option>
          </select>
          <select aria-label="对白增强" :value="options.dialogue_enhancement || 'off'" @change="update('dialogue_enhancement', $event.target.value)">
            <option v-for="(label, id) in {off:'关',low:'低',medium:'中',high:'高'}" :key="id" :value="id">对白增强 · {{ label }}</option>
          </select>
        </template>
        <template v-if="mode === 'tts'">
          <select aria-label="Qwen 音色" :value="input.voice" @change="update('voice', $event.target.value)">
            <optgroup v-if="catalog.voices?.length" label="我的音色">
              <option v-for="item in catalog.voices" :key="item.id" :value="item.sourceVoice">{{ item.name }}</option>
            </optgroup>
            <optgroup label="系统音色">
              <option v-for="(name,id) in catalog.system" :key="id" :value="id">{{ name }}</option>
            </optgroup>
          </select>
          <audio v-if="preview" :src="preview" controls preload="none" />
        </template>
        <template v-if="['clone','design'].includes(mode)">
          <input type="text" maxlength="40" placeholder="音色名称" :value="options.name" @input="update('name', $event.target.value)" />
          <select aria-label="样本语言" :value="options.language || 'zh'" @change="update('language', $event.target.value)">
            <option value="zh">中文</option><option value="en">英文</option>
          </select>
          <label v-if="mode === 'clone'"><input type="checkbox" :checked="consent" @change="emit('consent', $event.target.checked)" />我已获声音使用授权</label>
        </template>
        <button v-if="mode !== 'design'" :aria-expanded="advanced" @click="advanced = !advanced">
          <Settings2 :size="14" />{{ seed ? (options.output_format || 'wav').toUpperCase() + ' · ' + (options.sample_rate || 44100) / 1000 + ' kHz' : '声音参数' }}
        </button>
      </div>
      <textarea v-if="mode === 'design'" rows="2" maxlength="500" placeholder="描述音色，例如温暖、明亮的年轻女声，语速舒缓，带一点气声。"
        :value="options.description" @input="update('description', $event.target.value)" />
      <div v-if="advanced && mode !== 'design'" class="row">
        <template v-if="seed">
          <select aria-label="格式" :value="input.output_format || 'wav'" @change="emit('patch', { output_format: $event.target.value, sample_rate: $event.target.value === 'ogg_opus' ? 48000 : options.sample_rate })">
            <option value="wav">WAV</option><option value="mp3">MP3</option><option value="ogg_opus">OGG Opus</option>
          </select>
          <select aria-label="采样率" :disabled="input.output_format === 'ogg_opus'" :value="input.sample_rate || 44100" @change="update('sample_rate', +$event.target.value)">
            <option v-for="n in [8000,16000,24000,32000,44100,48000]" :key="n" :value="n">{{ n / 1000 }} kHz</option>
          </select>
          <label v-if="video"><input type="checkbox" :checked="options.include_video" @change="update('include_video', $event.target.checked)" />合成视频</label>
          <label v-if="mode !== 'separate'"><input type="checkbox" :checked="options.subtitles" @change="update('subtitles', $event.target.checked)" />字幕</label>
        </template>
        <template v-if="speak || !seed">
          <label v-if="mode === 'clone'" title="限制百炼预处理后用于克隆的音频长度，不会改变合成语音的时长">参考时长上限
            <input type="range" min="3" max="30" step="0.5" :value="input.max_prompt_audio_length"
              @input="update('max_prompt_audio_length', +$event.target.value)" />{{ input.max_prompt_audio_length }} 秒
          </label>
          <label v-for="[id,label,min,max,step,initial] in sliders" :key="id">{{ label }}
            <input type="range" :min="min" :max="max" :step="step" :value="options[id] ?? initial" @input="update(id,+$event.target.value)" />{{ options[id] ?? initial }}
          </label>
        </template>
        <input v-if="!seed" type="text" maxlength="500" placeholder="语气指令（可选）" :value="options.instruction" @input="update('instruction', $event.target.value)" />
      </div>
    </template>
    <small v-else>已保留生成结果。请在租户后台启用原模型或选择其他模型。</small>
    <div v-if="result?.results?.length > 1 || result?.video_url || result?.subtitle_url" class="row">
      <template v-if="result?.results?.length > 1">
        <button v-for="track in result.results" :key="track.audio_url" :aria-pressed="track.audio_url === selectedUrl" @click="emit('select', track)">{{ track.title }}</button>
      </template>
      <a v-if="result.video_url" :href="result.video_url" target="_blank" rel="noopener"><Film :size="14" />合成视频</a>
      <a v-if="result.subtitle_url" :href="result.subtitle_url" target="_blank" rel="noopener"><FileText :size="14" />字幕 SRT</a>
    </div>
    <small v-if="provider && mode === 'clone'">可提交 3–60 秒单人录音，推荐 10–20 秒。连续清晰人声不足 5 秒可能失败。成功后存入我的音色。</small>
    <small v-if="provider && (error || issue || video)">{{ error || issue || '请使用 4–360 秒视频，翻配需带对白' }}</small>
  </div>
</template>

<style scoped>
.speech { display:grid; gap:10px; padding:16px 18px 6px; color:var(--canvas-text-primary); font:13px/1.45 system-ui,sans-serif; --line:var(--canvas-border-default,#444); --tint:color-mix(in srgb,currentColor 7%,transparent); }
.tabs,.row,label,button,a { display:flex; align-items:center; gap:6px; }
.row { flex-wrap:wrap; gap:8px; }
.tabs { width:fit-content; max-width:calc(100% - 38px); overflow:auto; gap:2px; padding:3px; border-radius:10px; background:var(--tint); }
button,a,.file,select,input[type=text],textarea { background:transparent; border:1px solid var(--line); border-radius:7px; padding:5px 9px; color:inherit; white-space:nowrap; cursor:pointer; font:inherit; }
.tabs button { border:none; color:var(--canvas-text-secondary); }
button:hover,a:hover,.file:hover,select:hover { background:var(--tint); }
button[aria-pressed=true],.loaded { background:var(--canvas-bg-elevated,#222); color:var(--canvas-text-primary); box-shadow:0 1px 4px #0002; font-weight:600; }
select,option { max-width:180px; background-color:var(--canvas-bg-elevated,#222); }
input[type=text],textarea { cursor:text; white-space:pre-wrap; min-width:0; }
textarea { resize:vertical; }
input { accent-color:currentColor; }
input[type=range] { width:90px; }
.file { position:relative; overflow:hidden; }
input[type=file] { position:absolute; inset:0; opacity:0; width:100%; cursor:pointer; }
audio { width:215px; height:30px; }
small { color:var(--canvas-text-secondary); font-size:12px; }
:disabled { opacity:.5; cursor:not-allowed; }
:focus-visible,.file:focus-within { outline:2px solid currentColor; outline-offset:1px; }
</style>
