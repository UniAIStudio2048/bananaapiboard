<script setup>
import AddToAgentButton from '../AddToAgentButton.vue'
import { t as translateUi } from '@/i18n'

/**
 * PreviewNode.vue - 预览输出节点
 */
import { computed, onMounted, nextTick } from 'vue'
import { Handle, Position, useVueFlow } from '@vue-flow/core'
import { useCanvasStore } from '@/stores/canvas'
import { getTenantHeaders } from '@/config/tenant'
import { getCanvasNodeDownloadName } from '@/utils/canvasDirectory'

const props = defineProps({
  id: String,
  data: Object,
  selected: Boolean
})

const canvasStore = useCanvasStore()
const { updateNodeInternals } = useVueFlow()

onMounted(() => {
  nextTick(() => {
    updateNodeInternals(props.id)
  })
})

// 节点样式类
const nodeClass = computed(() => ({
  'canvas-node': true,
  'selected': props.selected
}))

// 继承的数据
const inheritedData = computed(() => props.data.inheritedData)
const contentType = computed(() => inheritedData.value?.type || 'none')

// 是否为9宫格模式
const isGridMode = computed(() => props.data.gridMode === true || props.id.includes('grid-preview'))

// 网格显示的图片列表
const gridImages = computed(() => {
  if (!isGridMode.value || contentType.value !== 'image') return []
  return inheritedData.value?.urls || []
})

// 打开右键菜单
function handleContextMenu(event) {
  event.preventDefault()
  canvasStore.openContextMenu(
    { x: event.clientX, y: event.clientY },
    { id: props.id, type: 'preview-output', position: { x: 0, y: 0 }, data: props.data }
  )
}

// 将 dataUrl 转换为 Blob 对象
function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',')
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/png'
  const base64 = parts[1]
  const byteCharacters = atob(base64)
  const byteNumbers = new Array(byteCharacters.length)
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i)
  }
  const byteArray = new Uint8Array(byteNumbers)
  return new Blob([byteArray], { type: mime })
}

// 走 startStreamDownload：浏览器原生下载栏（带进度），点击立即响应
async function download() {
  let mediaUrl = ''
  let fileName = ''
  
  if (contentType.value === 'image' && inheritedData.value?.urls?.length) {
    mediaUrl = inheritedData.value.urls[0]
    fileName = getCanvasNodeDownloadName({ type: 'preview-output', data: props.data }, 'png')
  } else if (contentType.value === 'video' && inheritedData.value?.url) {
    mediaUrl = inheritedData.value.url
    fileName = getCanvasNodeDownloadName({ type: 'preview-output', data: props.data }, 'mp4')
  }
  
  if (!mediaUrl) return
  
  try {
    // dataUrl 直接在前端转换下载
    if (mediaUrl.startsWith('data:')) {
      console.log('[PreviewNode] dataUrl 格式，使用前端直接下载')
      const blob = dataUrlToBlob(mediaUrl)
      const blobUrl = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(blobUrl)
      return
    }
    
    // 走流式下载，触发浏览器原生下载栏（带进度），点击即响应
    const { startStreamDownload } = await import('@/api/client')
    startStreamDownload(mediaUrl, fileName)
    console.log('[PreviewNode] 已开始下载:', fileName)
  } catch (error) {
    console.error('[PreviewNode] 下载失败:', error)
  }
}

// 全屏预览
function fullscreen() {
  alert(translateUi('uiMessages.m7d8419427771'))
}
</script>

<template>
  <div :class="nodeClass" @contextmenu="handleContextMenu">
    <!-- 节点头部 -->
    <div class="canvas-node-header">
      <div class="canvas-node-title">
        <span class="icon">{{ isGridMode ? '⊞' : '◉' }}</span>
        {{ data.title || (isGridMode ? translateUi('uiMessages.m24ddde14ada1') : translateUi('canvas.nodeConfig.previewOutput.label')) }}
      </div>
      <div v-if="!props.data?.readonly" class="canvas-node-actions">
        <AddToAgentButton v-if="selected" compact :node-id="id" :type="contentType" :text="inheritedData?.content" :url="inheritedData?.urls?.[0] || inheritedData?.url" />
        <button class="canvas-node-action-btn" :title="translateUi('common.download')" @click="download">↓</button>
        <button class="canvas-node-action-btn" :title="translateUi('canvas.textNode.fullscreen')" @click="fullscreen">⤢</button>
      </div>
    </div>
    
    <!-- 节点内容 -->
    <div class="canvas-node-content">
      <div class="canvas-node-preview">
        <!-- 9宫格图片预览 -->
        <div v-if="isGridMode && gridImages.length > 0" class="preview-grid">
          <div 
            v-for="(url, index) in gridImages.slice(0, 9)" 
            :key="index" 
            class="grid-item"
          >
            <img :src="url" :alt="translateUi('uiMessages.m5c3577f41309', { value1: (index + 1) })" />
          </div>
        </div>
        
        <!-- 文本预览 -->
        <div v-else-if="contentType === 'text'" class="preview-text">
          {{ inheritedData?.content || translateUi('uiMessages.m77064131fb20') }}
        </div>
        
        <!-- 图片预览 -->
        <img 
          v-else-if="contentType === 'image' && inheritedData?.urls?.length" 
          :src="inheritedData.urls[0]" 
          :alt="translateUi('uiMessages.m13d61fea9f17')"
        />
        
        <!-- 视频预览 -->
        <video 
          v-else-if="contentType === 'video' && inheritedData?.url"
          :src="inheritedData.url"
          controls
          class="preview-video"
        ></video>
        
        <!-- 空状态 -->
        <div v-else class="canvas-node-preview-empty">
          {{ translateUi('uiMessages.me4e44096c8e1') }}
        </div>
      </div>
    </div>
    
    <!-- 输入端口（隐藏但保留给 Vue Flow 用于边渲染） -->
    <Handle
      type="target"
      :position="Position.Left"
      id="input"
      class="node-handle node-handle-hidden"
      :style="{ position: 'absolute', left: '-34px', top: '50%', transform: 'translateY(-50%)' }"
    />
  </div>
</template>

<style scoped>
.preview-text {
  padding: 12px;
  color: var(--canvas-text-primary);
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 200px;
  overflow-y: auto;
}

.canvas-node-preview img {
  max-width: 100%;
  max-height: 250px;
  object-fit: contain;
  border-radius: var(--canvas-radius-sm);
}

.preview-video {
  max-width: 100%;
  max-height: 250px;
  border-radius: var(--canvas-radius-sm);
}

/* 9宫格布局样式 */
.preview-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 8px;
  max-width: 400px;
}

.grid-item {
  aspect-ratio: 16/9;
  overflow: hidden;
  border-radius: 4px;
  background: var(--canvas-bg-secondary, #f5f5f5);
}

.grid-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

/* 端口样式 - 位置与+按钮对齐（但视觉隐藏） */
.node-handle {
  width: 1px;
  height: 1px;
  background: transparent;
  border: none;
  opacity: 0;
  pointer-events: none;
}

.node-handle-hidden {
  opacity: 0 !important;
  pointer-events: none;
}

/* 调整 Handle 位置与 + 按钮中心对齐 */
:deep(.vue-flow__handle.target) {
  left: -34px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
}
</style>
