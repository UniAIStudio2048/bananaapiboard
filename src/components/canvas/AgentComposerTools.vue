<script setup>
import { ui } from '@/frameTango/ui.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Plus, Upload, Scan, BookOpen, SlidersHorizontal, ChevronDown, Check } from '@lucide/vue'

const props = defineProps({ models: { type: Object, required: true }, disabled: Boolean })
const emit = defineEmits(['local', 'canvas', 'skills'])
const mediaModels = defineModel({ type: Object, required: true })
const labels = { image: '图片', video: '视频', audio: '音频' }
const kind = ref('image')
const menu = ref('')
const root = ref()
const addButton = ref()
const modelButton = ref()
const choices = computed(() => props.models[kind.value] || [])
const selection = computed(() => mediaModels.value[kind.value])
const summary = computed(() => Object.keys(labels).filter(key => mediaModels.value[key]).map(key => {
  const item = props.models[key]?.find(model => model.name === mediaModels.value[key])
  const name = item?.displayName || mediaModels.value[key]
  if (import.meta.env.VITE_FRAMETANGO === '1') return ui(labels[key]) + ' · ' + ui(name)
  return labels[key] + ' · ' + name
}))

function close() {
  const trigger = menu.value === 'models' ? modelButton : addButton
  if (menu.value) trigger.value?.focus()
  menu.value = ''
}
function onEscape(event) {
  if (!menu.value) return
  event.stopPropagation()
  close()
}
function dismiss(event) {
  if (!root.value?.contains(event.target)) menu.value = ''
}
function choose(value) {
  mediaModels.value = { ...mediaModels.value, [kind.value]: value }
  close()
}
onMounted(() => document.addEventListener('pointerdown', dismiss, true))
onUnmounted(() => document.removeEventListener('pointerdown', dismiss, true))
</script>

<template>
  <div ref="root" class="tools" @keydown.esc="onEscape" @focusout="!root.contains($event.relatedTarget) && (menu = '')">
    <button ref="addButton" title="添加附件" aria-label="添加附件" :aria-expanded="menu === 'add'" :disabled="disabled"
      @click="menu = menu === 'add' ? '' : 'add'"><Plus /></button>
    <div v-if="menu === 'add'" class="popup attachments" role="group" aria-label="附件来源">
      <button @click="close(); emit('local')"><Upload />从本地选择</button>
      <button @click="close(); emit('canvas')"><Scan />从画布选择</button>
    </div>
    <button title="技能市场" aria-label="技能市场" @click="menu = ''; emit('skills')"><BookOpen /></button>
    <button ref="modelButton" class="model-button" aria-label="选择模型" :aria-expanded="menu === 'models'"
      :title="summary.join('，') || '选择模型'" @click="menu = menu === 'models' ? '' : 'models'">
      <SlidersHorizontal class="compact-model" /><span>{{ summary.length === 1 ? summary[0] : summary.length ? '模型 · ' + summary.length : '自动选择' }}</span><ChevronDown />
    </button>
    <div v-if="menu === 'models'" class="popup models" role="group" aria-label="选择模型">
      <div class="kinds">
        <button v-for="(label,key) in labels" :key="key" :aria-pressed="kind === key" @click="kind = key">{{ label }}</button>
      </div>
      <div :key="kind" class="options">
        <button :aria-pressed="!selection" @click="choose(undefined)">自动<Check v-if="!selection" /></button>
        <button v-for="item in choices" :key="item.name" :aria-pressed="selection === item.name" @click="choose(item.name)">
          <span>{{ item.displayName || item.name }}</span><Check v-if="selection === item.name" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tools { display:flex; align-items:center; position:relative; min-width:0; gap:3px }
button { display:flex; align-items:center; justify-content:center; gap:7px; padding:6px; min-height:30px; border:0; border-radius:7px; color:inherit; background:transparent; font:inherit; cursor:pointer }
button:hover:not(:disabled), button[aria-expanded=true], .kinds button[aria-pressed=true] { background:var(--canvas-chrome-hover) }
button:disabled { opacity:.45; cursor:default }
button:focus-visible { outline:1px solid currentColor; outline-offset:-1px }
svg { width:16px; height:16px; flex:none }
.model-button { min-width:0; padding-inline:7px; font-weight:500; gap:4px }
.compact-model { display:none }
.model-button svg:last-child { width:14px; color:var(--canvas-text-secondary) }
span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis }
.popup { position:absolute; bottom:calc(100% + 8px); left:0; z-index:2; padding:5px; border:1px solid var(--canvas-chrome-border); border-radius:10px; background:var(--canvas-chrome-surface); box-shadow:var(--canvas-chrome-shadow) }
.attachments { width:152px }
.attachments button, .options button { width:100%; justify-content:flex-start; padding-inline:10px }
.models { width:min(280px, calc(100vw - 70px)) }
.kinds { display:flex; padding-bottom:5px; border-bottom:1px solid var(--canvas-chrome-border) }
.kinds button { flex:1; color:var(--canvas-text-secondary) }
.kinds button[aria-pressed=true] { color:var(--canvas-text-primary); font-weight:600 }
.options { margin-top:5px; max-height:min(240px, 35vh); overflow:auto; overscroll-behavior:contain }
.options svg { margin-left:auto }
</style>
