<script setup>
import { t as translateUi } from '@/i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Layers, Redo2, SquareDashed, Undo2, X, Zap } from '@lucide/vue'
import { formatPoints } from '@/utils/format'

// 原位框选：选区层贴合画布节点上的图片（随画布缩放平移），工具条和输入面板贴着节点显示，不弹窗。
const props = defineProps({
  imageUrl: { type: String, default: '' },
  // 返回节点图片显示框（屏幕坐标）
  getAnchorRect: { type: Function, required: true },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  // fixed：每次固定积分；per_layer：每个图层积分 × 选区数（背景不计）
  billingMode: { type: String, default: 'per_layer' },
  fixedCost: { type: Number, default: 0 },
  layerCost: { type: Number, default: 0 },
  maxSelections: { type: Number, default: 6 }
})
const emit = defineEmits(['close', 'submit'])

const MIN_SIZE = 0.01
const selections = ref([])
const undoStack = ref([])
const redoStack = ref([])
const activeIndex = ref(-1)
const prompt = ref('')
const natural = ref({ width: 1, height: 1 })
const stage = ref(null)
const draft = ref(null)
const notice = ref('')
let dragStart = null
let rafId = 0

const canUndo = computed(() => undoStack.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)
// 拆分按钮上的积分：0 积分显示「限时免费」；按图层计费且未框选时显示每层单价
const isFree = computed(() => (props.billingMode === 'fixed' ? props.fixedCost : props.layerCost) <= 0)
const costLabel = computed(() => {
  if (props.billingMode === 'fixed') return formatPoints(props.fixedCost)
  if (!selections.value.length) return translateUi('layerSeparation.costPerLayer', { cost: formatPoints(props.layerCost) })
  return formatPoints(Math.round(props.layerCost * selections.value.length * 100) / 100)
})

// 节点图片显示框内按原图比例居中（等同 object-fit: contain）
function trackAnchor() {
  const anchor = props.getAnchorRect?.()
  if (anchor && anchor.width > 0 && anchor.height > 0) {
    const scale = Math.min(anchor.width / natural.value.width, anchor.height / natural.value.height)
    const width = natural.value.width * scale
    const height = natural.value.height * scale
    const next = { left: anchor.left + (anchor.width - width) / 2, top: anchor.top + (anchor.height - height) / 2, width, height }
    const previous = stage.value
    if (!previous || ['left', 'top', 'width', 'height'].some(key => Math.abs(previous[key] - next[key]) > 0.5)) stage.value = next
  }
  rafId = requestAnimationFrame(trackAnchor)
}

const stageStyle = computed(() => stage.value && {
  left: `${stage.value.left}px`,
  top: `${stage.value.top}px`,
  width: `${stage.value.width}px`,
  height: `${stage.value.height}px`
})
const toolbarStyle = computed(() => stage.value && {
  left: `${stage.value.left + stage.value.width / 2}px`,
  top: `${Math.max(64, stage.value.top - 12)}px`
})
const panelStyle = computed(() => stage.value && {
  left: `${stage.value.left + stage.value.width / 2}px`,
  top: `${Math.min(stage.value.top + stage.value.height + 12, window.innerHeight - 200)}px`
})

function commit(next) {
  undoStack.value.push(selections.value)
  redoStack.value = []
  selections.value = next
}

function undo() {
  if (!canUndo.value) return
  redoStack.value.push(selections.value)
  selections.value = undoStack.value.pop()
  activeIndex.value = -1
}

function redo() {
  if (!canRedo.value) return
  undoStack.value.push(selections.value)
  selections.value = redoStack.value.pop()
  activeIndex.value = -1
}

function removeSelection(index) {
  commit(selections.value.filter((_, i) => i !== index))
  activeIndex.value = -1
}

function pointFromEvent(event) {
  const rect = stage.value
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
  }
}

function onPointerDown(event) {
  if (props.busy || event.button !== 0 || !stage.value) return
  if (selections.value.length >= props.maxSelections) {
    notice.value = translateUi('layerSeparation.selectionLimit', { count: props.maxSelections })
    return
  }
  notice.value = ''
  activeIndex.value = -1
  dragStart = pointFromEvent(event)
  draft.value = { x: dragStart.x, y: dragStart.y, width: 0, height: 0 }
  event.currentTarget.setPointerCapture?.(event.pointerId)
}

function onPointerMove(event) {
  if (!dragStart) return
  const point = pointFromEvent(event)
  draft.value = {
    x: Math.min(dragStart.x, point.x),
    y: Math.min(dragStart.y, point.y),
    width: Math.abs(point.x - dragStart.x),
    height: Math.abs(point.y - dragStart.y)
  }
}

function onPointerUp() {
  if (!dragStart) return
  const box = draft.value
  dragStart = null
  draft.value = null
  if (box && box.width >= MIN_SIZE && box.height >= MIN_SIZE) {
    commit([...selections.value, box])
    activeIndex.value = selections.value.length - 1
  }
}

function boxStyle(box) {
  return { left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }
}

function thumbViewBox(box) {
  const { width, height } = natural.value
  return `${box.x * width} ${box.y * height} ${Math.max(1, box.width * width)} ${Math.max(1, box.height * height)}`
}

function loadNaturalSize(url) {
  if (!url) return
  const image = new Image()
  image.onload = () => { natural.value = { width: image.naturalWidth || 1, height: image.naturalHeight || 1 } }
  image.src = url
}

function submit() {
  if (!props.busy) emit('submit', { selections: selections.value, prompt: prompt.value.trim() })
}

// 捕获阶段拦截，避免触发画布的撤销/删除等快捷键
function onKeydown(event) {
  if (event.target?.tagName === 'TEXTAREA' || event.target?.tagName === 'INPUT') {
    if (event.key === 'Escape') event.target.blur()
    return
  }
  const mod = event.metaKey || event.ctrlKey
  if (event.key === 'Escape') {
    if (activeIndex.value >= 0) activeIndex.value = -1
    else if (!props.busy) emit('close')
  } else if (mod && event.key.toLowerCase() === 'z') {
    event.shiftKey ? redo() : undo()
  } else if ((event.key === 'Delete' || event.key === 'Backspace') && activeIndex.value >= 0) {
    removeSelection(activeIndex.value)
  } else return
  event.preventDefault()
  event.stopPropagation()
}

watch(() => props.imageUrl, url => {
  selections.value = []
  undoStack.value = []
  redoStack.value = []
  loadNaturalSize(url)
}, { immediate: true })

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  rafId = requestAnimationFrame(trackAnchor)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  cancelAnimationFrame(rafId)
})
</script>

<template>
  <Teleport to="body">
    <div v-if="stage" class="ls-root" :aria-label="translateUi('layerSeparation.title')">
      <div class="ls-toolbar" :style="toolbarStyle" @pointerdown.stop @wheel.stop>
        <button type="button" class="ls-icon-btn" :title="translateUi('common.close')" :aria-label="translateUi('common.close')" :disabled="busy" @click="emit('close')"><X :size="16" :stroke-width="1.6" /></button>
        <span class="ls-divider" />
        <span class="ls-title"><Layers :size="16" :stroke-width="1.6" />{{ translateUi('layerSeparation.title') }}</span>
        <span class="ls-divider" />
        <button type="button" class="ls-icon-btn" :title="translateUi('layerSeparation.undo')" :aria-label="translateUi('layerSeparation.undo')" :disabled="!canUndo || busy" @click="undo"><Undo2 :size="16" :stroke-width="1.6" /></button>
        <button type="button" class="ls-icon-btn" :title="translateUi('layerSeparation.redo')" :aria-label="translateUi('layerSeparation.redo')" :disabled="!canRedo || busy" @click="redo"><Redo2 :size="16" :stroke-width="1.6" /></button>
      </div>

      <div
        class="ls-stage"
        :style="stageStyle"
        @pointerdown.stop="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @contextmenu.prevent
      >
        <button
          v-for="(box, index) in selections"
          :key="index"
          type="button"
          class="ls-box"
          :class="{ active: index === activeIndex }"
          :style="boxStyle(box)"
          :aria-label="translateUi('layerSeparation.selection', { index: index + 1 })"
          @pointerdown.stop="activeIndex = index"
        >
          <span class="ls-box-index">{{ index + 1 }}</span>
        </button>
        <div v-if="draft" class="ls-box drafting" :style="boxStyle(draft)" />
        <div v-if="!selections.length && !draft" class="ls-hint"><SquareDashed :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.selectionHint') }}</div>
      </div>

      <div class="ls-panel" :style="panelStyle" @pointerdown.stop @wheel.stop>
        <div class="ls-input">
          <button
            v-for="(box, index) in selections"
            :key="`chip-${index}`"
            type="button"
            class="ls-chip"
            :class="{ active: index === activeIndex }"
            :title="translateUi('common.delete')"
            :disabled="busy"
            @click="removeSelection(index)"
          >
            <svg class="ls-thumb" :viewBox="thumbViewBox(box)" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
              <image :href="imageUrl" x="0" y="0" :width="natural.width" :height="natural.height" preserveAspectRatio="none" />
            </svg>
            {{ translateUi('layerSeparation.selection', { index: index + 1 }) }}
            <X :size="12" :stroke-width="1.8" />
          </button>
          <textarea
            v-model="prompt"
            class="ls-textarea"
            rows="2"
            maxlength="500"
            :disabled="busy"
            :placeholder="translateUi('layerSeparation.promptPlaceholder')"
            @keydown.enter.exact.prevent="!$event.isComposing && submit()"
          />
        </div>
        <p v-if="error || notice" class="ls-message" :class="{ error: !!error }" role="status">{{ error || notice }}</p>
        <div class="ls-footer">
          <span class="ls-footer-spacer" />
          <button type="button" class="ls-btn" :disabled="busy" @click="emit('close')">{{ translateUi('common.cancel') }}</button>
          <button type="button" class="ls-btn primary" :disabled="busy" @click="submit">
            <span v-if="busy" class="ls-spinner" />
            <template v-else>
              <span v-if="isFree" class="ls-free">{{ translateUi('layerSeparation.freeLimited') }}</span>
              <span v-else class="ls-cost"><Zap :size="13" :stroke-width="1.8" />{{ costLabel }}</span>
            </template>
            {{ busy ? translateUi('layerSeparation.submitting') : translateUi('layerSeparation.split') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ls-root {
  --ls-panel: #1b1b1b;
  --ls-input: #262626;
  --ls-border: #303030;
  --ls-text: #f2f2f2;
  --ls-text-secondary: #a5a5a5;
  --ls-hover: rgba(255, 255, 255, 0.08);
  --ls-invert-bg: #f2f2f2;
  --ls-invert-text: #171717;
  --ls-danger: #f87171;
  --ls-shadow: 0 8px 16px -4px rgba(0, 0, 0, 0.24), 0 2px 2px rgba(0, 0, 0, 0.12);
  color: var(--ls-text);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', 'Microsoft YaHei', sans-serif;
  font-size: 13px;
  line-height: 20px;
}

:root.canvas-theme-light .ls-root {
  --ls-panel: #ffffff;
  --ls-input: #f4f4f4;
  --ls-border: #dedede;
  --ls-text: #171717;
  --ls-text-secondary: #656565;
  --ls-hover: rgba(0, 0, 0, 0.05);
  --ls-invert-bg: #171717;
  --ls-invert-text: #ffffff;
  --ls-danger: #dc2626;
  --ls-shadow: 0 8px 16px -4px rgba(0, 0, 0, 0.08), 0 2px 2px rgba(0, 0, 0, 0.04);
}

.ls-root button { font: inherit; color: inherit; border: 0; background: transparent; cursor: pointer; }
.ls-root button:disabled { cursor: not-allowed; opacity: 0.4; }
.ls-root button:focus-visible, .ls-textarea:focus-visible { outline: 2px solid var(--ls-text-secondary); outline-offset: 1px; }

.ls-toolbar, .ls-stage, .ls-panel { position: fixed; z-index: 940; }
.ls-toolbar {
  transform: translate(-50%, -100%); display: flex; align-items: center; gap: 4px; height: 44px; padding: 0 6px;
  border: 1px solid var(--ls-border); border-radius: 14px; background: var(--ls-panel); box-shadow: var(--ls-shadow); white-space: nowrap;
}
.ls-title { display: flex; align-items: center; gap: 6px; padding: 0 8px; }
.ls-divider { width: 1px; height: 28px; margin: 0 2px; background: var(--ls-border); }
.ls-icon-btn { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 8px; }
.ls-icon-btn:hover:not(:disabled) { background: var(--ls-hover); }

.ls-stage { z-index: 935; cursor: crosshair; touch-action: none; user-select: none; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.4); }
.ls-box { position: absolute; border: 1.5px solid #fff !important; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45); border-radius: 2px; padding: 0; cursor: pointer; }
.ls-box.active { background: rgba(255, 255, 255, 0.16) !important; }
.ls-box.drafting { border-style: dashed !important; pointer-events: none; }
.ls-box-index {
  position: absolute; left: -1px; top: -20px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 4px;
  background: #fff; color: #171717; font-size: 11px; line-height: 18px; text-align: center;
}
.ls-hint {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 6px;
  padding: 6px 12px; border-radius: 999px; background: rgba(23, 23, 23, 0.78); color: #f2f2f2; pointer-events: none; white-space: nowrap;
}

.ls-panel {
  transform: translateX(-50%); width: 400px; max-width: calc(100vw - 16px); display: flex; flex-direction: column; gap: 10px; padding: 14px;
  border: 1px solid var(--ls-border); border-radius: 14px; background: var(--ls-panel); box-shadow: var(--ls-shadow);
}
.ls-input { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px; min-height: 72px; padding: 10px; border-radius: 12px; background: var(--ls-input); }
.ls-chip { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 3px; border: 1px solid var(--ls-border) !important; border-radius: 8px; }
.ls-chip:hover:not(:disabled), .ls-chip.active { background: var(--ls-hover); }
.ls-thumb { width: 16px; height: 16px; border-radius: 4px; background: var(--ls-border); }
.ls-textarea { flex: 1 1 160px; min-width: 120px; border: 0; background: transparent; color: var(--ls-text); resize: none; font: inherit; outline: none; }
.ls-textarea::placeholder { color: var(--ls-text-secondary); }
.ls-message { margin: 0; font-size: 12px; color: var(--ls-text-secondary); }
.ls-message.error { color: var(--ls-danger); }
.ls-footer { display: flex; align-items: center; gap: 8px; }
.ls-footer-spacer { flex: 1; }
.ls-cost { display: inline-flex; align-items: center; gap: 2px; }
.ls-free { padding: 0 6px; border-radius: 4px; font-size: 11px; line-height: 18px; background: color-mix(in srgb, var(--ls-invert-text) 18%, transparent); }
.ls-btn { height: 32px; padding: 0 16px; border-radius: 8px; background: var(--ls-hover) !important; display: inline-flex; align-items: center; gap: 6px; }
.ls-btn.primary { background: var(--ls-invert-bg) !important; color: var(--ls-invert-text) !important; }
.ls-spinner { width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: ls-spin 0.8s linear infinite; }
@keyframes ls-spin { to { transform: rotate(360deg); } }
</style>
