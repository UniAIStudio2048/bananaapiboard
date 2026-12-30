<script setup>
import AddToAgentButton from '../AddToAgentButton.vue'
import { t as translateUi } from '@/i18n'

import { computed, inject, onUnmounted, ref, watch } from 'vue'
import { Handle, Position } from '@vue-flow/core'
import { Camera, Maximize2 } from '@lucide/vue'
import { useI18n } from '@/i18n'
import { useCanvasStore } from '@/stores/canvas'
import DirectorStudioShell from '@/components/canvas/director/DirectorStudioShell.vue'
import { appendDirectorSnapshotHistory } from '@/utils/directorStudioState.js'
import { persistDirectorStudioImageSource, isDirectorDataImageUrl } from '@/utils/directorStudioMedia.js'
import {
  buildDirectorStudioPrompt,
  dedupeDirectorReferenceUrls
} from '@/utils/directorStudioPrompt.js'
import {
  resolveDirectorAspectRatio,
  resolveDirectorAiRequestAspectRatio
} from '@/utils/directorStudioSceneExport.js'

const props = defineProps({
  id: { type: String, required: true },
  data: { type: Object, default: () => ({}) },
  selected: { type: Boolean, default: false }
})

const readonlyPreview = inject('canvasReadonlyPreview', false)
const canvasFullscreenOverlayControls = inject('canvasFullscreenOverlayControls', null)
const canvasStore = useCanvasStore()
const { t } = useI18n()

const directorStudioOpen = ref(false)
const selectedItemId = ref(null)
const addingSnapshotToCanvas = ref(false)
const canvasFullscreenOverlayId = `director-studio-${props.id}`

const DIRECTOR_REFERENCE_COLOR_PALETTE = [
  '#60a5fa',
  '#f472b6',
  '#38bdf8',
  '#f59e0b',
  '#a78bfa',
  '#22c55e',
  '#fb7185',
  '#14b8a6'
]
const DIRECTOR_IMAGE_NODE_TYPES = new Set(['image', 'image-input', 'image-gen', 'text-to-image', 'image-to-image', 'grid-preview'])

const openLabel = computed(() => translateWithFallback('directorStudio.nodeCard.enter', translateUi('directorStudio.nodeCard.enter')))
const snapshotLabel = computed(() => translateWithFallback('directorStudio.addToCanvas', translateUi('directorStudio.addToCanvas')))
const title = computed(() => props.data.title || translateWithFallback('directorStudio.title', translateUi('canvas.nodeConfig.directorStudio.label')))
const kickerLabel = computed(() => translateWithFallback('directorStudio.title', translateUi('canvas.nodeConfig.directorStudio.label')))
const statusLabel = computed(() => {
  const status = props.data.status || 'idle'
  return translateWithFallback(`directorStudio.statusValues.${status}`, status)
})
const items = computed(() => Array.isArray(props.data.items) ? props.data.items : [])
const canvasImageAssets = computed(() => readonlyPreview ? [] : collectDirectorStudioCanvasImageAssets(canvasStore.nodes))
const imageAssets = computed(() => mergeDirectorStudioAssetLists([
  props.data.imageAssets,
  canvasImageAssets.value
]))
const panoramaAssets = computed(() => mergeDirectorStudioAssetLists([
  props.data.panoramaAssets,
  canvasImageAssets.value
]))
const referenceImages = computed(() => {
  if (readonlyPreview) {
    return mergeDirectorStudioReferenceImages(props.id, props.data, [], [])
  }
  return mergeDirectorStudioReferenceImages(props.id, props.data, canvasStore.nodes, canvasStore.edges)
})
const snapshotUrl = computed(() => props.data.snapshotUrl || null)

function translateWithFallback(key, fallback) {
  const value = t(key)
  return value === key ? fallback : value
}

function openDirectorStudio(event) {
  event?.stopPropagation()
  if (readonlyPreview) return
  directorStudioOpen.value = true
}

function closeDirectorStudio() {
  directorStudioOpen.value = false
}

function setCanvasFullscreenOverlayActive(active) {
  canvasFullscreenOverlayControls?.setActive?.(canvasFullscreenOverlayId, Boolean(active))
}

watch(directorStudioOpen, isOpen => {
  setCanvasFullscreenOverlayActive(isOpen)
}, { immediate: true })

onUnmounted(() => {
  setCanvasFullscreenOverlayActive(false)
})

function handleDirectorItemsChange(nextItems) {
  if (readonlyPreview) return
  canvasStore.updateNodeData(props.id, { items: nextItems })
}

function handleDirectorNodeDataChange(patch) {
  if (readonlyPreview || !patch || typeof patch !== 'object' || Array.isArray(patch)) return
  canvasStore.updateNodeData(props.id, patch)
}

async function handleAddSnapshotToCanvas(payloadOrEvent) {
  const isEvent = payloadOrEvent && typeof payloadOrEvent.stopPropagation === 'function'
  if (isEvent) payloadOrEvent.stopPropagation()
  if (addingSnapshotToCanvas.value) return
  const payloadUrl = typeof payloadOrEvent === 'string'
    ? payloadOrEvent
    : !isEvent && typeof payloadOrEvent?.snapshotUrl === 'string'
      ? payloadOrEvent.snapshotUrl
      : null
  const nextSnapshotUrl = payloadUrl || snapshotUrl.value
  if (!nextSnapshotUrl || readonlyPreview) return

  addingSnapshotToCanvas.value = true
  try {
    const persistentSnapshotUrl = await persistDirectorStudioImageSource(nextSnapshotUrl)
    if (!persistentSnapshotUrl) return

    const currentNode = canvasStore.nodes.find(node => node.id === props.id)
    const currentPosition = currentNode?.position || { x: 0, y: 0 }
    const sourceNodeId = `node_${Date.now()}_source_${Math.random().toString(36).slice(2, 11)}`
    const generationNodeId = `node_${Date.now()}_generation_${Math.random().toString(36).slice(2, 11)}`
    const aspectRatio = resolveDirectorAspectRatio(props.data)
    const aiAspectRatio = resolveDirectorAiRequestAspectRatio(props.data)
    const linkedReferenceUrls = dedupeDirectorReferenceUrls(
      referenceImages.value.map(item => item?.url)
    ).filter(url => url !== persistentSnapshotUrl)
    const generationReferenceImages = [persistentSnapshotUrl, ...linkedReferenceUrls]
    const referenceSourcePlans = linkedReferenceUrls.map((url, index) => {
      const existingNode = findDirectorReferenceSourceNode(url, canvasStore.nodes, new Set([props.id]))
      if (existingNode) {
        return {
          url,
          nodeId: existingNode.id,
          create: false,
          index
        }
      }
      return {
        url,
        nodeId: `node_${Date.now()}_reference_${Math.random().toString(36).slice(2, 11)}`,
        create: true,
        index
      }
    })
    const prompt = buildDirectorStudioPrompt({
      ...props.data,
      mode: props.data.mode,
      backgroundImageUrl: props.data.backgroundImageUrl || props.data.backgroundPanoramaUrl || null,
      items: items.value,
      referenceImages: referenceImages.value,
      basePrompt: props.data.basePrompt || '',
      referenceTokenStartIndex: 2,
      referenceTokenPrefix: '图'
    })
    const savedTriggerNodeId = canvasStore.triggerNodeId

    try {
      canvasStore.triggerNodeId = null
      canvasStore.addNode({
        id: sourceNodeId,
        type: 'image-input',
        position: {
          x: currentPosition.x + 500,
          y: currentPosition.y
        },
        data: {
          title: translateUi('directorStudio.nodeCard.snapshotAlt'),
          nodeRole: 'source',
          sourceImages: [persistentSnapshotUrl],
          imageUrl: persistentSnapshotUrl,
          aspectRatio,
          status: 'success'
        }
      })
      referenceSourcePlans.forEach(reference => {
        if (!reference.create) return
        canvasStore.addNode({
          id: reference.nodeId,
          type: 'image-input',
          position: {
            x: currentPosition.x + 500,
            y: currentPosition.y + 360 + reference.index * 260
          },
          data: {
            get title() { return translateUi('uiMessages.m681058ba1800', { value1: (reference.index + 1) }) },
            nodeRole: 'source',
            sourceImages: [reference.url],
            imageUrl: reference.url,
            aspectRatio,
            status: 'success'
          }
        })
      })
      canvasStore.addNode({
        id: generationNodeId,
        type: 'image-to-image',
        position: {
          x: currentPosition.x + 960,
          y: currentPosition.y
        },
        data: {
          title: translateUi('directorStudio.generationNodeName'),
          prompt,
          userPrompt: prompt,
          referenceImages: generationReferenceImages,
          sourceImages: generationReferenceImages,
          aspectRatio: aspectRatio,
          aspectRatioMode: aspectRatio,
          requestAspectRatio: aiAspectRatio,
          status: 'idle'
        }
      })
    } finally {
      canvasStore.triggerNodeId = savedTriggerNodeId
    }

    canvasStore.addEdge({
      source: sourceNodeId,
      sourceHandle: 'output',
      target: generationNodeId,
      targetHandle: 'input'
    })
    const connectedReferenceNodeIds = new Set([sourceNodeId])
    referenceSourcePlans.forEach(reference => {
      if (!reference.nodeId || connectedReferenceNodeIds.has(reference.nodeId)) return
      connectedReferenceNodeIds.add(reference.nodeId)
      canvasStore.addEdge({
        source: reference.nodeId,
        sourceHandle: 'output',
        target: generationNodeId,
        targetHandle: 'input'
      })
    })
    canvasStore.selectNode(generationNodeId)

    if (isDirectorDataImageUrl(nextSnapshotUrl) && persistentSnapshotUrl !== nextSnapshotUrl) {
      canvasStore.updateNodeData(props.id, {
        snapshotUrl: persistentSnapshotUrl,
        snapshotHistory: appendDirectorSnapshotHistory(props.data.snapshotHistory, persistentSnapshotUrl),
        sourceImages: [persistentSnapshotUrl],
        output: { url: persistentSnapshotUrl, urls: [persistentSnapshotUrl] },
        status: 'success'
      })
    }

    directorStudioOpen.value = false
  } catch (error) {
    canvasStore.updateNodeData(props.id, {
      status: 'error',
      errorMessage: error?.message || translateUi('uiMessages.mb974db5a91b3')
    })
  } finally {
    addingSnapshotToCanvas.value = false
  }
}

function getDirectorReferenceColor(index) {
  return DIRECTOR_REFERENCE_COLOR_PALETTE[index % DIRECTOR_REFERENCE_COLOR_PALETTE.length] || '#38bdf8'
}

function getDirectorImageUrl(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function collectDirectorNodeImageUrls(node) {
  const urls = []
  const data = node?.data || {}
  const add = value => {
    const url = getDirectorImageUrl(value)
    if (url) urls.push(url)
  }

  if (Array.isArray(data.sourceImages)) data.sourceImages.forEach(add)
  if (Array.isArray(data.output?.urls)) data.output.urls.forEach(add)
  add(data.output?.url)
  add(data.imageUrl)

  return urls
}

function collectDirectorNodeUpstreamImageUrls(node) {
  const data = node?.data || {}
  if (data.nodeRole === 'source' && Array.isArray(data.sourceImages) && data.sourceImages.length > 0) {
    return data.sourceImages.map(getDirectorImageUrl).filter(Boolean)
  }
  if (Array.isArray(data.output?.urls) && data.output.urls.length > 0) {
    return data.output.urls.map(getDirectorImageUrl).filter(Boolean)
  }
  const outputUrl = getDirectorImageUrl(data.output?.url)
  if (outputUrl) return [outputUrl]
  if (Array.isArray(data.sourceImages) && data.sourceImages.length > 0) {
    return data.sourceImages.map(getDirectorImageUrl).filter(Boolean)
  }
  return []
}

function findDirectorReferenceSourceNode(url, nodes, excludedNodeIds = new Set()) {
  const normalizedUrl = getDirectorImageUrl(url)
  if (!normalizedUrl) return null
  return (Array.isArray(nodes) ? nodes : []).find(node => {
    if (!node || excludedNodeIds.has(node.id) || !DIRECTOR_IMAGE_NODE_TYPES.has(node.type)) return false
    const upstreamUrls = collectDirectorNodeUpstreamImageUrls(node)
    return upstreamUrls.length === 1 && upstreamUrls[0] === normalizedUrl
  }) || null
}

function mergeDirectorStudioReferenceImages(nodeId, data, nodes, edges) {
  const merged = []
  const seen = new Set()

  function add(url, id) {
    const normalizedUrl = getDirectorImageUrl(url)
    if (!normalizedUrl || seen.has(normalizedUrl)) return
    const index = merged.length
    seen.add(normalizedUrl)
    merged.push({
      id: id || `ref-${index + 1}`,
      url: normalizedUrl,
      label: translateUi('uiMessages.m2f7cdebbb4b3', { value1: (index + 1) }),
      color: getDirectorReferenceColor(index)
    })
  }

  const nodeById = new Map(
    (Array.isArray(nodes) ? nodes : [])
      .filter(node => node && typeof node === 'object' && typeof node.id === 'string' && node.id.trim())
      .map(node => [node.id, node])
  )
  ;(Array.isArray(edges) ? edges : [])
    .filter(edge => edge && typeof edge.source === 'string' && edge.source.trim() && edge.target === nodeId)
    .forEach((edge, edgeIndex) => {
      const source = nodeById.get(edge.source)
      const sourceData = source?.data || {}

      if (Array.isArray(sourceData.sourceImages)) {
        sourceData.sourceImages.forEach((url, urlIndex) => add(url, `upstream-${edgeIndex}-source-${urlIndex}`))
      }
      if (Array.isArray(sourceData.output?.urls)) {
        sourceData.output.urls.forEach((url, urlIndex) => add(url, `upstream-${edgeIndex}-output-${urlIndex}`))
      }
      add(sourceData.output?.url, `upstream-${edgeIndex}-output`)
      add(sourceData.imageUrl, `upstream-${edgeIndex}-image`)
    })

  if (Array.isArray(data?.referenceImages)) {
    data.referenceImages.forEach((entry, index) => {
      if (typeof entry === 'string') {
        add(entry, `reference-${index}`)
      } else if (entry && typeof entry === 'object') {
        add(entry?.url, entry?.id || `reference-${index}`)
      }
    })
  }

  if (Array.isArray(data?.items)) {
    data.items.forEach((item, index) => {
      if (!item || typeof item !== 'object') return
      add(item.refImageUrl, item.id || `item-${index}`)
    })
  }

  return merged
}

function mergeDirectorStudioAssetLists(lists) {
  const merged = []
  const seen = new Set()

  ;(Array.isArray(lists) ? lists : []).forEach(list => {
    ;(Array.isArray(list) ? list : []).forEach((entry, index) => {
      const source = entry && typeof entry === 'object' ? entry : { url: entry }
      const url = typeof source.url === 'string' && source.url.trim()
        ? source.url.trim()
        : typeof source.imageUrl === 'string' && source.imageUrl.trim()
          ? source.imageUrl.trim()
          : ''
      if (!url || seen.has(url)) return
      seen.add(url)
      merged.push({
        id: source.id || `asset-${merged.length + 1}-${index}`,
        url,
        label: source.label || source.title || source.name || translateUi('uiMessages.m6af55e777c95', { value1: (merged.length + 1) }),
        color: source.color || '#38bdf8'
      })
    })
  })

  return merged
}

function collectDirectorStudioCanvasImageAssets(nodes) {
  const assets = []
  const seen = new Set()

  function add(url, label, id, color = '#38bdf8') {
    const normalizedUrl = getDirectorImageUrl(url)
    if (!normalizedUrl || seen.has(normalizedUrl)) return
    seen.add(normalizedUrl)
    assets.push({
      id: id || `canvas-image-${assets.length + 1}`,
      url: normalizedUrl,
      label: label || translateUi('uiMessages.m1e411f366ca0', { value1: (assets.length + 1) }),
      color
    })
  }

  ;(Array.isArray(nodes) ? nodes : []).forEach((node, index) => {
    if (!node || !DIRECTOR_IMAGE_NODE_TYPES.has(node.type)) return
    const data = node.data || {}
    const label = data.title || data.label || translateUi('uiMessages.m1e411f366ca0', { value1: (index + 1) })

    if (Array.isArray(data.sourceImages)) {
      data.sourceImages.forEach((url, urlIndex) => add(url, label, `${node.id}-source-${urlIndex}`, '#38bdf8'))
    }
    if (Array.isArray(data.output?.urls)) {
      data.output.urls.forEach((url, urlIndex) => add(url, label, `${node.id}-output-${urlIndex}`, '#a78bfa'))
    }
    add(data.output?.url, label, `${node.id}-output`, '#a78bfa')
    add(data.imageUrl, label, `${node.id}-image`, '#f59e0b')
    add(data.thumbnailUrl, label, `${node.id}-thumb`, '#22c55e')
  })

  return assets
}
</script>

<template>
  <div
    class="director-studio-node"
    :class="{ selected }"
    @dblclick.stop="openDirectorStudio"
  >
    <Handle
      type="target"
      :position="Position.Left"
      id="input"
      class="director-handle director-handle-input"
    />
    <Handle
      type="source"
      :position="Position.Right"
      id="output"
      class="director-handle director-handle-output"
    />

    <div class="director-header">
      <div class="director-title-block">
        <span class="director-kicker">{{ kickerLabel }}</span>
        <h3>{{ $frameTango && title === '3D导演台' ? kickerLabel : title }}</h3>
      </div>
      <span class="director-status">{{ statusLabel }}</span>
    </div>

    <button
      type="button"
      class="director-preview nodrag nopan"
      @click.stop="openDirectorStudio"
      :disabled="readonlyPreview"
    >
      <img v-if="snapshotUrl" :src="snapshotUrl" alt="" class="director-preview-image">
      <span v-else class="director-preview-empty">
        <Maximize2 :size="22" stroke-width="1.8" />
        {{ openLabel }}
      </span>
    </button>

    <div class="director-actions nodrag nopan">
      <AddToAgentButton v-if="selected && !readonlyPreview && !data.readonly" compact :node-id="id" type="image" :url="snapshotUrl" />
      <button type="button" class="director-action primary nodrag nopan" @click.stop="openDirectorStudio">
        <Maximize2 :size="15" stroke-width="2" />
        <span>{{ openLabel }}</span>
      </button>
      <button
        type="button"
        class="director-action nodrag nopan"
        :disabled="!snapshotUrl || readonlyPreview || addingSnapshotToCanvas"
        @click.stop="handleAddSnapshotToCanvas"
      >
        <Camera :size="15" stroke-width="2" />
        <span>{{ snapshotLabel }}</span>
      </button>
    </div>

    <Teleport to="body">
      <DirectorStudioShell
        v-if="directorStudioOpen"
        :source-node-id="id"
        :data="props.data"
        :reference-images="referenceImages"
        :image-assets="imageAssets"
        :panorama-assets="panoramaAssets"
        :selected-item-id="selectedItemId"
        @update:selected-item-id="selectedItemId = $event"
        @items-change="handleDirectorItemsChange"
        @update-node-data="handleDirectorNodeDataChange"
        @add-snapshot-to-canvas="handleAddSnapshotToCanvas"
        @close="closeDirectorStudio"
      />
    </Teleport>
  </div>
</template>

<style scoped>
.director-studio-node {
  position: relative;
  width: 440px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  background: #18181b;
  color: #f4f4f5;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.22);
  overflow: visible;
  cursor: grab;
  contain: layout style;
}

.director-studio-node.selected {
  border-color: rgba(96, 165, 250, 0.75);
  box-shadow: 0 0 0 1px rgba(96, 165, 250, 0.28), 0 14px 36px rgba(0, 0, 0, 0.28);
}

.director-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 16px 12px;
}

.director-title-block {
  min-width: 0;
}

.director-kicker {
  display: block;
  margin-bottom: 4px;
  color: #a1a1aa;
  font-size: 11px;
  line-height: 1;
  letter-spacing: 0;
  text-transform: uppercase;
}

.director-title-block h3 {
  margin: 0;
  color: #fafafa;
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.director-status {
  flex: none;
  max-width: 112px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #d4d4d8;
  font-size: 11px;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.director-preview {
  display: block;
  width: calc(100% - 32px);
  height: 236px;
  margin: 0 16px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 8px;
  background: #0f0f12;
  color: #d4d4d8;
  overflow: hidden;
  cursor: pointer;
}

.director-preview:disabled {
  cursor: default;
}

.director-preview-image {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.director-preview-empty {
  display: flex;
  height: 100%;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: #a1a1aa;
  font-size: 14px;
}

.director-actions {
  display: flex;
  gap: 8px;
  padding: 12px 16px 16px;
}

.director-action {
  display: inline-flex;
  min-width: 0;
  height: 34px;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  color: #e4e4e7;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.director-action:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
}

.director-action.primary {
  border-color: rgba(96, 165, 250, 0.32);
  background: rgba(59, 130, 246, 0.18);
  color: #dbeafe;
}

.director-action:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.director-handle {
  width: 14px;
  height: 14px;
  border: 2px solid #18181b;
  background: #60a5fa;
}

.director-handle-input {
  left: -7px;
}

.director-handle-output {
  right: -7px;
}

:root.canvas-theme-light .director-studio-node {
  border-color: rgba(24, 24, 27, 0.12);
  background: #ffffff;
  color: #18181b;
  box-shadow: 0 10px 30px rgba(24, 24, 27, 0.12);
}

:root.canvas-theme-light .director-title-block h3 {
  color: #18181b;
}

:root.canvas-theme-light .director-preview {
  border-color: rgba(24, 24, 27, 0.12);
  background: #f4f4f5;
}

:root.canvas-theme-light .director-status,
:root.canvas-theme-light .director-action {
  background: rgba(24, 24, 27, 0.06);
  color: #3f3f46;
}
</style>
