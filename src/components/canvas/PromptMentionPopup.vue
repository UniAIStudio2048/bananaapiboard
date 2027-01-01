<template>
  <Teleport to="body">
    <Transition name="mention-fade">
      <div
        v-if="visible"
        ref="popupRef"
        class="prompt-mention-popup"
        :class="{ 'has-assets': targetId }"
        @wheel.stop
        @pointerdown.stop
        @click.stop
        :style="popupStyle"
        @mousedown.stop.prevent
      >
        <div class="mention-popup-header">
          <button v-if="assetType" class="mention-back" type="button" aria-label="返回" @click="back">
            <ChevronLeft :size="15" />
          </button>
          <span v-else class="mention-popup-icon">@</span>
          <span class="mention-popup-title">{{ heading }}</span>
          <span v-if="targetId" class="mention-keys">↑ ↓ 选择 · Enter 确认</span>
        </div>
        <div v-if="loading" class="mention-popup-empty">正在加载…</div>
        <button v-else-if="error" class="mention-popup-empty" type="button" @click="load">{{ error }}</button>
        <div v-else-if="rows.length" class="mention-popup-list" ref="listRef">
          <button
            v-for="(item, index) in rows"
            :key="item.id ?? index"
            type="button"
            class="mention-popup-item"
            :class="{ active: index === activeIndex }"
            @click="choose(index)"
            @mouseenter="hoverRow(item, index, $event)"
            @mouseleave="stopPreview"
          >
            <div v-if="item.items" class="folder-icon"><Folder :size="17" /></div>
            <div v-else class="mention-item-preview">
              <template v-if="item.type === 'image'">
                <PrivateCanvasImage v-if="privateCanvasImagePath(item.url, getTenantId())" :src="item.url" class="mention-item-thumb" thumbnail alt="" />
                <img v-else-if="getMentionPreviewImageSrc(item)" :src="getMentionPreviewImageSrc(item)" class="mention-item-thumb" loading="lazy" alt="" />
                <div v-else class="mention-item-thumb mention-item-placeholder-thumb"></div>
              </template>
              <template v-else-if="item.type === 'video'">
                <div class="mention-item-thumb mention-item-video-thumb">
                  <img v-if="videoPosters[index]" :key="videoPosters[index]" :src="videoPosters[index]"
                    class="mention-item-thumb" loading="lazy" alt="" @error="failedPosters.add($event.target.getAttribute('src'))" />
                  <video v-else-if="isBrowserRenderableUrl(item.url)" :key="item.url"
                    :src="toSameOriginUrl(item.url)" muted playsinline preload="metadata"
                    @loadeddata="$event.target.currentTime = 0.1" />
                  <span class="mention-video-badge"><Play :size="9" fill="currentColor" aria-hidden="true" /></span>
                </div>
              </template>
              <template v-else-if="item.type === 'audio'">
                <div class="mention-item-thumb mention-item-audio-thumb">
                  <Music2 :size="16" />
                </div>
              </template>
              <template v-else>
                <div class="mention-item-thumb mention-item-file-thumb">
                  <FileText :size="16" />
                </div>
              </template>
            </div>
            <div class="mention-item-info">
              <span class="mention-item-label">{{ assetType ? item.name || item.content || typeLabel(item.type) : displayLabel(item) }}</span>
              <span v-if="!assetType" class="mention-item-type">{{ typeLabel(item.type) }}</span>
              <span v-else-if="item.type === 'text'" class="mention-item-type">{{ item.content }}</span>
            </div>
            <span v-if="item.items" class="folder-count">{{ item.items.length }} <ChevronRight :size="13" /></span>
            <CornerDownLeft v-else-if="targetId && activeIndex === index" :size="13" />
          </button>
        </div>
        <div v-else-if="assetType" class="mention-popup-empty">暂无{{ labels[assetType] }}资产</div>
        <div v-else-if="!targetId" class="mention-popup-empty">{{ translateUi('uiMessages.m9762aa9be0cd') }}</div>
        <div v-if="targetId && !assetType && assetTypes.length" class="mention-add">
          <div class="mention-section">添加参考 <span>我的资产</span></div>
          <div class="mention-types">
            <button v-for="(type, i) in assetTypes" :key="type" type="button" class="mention-popup-item"
              :class="{ active: activeIndex === rows.length + i }"
              @mouseenter="$emit('update:activeIndex', rows.length + i)" @click="choose(rows.length + i)">
              <component :is="icons[type]" :size="15" />{{ labels[type] }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
    <div v-if="preview" :key="preview.url" class="mention-hover-preview" :style="preview.style">
      <PrivateCanvasImage v-if="preview.type === 'image' && preview.privatePath" :src="preview.privatePath" thumbnail alt="" />
      <img v-else-if="preview.type === 'image'" :src="preview.url" alt="" />
      <video v-else-if="preview.type === 'video'" ref="player" :src="preview.url" autoplay muted playsinline loop />
      <audio v-else ref="player" :src="preview.url" autoplay controls />
    </div>
  </Teleport>
</template>

<script setup>
import { t as translateUi } from '@/i18n'

import { computed, watch, ref, nextTick, inject, onMounted, onBeforeUnmount } from 'vue'
import { Play, Image, Film, Music2, FileText, ChevronLeft, ChevronRight, Folder, CornerDownLeft } from '@lucide/vue'
import { getAssets } from '@/api/canvas/assets'
import { getTenantId } from '@/config/tenant'
import { privateCanvasImagePath } from '@/utils/privateCanvasImage'
import PrivateCanvasImage from './PrivateCanvasImage.vue'
import { useTeamStore } from '@/stores/team'
import { useCanvasSpaceFilter } from './spaceFilterState'
import { groupPromptAssets, loadPromptAssets } from '@/utils/promptAssets'
import { getVideoPosterUrl, toSameOriginUrl } from '@/utils/canvasThumbnail'
import { getMentionPreviewImageSrc, getMentionPreviewUrl, isBrowserRenderableUrl } from '@/utils/promptMention'

const props = defineProps({
  targetId: { type: String, default: '' },
  assetTypes: { type: Array, default: () => ['text', 'image', 'video', 'audio'] },
  visible: { type: Boolean, default: false },
  items: { type: Array, default: () => [] },
  activeIndex: { type: Number, default: 0 },
  position: { type: Object, default: () => ({ top: 0, left: 0 }) }
})

const emit = defineEmits(['select', 'update:activeIndex', 'close'])
const connect = inject('connectPromptAsset', null)
const labels = { text: '文本', image: '图片', video: '视频', audio: '音频' }
const icons = { text: FileText, image: Image, video: Film, audio: Music2 }
const popupRef = ref(null)
const listRef = ref(null)
const assetType = ref('')
const folder = ref(null)
const folders = ref([])
const error = ref('')
const loading = ref(false)
const rows = computed(() => assetType.value ? folder.value?.items || folders.value : props.items)
const heading = computed(() => {
  if (!props.targetId) return translateUi('uiMessages.m077fd1c85fe5')
  if (!assetType.value) return props.items.length ? '已连线' : '插入引用'
  return labels[assetType.value] + ' / ' + (folder.value?.name || '选择文件夹')
})

const caretPosition = ref(null)
const popupStyle = computed(() => {
  const { top, left } = caretPosition.value || props.position
  return { position: 'fixed', top: top + 'px', left: left + 'px', zIndex: 99999 }
})

// 输入框重绘后再读光标的屏幕坐标，文件夹切换时用菜单实际高度重新贴边。
function positionAtCaret() {
  const menu = popupRef.value
  const selection = document.getSelection()
  if (!menu || !selection?.rangeCount) return
  const rect = selection.getRangeAt(0).getBoundingClientRect()
  if (!rect.height) return

  const gap = 6
  const margin = 8
  const below = window.innerHeight - margin - rect.bottom - gap
  const above = rect.top - gap - margin
  const top = below >= menu.offsetHeight || below >= above
    ? rect.bottom + gap
    : rect.top - gap - menu.offsetHeight
  const y = Math.max(margin, Math.min(top, window.innerHeight - menu.offsetHeight - margin))
  const x = Math.max(margin, Math.min(rect.left, window.innerWidth - menu.offsetWidth - margin))
  if (caretPosition.value?.top === y && caretPosition.value.left === x) return
  caretPosition.value = { top: y, left: x }
}

// Vue Flow 的缩放和平移只改变 transform，不会触发元素 resize。
let positionFrame
function followCaret() {
  positionAtCaret()
  positionFrame = requestAnimationFrame(followCaret)
}

const preview = ref(null)
const player = ref(null)

function stopPreview() {
  player.value?.pause()
  preview.value = null
}

function hoverRow(item, index, event) {
  emit('update:activeIndex', index)
  stopPreview()
  if (!props.targetId || !['image', 'video', 'audio'].includes(item.type)) return
  const url = isBrowserRenderableUrl(item.url) ? item.url : getMentionPreviewUrl(item)
  if (!isBrowserRenderableUrl(url)) return

  const menu = popupRef.value.getBoundingClientRect()
  const row = event.currentTarget.getBoundingClientRect()
  const gap = 10
  const width = Math.min(280, menu.left - gap * 2)
  const style = {}
  if (width >= 180) {
    const height = Math.min(item.type === 'audio' ? 54 : 260, window.innerHeight - gap * 2)
    const center = Math.max(height / 2 + gap, Math.min(row.top + row.height / 2, window.innerHeight - height / 2 - gap))
    style.right = window.innerWidth - menu.left + gap + 'px'
    style.top = center + 'px'
    style.transform = 'translateY(-50%)'
    style.maxWidth = width + 'px'
    style.maxHeight = height + 'px'
  } else {
    // 窄屏左侧放不下预览时，用菜单上方或下方的空白区域。
    const below = window.innerHeight - menu.bottom
    const above = menu.top > below
    style.left = menu.left + 'px'
    style[above ? 'bottom' : 'top'] = (above ? window.innerHeight - menu.top : menu.bottom) + gap + 'px'
    style.maxWidth = menu.width + 'px'
    style.maxHeight = Math.min(240, Math.max(above ? menu.top : below) - gap * 2) + 'px'
  }
  const privatePath = item.type === 'image' && privateCanvasImagePath(url, getTenantId())
  preview.value = { type: item.type, url: privatePath || toSameOriginUrl(url), privatePath, style }
}

watch(rows, stopPreview)

let request = 0
async function load() {
  const id = ++request
  const team = useTeamStore()
  const filter = useCanvasSpaceFilter(team)
  const space = filter.value
  loading.value = true
  error.value = ''
  folders.value = []
  folder.value = null
  try {
    const assets = await loadPromptAssets(getAssets, assetType.value, team.getSpaceParams(space), 100,
      () => id !== request || space !== filter.value)
    if (id === request && space === filter.value && assets.length) folders.value = groupPromptAssets(assets)
  } catch {
    if (id === request) error.value = '加载失败，点击重试'
  } finally {
    if (id === request) loading.value = false
  }
}

function back() {
  emit('update:activeIndex', 0)
  error.value = ''
  if (folder.value) folder.value = null
  else if (assetType.value) {
    request++
    assetType.value = ''
    loading.value = false
    folders.value = []
  } else emit('close')
}

async function choose(index) {
  if (loading.value) return
  const item = rows.value[index]
  if (!assetType.value) {
    if (item) return emit('select', item)
    const type = props.assetTypes[index - rows.value.length]
    if (!type) return
    assetType.value = type
    emit('update:activeIndex', 0)
    return load()
  }
  if (item?.items) {
    folder.value = item
    emit('update:activeIndex', 0)
    return
  }
  if (!item) return
  const asset = item
  const connection = connect?.(props.targetId, asset)
  if (!connection) {
    error.value = '无法连接该资产，点击刷新'
    return
  }
  // 连线后从节点实际排序取编号，不能使用文件夹下标。
  await nextTick()
  const mention = props.items.find(item => asset.type === 'text'
    ? item.sourceId === connection.source.id
    : item.type === asset.type && item.url === asset.url)
  if (mention) emit('select', mention)
  else if (asset.type === 'text') emit('select', { type: 'text', upstream: true })
  else error.value = '当前节点未识别此参考，点击刷新'
  // 先让节点把新提示词和绑定写回 store，再保存这一轮连线。
  await nextTick()
  connection.save()
}

function handleKeydown(event) {
  if (event.isComposing || !['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key)) return false
  event.preventDefault()
  event.stopPropagation()
  const count = rows.value.length + (assetType.value ? 0 : props.assetTypes.length)
  if (event.key === 'Escape') back()
  else if (event.key === 'Enter') error.value ? load() : choose(props.activeIndex)
  else if (count) emit('update:activeIndex', (props.activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count)
  return true
}

defineExpose({ handleKeydown })

function outside(event) {
  if (!popupRef.value?.contains(event.target)) emit('close')
}
onMounted(() => {
  if (!props.targetId) return
  document.addEventListener('pointerdown', outside, true)
  positionFrame = requestAnimationFrame(followCaret)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(positionFrame)
  stopPreview()
  request++
  document.removeEventListener('pointerdown', outside, true)
})

function typeLabel(type) {
  const map = { text: '参考文本', image: translateUi('canvas.templates.nodeTitle.referenceImage'), video: translateUi('canvas.videoNode.refVideo'), audio: translateUi('canvas.audioNode.refAudio'), file: translateUi('uiMessages.m14fbb41e2e68') }
  return map[type] || type
}

const failedPosters = ref(new Set())
const videoPosters = computed(() => rows.value.map(item => item.type === 'video' ? videoPoster(item) : ''))

function videoPoster(item) {
  const thumbnail = getMentionPreviewUrl(item)
  if (thumbnail !== item.url && isBrowserRenderableUrl(thumbnail)) {
    const src = toSameOriginUrl(thumbnail)
    if (!failedPosters.value.has(src)) return src
  }
  if (!isBrowserRenderableUrl(item.url)) return ''
  const snapshot = getVideoPosterUrl(toSameOriginUrl(item.url), 96)
  return failedPosters.value.has(snapshot) ? '' : snapshot
}

function displayLabel(item) {
  return String(item?.label || '').replace(/^[【\u3010]?@/, '').replace(/[】\u3011]$/, '')
}

watch([() => props.activeIndex, rows], async () => {
  await nextTick()
  if (!listRef.value) return
  const activeEl = listRef.value.querySelector('.mention-popup-item.active')
  if (activeEl) {
    activeEl.scrollIntoView({ block: 'nearest' })
  }
})
</script>

<style scoped>
.prompt-mention-popup {
  border-radius: 10px;
  min-width: 200px;
  max-width: 280px;
  max-height: 260px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.mention-popup-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px 6px;
}

.mention-popup-title {
  font-size: 11px;
}

.mention-popup-list {
  overflow-y: auto;
  padding: 4px;
}

.mention-popup-list::-webkit-scrollbar {
  width: 4px;
}

.mention-popup-list::-webkit-scrollbar-thumb {
  border-radius: 2px;
}

.mention-popup-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s;
}

.mention-item-preview {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 6px;
  overflow: hidden;
}

.mention-item-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 6px;
}

.mention-item-video-thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.mention-item-video-thumb video {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.mention-video-badge {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 13px;
  height: 13px;
  border-radius: 3px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  background: rgba(0, 0, 0, 0.55);
}

.mention-item-audio-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
}

.mention-item-file-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
}

.mention-item-placeholder-thumb {
  background: rgba(255, 255, 255, 0.08);
}

.mention-item-info {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 2px;
  min-width: 0;
}

.mention-item-label {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mention-item-type {
  font-size: 11px;
}

.prompt-mention-popup.has-assets {
  box-sizing: border-box;
  width: min(320px, calc(100vw - 16px));
  min-width: 0;
  max-width: none;
  max-height: min(260px, calc(100vh - 16px));
  color: var(--canvas-text-primary, #eee);
  font-size: 13px;
}

.prompt-mention-popup button {
  background: transparent;
  color: inherit;
  border: 0;
  text-align: left;
  cursor: pointer;
}

.prompt-mention-popup button:focus-visible {
  outline: 1px solid currentColor;
  outline-offset: -2px;
}

.mention-popup-list .mention-popup-item {
  width: 100%;
}

.mention-item-type, .mention-popup-title {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mention-keys, .mention-section span, .folder-count {
  flex: none;
  margin-left: auto;
  font-size: 11px;
  opacity: .65;
}

.mention-back, .folder-icon, .folder-count, .mention-section, .mention-types {
  display: flex;
  align-items: center;
  gap: 4px;
}

.mention-back {
  padding: 3px;
  border-radius: 4px;
}

.mention-back:hover {
  background: var(--canvas-bg-hover, #8882);
}

.mention-add {
  flex: none;
  padding: 8px;
  border-top: 1px solid var(--canvas-border-subtle, #8883);
}

.mention-section {
  padding: 0 4px 6px;
  font-size: 12px;
}

.mention-types .mention-popup-item {
  flex: 1;
  padding: 8px 2px;
  justify-content: center;
  gap: 4px;
  font-size: 12px;
}

.mention-popup-empty {
  padding: 16px;
  font-size: 12px;
  opacity: .75;
}

html.canvas-theme-light .prompt-mention-popup.has-assets {
  color: #292929;
}

.mention-hover-preview {
  position: fixed;
  z-index: 100000;
  pointer-events: none;
  border: 0;
  background: transparent;
  overflow: hidden;
  border-radius: 8px;
}

.mention-hover-preview > * {
  display: block;
  max-width: inherit;
  max-height: inherit;
  border: 0;
  object-fit: contain;
}

/* Transition */
.mention-fade-enter-active,
.mention-fade-leave-active {
  transition: opacity 0.15s, transform 0.15s;
}
.mention-fade-enter-from,
.mention-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>

<!-- 画布始终是深色背景，颜色用非 scoped 确保 Teleport 下生效 -->
<style>
.prompt-mention-popup {
  background: #1c1c1e;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.prompt-mention-popup .mention-popup-header {
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.prompt-mention-popup .mention-popup-icon { color: #aaa; }
.prompt-mention-popup .mention-popup-title { color: rgba(255, 255, 255, 0.45); }
.prompt-mention-popup .mention-popup-list::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.15); }
.prompt-mention-popup .mention-popup-item:hover,
.prompt-mention-popup .mention-popup-item.active { background: rgba(255, 255, 255, 0.08); }
.prompt-mention-popup .mention-item-video-thumb { background: #222; }
.prompt-mention-popup .mention-item-audio-thumb { background: #333; }
.prompt-mention-popup .mention-item-file-thumb { background: #333; }
.prompt-mention-popup .mention-item-label { color: #e5e5e5; }
.prompt-mention-popup .mention-item-type { color: rgba(255, 255, 255, 0.4); }
</style>

<!-- 白昼模式（画布浅色）适配：html 挂 canvas-theme-light 类时切换到浅色面板 -->
<style>
html.canvas-theme-light .prompt-mention-popup {
  background: #ffffff;
  border-color: rgba(0, 0, 0, 0.12);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}
html.canvas-theme-light .prompt-mention-popup .mention-popup-header {
  border-bottom-color: rgba(0, 0, 0, 0.08);
}
html.canvas-theme-light .prompt-mention-popup .mention-popup-icon { color: #525252; }
html.canvas-theme-light .prompt-mention-popup .mention-popup-title { color: rgba(0, 0, 0, 0.55); }
html.canvas-theme-light .prompt-mention-popup .mention-popup-list::-webkit-scrollbar-thumb { background: rgba(0, 0, 0, 0.2); }
html.canvas-theme-light .prompt-mention-popup .mention-popup-item:hover,
html.canvas-theme-light .prompt-mention-popup .mention-popup-item.active { background: rgba(0, 0, 0, 0.06); }
html.canvas-theme-light .prompt-mention-popup .mention-item-video-thumb { background: #f0f0f0; }
html.canvas-theme-light .prompt-mention-popup .mention-item-audio-thumb { background: #f0f0f0; }
html.canvas-theme-light .prompt-mention-popup .mention-item-file-thumb { background: #f0f0f0; }
html.canvas-theme-light .prompt-mention-popup .mention-item-placeholder-thumb { background: rgba(0, 0, 0, 0.08); }
html.canvas-theme-light .prompt-mention-popup .mention-item-label { color: #1f2937; }
html.canvas-theme-light .prompt-mention-popup .mention-item-type { color: rgba(0, 0, 0, 0.45); }
</style>
