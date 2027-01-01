<script setup>
import { useNodeEditorHold } from './useNodeEditorHold.js'
import { computed, inject, ref, useId, watch } from 'vue'
import { FileText, Film, History, Music2 } from '@lucide/vue'
import { getVideoPosterUrl, toSameOriginUrl } from '@/utils/canvasThumbnail'
import { useCanvasStore } from '@/stores/canvas'
import { getTenantId } from '@/config/tenant'
import { privateCanvasImagePath } from '@/utils/privateCanvasImage'
import PrivateCanvasImage from './PrivateCanvasImage.vue'
import { currentResult, getResultVersions, sameResult, switchNodeResult } from '@/stores/canvas/nodeResultHistory.js'

const props = defineProps({ id: String, data: Object, kind: String })
const store = useCanvasStore()
const persistNodeResult = inject('persistNodeResult', null)
const panelId = useId()
const panel = ref(null)
const open = ref(false)
useNodeEditorHold(props.id, open)
const trigger = ref(null)
const node = computed(() => ({ id: props.id, type: props.kind, data: props.data }))
const versions = computed(() => getResultVersions(node.value))
const current = computed(() => currentResult(node.value))
const busy = computed(() => props.data.isUploading || ['processing', 'streaming', 'queued', 'pending'].includes(props.data.status))
const formatTime = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })

const failedPosters = ref(new Set())
const failedVideos = ref(new Set())

function videoPoster({ output, fields }) {
  // 当前视频可能在历史快照保存后才补齐封面。
  const live = props.data.output?.url === output.url ? [props.data.output, props.data] : []
  const urls = [...live, output, fields].flatMap(item => [
    item?.cover_url, item?.coverUrl, item?.thumbnail, item?.thumbnail_url, item?.thumbnailUrl
  ])
  urls.push(getVideoPosterUrl(toSameOriginUrl(output.url), 160))
  return urls.filter(url => typeof url === 'string' && url && url !== output.url)
    .map(toSameOriginUrl).find(url => !failedPosters.value.has(url))
}

const posters = computed(() => props.kind === 'video' ? versions.value.map(videoPoster) : [])

function positionHistory(rect, element) {
  const gap = 8
  const x = Math.min(rect.right + gap, window.innerWidth - element.offsetWidth - gap)
  const y = Math.min(rect.top, window.innerHeight - element.offsetHeight - gap)
  element.style.left = Math.max(gap, x) + 'px'
  element.style.top = Math.max(gap, y) + 'px'
}

// Vue Flow 用 transform 平移和缩放节点，仅在列表打开时跟随卡片。
watch(open, (visible, _, onCleanup) => {
  if (!visible) return
  const anchor = trigger.value?.closest('.node-wrapper, .text-node-card-wrapper')
  if (!anchor) return
  let frame
  function followNode() {
    if (!panel.value) return
    positionHistory(anchor.getBoundingClientRect(), panel.value)
    frame = requestAnimationFrame(followNode)
  }
  followNode()
  onCleanup(() => cancelAnimationFrame(frame))
}, { flush: 'post' })

function restore(version) {
  if (busy.value || props.data.readonly || trigger.value?.closest('.is-edit-readonly')) return
  if (sameResult(current.value, version.output)) return
  const target = store.nodes.find(item => item.id === props.id)
  if (!target || !versions.value.includes(version)) return
  switchNodeResult(store, target, version)
  persistNodeResult?.()
}
</script>

<template>
  <button v-if="versions.length" ref="trigger" type="button" class="history-trigger nodrag nopan"
    :class="kind" title="节点历史" aria-label="节点历史" aria-haspopup="dialog"
    :popovertarget="panelId" :aria-expanded="open"
    @keydown.esc.stop="panel?.hidePopover()" @pointerdown.stop @mousedown.stop @dblclick.stop @click.stop.prevent="panel?.togglePopover()">
    <History :size="17" />
  </button>
  <Teleport to="body">
    <section v-if="versions.length" :id="panelId" ref="panel" popover="auto" role="dialog"
      class="result-history nodrag nopan nowheel" aria-label="节点历史"
      @beforetoggle="open = $event.newState === 'open'"
      @keydown.stop @wheel.stop @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop>
      <template v-if="open">
        <header>节点历史<span>{{ versions.length }}/10</span></header>
        <div class="versions">
          <button v-for="(version, index) in versions" :key="index" type="button"
            :aria-pressed="sameResult(current, version.output)" :disabled="busy"
            @click="restore(version)">
            <PrivateCanvasImage v-if="kind === 'image' && privateCanvasImagePath(version.output.url, getTenantId())"
              :src="version.output.url" thumbnail alt="" />
            <img v-else-if="kind === 'image'" :src="version.output.url" alt="" />
            <img v-else-if="posters[index]" :key="posters[index]" :src="posters[index]" alt=""
              @error="failedPosters.add($event.target.getAttribute('src'))" />
            <video v-else-if="kind === 'video' && !failedVideos.has(version.output.url)"
              :src="toSameOriginUrl(version.output.url)" muted playsinline preload="metadata" aria-hidden="true"
              @loadeddata="$event.target.currentTime = 0.1" @error="failedVideos.add(version.output.url)"></video>
            <component v-else :is="kind === 'text' ? FileText : kind === 'video' ? Film : Music2" :size="17" />
            <span>
              <strong v-if="kind === 'text'">{{ version.output.content }}</strong>
              {{ version.createdAt ? formatTime.format(version.createdAt) : '原有结果' }}
            </span>
            <small v-if="sameResult(current, version.output)">当前</small>
            <small v-else>切换</small>
          </button>
        </div>
        <footer v-if="busy">任务完成后可切换版本</footer>
      </template>
    </section>
  </Teleport>
</template>

<style scoped>
.history-trigger {
  position: absolute;
  z-index: 23;
  top: 10px;
  right: 10px;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  background: var(--canvas-bg-elevated);
  color: var(--canvas-text-primary);
  border: 1px solid var(--canvas-border-default);
  border-radius: 8px;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
}
.history-trigger.video { right: 100px; top: 12px; width: 36px; height: 36px; }
.node-wrapper:hover .history-trigger,
.text-node-card-wrapper:hover .history-trigger,
.history-trigger:focus-visible {
  opacity: 1;
  pointer-events: auto;
}
.result-history {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 7px;
  width: min(250px, calc(100vw - 16px));
  background: var(--canvas-bg-elevated);
  color: var(--canvas-text-primary);
  border: 1px solid var(--canvas-border-default);
  border-radius: 12px;
  box-shadow: 0 6px 24px #0002;
  font: 13px/1.45 system-ui, sans-serif;
}
header, footer {
  display: flex;
  justify-content: space-between;
  padding: 2px 6px 6px;
  color: var(--canvas-text-secondary);
  font-size: 12px;
}
.versions {
  max-height: min(400px, calc(100dvh - 88px));
  overflow-y: auto;
  overscroll-behavior: contain;
}
.versions button {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 5px 6px;
  border-radius: 7px;
  color: inherit;
  cursor: pointer;
  text-align: left;
}
.versions button:hover:enabled, .versions button[aria-pressed="true"] {
  background: var(--canvas-bg-tertiary);
}
.versions button:disabled { opacity: .6; cursor: default; }
.versions button:focus-visible, .history-trigger:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.versions img, .versions video { width: 30px; height: 30px; object-fit: cover; border-radius: 5px; }
.versions svg { justify-self: center; }
.versions strong {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-weight: 500;
}
.versions small { font-size: 12px; color: var(--canvas-text-secondary); }
.versions [aria-pressed="true"] small { color: var(--canvas-text-primary); font-weight: 600; }
</style>
