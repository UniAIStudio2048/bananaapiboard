<script setup>
import { t as translateUi } from '@/i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  Layers,
  Lock,
  Maximize2,
  Redo2,
  RefreshCw,
  RotateCw,
  Sparkles,
  Trash2,
  Undo2,
  X,
  Zap
} from '@lucide/vue'
import { formatPoints } from '@/utils/format'
import { startLayerRedraw, waitForLayerJob } from '@/api/canvas/layerSeparation.js'
import {
  duplicateLayer,
  fitLayerToCanvas,
  reorderLayer,
  resizeLayerFromCorner,
  rotateLayer,
  updateLayer
} from '@/utils/layerComposition.js'

// 原位编辑：图层直接在画布节点上拖动/缩放（随画布缩放平移），
// 浮动工具条、图层列表和底部操作条按节点在屏幕上的位置定位，保持固定大小。
const props = defineProps({
  composition: { type: Object, required: true },
  layerCost: { type: Number, default: 0 },
  merging: { type: Boolean, default: false }
})
const emit = defineEmits(['close', 'change', 'merge', 'export-layer', 'reseparate'])

const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right']
const layers = ref([])
const background = ref(null)
const selectedId = ref(null)
const undoStack = ref([])
const redoStack = ref([])
const contextMenu = ref(null)
const redrawOpen = ref(false)
const redrawPrompt = ref('')
const redrawing = ref({})
const message = ref('')
const messageIsError = ref(false)
const confirmReseparate = ref(false)
const frameRef = ref(null)
const frameRect = ref(null)
let gesture = null
let rafId = 0

function load() {
  layers.value = (props.composition.layers || []).map(layer => ({ ...layer }))
  background.value = props.composition.background ? { ...props.composition.background } : null
  undoStack.value = []
  redoStack.value = []
  selectedId.value = null
}
load()
// 只在重新分离（jobId/状态变化）时重载；本编辑器回写节点数据不应清空撤销栈
watch(() => `${props.composition.jobId || ''}|${props.composition.status || ''}`, load)

const width = computed(() => Number(props.composition.width) || 1)
const height = computed(() => Number(props.composition.height) || 1)
const selected = computed(() => layers.value.find(layer => layer.id === selectedId.value) || null)
const orderedForList = computed(() => layers.value.slice().reverse())
const failedLayers = computed(() => props.composition.failedLayers || [])
// 屏幕像素 / 原图像素（含画布缩放）
const screenScale = computed(() => frameRect.value ? frameRect.value.width / width.value : 1)

function percentStyle(layer, index) {
  return {
    left: `${layer.x / width.value * 100}%`,
    top: `${layer.y / height.value * 100}%`,
    width: `${layer.width / width.value * 100}%`,
    height: `${layer.height / height.value * 100}%`,
    transform: `rotate(${layer.rotation || 0}deg) scale(${layer.flipX ? -1 : 1}, ${layer.flipY ? -1 : 1})`,
    zIndex: index + 1
  }
}

const viewportClamp = (value, size, max) => Math.max(8, Math.min(value, max - size - 8))

const toolbarStyle = computed(() => {
  const rect = frameRect.value
  const layer = selected.value
  if (!rect || !layer) return null
  const k = screenScale.value
  return {
    left: `${rect.left + (layer.x + layer.width / 2) * k}px`,
    top: `${Math.max(64, rect.top + layer.y * k - 10)}px`
  }
})
const bottomBarStyle = computed(() => {
  const rect = frameRect.value
  if (!rect) return null
  return {
    left: `${rect.left + rect.width / 2}px`,
    top: `${viewportClamp(rect.bottom + 14, 48, window.innerHeight)}px`
  }
})
const panelStyle = computed(() => {
  const rect = frameRect.value
  if (!rect) return null
  return {
    left: `${viewportClamp(rect.right + 14, 220, window.innerWidth)}px`,
    top: `${viewportClamp(rect.top, 120, window.innerHeight)}px`
  }
})

function trackFrame() {
  const element = frameRef.value
  if (element) {
    const rect = element.getBoundingClientRect()
    const previous = frameRect.value
    if (!previous || previous.left !== rect.left || previous.top !== rect.top || previous.width !== rect.width || previous.height !== rect.height) {
      frameRect.value = { left: rect.left, top: rect.top, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom }
    }
  }
  rafId = requestAnimationFrame(trackFrame)
}

function snapshot() {
  return { layers: layers.value, background: background.value }
}

// 每次修改都记入历史并立即回写节点，节点数据随画布保存落库
function apply(nextLayers, nextBackground = background.value) {
  undoStack.value.push(snapshot())
  if (undoStack.value.length > 100) undoStack.value.shift()
  redoStack.value = []
  layers.value = nextLayers
  background.value = nextBackground
  emitChange()
}

function currentComposition() {
  return {
    ...props.composition,
    layers: layers.value.map(layer => ({ ...layer })),
    background: background.value ? { ...background.value } : null
  }
}

function emitChange() {
  emit('change', currentComposition())
}

function undo() {
  if (!undoStack.value.length) return
  redoStack.value.push(snapshot())
  const previous = undoStack.value.pop()
  layers.value = previous.layers
  background.value = previous.background
  if (!layers.value.some(layer => layer.id === selectedId.value)) selectedId.value = null
  emitChange()
}

function redo() {
  if (!redoStack.value.length) return
  undoStack.value.push(snapshot())
  const next = redoStack.value.pop()
  layers.value = next.layers
  background.value = next.background
  emitChange()
}

function patchSelected(patch) {
  if (selected.value) apply(updateLayer(layers.value, selected.value.id, patch))
}

function reorder(direction, id = selectedId.value) {
  if (!id) return
  const next = reorderLayer(layers.value, id, direction)
  if (next !== layers.value) apply(next)
}

function removeLayer(id = selectedId.value) {
  if (!id) return
  apply(layers.value.filter(layer => layer.id !== id))
  if (selectedId.value === id) selectedId.value = null
}

function duplicate(id = selectedId.value) {
  if (!id) return
  const result = duplicateLayer(layers.value, id, Math.round(Math.max(width.value, height.value) * 0.03))
  if (!result.id) return
  apply(result.layers)
  selectedId.value = result.id
}

function toggleVisible(id) {
  apply(updateLayer(layers.value, id, layer => ({ visible: !layer.visible })))
}

function toggleBackground() {
  if (background.value) apply(layers.value, { ...background.value, visible: background.value.visible === false })
}

function selectLayer(id) {
  if (selectedId.value !== id) redrawOpen.value = false
  selectedId.value = id
  contextMenu.value = null
}

// ---------- 拖动与缩放（在节点上进行，屏幕位移按画布缩放换算回原图像素） ----------
function startGesture(event, layer, corner = null) {
  if (event.button !== 0 || redrawing.value[layer.id]) return
  selectLayer(layer.id)
  gesture = { id: layer.id, corner, startX: event.clientX, startY: event.clientY, start: { ...layer }, before: snapshot(), moved: false }
  window.addEventListener('pointermove', onGestureMove)
  window.addEventListener('pointerup', endGesture)
  window.addEventListener('pointercancel', endGesture)
}

function onGestureMove(event) {
  if (!gesture) return
  if (!gesture.moved && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < 2) return
  gesture.moved = true
  const dx = (event.clientX - gesture.startX) / screenScale.value
  const dy = (event.clientY - gesture.startY) / screenScale.value
  const next = gesture.corner
    ? resizeLayerFromCorner(gesture.start, gesture.corner, dx, dy, !event.shiftKey)
    : { ...gesture.start, x: Math.round(gesture.start.x + dx), y: Math.round(gesture.start.y + dy) }
  layers.value = updateLayer(layers.value, gesture.id, next)
}

function endGesture() {
  window.removeEventListener('pointermove', onGestureMove)
  window.removeEventListener('pointerup', endGesture)
  window.removeEventListener('pointercancel', endGesture)
  if (gesture?.moved) {
    undoStack.value.push(gesture.before)
    redoStack.value = []
    emitChange()
  }
  gesture = null
}

function onFramePointerDown() {
  selectedId.value = null
  redrawOpen.value = false
  contextMenu.value = null
}

function openContextMenu(event, layer) {
  selectLayer(layer.id)
  contextMenu.value = {
    x: viewportClamp(event.clientX, 200, window.innerWidth),
    y: viewportClamp(event.clientY, 270, window.innerHeight),
    id: layer.id
  }
}

function runMenu(action) {
  const id = contextMenu.value?.id
  contextMenu.value = null
  if (!id) return
  if (action === 'duplicate') duplicate(id)
  else if (action === 'export') exportLayer(id)
  else if (action === 'delete') removeLayer(id)
  else reorder(action, id)
}

// ---------- 图层工具 ----------
async function downloadLayer(layer = selected.value) {
  if (!layer?.url) return
  const name = `${(layer.label || 'layer').replace(/[\\/:*?"<>|]/g, '_')}.png`
  try {
    const response = await fetch(layer.url, { mode: 'cors' })
    if (!response.ok) throw new Error(String(response.status))
    const href = URL.createObjectURL(await response.blob())
    Object.assign(document.createElement('a'), { href, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  } catch {
    window.open(layer.url, '_blank', 'noopener')
  }
}

function exportLayer(id = selectedId.value) {
  const layer = layers.value.find(item => item.id === id)
  if (layer) emit('export-layer', { ...layer })
}

function openRedraw() {
  if (!selected.value) return
  redrawOpen.value = !redrawOpen.value
  redrawPrompt.value = ''
}

async function submitRedraw() {
  const layer = selected.value
  const prompt = redrawPrompt.value.trim()
  if (!layer || !prompt || redrawing.value[layer.id]) return
  redrawOpen.value = false
  redrawing.value = { ...redrawing.value, [layer.id]: translateUi('layerSeparation.redrawing') }
  setMessage('')
  try {
    const { jobId } = await startLayerRedraw({ image: layer.url, prompt, label: layer.label, text: layer.text })
    const job = await waitForLayerJob(jobId, {
      onProgress: snapshotJob => {
        if (snapshotJob.progress && redrawing.value[layer.id]) redrawing.value = { ...redrawing.value, [layer.id]: snapshotJob.progress }
      }
    })
    if (!job.result?.url) throw new Error(translateUi('layerSeparation.redrawFailed'))
    apply(updateLayer(layers.value, layer.id, { url: job.result.url }))
    setMessage(translateUi('layerSeparation.redrawn'))
  } catch (error) {
    setMessage(error.message || translateUi('layerSeparation.redrawFailed'), true)
  } finally {
    const next = { ...redrawing.value }
    delete next[layer.id]
    redrawing.value = next
  }
}

function setMessage(text, isError = false) {
  message.value = text
  messageIsError.value = isError
}

function merge() {
  if (!props.merging) emit('merge', currentComposition())
}

// ---------- 键盘（捕获阶段拦截，避免触发画布自身的撤销、删除等快捷键） ----------
function onKeydown(event) {
  const tag = event.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) {
    if (event.key === 'Escape') event.target.blur()
    return
  }
  const mod = event.metaKey || event.ctrlKey
  const key = event.key
  let handled = true
  if (key === 'Escape') {
    if (contextMenu.value) contextMenu.value = null
    else if (confirmReseparate.value) confirmReseparate.value = false
    else if (redrawOpen.value) redrawOpen.value = false
    else if (selectedId.value) selectedId.value = null
    else emit('close')
  } else if (mod && key.toLowerCase() === 'z') {
    event.shiftKey ? redo() : undo()
  } else if (mod && key.toLowerCase() === 'd') {
    duplicate()
  } else if (!selected.value) {
    handled = false
  } else if (key === 'Delete' || key === 'Backspace') {
    removeLayer()
  } else if (key === ']' || key === '}') {
    reorder(event.shiftKey ? 'top' : 'up')
  } else if (key === '[' || key === '{') {
    reorder(event.shiftKey ? 'bottom' : 'down')
  } else if (key.startsWith('Arrow')) {
    const step = event.shiftKey ? 10 : 1
    const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0
    const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0
    patchSelected(layer => ({ x: layer.x + dx, y: layer.y + dy }))
  } else {
    handled = false
  }
  if (handled) {
    event.preventDefault()
    event.stopPropagation()
  }
}

function onWindowPointerDown(event) {
  if (contextMenu.value && !event.target.closest?.('.lce-menu')) contextMenu.value = null
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('pointerdown', onWindowPointerDown, true)
  rafId = requestAnimationFrame(trackFrame)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('pointerdown', onWindowPointerDown, true)
  cancelAnimationFrame(rafId)
  endGesture()
})
</script>

<template>
  <div class="lce-root nodrag nopan" @contextmenu.prevent.stop>
    <div
      ref="frameRef"
      class="lce-frame nodrag nopan"
      :style="{ aspectRatio: `${width} / ${height}`, width: `min(100cqw, calc(100cqh * ${width / height}))` }"
      @pointerdown.stop="onFramePointerDown"
      @mousedown.stop
      @dblclick.stop
    >
      <img
        v-if="background?.url"
        v-show="background.visible !== false"
        class="lce-background"
        :src="background.url"
        alt=""
        draggable="false"
      />
      <div
        v-for="(layer, index) in layers"
        v-show="layer.visible"
        :key="layer.id"
        class="lce-layer nodrag nopan"
        :class="{ selected: layer.id === selectedId, busy: !!redrawing[layer.id] }"
        :style="percentStyle(layer, index)"
        @pointerdown.stop="startGesture($event, layer)"
        @mousedown.stop
        @contextmenu.prevent.stop="openContextMenu($event, layer)"
      >
        <img :src="layer.url" alt="" draggable="false" />
        <template v-if="layer.id === selectedId && !redrawing[layer.id]">
          <span
            v-for="corner in CORNERS"
            :key="corner"
            class="lce-handle"
            :class="corner"
            role="presentation"
            @pointerdown.stop="startGesture($event, layer, corner)"
            @mousedown.stop
          />
        </template>
        <span v-if="redrawing[layer.id]" class="lce-layer-busy"><span class="lce-spinner" /></span>
      </div>
      <div class="lce-locked-hint"><Lock :size="11" :stroke-width="1.8" />{{ translateUi('layerSeparation.backgroundLocked') }}</div>
    </div>

    <Teleport to="body">
      <div class="lce-chrome">
        <!-- 选中图层的浮动工具条 -->
        <div v-if="selected && toolbarStyle" class="lce-toolbar" :style="toolbarStyle" @pointerdown.stop @wheel.stop>
          <div class="lce-toolbar-row">
            <button type="button" class="lce-text-btn" :class="{ active: redrawOpen }" :disabled="!!redrawing[selected.id]" @click="openRedraw">
              <Sparkles :size="15" :stroke-width="1.6" />{{ redrawing[selected.id] || translateUi('layerSeparation.redraw') }}
            </button>
            <span class="lce-divider" />
            <button type="button" class="lce-icon-btn" :title="translateUi('layerSeparation.rotate')" :aria-label="translateUi('layerSeparation.rotate')" @click="patchSelected(rotateLayer)"><RotateCw :size="15" :stroke-width="1.6" /></button>
            <button type="button" class="lce-icon-btn" :title="translateUi('layerSeparation.flipHorizontal')" :aria-label="translateUi('layerSeparation.flipHorizontal')" @click="patchSelected(layer => ({ flipX: !layer.flipX }))"><FlipHorizontal2 :size="15" :stroke-width="1.6" /></button>
            <button type="button" class="lce-icon-btn" :title="translateUi('layerSeparation.flipVertical')" :aria-label="translateUi('layerSeparation.flipVertical')" @click="patchSelected(layer => ({ flipY: !layer.flipY }))"><FlipVertical2 :size="15" :stroke-width="1.6" /></button>
            <button type="button" class="lce-icon-btn" :title="translateUi('common.download')" :aria-label="translateUi('common.download')" @click="downloadLayer()"><Download :size="15" :stroke-width="1.6" /></button>
            <button type="button" class="lce-icon-btn" :title="translateUi('layerSeparation.fitCanvas')" :aria-label="translateUi('layerSeparation.fitCanvas')" @click="patchSelected(layer => fitLayerToCanvas(layer, width, height))"><Maximize2 :size="15" :stroke-width="1.6" /></button>
          </div>
          <form v-if="redrawOpen" class="lce-redraw" @submit.prevent="submitRedraw">
            <input
              v-model="redrawPrompt"
              class="lce-redraw-input"
              maxlength="500"
              autofocus
              :placeholder="selected.type === 'text' ? translateUi('layerSeparation.redrawTextPlaceholder') : translateUi('layerSeparation.redrawPlaceholder')"
            />
            <button type="submit" class="lce-pill" :disabled="!redrawPrompt.trim()">
              <template v-if="layerCost > 0"><Zap :size="12" :stroke-width="1.8" />{{ formatPoints(layerCost) }}</template>
              <template v-else>{{ translateUi('layerSeparation.freeLimited') }}</template>
            </button>
          </form>
        </div>

        <!-- 图层列表 -->
        <aside v-if="panelStyle" class="lce-panel" :style="panelStyle" @pointerdown.stop @wheel.stop>
          <h3 class="lce-panel-title"><Layers :size="13" :stroke-width="1.6" />{{ translateUi('layerSeparation.layers') }}</h3>
          <ul class="lce-list">
            <li
              v-for="layer in orderedForList"
              :key="layer.id"
              class="lce-row"
              :class="{ selected: layer.id === selectedId, hidden: !layer.visible }"
              @click="selectLayer(layer.id)"
              @contextmenu.prevent="openContextMenu($event, layer)"
            >
              <span class="lce-row-thumb"><img :src="layer.url" alt="" /></span>
              <span class="lce-row-label" :title="layer.text || layer.label">{{ layer.label || translateUi('layerSeparation.layer') }}</span>
              <button type="button" class="lce-icon-btn small" :title="layer.visible ? translateUi('layerSeparation.hide') : translateUi('layerSeparation.show')" :aria-label="layer.visible ? translateUi('layerSeparation.hide') : translateUi('layerSeparation.show')" @click.stop="toggleVisible(layer.id)">
                <Eye v-if="layer.visible" :size="14" :stroke-width="1.6" /><EyeOff v-else :size="14" :stroke-width="1.6" />
              </button>
            </li>
            <li v-if="background" class="lce-row locked" :class="{ hidden: background.visible === false }">
              <span class="lce-row-thumb"><img :src="background.url" alt="" /></span>
              <span class="lce-row-label">{{ translateUi('layerSeparation.background') }}</span>
              <Lock :size="12" :stroke-width="1.6" class="lce-row-lock" />
              <button type="button" class="lce-icon-btn small" :title="background.visible === false ? translateUi('layerSeparation.show') : translateUi('layerSeparation.hide')" :aria-label="background.visible === false ? translateUi('layerSeparation.show') : translateUi('layerSeparation.hide')" @click.stop="toggleBackground">
                <EyeOff v-if="background.visible === false" :size="14" :stroke-width="1.6" /><Eye v-else :size="14" :stroke-width="1.6" />
              </button>
            </li>
          </ul>
          <p v-if="background?.fallback" class="lce-note">{{ translateUi('layerSeparation.backgroundFallback') }}</p>
          <p v-if="failedLayers.length" class="lce-note warn">{{ translateUi('layerSeparation.failedLayers', { names: failedLayers.map(item => item.label).join('、') }) }}</p>
        </aside>

        <!-- 底部操作条 -->
        <div v-if="bottomBarStyle" class="lce-bottom" :style="bottomBarStyle" @pointerdown.stop @wheel.stop>
        <div class="lce-bar">
          <button type="button" class="lce-icon-btn" :title="translateUi('common.close')" :aria-label="translateUi('common.close')" @click="emit('close')"><X :size="15" :stroke-width="1.6" /></button>
          <span class="lce-divider" />
          <button type="button" class="lce-icon-btn" :title="translateUi('layerSeparation.undo')" :aria-label="translateUi('layerSeparation.undo')" :disabled="!undoStack.length" @click="undo"><Undo2 :size="15" :stroke-width="1.6" /></button>
          <button type="button" class="lce-icon-btn" :title="translateUi('layerSeparation.redo')" :aria-label="translateUi('layerSeparation.redo')" :disabled="!redoStack.length" @click="redo"><Redo2 :size="15" :stroke-width="1.6" /></button>
          <span class="lce-divider" />
          <button type="button" class="lce-btn" @click="confirmReseparate = true"><RefreshCw :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.reseparate') }}</button>
          <button type="button" class="lce-btn primary" :disabled="merging" @click="merge">
            <span v-if="merging" class="lce-spinner" />{{ merging ? translateUi('layerSeparation.merging') : translateUi('layerSeparation.merge') }}
          </button>
        </div>
        <p class="lce-hint" :class="{ error: messageIsError }" role="status">{{ message || translateUi('layerSeparation.editorHint') }}</p>
        </div>

        <div v-if="contextMenu" class="lce-menu" :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }" role="menu" @pointerdown.stop>
          <button type="button" role="menuitem" @click="runMenu('duplicate')"><Copy :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.duplicate') }}<kbd>⌘D</kbd></button>
          <button type="button" role="menuitem" @click="runMenu('export')"><ImagePlus :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.exportNode') }}</button>
          <button type="button" role="menuitem" @click="runMenu('delete')"><Trash2 :size="14" :stroke-width="1.6" />{{ translateUi('common.delete') }}<kbd>⌫</kbd></button>
          <span class="lce-menu-divider" />
          <button type="button" role="menuitem" @click="runMenu('up')"><ChevronUp :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.moveUp') }}<kbd>]</kbd></button>
          <button type="button" role="menuitem" @click="runMenu('down')"><ChevronDown :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.moveDown') }}<kbd>[</kbd></button>
          <button type="button" role="menuitem" @click="runMenu('top')"><ArrowUpToLine :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.moveTop') }}<kbd>⇧]</kbd></button>
          <button type="button" role="menuitem" @click="runMenu('bottom')"><ArrowDownToLine :size="14" :stroke-width="1.6" />{{ translateUi('layerSeparation.moveBottom') }}<kbd>⇧[</kbd></button>
        </div>

        <div v-if="confirmReseparate" class="lce-confirm-backdrop" @pointerdown.self="confirmReseparate = false">
          <div class="lce-confirm" role="alertdialog" aria-modal="true">
            <h4>{{ translateUi('layerSeparation.reseparateTitle') }}</h4>
            <p>{{ translateUi('layerSeparation.reseparateDescription') }}</p>
            <div class="lce-confirm-actions">
              <button type="button" class="lce-btn" @click="confirmReseparate = false">{{ translateUi('common.cancel') }}</button>
              <button type="button" class="lce-btn primary" @click="confirmReseparate = false; emit('reseparate')">{{ translateUi('layerSeparation.reseparate') }}</button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* 节点内的舞台 */
.lce-root { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; container-type: size; cursor: default; }
.lce-frame { position: relative; flex: none; touch-action: none; user-select: none;
  background: repeating-conic-gradient(rgba(128, 128, 128, 0.18) 0% 25%, transparent 0% 50%) 50% / 12px 12px; }
.lce-background { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
.lce-layer { position: absolute; cursor: move; transform-origin: center center; }
.lce-layer img { width: 100%; height: 100%; display: block; object-fit: fill; pointer-events: none; }
.lce-layer:hover { outline: 1px solid rgba(255, 255, 255, 0.7); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35); }
.lce-layer.selected { outline: 1.5px solid #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55); }
.lce-layer.busy { cursor: progress; }
.lce-handle { position: absolute; width: 9px; height: 9px; background: #fff; border: 1px solid #171717; border-radius: 2px; }
.lce-handle.top-left { left: -5px; top: -5px; cursor: nwse-resize; }
.lce-handle.top-right { right: -5px; top: -5px; cursor: nesw-resize; }
.lce-handle.bottom-left { left: -5px; bottom: -5px; cursor: nesw-resize; }
.lce-handle.bottom-right { right: -5px; bottom: -5px; cursor: nwse-resize; }
.lce-layer-busy { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.4); color: #fff; }
.lce-locked-hint { position: absolute; left: 8px; top: 8px; z-index: 900; display: flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 8px;
  background: rgba(23, 23, 23, 0.72); color: #f2f2f2; font-size: 12px; line-height: 18px; pointer-events: none; }

/* 浮动在画布上的操作区（Teleport 到 body，按节点屏幕位置定位） */
.lce-chrome {
  --lce-panel: #1b1b1b;
  --lce-input: #262626;
  --lce-border: #303030;
  --lce-text: #f2f2f2;
  --lce-text-secondary: #a5a5a5;
  --lce-hover: rgba(255, 255, 255, 0.08);
  --lce-active: rgba(255, 255, 255, 0.14);
  --lce-invert-bg: #f2f2f2;
  --lce-invert-text: #171717;
  --lce-warn: #fbbf24;
  --lce-danger: #f87171;
  --lce-shadow: 0 8px 16px -4px rgba(0, 0, 0, 0.24), 0 2px 2px rgba(0, 0, 0, 0.12);
  color: var(--lce-text);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', 'Microsoft YaHei', sans-serif;
  font-size: 13px;
  line-height: 20px;
}
:root.canvas-theme-light .lce-chrome {
  --lce-panel: #ffffff;
  --lce-input: #f4f4f4;
  --lce-border: #dedede;
  --lce-text: #171717;
  --lce-text-secondary: #656565;
  --lce-hover: rgba(0, 0, 0, 0.05);
  --lce-active: rgba(0, 0, 0, 0.08);
  --lce-invert-bg: #171717;
  --lce-invert-text: #ffffff;
  --lce-warn: #b45309;
  --lce-danger: #dc2626;
  --lce-shadow: 0 8px 16px -4px rgba(0, 0, 0, 0.08), 0 2px 2px rgba(0, 0, 0, 0.04);
}
.lce-chrome button { font: inherit; color: inherit; border: 0; background: transparent; cursor: pointer; }
.lce-chrome button:disabled { cursor: not-allowed; opacity: 0.4; }
.lce-chrome button:focus-visible, .lce-redraw-input:focus-visible { outline: 2px solid var(--lce-text-secondary); outline-offset: 1px; }

.lce-toolbar, .lce-panel, .lce-bottom, .lce-menu { position: fixed; z-index: 940; }
.lce-toolbar { z-index: 943; transform: translate(-50%, -100%); display: flex; flex-direction: column-reverse; align-items: center; gap: 6px; }
.lce-toolbar-row, .lce-bar, .lce-panel, .lce-menu, .lce-redraw { border: 1px solid var(--lce-border); background: var(--lce-panel); box-shadow: var(--lce-shadow); }
.lce-toolbar-row { display: flex; align-items: center; gap: 2px; padding: 4px; border-radius: 12px; white-space: nowrap; }
.lce-redraw { display: flex; align-items: center; gap: 6px; width: 320px; padding: 6px; border-radius: 12px; }
.lce-redraw-input { flex: 1; min-width: 0; height: 30px; padding: 0 8px; border: 0; border-radius: 8px; background: var(--lce-input); color: var(--lce-text); font: inherit; }
.lce-pill { height: 30px; padding: 0 10px; display: inline-flex; align-items: center; gap: 4px; border-radius: 999px; background: var(--lce-invert-bg) !important; color: var(--lce-invert-text) !important; }
.lce-divider { width: 1px; height: 20px; margin: 0 2px; background: var(--lce-border); flex: none; }
.lce-icon-btn { width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border-radius: 8px; flex: none; }
.lce-icon-btn.small { width: 24px; height: 24px; }
.lce-text-btn { height: 30px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; border-radius: 8px; }
.lce-icon-btn:hover:not(:disabled), .lce-text-btn:hover:not(:disabled), .lce-text-btn.active { background: var(--lce-hover); }

.lce-panel { width: 220px; max-height: 60vh; overflow-y: auto; padding: 10px 8px; border-radius: 12px; display: flex; flex-direction: column; gap: 6px; }
.lce-panel-title { margin: 0 4px; display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--lce-text-secondary); }
.lce-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.lce-row { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 4px; border-radius: 8px; cursor: pointer; }
.lce-row:hover { background: var(--lce-hover); }
.lce-row.selected { background: var(--lce-active); }
.lce-row.locked { cursor: default; }
.lce-row.hidden .lce-row-thumb, .lce-row.hidden .lce-row-label { opacity: 0.4; }
.lce-row-thumb { width: 30px; height: 30px; flex: none; border-radius: 6px; overflow: hidden; border: 1px solid var(--lce-border);
  background: repeating-conic-gradient(var(--lce-input) 0% 25%, var(--lce-panel) 0% 50%) 50% / 8px 8px; }
.lce-row-thumb img { width: 100%; height: 100%; object-fit: contain; }
.lce-row-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lce-row-lock { color: var(--lce-text-secondary); flex: none; }
.lce-note { margin: 0 4px; font-size: 12px; color: var(--lce-text-secondary); }
.lce-note.warn { color: var(--lce-warn); }

.lce-bottom { transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px; max-width: calc(100vw - 16px); }
.lce-bar { display: flex; align-items: center; gap: 6px; height: 46px; padding: 0 6px; border-radius: 14px; white-space: nowrap; }
.lce-hint { margin: 0; padding: 0 8px; white-space: nowrap; text-align: center; color: var(--lce-text-secondary); font-size: 12px; line-height: 18px; text-shadow: 0 0 4px var(--lce-panel); }
.lce-hint.error { color: var(--lce-danger); }
.lce-btn { height: 32px; padding: 0 14px; display: inline-flex; align-items: center; gap: 6px; border-radius: 8px; background: var(--lce-hover) !important; flex: none; }
.lce-btn.primary { background: var(--lce-invert-bg) !important; color: var(--lce-invert-text) !important; }

.lce-menu { min-width: 184px; padding: 4px; border-radius: 10px; z-index: 945; }
.lce-menu button { width: 100%; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-radius: 6px; text-align: left; }
.lce-menu button:hover { background: var(--lce-hover); }
.lce-menu kbd { margin-left: auto; font: inherit; font-size: 12px; color: var(--lce-text-secondary); }
.lce-menu-divider { display: block; height: 1px; margin: 4px 0; background: var(--lce-border); }

.lce-confirm-backdrop { position: fixed; inset: 0; z-index: 9920; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.35); }
.lce-confirm { width: 360px; padding: 18px; border: 1px solid var(--lce-border); border-radius: 14px; background: var(--lce-panel); box-shadow: var(--lce-shadow); }
.lce-confirm h4 { margin: 0 0 6px; font-size: 14px; font-weight: 500; }
.lce-confirm p { margin: 0 0 16px; color: var(--lce-text-secondary); }
.lce-confirm-actions { display: flex; justify-content: flex-end; gap: 8px; }

.lce-spinner { width: 12px; height: 12px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: lce-spin 0.8s linear infinite; }
@keyframes lce-spin { to { transform: rotate(360deg); } }
</style>
