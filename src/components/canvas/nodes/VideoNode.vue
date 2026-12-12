<script setup>
import { formatResolution } from '@/utils/mediaNaturalSize.js'
import { t as translateUi, currentLanguage as uiLanguage } from '@/i18n'

import BreakdownReferenceDetails from '../BreakdownReferenceDetails.vue'
import { streamVideo as vStreamVideo } from '@/directives/streamVideo'
import SeedanceReviewButton from '../SeedanceReviewButton.vue'
import VideoUpscaleButton from '../VideoUpscaleButton.vue'
defineOptions({
  inheritAttrs: false
})
/**
 * VideoNode.vue - 视频节点（统一设计）
 * 
 * 设计规范：
 * - 主体区域：空状态显示快捷操作，有输出显示视频预览
 * - 左侧(+)：可选参考图片输入（支持多图，如首帧/尾帧）
 * - 右侧(+)：输出连接
 * - 底部配置面板：选中时显示，包含提示词输入和生成参数
 */
import { ref, computed, inject, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { Upload, Film, PanelsTopLeft, PersonStanding, ChevronRight, Scissors, X, Crop, ArrowUp, Loader2, ArrowLeftRight, Library } from '@lucide/vue'
import { Handle, Position, useVueFlow } from '@vue-flow/core'
import { useCanvasStore, useUploadManager } from '@/stores/canvas'
import { useModelStatsStore } from '@/stores/canvas/modelStatsStore'
import { useTeamStore } from '@/stores/team'
import { formatPoints } from '@/utils/format'
import { formatVideoNodePoints } from '@/utils/canvasVideoPointsDisplay'
import { applyNodeRateToPoints, getUserNodeRate } from '@/utils/userGroupRate'
import { estimateWan3Points, getWan3OutputEstimate, readWan3ReferenceDuration } from '@/utils/wan3Billing'
import { getGrsaiVideoLimits, grsaiModeAcceptsVideo, isGrsaiVideoReference } from '@/utils/grsaiVideo'
import { getTotalUserPoints } from '@/utils/points'
import { config as tenantConfig, getTenantConfigVersion, getTenantHeaders, isModelEnabled, getModelDisplayName, getApiUrl, getAvailableVideoModels, isSoraCharacterLibraryEnabled } from '@/config/tenant'
import { uploadImages, getVideoHdTaskStatus, getVideoTaskStatus } from '@/api/canvas/nodes'
import { saveWorkflow, uploadCanvasMedia, extractVideoFrame, getWorkflowNodesBatch, patchWorkflowNode, postWorkflowOps } from '@/api/canvas/workflow'
import { uploadCanvasDocument } from '@/api/canvas/direct-upload'
import { createDigitalHumanLipsync, createDigitalHumanVideo, getDigitalHumanChannels } from '@/api/canvas/digital-humans'
import { registerTask, subscribeTask, getTasksByNodeId, removeCompletedTask } from '@/stores/canvas/backgroundTaskManager'
import {
  createPendingGenerationSubmission,
  markSubmissionTaskCreated,
  markVideoSubmissionResponseTimedOut,
  removeGenerationSubmission
} from '@/stores/canvas/pendingGenerationSubmissions'
import { useI18n } from '@/i18n'
import { showAlert, showInsufficientPointsDialog, showToast } from '@/composables/useCanvasDialog'
import { getHighQualityCanvasPreviewUrl, getOriginalImageUrl, getVideoPosterUrl, onCanvasImageError, toSameOriginUrl } from '@/utils/canvasThumbnail'
import { requestCanvasVideoPoster } from '@/utils/canvasVideoPosterQueue'
import { isModelReferenceMediaUrl, isPreferredModelMediaUrl, normalizeModelImageUrl, normalizeModelImageUrls } from '@/utils/canvasModelMedia'
import { buildCanvasSubmitFingerprint, createCanvasDuplicateSubmitGuard } from '@/utils/canvasDuplicateSubmitGuard'
import { buildPromptSafetyDialog, isPromptSafetyBlockedError } from '@/utils/promptSafetyError'
import { getTaskMediaUrl } from '@/utils/canvasTaskResult'
import { getCanvasNodeDownloadName } from '@/utils/canvasDirectory'
import { fetchVideoTaskStatus, isVideoHdTask } from '@/utils/videoTaskStatus'
import { applyOrderedMediaReplacements } from '@/utils/videoReferenceOrdering'
import { useImageHoverPreview } from '@/composables/useImageHoverPreview'
import { useNodeVisibility } from '@/composables/useNodeVisibility'
import { isTextareaResizeHandlePointer } from '@/utils/promptTextareaResize'
import { createConfigPanelWheelZoom } from '@/utils/configPanelWheelZoom'
import { handlePromptWheel as handlePromptWheelEvent } from '@/utils/promptWheel'
import { applyPromptEditorTextInput, capturePromptEditorSelection, getActivePromptMentionRange, getMentionPopupPosition, getPromptMediaTagCaretIndex, getPromptEditorSelectionRange, hasPromptEditorOrphanTextNodes, isBrowserRenderableUrl, isPromptEditorSelectionAtMentionBoundary, removePromptEditorOrphanTextNodes, replacePromptEditorMentionText, restorePromptEditorSelection, sanitizePromptEditorText, serializePromptEditorContent, shouldDeferPromptEditorBoundaryBeforeInputForIme, snapPromptEditorCaretOutOfMention } from '@/utils/promptMention'
import {
  bindMediaMention,
  escapePromptMediaMentions,
  findMissingVideoMention,
  getMediaMentionKey,
  normalizeMediaMentionLabel,
  resolveMediaMentionItem,
  syncPromptMediaMentions,
  isPromptMediaReady
} from '@/utils/promptMediaBindings'
import { getElementCenterFlowPosition } from '@/utils/canvasConnectionPosition'
import { watchLeftAddButtonDrag } from '@/utils/canvasLeftAddDrag'
import { getBatchGridPositions } from '@/utils/canvasBatchLayout'
import { findBatchSafetyError } from '@/utils/canvasBatchFailures'
import { persistNodePromptDraft } from '@/utils/canvasPromptDraft'
import { pickConfiguredSubmode, pickInitialSubmode } from '@/utils/videoSubmodeDefaults'
import { getSeedanceQuickAsset, getSeedanceQuickAssetStatus, refreshPendingSeedanceVideoReferences } from '@/utils/seedanceQuickAsset'
import { getAsset as getSeedanceAsset } from '@/api/canvas/volcengine-assets'
import { getSeedanceMediaType, getSeedanceSourceUrl } from '@/utils/seedanceMedia'
import { getAutoReviewMaterials, isAutoReviewConnected } from '@/utils/seedanceAutoReview'
import { updateUserPreferences } from '@/api/client'
import { isSeedanceAssetReusable } from '@/utils/seedanceAssetRecycling'
import { findBlockingCanvasUploads } from '@/utils/canvasUploadGuard'
import {
  applyVideoInputMultiplier,
  formatVideoInputMultiplier,
  resolveBilledReferenceVideoCount,
  resolveVideoInputMultiplier
} from '@/utils/videoInputMultiplier'
import {
  calculateSeedanceResolutionCost,
  getSeedanceResolutionOptions
} from '@/utils/seedanceResolutionPricing'
import { calculateVideoResolutionPrice, resolveVideoResolutionPricing, getEnabledVideoResolutionOptions } from '@/utils/videoResolutionPricing'
import { compressImage, getImageFileDimensions } from '@/utils/imageCompress'
import {
  SEEDANCE_MAX_AUDIOS,
  SEEDANCE_MAX_IMAGES,
  SEEDANCE_MAX_IMAGE_PIXELS,
  SEEDANCE_MAX_VIDEOS,
  readLocalVideoMetadata,
  validatePreparedSeedanceImage,
  validateSeedanceVideoMetadata,
  validateSeedanceModeInputs
} from '@/utils/seedanceMediaValidation'
import {
  isSeedance25Model,
  isFly4kSeedanceModel,
  getSeedance25ModeConstraints,
  resolveSeedance2Limits,
  validateSeedance25ModePrompt,
  validateSeedanceReferenceCounts
} from '@/utils/seedance2Limits'
import { getApiErrorMessage } from '@/utils/apiErrorMessage'
import {
  getVideoGenerationProgressText,
  shouldShowVideoGenerationTimeoutHint
} from '@/utils/videoGenerationProgress'
import {
  getWanModesForConfig,
  getWanDurationOptions,
  isSeedanceSd2VideoModel,
  isWanVideoModel,
  ROUTERBEE_WAN3_MODES,
  resolveVideoRequestModel,
  WAN3_MODES,
  WAN_MODES
} from '@/utils/videoGenerationMode'
import VideoToolModal from '@/components/canvas/VideoToolModal.vue'
import FullVideoEditor from '@/components/canvas/FullVideoEditor.vue'
import VideoAnalysisDialog from '@/components/canvas/VideoAnalysisDialog.vue'
import { analyzeVideoNode } from '@/api/canvas/video-analysis'
import { createSubtitleEraseTask, cropVideoFrame, exportVideoTimeline, getSubtitleEraseConfig, getSubtitleEraseTask, separateVideoAudio } from '@/api/canvas/video-tools'
import { smartDownload } from '@/api/client'
import VideoClipEditor from '@/components/canvas/VideoClipEditor.vue'
import VideoSegmentClipBar from '@/components/canvas/VideoSegmentClipBar.vue'
import VideoFrameCropOverlay from '@/components/canvas/VideoFrameCropOverlay.vue'
import VideoPlaybackControls from '@/components/canvas/VideoPlaybackControls.vue'
import VideoReplacementPicker from '@/components/canvas/VideoReplacementPicker.vue'
import CanvasNodeImage from '@/components/canvas/CanvasNodeImage.vue'
import KeyframeEditor from '@/components/canvas/KeyframeEditor.vue'
import { formatVideoNodeAsyncErrorMessage, formatVideoNodeErrorMessage, isSeedanceVideoModel, isVideoNodeNetworkError } from './video-error-message.js'
import { resolveExternalMediaErrorMessage } from '@/utils/externalMediaError'
import PromptMentionPopup from '../PromptMentionPopup.vue'
import PromptMediaTag from '../PromptMediaTag.vue'
import PromptTranslateButton from '../PromptTranslateButton.vue'
import VideoParametersDropdown from '../VideoParametersDropdown.vue'

const { t, currentLanguage } = useI18n()
const teamStore = useTeamStore()

const props = defineProps({
  id: String,
  data: Object,
  selected: Boolean
})

const emit = defineEmits(['updateNodeInternals'])

const videoNodeRootRef = ref(null)
const { isVisible: isNodeVisible } = useNodeVisibility(videoNodeRootRef)

const canvasStore = useCanvasStore()
const openReferencePicker = inject('openReferencePicker', () => {})
const uploadManager = useUploadManager()
const userInfo = inject('userInfo')
const isCanvasViewportMoving = inject('isCanvasViewportMoving', ref(false))
const canvasStableZoom = inject('canvasStableZoom', null)
const canvasPromptInputScale = inject('canvasPromptInputScale', computed(() => ({ enabled: false, style: {} })))
const isPromptInputFixedScale = computed(() => !!canvasPromptInputScale.value?.enabled)
const promptInputFixedScaleStyle = computed(() => canvasPromptInputScale.value?.style || {})
const { onHoverStart, onVideoHoverStart, onAudioHoverStart, onHoverEnd } = useImageHoverPreview()

// Vue Flow 实例 - 用于在节点尺寸变化时更新连线
const { updateNodeInternals, setViewport, getViewport, getSelectedNodes } = useVueFlow()

// 是否单独选中（多选时不显示底部配置面板）
// 以 store 主选节点和多选列表为准，避免 Vue Flow 瞬时状态切换卸载面板
const isSoloSelected = computed(() => {
  const isSelected = canvasStore.selectedNodeId === props.id
  const isMultiSelect = canvasStore.selectedNodeIds.length > 1
  return isSelected && !isMultiSelect
})

watch(isSoloSelected, (val) => {
  if (!val) {
    showMentionPopup.value = false
    isConfigPanelExpanded.value = false
  }
})

// Force immediate UI update when selected prop changes
watch(() => props.selected, (val) => {
  if (val) {
    // When node gets selected, ensure store is synced and force update
    if (canvasStore.selectedNodeId !== props.id) {
      canvasStore.selectNode(props.id)
    }
    nextTick(() => {
      updateNodeInternals(props.id)
    })
  }
}, { immediate: true })

// 标签编辑状态
const isEditingLabel = ref(false)
const labelInputRef = ref(null)
const localLabel = ref(props.data.label || 'Video')

// 本地状态
const isGenerating = ref(false)
const errorMessage = ref('')
const duplicateSubmitGuard = createCanvasDuplicateSubmitGuard()

function getDisplayErrorMessage(msg) {
  const message = msg || errorMessage.value || translateUi('canvas.audioNode.generateFailed')
  if (props.data?._preserveRawVideoError) {
    return typeof message === 'string' && message.trim() ? message.trim() : translateUi('imageGen.failed')
  }
  return formatVideoNodeErrorMessage(message, { model: props.data?.model || selectedModel.value })
}

function getTaskVideoModel(task = {}) {
  return task?.metadata?.model ||
    task?.model ||
    task?.modelName ||
    task?.model_name ||
    task?.result?.model ||
    task?.result?.modelName ||
    task?.result?.model_name ||
    props.data?.model ||
    selectedModel.value
}

function buildAsyncVideoErrorData(message, model) {
  const preserveRaw = isSeedanceVideoModel(model)
  return {
    error: formatVideoNodeAsyncErrorMessage(message, model),
    _preserveRawVideoError: preserveRaw
  }
}

function isTransientVideoSubmissionError(error) {
  return !!error?.isVideoSubmissionNetworkError || isVideoNodeNetworkError(error?.message)
}

function requestPendingVideoSubmissionRecovery(submissionId) {
  if (!submissionId || typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('canvas-video-submission-recovery-requested', {
    detail: { submissionId }
  }))
}

function isContentSafetyError(msg) {
  const normalized = getDisplayErrorMessage(msg)
  if (!normalized) return false
  const keywords = ['敏感', '安全', '拦截', '违规', 'sensitive', 'moderation', 'content safety', 'illegal']
  return keywords.some(k => normalized.toLowerCase().includes(k.toLowerCase()))
}

function isTimeoutError(msg) {
  const normalized = getDisplayErrorMessage(msg)
  return normalized.includes('超时') || normalized.includes('timeout')
}

function getErrorHint(msg) {
  const normalized = getDisplayErrorMessage(msg)
  if (normalized.includes('时长超限')) return translateUi('uiMessages.mec91b1e9d32c')
  if (isContentSafetyError(normalized)) return translateUi('uiMessages.mb8705a65f9cb')
  if (isTimeoutError(normalized)) return translateUi('uiMessages.m303c84eb838d')
  return ''
}
const promptText = ref(sanitizePromptEditorText(props.data.prompt || ''))
const promptTextareaRef = ref(null)
const promptSelectionBeforeReferenceClick = ref(null)
const promptEditorRenderKey = ref(0)
const configPanelRef = ref(null)
const isConfigPanelExpanded = ref(false)
const EXPANDED_CONFIG_PANEL_NODE_ZOOM = 1
const { configPanelScale, handleConfigPanelWheel, resetConfigPanelScale } = createConfigPanelWheelZoom()
const interactionMode = inject('interactionMode', ref('comfyui'))
const hasManualPromptTextareaSize = ref(false)
const promptMentionBindings = ref(props.data.promptMentionBindings || {})

// @ 提及弹出相关
const showMentionPopup = ref(false)
const mentionActiveIndex = ref(0)
const mentionPosition = ref({ top: 0, left: 0 })
let mentionStartPos = -1
let mentionEndPos = -1

// 模型下拉框状态
const isModelDropdownOpen = ref(false)

// 📊 模型成功率統計（使用集中式 Store，所有節點共享數據，10 分鐘輪詢）
const modelStatsStore = useModelStatsStore()
modelStatsStore.ensureStarted()
const elapsedTimeNow = ref(Date.now())
let elapsedTimeTimer = null

// 获取指定模型的成功率（代理到 Store，含 VEO 前端聚合回退）
// 小样本保护与 store 内部一致：(success+failed) < 5 时返回 null，让 UI 显示满格 100%
function getModelSuccessRate(modelName) {
  if (!modelName) return null

  // 1. 先嘗試 Store 的標準匹配（精確 → 歸一化 → 包含；含小樣本保護）
  const rate = modelStatsStore.getVideoModelRate(modelName)
  if (rate !== null) return rate

  // 2. VEO 整合入口回退：如果後端未聚合，嘗試在前端聚合子模型
  const modelConfig = models.value?.find(m => m.value === modelName)
  if (modelConfig?.isVeoModel && modelConfig?.veoModes?.length > 0) {
    let totalSuccess = 0
    let totalFailed = 0
    for (const mode of modelConfig.veoModes) {
      const actualModel = mode.actualModel
      if (actualModel) {
        const stat = modelStatsStore.getVideoModelStat(actualModel)
        if (stat) {
          totalSuccess += stat.success || 0
          totalFailed += stat.failed || 0
        }
      }
    }
    const total = totalSuccess + totalFailed
    // 与 store 一致的小样本阈值（5 次），样本不足时不显示具体百分比
    if (total >= 5) return totalSuccess / total
  }

  return null
}

// 计算信号格数 (1-4格)，无数据时默认满格
function getSignalLevel(modelName) {
  const rate = getModelSuccessRate(modelName)
  if (rate === null) return 4      // 当天未使用，默认满格
  if (rate >= 0.95) return 4       // 95%+ → 满格
  if (rate >= 0.80) return 3       // 80-95% → 3格
  if (rate >= 0.60) return 2       // 60-80% → 2格
  if (rate > 0) return 1           // 1-60% → 1格
  return 0                          // 0% → 0格
}

// 获取颜色类名，无数据时默认绿色
function getSignalClass(modelName) {
  const rate = getModelSuccessRate(modelName)
  if (rate === null) return 'excellent'  // 当天未使用，默认绿色
  if (rate >= 0.95) return 'excellent'  // 绿色
  if (rate >= 0.80) return 'good'       // 黄色
  return 'poor'                          // 红色
}

// 格式化百分比，无数据时显示 100%
function formatSuccessRate(modelName) {
  const rate = getModelSuccessRate(modelName)
  if (rate === null) return '100%'
  return `${Math.round(rate * 100)}%`
}

function getModelAvgDurationSeconds(modelName) {
  if (!modelName) return null
  const seconds = modelStatsStore.getVideoModelAvgDurationSeconds(modelName)
  if (seconds !== null) return seconds

  const modelConfig = models.value?.find(m => m.value === modelName)
  if (modelConfig?.isVeoModel && modelConfig?.veoModes?.length > 0) {
    const values = modelConfig.veoModes
      .map(mode => mode.actualModel ? modelStatsStore.getVideoModelAvgDurationSeconds(mode.actualModel) : null)
      .filter(value => value !== null)
    if (values.length > 0) {
      return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
    }
  }

  return null
}

function formatModelAvgDuration(modelName) {
  const seconds = getModelAvgDurationSeconds(modelName)
  return seconds === null ? '' : `${seconds}s`
}

function getProcessingTimingData(data = props.data) {
  return {
    processingStartedAt: data?.processingStartedAt,
    created_at: data?.created_at,
    createdAt: data?.createdAt
  }
}

function processingProgressText(data = props.data) {
  const progress = typeof data?.progress === 'string' ? data.progress.trim() : ''
  if (progress && progress.includes('正在确认任务状态')) return progress
  return getVideoGenerationProgressText(getProcessingTimingData(data), elapsedTimeNow.value)
}

// 生成中卡片展示请求比例徽标：优先节点已存比例（AI 助手/手动生图提交时写入 data.aspectRatio），
// 选中节点时回退当前选择；高清处理无比例概念，auto（待解析）或非法值不显示
const processingAspectRatio = computed(() => {
  if (props.data?.taskType === 'video-hd') return ''
  const raw = String(props.data?.aspectRatio || selectedAspectRatio.value || '').trim()
  if (!raw || raw.toLowerCase() === 'auto') return ''
  return parseAspectRatioValue(raw) ? raw : ''
})

function showProcessingTimeoutHint(data = props.data) {
  if (data?.taskType === 'video-hd') return false
  const modelName = data?.model || selectedModel.value
  const modelConfig = models.value.find(m => m.value === modelName) ||
    tenantConfig.video_models?.find(m => m.name === modelName || m.id === modelName)
  return shouldShowVideoGenerationTimeoutHint(
    { ...getProcessingTimingData(data), model: modelName, apiType: data?.apiType ?? data?.api_type },
    elapsedTimeNow.value,
    getModelAvgDurationSeconds(modelName),
    modelConfig
  )
}

// 是否显示模型统计（总是显示，无数据时显示 --）
function hasModelStats(modelName) {
  // 总是显示信号格，无数据时显示灰色 "--"
  return true
}

// 拖拽上传状态
const isDragOver = ref(false)
const dragCounter = ref(0)
const frameInputRef = ref(null)
const sourceVideoInputRef = ref(null)
const replacementVideoInputRef = ref(null)
const showVideoReplaceMenu = ref(false)
const showVideoReplacementPicker = ref(false)
const videoReplacementBusy = ref(false)

const videoReplacementSpaceParams = computed(() => {
  const tab = canvasStore.getCurrentTab?.()
  return tab?.workflowSpaceType
    ? { spaceType: tab.workflowSpaceType, teamId: tab.workflowSpaceType === 'team' ? tab.workflowTeamId : null }
    : teamStore.getSpaceParams('current')
})

// 图片列表拖拽排序状态
const dragSortIndex = ref(-1)
const dragOverIndex = ref(-1)
const dragSortType = ref('')

// 🚀 性能优化：画布拖拽状态（用于暂停视频播放）
const isCanvasDragging = ref(false)
const isCanvasMediaMoving = computed(() => isCanvasDragging.value || isCanvasViewportMoving.value)

// 生成模式：image（图生视频）, text（纯文本）
const generationMode = ref(props.data.generationMode || 'text')

const isHeygenModel = model => model?.apiType === 'heygen'

function supportsCurrentMode(model, currentMode) {
  // 组合素材模型始终展示，素材是否齐全由选择和提交校验决定。
  if (['runninghub-motion-transfer', 'runninghub-longcat'].includes(model.apiType)) return true
  const supportedModes = model.supportedModes
  if (!supportedModes) return true

  if (Array.isArray(supportedModes)) {
    return supportedModes.includes(currentMode)
  }
  if (typeof supportedModes === 'object') {
    return supportedModes[currentMode] === true
  }
  return true
}

// 获取默认模型（根据当前生成模式过滤后的第一个模型）
function getDefaultVideoModel(mode = 'text') {
  const allModels = getAvailableVideoModels({ disableVeoMerge: true })
  
  // 根据模式过滤模型
  const currentMode = mode === 'text' ? 't2v' : 'i2v'
  const filteredModels = allModels.filter(m => supportsCurrentMode(m, currentMode))
  
  return filteredModels.length > 0 ? filteredModels[0].value : 'sora2'
}

// 生成参数 - 默认使用根据当前生成模式过滤后的第一个模型
const selectedModel = ref(props.data.model || getDefaultVideoModel(props.data.generationMode || 'text'))
const heygenChannels = ref([])
const selectedAspectRatio = ref(props.data.aspectRatio || '16:9')
const selectedDuration = ref(props.data.duration || '')
const hasExplicitDurationSelection = ref(false)
const selectedKlingOfficialQuality = ref(props.data.klingOfficialQuality || props.data.quality || '')
const selectedCount = ref(props.data.count || 1)

// 可用模型列表（从配置动态获取，支持新增模型自动同步）
const models = computed(() => {
  const allModels = getAvailableVideoModels({ disableVeoMerge: true })

  // 如果有模型启用检查函数，则过滤
  let filteredModels = allModels
  if (typeof isModelEnabled === 'function') {
    filteredModels = allModels.filter(m => isModelEnabled(m.value, 'video'))
  }

  // 🔧 根据实际图片输入状态判断当前模式（而不是依赖可能过时的 generationMode）
  // 当有图片连接时，显示图生视频模型；否则显示文生视频模型
  // 注意：直接检查上游连接，避免依赖顺序问题
  const allEdges = [...canvasStore.edges]
  const allNodes = [...canvasStore.nodes]
  const IMAGE_TYPES = ['image', 'image-input', 'image-gen', 'flux-image', 'image-expand']
  const upstreamEdges = allEdges.filter(edge => edge.target === props.id)
  const hasImageInput = upstreamEdges.some(edge => {
    const sourceNode = allNodes.find(n => n.id === edge.source)
    return sourceNode && IMAGE_TYPES.includes(sourceNode.type)
  })
  const currentMode = hasImageInput ? 'i2v' : 't2v'

  const result = filteredModels.filter(m => isHeygenModel(m) || supportsCurrentMode(m, currentMode))

  // 调试日志（仅在开发环境或需要时输出）
  if (process.env.NODE_ENV === 'development') {
    console.log('[VideoNode] models 计算属性更新:', {
      hasImageInput,
      currentMode,
      allModelsCount: allModels.length,
      filteredCount: result.length,
      modelNames: result.map(m => m.value)
    })
  }

  return result
})

// 生成次数选项循环：1 -> 2 -> 4 -> 1
const countOptions = [1, 2, 4]

// 用户最大并发数限制
const userConcurrentLimit = computed(() => {
  return userInfo?.value?.concurrent_limit || 1
})

// 切换生成次数
function toggleCount() {
  const currentIndex = countOptions.indexOf(selectedCount.value)
  const nextIndex = (currentIndex + 1) % countOptions.length
  const nextCount = countOptions[nextIndex]
  
  // 检查是否超过用户套餐限制
  if (nextCount > userConcurrentLimit.value) {
    alert(translateUi('uiMessages.med9fb65e5b97', { value1: (userConcurrentLimit.value) }))
    return
  }
  
  selectedCount.value = nextCount
}

function selectVideoDuration(value) {
  hasExplicitDurationSelection.value = true
  selectedDuration.value = value
}

// 模型下拉框方法
const dropdownDirection = ref('down') // 'down' 或 'up'
const modelSelectorRef = ref(null)
const modelDropdownListRef = ref(null)
const videoModeDropdownOpen = ref(null)
const videoModeDropdownDirection = ref('down')

function toggleModelDropdown(event) {
  event.stopPropagation()
  videoModeDropdownOpen.value = null

  // 计算下拉方向
  if (modelSelectorRef.value) {
    const rect = modelSelectorRef.value.getBoundingClientRect()
    const viewportHeight = window.innerHeight
    const dropdownHeight = 280 // 下拉列表的预估高度

    // 如果下方空间不足，则向上展开
    if (rect.bottom + dropdownHeight > viewportHeight && rect.top > dropdownHeight) {
      dropdownDirection.value = 'up'
    } else {
      dropdownDirection.value = 'down'
    }
  }

  isModelDropdownOpen.value = !isModelDropdownOpen.value

  // 打开下拉时，初始化选中厂商为当前模型所在厂商
  if (isModelDropdownOpen.value && useVendorLayout.value) {
    const currentModel = models.value.find(m => m.value === selectedModel.value)
    selectedVendor.value = currentModel?.groupName || currentModel?.vendor || vendorGroups.value[0]?.name || ''
  }
}

function selectModel(modelValue) {
  if (getModelInputError(models.value.find(model => model.value === modelValue))) return
  selectedModel.value = modelValue
  isModelDropdownOpen.value = false
  videoModeDropdownOpen.value = null
}

function closeModelDropdown() {
  isModelDropdownOpen.value = false
}

// 点击外部关闭下拉框
function handleModelDropdownClickOutside(event) {
  const dropdown = event.target.closest('.model-selector-custom')
  if (!dropdown) {
    isModelDropdownOpen.value = false
  }
  const videoModeDropdown = event.target.closest('.video-mode-selector, .ratio-selector, .heygen-channel-selector')
  if (!videoModeDropdown) {
    videoModeDropdownOpen.value = null
  }
  if (!event.target?.closest?.('.frame-crop-ratio-selector')) {
    frameCropRatioMenuOpen.value = false
  }
}

function toggleVideoModeDropdown(key, event) {
  event.stopPropagation()

  const selector = key === 'ratio'
    ? { options: availableAspectRatios.value }
    : (key === 'heygen-channel'
        ? { options: heygenChannels.value }
        : (key === 'sub' ? activeVideoSubmodeSelector.value : activeVideoModeSelector.value))
  if (!selector) return

  const trigger = event.currentTarget?.closest('.video-mode-selector, .ratio-selector, .heygen-channel-selector')
  const rect = trigger?.getBoundingClientRect()
  const dropdownHeight = Math.max(140, selector.options.length * 48 + 54)
  if (rect && rect.bottom + dropdownHeight > window.innerHeight && rect.top > dropdownHeight) {
    videoModeDropdownDirection.value = 'up'
  } else {
    videoModeDropdownDirection.value = 'down'
  }

  videoModeDropdownOpen.value = videoModeDropdownOpen.value === key ? null : key
  isModelDropdownOpen.value = false
}

// 处理下拉列表的鼠标滚轮事件
function handleDropdownWheel(event) {
  event.stopPropagation()
  // 允许滚动事件正常传播到下拉列表，阻止传播到画布
}

// 自动调整提示词文本框高度
function autoResizeTextarea() {
  const textarea = promptTextareaRef.value
  if (!textarea) return

  if (!hasManualPromptTextareaSize.value) {
    // 重置高度以获取正确的 scrollHeight
    const scrollPosition = { scrollTop: textarea.scrollTop, scrollLeft: textarea.scrollLeft }
    textarea.style.height = 'auto'

    // 计算最小高度 (3行约63px) 和最大高度 (10行约210px)
    const minHeight = 63
    const maxHeight = 210
    const newHeight = Math.max(minHeight, Math.min(textarea.scrollHeight, maxHeight))

    textarea.style.height = newHeight + 'px'
    textarea.scrollTop = scrollPosition.scrollTop
    textarea.scrollLeft = scrollPosition.scrollLeft
  }

  syncPromptHighlightOverlayScroll()
}

function syncPromptHighlightOverlayScroll() {
  updatePromptOverlayCaret()
}

function markPromptTextareaResizeIntent(event) {
  if (isTextareaResizeHandlePointer(event, promptTextareaRef.value)) {
    hasManualPromptTextareaSize.value = true
  }
}

// IME 中文输入法 composition 状态：composition 期间浏览器会持续触发 input，
// 此时序列化得到的是临时拼音串、再调用 restorePromptEditorSelection 会破坏 IME 选区，
// 因此必须在 composition 期间直接 return，等 compositionend 后再统一处理一次
let isPromptInputComposing = false

function handlePromptCompositionStart() {
  // 进入 IME 输入前若 caret 落入 mention chip 内部，先 snap 出来，
  // 避免整段输入被浏览器写入 chip 子节点而破坏 chip DOM 结构。
  const editor = promptTextareaRef.value
  if (editor) snapPromptEditorCaretOutOfMention(editor)
  isPromptInputComposing = true
}

function handlePromptCompositionEnd(event) {
  isPromptInputComposing = false
  handlePromptInput(event)
}

function handlePromptBeforeInput(event) {
  if (isPromptInputComposing || event?.isComposing) return
  if (event.inputType !== 'insertText' || typeof event.data !== 'string' || !event.data) return
  if (shouldDeferPromptEditorBoundaryBeforeInputForIme(event)) return
  const editor = event.currentTarget || event.target
  // caret 可能被浏览器收进 mention chip 内部，先 snap 出来再走 mention 边界处理
  snapPromptEditorCaretOutOfMention(editor)
  if (!isPromptEditorSelectionAtMentionBoundary(editor)) return

  const selectionRange = getPromptEditorSelectionRange(editor)
  const currentText = serializePromptEditorContent(editor)
  const next = applyPromptEditorTextInput({
    text: currentText,
    selection: selectionRange,
    data: event.data
  })

  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  event.preventDefault()
  promptText.value = next.text
  promptEditorRenderKey.value += 1
  showMentionPopup.value = false
  updatePromptMentionPopup(next.text, next.cursor, editor)
  autoResizeTextarea()
  nextTick(() => {
    const nextEditor = promptTextareaRef.value
    if (nextEditor) {
      nextEditor.focus()
      restorePromptEditorSelection(nextEditor, next.cursor, next.cursor)
      updatePromptOverlayCaret()
      autoResizeTextarea()
      nextEditor.scrollTop = scrollPosition.scrollTop
      nextEditor.scrollLeft = scrollPosition.scrollLeft
    }
  })
}

function updatePromptMentionPopup(text, cursorIndex, editor) {
  const textBeforeCursor = text.slice(0, cursorIndex)
  const atIndex = textBeforeCursor.lastIndexOf('@')

  if (atIndex !== -1 && referenceMediaList.value.length > 0) {
    const query = textBeforeCursor.slice(atIndex + 1)
    if (/^(?:视频|图片|音频)\d/.test(query)) {
      showMentionPopup.value = false
      return
    }
    if (query.length < 4 && !/\s/.test(query)) {
      showMentionPopup.value = true
      mentionStartPos = atIndex
      mentionEndPos = cursorIndex
      mentionActiveIndex.value = 0

      mentionPosition.value = getMentionPopupPosition({
        caretRect: getPromptEditorCaretViewportRect(editor),
        fallbackRect: editor.getBoundingClientRect()
      })
      return
    }
  }

  showMentionPopup.value = false
  mentionEndPos = -1
}

function handlePromptInput(event) {
  if (isPromptInputComposing || event?.isComposing) return
  const editor = event.target
  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  const selectionRange = getPromptEditorSelectionRange(editor)
  const text = serializePromptEditorContent(editor)
  const wasNonEmpty = !!promptText.value
  if (text !== promptText.value) {
    promptText.value = text
  }
  autoResizeTextarea()
  // 检测 DOM 损坏：孤立文本节点或浏览器插入的非 span 包装元素（如 <div>）
  const shouldRemountEditor = hasPromptEditorOrphanTextNodes(editor) ||
    Array.from(editor.childNodes).some(node => node.nodeType === 1 && node.tagName !== 'SPAN')

  // 当 contenteditable 内容从非空被清空时，浏览器可能已经移除了 Vue 管理的 <span>
  // 子节点（或留下 <br>），导致 Vue 的 vnode 引用失效，下一次 patch 时会抛出
  // "Cannot set properties of null (setting 'vnode')"，并打断 vue-flow 整棵渲染树，
  // 表现为节点无法拖动、连线错位。这里通过 bump renderKey 强制 Vue 重新挂载 prompt-input，
  // 让 vnode 树与真实 DOM 重新对齐。
  if (wasNonEmpty && !text.trim()) {
    promptText.value = ''
    promptEditorRenderKey.value += 1
    showMentionPopup.value = false
    nextTick(() => {
      const nextEditor = promptTextareaRef.value
      if (nextEditor) {
        nextEditor.focus()
        restorePromptEditorSelection(nextEditor, 0, 0)
        updatePromptOverlayCaret()
      }
    })
    return
  }

  if (shouldRemountEditor) {
    promptEditorRenderKey.value += 1
    nextTick(() => {
      const nextEditor = promptTextareaRef.value
      if (nextEditor) {
        nextEditor.focus()
        restorePromptEditorSelection(nextEditor, selectionRange.start, selectionRange.end)
        nextEditor.scrollTop = scrollPosition.scrollTop
        nextEditor.scrollLeft = scrollPosition.scrollLeft
        updatePromptOverlayCaret()
      }
    })
  } else {
    nextTick(() => {
      removePromptEditorOrphanTextNodes(editor)
      restorePromptEditorSelection(editor, selectionRange.start, selectionRange.end)
      editor.scrollTop = scrollPosition.scrollTop
      editor.scrollLeft = scrollPosition.scrollLeft
      updatePromptOverlayCaret()
    })
  }

  updatePromptMentionPopup(text, selectionRange.start, editor)
}

function handlePromptTextareaFocus() {
  wan3AttachmentPanel.value = ''
  updatePromptOverlayCaret()
}

function getPromptEditorCaretViewportRect(editor = promptTextareaRef.value) {
  if (!editor || typeof window === 'undefined') return null
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!editor.contains(range.startContainer)) return null
  const rect = range.getBoundingClientRect()
  if (rect && Number.isFinite(rect.left) && (rect.width || rect.height)) return rect
  return editor.getBoundingClientRect()
}

// 处理提示词框滚轮事件（阻止冒泡，让滚轮作用于文本框滚动条）
function handlePromptWheel(event) {
  handlePromptWheelEvent(event, { getViewport, setViewport, interactionMode })
}

// 所有视频节点都支持 @标记引用上游媒体素材
const supportsMediaTags = computed(() => true)

// ========== 提示词 @标记 引用功能 ==========

/**
 * 收集所有参考素材（带编号），用于点击插入 @标记
 */
// 上游节点仍然连接时，媒体 URL 可能因重新上传或重新生成而变化。
// 使用节点和当前媒体槽位作为引用 key，避免 URL 变化被误判为断开连接。
function getReferenceMediaKey(type, url, index, sourceNodeId) {
  return sourceNodeId
    ? `${type}:node:${sourceNodeId}:${index}`
    : getMediaMentionKey({ type, url })
}

function findUpstreamNodeByAudioUrl(url) {
  const upstreamEdges = canvasStore.edgesByTarget.get(props.id) || []
  const nodeIndex = canvasStore.nodesById

  for (const edge of upstreamEdges) {
    const node = nodeIndex.get(edge.source)
    if (!node?.data) continue
    const audioUrl = node.type === 'seedance-character' && getSeedanceMediaType(node.data) === 'audio'
      ? node.data.assetUrl
      : AUDIO_NODE_TYPES.includes(node.type)
        ? node.data.output?.url || node.data.audioUrl || node.data.audioData
        : ''
    if (audioUrl === url) return node
  }

  return null
}

const referenceMediaList = computed(() => {
  const list = []
  referenceVideos.value.forEach((url, i) => {
    const sourceNode = findUpstreamNodeByVideoUrl(url)
    list.push({
      type: 'video',
      index: i + 1,
      url,
      get label() { return translateUi('uiMessages.m1ffa0c134949', { value1: (i + 1) }) },
      key: getReferenceMediaKey('video', url, i + 1, sourceNode?.id),
      thumbnailUrl: getReferenceVideoThumbnail(url)
    })
  })
  referenceImages.value.forEach((url, i) => {
    const sourceNode = findUpstreamNodeByImageUrl(url)
    list.push({
      type: 'image',
      index: i + 1,
      url,
      get label() { return translateUi('uiMessages.m1af51a3a6c2e', { value1: (i + 1) }) },
      key: getReferenceMediaKey('image', url, i + 1, sourceNode?.id),
      thumbnailUrl: getReferenceImageThumbnail(url)
    })
  })
  referenceAudios.value.forEach((url, i) => {
    const sourceNode = findUpstreamNodeByAudioUrl(url)
    list.push({
      type: 'audio',
      index: i + 1,
      url,
      get label() { return translateUi('uiMessages.m01182cf2cda3', { value1: (i + 1) }) },
      key: getReferenceMediaKey('audio', url, i + 1, sourceNode?.id)
    })
  })
  return list
})

function updatePromptMentionBindings(bindings) {
  promptMentionBindings.value = bindings || {}
  // 与提示词一起提交，避免 Vue Flow 先回传绑定更新中的旧 prompt，覆盖本次插入。
  canvasStore.updateNodeData(props.id, {
    prompt: promptText.value,
    promptMentionBindings: promptMentionBindings.value
  })
}

function syncPromptMentionsWithMedia(options = {}) {
  const result = syncPromptMediaMentions(promptText.value, promptMentionBindings.value, referenceMediaList.value, {
    ...options,
    mediaReady: isPromptMediaReady(props.id, canvasStore.nodes, canvasStore.edges)
  })
  if (result.text === promptText.value && JSON.stringify(result.bindings) === JSON.stringify(promptMentionBindings.value)) return
  if (result.text !== promptText.value) {
    promptText.value = result.text
  }
  updatePromptMentionBindings(result.bindings)
}

function handlePromptTranslated(translatedText) {
  promptText.value = translatedText
  promptEditorRenderKey.value += 1
}

function getReferenceImageThumbnail(url) {
  const sourceNode = findUpstreamNodeByImageUrl(url)
  if (!sourceNode?.data) return ''

  return sourceNode.data.thumbnailUrl ||
    sourceNode.data.thumbnail_url ||
    sourceNode.data.assetUrl ||
    sourceNode.data.output?.thumbnailUrl ||
    sourceNode.data.output?.thumbnail_url ||
    ''
}

function getReferenceVideoThumbnail(url) {
  const sourceNode = findUpstreamNodeByVideoUrl(url)
  if (!sourceNode?.data) return ''

  return sourceNode.data.thumbnailUrl ||
    sourceNode.data.thumbnail_url ||
    sourceNode.data.output?.thumbnailUrl ||
    sourceNode.data.output?.thumbnail_url ||
    sourceNode.data.coverUrl ||
    sourceNode.data.cover_url ||
    ''
}

function getReferenceVideoPreviewSrc(url) {
  const thumbnail = getReferenceVideoThumbnail(url)
  if (thumbnail) return toSameOriginUrl(thumbnail)
  return getVideoPosterUrl(toSameOriginUrl(url), 384)
}

const failedReferenceVideoPreviewUrls = ref(new Set())

function shouldShowReferenceVideoImage(url) {
  return !!getReferenceVideoPreviewSrc(url) && !failedReferenceVideoPreviewUrls.value.has(url)
}

function handleReferenceVideoPreviewError(url) {
  failedReferenceVideoPreviewUrls.value = new Set([...failedReferenceVideoPreviewUrls.value, url])
}

function findUpstreamNodeByImageUrl(url) {
  const upstreamEdges = canvasStore.edges.filter(edge => edge.target === props.id)
  for (const edge of upstreamEdges) {
    const node = canvasStore.nodes.find(n => n.id === edge.source)
    if (!node?.data || !IMAGE_NODE_TYPES.includes(node.type)) continue
    if (node.data.sourceImages?.includes(url) ||
        node.data.output?.url === url ||
        node.data.output?.urls?.includes(url) ||
        node.data.assetUrl === url) {
      return node
    }
  }
  return null
}

function findUpstreamNodeByVideoUrl(url) {
  const upstreamEdges = canvasStore.edges.filter(edge => edge.target === props.id)
  for (const edge of upstreamEdges) {
    const node = canvasStore.nodes.find(n => n.id === edge.source)
    if (!node?.data || !VIDEO_NODE_TYPES.includes(node.type)) continue
    if (node.data.sourceVideo === url ||
        node.data.output?.url === url ||
        node.data.output?.urls?.includes(url)) {
      return node
    }
  }
  return null
}

/**
 * 点击参考素材缩略图，在提示词光标处插入 @标记
 */
function insertMediaTag(media) {
  const resolvedMedia = resolveMediaMentionItem(media, referenceMediaList.value)
  const mentionMedia = resolvedMedia || media
  const tag = `@${normalizeMediaMentionLabel(mentionMedia.label)}`
  const editor = promptTextareaRef.value
  if (!editor) {
    const result = replacePromptEditorMentionText({
      text: promptText.value,
      mentionStart: promptText.value.length,
      caret: promptText.value.length,
      replacement: tag,
      appendSpace: true
    })
    promptText.value = result.text
    updatePromptMentionBindings(bindMediaMention(promptMentionBindings.value, mentionMedia))
    return
  }
  
  const liveSelection = capturePromptEditorSelection(editor)
  const { start, end } = liveSelection || promptSelectionBeforeReferenceClick.value || getPromptEditorSelectionRange(editor)
  promptSelectionBeforeReferenceClick.value = null
  const currentText = serializePromptEditorContent(editor)
  if (currentText !== promptText.value) {
    promptText.value = currentText
  }
  const activeMention = start === end ? getActivePromptMentionRange(currentText, start) : null
  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  let resultText, resultCursor
  if (activeMention) {
    const result = replacePromptEditorMentionText({
      text: currentText,
      mentionStart: activeMention.start,
      caret: activeMention.end,
      replacement: tag,
      appendSpace: true
    })
    resultText = result.text
    resultCursor = result.cursor
  } else {
    const before = currentText.slice(0, start)
    const after = currentText.slice(end)
    const prefix = before.length > 0 && before[before.length - 1] !== ' ' && before[before.length - 1] !== '\n' ? ' ' : ''
    const suffix = !after || (after[0] !== ' ' && after[0] !== '\n') ? ' ' : ''
    resultText = before + prefix + tag + suffix + after
    resultCursor = start + prefix.length + tag.length + suffix.length
  }
  promptText.value = resultText
  promptEditorRenderKey.value += 1
  updatePromptMentionBindings(bindMediaMention(promptMentionBindings.value, mentionMedia))

  nextTick(() => {
    const nextEditor = promptTextareaRef.value || editor
    removePromptEditorOrphanTextNodes(nextEditor)
    autoResizeTextarea()
    restorePromptEditorSelection(nextEditor, resultCursor, resultCursor)
    nextEditor.scrollTop = scrollPosition.scrollTop
    nextEditor.scrollLeft = scrollPosition.scrollLeft
    updatePromptOverlayCaret()
  })
}

function handleMentionSelect(media) {
  const editor = promptTextareaRef.value
  if (editor && mentionStartPos >= 0) {
    const resolvedMedia = resolveMediaMentionItem(media, referenceMediaList.value)
    const mentionMedia = resolvedMedia || media
    const tag = `@${normalizeMediaMentionLabel(mentionMedia.label)}`
    const selection = getPromptEditorSelectionRange(editor)
    const currentText = serializePromptEditorContent(editor)
    if (currentText !== promptText.value) {
      promptText.value = currentText
    }
    const result = replacePromptEditorMentionText({
      text: currentText,
      mentionStart: mentionStartPos,
      caret: mentionEndPos >= 0 ? mentionEndPos : selection.start,
      replacement: tag,
      appendSpace: true
    })
    const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
    promptText.value = result.text
    promptEditorRenderKey.value += 1
    updatePromptMentionBindings(bindMediaMention(promptMentionBindings.value, mentionMedia))
    showMentionPopup.value = false
    mentionEndPos = -1
    mentionStartPos = -1
    nextTick(() => {
      const nextEditor = promptTextareaRef.value || editor
      removePromptEditorOrphanTextNodes(nextEditor)
      autoResizeTextarea()
      restorePromptEditorSelection(nextEditor, result.cursor, result.cursor)
      nextEditor.scrollTop = scrollPosition.scrollTop
      nextEditor.scrollLeft = scrollPosition.scrollLeft
      updatePromptOverlayCaret()
    })
    return
  }
  showMentionPopup.value = false
  mentionEndPos = -1
  mentionStartPos = -1
  insertMediaTag(media)
}

function handlePromptPaste(event) {
  event.preventDefault()
  const text = (event.clipboardData || window.clipboardData)?.getData('text/plain') || ''
  if (!text) return
  insertPromptEditorPlainText(text)
}

function insertPromptEditorPlainText(text) {
  const editor = promptTextareaRef.value
  if (!editor) return

  const currentText = serializePromptEditorContent(editor)
  if (currentText !== promptText.value) {
    promptText.value = currentText
  }
  const { start, end } = getPromptEditorSelectionRange(editor)
  const before = promptText.value.slice(0, start)
  const after = promptText.value.slice(end)
  const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
  promptText.value = before + text + after
  promptEditorRenderKey.value += 1
  nextTick(() => {
    const nextEditor = promptTextareaRef.value || editor
    removePromptEditorOrphanTextNodes(nextEditor)
    const nextPos = start + text.length
    restorePromptEditorSelection(nextEditor, nextPos, nextPos)
    nextEditor.scrollTop = scrollPosition.scrollTop
    nextEditor.scrollLeft = scrollPosition.scrollLeft
    autoResizeTextarea()
    updatePromptOverlayCaret()
  })
}

/**
 * 提示词转义：将用户友好的 @标记 转换为后端 API 需要的 <<<>>> 格式
 * 支持以下格式（有无【】括号均可）：
 *   @视频 / 【@视频】 / @视频1 / 【@视频1】 → <<<video_1>>>
 *   @图片 / 【@图片】 / @图片1 / 【@图片1】 → <<<image_1>>>
 */
function escapePromptTags(text) {
  return escapePromptMediaMentions(text)
}

/**
 * 提示词高亮分段：将提示词文本拆分为普通文本和 @标记 片段
 */
const highlightedPromptSegments = computed(() => {
  if (!promptText.value) return []
  const segments = []
  const regex = /【?@(?:视频|图片|音频)\d+】?/g
  let lastIndex = 0
  let match
  while ((match = regex.exec(promptText.value)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: promptText.value.slice(lastIndex, match.index),
        isTag: false,
        start: lastIndex,
        end: match.index
      })
    }
    segments.push({
      text: match[0],
      isTag: true,
      media: getMediaForPromptTag(match[0]),
      start: match.index,
      end: regex.lastIndex
    })
    lastIndex = regex.lastIndex
  }
  if (lastIndex < promptText.value.length) {
    segments.push({
      text: promptText.value.slice(lastIndex),
      isTag: false,
      start: lastIndex,
      end: promptText.value.length
    })
  }
  return segments
})
function getMediaForPromptTag(text) {
  const match = String(text || '').match(/^【?@(视频|图片|音频)(\d+)】?$/)
  if (!match) return null
  const typeMap = { 视频: 'video', 图片: 'image', 音频: 'audio' }
  const type = typeMap[match[1]]
  const index = Number(match[2])
  return referenceMediaList.value.find(item => item.type === type && item.index === index) || null
}

function handlePromptTagHover(media, event) {
  if (!media) return
  if (media.type === 'video') {
    onVideoHoverStart(media.url, event)
  } else if (media.type === 'audio') {
    onAudioHoverStart(media.url, event)
  } else {
    onHoverStart(media.url, event)
  }
}

// 点击 chip 时，把 textarea 的光标精准定位到该 chip 字符串的开始或结束位置
// 修复 chip 视觉宽度与 textarea 字符宽度不一致导致光标无法定位的问题
function handlePromptTagMousedown(seg, event) {
  event.preventDefault()
  event.stopPropagation()
  const editor = promptTextareaRef.value
  if (!editor) return
  const tagSegments = highlightedPromptSegments.value.filter(item => item.isTag)
  const segmentIndex = tagSegments.findIndex(item =>
    item === seg ||
    (item.start === seg.start && item.end === seg.end && item.text === seg.text)
  )
  const tagRects = editor
    ? Array.from(editor.querySelectorAll('[data-prompt-mention]')).map(el => el.getBoundingClientRect())
    : [event.currentTarget.getBoundingClientRect()]
  const targetIndex = getPromptMediaTagCaretIndex({
    segments: tagSegments,
    segmentIndex,
    clickX: event.clientX,
    tagRects
  })
  editor.focus()
  nextTick(() => {
    if (editor && Number.isFinite(targetIndex)) {
      restorePromptEditorSelection(editor, targetIndex, targetIndex)
      updatePromptOverlayCaret()
    }
  })
}

function clampPromptCaretOutsideTags() {
  const editor = promptTextareaRef.value
  if (!editor) return false
  // 先做 DOM 级别的 snap：若 caret 落在 mention chip 内部（无法用字符
  // 索引检测出来），强制移到 chip 之前或之后，再做字符级别的修正。
  if (snapPromptEditorCaretOutOfMention(editor)) return true
  const { start, end } = getPromptEditorSelectionRange(editor)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false
  if (start !== end) return false

  const tagSegments = highlightedPromptSegments.value.filter(s => s.isTag)
  if (tagSegments.length === 0) return false

  for (const seg of tagSegments) {
    if (start > seg.start && start < seg.end) {
      const target = (start - seg.start) <= (seg.end - start) ? seg.start : seg.end
      const scrollPosition = { scrollTop: editor.scrollTop, scrollLeft: editor.scrollLeft }
      restorePromptEditorSelection(editor, target, target)
      editor.scrollTop = scrollPosition.scrollTop
      editor.scrollLeft = scrollPosition.scrollLeft
      return true
    }
  }
  return false
}

function updatePromptOverlayCaret() {
  clampPromptCaretOutsideTags()
}

// 获取当前选中模型的显示名称
const selectedModelLabel = computed(() => {
  const model = models.value.find(m => m.value === selectedModel.value)
  return model ? model.label : selectedModel.value
})

// VEO3模型列表（不支持时长参数）
const VEO3_MODELS = ['veo3', 'veo3.1-fast', 'veo3.1-components', 'veo3.1', 'veo3.1-pro', 'veo4k']

// 当前模型是否为VEO3系列（包括整合入口和所有子模型）
const isVeo3Model = computed(() => {
  const model = selectedModel.value?.toLowerCase() || ''
  return VEO3_MODELS.includes(selectedModel.value) || isVeoModel.value || model.includes('veo3') || model.includes('veo_3') || model.includes('veo')
})

// Sora2模型列表（支持高级选项：trim、style、storyboard）
const SORA2_MODELS = ['sora2', 'sora2-pro', 'sora-2', 'sora-2-pro']

// 当前模型是否为Sora2系列
const isSora2Model = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  return modelName.includes('sora2') || modelName.includes('sora-2')
})

// Sora2 高级选项
const showSora2AdvancedOptions = ref(false)
const trimFirstFrame = ref(false)  // 是否去掉首帧
const storyboardMode = ref(false)  // 故事板模式
const selectedStyles = ref([])     // 选中的风格标签（英文值数组）

// Sora2 风格选项（支持多语言）
const SORA2_STYLE_OPTIONS = [
  { value: 'anime', labels: { 'zh-CN': '动漫', 'zh-TW': '動漫', 'en': 'Anime', 'ja': 'アニメ', 'ko': '애니메이션' } },
  { value: 'selfie', labels: { 'zh-CN': '自拍', 'zh-TW': '自拍', 'en': 'Selfie', 'ja': 'セルフィー', 'ko': '셀카' } },
  { value: 'golden', labels: { 'zh-CN': '金色', 'zh-TW': '金色', 'en': 'Golden', 'ja': 'ゴールデン', 'ko': '골든' } },
  { value: 'handheld', labels: { 'zh-CN': '手持', 'zh-TW': '手持', 'en': 'Handheld', 'ja': 'ハンドヘルド', 'ko': '핸드헬드' } },
  { value: 'festive', labels: { 'zh-CN': '节日', 'zh-TW': '節日', 'en': 'Festive', 'ja': 'フェスティブ', 'ko': '축제' } },
  { value: 'retro', labels: { 'zh-CN': '复古', 'zh-TW': '復古', 'en': 'Retro', 'ja': 'レトロ', 'ko': '레트로' } },
  { value: 'news', labels: { 'zh-CN': '新闻', 'zh-TW': '新聞', 'en': 'News', 'ja': 'ニュース', 'ko': '뉴스' } },
  { value: 'chaos', labels: { 'zh-CN': '混乱', 'zh-TW': '混亂', 'en': 'Chaos', 'ja': 'カオス', 'ko': '카오스' } },
  { value: 'vintage', labels: { 'zh-CN': '老式', 'zh-TW': '老式', 'en': 'Vintage', 'ja': 'ヴィンテージ', 'ko': '빈티지' } },
  { value: 'comic', labels: { 'zh-CN': '漫画', 'zh-TW': '漫畫', 'en': 'Comic', 'ja': 'コミック', 'ko': '만화' } }
]

// 获取当前语言的风格标签
const getStyleLabel = (style) => {
  const lang = currentLanguage.value || 'zh-CN'
  const langKey = lang.startsWith('zh') ? (lang.includes('TW') ? 'zh-TW' : 'zh-CN') : 
                  ['en', 'ja', 'ko'].includes(lang) ? lang : 'en'
  return style.labels[langKey] || style.labels['en']
}

// 切换风格标签选择
const toggleStyle = (styleValue) => {
  const index = selectedStyles.value.indexOf(styleValue)
  if (index > -1) {
    selectedStyles.value.splice(index, 1)
  } else {
    selectedStyles.value.push(styleValue)
  }
}

// 检查风格是否被选中
const isStyleSelected = (styleValue) => {
  return selectedStyles.value.includes(styleValue)
}

// ==================== Vidu 模型相关 ====================
// 当前模型是否为 Vidu 系列（原生 API，非腾讯 AIGC）
const isViduModel = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  const apiType = currentModelConfig.value?.apiType || ''
  // 腾讯 AIGC 的 Vidu 不支持原生 Vidu 的错峰、720P折扣等功能
  if (apiType === 'tencentaigc') return false
  return modelName.includes('vidu') || apiType === 'vidu'
})

const isVectorEngineJsonModel = computed(() => {
  return currentModelConfig.value?.apiType === 'vectorengine' &&
    currentModelConfig.value?.vectorengineConfig?.format === 'openai-json'
})

const vectorengineResolution = ref(props.data.vectorengineResolution || '480p')

const vectorengineResolutionOptions = computed(() => {
  if (!isVectorEngineJsonModel.value) return []
  const rawOptions = currentModelConfig.value?.resolutionOptions ||
    currentModelConfig.value?.vectorengineConfig?.resolutions ||
    ['480p', '720p']
  return filterResolutionDisplay(rawOptions
    .map(option => {
      const value = typeof option === 'string' ? option : option?.value
      if (!value) return null
      return {
        value,
        label: typeof option === 'object' && option?.label ? option.label : String(value).toUpperCase()
      }
    })
    .filter(Boolean))
})

// Vidu 图生视频模式选择
const viduMode = ref(props.data.viduMode || 'auto')  // auto, i2v, start-end, reference

// Vidu 错峰模式
const viduOffPeak = ref(props.data.viduOffPeak || false)

// Vidu 清晰度选择
const viduResolution = ref(props.data.viduResolution || '1080p')

// Vidu 清晰度显示配置：后台勾选的分辨率未启用时不可切换（默认 720P/1080P）
const viduDisplayResolutions = computed(() => {
  const display = currentModelConfig.value?.displayResolutions
  if (display === undefined || display === null) return ['720p', '1080p']
  return display
    .map(value => String(value).toLowerCase())
    .filter(value => value === '720p' || value === '1080p')
})

// Vidu 模式选项
const VIDU_MODE_OPTIONS = [
  { value: 'auto', get label() { return translateUi('uiMessages.mdb9773faa309') }, get description() { return translateUi('uiMessages.meb0287c1b2aa') }, maxImages: 7 },
  { value: 'i2v', get label() { return translateUi('uiMessages.m65d2a0f60dd8') }, get description() { return translateUi('uiMessages.m8fe432d5126d') }, maxImages: 1 },
  { value: 'start-end', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, get description() { return translateUi('uiMessages.m2e582f4ae3a1') }, maxImages: 2, minImages: 2 },
  { value: 'reference', get label() { return translateUi('uiMessages.m0d99795be0dd') }, get description() { return translateUi('uiMessages.m12fd5353ce7c') }, maxImages: 7 }
]

// ==================== Kling 模型相关 ====================
// 当前模型是否为 Kling（可灵）系列（原生 API，非腾讯 AIGC）
const isKlingModel = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  // 腾讯 AIGC 的 Kling 不支持原生 Kling 的摄像机控制等功能
  if (currentModelConfig.value?.apiType === 'tencentaigc') return false
  return modelName.includes('kling')
})

// 当前模型是否为腾讯 AIGC 模型
const isTencentAigcModel = computed(() => {
  return currentModelConfig.value?.apiType === 'tencentaigc'
})

// Kling 高级选项 - 摄像机控制
const showKlingAdvancedOptions = ref(false)
const klingCameraEnabled = ref(props.data.klingCameraEnabled || false)  // 是否启用摄像机控制
const klingCameraType = ref(props.data.klingCameraType || '')  // 运镜类型
const klingCameraConfig = ref(props.data.klingCameraConfig || 'horizontal')  // simple 模式下的配置类型（6选1）
const klingCameraValue = ref(props.data.klingCameraValue || 0)  // simple 模式下的数值 [-10, 10]

// Kling 运镜类型选项
const KLING_CAMERA_TYPES = [
  { value: '', get label() { return translateUi('uiMessages.mf378166f5749') }, get description() { return translateUi('uiMessages.m3d5fd61af8df') } },
  { value: 'simple', get label() { return translateUi('uiMessages.m6c385147ff31') }, get description() { return translateUi('uiMessages.m2002e108a6b5') } },
  { value: 'down_back', get label() { return translateUi('uiMessages.md295419fc6cb') }, get description() { return translateUi('uiMessages.m373c50d9599c') } },
  { value: 'forward_up', get label() { return translateUi('uiMessages.mc7a5620490de') }, get description() { return translateUi('uiMessages.mad4e5d6355a3') } },
  { value: 'right_turn_forward', get label() { return translateUi('uiMessages.m4f440a3d8153') }, get description() { return translateUi('uiMessages.m148310fb656a') } },
  { value: 'left_turn_forward', get label() { return translateUi('uiMessages.m778ff2c1fedd') }, get description() { return translateUi('uiMessages.m04d1a60fd185') } }
]

// Kling simple 模式配置选项（6选1）
const KLING_CAMERA_CONFIGS = [
  { value: 'horizontal', get label() { return translateUi('uiMessages.m868ae9d70fc4') }, get description() { return translateUi('uiMessages.m832813996e05') } },
  { value: 'vertical', get label() { return translateUi('uiMessages.mef8991043c83') }, get description() { return translateUi('uiMessages.m868eafff6b31') } },
  { value: 'pan', get label() { return translateUi('uiMessages.m18998965e4d8') }, get description() { return translateUi('uiMessages.mee208883337a') } },
  { value: 'tilt', get label() { return translateUi('uiMessages.ma44ebae5a8c3') }, get description() { return translateUi('uiMessages.m66be6024003b') } },
  { value: 'roll', get label() { return translateUi('uiMessages.mb1bffae797fc') }, get description() { return translateUi('uiMessages.me98f81c5020e') } },
  { value: 'zoom', get label() { return translateUi('uiMessages.m069090904c7d') }, get description() { return translateUi('uiMessages.ma333f7cd7167') } }
]

// Kling 2.6+ 音频相关选项
const klingVoiceList = ref(props.data.klingVoiceList || [])  // 音色列表（最多2个）
const klingVoiceInput = ref('')  // 音色ID输入框

// 检测是否是 Kling 2.6+ 版本（支持音频 sound 参数）
// 仅按模型 name 匹配，2.5 及以下不支持 sound 参数
const isKling26Plus = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  if (!modelName.includes('kling')) return false
  // 匹配 2.6、2-6、3.0、3-0、v3 等版本号
  return modelName.includes('2.6') || 
    modelName.includes('2-6') ||
    modelName.includes('3.0') ||
    modelName.includes('3-0') ||
    modelName.includes('v3')
})

// 检测是否是 Kling Pro 模式（只有 Pro 模式支持生成声音）
const isKlingProMode = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  // 检测模型名称中是否包含 pro
  return modelName.includes('kling') && modelName.includes('pro')
})

// Kling 2.6+ 声音开关（默认开启，仅 isKling26Plus 时生效）
const klingSoundEnabled = ref(props.data.klingSoundEnabled ?? true)

const isCozeVideoSwapModel = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  return currentModelConfig.value?.apiType === 'coze-video-swap' || modelName.includes('coze-video-swap')
})

const isPerSecondBilling = computed(() => {
  return currentModelConfig.value?.isPerSecondBilling === true ||
    currentModelConfig.value?.pricingMode === 'per_second'
})

// 检测是否是 Kling 动作迁移模型（Motion Control）
const isKlingMotionControl = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  return (modelName.includes('kling') && modelName.includes('motion')) ||
    isCozeVideoSwapModel.value ||
    currentModelConfig.value?.isMotionControl === true
})

// Kling 动作迁移相关参数
const klingMotionVideoUrl = ref(props.data.klingMotionVideoUrl || '')  // 参考视频URL
const klingMotionMode = ref(props.data.klingMotionMode || 'std')  // std 或 pro
const klingMotionVideoError = ref('')  // 视频验证错误信息
const klingMotionVideoDuration = ref(0)  // 参考视频时长（秒）
const klingMotionVideoLoading = ref(false)  // 视频加载中

// ==================== Seedance 模型相关 ====================
// 检测是否是豆包 Seedance 模型
const isHappyHorseModel = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  const apiType = currentModelConfig.value?.apiType || ''
  return apiType === 'happyhorse' || modelName.includes('happyhorse') || modelName.includes('happy-horse')
})

const isByteforVideoModel = computed(() => {
  const fields = [
    currentModelConfig.value?.apiType,
    currentModelConfig.value?.apiBase,
    currentModelConfig.value?.provider,
    currentModelConfig.value?.name,
    currentModelConfig.value?.displayName,
    currentModelConfig.value?.actualModel,
    selectedModel.value
  ]

  return fields.some(value => {
    if (value === undefined || value === null) return false
    const normalized = String(value).toLowerCase()
    return normalized.includes('bytefor') || normalized.includes('byteforapi')
  })
})

const isSeedanceModel = computed(() => {
  const modelName = selectedModel.value?.toLowerCase() || ''
  const apiType = currentModelConfig.value?.apiType || ''
  if (isByteforVideoModel.value) return false
  if (isSeedanceSd2VideoModel(currentModelConfig.value) || apiType === 'seedance-openapi-pro') return true
  if (['seedance-2.0', 'ant', 'happyhorse'].includes(apiType)) return false
  return modelName.includes('seedance') || apiType === 'seedance' || isHappyHorseModel.value
})

const isSeedanceOpenApiProModel = computed(() => currentModelConfig.value?.apiType === 'seedance-openapi-pro')

// 检测是否是 Seedance 2.0 模型（支持6种模式）
const isSeedance2Model = computed(() => {
  return isSeedanceSd2VideoModel(currentModelConfig.value) ||
    isSeedanceOpenApiProModel.value ||
    currentModelConfig.value?.apiType === 'seedance-2.5'
})

// Seedance 2.5 历史配置缺字段时按模型 ID 回退到 30 图 / 10 视频 / 10 音频。
const seedance2Limits = computed(() => resolveSeedance2Limits(currentModelConfig.value))

// Seedance 2.0 模式选择
const selectedSeedance2Mode = ref(props.data.seedance2Mode || 'text2video')
const seedanceResolution = ref(props.data.seedanceResolution || '720p')
const supportsSeedanceDraft = computed(() => !isFly4kSeedanceModel(currentModelConfig.value) &&
  (currentModelConfig.value?.apiType === 'seedance-2.5' ||
    (currentModelConfig.value?.apiType === 'seedance-2.0' && isSeedance25Model(currentModelConfig.value))))
const seedanceDraftEnabled = computed(() => supportsSeedanceDraft.value && props.data.seedanceDraftEnabled === true)
const savingSeedanceDraft = ref(false)
let didInitializeSeedance2Mode = Boolean(props.data.seedance2Mode)

// Seedance 2.5 编辑模式：每秒积分单价
// 优先读 resolutionPricing（9000「输出分辨率显示配置」配的字段，与后端 getEnabledVideoResolutionPricing 一致），
// 回退 seedanceConfig.resolutionCosts（旧字段，全 15，仅为兼容历史配置）。
const seedanceCostPerSecond = computed(() => {
  if (!isSeedance2Model.value) return 0
  const pricing = currentModelConfig.value?.resolutionPricing
  if (pricing && typeof pricing === 'object') {
    const entry = resolveVideoResolutionPricing(pricing, seedanceResolution.value)
    if (entry && Number.isFinite(entry.costPerSecond) && entry.costPerSecond >= 0) return entry.costPerSecond
  }
  const resolutionCosts = currentModelConfig.value?.seedanceConfig?.resolutionCosts
  if (!resolutionCosts || typeof resolutionCosts !== 'object') return 0
  const normalize = value => String(value || '').trim().toLowerCase()
  const normalizedResolution = normalize(seedanceResolution.value)
  const matchingKey = Object.keys(resolutionCosts).find(key => normalize(key) === normalizedResolution)
  if (!matchingKey) return 0
  const rate = Number(resolutionCosts[matchingKey])
  return Number.isFinite(rate) && rate >= 0 ? rate : 0
})

// Seedance 2.5 编辑模式：是否走「自动长预扣 10s 多退少补」（video_edit / multimodal_ref auto）
const isSeedancePrePaidBilling = computed(() => {
  if (!isSeedance2Model.value) return false
  // video_edit 模式后端永远预扣 10s（videos.legacy.txt:581-585），基于 mode 即时判定，不依赖 watch 异步修正 duration
  if (selectedSeedance2Mode.value === 'video_edit') return true
  // 多模态参考仅选择自动时长时预扣；固定时长按用户选择计费。
  return String(selectedDuration.value) === '-1'
})

const seedance25ModeConstraints = computed(() => (
  getSeedance25ModeConstraints(currentModelConfig.value, selectedSeedance2Mode.value)
))

const MODE_TO_SD2_MODE = {
  t2v: 'text2video',
  i2v: 'image2video_first',
  a2v: 'multimodal_ref'
}

function getDefaultSeedance2ModeForModel(modelConfig) {
  const defaultMode = modelConfig?.defaultSeedance2Mode || modelConfig?.seedanceConfig?.defaultMode
  if (defaultMode) return defaultMode
  const defaultVideoMode = modelConfig?.defaultVideoMode || modelConfig?.happyHorseConfig?.defaultVideoMode
  return MODE_TO_SD2_MODE[defaultVideoMode] || 'text2video'
}

function getFirstAvailableMode(preferredMode, availableModes, fallback = 'text2video') {
  return pickConfiguredSubmode(preferredMode, availableModes, fallback)
}

const SEEDANCE2_MODES = [
  { value: 'text2video', get label() { return translateUi('canvas.nodeTypes.textToVideo') }, get desc() { return translateUi('uiMessages.m7b312d899ff1') }, needsImage: false, needsVideo: false },
  { value: 'image2video_first', get label() { return translateUi('uiMessages.m0eee51419641') }, get desc() { return translateUi('uiMessages.me15d3718fe27') }, needsImage: true, needsVideo: false, maxImages: 1 },
  { value: 'image2video_first_last', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, get desc() { return translateUi('uiMessages.m9e20659387ae') }, needsImage: true, needsVideo: false, maxImages: 2 },
  { value: 'multimodal_ref', get label() { return translateUi('uiMessages.m5d7b7e77768b') }, get desc() { return translateUi('uiMessages.mdfdb839e05d9') }, needsImage: false, needsVideo: false, maxImages: 9 },
  { value: 'video_edit', get label() { return translateUi('common.edit') }, get desc() { return translateUi('uiMessages.md80de9eba738') }, needsImage: false, needsVideo: true },
  { value: 'video_extend', get label() { return translateUi('uiMessages.m2895115abd8a') }, get desc() { return translateUi('uiMessages.m85d8cd6c0835') }, needsImage: false, needsVideo: true }
]

const supportedModesConfig = computed(() => {
  return currentModelConfig.value?.seedanceConfig?.supportedModes ||
    currentModelConfig.value?.happyHorseConfig?.supportedModes ||
    null
})

const seedance2Modes = computed(() => {
  const modes = SEEDANCE2_MODES.filter(mode => {
    if (!supportedModesConfig.value) return true
    return supportedModesConfig.value[mode.value] !== false
  })
  return (modes.length > 0 ? modes : SEEDANCE2_MODES).map(mode => {
    if (mode.value === 'multimodal_ref') {
      return {
        ...mode,
        maxImages: seedance2Limits.value.maxImages,
        get desc() { return translateUi('uiMessages.m1f6ee3977b81', { value1: (seedance2Limits.value.maxImages), value2: (seedance2Limits.value.maxVideos), value3: (seedance2Limits.value.maxAudios) }) }
      }
    }
    if (mode.value === 'video_extend') {
      return { ...mode, get desc() { return translateUi('uiMessages.m56431468c684', { value1: (seedance2Limits.value.maxVideos) }) } }
    }
    return mode
  })
})

const currentSeedance2ModeConfig = computed(() => {
  return seedance2Modes.value.find(m => m.value === selectedSeedance2Mode.value) || seedance2Modes.value[0] || SEEDANCE2_MODES[0]
})

// MiniMax H3 官方直连（minimax-h3）模式选择
const isAtlasCloudVideoModel = computed(() => String(currentModelConfig.value?.apiType || '').startsWith('atlascloud-video'))
const isMinimaxH3Model = computed(() => ['minimax-h3', 'rh-h3-enhanced'].includes(currentModelConfig.value?.apiType) || isAtlasCloudVideoModel.value)

const selectedMinimaxH3Mode = ref(props.data.minimaxH3Mode || '')
const minimaxH3Resolution = ref(props.data.minimaxH3Resolution || '')
let didInitializeMinimaxH3Mode = Boolean(props.data.minimaxH3Mode)

const MINIMAX_H3_MODES = [
  { value: 'text2video', get label() { return translateUi('canvas.nodeTypes.textToVideo') }, get desc() { return translateUi('uiMessages.m7b312d899ff1') }, needsImage: false, maxImages: 0 },
  { value: 'image2video_first', get label() { return translateUi('canvas.nodeTypes.imageToVideo') }, get desc() { return translateUi('uiMessages.mf88b41d276f2') }, needsImage: true, maxImages: 1 },
  { value: 'multimodal_ref', get label() { return translateUi('uiMessages.ma57e31487279') }, get desc() { return translateUi('uiMessages.mb0e6fe236557') }, needsImage: false, maxImages: 9 }
]

const minimaxH3Modes = computed(() => {
  const supported = currentModelConfig.value?.minimaxConfig?.supportedModes || {}
  const modes = MINIMAX_H3_MODES.filter(mode => supported[mode.value] !== false)
  return modes.length > 0 ? modes : MINIMAX_H3_MODES
})

const minimaxH3DefaultMode = computed(() => {
  const configured = currentModelConfig.value?.minimaxConfig?.defaultMode || currentModelConfig.value?.defaultMinimaxH3Mode
  if (configured && minimaxH3Modes.value.some(m => m.value === configured)) return configured
  return minimaxH3Modes.value[0]?.value || 'image2video_first'
})

const currentMinimaxH3ModeConfig = computed(() => {
  return minimaxH3Modes.value.find(m => m.value === selectedMinimaxH3Mode.value) || minimaxH3Modes.value[0] || MINIMAX_H3_MODES[0]
})

// Wan 3.0 模式选择
const isWan3Model = computed(() => ['wan3', 'atlascloud-wan3', 'wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(currentModelConfig.value?.apiType))
const isOfficialWan3Model = computed(() => currentModelConfig.value?.apiType === 'wan3')
const isRouterBeeWan3Model = computed(() => currentModelConfig.value?.apiType === 'routerbee-wan3')
const grsaiSeed = ref(props.data.grsaiSeed ?? '')
const grsaiAudio = ref(props.data.grsaiAudio ?? null)
const grsaiReferenceTaskType = ref(props.data.grsaiReferenceTaskType ?? '')
const grsaiLimits = computed(() => getGrsaiVideoLimits(currentModelConfig.value))
const grsaiAudioEnabled = computed({
  get: () => grsaiAudio.value ?? currentModelConfig.value?.wan3Config?.audio ?? true,
  set: value => { grsaiAudio.value = value }
})
watch([grsaiSeed, grsaiAudio, grsaiReferenceTaskType], ([seed, audio, referenceTaskType]) => {
  canvasStore.updateNodeData(props.id, { grsaiSeed: seed, grsaiAudio: audio, grsaiReferenceTaskType: referenceTaskType })
})
const selectedWan3Mode = ref(props.data.wan3Mode || 'text2video')
const wan3PromptExtend = ref(props.data.wan3PromptExtend === true)
const showWan3AdvancedOptions = ref(false)

function normalizeRouterBeeWan3Mode(mode) {
  if (mode === 'image2video_first') return 'image2video'
  if (mode === 'image2video_first_last') return 'first_last_frame'
  return ROUTERBEE_WAN3_MODES.some(item => item.value === mode) ? mode : 'text2video'
}

const selectedRouterBeeWan3Mode = ref(normalizeRouterBeeWan3Mode(
  props.data.routerbeeWan3Mode || props.data.wan3Mode || 'text2video'
))
const currentRouterBeeWan3ModeConfig = computed(() => (
  ROUTERBEE_WAN3_MODES.find(item => item.value === selectedRouterBeeWan3Mode.value) || ROUTERBEE_WAN3_MODES[0]
))
const wan3File = ref(props.data.wan3File || null)
const wan3Link = ref(props.data.wan3Link || '')
const wan3AttachmentPanel = ref('')
const wan3LinkDraft = ref(wan3Link.value)
const wan3FileInputRef = ref(null)
const wan3FileUploading = ref(false)
const wan3DocumentDragOver = ref(false)

const WAN3_DOCUMENT_CONTENT_TYPES = Object.freeze({
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.key': 'application/vnd.apple.keynote',
  '.pages': 'application/vnd.apple.pages',
  '.numbers': 'application/vnd.apple.numbers',
  '.md': 'text/markdown'
})
const WAN3_DOCUMENT_ACCEPT = Object.keys(WAN3_DOCUMENT_CONTENT_TYPES).join(',')
const isWan3AttachmentMode = computed(() => ['file', 'link'].includes(selectedWan3Mode.value))

function selectWan3AttachmentMode(mode) {
  selectedWan3Mode.value = mode
}

function toggleWan3AttachmentPanel(panel) {
  if (wan3AttachmentPanel.value === panel) {
    wan3AttachmentPanel.value = ''
    return
  }

  selectWan3AttachmentMode(panel)
  if (panel === 'link') wan3LinkDraft.value = wan3Link.value
  wan3AttachmentPanel.value = panel
}

function triggerWan3DocumentPicker() {
  nextTick(() => wan3FileInputRef.value?.click())
}

function clearWan3Document() {
  wan3File.value = null
}

function addWan3Link() {
  const link = wan3LinkDraft.value.trim()
  if (!link) return

  wan3Link.value = link
  wan3AttachmentPanel.value = ''
}

async function uploadWan3Document(file) {
  if (!file) return

  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  const contentType = WAN3_DOCUMENT_CONTENT_TYPES[extension]
  if (!contentType) {
    await showAlert(translateUi('uiMessages.m4a105c09dca8'), translateUi('uiMessages.m24cd1a8c47de'))
    return
  }
  if (file.size > 100 * 1024 * 1024) {
    await showAlert(translateUi('uiMessages.m364b7866badc'), translateUi('uiMessages.m5bfcab76a601'))
    return
  }

  wan3FileUploading.value = true
  try {
    const uploadFile = file.type === contentType
      ? file
      : new File([file], file.name, { type: contentType, lastModified: file.lastModified })
    const uploaded = await uploadCanvasDocument(uploadFile, { nodeId: props.id, tabId: canvasStore.activeTabId })
    if (uploaded.status !== 'completed' || !uploaded.url) {
      throw new Error(translateUi('uiMessages.m9fa18284e979'))
    }
    wan3File.value = { url: uploaded.url, name: file.name, size: file.size }
    wan3Link.value = ''
    showToast(translateUi('uiMessages.m380a52a739ba'), 'success')
  } catch (error) {
    await showAlert(error.message || translateUi('uiMessages.mb73a9315f7d8'), translateUi('errors.uploadFailed'))
  } finally {
    wan3FileUploading.value = false
  }
}

async function handleWan3DocumentFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  await uploadWan3Document(file)
}

async function handleWan3DocumentDrop(event) {
  wan3DocumentDragOver.value = false
  await uploadWan3Document(event.dataTransfer?.files?.[0])
}

// Wan 2.7 模式选择（对齐 Seedance 2.0）
const isWanModel = computed(() => isWanVideoModel(currentModelConfig.value))
const selectedWanMode = ref(props.data.wanMode || 't2v')
const selectedWanAnimateMode = ref(props.data.wanAnimateMode || 'wan-std')
const wanAnimateModeOptions = [
  { value: 'wan-std', get label() { return translateUi('directorStudio.cameraPresets.standard') } },
  { value: 'wan-pro', get label() { return translateUi('uiMessages.m349b21c03d6a') } }
]

const wanSupportedModesConfig = computed(() => {
  return currentModelConfig.value?.wanConfig?.supportedModes || null
})

const wanModes = computed(() => {
  return getWanModesForConfig(wanSupportedModesConfig.value)
})

const currentWanModeConfig = computed(() => {
  return wanModes.value.find(m => m.value === selectedWanMode.value) || wanModes.value[0] || WAN_MODES[0]
})

// Seedance 高级选项显示控制
const savingAutoReview = ref(false)
const assetReviewProvider = computed(() => {
  getTenantConfigVersion()
  return tenantConfig.video_models?.find(model => model.name === selectedModel.value)?.assetReviewProvider || ''
})
// 已接通渠道默认自动过审，用户偏好优先于旧节点设置。
const autoReviewConnected = computed(() => isAutoReviewConnected(assetReviewProvider.value))
const autoReviewMaterials = computed(() => {
  return getAutoReviewMaterials(assetReviewProvider.value, selectedModel.value, props.data?.autoReviewMaterials, userInfo?.value?.preferences)
})

async function setAutoReviewMaterials(event) {
  const enabled = event.target.checked
  event.target.checked = autoReviewMaterials.value
  if (savingAutoReview.value) return
  savingAutoReview.value = true
  const model = selectedModel.value
  try {
    const preferences = userInfo?.value?.preferences || {}
    const updatedPreferences = {
      ...preferences,
      canvas: { ...preferences.canvas, autoReviewMaterials: { ...preferences.canvas?.autoReviewMaterials, [model]: enabled } }
    }
    const result = await updateUserPreferences(updatedPreferences)
    if (!result?.success) throw new Error(translateUi('uiMessages.m7c54f60a9dff'))
    if (userInfo?.value) userInfo.value.preferences = updatedPreferences
  } catch (error) {
    showToast(error.message || translateUi('uiMessages.m144dacf3832f'), 'error')
  } finally { savingAutoReview.value = false }
}

const showSeedanceAdvancedOptions = ref(false)

// Seedance 音频相关选项
const seedanceSoundEnabled = ref(props.data.seedanceSoundEnabled !== false)

// 验证参考视频时长（最大30秒）
const validateMotionVideoUrl = async (url) => {
  if (!url) {
    klingMotionVideoError.value = ''
    klingMotionVideoDuration.value = 0
    return
  }
  
  klingMotionVideoLoading.value = true
  klingMotionVideoError.value = ''
  
  try {
    // 使用 HTML5 video 元素获取视频时长
    const video = document.createElement('video')
    video.preload = 'metadata'
    
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => {
        klingMotionVideoDuration.value = Math.ceil(video.duration)
        if (video.duration > 30) {
          klingMotionVideoError.value = translateUi('uiMessages.ma02e79eb125c', { value1: (Math.ceil(video.duration)) })
        } else {
          klingMotionVideoError.value = ''
        }
        resolve()
      }
      video.onerror = () => {
        klingMotionVideoError.value = translateUi('uiMessages.m4b806fede93b')
        reject(new Error('Video load failed'))
      }
      // 添加超时处理
      setTimeout(() => {
        if (!video.duration) {
          klingMotionVideoError.value = translateUi('uiMessages.m50160db351ce')
          reject(new Error('Video load timeout'))
        }
      }, 10000)
      video.src = url
    })
  } catch (e) {
    console.error('[VideoNode] 验证视频失败:', e)
  } finally {
    klingMotionVideoLoading.value = false
  }
}

// 监听参考视频URL变化，自动验证
watch(klingMotionVideoUrl, (newUrl) => {
  if (newUrl) {
    validateMotionVideoUrl(newUrl)
  } else {
    klingMotionVideoError.value = ''
    klingMotionVideoDuration.value = 0
  }
}, { immediate: true })

// 添加音色到列表
const addKlingVoice = () => {
  const voiceId = klingVoiceInput.value.trim()
  if (!voiceId) return
  if (klingVoiceList.value.length >= 2) {
    console.log('[VideoNode] Kling 音色列表已满（最多2个）')
    return
  }
  if (klingVoiceList.value.includes(voiceId)) {
    console.log('[VideoNode] Kling 音色已存在:', voiceId)
    return
  }
  klingVoiceList.value.push(voiceId)
  klingVoiceInput.value = ''
}

// 移除音色
const removeKlingVoice = (voiceId) => {
  const index = klingVoiceList.value.indexOf(voiceId)
  if (index > -1) {
    klingVoiceList.value.splice(index, 1)
  }
}

// 构建 Kling camera_control 参数
const buildKlingCameraControl = () => {
  if (!klingCameraEnabled.value || !klingCameraType.value) {
    return null
  }
  
  const result = {
    type: klingCameraType.value
  }
  
  // 如果是 simple 类型，需要添加 config
  if (klingCameraType.value === 'simple') {
    const config = {
      horizontal: 0,
      vertical: 0,
      pan: 0,
      tilt: 0,
      roll: 0,
      zoom: 0
    }
    // 设置选中的配置项的值
    config[klingCameraConfig.value] = klingCameraValue.value
    result.config = config
  }
  
  return result
}

// 构建 Kling voice_list 参数
const buildKlingVoiceList = () => {
  if (klingVoiceList.value.length === 0) {
    return null
  }
  return klingVoiceList.value.map(voiceId => ({ voice_id: voiceId }))
}

// 当前 Vidu 模式配置
const currentViduModeConfig = computed(() => {
  return VIDU_MODE_OPTIONS.find(m => m.value === viduMode.value) || VIDU_MODE_OPTIONS[0]
})

// Vidu 模式下的最大图片数量
const viduMaxImages = computed(() => {
  if (!isViduModel.value) return 9
  return currentViduModeConfig.value.maxImages
})

// ==================== VEO 模型相关 ====================
// 当前模型是否为 VEO 系列
const isVeoModel = computed(() => {
  return currentModelConfig.value?.isVeoModel === true
})

// VEO 图生视频模式选择
const veoMode = ref(props.data.veoMode || 'standard')  // fast, standard, components, pro

// VEO 清晰度选择
const veoResolution = ref(props.data.veoResolution || '1080p')

// VEO 模式选项（从模型配置获取）
const VEO_MODE_OPTIONS = computed(() => {
  return currentModelConfig.value?.veoModes || [
    { value: 'fast', get label() { return translateUi('uiMessages.me73a6863512c') }, get description() { return translateUi('uiMessages.m893819bb34b0') }, actualModel: 'veo3.1-fast', maxImages: 2, pointsCost: 80 },
    { value: 'standard', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, get description() { return translateUi('uiMessages.md5aea2920992') }, actualModel: 'veo3.1', maxImages: 2, pointsCost: 100 },
    { value: 'components', get label() { return translateUi('uiMessages.m0d99795be0dd') }, get description() { return translateUi('uiMessages.mfe8ba45f9518') }, actualModel: 'veo3.1-components', maxImages: 3, pointsCost: 120 },
    { value: 'pro', get label() { return translateUi('uiMessages.me57de3ba874e') }, get description() { return translateUi('uiMessages.m80a084036462') }, actualModel: 'veo3.1-pro', maxImages: 2, pointsCost: 150 }
  ]
})

// VEO 清晰度选项（从模型配置获取）
// 注意：普通 VEO 模型只支持 1080p，4K 选项已单独作为 VEO 4K 组
const VEO_RESOLUTION_OPTIONS = computed(() => {
  return filterResolutionDisplay(currentModelConfig.value?.veoResolutions || [
    { value: '1080p', label: '1080P', extraCost: 0 }
  ])
})

// 当前 VEO 模式配置
const currentVeoModeConfig = computed(() => {
  return VEO_MODE_OPTIONS.value.find(m => m.value === veoMode.value) || VEO_MODE_OPTIONS.value[0]
})

// 🔧 当前模式支持的清晰度选项（fast 模式不支持 4K）
const availableVeoResolutions = computed(() => {
  if (!isVeoModel.value) return []
  const allResolutions = VEO_RESOLUTION_OPTIONS.value
  const currentMode = currentVeoModeConfig.value
  
  // 如果当前模式有 supportedResolutions 限制，过滤
  if (currentMode.supportedResolutions && Array.isArray(currentMode.supportedResolutions)) {
    return allResolutions.filter(r => currentMode.supportedResolutions.includes(r.value))
  }
  return allResolutions
})

// VEO 模式下的最大图片数量
const veoMaxImages = computed(() => {
  if (!isVeoModel.value) return 9
  return currentVeoModeConfig.value.maxImages
})

// 获取 VEO 实际要使用的模型名称
const veoActualModel = computed(() => {
  if (!isVeoModel.value) return selectedModel.value
  return currentVeoModeConfig.value.actualModel || selectedModel.value
})

// ==================== Kling O1 整合模型相关 ====================
// 当前模型是否为 Kling O1 整合模型
const isKlingO1Model = computed(() => {
  return !!currentModelConfig.value?.isKlingO1Model
})

// Kling O1 模式选择
const selectedKlingO1Mode = ref(props.data.klingO1Mode || 'text2video')

// Kling O1 可用模式列表
const klingO1Modes = computed(() => {
  return currentModelConfig.value?.klingO1Modes || []
})

// 当前选中的 Kling O1 模式配置对象
const currentKlingO1ModeConfig = computed(() => {
  return klingO1Modes.value.find(m => m.value === selectedKlingO1Mode.value) || klingO1Modes.value[0] || {}
})

// 获取 Kling O1 实际要使用的模型名称
const klingO1ActualModel = computed(() => {
  if (!isKlingO1Model.value) return selectedModel.value
  return currentKlingO1ModeConfig.value?.actualModel || selectedModel.value
})

// O1 是否保留视频原声
const omniKeepSound = ref(props.data.omniKeepSound || 'yes')

// ========== Kling v3 Omni 全能视频 ==========
// 当前模型是否为 Kling v3 Omni 整合模型
const isKlingV3OmniModel = computed(() => {
  return !!currentModelConfig.value?.isKlingV3OmniModel ||
    currentModelConfig.value?.apiType === 'kling-v3-omni'
})

// Kling v3 Omni 模式选择
const selectedKlingV3OmniMode = ref(props.data.klingV3OmniMode || 'text2video')

function getDefaultKlingV3OmniModes(modelConfig = {}) {
  const actualModel = modelConfig.value || modelConfig.name || selectedModel.value
  return [
    { value: 'text2video', label: translateUi('canvas.nodeTypes.textToVideo'), subMode: 'text2video', actualModel, maxImages: 0, description: translateUi('uiMessages.mad66a5f2c57c') },
    { value: 'image2video', label: translateUi('canvas.nodeTypes.imageToVideo'), subMode: 'image2video', actualModel, maxImages: 1, description: translateUi('uiMessages.mf2cacb4b6316') },
    { value: 'first_last_frame', label: translateUi('uiMessages.ma44f24ac18b3'), subMode: 'first_last_frame', actualModel, maxImages: 2, description: translateUi('uiMessages.m84ef40b46c16') },
    { value: 'subject_control', label: translateUi('uiMessages.med8546148e1e'), subMode: 'subject_control', actualModel, maxImages: 7, description: translateUi('uiMessages.m599cbd6ea4af') },
    { value: 'video_reference', label: translateUi('uiMessages.mc85d51e6e4b6'), subMode: 'video_reference', actualModel, maxImages: 4, description: translateUi('uiMessages.mbfdce0e7f7c4') },
    { value: 'multi_shot', label: translateUi('uiMessages.m4d5610ea36d3'), subMode: 'multi_shot', actualModel, maxImages: 7, description: translateUi('uiMessages.m50498b4b957e') }
  ]
}

// Kling v3 Omni 可用模式列表
const klingV3OmniModes = computed(() => {
  const modes = currentModelConfig.value?.klingV3OmniModes
  return Array.isArray(modes) && modes.length > 0
    ? modes
    : (isKlingV3OmniModel.value ? getDefaultKlingV3OmniModes(currentModelConfig.value) : [])
})

// 当前选中的 Kling v3 Omni 模式配置对象
const currentKlingV3OmniModeConfig = computed(() => {
  return klingV3OmniModes.value.find(m => m.value === selectedKlingV3OmniMode.value) || klingV3OmniModes.value[0] || {}
})

// 获取 Kling v3 Omni 实际要使用的模型名称
const klingV3OmniActualModel = computed(() => {
  if (!isKlingV3OmniModel.value) return selectedModel.value
  return currentModelConfig.value?.value || selectedModel.value
})

// 获取当前选中的模型对象
const currentModelConfig = computed(() => {
  return models.value.find(m => m.value === selectedModel.value) || {}
})

// 输出分辨率显示配置：后台勾选的分辨率仅展示已启用的档位；
// 未配置（undefined/null）时不限制；显式空数组 = 全部隐藏（前端不展示分辨率选择）
// 兼容对象（{ value, label }）与纯字符串两种选项形式
function filterResolutionDisplay(options) {
  const display = currentModelConfig.value?.displayResolutions
  if (display === undefined || display === null) return options
  const displaySet = new Set(display.map(value => String(value).toLowerCase()))
  return options.filter(option => {
    const value = typeof option === 'string' ? option : option?.value
    return displaySet.has(String(value ?? '').toLowerCase())
  })
}

const genericVideoResolution = ref(props.data.videoResolution || '')

const genericVideoResolutionOptions = computed(() => {
  return filterResolutionDisplay(getEnabledVideoResolutionOptions(currentModelConfig.value?.resolutionPricing)
    .map(value => ({ value, label: String(value).toUpperCase() }))
  )
})

function syncGenericVideoResolution(value) {
  genericVideoResolution.value = value
  if (isSeedance2Model.value) seedanceResolution.value = value
  else if (isMinimaxH3Model.value) minimaxH3Resolution.value = value
  else if (isViduModel.value) viduResolution.value = value
  else if (isVectorEngineJsonModel.value) vectorengineResolution.value = value
  else if (isRunningHubAiAppVideoModel.value) runningHubResolution.value = value
  else if (isMinimaxHailuoModel.value) minimaxHailuoResolution.value = value
  else if (isVeoModel.value) veoResolution.value = value
}

const minimaxH3ResolutionOptions = computed(() => {
  if (!isMinimaxH3Model.value) return []
  if (isAtlasCloudVideoModel.value) {
    const configured = getEnabledVideoResolutionOptions(currentModelConfig.value?.resolutionPricing)
    return filterResolutionDisplay(configured.length > 0 ? configured : ['768P', '2K'])
      .map(value => ({ value, label: String(value).toUpperCase() }))
  }
  const minimaxConfig = currentModelConfig.value?.minimaxConfig || {}
  const configuredResolutions = Array.isArray(minimaxConfig.resolutions) && minimaxConfig.resolutions.length > 0
    ? minimaxConfig.resolutions
    : Object.keys(minimaxConfig.resolutionCosts || {})
  const fallbackResolution = minimaxConfig.resolution || currentModelConfig.value?.resolution || '2K'
  const resolutions = configuredResolutions.length > 0 ? configuredResolutions : [fallbackResolution]
  return filterResolutionDisplay(resolutions).map(value => ({
    value: String(value),
    label: String(value).toUpperCase()
  }))
})

// 后台显示配置不含当前分辨率时，重置到可展示档位（1080P 优先）
// 注意：必须放在 currentModelConfig 声明之后，否则 immediate 求值会触发 TDZ
watch([selectedModel, viduDisplayResolutions], () => {
  const options = viduDisplayResolutions.value
  if (options.length === 0) return
  if (!options.includes(viduResolution.value)) {
    viduResolution.value = options.includes('1080p') ? '1080p' : options[0]
  }
}, { immediate: true })

watch(minimaxH3Modes, (modes) => {
  const defaultMode = minimaxH3DefaultMode.value
  if (!didInitializeMinimaxH3Mode && isMinimaxH3Model.value) {
    selectedMinimaxH3Mode.value = pickInitialSubmode(props.data.minimaxH3Mode, defaultMode, modes)
    didInitializeMinimaxH3Mode = true
    return
  }
  if (!modes.some(mode => mode.value === selectedMinimaxH3Mode.value)) {
    selectedMinimaxH3Mode.value = pickConfiguredSubmode(defaultMode, modes)
  }
}, { immediate: true })

watch([selectedModel, minimaxH3ResolutionOptions], () => {
  if (!isMinimaxH3Model.value) return
  const options = minimaxH3ResolutionOptions.value.map(option => option.value)
  if (options.length === 0) return
  const defaultResolution = String(currentModelConfig.value?.minimaxConfig?.resolution || '2K')
  if (!options.includes(minimaxH3Resolution.value)) {
    minimaxH3Resolution.value = options.includes(defaultResolution) ? defaultResolution : options[0]
  }
}, { immediate: true })

const isRunningHubAiAppVideoModel = computed(() => {
  const apiType = currentModelConfig.value?.apiType
  return apiType === 'runninghub-ai-app-video' || apiType === 'runninghub-ai-app-video-v31'
})

// RunningHub 全能视频 V3.1：六种生成模式（与视频生成页快速模板一致）
const RUNNINGHUB_V31_MODES = [
  { value: 't2v', get label() { return translateUi('canvas.nodeTypes.textToVideo') }, needsImages: 0, needsAudio: false },
  { value: 'i2v', get label() { return translateUi('uiMessages.mcba35bf1fba8') }, needsImages: 1, needsAudio: false },
  { value: 'first_last_frame', get label() { return translateUi('uiMessages.mffac1f54a210') }, needsImages: 2, needsAudio: false },
  { value: 'last_frame', get label() { return translateUi('uiMessages.m01d4729a767b') }, needsImages: 1, needsAudio: false },
  { value: 'multi_image', get label() { return translateUi('uiMessages.macf43c0bc42e') }, needsImages: 1, needsAudio: false },
  { value: 'image_audio', get label() { return translateUi('uiMessages.mac958a0778ba') }, needsImages: 1, needsAudio: true }
]
const isRunningHubAiAppVideoV31Model = computed(() => currentModelConfig.value?.apiType === 'runninghub-ai-app-video-v31')
const isLongCatModel = computed(() => currentModelConfig.value?.apiType === 'runninghub-longcat')
const isMotionTransferModel = computed(() => currentModelConfig.value?.apiType === 'runninghub-motion-transfer')
const motionTransferDuration = computed({
  get: () => props.data.motionTransferDuration || '',
  set: value => canvasStore.updateNodeData(props.id, { motionTransferDuration: value })
})
const motionTransferDefaultPrompt = '图片1中的人物模仿视频1中的人物动作姿势，将视频1中的人物和背景替换为图片1中的人物和背景，保留视频1的运镜效果，人物和背景是：'
watch(isMotionTransferModel, active => {
  if (active && !promptText.value) {
    promptText.value = motionTransferDefaultPrompt
    canvasStore.updateNodeData(props.id, { prompt: motionTransferDefaultPrompt })
  }
}, { immediate: true })

const longCatDuration = ref(props.data.longCatDuration || '')
const longCatAudioDuration = computed(() => Number(getUpstreamData().audioDuration) || 0)
watch(longCatDuration, value => canvasStore.updateNodeData(props.id, { longCatDuration: value }))

const v31Mode = ref(props.data.v31Mode || 't2v')
const v31ModeConfig = computed(() => RUNNINGHUB_V31_MODES.find(m => m.value === v31Mode.value) || RUNNINGHUB_V31_MODES[0])

const runningHubResolution = ref(props.data.resolution || '720p')

const runningHubResolutionOptions = computed(() => {
  if (!isRunningHubAiAppVideoModel.value) return []
  // RunningHub 全能视频 V3.1 固定 480p 输出，不提供分辨率选项
  if (currentModelConfig.value?.apiType === 'runninghub-ai-app-video-v31') return []
  const configuredOptions = currentModelConfig.value?.resolutionOptions
  const options = Array.isArray(configuredOptions) && configuredOptions.length > 0
    ? configuredOptions
    : ['720p', '1080p', '4k']
  return filterResolutionDisplay(options
    .map(option => {
      const value = typeof option === 'string' ? option : option?.value
      if (!value) return null
      return {
        value: String(value).toLowerCase(),
        label: typeof option === 'object' && option?.label ? option.label : String(value).toUpperCase()
      }
    })
    .filter(Boolean))
})

// ==================== MiniMax 海螺官方直连（minimax-hailuo）分辨率 ====================
// 分辨率选项与按分辨率计费来自 9000 租户后台（resolutionCosts / minimaxConfig），
// 未配置时按官方模型能力提供默认选项。
const isMinimaxHailuoModel = computed(() => {
  return currentModelConfig.value?.apiType === 'minimax-hailuo'
})

const minimaxHailuoResolution = ref(props.data.minimaxHailuoResolution || '')

// 官方分辨率/时长矩阵（https://platform.minimaxi.com/docs/api-reference/video-generation-i2v）
const minimaxHailuoDurationsByResolution = {
  '512P': [6, 10],
  '720P': [6],
  '768P': [6, 10],
  '1080P': [6]
}

const minimaxHailuoResolutionOptions = computed(() => {
  if (!isMinimaxHailuoModel.value) return []
  const configured = currentModelConfig.value?.resolutionCosts
  const configuredResolutions = configured && typeof configured === 'object'
    ? Object.keys(configured).filter(res => {
        const costs = configured[res]
        return costs && typeof costs === 'object' && Object.keys(costs).length > 0
      })
    : []
  if (configuredResolutions.length > 0) return filterResolutionDisplay(configuredResolutions)
  const model = String(currentModelConfig.value?.actualModel || currentModelConfig.value?.minimaxConfig?.model || '').toLowerCase()
  if (model.includes('i2v-01')) return filterResolutionDisplay(['720P'])
  if (model.includes('hailuo-02')) return filterResolutionDisplay(['512P', '768P', '1080P'])
  return filterResolutionDisplay(['768P', '1080P'])
})

const defaultMinimaxHailuoResolution = computed(() => {
  const options = minimaxHailuoResolutionOptions.value
  if (options.length === 0) return currentModelConfig.value?.minimaxConfig?.resolution || '1080P'
  const configuredDefault = currentModelConfig.value?.minimaxConfig?.resolution
  if (configuredDefault && options.includes(configuredDefault)) return configuredDefault
  return options[0]
})

watch([selectedModel, minimaxHailuoResolutionOptions], () => {
  if (!isMinimaxHailuoModel.value) return
  const options = minimaxHailuoResolutionOptions.value
  if (options.length > 0 && !options.includes(minimaxHailuoResolution.value)) {
    minimaxHailuoResolution.value = defaultMinimaxHailuoResolution.value
  }
}, { immediate: true })

watch(minimaxHailuoResolution, (resolution) => {
  if (!isMinimaxHailuoModel.value) return
  canvasStore.updateNodeData(props.id, { minimaxHailuoResolution: resolution })
})

watch([selectedModel, genericVideoResolutionOptions], () => {
  const options = genericVideoResolutionOptions.value.map(option => option.value)
  if (options.length > 0 && !options.includes(genericVideoResolution.value)) {
    syncGenericVideoResolution(options[0])
  }
}, { immediate: true })

const isHeygenModelSelected = computed(() => isHeygenModel(currentModelConfig.value))

const OMNI_MAX_REFERENCES = 7

function isOmniVideoModelName(value) {
  const normalized = String(value || '').trim().toLowerCase()
  return normalized === 'omni_flash-10s' || normalized.startsWith('omni_')
}

function getOmniModelCandidates(modelConfig, selectedValue) {
  return [
    selectedValue,
    resolveVideoRequestModel(modelConfig, selectedValue),
    modelConfig?.actualModel,
    modelConfig?.model,
    modelConfig?.name,
    modelConfig?.id,
    modelConfig?.otuapiConfig?.model
  ]
}

const isOmniVideoModel = computed(() => {
  return getOmniModelCandidates(currentModelConfig.value, selectedModel.value).some(isOmniVideoModelName)
})

function isKlingOfficialDurationModel(modelConfig = {}) {
  return modelConfig.apiType === 'kling-3-turbo' ||
    modelConfig.apiType === 'kling-v3-omni' ||
    modelConfig.isKlingV3OmniModel === true
}

const klingOfficialDurationOptions = Array.from({ length: 13 }, (_, index) => String(index + 3))

function normalizeKlingOfficialQuality(modelConfig = {}, value) {
  const apiType = modelConfig.apiType
  const klingConfig = modelConfig.klingConfig || {}

  if (apiType === 'kling-3-turbo') {
    const fallback = klingConfig.quality || klingConfig.resolution || modelConfig.quality || modelConfig.resolution || '720p'
    const normalized = String(value || fallback).trim().toLowerCase()
    return normalized === '1080p' ? '1080p' : '720p'
  }

  const fallback = klingConfig.quality || klingConfig.mode || modelConfig.quality || modelConfig.mode || 'std'
  const normalized = String(value || fallback).trim().toLowerCase()
  return ['std', 'pro', '4k'].includes(normalized) ? normalized : 'std'
}

const klingOfficialQualityOptions = computed(() => {
  const modelConfig = currentModelConfig.value || {}
  if (modelConfig.apiType === 'kling-3-turbo') {
    return [
      { value: '720p', label: '720P' },
      { value: '1080p', label: '1080P' }
    ]
  }

  if (modelConfig.apiType === 'kling-v3-omni' || modelConfig.isKlingV3OmniModel === true) {
    const options = [
      { value: 'std', label: 'std' },
      { value: 'pro', label: 'pro' },
      { value: '4k', label: '4K' }
    ]
    return selectedKlingV3OmniMode.value === 'video_reference'
      ? options.filter(option => option.value !== '4k')
      : options
  }

  return []
})

const klingOfficialRequestQuality = computed(() => {
  const modelConfig = currentModelConfig.value || {}
  if (modelConfig.apiType === 'kling-v3-omni' || modelConfig.isKlingV3OmniModel === true) {
    return normalizeKlingOfficialQuality(modelConfig)
  }
  return normalizeKlingOfficialQuality(modelConfig, selectedKlingOfficialQuality.value)
})

function buildOmniReferenceUrls(images = referenceImages.value, videos = referenceVideos.value) {
  const urls = []
  const add = value => {
    if (typeof value !== 'string') return
    const trimmed = value.trim()
    if (trimmed && !urls.includes(trimmed)) urls.push(trimmed)
  }

  images.forEach(add)
  videos.forEach(add)
  return urls.slice(0, OMNI_MAX_REFERENCES)
}

// 可用的时长选项（优先从模型配置的 durations 数组获取，兼容从 pointsCost 计算）
const availableDurations = computed(() => {
  const configuredDurations = currentModelConfig.value?.durations
  if (grsaiLimits.value) {
    const supported = Array.from({ length: grsaiLimits.value.maxDuration - 1 }, (_, index) => index + 2)
    const configured = configuredDurations?.filter(seconds => supported.includes(Number(seconds)))
    return configured?.length ? configured : supported
  }
  if (Array.isArray(configuredDurations)) {
    // 显式空数组表示该模型不提供时长选择；非空时尊重管理后台的具体配置。
    // MiniMax 海螺：分辨率限制可选时长（1080P 仅 6 秒，与 9000 后台显示一致）
    if (isMinimaxHailuoModel.value) {
      const resDurations = minimaxHailuoDurationsByResolution[minimaxHailuoResolution.value]
      if (Array.isArray(resDurations)) {
        const filtered = configuredDurations.filter(d => resDurations.includes(Number(d)))
        if (filtered.length > 0) return filtered.map(d => String(d))
      }
    }
    return configuredDurations
  }

  if (isKlingOfficialDurationModel(currentModelConfig.value)) {
    return klingOfficialDurationOptions
  }

  // 优先使用模型配置中的 durations 数组
  const modelDurations = currentModelConfig.value.durations
  if (modelDurations !== undefined && modelDurations !== null) {
    // 🔧 如果 durations 为空数组，表示该模型不支持时长选择（如 otuapi 模型）
    if (modelDurations.length === 0) {
      return []
    }
    return modelDurations
  }

  // 兼容：如果模型支持时长计费，从 pointsCost 对象计算
  if (currentModelConfig.value.hasDurationPricing) {
    const pointsCostObj = currentModelConfig.value.pointsCost
    if (typeof pointsCostObj === 'object') {
      return Object.keys(pointsCostObj).filter(key => key !== 'hd_extra').sort((a, b) => Number(a) - Number(b))
    }
  }

  // 默认返回常用时长选项
  return ['10', '15']
})

watch([currentModelConfig, selectedKlingV3OmniMode, klingOfficialQualityOptions], () => {
  if (!isKlingOfficialDurationModel(currentModelConfig.value)) return
  const options = klingOfficialQualityOptions.value.map(option => option.value)
  const normalized = normalizeKlingOfficialQuality(currentModelConfig.value, selectedKlingOfficialQuality.value)
  const nextQuality = options.includes(normalized) ? normalized : (options[0] || normalized)
  if (selectedKlingOfficialQuality.value !== nextQuality) {
    selectedKlingOfficialQuality.value = nextQuality
  }
}, { immediate: true })

watch(seedance2Modes, (modes) => {
  const defaultMode = getDefaultSeedance2ModeForModel(currentModelConfig.value)
  if (!didInitializeSeedance2Mode && isSeedance2Model.value) {
    selectedSeedance2Mode.value = pickInitialSubmode(props.data.seedance2Mode, defaultMode, modes)
    didInitializeSeedance2Mode = true
    return
  }
  if (!modes.some(mode => mode.value === selectedSeedance2Mode.value)) {
    selectedSeedance2Mode.value = getFirstAvailableMode(defaultMode, modes)
  }
}, { immediate: true })

watch(seedance25ModeConstraints, () => {
  if (seedance25ModeConstraints.value?.ratio && selectedAspectRatio.value !== seedance25ModeConstraints.value.ratio) {
    selectedAspectRatio.value = seedance25ModeConstraints.value.ratio
  }
}, { immediate: true })

const aspectRatios = [
  { value: '16:9', get label() { return translateUi('uiMessages.mad2164a05f00') } },
  { value: '9:16', get label() { return translateUi('uiMessages.m30f5816508c2') } },
  { value: '1:1', get label() { return translateUi('uiMessages.m5a2d829e4234') } },
  { value: '3:4', label: '3:4' },
  { value: '4:3', label: '4:3' },
  { value: '3:2', label: '3:2' },
  { value: '2:3', label: '2:3' },
  { value: '21:9', get label() { return translateUi('uiMessages.m811454bf5ef1') } }
]

const availableAspectRatios = computed(() => {
  const isZh = currentLanguage.value?.startsWith('zh')
  if (seedance25ModeConstraints.value?.ratio) {
    return [{
      value: seedance25ModeConstraints.value.ratio,
      displayLabel: isZh ? translateUi('uiMessages.m8f1f75950e38') : 'Auto'
    }]
  }
  // multimodal_ref（reference）官方不限制比例：既可选具体宽高比，也可选自适应 adaptive。
  // 在比例列表前补一个「自适应」选项，让用户能显式选 adaptive。
  const adaptiveOption = { value: 'adaptive', label: isZh ? translateUi('uiMessages.m8f1f75950e38') : 'Auto', displayLabel: isZh ? translateUi('uiMessages.m8f1f75950e38') : 'Auto' }
  const isMultimodalRef = seedance25ModeConstraints.value?.omniReferenceTaskType === 'reference'

  const configuredRatios = currentModelConfig.value?.aspectRatios
  if (!Array.isArray(configuredRatios)) {
    return isMultimodalRef ? [adaptiveOption, ...aspectRatios] : aspectRatios
  }

  const configuredValues = configuredRatios
    .map(ratio => typeof ratio === 'string' ? ratio : ratio?.value)
    .filter(Boolean)
  if (configuredValues.length === 0) return []

  const configuredSet = new Set(configuredValues)
  const matched = aspectRatios.filter(ratio => configuredSet.has(ratio.value))
  const showAdaptive = isMultimodalRef || configuredSet.has('adaptive')
  return showAdaptive ? [adaptiveOption, ...matched] : matched
})

// ========== 厂商分组下拉布局 ==========

// 按厂商分组的模型列表
const vendorGroups = computed(() => {
  const groups = []
  const groupMap = {}
  for (const m of models.value) {
    const vendorName = m.groupName || m.vendor || ''
    const logoValue = m.groupLogo || ''
    const key = vendorName || '__ungrouped__'
    if (!groupMap[key]) {
      groupMap[key] = {
        name: vendorName,
        logo: logoValue,
        models: []
      }
      groups.push(groupMap[key])
    } else {
      if (!groupMap[key].logo && logoValue) {
        groupMap[key].logo = logoValue
      }
    }
    groupMap[key].models.push(m)
  }
  return groups
})

// 当前选中的厂商（默认选第一个厂商）
const selectedVendor = ref(null)

// 当前厂商下的模型列表
const currentVendorModels = computed(() => {
  if (vendorGroups.value.length <= 1) return models.value
  const vendor = selectedVendor.value !== null
    ? selectedVendor.value
    : (vendorGroups.value[0]?.name || '')
  const group = vendorGroups.value.find(g => g.name === vendor)
  return group ? group.models : models.value
})

// 是否启用两栏布局（有多个厂商时才启用）
const useVendorLayout = computed(() => vendorGroups.value.length > 1)

// 时长选项（动态计算）
const durations = computed(() => {
  // video_edit 模式时长固定为「自动」(-1)，基于 mode ref 即时判定，不依赖异步加载的 seedance25ModeConstraints
  // （seedance2Limits.js: video_edit duration=-1 硬编码，后端永远预扣 10s）
  if (isSeedance2Model.value && selectedSeedance2Mode.value === 'video_edit') {
    return [{ value: '-1', get label() { return translateUi('imageGen.auto') } }]
  }
  // auto 时长：模型 seedanceConfig.autoDuration===true 时支持 auto（非 text2video）；或当前模式 constraints 标记 duration=-1
  const supportsAuto = isSeedance2Model.value && (
    seedance25ModeConstraints.value?.duration === -1
      || currentModelConfig.value?.seedanceConfig?.autoDuration === true
  )

  const sourceDurations = isWanModel.value
    ? getWanDurationOptions({
        modelDurations: availableDurations.value,
        mode: selectedWanMode.value,
        hasVideoReference: referenceVideos.value.length > 0
      })
    : availableDurations.value

  const secondOptions = sourceDurations.map(d => ({
    value: d,
    label: `${d}s`
  }))

  // auto 选项插到最前（在 1 秒前），text2video 模式不显示 auto（与现有约束一致）
  if (supportsAuto && selectedSeedance2Mode.value !== 'text2video') {
    return [{ value: '-1', get label() { return translateUi('imageGen.auto') } }, ...secondOptions]
  }
  return secondOptions
})

const seedanceResolutionOptions = computed(() => {
  if (!isSeedance2Model.value) return []
  // 优先 resolutionPricing 启用项（9000「输出分辨率显示配置」点亮的档位，与后端计费口径一致）
  const pricing = currentModelConfig.value?.resolutionPricing
  if (pricing && typeof pricing === 'object' && Object.keys(pricing).length > 0) {
    const enabled = getEnabledVideoResolutionOptions(pricing)
    if (enabled.length > 0) return enabled.map(value => ({ value, label: value.toUpperCase() }))
  }
  // 回退：seedanceConfig 旧字段
  const config = currentModelConfig.value?.seedanceConfig || {}
  return getSeedanceResolutionOptions({
    displayResolutions: currentModelConfig.value?.displayResolutions,
    resolutions: config.resolutions,
    resolutionCosts: config.resolutionCosts,
    defaultResolution: config.resolution || currentModelConfig.value?.seedanceOpenConfig?.defaultResolution
  }).map(value => ({ value, label: value.toUpperCase() }))
})

const videoParameterResolutionOptions = computed(() => {
  if (genericVideoResolutionOptions.value.length > 0) return genericVideoResolutionOptions.value
  if (isSeedance2Model.value) return seedanceResolutionOptions.value
  if (isMinimaxH3Model.value) return minimaxH3ResolutionOptions.value.map(value => ({ value: value.value, label: value.label }))
  if (isViduModel.value) {
    return viduDisplayResolutions.value.map(value => ({ value, label: value.toUpperCase() }))
  }
  if (isVectorEngineJsonModel.value) return vectorengineResolutionOptions.value
  if (isRunningHubAiAppVideoModel.value) return runningHubResolutionOptions.value
  if (isMinimaxHailuoModel.value) {
    return minimaxHailuoResolutionOptions.value.map(value => ({ value, label: value }))
  }
  if (isVeoModel.value) return availableVeoResolutions.value
  return []
})

const selectedVideoParameterResolution = computed({
  get() {
    if (genericVideoResolutionOptions.value.length > 0) return genericVideoResolution.value
    if (isSeedance2Model.value) return seedanceResolution.value
    if (isMinimaxH3Model.value) return minimaxH3Resolution.value
    if (isViduModel.value) return viduResolution.value
    if (isVectorEngineJsonModel.value) return vectorengineResolution.value
    if (isRunningHubAiAppVideoModel.value) return runningHubResolution.value
    if (isMinimaxHailuoModel.value) return minimaxHailuoResolution.value
    if (isVeoModel.value) return veoResolution.value
    return ''
  },
  set(value) {
    if (!videoParameterResolutionOptions.value.some(option => option.value === value)) return
    // 仅在样片模式开启且切离 480P 时需要同步保存（关闭样片）；样片关闭时直接本地更新，避免网络往返导致卡顿/选不中
    if (supportsSeedanceDraft.value && seedanceDraftEnabled.value && value !== '480p') {
      void setSeedanceDraftEnabled(false, value)
      return
    }
    if (genericVideoResolutionOptions.value.length > 0) syncGenericVideoResolution(value)
    else if (isSeedance2Model.value) seedanceResolution.value = value
    else if (isMinimaxH3Model.value) minimaxH3Resolution.value = value
    else if (isViduModel.value) viduResolution.value = value
    else if (isVectorEngineJsonModel.value) vectorengineResolution.value = value
    else if (isRunningHubAiAppVideoModel.value) runningHubResolution.value = value
    else if (isMinimaxHailuoModel.value) minimaxHailuoResolution.value = value
    else if (isVeoModel.value) veoResolution.value = value
  }
})

const showVideoParameterDuration = computed(() => {
  // RunningHub 全能视频 V3.1 按秒计费但支持 3-15 秒时长选择
  return (isRunningHubAiAppVideoV31Model.value || !isPerSecondBilling.value) && !isVeo3Model.value && !isKlingMotionControl.value && durations.value.length > 0
})

const hasVideoParameterMenu = computed(() => {
  return isMotionTransferModel.value || isLongCatModel.value || availableAspectRatios.value.length > 0 ||
    videoParameterResolutionOptions.value.length > 0 ||
    showVideoParameterDuration.value
})

watch([selectedModel, availableAspectRatios], () => {
  const options = availableAspectRatios.value.map(ratio => ratio.value)
  if (options.length === 0) {
    if (selectedAspectRatio.value) selectedAspectRatio.value = ''
    return
  }
  if (!options.includes(selectedAspectRatio.value)) {
    selectedAspectRatio.value = options[0]
  }
}, { immediate: true })

watch(selectedModel, () => {
  hasExplicitDurationSelection.value = false
})

// 模型配置是否已加载完成（空对象 = 异步配置尚未返回，此时 availableDurations 是兜底列表）
const isVideoModelConfigLoaded = () => {
  const config = currentModelConfig.value
  return !!config && Object.keys(config).length > 0
}

watch([selectedModel, availableDurations, isPerSecondBilling, isRunningHubAiAppVideoV31Model, seedance25ModeConstraints, selectedSeedance2Mode, currentModelConfig], () => {
  // video_edit 强制 auto(duration=-1)，基于 mode ref 即时判定（不依赖异步 constraints）
  if (isSeedance2Model.value && selectedSeedance2Mode.value === 'video_edit') {
    if (selectedDuration.value !== '-1') selectedDuration.value = '-1'
    return
  }
  // 按秒计费默认不选择固定时长；只有用户主动选择时才向后端传 duration。
  if (isPerSecondBilling.value && !isRunningHubAiAppVideoV31Model.value && !hasExplicitDurationSelection.value) {
    if (selectedDuration.value) selectedDuration.value = ''
    return
  }
  // 模型配置尚未加载完成时，不要用兜底时长列表覆盖节点已保存/已选的时长（避免 5s 被改成 10s）
  if (!isVideoModelConfigLoaded()) return
  // RunningHub 全能视频 V3.1：等模型配置加载后再取时长，避免使用配置加载前的兜底列表（如 10s）
  if (isRunningHubAiAppVideoV31Model.value) {
    const configuredDurations = currentModelConfig.value?.durations
    if (!Array.isArray(configuredDurations) || configuredDurations.length === 0) return
    const v31Options = configuredDurations.map(duration => String(duration))
    if (!v31Options.includes(String(selectedDuration.value))) {
      selectedDuration.value = v31Options[0]
    }
    return
  }
  // 普通分支：用 durations 计算后的实际选项（含 auto 的 '-1'）兜底迁移
  // 兼容旧画布 data.duration='10'（原 video_edit Auto 映射）→ 迁移到 '-1' 或首个具体值
  const allOptions = durations.value.map(option => String(option.value))
  if (allOptions.length === 0) {
    if (selectedDuration.value) selectedDuration.value = ''
    return
  }
  if (!allOptions.includes(String(selectedDuration.value))) {
    selectedDuration.value = allOptions[0]
  }
}, { immediate: true })

// 100% 卡住兜底：自动重试获取视频URL
let stuckRetryTimer = null
const STUCK_RETRY_DELAYS = [5000, 10000, 15000]
const MAX_STUCK_RETRIES = 3

function extractVideoUrl(result) {
  return getTaskMediaUrl(result, 'video')
}

function fetchCurrentVideoTaskStatus(taskId) {
  return fetchVideoTaskStatus(taskId, props.data, {
    getVideoHdTaskStatus,
    getVideoTaskStatus
  })
}

async function retryFetchVideoUrl(taskId, retryCount = 0) {
  if (retryCount >= MAX_STUCK_RETRIES) {
    console.error(`[VideoNode] 重试获取视频URL达到上限(${MAX_STUCK_RETRIES}次)，标记为错误: ${taskId}`)
    canvasStore.updateNodeData(props.id, {
      status: 'error',
      progress: null,
      error: translateUi('uiMessages.m1ba80e3ccdf9'),
      _failedTaskId: taskId
    })
    removeCompletedTask(taskId)
    return
  }

  const delay = STUCK_RETRY_DELAYS[retryCount] || 15000
  console.log(`[VideoNode] 等待 ${delay / 1000}s 后第${retryCount + 1}次重试获取视频URL: ${taskId}`)

  stuckRetryTimer = setTimeout(async () => {
    try {
      const result = await fetchCurrentVideoTaskStatus(taskId)
      const videoUrl = extractVideoUrl(result)

      if (videoUrl) {
        console.log(`[VideoNode] 重试成功，获取到视频URL: ${videoUrl.substring(0, 60)}`)
        canvasStore.updateNodeData(props.id, {
          status: 'success',
          progress: null,
          output: { type: 'video', url: videoUrl },
          taskId: taskId,
          soraTaskId: result?.task_id || taskId
        })
        removeCompletedTask(taskId)
      } else {
        retryFetchVideoUrl(taskId, retryCount + 1)
      }
    } catch (err) {
      console.warn(`[VideoNode] 重试获取视频URL失败(${retryCount + 1}/${MAX_STUCK_RETRIES}):`, err.message)
      retryFetchVideoUrl(taskId, retryCount + 1)
    }
  }, delay)
}

// 手动重新获取视频（用户点击按钮触发）
async function handleManualRetryFetch() {
  const taskId = props.data?.taskId || props.data?.soraTaskId || props.data?._failedTaskId
  if (!taskId) {
    showToast(translateUi('uiMessages.mbee5d183dfbb'), 'error')
    return
  }

  const isHD = isVideoHdTask(taskId, props.data)

  canvasStore.updateNodeData(props.id, {
    status: 'processing',
    progress: isHD ? translateUi('uiMessages.m8d847c3e1ee1') : translateUi('uiMessages.m3358a973fc5b'),
    error: null,
    _preserveRawVideoError: false
  })

  try {
    const result = await fetchCurrentVideoTaskStatus(taskId)
    const videoUrl = extractVideoUrl(result)

    if (videoUrl) {
      canvasStore.updateNodeData(props.id, {
        status: 'success',
        progress: null,
        output: {
          type: 'video',
          url: videoUrl,
          ...(isHD ? { sourceUrl: props.data?.sourceUrl } : {})
        },
        taskId: taskId,
        soraTaskId: result?.task_id || taskId,
        ...(isHD ? { pointsCost: result?.pointsCost || 0 } : {})
      })
      removeCompletedTask(taskId)
      showToast(isHD ? translateUi('uiMessages.m89b64f2e0ace') : translateUi('uiMessages.m88c6bb62cb12'), 'success')
    } else {
      const statusLower = (result?.status || '').toLowerCase()
      if (statusLower === 'failure' || statusLower === 'failed' || statusLower === 'timeout') {
        const model = props.data?.model || selectedModel.value
        canvasStore.updateNodeData(props.id, {
          status: 'error',
          progress: null,
          ...buildAsyncVideoErrorData(result?.error || result?.fail_reason || (isHD ? translateUi('uiMessages.m8c799ce57125') : translateUi('uiMessages.m5a586025ef2c')), model)
        })
      } else if (statusLower === 'processing' || statusLower === 'pending') {
        canvasStore.updateNodeData(props.id, {
          status: 'processing',
          progress: isHD ? translateUi('uiMessages.m9b7c893b146c') : translateUi('uiMessages.ma3c0896ee2e2'),
          _failedTaskId: taskId
        })
        showToast(isHD ? translateUi('uiMessages.m8649b201fcdf') : translateUi('uiMessages.ma3c0896ee2e2'), 'info')
      } else {
        canvasStore.updateNodeData(props.id, {
          status: 'error',
          progress: null,
          error: translateUi('uiMessages.m3c49d49130d1'),
          _failedTaskId: taskId
        })
      }
    }
  } catch (err) {
    canvasStore.updateNodeData(props.id, {
      status: 'error',
      progress: null,
      error: translateUi('uiMessages.m8dab27cf7c2d', { value1: (err.message) }),
      _failedTaskId: taskId
    })
  }
}

// 处理后台任务完成事件
function handleBackgroundTaskComplete(event) {
  const { taskId, task } = event.detail
  // 只处理属于当前节点的任务
  if (task.nodeId !== props.id) return
  
  console.log(`[VideoNode] 后台任务完成事件: ${taskId}`, task)
  
  // 处理高清任务完成
  if (task.type === 'video-hd') {
    const videoUrl = extractVideoUrl(task.result)
    if (videoUrl) {
      canvasStore.updateNodeData(props.id, {
        status: 'success',
        progress: null,
        output: {
          type: 'video',
          url: videoUrl,
          sourceUrl: task.metadata?.sourceUrl
        },
        pointsCost: task.result?.pointsCost || 0
      })
      showToast(translateUi('uiMessages.m615f749d80f5', { value1: (task.result?.pointsCost > 0 ? translateUi('uiMessages.m52f949782f06', { value1: (formatPoints(task.result.pointsCost)) }) : '') }), 'success')
      removeCompletedTask(taskId)
    } else {
      console.warn(`[VideoNode] 高清任务已完成但视频URL为空，启动兜底重试: ${taskId}`)
      canvasStore.updateNodeData(props.id, {
        taskId,
        taskType: 'video-hd',
        hdUpscaled: true
      })
      retryFetchVideoUrl(taskId)
    }
    return
  }
  
  // 获取视频URL（普通视频生成任务）
  const videoUrl = extractVideoUrl(task.result)
  if (videoUrl) {
    canvasStore.updateNodeData(props.id, {
      status: 'success',
      progress: null,
      output: {
        type: 'video',
        url: videoUrl
      },
      taskId: taskId,
      soraTaskId: task.result?.task_id || taskId
    })
    removeCompletedTask(taskId)
  } else {
    console.warn(`[VideoNode] 任务已完成但视频URL为空，启动兜底重试: ${taskId}`)
    canvasStore.updateNodeData(props.id, {
      taskId: taskId,
      soraTaskId: task.result?.task_id || taskId
    })
    retryFetchVideoUrl(taskId)
  }
}

// 处理后台任务失败事件
function handleBackgroundTaskFailed(event) {
  const { taskId, task } = event.detail
  if (task.nodeId !== props.id) return
  
  console.log(`[VideoNode] 后台任务失败事件: ${taskId}`, task)
  
  // 处理高清任务失败
  if (task.type === 'video-hd') {
    canvasStore.updateNodeData(props.id, {
      status: 'error',
      progress: null,
      error: task.error || translateUi('uiMessages.m8c799ce57125')
    })
    showToast(task.error || translateUi('uiMessages.md0df86ba0a2e'), 'error')
    removeCompletedTask(taskId)
    return
  }
  
  const errorMsg = task.error || translateUi('uiMessages.m5a586025ef2c')
  const model = getTaskVideoModel(task)
  canvasStore.updateNodeData(props.id, {
    status: 'error',
    ...buildAsyncVideoErrorData(errorMsg, model)
  })
  errorMessage.value = formatVideoNodeAsyncErrorMessage(errorMsg, model)
  
  removeCompletedTask(taskId)
}

// 处理后台任务进度事件
function handleBackgroundTaskProgress(event) {
  const { taskId, task } = event.detail
  if (task.nodeId !== props.id) return
  
  // 更新进度（支持高清任务和普通视频任务）
  const progress = task.result?.progress || task.progress
  if (progress) {
    // 高清任务的后端进度包含秒数（如 "高清处理中... (120秒)"），
    // 会被 progressPercent 误解为百分比，使用固定文案避免误导
    canvasStore.updateNodeData(props.id, {
      progress: task.type === 'video-hd' ? translateUi('uiMessages.m27f66d065ff4') : translateUi('canvas.audioNode.generating'),
      processingStartedAt: props.data.processingStartedAt || task.createdAt || task.created_at || Date.now()
    })
  }
}

// 检查并恢复已完成的后台任务
function checkAndRestoreBackgroundTasks() {
  const nodeTasks = getTasksByNodeId(props.id)
  
  for (const task of nodeTasks) {
    console.log(`[VideoNode] 检查后台任务: ${task.taskId}`, task.status, task.type)
    
    if (task.status === 'completed') {
      // 处理高清任务完成
      if (task.type === 'video-hd') {
        const videoUrl = extractVideoUrl(task.result)
        if (videoUrl) {
          console.log(`[VideoNode] 恢复已完成的高清任务: ${task.taskId}`)
          canvasStore.updateNodeData(props.id, {
            status: 'success',
            progress: null,
            output: {
              type: 'video',
              url: videoUrl,
              sourceUrl: task.metadata?.sourceUrl
            },
            pointsCost: task.result?.pointsCost || 0
          })
          removeCompletedTask(task.taskId)
        } else {
          console.warn(`[VideoNode] 已完成高清任务视频URL为空，启动兜底重试: ${task.taskId}`)
          canvasStore.updateNodeData(props.id, {
            taskId: task.taskId,
            taskType: 'video-hd',
            hdUpscaled: true
          })
          retryFetchVideoUrl(task.taskId)
        }
        continue
      }
      
      // 普通视频任务
      const videoUrl = extractVideoUrl(task.result)
      if (videoUrl) {
        console.log(`[VideoNode] 恢复已完成的任务: ${task.taskId}`)
        canvasStore.updateNodeData(props.id, {
          status: 'success',
          progress: null,
          output: {
            type: 'video',
            url: videoUrl
          },
          taskId: task.taskId,
          soraTaskId: task.result?.task_id || task.taskId
        })
        removeCompletedTask(task.taskId)
      } else {
        console.warn(`[VideoNode] 任务已完成但视频URL为空，启动兜底重试: ${task.taskId}`)
        canvasStore.updateNodeData(props.id, {
          taskId: task.taskId,
          soraTaskId: task.result?.task_id || task.taskId
        })
        retryFetchVideoUrl(task.taskId)
      }
    } else if (task.status === 'failed') {
      console.log(`[VideoNode] 恢复失败的任务: ${task.taskId}`)
      const errorMsg = task.type === 'video-hd' ? translateUi('uiMessages.m8c799ce57125') : translateUi('uiMessages.m5a586025ef2c')
      const model = getTaskVideoModel(task)
      canvasStore.updateNodeData(props.id, {
        status: 'error',
        progress: null,
        ...buildAsyncVideoErrorData(task.error || errorMsg, model)
      })
      removeCompletedTask(task.taskId)
    } else if (task.status === 'processing' || task.status === 'pending') {
      // 任务仍在进行中，更新进度显示
      console.log(`[VideoNode] 任务仍在进行中: ${task.taskId}`)
      const progressText = task.type === 'video-hd' ? translateUi('uiMessages.m27f66d065ff4') : translateUi('canvas.audioNode.generating')
      if (props.data.status !== 'processing') {
        canvasStore.updateNodeData(props.id, {
          status: 'processing',
          progress: progressText,
          processingStartedAt: props.data.processingStartedAt || task.createdAt || task.created_at || Date.now()
        })
      }
    }
  }
}

// 初始化时确保时长选项有效
// 🚀 性能优化：监听画布拖拽事件
function handleCanvasDragStart() {
  isCanvasDragging.value = true
  isVideoPreviewActive.value = false
  // 暂停视频播放以提升拖拽性能
  const video = videoPlayerRef.value
  if (video && Number.isFinite(video.currentTime)) videoPreviewTime.value = video.currentTime
  if (video && !video.paused) {
    video.pause()
  }
}
function handleCanvasDragEnd() {
  isCanvasDragging.value = false
}

function centerNodeInViewport() {
  const nodeEl = videoNodeRootRef.value
  const paneEl = nodeEl?.closest?.('.vue-flow')
  if (!nodeEl || !paneEl || !getViewport || !setViewport) return

  const nodeRect = nodeEl.getBoundingClientRect()
  const paneRect = paneEl.getBoundingClientRect()
  const viewport = getViewport()
  const targetZoom = EXPANDED_CONFIG_PANEL_NODE_ZOOM
  const nodeCenterFlowX = (nodeRect.left - paneRect.left + nodeRect.width / 2 - viewport.x) / viewport.zoom
  const nodeCenterFlowY = (nodeRect.top - paneRect.top + nodeRect.height / 2 - viewport.y) / viewport.zoom

  setViewport({
    x: paneRect.width / 2 - nodeCenterFlowX * targetZoom,
    y: paneRect.height / 2 - nodeCenterFlowY * targetZoom,
    zoom: targetZoom
  }, { duration: 420 })
}

function toggleConfigPanelExpanded() {
  const nextExpanded = !isConfigPanelExpanded.value
  if (nextExpanded) {
    resetConfigPanelScale()
    centerNodeInViewport()
  }
  isConfigPanelExpanded.value = nextExpanded
  if (nextExpanded) {
    nextTick(() => {
      promptTextareaRef.value?.focus()
    })
  }
}

function collapseConfigPanel() {
  isConfigPanelExpanded.value = false
  resetConfigPanelScale()
}

function handleConfigPanelOutsideMouseDown(event) {
  if (!isConfigPanelExpanded.value) return
  if (configPanelRef.value?.contains(event.target)) return
  if (event.target.closest('.prompt-mention-popup')) return
  collapseConfigPanel()
}

// 网络错误事件：BTM 连续多次轮询失败时触发，给节点显示"网络异常，重试中..."。
function handleBackgroundTaskNetworkError(event) {
  const { task, message } = event.detail || {}
  if (!task || task.nodeId !== props.id) return
  if (task._pausedByIdentityMismatch) {
    canvasStore.updateNodeData(props.id, {
      status: 'error',
      progress: null,
      error: message || translateUi('uiMessages.m26abe215a291'),
      taskId: task.taskId,
      soraTaskId: task.taskId,
      _failedTaskId: task.taskId,
      _networkRetrying: false,
      _networkRetryMessage: null
    })
    return
  }
  const currentStatus = props.data?.status
  if (currentStatus !== 'processing' && currentStatus !== 'pending') return
  canvasStore.updateNodeData(props.id, {
    progress: translateUi('uiMessages.m8fa4860ebec7'),
    _networkRetrying: true,
    _networkRetryMessage: message || translateUi('uiMessages.me8ce9263039d')
  })
}

// 网络恢复事件：BTM 再次轮询成功时触发，清掉重试中提示。
function handleBackgroundTaskNetworkRecovered(event) {
  const { task } = event.detail || {}
  if (!task || task.nodeId !== props.id) return
  if (!props.data?._networkRetrying) return
  canvasStore.updateNodeData(props.id, {
    progress: translateUi('canvas.audioNode.generating'),
    _networkRetrying: false,
    _networkRetryMessage: null
  })
}

onMounted(() => {
  elapsedTimeTimer = setInterval(() => {
    elapsedTimeNow.value = Date.now()
  }, 1000)

  // 如果当前模型支持时长选择，但当前选中的时长不在可用列表中，则重置为第一个可用时长
  // video_edit 模式使用 '-1'（自动时长，预扣10s），不在 availableDurations 里是正常现象，不应重置
  if (isVideoModelConfigLoaded() && !isPerSecondBilling.value && availableDurations.value.length > 0
      && selectedSeedance2Mode.value !== 'video_edit'
      && !availableDurations.value.includes(selectedDuration.value)) {
    selectedDuration.value = availableDurations.value[0]
  }
  
  // 📊 模型成功率統計已由 modelStatsStore 集中管理（10 分鐘輪詢）
  loadHeygenChannels()
  
  // 🔧 初始化时检查当前模型是否支持当前的生成模式（使用 nextTick 确保计算属性已更新）
  nextTick(() => {
    updateNodeInternals(props.id)
    const modelsForCurrentMode = models.value
    const currentModelStillAvailable = modelsForCurrentMode.some(m => m.value === selectedModel.value)
    
    if (!currentModelStillAvailable && modelsForCurrentMode.length > 0) {
      // 当前模型不支持当前模式，切换到第一个支持的模型
      selectedModel.value = modelsForCurrentMode[0].value
      console.log('[VideoNode] 初始化时自动选择模型（根据生成模式）:', selectedModel.value, '当前模式:', generationMode.value)
    }
  })
  
  // 添加点击外部关闭下拉框的事件监听
  document.addEventListener('click', handleModelDropdownClickOutside)
  document.addEventListener('mousedown', handleConfigPanelOutsideMouseDown)
  
  // 监听后台任务事件
  window.addEventListener('background-task-complete', handleBackgroundTaskComplete)
  window.addEventListener('background-task-failed', handleBackgroundTaskFailed)
  window.addEventListener('background-task-progress', handleBackgroundTaskProgress)
  window.addEventListener('background-task-network-error', handleBackgroundTaskNetworkError)
  window.addEventListener('background-task-network-recovered', handleBackgroundTaskNetworkRecovered)
  
  // 🚀 性能优化：监听画布拖拽事件
  window.addEventListener('canvas-drag-start', handleCanvasDragStart)
  window.addEventListener('canvas-drag-end', handleCanvasDragEnd)
  window.addEventListener('auth-user-updated', handleAuthUserUpdated)
  
  // 检查是否有已完成的后台任务需要恢复
  checkAndRestoreBackgroundTasks()
  
  // 初始化时调整文本框高度（如果有长文本）
  nextTick(() => {
    autoResizeTextarea()
  })

})

onUnmounted(() => {
  posterAbortController?.abort()
  document.removeEventListener('click', handleModelDropdownClickOutside)
  document.removeEventListener('mousedown', handleConfigPanelOutsideMouseDown)
  
  // 移除后台任务事件监听
  window.removeEventListener('background-task-complete', handleBackgroundTaskComplete)
  window.removeEventListener('background-task-failed', handleBackgroundTaskFailed)
  window.removeEventListener('background-task-progress', handleBackgroundTaskProgress)
  window.removeEventListener('background-task-network-error', handleBackgroundTaskNetworkError)
  window.removeEventListener('background-task-network-recovered', handleBackgroundTaskNetworkRecovered)
  window.removeEventListener('auth-user-updated', handleAuthUserUpdated)
  
  // 🚀 性能优化：移除画布拖拽事件监听
  window.removeEventListener('canvas-drag-start', handleCanvasDragStart)
  window.removeEventListener('canvas-drag-end', handleCanvasDragEnd)
  
  // 清理兜底重试定时器
  if (stuckRetryTimer) {
    clearTimeout(stuckRetryTimer)
    stuckRetryTimer = null
  }
  if (elapsedTimeTimer) {
    clearInterval(elapsedTimeTimer)
    elapsedTimeTimer = null
  }
})

// 节点尺寸 - 视频节点使用16:9比例
const nodeWidth = ref(props.data.width || 420)
const nodeHeight = ref(props.data.height || 280)

// 是否正在调整尺寸
const isResizing = ref(false)
const resizeHandle = ref(null)
const resizeStart = ref({ x: 0, y: 0, width: 0, height: 0 })
// 用于 resize 节流的 requestAnimationFrame ID
let resizeRafId = null

// 节点样式类
const isGenerationInProgress = computed(() => ['processing', 'pending'].includes(String(props.data?.status || '').toLowerCase()))
const nodeClass = computed(() => ({
  'canvas-node': true,
  'video-node': true,
  'selected': props.selected,
  'processing': isGenerationInProgress.value,
  'success': props.data.status === 'success',
  'error': props.data.status === 'error',
  'resizing': isResizing.value,
  'has-output': hasOutput.value // 有输出时使用无边框设计
}))

// 本次生成失败时优先显示错误，避免复制或重新生成前的旧结果遮住失败原因。
const hasOutput = computed(() => !isGenerationInProgress.value && props.data.status !== 'error' && !!props.data.output?.url)
const shouldRenderVideoOutput = computed(() => hasOutput.value && !readonlyPreviewVideoFailed.value)
const readonlyPreviewVideoFailed = ref(false)
const VIDEO_TOOL_MODAL_MODES = {
  edit: { initialMode: 'edit' },
  subtitle: { initialMode: 'subtitle' }
}
const showVideoToolModal = ref(false)
const videoToolInitialMode = ref('subtitle')
const showSegmentClip = ref(false)
const segmentClipSubmitting = ref(false)
const showFrameCrop = ref(false)
const frameCropSubmitting = ref(false)
const frameCropSelection = ref(null)
const frameCropAspectRatio = ref('')
const frameCropRatioMenuOpen = ref(false)
const frameCropRatioDirection = ref('up')
const frameCropRatioOptions = [
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
  { value: '1:1', label: '1:1' },
  { value: '3:4', label: '3:4' },
  { value: '4:3', label: '4:3' },
  { value: '21:9', label: '21:9' }
]
const SUBTITLE_ERASE_POLL_INTERVAL_MS = 2000
const SUBTITLE_ERASE_POLL_ATTEMPTS = 1500

// poster 仅在有明确封面图时才设置；COS ci-process=snapshot 截帧服务不稳定（502），
// 失败的 poster 会导致 <video> 显示黑屏而非首帧
const recoveredVideoPosterUrl = ref('')
const recoveredVideoPosterSource = ref('')
const videoPosterUrl = computed(() => {
  if (recoveredVideoPosterUrl.value) return recoveredVideoPosterUrl.value
  const explicitPoster =
    props.data.output?.cover_url ||
    props.data.output?.coverUrl ||
    props.data.output?.thumbnail ||
    props.data.output?.thumbnail_url ||
    props.data.output?.thumbnailUrl ||
    props.data.cover_url ||
    props.data.coverUrl ||
    props.data.thumbnail_url ||
    props.data.thumbnailUrl

  if (explicitPoster) {
    return toSameOriginUrl(explicitPoster)
  }
  return getVideoPosterUrl(toSameOriginUrl(props.data.output?.url), 768) || ''
})

const normalizedVideoUrl = computed(() => toSameOriginUrl(props.data.output?.url))
const videoToolInitialSource = computed(() => {
  const url = props.data.output?.url
  if (!url) return null
  return {
    id: props.id,
    name: props.data.title || props.data.label || translateUi('canvas.nodeConfig.videoInput.label'),
    url,
    thumbnailUrl: videoPosterUrl.value,
    duration: Number(props.data.duration) || Number(props.data.output?.duration) || 10
  }
})
const canvasVideoToolSources = computed(() => {
  const sources = canvasStore.nodes
    .filter(node => node?.data?.output?.url && (node.type === 'video' || node.type === 'video-input' || node.data.output.type === 'video'))
    .map(node => ({
      id: node.id,
      name: node.data.title || node.data.label || translateUi('canvas.nodeConfig.videoInput.label'),
      url: node.data.output.url,
      thumbnailUrl: node.data.output.thumbnailUrl || node.data.output.thumbnail_url || node.data.output.cover_url || node.data.output.coverUrl || node.data.thumbnailUrl || node.data.thumbnail_url || node.data.cover_url || node.data.coverUrl,
      duration: Number(node.data.duration) || Number(node.data.output?.duration) || 10
    }))
  const current = videoToolInitialSource.value
  if (current && !sources.some(source => source.id === current.id)) sources.unshift(current)
  return sources
})
const isVideoPreviewActive = ref(false)
const videoPreviewTime = ref(null)
const videoPosterFailed = ref(false)
const serverPosterFailed = ref(false)
const serverPosterAttemptedUrl = ref('')
let posterAbortController = null
const needsVideoPoster = computed(() => shouldRenderVideoOutput.value && (!videoPosterUrl.value || videoPosterFailed.value))
const shouldFallbackToVideoFrame = computed(() => {
  return needsVideoPoster.value && serverPosterFailed.value
})
const shouldMountVideoElement = computed(() => {
  return shouldRenderVideoOutput.value &&
    isNodeVisible.value &&
    ((!isCanvasMediaMoving.value && isVideoPreviewActive.value) || shouldFallbackToVideoFrame.value)
})
const videoPreloadMode = computed(() => shouldFallbackToVideoFrame.value ? 'auto' : 'metadata')

watch(videoPosterUrl, () => {
  videoPosterFailed.value = false
})

watch(normalizedVideoUrl, () => {
  videoPreviewTime.value = null
  posterAbortController?.abort()
  posterAbortController = null
  recoveredVideoPosterUrl.value = ''
  recoveredVideoPosterSource.value = ''
  serverPosterAttemptedUrl.value = ''
  serverPosterFailed.value = false
})

watch([isNodeVisible, needsVideoPoster, normalizedVideoUrl], ([visible, needsPoster]) => {
  if (!visible) {
    posterAbortController?.abort()
    posterAbortController = null
    serverPosterAttemptedUrl.value = ''
    return
  }
  const sourceUrl = props.data.output?.url
  if (!visible || !needsPoster || !sourceUrl || serverPosterAttemptedUrl.value === sourceUrl) return
  serverPosterAttemptedUrl.value = sourceUrl
  const controller = new AbortController()
  posterAbortController = controller
  requestCanvasVideoPoster(signal => extractVideoFrame({ videoUrl: sourceUrl, time: 0.3, nodeId: props.id, signal }), controller.signal)
    .then(result => {
      if (posterAbortController !== controller || props.data.output?.url !== sourceUrl) return
      recoveredVideoPosterSource.value = result.url
      recoveredVideoPosterUrl.value = toSameOriginUrl(result.url)
    })
    .catch(error => {
      if (posterAbortController !== controller || props.data.output?.url !== sourceUrl || error?.name === 'AbortError') return
      console.warn('[VideoNode] 服务端视频封面提取失败:', error?.message || error)
      serverPosterFailed.value = true
    })
    .finally(() => {
      if (posterAbortController === controller) posterAbortController = null
    })
}, { immediate: true })

function handleVideoPosterError(event) {
  // 先尝试用原图重试（视频封面常因 ci-process 缩略参数失败）
  const img = event?.target
  if (img && !img.dataset.fallbackTried) {
    const currentSrc = img.getAttribute('src')
    const originalSrc = getOriginalImageUrl(currentSrc)
    if (originalSrc && originalSrc !== currentSrc) {
      img.dataset.fallbackTried = '1'
      img.src = originalSrc
      return
    }
  }
  videoPosterFailed.value = true
  if (recoveredVideoPosterUrl.value) serverPosterFailed.value = true
}

const previewDevicePixelRatio = computed(() => {
  if (typeof window === 'undefined') return 1
  return window.devicePixelRatio || 1
})

function getNodePreviewImageUrl(url) {
  // 用稳定 zoom（去抖 220ms）计算 LOD，避免连续缩放时 src 频繁切换
  const z = canvasStableZoom?.value ?? canvasStore.viewport?.zoom ?? 1
  return getHighQualityCanvasPreviewUrl(toSameOriginUrl(url), {
    zoom: z,
    nodeWidth: nodeWidth.value || 420,
    devicePixelRatio: previewDevicePixelRatio.value,
    preferLowQuality: isCanvasMediaMoving.value
  })
}

// 节点内容样式（有输出时不设置 min-height，让视频自适应）
const contentStyle = computed(() => {
  if (hasOutput.value) {
    return { width: `${nodeWidth.value}px` }
  }
  return {
    width: `${nodeWidth.value}px`,
    minHeight: `${nodeHeight.value}px`
  }
})

// 已有视频按实际比例预览；选择的比例只用于下一次生成。
const videoWrapperStyle = computed(() => {
  const configuredRatio = availableAspectRatios.value.length > 0
    ? props.data.aspectRatio || selectedAspectRatio.value
    : ''
  const detectedRatio = props.data.videoWidth && props.data.videoHeight
    ? `${props.data.videoWidth}:${props.data.videoHeight}`
    : detectedVideoDimensions.value
      ? `${detectedVideoDimensions.value.width}:${detectedVideoDimensions.value.height}`
      : ''
  const ratio = detectedRatio || configuredRatio || '16:9'
  const parsed = parseAspectRatioValue(ratio)
  return parsed
    ? { aspectRatio: `${parsed.width} / ${parsed.height}` }
    : { aspectRatio: '16 / 9' }
})

// 进度百分比只用于卡住后的手动重试判断，不再作为生成中展示内容。
const progressPercent = computed(() => {
  const progress = props.data.progress
  if (!progress) return 0
  
  // 尝试从 progress 字符串中提取百分比数字
  // 支持格式：50%, 50, "50%", "进度: 50%", "Processing 50%" 等
  const match = String(progress).match(/(\d+)%?/)
  if (match) {
    return Math.min(100, Math.max(0, parseInt(match[1], 10)))
  }
  
  // 如果是状态文本，给一个估计值
  const statusMap = {
    '排队中': 5,
    'pending': 5,
    'queued': 5,
    '准备中': 10,
    'not_start': 10,
    '生成中': 50,
    'processing': 50,
    'in_progress': 50,
    'running': 60
  }
  
  const lowerProgress = String(progress).toLowerCase()
  for (const [key, value] of Object.entries(statusMap)) {
    if (lowerProgress.includes(key.toLowerCase())) {
      return value
    }
  }
  
  return 0
})

// 判断进度文本是否为默认/无意义的文本（不需要单独显示）
const isDefaultProgress = computed(() => {
  const progress = props.data.progress
  if (!progress) return true
  
  const p = String(progress).toLowerCase().trim()
  // 这些是默认状态文本，不需要额外显示
  const defaultTexts = ['0%', translateUi('uiMessages.m6c7ddc5a86aa'), translateUi('canvas.audioNode.generating'), translateUi('tips.processing'), 'pending', 'queued', 'processing']
  return defaultTexts.some(t => p === t.toLowerCase() || p.startsWith('并行生成'))
})

// 判断是否有上游连接（用于显示"已连接"状态）
// 动态检查是否真的有上游连接边，而不是依赖存储的状态
const hasUpstream = computed(() => {
  // 检查是否有连接到当前节点的边
  const hasIncomingEdge = canvasStore.edges.some(edge => edge.target === props.id)
  return hasIncomingEdge
})

// 收集上游节点的所有图片（不考虑顺序）
// 所有可能输出图片的节点类型
const IMAGE_NODE_TYPES = [
  'image-input',      // 图片输入节点
  'image',            // 通用图片节点
  'image-gen',        // 图片生成节点
  'text-to-image',    // 文生图节点
  'image-to-image',   // 图生图节点
  'image-repaint',    // 局部重绘
  'image-erase',      // 智能擦除
  'image-upscale',    // 超分放大
  'image-cutout',     // 智能抠图
  'image-expand',     // 图片扩展
  'seedance-character', // Seedance角色节点
  'bytefor-character' // Bytefor角色节点
]

// 参考图片（来自左侧输入，支持多张图片，支持自定义顺序）
// 优化版：减少不必要的计算和日志，提升加载性能
const referenceImages = computed(() => {
  const allEdges = [...canvasStore.edges]
  const allNodes = [...canvasStore.nodes]
  
  // 检查是否有上游连接
  const upstreamEdges = allEdges.filter(edge => edge.target === props.id)
  if (upstreamEdges.length === 0) {
    return []
  }

  // 收集上游图片
  const upstreamImages = []
  
  for (const edge of upstreamEdges) {
    const sourceNode = allNodes.find(n => n.id === edge.source)
    if (!sourceNode?.data || !IMAGE_NODE_TYPES.includes(sourceNode.type)) {
      continue
    }

    if (sourceNode.type === 'seedance-character' || sourceNode.type === 'bytefor-character') {
      if (getSeedanceMediaType(sourceNode.data) !== 'image') continue
      const previewUrl = getSeedanceCharacterPreviewUrl(sourceNode.data)
      if (previewUrl) upstreamImages.push(previewUrl)
      continue
    }
    
    // 源节点优先使用 sourceImages，与画布显示一致
    if (sourceNode.data.nodeRole === 'source' && sourceNode.data.sourceImages?.length > 0) {
      upstreamImages.push(...sourceNode.data.sourceImages)
    }
    // 非源节点优先使用输出结果
    else if (sourceNode.data.output?.urls?.length > 0) {
      upstreamImages.push(...sourceNode.data.output.urls)
    } else if (sourceNode.data.output?.url) {
      upstreamImages.push(sourceNode.data.output.url)
    }
    // 兜底使用源图片
    else if (sourceNode.data.sourceImages?.length > 0) {
      upstreamImages.push(...sourceNode.data.sourceImages)
    }
  }

  // 如果有用户自定义的顺序，按顺序返回
  const customOrder = props.data.imageOrder || []
  if (customOrder.length > 0 && upstreamImages.length > 0) {
    const orderedImages = []
    const remainingImages = [...upstreamImages]

    for (const url of customOrder) {
      const index = remainingImages.indexOf(url)
      if (index !== -1) {
        orderedImages.push(url)
        remainingImages.splice(index, 1)
      }
    }

    orderedImages.push(...remainingImages)
    return orderedImages
  }

  return upstreamImages
})
const firstFrame = computed(() => referenceImages.value[0] || null)
const lastFrame = computed(() => referenceImages.value[1] || referenceImages.value[0] || null)

function getSeedanceCharacterPreviewUrl(data) {
  const candidates = [
    data?.thumbnailUrl,
    data?.thumbnail_url,
    data?.assetUrl,
    data?.output?.thumbnailUrl,
    data?.output?.thumbnail_url,
    data?.output?.url,
    ...(Array.isArray(data?.output?.urls) ? data.output.urls : [])
  ]
  return candidates.find(isBrowserRenderableUrl) || ''
}

function collectNodeMediaUrls(data) {
  const urls = []
  const add = value => {
    if (typeof value === 'string' && value.trim()) urls.push(value.trim())
  }

  add(data?.assetUrl)
  add(data?.thumbnailUrl)
  add(data?.thumbnail_url)
  add(data?.output?.thumbnailUrl)
  add(data?.output?.thumbnail_url)
  add(data?.output?.url)
  if (Array.isArray(data?.output?.urls)) data.output.urls.forEach(add)
  if (Array.isArray(data?.sourceImages)) data.sourceImages.forEach(add)
  add(data?.sourceVideo)
  add(data?.audioUrl)
  add(data?.audioData)
  add(data?.seedanceQuickAsset?.sourceUrl)
  add(data?.seedanceQuickAsset?.assetUrl)

  return [...new Set(urls)]
}

function collectSeedanceMediaReplacements(nodeId, { includeCharacters = true, includeQuickAssets = true, mediaType = 'image' } = {}) {
  const replacements = []
  const upstreamEdges = canvasStore.edges.filter(e => e.target === nodeId)

  for (const edge of upstreamEdges) {
    const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
    if (!sourceNode?.data) continue

    if (includeCharacters && sourceNode.type === 'seedance-character') {
      if (getSeedanceMediaType(sourceNode.data) !== mediaType) continue
      if (sourceNode.data.status && !isSeedanceAssetReusable(sourceNode.data)) continue
      const id = sourceNode.data?.assetId
      const replacementUrl = (sourceNode.data?.assetUri && String(sourceNode.data.assetUri).trim()) ||
        (id != null && String(id).trim() !== '' ? `asset://${id}` : '')
      if (!replacementUrl) continue

      const previewUrl = mediaType === 'image' ? getSeedanceCharacterPreviewUrl(sourceNode.data) : sourceNode.data.assetUrl
      replacements.push({
        replacementUrl,
        sourceUrls: [...new Set([...collectNodeMediaUrls(sourceNode.data), previewUrl].filter(Boolean))]
      })
    }

    const allowedTypes = mediaType === 'video' ? VIDEO_NODE_TYPES : mediaType === 'audio' ? AUDIO_NODE_TYPES : IMAGE_NODE_TYPES
    if (includeQuickAssets && allowedTypes.includes(sourceNode.type)) {
      if (!['approved', 'expired'].includes(getSeedanceQuickAssetStatus(sourceNode.data))) continue
      if (getSeedanceMediaType(sourceNode.data.seedanceQuickAsset) !== mediaType) continue
      const quickAsset = getSeedanceQuickAsset(sourceNode.data)
      if (!quickAsset.assetUri) continue
      replacements.push({
        replacementUrl: quickAsset.assetUri,
        sourceUrls: collectNodeMediaUrls(sourceNode.data)
      })
    }
  }

  return replacements
}

// 参考视频（来自上游视频节点）
const VIDEO_NODE_TYPES = [
  'video', 'video-input', 'video-gen',
  'text-to-video', 'image-to-video', 'audio-to-video'
]

const referenceVideos = computed(() => {
  const allEdges = [...canvasStore.edges]
  const allNodes = [...canvasStore.nodes]
  
  // 检查是否有上游连接
  const upstreamEdges = allEdges.filter(edge => edge.target === props.id)
  if (upstreamEdges.length === 0) {
    return []
  }

  // 收集上游视频
  const upstreamVideos = []
  
  for (const edge of upstreamEdges) {
    const sourceNode = allNodes.find(n => n.id === edge.source)
    if (sourceNode?.type === 'seedance-character' && getSeedanceMediaType(sourceNode.data) === 'video') {
      if (sourceNode.data?.assetUrl) upstreamVideos.push(sourceNode.data.assetUrl)
      continue
    }
    if (!sourceNode?.data || !VIDEO_NODE_TYPES.includes(sourceNode.type)) {
      continue
    }
    
    // 获取视频输出 URL（与图片节点一致：优先单 url，否则使用 urls 数组）
    if (sourceNode.data.output?.url) {
      upstreamVideos.push(sourceNode.data.output.url)
    } else if (sourceNode.data.output?.urls?.length > 0) {
      upstreamVideos.push(...sourceNode.data.output.urls.filter(Boolean))
    } else if (sourceNode.data.sourceVideo) {
      upstreamVideos.push(sourceNode.data.sourceVideo)
    }
  }

  // 如果有用户自定义的视频顺序，按顺序返回
  const customOrder = props.data.videoOrder || []
  if (customOrder.length > 0 && upstreamVideos.length > 0) {
    const orderedVideos = []
    const remainingVideos = [...upstreamVideos]

    for (const url of customOrder) {
      const index = remainingVideos.indexOf(url)
      if (index !== -1) {
        orderedVideos.push(url)
        remainingVideos.splice(index, 1)
      }
    }

    orderedVideos.push(...remainingVideos)
    return orderedVideos
  }

  return upstreamVideos
})

// 是否有参考视频
const hasReferenceVideos = computed(() => referenceVideos.value.length > 0)

const isSeedanceVideoInputMultiplierModel = computed(() => {
  const apiType = currentModelConfig.value?.apiType
  return isSeedanceSd2VideoModel(currentModelConfig.value) && apiType !== 'happyhorse'
})

// 计费用视频个数：与提交时实际写入 reference_videos 的个数一致（后端按此判断倍率与取档）
const billedReferenceVideoCount = computed(() => {
  const apiType = currentModelConfig.value?.apiType
  const mode = isWan3Model.value
    ? selectedWan3Mode.value
    : apiType === 'routerbee-wan3'
      ? selectedRouterBeeWan3Mode.value
      : isWanModel.value ? selectedWanMode.value : ''
  return resolveBilledReferenceVideoCount({
    config: currentModelConfig.value,
    mode,
    referenceVideoCount: referenceVideos.value.length
  })
})

// 当前实际输入视频个数对应的分档倍率（与后端 resolveVideoInputMultiplier 一致）
const videoInputMultiplier = computed(() => {
  if (grsaiLimits.value) return 1
  return resolveVideoInputMultiplier(currentModelConfig.value, billedReferenceVideoCount.value)
})

// 按输入时长 / 固定价单独计费的渠道，后端不应用视频输入倍率（shouldApplyGenericVideoInputMultiplier）
const VIDEO_INPUT_MULTIPLIER_EXCLUDED_API_TYPES = ['heizhu-video', 'rh-h3-enhanced', 'runninghub-ai-app-video', 'runninghub-ai-app-video-v31', 'runninghub-motion-transfer']

// 是否对当前生成应用视频输入倍率：
// - 配置了新字段 videoInputMultipliers 时，任意模型都按输入视频个数分档；
// - 仅有旧字段（seedanceConfig/minimaxConfig/顶层 videoInputMultiplier）时，
//   仅 seedance / minimax H3 生效（与后端旧逻辑一致）。
const shouldApplyVideoInputMultiplier = computed(() => {
  if (billedReferenceVideoCount.value <= 0) return false
  if (isWan3Model.value || isRouterBeeWan3Model.value) return videoInputMultiplier.value !== 1
  if (videoInputMultiplier.value <= 1) return false
  if (VIDEO_INPUT_MULTIPLIER_EXCLUDED_API_TYPES.includes(currentModelConfig.value?.apiType)) return false
  if (Array.isArray(currentModelConfig.value?.videoInputMultipliers)) return true
  return isSeedanceVideoInputMultiplierModel.value || isMinimaxH3Model.value
})

// 参考音频（来自上游音频节点）
const AUDIO_NODE_TYPES = ['audio-input', 'audio']

const referenceAudios = computed(() => {
  const allEdges = [...canvasStore.edges]
  const allNodes = [...canvasStore.nodes]
  
  const upstreamEdges = allEdges.filter(edge => edge.target === props.id)
  if (upstreamEdges.length === 0) return []

  const upstreamAudios = []
  
  for (const edge of upstreamEdges) {
    const sourceNode = allNodes.find(n => n.id === edge.source)
    if (sourceNode?.type === 'seedance-character' && getSeedanceMediaType(sourceNode.data) === 'audio') {
      if (sourceNode.data?.assetUrl) upstreamAudios.push(sourceNode.data.assetUrl)
      continue
    }
    if (!sourceNode?.data || !AUDIO_NODE_TYPES.includes(sourceNode.type)) continue
    
    if (sourceNode.data.output?.url) {
      upstreamAudios.push(sourceNode.data.output.url)
    } else if (sourceNode.data.audioUrl) {
      upstreamAudios.push(sourceNode.data.audioUrl)
    } else if (sourceNode.data.audioData) {
      upstreamAudios.push(sourceNode.data.audioData)
    }
  }

  const customOrder = props.data.audioOrder || []
  if (customOrder.length > 0 && upstreamAudios.length > 0) {
    const orderedAudios = []
    const remainingAudios = [...upstreamAudios]
    for (const url of customOrder) {
      const index = remainingAudios.indexOf(url)
      if (index !== -1) {
        orderedAudios.push(url)
        remainingAudios.splice(index, 1)
      }
    }
    orderedAudios.push(...remainingAudios)
    return orderedAudios
  }

  return upstreamAudios
})

const hasReferenceAudios = computed(() => referenceAudios.value.length > 0)

function getModelInputError(model) {
  if (model?.apiType === 'runninghub-motion-transfer') {
    return referenceImages.value.length === 1 && referenceVideos.value.length === 1 && referenceAudios.value.length === 0
      ? '' : translateUi('uiMessages.m571b9e956ead')
  }
  if (model?.apiType === 'runninghub-longcat') {
    return referenceImages.value.length === 1 && referenceAudios.value.length === 1 && referenceVideos.value.length === 0
      ? '' : translateUi('uiMessages.ma78e2e9a16d9')
  }
  return ''
}

const selectedModelInputError = computed(() => getModelInputError(currentModelConfig.value))

const activeDigitalHuman = computed(() => getUpstreamData().digitalHumans[0] || null)
const isDigitalHumanMode = computed(() => !!activeDigitalHuman.value)
// 换口型（视频 + 音频）仅在显式选择 HeyGen 模型时触发，避免普通视频模型仅因连了视频+音频就被自动误判为数字人换口型。
const isHeygenLipsyncMode = computed(() => isHeygenModelSelected.value && !isDigitalHumanMode.value && referenceVideos.value.length > 0 && referenceAudios.value.length > 0)
const isHeygenMode = computed(() => isHeygenModelSelected.value || isDigitalHumanMode.value || isHeygenLipsyncMode.value)
const heygenInputHint = computed(() => {
  if (isDigitalHumanMode.value) return translateUi('uiMessages.mb822773843c2')
  if (isHeygenLipsyncMode.value) return translateUi('uiMessages.m91fc3c1b0d27')
  return translateUi('uiMessages.ma752c131d9af')
})
const heygenChannelId = computed(() => activeDigitalHuman.value?.channelId || props.data?.heygenChannelId || '')
const selectedHeygenChannelName = computed(() => {
  const channel = heygenChannels.value.find(item => item.id === heygenChannelId.value)
  if (!channel) return translateUi('uiMessages.m2693c140595d')
  return heygenChannels.value.length === 1 ? translateUi('uiMessages.m86c05a5bbfdc') : channel.name
})
const heygenRawPerSecond = computed(() => {
  const channel = heygenChannels.value.find(item => item.id === heygenChannelId.value)
  const pricing = channel?.pricing || {}
  const points = isDigitalHumanMode.value ? pricing.avatarVideoPerSecond : pricing.lipsyncPerSecond
  return Number.isFinite(Number(points)) && Number(points) > 0 ? Number(points) : 0
})
const heygenPointsPerSecond = computed(() => {
  // 用户分组倍率：数字人按秒单价应用 rate_video，与后端实际扣费保持一致
  return heygenRawPerSecond.value > 0 ? heygenRawPerSecond.value * getUserNodeRate('video') : 0
})
const heygenPointsCost = computed(() => {
  const seconds = Math.ceil(Number(getUpstreamData().audioDuration) || 0)
  return seconds > 0 && heygenRawPerSecond.value > 0
    ? heygenRawPerSecond.value * seconds * getUserNodeRate('video')
    : 0
})

async function loadHeygenChannels() {
  try {
    const result = await getDigitalHumanChannels()
    heygenChannels.value = result.channels || []
    if (!props.data?.heygenChannelId && !isDigitalHumanMode.value && heygenChannels.value[0]) {
      canvasStore.updateNodeData(props.id, { heygenChannelId: heygenChannels.value[0].id })
    }
  } catch (error) {
    console.warn('[VideoNode] 加载 HeyGen 渠道失败:', error.message)
  }
}

watch(wanModes, (modes) => {
  if (!isWanModel.value) return
  if (!modes.some(mode => mode.value === selectedWanMode.value)) {
    selectedWanMode.value = getFirstAvailableMode(currentModelConfig.value?.wanConfig?.defaultMode || 't2v', modes, 't2v')
  }
}, { immediate: true })

watch([selectedWanMode, referenceVideos, isWanModel], () => {
  if (!isWanModel.value || selectedWanMode.value !== 'r2v' || referenceVideos.value.length === 0) return
  const currentDuration = Number(selectedDuration.value)
  if (currentDuration > 10) {
    selectedDuration.value = '10'
    showToast(translateUi('uiMessages.m16a9d5d7770e'), 'warning')
  }
})

function getVideoModeIconClass(value) {
  const normalized = String(value || '').toLowerCase()
  if (['text2video', 't2v', 'text', 'standard', 'fast', 'auto', 'std', 'wan-std'].includes(normalized)) return 'mode-icon-text'
  if (['image2video', 'image2video_first', 'i2v', 'image', 'subject_control'].includes(normalized)) return 'mode-icon-image'
  if (['first_last_frame', 'image2video_first_last', 'start-end', 'last_frame'].includes(normalized)) return 'mode-icon-frames'
  if (['video_reference', 'r2v', 'videoedit', 'video_edit', 'video_extend'].includes(normalized)) return 'mode-icon-video'
  if (['multimodal_ref', 'reference', 'multi_shot', 'animate_mix', 'multi_image'].includes(normalized)) return 'mode-icon-reference'
  if (['image_audio'].includes(normalized)) return 'mode-icon-audio'
  if (['pro', 'wan-pro'].includes(normalized)) return 'mode-icon-pro'
  if (normalized.includes('motion')) return 'mode-icon-motion'
  return 'mode-icon-default'
}

const atlasCloudModeOptions = computed(() => {
  const imageCount = referenceImages.value.length
  const hasOtherMedia = referenceVideos.value.length > 0 || referenceAudios.value.length > 0
  const available = hasOtherMedia || imageCount > 1
    ? ['multimodal_ref']
    : imageCount === 1 ? ['image2video_first', 'multimodal_ref'] : ['text2video']
  return MINIMAX_H3_MODES.map(mode => ({
    ...mode,
    disabled: !available.includes(mode.value) || !minimaxH3Modes.value.some(configured => configured.value === mode.value)
  }))
})

// 当前模型的视频模式选择器：仅改变入口 UI，沿用各模式原有状态与持久化字段。
const activeVideoModeSelector = computed(() => {
  if (isKlingMotionControl.value && !isCozeVideoSwapModel.value) {
    return {
      key: 'kling-motion',
      get label() { return translateUi('uiMessages.m8e34226d055c') },
      value: klingMotionMode.value,
      options: [
        { value: 'std', get label() { return translateUi('directorStudio.cameraPresets.standard') } },
        { value: 'pro', get label() { return translateUi('uiMessages.m349b21c03d6a') } }
      ]
    }
  }

  if (isViduModel.value && referenceImages.value.length > 0) {
    return {
      key: 'vidu',
      get label() { return translateUi('uiMessages.m8751ffa1ad6e') },
      value: viduMode.value,
      options: VIDU_MODE_OPTIONS
    }
  }

  if (isVeoModel.value) {
    return {
      key: 'veo',
      get label() { return translateUi('uiMessages.m0bb0a501a1b3') },
      value: veoMode.value,
      options: VEO_MODE_OPTIONS.value
    }
  }

  if (isKlingO1Model.value) {
    return {
      key: 'kling-o1',
      get label() { return translateUi('uiMessages.mb550fa769d90') },
      value: selectedKlingO1Mode.value,
      options: klingO1Modes.value
    }
  }

  if (isKlingV3OmniModel.value) {
    return {
      key: 'kling-v3-omni',
      get label() { return translateUi('uiMessages.m042e0348e74d') },
      value: selectedKlingV3OmniMode.value,
      options: klingV3OmniModes.value
    }
  }

  if (isRouterBeeWan3Model.value) {
    return {
      key: 'routerbee-wan3',
      get label() { return translateUi('uiMessages.m8f1ef6531515') },
      value: selectedRouterBeeWan3Mode.value,
      options: ROUTERBEE_WAN3_MODES
    }
  }

  if (isWan3Model.value) {
    return {
      key: 'wan3',
      get label() { return translateUi('uiMessages.maf0542b8a696') },
      value: selectedWan3Mode.value,
      options: WAN3_MODES.filter(mode => (!mode.apiType || mode.apiType === currentModelConfig.value?.apiType) &&
        (!['wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(currentModelConfig.value?.apiType) || !['file', 'link'].includes(mode.value)))
    }
  }

  if (isWanModel.value) {
    return {
      key: 'wan',
      get label() { return translateUi('uiMessages.md9601667f9f3') },
      value: selectedWanMode.value,
      options: wanModes.value
    }
  }

  if (isSeedance2Model.value) {
    return {
      key: 'seedance-2',
      label: isHappyHorseModel.value ? translateUi('uiMessages.mb86d6a19fc68') : translateUi('uiMessages.mb8acc5e6678a'),
      value: selectedSeedance2Mode.value,
      options: seedance2Modes.value
    }
  }

  if (isMinimaxH3Model.value) {
    return {
      key: 'minimax-h3',
      get label() { return translateUi('uiMessages.m130e37076756') },
      value: selectedMinimaxH3Mode.value || minimaxH3DefaultMode.value,
      options: isAtlasCloudVideoModel.value ? atlasCloudModeOptions.value : minimaxH3Modes.value
    }
  }

  if (isRunningHubAiAppVideoV31Model.value) {
    return {
      key: 'runninghub-v31',
      get label() { return translateUi('uiMessages.m29ccb4125180') },
      value: v31Mode.value,
      options: RUNNINGHUB_V31_MODES
    }
  }

  return null
})

const activeVideoSubmodeSelector = computed(() => {
  if (isWanModel.value && selectedWanMode.value === 'animate_mix') {
    return {
      get label() { return translateUi('uiMessages.m30e94ccdae37') },
      value: selectedWanAnimateMode.value,
      options: wanAnimateModeOptions
    }
  }

  return null
})

function setActiveVideoMode(value) {
  const selector = activeVideoModeSelector.value
  const option = selector?.options.find(option => option.value === value)
  if (!option || option.disabled) return

  switch (selector.key) {
    case 'kling-motion':
      klingMotionMode.value = value
      break
    case 'vidu':
      viduMode.value = value
      break
    case 'veo':
      veoMode.value = value
      break
    case 'kling-o1':
      selectedKlingO1Mode.value = value
      break
    case 'kling-v3-omni':
      selectedKlingV3OmniMode.value = value
      break
    case 'routerbee-wan3':
      selectedRouterBeeWan3Mode.value = value
      break
    case 'wan3':
      selectedWan3Mode.value = value
      break
    case 'wan':
      selectedWanMode.value = value
      break
    case 'seedance-2':
      selectedSeedance2Mode.value = value
      break
    case 'minimax-h3':
      selectedMinimaxH3Mode.value = value
      break
    case 'runninghub-v31':
      v31Mode.value = value
      break
    default:
      break
  }
}

function setActiveVideoSubmode(value) {
  if (activeVideoSubmodeSelector.value) {
    selectedWanAnimateMode.value = value
  }
}

async function prepareSeedanceImageFile(file) {
  if (!file || !file.type?.startsWith('image/')) return null
  const compressed = await compressImage(file, {
    maxSizeMB: 30,
    maxLongSide: 6000,
    maxPixels: SEEDANCE_MAX_IMAGE_PIXELS,
    quality: 0.88,
    minQuality: 0.45,
    preservePng: false,
    mimeType: 'image/jpeg'
  })
  const dimensions = await getImageFileDimensions(compressed)
  const message = validatePreparedSeedanceImage({
    width: dimensions?.width,
    height: dimensions?.height,
    size: compressed.size
  })
  if (message) throw new Error(message)
  return compressed
}

function getLocalMediaDuration(file, mediaType) {
  return new Promise((resolve, reject) => {
    const el = document.createElement(mediaType)
    const url = URL.createObjectURL(file)
    const cleanup = () => URL.revokeObjectURL(url)
    el.preload = 'metadata'
    el.onloadedmetadata = () => {
      cleanup()
      resolve(Number.isFinite(el.duration) ? el.duration : 0)
    }
    el.onerror = () => {
      cleanup()
      reject(new Error(mediaType === 'video' ? translateUi('uiMessages.m856c308013df') : translateUi('uiMessages.m696a39979f43')))
    }
    el.src = url
  })
}

async function validateSeedanceVideoFile(file) {
  const metadata = await readLocalVideoMetadata(file)
  const validationMessage = validateSeedanceVideoMetadata(metadata, {
    apiType: currentModelConfig.value?.apiType,
    maxDuration: seedance25ModeConstraints.value?.maxReferenceVideoDuration || seedance2Limits.value.maxDuration
  })
  if (validationMessage) throw new Error(validationMessage)
  if (seedance25ModeConstraints.value?.minReferenceVideoDuration &&
    metadata.duration < seedance25ModeConstraints.value.minReferenceVideoDuration) {
    throw new Error(translateUi('uiMessages.m93c2b74af905', { value1: (seedance25ModeConstraints.value.minReferenceVideoDuration), value2: (seedance25ModeConstraints.value.maxReferenceVideoDuration) }))
  }
  return metadata.duration
}

// 继承的文本提示词（来自上游文本节点）
// 只有在有上游连接时才使用继承数据
const inheritedPrompt = computed(() => {
  // 检查是否有上游连接
  const hasIncomingEdge = canvasStore.edges.some(edge => edge.target === props.id)
  if (!hasIncomingEdge) return ''

  const data = props.data.inheritedData
  if (data?.type === 'text' && data?.content) {
    return data.content
  }
  return ''
})

// 获取上游节点的最新数据（实时读取，不依赖缓存）
function getUpstreamData() {
  // 查找所有连接到当前节点的上游边
  const upstreamEdges = canvasStore.edges.filter(e => e.target === props.id)
  if (upstreamEdges.length === 0) return { prompts: [], images: [], videos: [], audios: [], audioDuration: 0, digitalHumans: [], characterAssetUris: [], faceCodes: [], byteforFaceCodes: [], quickAssetUris: [], quickAssetSourceUrls: [] }
  
  let prompts = []
  let images = []
  let videos = []
  let audios = []
  let audioDuration = 0
  let digitalHumans = []
  let characterAssetUris = []
  let faceCodes = []
  let byteforFaceCodes = []
  let quickAssetUris = []
  let quickAssetSourceUrls = []
  
  // 遍历所有上游节点，收集数据
  for (const edge of upstreamEdges) {
    const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
    if (!sourceNode) continue

    if (sourceNode.type === 'seedance-character' && getSeedanceMediaType(sourceNode.data) !== 'image') {
      const mediaType = getSeedanceMediaType(sourceNode.data)
      const mediaUrl = sourceNode.data?.assetUrl
      if (mediaUrl && mediaType === 'video') videos.push(mediaUrl)
      if (mediaUrl && mediaType === 'audio') {
        audios.push(mediaUrl)
        if (audioDuration <= 0) audioDuration = Number(sourceNode.data?.duration || sourceNode.data?.audioDuration || 0)
      }
      continue
    }

    if (sourceNode.type === 'digital-human') {
      const metadata = typeof sourceNode.data?.metadata === 'string'
        ? (() => { try { return JSON.parse(sourceNode.data.metadata) } catch { return {} } })()
        : (sourceNode.data?.metadata || {})
      const assetId = sourceNode.data?.assetId
      const channelId = sourceNode.data?.channelId || metadata.channelId || ''
      if (assetId && channelId) digitalHumans.push({
        assetId,
        channelId,
        name: sourceNode.data?.name || sourceNode.data?.title || '',
        imageWidth: Number(metadata.imageWidth) || 0,
        imageHeight: Number(metadata.imageHeight) || 0
      })
      continue
    }
    
    // 文本节点：获取文本内容（收集所有文本节点的内容）
    if (sourceNode.type === 'text-input' || sourceNode.type === 'text') {
      // 优先获取 LLM 响应，其次是手写文本
      const text = sourceNode.data?.llmResponse || sourceNode.data?.text || ''
      if (text) {
        // 去除 HTML 标签
        const tempDiv = document.createElement('div')
        tempDiv.innerHTML = text
        const cleanText = (tempDiv.textContent || tempDiv.innerText || '').trim()
        if (cleanText) {
          prompts.push(cleanText)
        }
      }
    }
    
    // 图片节点：获取图片（使用统一的图片节点类型列表）
    if (IMAGE_NODE_TYPES.includes(sourceNode.type)) {
      const metadata = typeof sourceNode.data?.metadata === 'string'
        ? (() => { try { return JSON.parse(sourceNode.data.metadata) } catch { return {} } })()
        : (sourceNode.data?.metadata || {})
      const markedDigitalHumanAssetId = metadata.digitalHumanAssetId || sourceNode.data?.digitalHumanAssetId || ''
      const legacyDigitalHumanAssetId = sourceNode.data?.assetType === 'digital-human' ? sourceNode.data?.assetId : ''
      const digitalHumanAssetId = isHeygenModelSelected.value
        ? (markedDigitalHumanAssetId || legacyDigitalHumanAssetId)
        : ''
      const channelId = metadata.channelId || sourceNode.data?.digitalHumanChannelId || props.data?.heygenChannelId || ''
      if (digitalHumanAssetId) {
        digitalHumans.push({
          assetId: digitalHumanAssetId,
          channelId,
          name: sourceNode.data?.title || sourceNode.data?.label || '',
          imageWidth: Number(metadata.imageWidth) || 0,
          imageHeight: Number(metadata.imageHeight) || 0
        })
        continue
      }

      console.log('[VideoNode] 检测到图片节点:', {
        type: sourceNode.type,
        id: sourceNode.id,
        outputUrls: sourceNode.data?.output?.urls,
        outputUrl: sourceNode.data?.output?.url,
        sourceImages: sourceNode.data?.sourceImages
      })
      
      // Seedance 角色节点：收集 asset:// 素材 URI（持久化后可能仅有 assetId，需回推 URI）
      if (sourceNode.type === 'seedance-character' || sourceNode.type === 'bytefor-character') {
        const id = sourceNode.data?.assetId
        const uri = (sourceNode.data?.assetUri && String(sourceNode.data.assetUri).trim()) ||
          (id != null && String(id).trim() !== '' ? `asset://${id}` : '')
        const faceCode = sourceNode.data?.faceCode || sourceNode.data?.metadata?.faceCode || sourceNode.data?.metadata?.face_code || id
        if (sourceNode.type === 'bytefor-character') {
          if (faceCode) byteforFaceCodes.push(String(faceCode).replace(/^face:/, ''))
          const previewUrl = getSeedanceCharacterPreviewUrl(sourceNode.data)
          if (previewUrl) images.push(previewUrl)
          continue
        } else {
          if (uri) characterAssetUris.push(uri)
          if (faceCode) faceCodes.push(String(faceCode).replace(/^face:/, ''))
        }
      }

      const quickAsset = getSeedanceQuickAsset(sourceNode.data)
      if (quickAsset.assetUri && ['approved', 'expired'].includes(getSeedanceQuickAssetStatus(sourceNode.data))) {
        quickAssetUris.push(quickAsset.assetUri)
        if (sourceNode.data?.sourceImages?.length > 0) quickAssetSourceUrls.push(...sourceNode.data.sourceImages)
        if (sourceNode.data?.output?.url) quickAssetSourceUrls.push(sourceNode.data.output.url)
        if (sourceNode.data?.output?.urls?.length > 0) quickAssetSourceUrls.push(...sourceNode.data.output.urls)
      }
      
      // 源节点优先使用 sourceImages，与画布显示一致
      if (sourceNode.data?.nodeRole === 'source' && sourceNode.data?.sourceImages?.length > 0) {
        images = [...images, ...sourceNode.data.sourceImages]
      }
      // 非源节点优先使用输出结果
      else if (sourceNode.data?.output?.urls?.length > 0) {
        images = [...images, ...sourceNode.data.output.urls]
      } else if (sourceNode.data?.output?.url) {
        images.push(sourceNode.data.output.url)
      }
      // 兜底使用源图片
      else if (sourceNode.data?.sourceImages?.length > 0) {
        images = [...images, ...sourceNode.data.sourceImages]
      }
    }
    
    // 视频节点：获取视频URL（用于 Seedance 2.0 参考视频/视频编辑/视频延长）
    if (VIDEO_NODE_TYPES.includes(sourceNode.type)) {
      console.log('[VideoNode] 检测到视频节点:', {
        type: sourceNode.type,
        id: sourceNode.id,
        outputUrl: sourceNode.data?.output?.url,
        sourceVideo: sourceNode.data?.sourceVideo
      })
      
      const out = sourceNode.data?.output
      const videoUrl = out?.url || (out?.urls?.length ? out.urls.filter(Boolean)[0] : null) || sourceNode.data?.sourceVideo
      if (videoUrl) {
        videos.push(videoUrl)
      }
    }
    
    // 音频节点：获取音频URL（用于 Seedance 2.0 多模态参考）
    if (AUDIO_NODE_TYPES.includes(sourceNode.type)) {
      const audioUrl = sourceNode.data?.output?.url || sourceNode.data?.audioUrl || sourceNode.data?.audioData
      if (audioUrl) {
        audios.push(audioUrl)
        if (audioDuration <= 0) {
          const duration = Number(sourceNode.data?.audioDuration || sourceNode.data?.output?.duration || 0)
          if (Number.isFinite(duration) && duration > 0) audioDuration = duration
        }
      }
    }
  }
  
  console.log('[VideoNode] getUpstreamData 结果:', { prompts, images, videos, audios, audioDuration, digitalHumans, characterAssetUris, faceCodes, byteforFaceCodes, quickAssetUris })
  return { prompts, images, videos, audios, audioDuration, digitalHumans, characterAssetUris, faceCodes, byteforFaceCodes, quickAssetUris, quickAssetSourceUrls }
}

// 实时获取上游文本内容（用于显示在"上下文文字参考"区域）
const upstreamTextContent = computed(() => {
  const upstreamData = getUpstreamData()
  if (upstreamData.prompts.length === 0) return ''
  return upstreamData.prompts.join('\n\n---\n\n')
})

// 是否有上游文本（用于控制显示）
const hasUpstreamText = computed(() => {
  return upstreamTextContent.value.length > 0
})

// 获取上游视频URL（用于动作迁移模型）
const upstreamVideoUrl = computed(() => {
  const upstreamData = getUpstreamData()
  return upstreamData.videos.length > 0 ? upstreamData.videos[0] : ''
})

// 是否有上游视频（用于控制显示）
const hasUpstreamVideo = computed(() => {
  return upstreamVideoUrl.value.length > 0
})

const upstreamVideoDuration = computed(() => {
  const upstreamEdges = canvasStore.edges.filter(e => e.target === props.id)
  for (const edge of upstreamEdges) {
    const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
    if (!sourceNode?.data || !VIDEO_NODE_TYPES.includes(sourceNode.type)) continue
    const duration = Number(
      sourceNode.data.videoDuration ||
      sourceNode.data.duration ||
      sourceNode.data.output?.duration
    )
    if (Number.isFinite(duration) && duration > 0) {
      return duration
    }
  }
  return 0
})

const wanBillingDuration = computed(() => {
  if (selectedWanMode.value !== 'videoedit' && selectedWanMode.value !== 'animate_mix') return Number(selectedDuration.value) || 5
  const fallbackDuration = selectedWanMode.value === 'animate_mix' ? 10 : 5
  return Math.ceil(upstreamVideoDuration.value || currentModelConfig.value?.wanConfig?.defaultDuration || fallbackDuration)
})

const wanAnimateCostPerSecond = computed(() => {
  if (!isWanModel.value || selectedWanMode.value !== 'animate_mix') return 0
  const rateConfig = currentModelConfig.value.costPerSecond || currentModelConfig.value.wanConfig?.costPerSecond
  const animateMode = selectedWanAnimateMode.value || currentModelConfig.value.wanConfig?.animateMode || 'wan-std'
  let raw = 10
  if (typeof rateConfig === 'object') {
    raw = Number(rateConfig[animateMode] || rateConfig.std || rateConfig['wan-std']) || 10
  } else {
    raw = Number(rateConfig) || 10
  }
  // 用户分组倍率：Wan 换人混合按秒单价应用 rate_video，与后端实际扣费保持一致
  return raw * getUserNodeRate('video')
})

const wan3ReferenceDurations = ref([])
const wan3ReferenceUrls = computed(() => (isWan3Model.value || isRouterBeeWan3Model.value)
  ? referenceVideos.value.slice(0, billedReferenceVideoCount.value) : [])
const wan3QuoteReady = computed(() => wan3ReferenceDurations.value.length === wan3ReferenceUrls.value.length &&
  wan3ReferenceDurations.value.every(seconds => Number.isFinite(seconds) && seconds > 0))

let wan3ReferenceDurationRequest = null
watch(() => JSON.stringify(wan3ReferenceUrls.value), async (urls, _, onCleanup) => {
  const controller = new AbortController()
  wan3ReferenceDurations.value = []
  const request = Promise.all(JSON.parse(urls).map(url => readWan3ReferenceDuration(toSameOriginUrl(url), controller.signal)))
  wan3ReferenceDurationRequest = request
  onCleanup(() => {
    controller.abort()
    wan3ReferenceDurationRequest = null
  })
  const durations = await request
  if (!controller.signal.aborted) wan3ReferenceDurations.value = durations
}, { immediate: true })

const wan3BillingDetails = computed(() => {
  if (!wan3QuoteReady.value) return ''
  const inputSeconds = wan3ReferenceDurations.value.reduce((total, seconds) => total + seconds, 0)
  const outputSeconds = getWan3OutputEstimate(currentModelConfig.value, selectedDuration.value)
  return `参考视频 ${formatVideoNodePoints(inputSeconds)} 秒 + 预计生成 ${formatVideoNodePoints(outputSeconds)} 秒，完成后按实际时长结算`
})

// 积分消耗计算（从模型配置中读取）
const basePointsCost = computed(() => {
  if (isMotionTransferModel.value) {
    return Math.round((Number(motionTransferDuration.value) || upstreamVideoDuration.value) * Number(currentModelConfig.value?.costPerSecond ?? 1) * 100) / 100
  }
  if (isLongCatModel.value) {
    const seconds = Number(longCatDuration.value) || longCatAudioDuration.value
    return Math.round(seconds * Number(currentModelConfig.value?.costPerSecond ?? 1) * 100) / 100
  }
  let cost = 1

  if (isWan3Model.value || isRouterBeeWan3Model.value) {
    return wan3QuoteReady.value
      ? estimateWan3Points(currentModelConfig.value, genericVideoResolution.value, selectedDuration.value, wan3ReferenceDurations.value)
      : 0
  }

  if (['heizhu-video', 'rh-h3-enhanced'].includes(currentModelConfig.value?.apiType)) {
    const pricing = resolveVideoResolutionPricing(currentModelConfig.value.resolutionPricing, genericVideoResolution.value)
    if (pricing) return Math.round(pricing.costPerSecond * Number(selectedDuration.value) * 100) / 100
  }
  const genericResolutionPrice = calculateVideoResolutionPrice(
    currentModelConfig.value?.resolutionPricing,
    genericVideoResolution.value,
    Number(selectedDuration.value)
  )
  if (genericResolutionPrice !== null) {
    // 通用分辨率按秒计费同样应用视频输入倍率（与服务端计费保持一致）
    if (shouldApplyVideoInputMultiplier.value) {
      return applyVideoInputMultiplier(genericResolutionPrice, videoInputMultiplier.value)
    }
    return genericResolutionPrice
  }

  // VEO 模型：使用当前模式的积分配置
  if (isVeoModel.value) {
    cost = currentVeoModeConfig.value.pointsCost || 100
    // VEO 4K 清晰度额外费用
    const currentRes = VEO_RESOLUTION_OPTIONS.value.find(r => r.value === veoResolution.value)
    if (currentRes && currentRes.extraCost > 0) {
      cost += currentRes.extraCost
    }
    return cost
  }
  
  // Kling O1 整合模型：使用当前模式的积分配置（按时长）
  if (isKlingO1Model.value) {
    const modeConfig = currentKlingO1ModeConfig.value
    const modeCost = modeConfig.pointsCost
    if (modeCost && typeof modeCost === 'object') {
      cost = modeCost[selectedDuration.value] || 60
    } else if (typeof modeCost === 'number') {
      cost = modeCost
    } else {
      // 降级到整合入口的 pointsCost
      const baseCost = currentModelConfig.value.pointsCost
      if (typeof baseCost === 'object') {
        cost = baseCost[selectedDuration.value] || 60
      }
    }
    return cost
  }

  // Kling v3 Omni 整合模型：使用当前模式的积分配置（按时长）
  if (isKlingV3OmniModel.value) {
    const modeConfig = currentKlingV3OmniModeConfig.value
    const modeCost = modeConfig.pointsCost
    if (modeCost && typeof modeCost === 'object') {
      cost = modeCost[selectedDuration.value] || 50
    } else if (typeof modeCost === 'number') {
      cost = modeCost
    } else {
      const baseCost = currentModelConfig.value.pointsCost
      if (typeof baseCost === 'object') {
        cost = baseCost[selectedDuration.value] || 50
      }
    }
    return cost
  }

  const modelPointsCost = currentModelConfig.value.pointsCost

  if (isSeedance2Model.value) {
    // video_edit / multimodal_ref 自动时长占位符 '-1'，与后端预扣 10s 对齐（videos.legacy.txt:585）
    const isSeedancePrePaidMode = selectedSeedance2Mode.value === 'video_edit'
    const seedanceBillingDuration = (String(selectedDuration.value) === '-1' || isSeedancePrePaidMode) ? 10 : selectedDuration.value
    // 优先 resolutionPricing（9000「输出分辨率显示配置」配的字段，与后端 getEnabledVideoResolutionPricing × costPerSecond×duration 一致）
    const resolutionPricing = currentModelConfig.value?.resolutionPricing
    const pricingPrice = resolutionPricing
      ? calculateVideoResolutionPrice(resolutionPricing, seedanceResolution.value, seedanceBillingDuration)
      : null
    if (pricingPrice !== null) {
      return shouldApplyVideoInputMultiplier.value
        ? applyVideoInputMultiplier(pricingPrice, videoInputMultiplier.value)
        : pricingPrice
    }
    // 回退：seedanceConfig.resolutionCosts（旧字段）
    const seedanceResolutionCost = calculateSeedanceResolutionCost({
      resolutionCosts: currentModelConfig.value?.seedanceConfig?.resolutionCosts,
      resolution: seedanceResolution.value,
      duration: seedanceBillingDuration
    })
    if (seedanceResolutionCost !== null) {
      return shouldApplyVideoInputMultiplier.value
        ? applyVideoInputMultiplier(seedanceResolutionCost, videoInputMultiplier.value)
        : seedanceResolutionCost
    }
    // 两者都没配当前分辨率：兜底用 perSecondBillingCostPerSecond × 时长，避免显示 0 积分误导用户
    const fallbackPerSecond = perSecondBillingCostPerSecond.value
    if (fallbackPerSecond > 0) {
      const baseCost = Math.ceil(fallbackPerSecond * Number(seedanceBillingDuration))
      return shouldApplyVideoInputMultiplier.value
        ? applyVideoInputMultiplier(baseCost, videoInputMultiplier.value)
        : baseCost
    }
  }

  if (isRunningHubAiAppVideoModel.value) {
    const resolution = String(runningHubResolution.value || '720p').trim().toLowerCase()
    const configuredFixedCost = currentModelConfig.value?.resolutionFixedCosts?.[resolution]
    const fixedCost = Number(configuredFixedCost)
    if (configuredFixedCost !== undefined && configuredFixedCost !== null && String(configuredFixedCost).trim() !== '' && Number.isFinite(fixedCost) && fixedCost >= 0) {
      return Math.round(fixedCost * 100) / 100
    }
    const defaultMultipliers = { '720p': 1, '1080p': 1.5, '4k': 2 }
    const multiplier = Number(currentModelConfig.value?.resolutionMultipliers?.[resolution] ?? defaultMultipliers[resolution] ?? 1)
    const costPerSecond = Number(currentModelConfig.value?.costPerSecond) || 1
    const duration = Number(selectedDuration.value) || 4
    return Math.round(duration * costPerSecond * multiplier * 100) / 100
  }

  if (isPerSecondBilling.value) {
    const rateConfig = currentModelConfig.value.costPerSecond
    const rate = typeof rateConfig === 'object'
      ? Number(rateConfig.coze || rateConfig.std || 10)
      : Number(rateConfig) || 10
    const billingDuration = Number(selectedDuration.value) || Number(currentModelConfig.value.prePaidDuration) || 10
    return Math.ceil(rate * billingDuration)
  }
  
  if (isWanModel.value && selectedWanMode.value === 'animate_mix') {
    return Math.ceil(wanBillingDuration.value || 10) * (wanAnimateCostPerSecond.value || 10)
  }

  if (isWanModel.value && currentModelConfig.value.hasDurationPricing && typeof modelPointsCost === 'object') {
    cost = modelPointsCost[String(wanBillingDuration.value)] || modelPointsCost[wanBillingDuration.value] || modelPointsCost['5'] || 20
    return shouldApplyVideoInputMultiplier.value ? applyVideoInputMultiplier(cost, videoInputMultiplier.value) : cost
  }

  // MiniMax 海螺官方直连：按分辨率+时长计费（与 9000 后台显示的 resolutionCosts 一致，未配置时回退 pointsCost）
  if (isMinimaxHailuoModel.value) {
    const resCosts = currentModelConfig.value?.resolutionCosts?.[minimaxHailuoResolution.value]
    const durationKey = String(selectedDuration.value)
    const resCost = resCosts?.[durationKey]
    if (resCost !== undefined && resCost !== null && resCost !== '') {
      cost = Number(resCost) || 1
    } else if (typeof modelPointsCost === 'object') {
      cost = modelPointsCost[durationKey] || 20
    } else {
      cost = typeof modelPointsCost === 'number' ? modelPointsCost : 1
    }
    return cost
  }

  // MiniMax H3 官方直连：按输出分辨率每秒计费（视频输入时应用独立倍率）
  if (isMinimaxH3Model.value && !isAtlasCloudVideoModel.value) {
    const h3Cfg = currentModelConfig.value.minimaxConfig || {}
    const h3Res = minimaxH3Resolution.value || h3Cfg.resolution || '2K'
    const h3PerSecond = Number(h3Cfg.resolutionCosts?.[h3Res])
      || Number(currentModelConfig.value.costPerSecond) || 15
    let h3Cost = Math.round(h3PerSecond * (Number(selectedDuration.value) || 5) * 100) / 100
    if (shouldApplyVideoInputMultiplier.value) {
      h3Cost = applyVideoInputMultiplier(h3Cost, videoInputMultiplier.value)
    }
    return h3Cost
  }

  // 如果是按时长计费的模型
  if (currentModelConfig.value.hasDurationPricing && typeof modelPointsCost === 'object') {
    cost = modelPointsCost[selectedDuration.value] || 20
  } else {
    // 固定积分模型
    cost = typeof modelPointsCost === 'number' ? modelPointsCost : 1
  }
  
  // Vidu 720P清晰度折扣
  if (isViduModel.value && viduResolution.value === '720p') {
    const discount = currentModelConfig.value.resolution720Discount || 0.7
    cost = Math.ceil(cost * discount)
  }
  
  // Vidu 错峰模式折扣
  if (isViduModel.value && viduOffPeak.value) {
    const discount = currentModelConfig.value.offPeakDiscount || 0.7
    cost = Math.ceil(cost * discount)
  }
  
  // Kling 2.6+ 声音模式：开启时积分翻倍
  if (isKling26Plus.value && !isKlingV3OmniModel.value && klingSoundEnabled.value) {
    cost = cost * 2
  }
  
  // Seedance 1.5 声音模式：积分翻倍（2.0 默认含声音，不额外计费）
  if (isSeedanceModel.value && !isSeedance2Model.value && seedanceSoundEnabled.value) {
    cost = cost * 2
  }

  if (shouldApplyVideoInputMultiplier.value) {
    cost = applyVideoInputMultiplier(cost, videoInputMultiplier.value)
  }

  return cost
})

// 用户分组倍率：支持小数计费的渠道保留两位小数，显示精度由格式化函数单独处理。
// 用户分组（套餐折扣）倍率存于 localStorage，非响应式；用户信息更新后递增版本号触发重新计算
const userGroupRateVersion = ref(0)
function handleAuthUserUpdated() {
  userGroupRateVersion.value += 1
}

// 与后端 applyNodeRate 舍入一致：倍率规范到两位小数，结果按 roundPoints 保留两位小数。
const pointsCost = computed(() => {
  void userGroupRateVersion.value
  return applyNodeRateToPoints(basePointsCost.value, getUserNodeRate('video'))
})

const klingOfficialSelectedDurationCost = computed(() => {
  return isKlingOfficialDurationModel(currentModelConfig.value) ? pointsCost.value : 0
})

const klingOfficialSelectedDurationTotalCost = computed(() => {
  return klingOfficialSelectedDurationCost.value * selectedCount.value
})

const klingOfficialSelectedDurationCostText = computed(() => {
  // Keep this in script because templates unwrap refs before property access.
  return selectedDuration.value ? translateUi('uiMessages.m0943bf0b1369', { value1: (selectedDuration.value), value2: (formatVideoNodePoints(klingOfficialSelectedDurationTotalCost.value)) }) : ''
})

// RunningHub 全能视频 V3.1：按所选秒数实时计算总消耗（不展示单秒价格）
const runningHubV31CostText = computed(() => {
  if (!isRunningHubAiAppVideoV31Model.value || !selectedDuration.value) return ''
  return translateUi('uiMessages.m0b5bba8d3d7b', { value1: (formatVideoNodePoints(pointsCost.value * selectedCount.value)) })
})

// 按秒计费模型在画布上展示单秒价格；pointsCost 仍保留为提交时的预扣总积分。
const perSecondBillingCostPerSecond = computed(() => {
  const rateConfig = currentModelConfig.value?.costPerSecond
  let raw = 10
  if (typeof rateConfig === 'object' && rateConfig) {
    raw = Number(rateConfig.coze || rateConfig.std || rateConfig.default || 10) || 10
  } else {
    raw = Number(rateConfig) || 10
  }
  // 用户分组倍率：按秒计费单秒价格应用 rate_video，与后端实际扣费保持一致
  return raw * getUserNodeRate('video')
})

// 动作迁移模型每秒积分（用于显示 "X积分/s" 格式）
const motionCostPerSecond = computed(() => {
  if (!isKlingMotionControl.value) return 0
  const costPerSecond = currentModelConfig.value?.costPerSecond
  let raw = 6  // 默认值
  if (costPerSecond) {
    if (typeof costPerSecond === 'number') {
      raw = costPerSecond
    } else {
      // 根据当前选择的模式返回对应的每秒积分
      raw = costPerSecond.coze || costPerSecond[klingMotionMode.value] || costPerSecond.std || 6
    }
  }
  // 用户分组倍率：动作迁移按秒单价应用 rate_video，与后端实际扣费保持一致
  return raw * getUserNodeRate('video')
})

// 用户积分
const userPoints = computed(() => {
  if (!userInfo?.value) return 0
  return getTotalUserPoints(userInfo.value)
})

// 模式标签显示
const modeLabel = computed(() => {
  // 根据是否有参考图片自动判断模式
  if (referenceImages.value.length > 0) {
    return translateUi('canvas.videoNode.imageToVideo')
  }
  return translateUi('canvas.textNode.textToVideo')
})

// 快捷操作 - 使用翻译键
const quickActions = [
  {
    icon: Upload,
    labelKey: 'canvas.videoNode.uploadVideo',
    action: () => sourceVideoInputRef.value?.click()
  },
  { 
    icon: Film,
    labelKey: 'canvas.videoNode.textToVideo', 
    action: () => handleTextToVideo()
  },
  { 
    icon: Film,
    labelKey: 'canvas.videoNode.imageToVideo', 
    action: () => handleImageToVideo()
  },
  { 
    icon: PanelsTopLeft,
    labelKey: 'canvas.videoNode.keyframesToVideo', 
    action: () => handleKeyframesToVideo()
  },
  { 
    icon: PersonStanding,
    labelKey: 'canvas.videoNode.motionImitation', 
    action: () => handleMotionImitation()
  }
]

// 文生视频：创建文本节点
function handleTextToVideo() {
  generationMode.value = 'text'
  
  // 获取当前节点位置
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  // 在左侧创建文本节点
  const textNodePosition = {
    x: currentNode.position.x - 450,
    y: currentNode.position.y
  }
  
  const textNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  
  canvasStore.addNode({
    id: textNodeId,
    type: 'text-input',
    position: textNodePosition,
    data: {
      title: translateUi('uiMessages.m0a2fdd705e97'),
      text: ''
    }
  })
  
  // 连接文本节点到视频节点
  canvasStore.addEdge({
    source: textNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  // 选中当前视频节点
  canvasStore.selectNode(props.id)
}

// 图生视频：创建1个图片节点
function handleImageToVideo() {
  generationMode.value = 'image'
  
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  // 在左侧创建图片节点
  const imageNodePosition = {
    x: currentNode.position.x - 400,
    y: currentNode.position.y
  }
  
  const imageNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const defaultImage = '/logo.svg'
  
  canvasStore.addNode({
    id: imageNodeId,
    type: 'image-input',
    position: imageNodePosition,
    data: {
      title: translateUi('canvas.templates.nodeTitle.referenceImage'),
      sourceImages: [defaultImage],
      status: 'success'
    }
  })
  
  // 连接图片节点到视频节点
  canvasStore.addEdge({
    source: imageNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  // 选中当前视频节点
  canvasStore.selectNode(props.id)
}

// 首尾帧生视频：创建2个图片节点
function handleKeyframesToVideo() {
  generationMode.value = 'keyframes'
  
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  const defaultImage = '/logo.svg'
  
  // 创建首帧图片节点（上方）
  const firstFramePosition = {
    x: currentNode.position.x - 400,
    y: currentNode.position.y - 150
  }
  
  const firstFrameId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  
  canvasStore.addNode({
    id: firstFrameId,
    type: 'image-input',
    position: firstFramePosition,
    data: {
      title: translateUi('uiMessages.m0eee51419641'),
      sourceImages: [defaultImage],
      status: 'success'
    }
  })
  
  // 连接首帧到视频节点
  canvasStore.addEdge({
    source: firstFrameId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  // 创建尾帧图片节点（下方）
  const lastFramePosition = {
    x: currentNode.position.x - 400,
    y: currentNode.position.y + 150
  }
  
  const lastFrameId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  
  canvasStore.addNode({
    id: lastFrameId,
    type: 'image-input',
    position: lastFramePosition,
    data: {
      title: translateUi('uiMessages.m8a07f2e0a84c'),
      sourceImages: [defaultImage],
      status: 'success'
    }
  })
  
  // 连接尾帧到视频节点
  canvasStore.addEdge({
    source: lastFrameId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  // 选中当前视频节点
  canvasStore.selectNode(props.id)
}

// 动作模仿：创建1个图片节点和1个视频节点（用于动作迁移模型）
function handleMotionImitation() {
  generationMode.value = 'motion'
  
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  // 自动选择动作迁移模型（从全量模型列表中查找，避免被 supportedModes 过滤掉）
  // 优先 apiType 精确匹配，其次通过模型ID/名称模糊匹配
  const allVideoModels = getAvailableVideoModels()
  const motionControlModel = allVideoModels.find(m => m.apiType === 'kling-motion-control') ||
    allVideoModels.find(m => {
      const v = m.value?.toLowerCase() || ''
      const l = m.label?.toLowerCase() || ''
      const hasKling = v.includes('kling') || l.includes('可灵') || l.includes('kling')
      const hasMotion = v.includes('motion') || l.includes('动作模仿') || l.includes('动作迁移')
      return hasKling && hasMotion
    })

  if (motionControlModel) {
    nextTick(() => {
      selectedModel.value = motionControlModel.value
      console.log('[VideoNode] 自动选择动作迁移模型:', motionControlModel.value)
    })
  } else {
    console.warn('[VideoNode] 未找到动作迁移模型，请检查租户配置')
  }
  
  const defaultImage = '/logo.svg'
  
  // 创建图片节点（上方 - 作为参考人物）
  const imagePosition = {
    x: currentNode.position.x - 450,
    y: currentNode.position.y - 180
  }
  
  const imageNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  
  canvasStore.addNode({
    id: imageNodeId,
    type: 'image-input',
    position: imagePosition,
    data: {
      title: translateUi('uiMessages.ma853a7b25b9e'),
      sourceImages: [defaultImage],
      status: 'success'
    }
  })
  
  // 连接图片节点到视频节点
  canvasStore.addEdge({
    source: imageNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  // 创建视频输入节点（下方 - 作为动作参考视频）
  const videoPosition = {
    x: currentNode.position.x - 450,
    y: currentNode.position.y + 180
  }
  
  const videoNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  
  canvasStore.addNode({
    id: videoNodeId,
    type: 'video-input',
    position: videoPosition,
    data: {
      title: translateUi('uiMessages.mcbc391055c91'),
      nodeRole: 'source',
      status: 'idle'
    }
  })
  
  // 连接视频节点到当前视频节点
  canvasStore.addEdge({
    source: videoNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  // 选中当前视频节点
  canvasStore.selectNode(props.id)
}

// 监听参数变化，保存到store
watch([selectedModel, selectedAspectRatio, selectedDuration, selectedKlingOfficialQuality, selectedCount, promptText, generationMode, viduMode, viduOffPeak, viduResolution, vectorengineResolution, veoMode, veoResolution, klingCameraEnabled, klingCameraType, klingCameraConfig, klingCameraValue, klingVoiceList, klingMotionVideoUrl, klingMotionMode, seedanceSoundEnabled, klingSoundEnabled, selectedSeedance2Mode, seedanceResolution, selectedKlingO1Mode, omniKeepSound, selectedKlingV3OmniMode, selectedWanMode, selectedWanAnimateMode, minimaxHailuoResolution, minimaxH3Resolution, selectedMinimaxH3Mode],
  ([model, aspectRatio, duration, klingOfficialQuality, count, prompt, mode, viduMd, offPeak, resolution, veResolution, veoMd, veoRes, klingCamEnabled, klingCamType, klingCamConfig, klingCamValue, klingVoices, motionVideoUrl, motionMode, seedanceSndEnabled, klingSndEnabled, sd2Mode, seedanceRes, klingO1Mode, keepSound, klingV3OmniMode, wanMode, wanAnimateMode, minimaxHailuoRes, minimaxH3Res, minimaxH3Mode]) => {
    canvasStore.updateNodeData(props.id, {
      model,
      aspectRatio,
      duration,
      klingOfficialQuality: klingOfficialQuality,
      count,
      prompt,
      generationMode: mode,
      viduMode: viduMd,
      viduOffPeak: offPeak,
      viduResolution: resolution,
      minimaxHailuoResolution: minimaxHailuoRes,
      vectorengineResolution: veResolution,
      veoMode: veoMd,
      veoResolution: veoRes,
      klingCameraEnabled: klingCamEnabled,
      klingCameraType: klingCamType,
      klingCameraConfig: klingCamConfig,
      klingCameraValue: klingCamValue,
      klingVoiceList: klingVoices,
      klingSoundEnabled: klingSndEnabled,
      klingMotionVideoUrl: motionVideoUrl,
      klingMotionMode: motionMode,
      seedanceSoundEnabled: seedanceSndEnabled,
      seedance2Mode: sd2Mode,
      seedanceResolution: seedanceRes,
      minimaxH3Resolution: minimaxH3Res,
      minimaxH3Mode: minimaxH3Mode,
      klingO1Mode: klingO1Mode,
      omniKeepSound: keepSound,
      klingV3OmniMode: klingV3OmniMode,
      wanMode,
      wanAnimateMode
    })
  },
  { deep: true }
)

watch(wan3PromptExtend, value => {
  canvasStore.updateNodeData(props.id, { wan3PromptExtend: value === true })
})

watch(selectedWan3Mode, wan3Mode => {
  if (wan3Mode === 'file') wan3Link.value = ''
  if (wan3Mode === 'link') wan3File.value = null
  canvasStore.updateNodeData(props.id, { wan3Mode })
})

watch(selectedRouterBeeWan3Mode, routerbeeWan3Mode => {
  canvasStore.updateNodeData(props.id, { routerbeeWan3Mode })
})

watch([wan3File, wan3Link], ([file, link]) => {
  canvasStore.updateNodeData(props.id, {
    wan3File: file,
    wan3Link: link.trim()
  })
})

watch(genericVideoResolution, (videoResolution) => {
  if (genericVideoResolutionOptions.value.length === 0) return
  canvasStore.updateNodeData(props.id, { videoResolution })
})

watch([selectedModel, vectorengineResolutionOptions], () => {
  if (!isVectorEngineJsonModel.value) return
  const options = vectorengineResolutionOptions.value.map(option => option.value)
  if (options.length > 0 && !options.includes(vectorengineResolution.value)) {
    vectorengineResolution.value = options[0]
  }
})

watch([selectedModel, seedanceResolutionOptions], () => {
  if (!isSeedance2Model.value) return
  const options = seedanceResolutionOptions.value.map(option => option.value)
  if (options.length === 0) return
  const configured = String(currentModelConfig.value?.seedanceConfig?.resolution || '').toLowerCase()
  const fallback = options.includes(configured) ? configured : options[0]
  if (!options.includes(seedanceResolution.value)) {
    seedanceResolution.value = fallback
  }
}, { immediate: true })

watch([selectedModel, runningHubResolutionOptions], () => {
  if (!isRunningHubAiAppVideoModel.value) return
  const options = runningHubResolutionOptions.value.map(option => option.value)
  const fallback = options.find(option => option.toLowerCase() === '720p') || options[0] || '720p'
  if (!options.includes(runningHubResolution.value)) {
    runningHubResolution.value = fallback
  }
}, { immediate: true })

watch(runningHubResolution, (resolution) => {
  if (!isRunningHubAiAppVideoModel.value) return
  canvasStore.updateNodeData(props.id, { resolution })
})

// 🔧 监听 VEO 模式切换，如果当前清晰度不被支持，自动切换到支持的第一个清晰度
watch(veoMode, () => {
  if (!isVeoModel.value) return
  const currentMode = VEO_MODE_OPTIONS.value.find(m => m.value === veoMode.value)
  if (currentMode?.supportedResolutions && !currentMode.supportedResolutions.includes(veoResolution.value)) {
    // 🆕 优先切换到第一个支持的清晰度，而不是硬编码 1080p
    veoResolution.value = currentMode.supportedResolutions[0] || '1080p'
    console.log('[VideoNode] VEO 模式切换，清晰度重置为', veoResolution.value)
  }
})

// 🆕 监听模型切换，如果是 VEO 4K 组，自动设置清晰度为 4K
watch(selectedModel, () => {
  const modelConfig = currentModelConfig.value
  if (modelConfig?.isVeoModel && modelConfig?.isVeo4k) {
    // VEO 4K 组只支持 4K 清晰度
    veoResolution.value = '4k'
    // 设置默认模式
    if (modelConfig.defaultVeoMode) {
      veoMode.value = modelConfig.defaultVeoMode
    }
    console.log('[VideoNode] 切换到 VEO 4K 组，清晰度设为 4K')
  } else if (modelConfig?.isVeoModel && !modelConfig?.isVeo4k) {
    // 普通 VEO 模型，如果当前是 4K 且不支持，切换到 1080p
    const resolutions = modelConfig.veoResolutions || []
    const supports4k = resolutions.some(r => r.value === '4k')
    if (veoResolution.value === '4k' && !supports4k) {
      veoResolution.value = '1080p'
    }
    // 设置默认模式
    if (modelConfig.defaultVeoMode) {
      veoMode.value = modelConfig.defaultVeoMode
    }
  }
  
  // Kling O1 整合模型：切换时重置模式
  if (modelConfig?.isKlingO1Model) {
    selectedKlingO1Mode.value = pickConfiguredSubmode(modelConfig.defaultKlingO1Mode, klingO1Modes.value)
    console.log('[VideoNode] 切换到 Kling O1 整合模型，模式重置为', selectedKlingO1Mode.value)
  }

  // Kling v3 Omni 整合模型：切换时重置模式
  if (modelConfig?.isKlingV3OmniModel) {
    selectedKlingV3OmniMode.value = pickConfiguredSubmode(modelConfig.defaultKlingV3OmniMode, klingV3OmniModes.value)
    console.log('[VideoNode] 切换到 Kling v3 Omni 整合模型，模式重置为', selectedKlingV3OmniMode.value)
  }

  // RunningHub 全能视频 V3.1：切换时重置六种模式
  if (modelConfig?.apiType === 'runninghub-ai-app-video-v31') {
    v31Mode.value = modelConfig.defaultVideoMode || 't2v'
    console.log('[VideoNode] 切换到 RunningHub 全能视频 V3.1，模式重置为', v31Mode.value)
  }

  if (isSeedanceSd2VideoModel(modelConfig)) {
    const defaultMode = getDefaultSeedance2ModeForModel(modelConfig)
    selectedSeedance2Mode.value = getFirstAvailableMode(defaultMode, seedance2Modes.value)
    console.log('[VideoNode] 切换到 Seedance/Happy Horse 模型，模式重置为', selectedSeedance2Mode.value)
  }

  if (modelConfig?.apiType === 'minimax-h3') {
    selectedMinimaxH3Mode.value = pickConfiguredSubmode(
      modelConfig.minimaxConfig?.defaultMode || modelConfig.defaultMinimaxH3Mode,
      minimaxH3Modes.value
    )
    console.log('[VideoNode] 切换到 MiniMax H3 模型，模式重置为', selectedMinimaxH3Mode.value)
  }

  if (isWanVideoModel(modelConfig)) {
    selectedWanMode.value = getFirstAvailableMode(modelConfig?.wanConfig?.defaultMode || 't2v', wanModes.value, 't2v')
    selectedWanAnimateMode.value = modelConfig?.wanConfig?.animateMode || 'wan-std'
    console.log('[VideoNode] 切换到 Wan 模型，模式重置为', selectedWanMode.value)
  }

  if (['wan3', 'atlascloud-wan3', 'wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(modelConfig?.apiType)) {
    const configuredMode = modelConfig?.wan3Config?.defaultMode
    selectedWan3Mode.value = WAN3_MODES.some(mode => mode.value === configuredMode && (!mode.apiType || mode.apiType === modelConfig.apiType))
      ? configuredMode
      : 'text2video'
    console.log('[VideoNode] 切换到 Wan3 模型，模式重置为', selectedWan3Mode.value)
  }
})

watch(currentModelConfig, modelConfig => {
  if (!['wan3', 'atlascloud-wan3', 'wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(modelConfig?.apiType)) return
  const configuredMode = modelConfig.wan3Config?.defaultMode
  selectedWan3Mode.value = pickInitialSubmode(
    props.data.wan3Mode,
    configuredMode,
    WAN3_MODES.filter(mode => (!mode.apiType || mode.apiType === modelConfig.apiType) &&
      (!['wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(modelConfig.apiType) || !['file', 'link'].includes(mode.value))),
    'text2video'
  )
}, { immediate: true })

// AtlasCloud 按连接素材自动选择生成方式，仅在已有选择失效时调整。
watch([
  currentModelConfig, referenceImages, referenceVideos, referenceAudios
], () => {
  const apiType = currentModelConfig.value?.apiType || ''
  if (!apiType.startsWith('atlascloud-video') && apiType !== 'atlascloud-wan3') return
  const availableModes = atlasCloudModeOptions.value.filter(mode => !mode.disabled)
  const selectedMode = apiType === 'atlascloud-wan3' ? selectedWan3Mode : selectedMinimaxH3Mode
  if (availableModes.some(mode => mode.value === selectedMode.value)) return
  const mode = availableModes[0]?.value
  if (!mode) return
  if (apiType === 'atlascloud-wan3') {
    if (mode === 'text2video' && ['file', 'link'].includes(selectedWan3Mode.value)) return
    selectedWan3Mode.value = mode
  } else {
    selectedMinimaxH3Mode.value = mode
  }
}, { immediate: true })

// 🔧 持久化 RunningHub 全能视频 V3.1 模式
watch(v31Mode, (mode) => {
  if (!isRunningHubAiAppVideoV31Model.value) return
  canvasStore.updateNodeData(props.id, { v31Mode: mode })
})

watch(
  currentModelConfig,
  modelConfig => {
    if (props.data.wanAnimateMode) return
    if (!isWanVideoModel(modelConfig)) return
    selectedWanAnimateMode.value = modelConfig?.wanConfig?.animateMode || 'wan-std'
  },
  { immediate: true }
)

// 监听 promptText 变化，自动调整文本框高度
watch(promptText, () => {
  persistNodePromptDraft(canvasStore, props.id, 'prompt', promptText.value)
  nextTick(() => {
    autoResizeTextarea()
  })
})

// AI 助手等程序化创建节点后补写 data.prompt（updateNodeData）时，
// 同步回填到提示词输入框——否则节点创建后输入区一直为空。
watch(
  () => props.data?.prompt,
  (newPrompt) => {
    if (typeof newPrompt === 'string' && newPrompt !== promptText.value) {
      promptText.value = newPrompt
    }
  }
)

watch(
  () => `${isPromptMediaReady(props.id, canvasStore.nodes, canvasStore.edges)}|${referenceMediaList.value.map(item => `${item.key}:${item.label}:${item.url}`).join('|')}`,
  () => {
    syncPromptMentionsWithMedia()
  },
  { immediate: true }
)

// 监听节点选中状态，选中时恢复正确的文本框高度
watch(() => props.selected, (isSelected) => {
  if (isSelected) {
    nextTick(() => {
      autoResizeTextarea()
    })
  }
})

// 同步 label 变化
watch(() => props.data.label, (newLabel) => {
  if (newLabel !== undefined && newLabel !== localLabel.value) {
    localLabel.value = newLabel
  }
})

watch(() => props.data.output?.url, () => {
  readonlyPreviewVideoFailed.value = false
})

watch(() => props.data.readonly, (isReadonly) => {
  if (!isReadonly) {
    readonlyPreviewVideoFailed.value = false
  }
})

// 双击标签进入编辑模式
function handleLabelDoubleClick(event) {
  event.stopPropagation()
  isEditingLabel.value = true
  nextTick(() => {
    if (labelInputRef.value) {
      labelInputRef.value.focus()
      labelInputRef.value.select()
    }
  })
}

// 保存标签
function saveLabelEdit() {
  isEditingLabel.value = false
  const newLabel = localLabel.value.trim() || 'Video'
  localLabel.value = newLabel
  canvasStore.updateNodeData(props.id, { label: newLabel })
}

// 标签输入框键盘事件
function handleLabelKeyDown(event) {
  if (event.key === 'Enter') {
    event.preventDefault()
    saveLabelEdit()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    isEditingLabel.value = false
    localLabel.value = props.data.label || 'Video'
  }
}

// 设置生成模式
function setGenerationMode(mode) {
  generationMode.value = mode
  canvasStore.selectNode(props.id)
}

// 🔧 监听 props.data.generationMode 变化，确保 generationMode 与 props 同步
watch(() => props.data.generationMode, (newMode) => {
  if (newMode && newMode !== generationMode.value) {
    generationMode.value = newMode
    console.log('[VideoNode] 从 props 同步 generationMode:', newMode)
  }
}, { immediate: true })

// 🔧 监听生成模式变化，检查当前模型是否支持新模式（immediate: true 确保初始化时也执行）
watch(generationMode, (newMode) => {
  // motion 模式的模型选择由 handleMotionImitation 处理，跳过自动重置
  if (newMode === 'motion') return

  console.log('[VideoNode] generationMode 变化:', newMode, '当前模型列表数量:', models.value.length)
  // 检查当前选中的模型是否在新模式的可用模型列表中
  const modelsForNewMode = models.value
  const currentModelStillAvailable = modelsForNewMode.some(m => m.value === selectedModel.value)
  
  if (!currentModelStillAvailable && modelsForNewMode.length > 0) {
    // 当前模型不支持新模式，切换到第一个支持的模型
    selectedModel.value = modelsForNewMode[0].value
    console.log('[VideoNode] 切换模式后自动选择模型:', selectedModel.value, '新模式:', newMode)
  }
}, { immediate: true })

// 监听编组整组执行触发
watch(() => props.data.executeTriggered, (newVal, oldVal) => {
  if (newVal && newVal !== oldVal && props.data.triggeredByGroup) {
    console.log(`[VideoNode] 编组触发执行: ${props.id}`)
    handleGenerate()
  }
})

// ========== URL 可访问性处理（确保 AI 模型可访问参考图片） ==========

// 判断是否是七牛云 CDN URL（公开可访问的 URL）
function isQiniuCdnUrl(str) {
  return isPreferredModelMediaUrl(str)
}

// 判断是否是需要重新上传的本地/相对路径 URL
function needsReupload(url) {
  if (!url || typeof url !== 'string') return false
  // 相对路径需要重新上传
  if (url.startsWith('/api/images/file/')) return true
  // 本地服务器 URL 需要重新上传（AI 模型无法访问）
  if (url.includes('nanobanana') && url.includes('/api/images/file/')) return true
  if (url.includes('localhost') && url.includes('/api/images/file/')) return true
  return false
}

// 将本地/相对路径的图片重新上传到七牛云获取公开 URL
async function reuploadToCloud(url) {
  console.log('[VideoNode] 重新上传图片到云端:', url)
  
  try {
    // 获取图片内容
    let fetchUrl = url
    if (url.startsWith('/api/')) {
      // 相对路径，转换为完整 URL
      fetchUrl = getApiUrl(url)
    }
    
    console.log('[VideoNode] 获取图片:', fetchUrl)
    const response = await fetch(fetchUrl, {
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token')}`
      }
    })
    
    if (!response.ok) {
      throw new Error(translateUi('uiMessages.m51ad3ca5f373', { value1: (response.status) }))
    }
    
    const blob = await response.blob()
    const file = new File([blob], `reupload_${Date.now()}.png`, { type: blob.type || 'image/png' })
    
    // 重新上传到服务器（服务器会上传到七牛云）
    const urls = await uploadImages([file])
    if (urls && urls.length > 0) {
      console.log('[VideoNode] 重新上传成功，新 URL:', urls[0])
      return urls[0]
    }
    
    throw new Error(translateUi('uiMessages.m3f39ca479089'))
  } catch (error) {
    console.error('[VideoNode] 重新上传失败:', error)
    // 回退到原始 URL
    if (url.startsWith('/api/')) {
      return getApiUrl(url)
    }
    return url
  }
}

// 判断是否是 base64 数据
function isBase64Image(str) {
  if (!str || typeof str !== 'string') return false
  return str.startsWith('data:')
}

// 判断是否是 blob URL
function isBlobUrl(str) {
  if (!str || typeof str !== 'string') return false
  return str.startsWith('blob:')
}

// 判断是否是有效的 URL
function isValidUrl(str) {
  if (!str || typeof str !== 'string') return false
  if (str.startsWith('http://') || str.startsWith('https://')) return true
  if (str.startsWith('/api/') || str.startsWith('/storage/')) return true
  return false
}

// 获取图片源的字节大小
async function getImageSourceSize(imageSource) {
  if (isBase64Image(imageSource)) {
    const base64Data = imageSource.split(',')[1]
    if (!base64Data) return 0
    return Math.ceil(base64Data.length * 3 / 4)
  } else if (isBlobUrl(imageSource)) {
    try {
      const response = await fetch(imageSource)
      const blob = await response.blob()
      return blob.size
    } catch {
      return 0
    }
  } else if (isValidUrl(imageSource)) {
    try {
      try {
        const headResponse = await fetch(imageSource, { method: 'HEAD' })
        const contentLength = headResponse.headers.get('content-length')
        if (contentLength) return parseInt(contentLength, 10)
      } catch { /* HEAD 不可用，回退到全量获取 */ }
      const response = await fetch(imageSource)
      const blob = await response.blob()
      return blob.size
    } catch {
      return 0
    }
  }
  return 0
}

// 压缩单张图片到目标字节大小（优先保持像素尺寸不变，先降质量再缩尺寸）
function compressImageToTargetSize(imageSource, targetSizeBytes) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'

    img.onload = async () => {
      const origWidth = img.width
      const origHeight = img.height
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')

      canvas.width = origWidth
      canvas.height = origHeight
      ctx.drawImage(img, 0, 0, origWidth, origHeight)

      let quality = 0.92
      let blob = null

      while (quality >= 0.1) {
        blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality))
        if (blob && blob.size <= targetSizeBytes) {
          console.log(`[VideoNode] 压缩成功 (质量=${quality.toFixed(2)}): ${origWidth}x${origHeight}, ${(blob.size / 1024 / 1024).toFixed(2)}MB`)
          resolve(blob)
          return
        }
        quality -= 0.05
      }

      if (blob && blob.size > targetSizeBytes) {
        let scale = Math.sqrt(targetSizeBytes / blob.size) * 0.9
        let attempts = 0

        while (scale > 0.1 && attempts < 10) {
          const newWidth = Math.round(origWidth * scale)
          const newHeight = Math.round(origHeight * scale)
          canvas.width = newWidth
          canvas.height = newHeight
          ctx.clearRect(0, 0, newWidth, newHeight)
          ctx.drawImage(img, 0, 0, newWidth, newHeight)

          blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85))
          if (blob && blob.size <= targetSizeBytes) {
            console.log(`[VideoNode] 压缩成功 (缩放=${scale.toFixed(2)}): ${newWidth}x${newHeight}, ${(blob.size / 1024 / 1024).toFixed(2)}MB`)
            resolve(blob)
            return
          }
          scale *= 0.85
          attempts++
        }
      }

      console.warn(`[VideoNode] 压缩未完全达标，最终大小: ${blob ? (blob.size / 1024 / 1024).toFixed(2) : '?'}MB`)
      resolve(blob)
    }

    img.onerror = () => {
      console.warn('[VideoNode] 压缩失败：图片加载失败', imageSource?.substring?.(0, 60))
      resolve(null)
    }

    img.src = imageSource
  })
}

// 需要前端预压缩的 API 类型及其对应的最大图片字节数
// kling/tencentaigc 对图片大小敏感，前端预压缩可避免超时或拒绝
// 其他类型（seedance、seedance-2.0、vidu、veo、runway 等）默认传原图，后端按需处理
const API_TYPE_IMAGE_LIMITS = {
  'kling': 10 * 1024 * 1024,
  'kling-motion-control': 10 * 1024 * 1024,
  'kling-omni': 10 * 1024 * 1024,
  'kling-omni-edit': 10 * 1024 * 1024,
  'kling-v3-omni': 10 * 1024 * 1024,
  'tencentaigc': 5 * 1024 * 1024,
}

function getImageLimitForApiType(apiType, options = {}) {
  if (apiType === 'wan') {
    return options.wanMode === 'animate_mix' ? 5 * 1024 * 1024 : 0
  }
  return API_TYPE_IMAGE_LIMITS[apiType] || 0
}

function shouldCompressForApiType(apiType, options = {}) {
  return getImageLimitForApiType(apiType, options) > 0
}

// 视频模型输入图片压缩：根据 API 类型判断是否需要压缩
// 默认传原图，仅对有严格大小要求的 API 类型做前端预压缩
async function compressVideoInputImages(images, apiType, options = {}) {
  if (!images || images.length === 0) return images

  if (!shouldCompressForApiType(apiType, options)) {
    console.log(`[VideoNode] API 类型 "${apiType}" 无需前端压缩，传递原图`)
    return images
  }

  const MAX_SIZE = getImageLimitForApiType(apiType, options)
  console.log(`[VideoNode] API 类型 "${apiType}" 需要压缩，限制 ${(MAX_SIZE / 1024 / 1024).toFixed(0)}MB/张`)

  const sizes = await Promise.all(images.map(img => getImageSourceSize(img)))
  console.log('[VideoNode] 输入图片大小检测:', sizes.map(s => (s / 1024 / 1024).toFixed(2) + 'MB'))

  const result = []

  for (let i = 0; i < images.length; i++) {
    const img = images[i]
    const size = sizes[i]

    if (typeof img === 'string' && /^asset:\/\//i.test(img)) {
      result.push(img)
      continue
    }

    if (size <= MAX_SIZE || size === 0) {
      result.push(img)
      continue
    }

    console.log(`[VideoNode] 图片 ${i + 1} 超过 ${(MAX_SIZE / 1024 / 1024).toFixed(0)}MB (${(size / 1024 / 1024).toFixed(2)}MB)，开始压缩...`)

    try {
      const compressedBlob = await compressImageToTargetSize(img, MAX_SIZE)

      if (compressedBlob) {
        if (isBase64Image(img)) {
          const base64 = await new Promise(r => {
            const reader = new FileReader()
            reader.onload = () => r(reader.result)
            reader.readAsDataURL(compressedBlob)
          })
          result.push(base64)
        } else if (isBlobUrl(img)) {
          const newBlobUrl = URL.createObjectURL(compressedBlob)
          result.push(newBlobUrl)
        } else {
          const file = new File([compressedBlob], `compressed_video_ref_${Date.now()}_${i}.jpg`, { type: 'image/jpeg' })
          const urls = await uploadImages([file])
          if (urls && urls.length > 0) {
            result.push(urls[0])
          } else {
            result.push(img)
            console.warn(`[VideoNode] 图片 ${i + 1} 压缩后上传失败，使用原图`)
          }
        }
        console.log(`[VideoNode] 图片 ${i + 1} 压缩完成: ${(compressedBlob.size / 1024 / 1024).toFixed(2)}MB`)
      } else {
        result.push(img)
        console.warn(`[VideoNode] 图片 ${i + 1} 压缩失败，使用原图`)
      }
    } catch (error) {
      console.error(`[VideoNode] 图片 ${i + 1} 压缩异常:`, error)
      result.push(img)
    }
  }

  return result
}

// 确保所有图片 URL 都是 AI 模型可访问的公开 URL
async function ensureAccessibleUrls(imageUrls) {
  const accessibleUrls = []
  
  for (const url of imageUrls) {
    if (/^asset:\/\//i.test(url)) {
      accessibleUrls.push(url)
      continue
    }
    if (isQiniuCdnUrl(url)) {
      // 已经是七牛云 URL，直接使用
      console.log('[VideoNode] 使用七牛云 URL:', url.substring(0, 60))
      accessibleUrls.push(url)
    } else if (url.startsWith('blob:')) {
      // 🔧 修复：blob URL 无法被外部 AI 服务访问，必须上传到云端
      console.log('[VideoNode] blob URL 需要上传到云端:', url.substring(0, 60))
      try {
        // 从 blob URL 获取图片数据
        const response = await fetch(url)
        if (!response.ok) {
          throw new Error(translateUi('uiMessages.m2251b688a1f9', { value1: (response.status) }))
        }
        const blob = await response.blob()
        const file = new File([blob], `blob_${Date.now()}.png`, { type: blob.type || 'image/png' })

        // 上传到服务器（服务器会上传到云存储）
        const urls = await uploadImages([file])
        if (urls && urls.length > 0) {
          console.log('[VideoNode] blob 上传成功，新 URL:', urls[0])
          accessibleUrls.push(urls[0])
        } else {
          console.error('[VideoNode] blob 上传失败：返回空结果')
          // blob URL 无法回退，跳过这张图片
        }
      } catch (error) {
        console.error('[VideoNode] blob URL 处理失败:', error)
        // blob URL 无法回退，跳过这张图片
      }
    } else if (needsReupload(url)) {
      // 需要重新上传到云端
      console.log('[VideoNode] 需要重新上传:', url.substring(0, 60))
      const newUrl = await reuploadToCloud(url)
      accessibleUrls.push(newUrl)
    } else if (url.startsWith('http://') || url.startsWith('https://')) {
      // 其他 HTTP URL，假设可访问
      accessibleUrls.push(url)
    } else if (url.startsWith('/api/') || url.startsWith('/storage/')) {
      // 相对路径，检查是否需要重新上传
      if (needsReupload(url)) {
        const newUrl = await reuploadToCloud(url)
        accessibleUrls.push(newUrl)
      } else {
        const fullUrl = getApiUrl(url)
        accessibleUrls.push(fullUrl)
      }
    } else if (url.startsWith('data:image/')) {
      // 🔧 修复：base64 图片也需要上传到云端（某些 AI 服务不支持 base64）
      console.log('[VideoNode] base64 图片需要上传到云端')
      try {
        // 将 base64 转换为 Blob
        const matches = url.match(/^data:image\/(\w+);base64,(.+)$/)
        if (matches) {
          const imageType = matches[1]
          const base64Data = matches[2]
          const byteCharacters = atob(base64Data)
          const byteNumbers = new Array(byteCharacters.length)
          for (let i = 0; i < byteCharacters.length; i++) {
            byteNumbers[i] = byteCharacters.charCodeAt(i)
          }
          const byteArray = new Uint8Array(byteNumbers)
          const blob = new Blob([byteArray], { type: `image/${imageType}` })
          const file = new File([blob], `base64_${Date.now()}.${imageType}`, { type: blob.type })

          const urls = await uploadImages([file])
        if (urls && urls.length > 0) {
            console.log('[VideoNode] base64 上传成功，新 URL:', urls[0])
            accessibleUrls.push(urls[0])
          } else {
            console.error('[VideoNode] base64 上传失败：返回空结果')
          }
        } else {
          console.error('[VideoNode] base64 格式不正确，跳过')
        }
      } catch (error) {
        console.error('[VideoNode] base64 处理失败:', error)
      }
    } else {
      // 其他格式，尝试直接使用
      console.warn('[VideoNode] 未知 URL 格式:', url.substring(0, 60))
      accessibleUrls.push(url)
    }
  }
  
  return normalizeModelImageUrls(accessibleUrls).filter(isModelReferenceMediaUrl)
}

async function ensureCanvasWorkflowForVideoSubmission(nodeId) {
  const currentTab = canvasStore.getCurrentTab?.()
  const workflowData = canvasStore.exportWorkflowForSave()
  if (!currentTab?.id || !workflowData.nodes?.some(node => node.id === nodeId)) {
    throw new Error(translateUi('uiMessages.mec262e9cf10f'))
  }

  const currentSpace = currentTab.workflowSpaceType
    ? {
        spaceType: currentTab.workflowSpaceType,
        teamId: currentTab.workflowSpaceType === 'team' ? currentTab.workflowTeamId : null
      }
    : teamStore.getSpaceParams('current')
  if (currentTab.workflowId) {
    const flushResult = await canvasStore.flushIncrementalWriter?.()
    if (flushResult?.pending || flushResult?.offline) throw new Error(translateUi('canvas.syncPending'))
    if (flushResult?.ok === false || flushResult?.paused) {
      throw new Error(translateUi('uiMessages.mb3c800b45699'))
    }
    if (canvasStore.getCurrentTab?.()?.id !== currentTab.id) {
      throw new Error(translateUi('uiMessages.m1f1ddb0dc637'))
    }
    // 已落库的个人节点也走增量同步，避免提交前全量快照与自动保存互相冲突。
    if (flushResult && flushResult.reason !== 'writer_unavailable') {
      const saved = await getWorkflowNodesBatch(currentTab.workflowId, [nodeId])
      if (saved.nodes?.some(node => node.id === nodeId)) {
        return { currentTab, workflowId: currentTab.workflowId }
      }
    }
    if (currentSpace.spaceType === 'team') {
      throw new Error(translateUi('uiMessages.m868c73870f56'))
    }
  }

  const result = await saveWorkflow({
    ...(currentTab.workflowId ? { id: currentTab.workflowId } : {}),
    name: currentTab.name || translateUi('uiMessages.mb0f9ff13e0a1', { value1: (new Date().toLocaleTimeString(uiLanguage.value, { hour: '2-digit', minute: '2-digit' })) }),
    uploadToCloud: false,
    isDraft: true,
    spaceType: currentSpace.spaceType,
    teamId: currentSpace.teamId,
    ...workflowData
  })
  const workflow = result?.workflow
  const workflowId = workflow?.id || result?.id
  if (!workflowId) {
    throw new Error(translateUi('uiMessages.mec262e9cf10f'))
  }

  if (canvasStore.getCurrentTab?.()?.id !== currentTab.id) {
    throw new Error(translateUi('uiMessages.m1f1ddb0dc637'))
  }
  canvasStore.markCurrentTabSaved(workflowId, workflow?.workflow_uid, {
    space_type: workflow?.space_type || currentSpace.spaceType,
    team_id: workflow?.team_id || currentSpace.teamId || null
  })
  return {
    currentTab: canvasStore.getCurrentTab?.() || currentTab,
    workflowId
  }
}

async function prepareVideoSubmissionContext(nodeId, capturedState) {
  const tabId = capturedState.submissionTabId || canvasStore.getCurrentTab?.()?.id
  if (canvasStore.getCurrentTab?.()?.id !== tabId) {
    throw new Error(translateUi('uiMessages.m1f1ddb0dc637'))
  }
  let timer
  try {
    const context = await Promise.race([
      ensureCanvasWorkflowForVideoSubmission(nodeId),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(translateUi('uiMessages.mc5a31a69bcd9'))), 30000)
      })
    ])
    if (canvasStore.getCurrentTab?.()?.id !== tabId) {
      throw new Error(translateUi('uiMessages.m1f1ddb0dc637'))
    }
    capturedState.submissionWorkflowId = context.workflowId
    return context
  } finally {
    clearTimeout(timer)
  }
}

async function updateVideoSubmissionNode(nodeId, data, capturedState) {
  const tabId = capturedState.submissionTabId
  if (!tabId || canvasStore.getCurrentTab?.()?.id === tabId) {
    canvasStore.updateNodeData(nodeId, data)
    return
  }
  canvasStore.updateNodeDataForTab(tabId, nodeId, data)
  // 用户切换工作流后，当前增量写入器已属于其他标签，直接写回原工作流。
  if (!capturedState.submissionWorkflowId) return
  try {
    const saved = await getWorkflowNodesBatch(capturedState.submissionWorkflowId, [nodeId])
    const node = saved.nodes?.find(item => item.id === nodeId)
    if (node) await patchWorkflowNode(capturedState.submissionWorkflowId, nodeId, { data }, node.version)
  } catch (error) {
    console.warn('[VideoNode] 原工作流提交状态写回失败:', error.message)
  }
}

// 单次生成请求
async function sendSeedanceDraftFinalRequest(taskId, submission) {
  try {
    const token = localStorage.getItem('token')
    const response = await fetch(getApiUrl('/api/videos/generate'), {
      method: 'POST',
      headers: { ...getTenantHeaders(), 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ seedance_draft_task_id: taskId, client_submission_id: submission.submissionId,
        canvas_node_id: submission.nodeId, canvas_workflow_id: submission.workflowId, canvas_tab_id: submission.tabId })
    })
    const data = await response.json()
    if (!response.ok) throw Object.assign(new Error(data.message || translateUi('uiMessages.me7ca49737ed1')), { payload: data })
    return { data, submissionId: submission.submissionId }
  } catch (error) {
    error.clientSubmissionId = submission.submissionId
    if (!error.payload) error.isVideoSubmissionNetworkError = true
    throw error
  }
}

async function sendGenerateRequest(nodeId, finalPrompt, finalImages, capturedState = {}) {
  const token = localStorage.getItem('token')
  const { currentTab, workflowId } = await prepareVideoSubmissionContext(nodeId, capturedState)
  const submission = createPendingGenerationSubmission({
    type: 'video',
    nodeId,
    tabId: currentTab?.id,
    workflowId,
    prompt: finalPrompt,
    model: capturedState.model || selectedModel.value,
    aspectRatio: selectedAspectRatio.value,
    duration: selectedDuration.value,
    longCatDuration: longCatDuration.value,
    motionTransferDuration: motionTransferDuration.value,
    metadata: {
      source: 'canvas-video-node'
    }
  })

  if (capturedState.seedanceDraftTaskId) {
    return sendSeedanceDraftFinalRequest(capturedState.seedanceDraftTaskId, { ...submission, nodeId, workflowId, tabId: currentTab?.id })
  }

  if (capturedState.isHeygenMode) {
    try {
      const upstreamData = getUpstreamData()
      const data = capturedState.isDigitalHumanMode
        ? await createDigitalHumanVideo({
            assetId: capturedState.digitalHuman?.assetId,
            audioUrl: upstreamData.audios[0] || '',
            title: capturedState.digitalHuman?.name || '',
            aspectRatio: capturedState.digitalHuman?.imageHeight > capturedState.digitalHuman?.imageWidth
              ? '9:16'
              : selectedAspectRatio.value,
            estimatedDuration: upstreamData.audioDuration
          })
        : await createDigitalHumanLipsync({
            channelId: capturedState.heygenChannelId,
            videoUrl: upstreamData.videos[0] || '',
            audioUrl: upstreamData.audios[0] || '',
            title: finalPrompt || translateUi('uiMessages.mbcf052e4a87d'),
            mode: 'precision'
          })
      return { data, submissionId: submission.submissionId }
    } catch (error) {
      error.clientSubmissionId = submission.submissionId
      throw error
    }
  }
  
  // 构建请求数据
  const formData = new FormData()
  if (capturedState.seedanceDraft) formData.append('seedance_draft', 'true')
  if (capturedState.autoReviewMaterials !== undefined) {
    formData.append('auto_review_materials', String(capturedState.autoReviewMaterials))
    if (capturedState.autoReviewMaterials) {
      formData.append('auto_review_inputs', JSON.stringify({
        images: finalImages,
        videos: capturedState.referenceVideos || [],
        audios: capturedState.referenceAudios || []
      }))
    }
  }
  formData.append('prompt', finalPrompt || '根据图片生成视频')
  if (capturedState.ledgerVideoMode) formData.append('ledger_video_mode', capturedState.ledgerVideoMode)
  formData.append('client_submission_id', submission.submissionId)
  formData.append('canvas_node_id', nodeId)
  if (currentTab?.id) {
    formData.append('canvas_tab_id', currentTab.id)
  }
  formData.append('canvas_workflow_id', workflowId)
  
  // VEO 模型：使用实际的模型名称
  if (capturedState.apiType === 'rh-h3-enhanced' || capturedState.apiType === 'atlascloud-wan3' || String(capturedState.apiType || '').startsWith('atlascloud-video')) {
    formData.append('model', capturedState.model)
  } else if (isVeoModel.value) {
    formData.append('model', veoActualModel.value)
    formData.append('veo_resolution', capturedState.videoResolution || veoResolution.value)
    console.log('[VideoNode] VEO 实际模型:', veoActualModel.value, '清晰度:', veoResolution.value)
  } else if (isKlingO1Model.value) {
    // Kling O1 整合模型：使用当前模式对应的实际模型名称
    formData.append('model', klingO1ActualModel.value)
    const subMode = currentKlingO1ModeConfig.value.subMode
    if (subMode) {
      formData.append('kling_omni_sub_mode', subMode)
    }
    if (selectedKlingO1Mode.value === 'video_edit') {
      formData.append('kling_omni_keep_sound', omniKeepSound.value)
      // 视频编辑需要上游视频
      const videoUrl = upstreamVideoUrl.value
      if (videoUrl) {
        formData.append('kling_omni_video_url', videoUrl)
        // 官方 O1 视频编辑示例使用 refer_type = feature
        formData.append('kling_omni_video_refer_type', 'feature')
      }
    }
    // 多图参考模式：所有图片通过 image_urls 传递（已在下方处理）
    // 首尾帧模式：第二张图作为尾帧
    if (selectedKlingO1Mode.value === 'first_last_frame' && finalImages.length >= 2) {
      formData.append('kling_omni_end_frame_url', finalImages[1])
    }
    console.log('[VideoNode] Kling O1 实际模型:', klingO1ActualModel.value, '子模式:', subMode || 'text2video')
  } else if (isKlingV3OmniModel.value) {
    // Kling v3 Omni 整合模型：使用当前模式对应的实际模型名称
    formData.append('model', klingV3OmniActualModel.value)
    const subMode = currentKlingV3OmniModeConfig.value.subMode
    if (subMode) {
      formData.append('kling_omni_sub_mode', subMode)
    }

    if (selectedKlingV3OmniMode.value === 'video_reference') {
      // 视频参考模式：需要上游视频
      const videoUrl = upstreamVideoUrl.value
      if (videoUrl) {
        formData.append('kling_omni_video_url', videoUrl)
        formData.append('kling_omni_video_refer_type', 'feature')
      }
    }

    if (selectedKlingV3OmniMode.value === 'first_last_frame' && finalImages.length >= 2) {
      // 首尾帧模式：第二张图作为尾帧
      formData.append('kling_omni_end_frame_url', finalImages[1])
    }

    console.log('[VideoNode] Kling v3 Omni 实际模型:', klingV3OmniActualModel.value, '子模式:', subMode || 'text2video')
  } else {
    formData.append('model', resolveVideoRequestModel(currentModelConfig.value, selectedModel.value))
  }
  
  if (selectedAspectRatio.value) {
    formData.append('aspect_ratio', selectedAspectRatio.value)
  }
  const spaceParams = teamStore.getSpaceParams('current')
  formData.append('spaceType', spaceParams.spaceType)
  if (spaceParams.teamId) {
    formData.append('teamId', spaceParams.teamId)
  }
  
  // VEO3 / Wan 视频编辑不需要时长参数
  if (capturedState.validatedVideoDuration) {
    formData.append('duration', capturedState.validatedVideoDuration)
  } else if (!isVeo3Model.value && !(isWanModel.value && selectedWanMode.value === 'videoedit') && selectedDuration.value) {
    formData.append('duration', selectedDuration.value)
  }
  if (isKlingOfficialDurationModel(currentModelConfig.value)) {
    formData.append('quality', klingOfficialRequestQuality.value)
  }
  const hasModelSpecificResolution = isVeoModel.value || isSeedance2Model.value || isMinimaxH3Model.value ||
    isViduModel.value || isVectorEngineJsonModel.value || isRunningHubAiAppVideoModel.value || isMinimaxHailuoModel.value || isWanModel.value
  if (capturedState.videoResolution && !hasModelSpecificResolution) {
    formData.append('resolution', capturedState.videoResolution || genericVideoResolution.value)
  }
  const negativePrompt = props.data?.negativePrompt || props.data?.negative_prompt || ''
  if (negativePrompt) {
    formData.append('negative_prompt', negativePrompt)
  }
  
  // Sora2 模型特有参数
  if (isSora2Model.value) {
    // storyboard 故事板模式（默认关闭，开启时传 true）
    if (storyboardMode.value) {
      formData.append('storyboard', 'true')
    }
    // trim 参数（去掉首帧）
    if (trimFirstFrame.value) {
      formData.append('trim', 'true')
    }
    // style 参数（多选，逗号分隔）
    if (selectedStyles.value.length > 0) {
      formData.append('style', selectedStyles.value.join(','))
    }
  }
  
  // Vidu 模型特有参数：图生视频模式
  if (isViduModel.value && finalImages.length > 0 && viduMode.value !== 'auto') {
    formData.append('vidu_mode', viduMode.value)
    console.log('[VideoNode] Vidu 模式参数:', viduMode.value)
  }
  
  // Vidu 模型特有参数：错峰模式
  if (isViduModel.value && viduOffPeak.value) {
    formData.append('off_peak', 'true')
    console.log('[VideoNode] Vidu 错峰模式已开启')
  }
  
  // Vidu 模型特有参数：清晰度
  if (isViduModel.value) {
    formData.append('resolution', capturedState.videoResolution || viduResolution.value)
    console.log('[VideoNode] Vidu 清晰度:', viduResolution.value)
  }

  if (isVectorEngineJsonModel.value) {
    formData.append('resolution', capturedState.videoResolution || vectorengineResolution.value)
    console.log('[VideoNode] VectorEngine JSON 清晰度:', vectorengineResolution.value)
  }

  if (capturedState.apiType === 'runninghub-motion-transfer') {
    formData.set('prompt', finalPrompt || '')
    formData.set('duration', capturedState.motionTransferDuration || 'auto')
    formData.set('reference_videos', JSON.stringify(capturedState.referenceVideos || referenceVideos.value))
  }

  if (capturedState.apiType === 'runninghub-longcat') {
    formData.set('prompt', finalPrompt || '')
    formData.set('duration', capturedState.longCatDuration || 'auto')
    formData.set('reference_audios', JSON.stringify(capturedState.referenceAudios || referenceAudios.value))
  }

  if (capturedState.apiType === 'runninghub-ai-app-video') {
    formData.append('resolution', capturedState.videoResolution || capturedState.resolution || runningHubResolution.value)
    console.log('[VideoNode] RunningHub 清晰度:', capturedState.resolution || runningHubResolution.value)
  }

  // RunningHub 全能视频 V3.1：六种生成模式与图像音频模式的驱动音频
  if (capturedState.apiType === 'runninghub-ai-app-video-v31') {
    const activeV31Mode = capturedState.v31Mode || v31Mode.value
    formData.append('video_mode', activeV31Mode)
    if (activeV31Mode === 'image_audio' && referenceAudios.value.length > 0) {
      formData.append('reference_audios', JSON.stringify(referenceAudios.value.slice(0, 1)))
    }
    console.log('[VideoNode] RunningHub 全能视频 V3.1 模式:', activeV31Mode, '音频:', referenceAudios.value.length)
  }

  // MiniMax 海螺官方直连：分辨率参数（后端按 resolutionCosts 计费）
  if (isMinimaxHailuoModel.value) {
    formData.append('resolution', capturedState.videoResolution || capturedState.minimaxHailuoResolution || minimaxHailuoResolution.value)
    console.log('[VideoNode] MiniMax 海螺清晰度:', capturedState.minimaxHailuoResolution || minimaxHailuoResolution.value)
  }
  
  // Kling 模型特有参数：摄像机控制
  if (isKlingModel.value && !isKlingV3OmniModel.value && klingCameraEnabled.value) {
    const cameraControl = buildKlingCameraControl()
    if (cameraControl) {
      formData.append('camera_control', JSON.stringify(cameraControl))
      console.log('[VideoNode] Kling 摄像机控制:', cameraControl)
    }
  }
  
  // Kling 2.6+ 模型特有参数：声音开关和音色
  if (isKling26Plus.value && !isKlingV3OmniModel.value) {
    // 声音开关参数
    formData.append('kling_sound', klingSoundEnabled.value ? 'on' : 'off')
    console.log('[VideoNode] Kling 声音:', klingSoundEnabled.value ? 'on' : 'off')
    // voice_list 参数
    if (klingVoiceList.value.length > 0) {
      const voiceList = buildKlingVoiceList()
      if (voiceList) {
        formData.append('kling_voice_list', JSON.stringify(voiceList))
        console.log('[VideoNode] Kling 音色列表:', voiceList)
      }
    }
  }
  
  // Kling 动作迁移模型特有参数
  if (isKlingMotionControl.value) {
    if (isCozeVideoSwapModel.value && finalImages.length === 0) {
      throw new Error(translateUi('uiMessages.m13b661495ea7'))
    }
    // 从上游视频节点获取参考视频
    const motionVideoUrl = isCozeVideoSwapModel.value
      ? (capturedState?.motionVideoUrl || upstreamVideoUrl.value)
      : upstreamVideoUrl.value
    if (!motionVideoUrl) {
      throw new Error(isCozeVideoSwapModel.value ? translateUi('uiMessages.m8872d890933d') : translateUi('uiMessages.mb6d3a13efb8e'))
    }
    // 参考视频 URL（来自上游视频节点）
    formData.append('kling_motion_video_url', motionVideoUrl)
    if (isCozeVideoSwapModel.value) {
      formData.append('source_video_duration', String(Math.ceil(upstreamVideoDuration.value || currentModelConfig.value?.prePaidDuration || 10)))
      console.log('[VideoNode] Coze 视频换人参考视频（来自上游节点）:', motionVideoUrl)
    } else {
      console.log('[VideoNode] Kling 动作迁移参考视频（来自上游节点）:', motionVideoUrl)
      // 模式参数
      formData.append('kling_motion_mode', klingMotionMode.value)
      console.log('[VideoNode] Kling 动作迁移模式:', klingMotionMode.value)
    }
  }
  
  // Seedance 模型特有参数：声音生成
  if (isSeedanceModel.value) {
    // Seedance 2.0 默认开启声音，1.5 根据用户选择
    const audioEnabled = isSeedance2Model.value ? true : seedanceSoundEnabled.value
    formData.append('seedance_generate_audio', audioEnabled ? 'true' : 'false')
    console.log('[VideoNode] Seedance 生成声音:', audioEnabled)
  }

  // Seedance 2.x / MiniMax H3 音频时长验证（2.5 为单个/累计 30 秒，旧版/H3 为 15 秒）
  const needsAudioDurationValidation = (isSeedance2Model.value && ['multimodal_ref', 'video_edit'].includes(selectedSeedance2Mode.value)) ||
    (isMinimaxH3Model.value && (selectedMinimaxH3Mode.value || minimaxH3DefaultMode.value) === 'multimodal_ref')
  if (needsAudioDurationValidation) {
    const upstreamEdges = canvasStore.edges.filter(e => e.target === props.id)
    const allNodes = canvasStore.nodes
    let totalAudioDuration = 0
    for (const edge of upstreamEdges) {
      const sourceNode = allNodes.find(n => n.id === edge.source)
      if (!sourceNode?.data) continue
      if (['audio-input', 'audio'].includes(sourceNode.type) || (sourceNode.type === 'seedance-character' && getSeedanceMediaType(sourceNode.data) === 'audio')) {
        const dur = Number(sourceNode.data.audioDuration || sourceNode.data.duration || sourceNode.data.output?.duration || 0)
        if (dur && dur < 2) {
          await showAlert(translateUi('uiMessages.me1a340b4fa59', { value1: (dur.toFixed(1)) }), translateUi('uiMessages.mbbd554a80c07'))
          isGenerating.value = false
          return
        }
        const maxAudioDuration = seedance2Limits.value.maxReferenceMediaDuration || 15
        if (dur && dur > maxAudioDuration) {
          await showAlert(translateUi('uiMessages.m02ea9080490c', { value1: (Math.round(dur)), value2: (maxAudioDuration) }), translateUi('uiMessages.m077c413ba47c'))
          isGenerating.value = false
          return
        }
        if (dur) totalAudioDuration += dur
      }
    }
    const totalAudioCap = seedance2Limits.value.maxTotalReferenceMediaDuration || (isMinimaxH3Model.value || seedance2Limits.value.maxAudios <= 3 ? 15 : Infinity)
    if (totalAudioDuration > totalAudioCap) {
      await showAlert(translateUi('uiMessages.m24820cbac48e', { value1: (Math.round(totalAudioDuration)), value2: (totalAudioCap) }), translateUi('uiMessages.m077c413ba47c'))
      isGenerating.value = false
      return
    }
  }

  // Seedance 2.0 模式参数
  if (isSeedance2Model.value) {
    const sd2Mode = capturedState.seedanceMode || selectedSeedance2Mode.value
    let finalVideos = capturedState.referenceVideos || referenceVideos.value || []
    let finalAudios = referenceAudios.value || []
    if (!capturedState.isSeedanceOpenApiPro) {
      const sourceNodeId = capturedState.nodeId || props.id
      finalVideos = applyOrderedMediaReplacements(finalVideos, collectSeedanceMediaReplacements(sourceNodeId, { mediaType: 'video' }))
      finalAudios = applyOrderedMediaReplacements(finalAudios, collectSeedanceMediaReplacements(sourceNodeId, { mediaType: 'audio' }))
    }
    formData.append('seedance_mode', sd2Mode)
    const configuredSeedanceResolution = currentModelConfig.value?.seedanceConfig?.resolution ||
      currentModelConfig.value?.seedanceOpenConfig?.defaultResolution ||
      currentModelConfig.value?.happyHorseConfig?.resolution ||
      (isHappyHorseModel.value ? '1080p' : '720p')
    formData.append('seedance_resolution', capturedState.seedanceResolution || seedanceResolution.value || configuredSeedanceResolution)
    const seedanceRatio = seedance25ModeConstraints.value?.ratio || selectedAspectRatio.value
    if (seedanceRatio) {
      formData.append('seedance_ratio', seedanceRatio)
    }
    formData.append('seedance_watermark', 'false')
    if (isSeedanceOpenApiProModel.value && capturedState.faceCodes?.length > 0) {
      formData.append('seedance_face_codes', JSON.stringify(capturedState.faceCodes))
      console.log('[VideoNode] Seedance OpenAPI Pro 人物 face codes:', capturedState.faceCodes)
    }
    console.log('[VideoNode] Seedance 2.0/Happy Horse 模式:', sd2Mode, '分辨率:', capturedState.seedanceResolution || seedanceResolution.value || configuredSeedanceResolution, '比例:', seedanceRatio)

    if (sd2Mode === 'image2video_first') {
      if (finalImages.length > 0) {
        formData.append('first_frame_image', finalImages[0])
        console.log('[VideoNode] SD2 首帧图:', finalImages[0])
      }
    } else if (sd2Mode === 'image2video_first_last') {
      if (finalImages.length > 0) formData.append('first_frame_image', finalImages[0])
      if (finalImages.length > 1) formData.append('last_frame_image', finalImages[1])
      console.log('[VideoNode] SD2 首尾帧:', finalImages.slice(0, 2))
    } else if (sd2Mode === 'multimodal_ref') {
      if (finalImages.length > 0) {
        formData.append('reference_images', JSON.stringify(finalImages.slice(0, seedance2Limits.value.maxImages)))
      }
      const orderedVideos = finalVideos
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, seedance2Limits.value.maxVideos)))
      }
      const orderedAudios = finalAudios
      if (orderedAudios.length > 0) {
        formData.append('reference_audios', JSON.stringify(orderedAudios.slice(0, seedance2Limits.value.maxAudios)))
      }
      console.log('[VideoNode] SD2 多模态参考 | 图片:', finalImages.length, '视频:', orderedVideos.length, '音频:', orderedAudios.length)
    } else if (sd2Mode === 'video_edit') {
      if (finalImages.length > 0) {
        formData.append('reference_images', JSON.stringify(finalImages))
      }
      const orderedVideos = finalVideos
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos))
      }
      const orderedAudios = finalAudios
      if (orderedAudios.length > 0) {
        formData.append('reference_audios', JSON.stringify(orderedAudios.slice(0, seedance2Limits.value.maxAudios)))
      }
      console.log('[VideoNode] SD2 视频编辑 | 参考图:', finalImages.length, '参考视频:', orderedVideos.length, '音频:', orderedAudios.length)
    } else if (sd2Mode === 'video_extend') {
      const orderedVideos = finalVideos
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, seedance2Limits.value.maxVideos)))
      }
      console.log('[VideoNode] SD2 视频延长 | 参考视频:', orderedVideos.length)
    }
    // text2video 不需要额外参数，直接用 prompt
  }

  // MiniMax H3 官方直连：模式参数（后端按 seedance_mode 组装多模态 content[]）
  if (capturedState.isMinimaxH3 ?? isMinimaxH3Model.value) {
    const h3Mode = capturedState.minimaxH3Mode || selectedMinimaxH3Mode.value || minimaxH3DefaultMode.value
    formData.append('seedance_mode', h3Mode)
    formData.append('resolution', capturedState.minimaxH3Resolution || minimaxH3Resolution.value)
    if (h3Mode === 'image2video_first') {
      if (finalImages.length > 0) {
        formData.append('first_frame_image', finalImages[0])
        console.log('[VideoNode] H3 首帧图:', finalImages[0])
      }
    } else if (h3Mode === 'image2video_first_last') {
      if (finalImages.length > 0) formData.append('first_frame_image', finalImages[0])
      if (finalImages.length > 1) formData.append('last_frame_image', finalImages[1])
      console.log('[VideoNode] H3 首尾帧:', finalImages.slice(0, 2))
    } else if (h3Mode === 'multimodal_ref') {
      if (finalImages.length > 0) {
        formData.append('reference_images', JSON.stringify(finalImages.slice(0, 9)))
      }
      const h3Videos = capturedState.referenceVideos || referenceVideos.value || []
      if (h3Videos.length > 0) {
        formData.append('reference_videos', JSON.stringify(h3Videos.slice(0, 3)))
      }
      const h3Audios = capturedState.referenceAudios || referenceAudios.value || []
      if (h3Audios.length > 0) {
        formData.append('reference_audios', JSON.stringify(h3Audios.slice(0, 3)))
      }
      console.log('[VideoNode] H3 多模态参考 | 图片:', finalImages.length, '视频:', h3Videos.length, '音频:', h3Audios.length)
    }
    console.log('[VideoNode] MiniMax H3 模式:', h3Mode)
  }

  // Fdai (SD2.0)：9 图 + 3 视频 + 3 音频全部提交，由后端组装进 images 数组
  if (String(capturedState.apiType || '').startsWith('fdai-video')) {
    const fdaiImages = finalImages.length > 0 ? finalImages : referenceImages.value
    if (fdaiImages.length > 0) {
      formData.append('reference_images', JSON.stringify(fdaiImages.slice(0, 9)))
    }
    const fdaiVideos = referenceVideos.value || []
    if (fdaiVideos.length > 0) {
      formData.append('reference_videos', JSON.stringify(fdaiVideos.slice(0, 3)))
    }
    const fdaiAudios = referenceAudios.value || []
    if (fdaiAudios.length > 0) {
      formData.append('reference_audios', JSON.stringify(fdaiAudios.slice(0, 3)))
    }
    console.log('[VideoNode] Fdai SD2.0 多模态参考 | 图片:', fdaiImages.length, '视频:', fdaiVideos.length, '音频:', fdaiAudios.length)
  }

  if (isWanModel.value) {
    const wanMode = capturedState.wanMode || selectedWanMode.value
    const wanAnimateMode = capturedState.wanAnimateMode || selectedWanAnimateMode.value || currentModelConfig.value?.wanConfig?.animateMode || 'wan-std'
    const wanResolution = capturedState.videoResolution || currentModelConfig.value?.wanConfig?.resolution ||
      currentModelConfig.value?.resolution ||
      '720P'
    formData.append('seedance_mode', wanMode)
    formData.append('seedance_resolution', wanResolution)
    formData.append('resolution', wanResolution)
    if (selectedAspectRatio.value) {
      formData.append('seedance_ratio', selectedAspectRatio.value)
    }
    formData.append('seedance_watermark', currentModelConfig.value?.wanConfig?.watermark === true ? 'true' : 'false')
    console.log('[VideoNode] Wan 模式:', wanMode, '分辨率:', wanResolution, '比例:', selectedAspectRatio.value)

    if (wanMode === 'i2v') {
      if (finalImages.length > 0) {
        formData.append('first_frame_image', finalImages[0])
      }
      const orderedAudios = referenceAudios.value || []
      if (orderedAudios.length > 0) {
        formData.append('reference_audios', JSON.stringify(orderedAudios.slice(0, 1)))
      }
      console.log('[VideoNode] Wan 图生视频 | 首帧图:', finalImages.length > 0, '驱动音频:', orderedAudios.length)
    } else if (wanMode === 'r2v') {
      const orderedVideos = referenceVideos.value || []
      const imageLimit = Math.max(0, 5 - orderedVideos.length)
      const totalReferenceCount = Math.min(5, finalImages.length + orderedVideos.length)
      if (finalImages.length > 0) {
        formData.append('reference_images', JSON.stringify(finalImages.slice(0, imageLimit)))
      }
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, 5)))
      }
      const orderedAudios = referenceAudios.value || []
      if (orderedAudios.length > 0) {
        formData.append('reference_audios', JSON.stringify(orderedAudios.slice(0, totalReferenceCount)))
      }
      console.log('[VideoNode] Wan 多参考 | 图片:', finalImages.length, '视频:', orderedVideos.length, '音频:', orderedAudios.length)
    } else if (wanMode === 'videoedit') {
      const orderedVideos = referenceVideos.value || []
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, 1)))
      }
      console.log('[VideoNode] Wan 视频编辑 | 上游视频:', orderedVideos.length)
    } else if (wanMode === 'animate_mix') {
      formData.append('wan_animate_mode', wanAnimateMode)
      if (finalImages.length > 0) {
        formData.append('first_frame_image', finalImages[0])
      }
      const orderedVideos = referenceVideos.value || []
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, 1)))
      }
      formData.append('source_video_duration', String(Math.ceil(upstreamVideoDuration.value || currentModelConfig.value?.wanConfig?.defaultDuration || 10)))
      console.log('[VideoNode] Wan 换人混合 | mode:', wanAnimateMode, '人物图:', finalImages.length > 0, '参考视频:', orderedVideos.length)
    }
  }

  if (['wan3', 'atlascloud-wan3', 'wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(capturedState.apiType)) {
    const wan3Mode = capturedState.wan3Mode || selectedWan3Mode.value
    const wan3Config = currentModelConfig.value?.wan3Config || {}
    const grsai = capturedState.grsaiLimits
    const maxImages = grsai?.maxImages ?? Math.min(10, Math.max(0, Number(wan3Config.maxImages) || 10))
    const maxVideos = grsai?.maxVideos ?? Math.min(5, Math.max(0, Number(wan3Config.maxVideos) || 5))
    const maxAudios = grsai?.maxAudios ?? Math.min(5, Math.max(0, Number(wan3Config.maxAudios) || 5))
    formData.append('seedance_mode', wan3Mode)
    const orderedVideos = capturedState.referenceVideos || referenceVideos.value || []
    if (grsai) {
      if (capturedState.grsaiSeed !== '' && capturedState.grsaiSeed != null) formData.append('seed', String(capturedState.grsaiSeed))
      formData.append('wan3_audio', String(capturedState.grsaiAudio))
      if (capturedState.grsaiReferenceTaskType) formData.append('grsai_reference_task_type', capturedState.grsaiReferenceTaskType)
      if (grsaiModeAcceptsVideo(wan3Mode) && orderedVideos.length) formData.append('reference_videos', JSON.stringify(orderedVideos))
    }
    if (capturedState.apiType === 'wavespeed-wan3') {
      formData.append('wan3_audio', wan3Config.audio === false ? 'false' : 'true')
      formData.append('wan3_prompt_extend', wan3Config.promptExtend === true ? 'true' : 'false')
    }
    if (capturedState.apiType === 'wan3') {
      formData.append('wan3_prompt_extend', capturedState.wan3PromptExtend === true ? 'true' : 'false')
    }

    if (wan3Mode === 'image2video_first') {
      if (finalImages.length > 0) formData.append('first_frame_image', finalImages[0])
    } else if (wan3Mode === 'image2video_first_last') {
      if (finalImages.length > 0) formData.append('first_frame_image', finalImages[0])
      if (finalImages.length > 1) formData.append('last_frame_image', finalImages[1])
    } else if (['multimodal_ref', 'video_edit', 'video_extend'].includes(wan3Mode)) {
      if (finalImages.length > 0) {
        formData.append('reference_images', JSON.stringify(finalImages.slice(0, maxImages)))
      }
      if (!grsai && orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, maxVideos)))
      }
      const orderedAudios = capturedState.referenceAudios || referenceAudios.value || []
      if (orderedAudios.length > 0) {
        formData.append('reference_audios', JSON.stringify(orderedAudios.slice(0, maxAudios)))
      }
    } else if (wan3Mode === 'file') {
      const wan3FileUrl = String(capturedState.wan3File?.url || '').trim()
      if (wan3FileUrl) {
        formData.append('wan3_files', JSON.stringify([wan3FileUrl]))
      }
    } else if (wan3Mode === 'link') {
      const wan3Link = String(capturedState.wan3Link || '').trim()
      if (wan3Link) {
        formData.append('wan3_links', JSON.stringify([wan3Link]))
      }
    }
    console.log('[VideoNode] 万相 3.0 模式:', wan3Mode)
  }

  if (capturedState.apiType === 'routerbee-wan3') {
    const routerbeeWan3Mode = capturedState.routerbeeWan3Mode || selectedRouterBeeWan3Mode.value
    const routerbeeConfig = currentModelConfig.value?.routerbeeConfig || {}
    const maxImages = Math.min(10, Math.max(0, Number(routerbeeConfig.maxImages) || 10))
    const maxVideos = Math.min(5, Math.max(0, Number(routerbeeConfig.maxVideos) || 5))
    const maxAudios = Math.min(5, Math.max(0, Number(routerbeeConfig.maxAudios) || 5))
    formData.append('seedance_mode', routerbeeWan3Mode)
    formData.append('wan3_audio', routerbeeConfig.audio === false ? 'false' : 'true')

    if (routerbeeWan3Mode === 'image2video') {
      if (finalImages.length > 0) formData.append('first_frame_image', finalImages[0])
    } else if (routerbeeWan3Mode === 'first_last_frame') {
      if (finalImages.length > 0) formData.append('first_frame_image', finalImages[0])
      if (finalImages.length > 1) formData.append('last_frame_image', finalImages[1])
    } else if (routerbeeWan3Mode === 'multimodal_ref') {
      if (finalImages.length > 0) {
        formData.append('reference_images', JSON.stringify(finalImages.slice(0, maxImages)))
      }
      const orderedVideos = referenceVideos.value || []
      if (orderedVideos.length > 0) {
        formData.append('reference_videos', JSON.stringify(orderedVideos.slice(0, maxVideos)))
      }
      const orderedAudios = referenceAudios.value || []
      if (orderedAudios.length > 0) {
        formData.append('reference_audios', JSON.stringify(orderedAudios.slice(0, maxAudios)))
      }
    }
    console.log('[VideoNode] RouterBee Wan 3.0 模式:', routerbeeWan3Mode)
  }

  // Coze 视频工作流需要把画布上的参考媒体显式映射到工作流参数；仅传 image_urls
  // 会丢失音频/视频输入，且工作流会收到空的 URL。
  if (currentModelConfig.value?.apiType === 'coze-video-workflow') {
    if (finalImages.length > 0) {
      formData.append('first_frame_image', finalImages[0])
      if (finalImages.length > 1) formData.append('last_frame_image', finalImages[1])
    }
    const cozeReferenceVideos = (referenceVideos.value || []).filter(Boolean)
    const cozeReferenceAudios = (referenceAudios.value || []).filter(Boolean)
    if (cozeReferenceVideos.length > 0) {
      formData.append('reference_videos', JSON.stringify(cozeReferenceVideos))
    }
    if (cozeReferenceAudios.length > 0) {
      formData.append('reference_audios', JSON.stringify(cozeReferenceAudios))
    }
    console.log('[VideoNode] Coze 视频工作流参考媒体 | 首帧:', finalImages.length > 0, '视频:', cozeReferenceVideos.length, '音频:', cozeReferenceAudios.length)
  }
  
  // GR 模式已写入独立的首尾帧或参考图字段。
  if (capturedState.apiType !== 'grsai-wan3' && finalImages.length > 0) {
    for (const imageUrl of finalImages) {
      formData.append('image_urls', imageUrl)
    }
  }

  if (capturedState.apiType === 'bytefor' && capturedState.byteforFaceCodes?.length > 0) {
    formData.append('bytefor_face_codes', JSON.stringify(capturedState.byteforFaceCodes))
    formData.append('seedance_face_codes', JSON.stringify(capturedState.byteforFaceCodes))
    console.log('[VideoNode] Bytefor 人物 face codes:', capturedState.byteforFaceCodes)
  }

  if (capturedState.isOmniVideoModel) {
    for (const referenceUrl of (capturedState.omniReferences || []).slice(0, OMNI_MAX_REFERENCES)) {
      formData.append('omni_references', referenceUrl)
    }
    console.log('[VideoNode] Omni 参考素材:', capturedState.omniReferences?.length || 0)
  }
  
  let response
  try {
    response = await fetch(getApiUrl('/api/videos/generate'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: formData
    })
  } catch (error) {
    error.clientSubmissionId = submission.submissionId
    error.isVideoSubmissionNetworkError = true
    throw error
  }
  
  const data = await response.json()
  
  if (!response.ok) {
    if (response.status === 429 && data.error === 'user_concurrent_limit_exceeded') {
      const err = new Error(data.message || translateUi('uiMessages.m4c69d777410e'))
      err.code = 'concurrent_limit_exceeded'
      err.payload = data
      err.clientSubmissionId = submission.submissionId
      throw err
    }
    if (response.status === 403 && data.error === 'model_package_required') {
      const err = new Error(data.message || translateUi('uiMessages.m861a77c9f9fb'))
      err.code = 'model_package_required'
      err.details = data.entitlement
      err.payload = data
      err.clientSubmissionId = submission.submissionId
      throw err
    }
    if (data?.error === 'prompt_safety_blocked') {
      const err = new Error(data.message || translateUi('uiMessages.m41be950b9833'))
      err.code = 'prompt_safety_blocked'
      err.safety = data.safety
      err.payload = data
      err.clientSubmissionId = submission.submissionId
      throw err
    }
    const err = new Error(resolveExternalMediaErrorMessage(data, translateUi('canvas.audioNode.generateFailed')))
    err.payload = data
    err.clientSubmissionId = submission.submissionId
    throw err
  }
  
  return {
    data,
    submissionId: submission.submissionId
  }
}

const NEW_OUTPUT_NODE_VERTICAL_GAP = 80

function parseAspectRatioValue(value) {
  const match = String(value || '').match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/)
  if (!match) return null
  const width = Number(match[1])
  const height = Number(match[2])
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null
  return { width, height }
}

function getCurrentNodeDisplayHeight(currentNode) {
  const measuredHeight = Number(currentNode.dimensions?.height || 0)
  const savedHeight = Number(currentNode.data?.nodeHeight || currentNode.data?.height || nodeHeight.value || 0)
  const displayWidth = Number(currentNode.dimensions?.width || currentNode.data?.nodeWidth || currentNode.data?.width || nodeWidth.value || 420)
  const detectedRatio = currentNode.data?.videoWidth && currentNode.data?.videoHeight
    ? `${currentNode.data.videoWidth}:${currentNode.data.videoHeight}`
    : ''
  const configuredRatio = availableAspectRatios.value.length > 0
    ? currentNode.data?.aspectRatio || selectedAspectRatio.value
    : ''
  const ratio = parseAspectRatioValue(detectedRatio || configuredRatio || '16:9')
  const ratioMediaHeight = ratio
    ? displayWidth * (ratio.height / ratio.width)
    : 0

  return Math.ceil(Math.max(measuredHeight, savedHeight, ratioMediaHeight, nodeHeight.value || 280))
}

function hasExistingMediaContent() {
  return props.data?.sourceVideo ||
    props.data?.output?.urls?.length > 0 ||
    props.data?.output?.url ||
    props.data?.videoUrl
}

// 创建新的视频节点用于接收新任务（当前节点已有内容或正在生成中时使用）
function createNewOutputNode() {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return null
  
  const displayHeight = getCurrentNodeDisplayHeight(currentNode)
  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x,
    y: currentNode.position.y + displayHeight + NEW_OUTPUT_NODE_VERTICAL_GAP
  }
  
  canvasStore.addNode({
    id: newNodeId,
    type: 'video',
    position: newNodePosition,
    zIndex: (currentNode.zIndex || 0) + 1,
    data: {
      title: t('canvas.nodes.video'),
      status: 'idle',
      prompt: promptText.value,
      model: selectedModel.value,
      aspectRatio: selectedAspectRatio.value,
      duration: selectedDuration.value,
      longCatDuration: longCatDuration.value,
      motionTransferDuration: motionTransferDuration.value,
      videoResolution: genericVideoResolutionOptions.value.length > 0 ? genericVideoResolution.value : '',
      ...(isRunningHubAiAppVideoModel.value ? { resolution: runningHubResolution.value } : {}),
      ...(isRunningHubAiAppVideoV31Model.value ? { v31Mode: v31Mode.value } : {}),
      generationMode: generationMode.value,
      referenceImages: referenceImages.value,
      // 复制上游连接信息
      hasUpstream: props.data.hasUpstream,
      inheritedData: props.data.inheritedData,
      imageOrder: props.data.imageOrder
    }
  })
  
  // 复制上游连接到新节点
  const upstreamEdges = canvasStore.edges.filter(e => e.target === props.id)
  upstreamEdges.forEach(edge => {
    canvasStore.addEdge({
      id: `edge_${edge.source}_${newNodeId}`,
      source: edge.source,
      target: newNodeId,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle
    })
  })
  
  console.log('[VideoNode] 创建新输出节点:', newNodeId)
  return newNodeId
}

// 单个节点执行生成任务（后台轮询，不阻塞UI）
async function executeNodeGeneration(nodeId, finalPrompt, finalImages, taskIndex, capturedState = {}) {
  capturedState.submissionTabId ||= canvasStore.getCurrentTab?.()?.id
  if (canvasStore.getCurrentTab?.()?.id === capturedState.submissionTabId) {
    capturedState.submissionWorkflowId ||= canvasStore.getCurrentTab?.()?.workflowId
  }
  const updateNode = (id, data) => updateVideoSubmissionNode(id, data, capturedState)
  const processingStartedAt = Date.now()
  try {
    // 清除旧的任务 ID，避免角色创建时使用过期的 ID
    await updateNode(nodeId, {
      status: 'processing',
      progress: translateUi('uiMessages.mcc403ea1cff2'),
      clientSubmissionId: null,
      processingStartedAt,
      seedanceDraft: capturedState.seedanceDraft === true,
      taskId: null,
      soraTaskId: null,
      safetyError: null,
      _preserveRawVideoError: false
    })
    
    const { data: result, submissionId } = await sendGenerateRequest(nodeId, finalPrompt, finalImages, capturedState)
    const taskId = result.task_id || result.id
    
    if (taskId) {
      console.log(`[VideoNode] 任务 ${taskIndex + 1} 已提交:`, taskId)
      markSubmissionTaskCreated(submissionId, taskId)

      // 注册到后台任务管理器（即使用户离开画布也继续执行）
      const currentTab = { id: capturedState.submissionTabId }
      registerTask({
        taskId,
        type: capturedState.isHeygenMode ? 'digital-human-video' : 'video',
        nodeId,
        tabId: currentTab?.id,
        metadata: {
          prompt: finalPrompt,
          model: selectedModel.value,
          aspectRatio: selectedAspectRatio.value,
          clientSubmissionId: submissionId
        }
      })

      // 立即把 taskId 写回节点 data，确保工作流落盘后仍能恢复轮询。
      // 不写入会导致：刷新/离开画布、且 backgroundTaskManager 的 localStorage
      // 任务被清理（完成 5s 后自动清理）之后，shouldResumeCanvasVideoNodeWithoutTask
      // 找不到 taskId，节点永远停在"生成中"，直到 120 分钟超时才标失败。
      await updateNode(nodeId, {
        status: 'processing',
        progress: translateUi('uiMessages.m6c7ddc5a86aa'),
        taskId,
        soraTaskId: taskId,
        taskType: capturedState.isHeygenMode ? 'digital-human-video' : 'video',
        clientSubmissionId: submissionId
      })

      // ⚠️ 不再调用 pollVideoTaskForNode，使用 backgroundTaskManager 统一轮询
      // 🔧 修复：避免双重轮询导致页面卡顿（Chrome弹出"重新加载此网站"）
      // backgroundTaskManager 会通过事件通知任务状态变化
      // 事件监听已在 onMounted 中设置：background-task-complete/failed/progress
      
      // 任务已提交，立即返回 taskId（不等待轮询结果）
      window.dispatchEvent(new CustomEvent('canvas-history-invalidate', {
        detail: { taskId, type: 'video', phase: 'submitted' }
      }))
      return taskId
    } else if (extractVideoUrl(result)) {
      const videoUrl = extractVideoUrl(result)
      await updateNode(nodeId, {
        status: 'success',
        output: {
          type: 'video',
          url: videoUrl
        }
      })
      removeGenerationSubmission(submissionId)
      window.dispatchEvent(new CustomEvent('canvas-history-invalidate', {
        detail: { type: 'video', phase: 'completed' }
      }))
      return videoUrl
    }
    
    throw new Error(translateUi('canvas.imageNode.noResult'))
  } catch (error) {
    console.error(`[VideoNode] 任务 ${taskIndex + 1} 失败:`, error)
    const model = capturedState.model || selectedModel.value
    const submissionId = error?.clientSubmissionId
    const taskId = error?.payload?.task_id || error?.payload?.id
    if (submissionId && taskId) {
      markSubmissionTaskCreated(submissionId, taskId)
      const currentTab = { id: capturedState.submissionTabId }
      registerTask({
        taskId,
        type: capturedState.isHeygenMode ? 'digital-human-video' : 'video',
        nodeId,
        tabId: currentTab?.id,
        metadata: {
          prompt: finalPrompt,
          model,
          aspectRatio: selectedAspectRatio.value,
          clientSubmissionId: submissionId,
          restoredFromErrorResponse: true
        }
      })
      await updateNode(nodeId, {
        status: 'processing',
        progress: translateUi('canvas.audioNode.generating'),
        taskId,
        soraTaskId: taskId,
        taskType: capturedState.isHeygenMode ? 'digital-human-video' : 'video',
        clientSubmissionId: submissionId
      })
      return taskId
    }
    if (isPromptSafetyBlockedError(error)) {
      if (submissionId) removeGenerationSubmission(submissionId)
      const dialog = buildPromptSafetyDialog(error)
      await updateNode(nodeId, {
        status: 'error',
        progress: null,
        error: dialog.message,
        safetyError: {
          code: error.code,
          message: error.message,
          safety: error.safety,
          payload: error.payload
        }
      })
      return null
    }
    const submissionTimedOut = error?.payload?.error === 'generation_failed' &&
      error.payload.message === 'Query inactivity timeout'
    if (submissionId && (submissionTimedOut || isTransientVideoSubmissionError(error))) {
      if (submissionTimedOut) markVideoSubmissionResponseTimedOut(submissionId)
      await updateNode(nodeId, {
        status: 'processing',
        progress: translateUi('uiMessages.mb3708629b7d4'),
        clientSubmissionId: submissionId,
        processingStartedAt,
        error: null
      })
      requestPendingVideoSubmissionRecovery(submissionId)
      return submissionId
    }
    if (submissionId) removeGenerationSubmission(submissionId)
    await updateNode(nodeId, {
      status: 'error',
      progress: null,
      error: formatVideoNodeErrorMessage(error.message, { model })
    })
    return null
  }
}

// 轮询视频任务状态（针对特定节点）
async function pollVideoTaskForNode(taskId, nodeId, isOffPeak = false, taskCreatedAt = null) {
  const token = localStorage.getItem('token')
  // 所有视频任务统一 40 分钟硬超时，与后端一致。
  const MAX_POLL_TIME = 40 * 60 * 1000
  const NORMAL_POLL_INTERVAL = 4000 // 普通模式4秒轮询一次
  const startTime = taskCreatedAt || Date.now()
  
  return new Promise((resolve, reject) => {
    // 轮询状态：用于处理临时URL等待云存储URL的场景
    const pollState = {
      waitedForCloudUrl: false,
      cloudUrlWaitCount: 0
    }
    
    const poll = async () => {
      try {
        const response = await fetch(getApiUrl(`/api/videos/task/${taskId}`), {
          headers: { 
            ...getTenantHeaders(), 
            ...(token ? { Authorization: `Bearer ${token}` } : {}) 
          }
        })
        
        if (!response.ok) {
          reject(new Error(translateUi('uiMessages.m935974010ab6')))
          return
        }
        
        const data = await response.json()
        console.log(`[VideoNode] 节点 ${nodeId} 任务状态:`, data)
        
        // 更新进度
        canvasStore.updateNodeData(nodeId, { 
          progress: translateUi('canvas.audioNode.generating'),
          processingStartedAt: props.data.processingStartedAt || startTime
        })
        
        // 检查完成状态
        const status = (data.status || '').toLowerCase()
        if (status === 'completed' || status === 'success') {
          const videoUrl = extractVideoUrl(data)
          if (videoUrl) {
            // 检查是否是临时外部URL（如即梦视频的capcut.com URL）
            // 这些临时URL可能有跨域问题或会过期，需要等待后端上传到云存储
            const isTemporaryUrl = videoUrl.includes('capcut.com') || 
                                   videoUrl.includes('bytedance.com') ||
                                   videoUrl.includes('douyinvod.com')
            
            // 如果是临时URL，且还没有等待过云存储URL，继续轮询几次
            if (isTemporaryUrl && !pollState.waitedForCloudUrl) {
              pollState.cloudUrlWaitCount = (pollState.cloudUrlWaitCount || 0) + 1
              // 最多额外等待3次（约12秒），让后端完成异步上传
              if (pollState.cloudUrlWaitCount <= 3) {
                console.log(`[VideoNode] 检测到临时URL，等待云存储URL (第${pollState.cloudUrlWaitCount}次)...`)
                setTimeout(poll, NORMAL_POLL_INTERVAL)
                return
              }
              pollState.waitedForCloudUrl = true
              console.log('[VideoNode] 云存储URL等待超时，使用临时URL')
            }
            
            canvasStore.updateNodeData(nodeId, {
              status: 'success',
              output: {
                type: 'video',
                url: videoUrl
              },
              // 保存任务 ID，用于角色创建等功能
              taskId: taskId,
              soraTaskId: data.task_id || taskId
            })
            resolve(videoUrl)
            return
          }
        }
        
        // 检查失败状态
        if (status === 'failed' || status === 'failure' || status === 'error') {
          reject(new Error(data.error || data.fail_reason || translateUi('uiMessages.m5a586025ef2c')))
          return
        }

        // 后端查询优先，以确保超时任务进入统一退款链路；这里只保留前端兜底。
        if (Date.now() - startTime > MAX_POLL_TIME) {
          reject(new Error(translateUi('uiMessages.maaa706624ce5')))
          return
        }
        
        setTimeout(poll, NORMAL_POLL_INTERVAL)

      } catch (error) {
        reject(error)
      }
    }
    
    // 开始轮询
    poll()
  })
}

async function ensureReferenceVideoUrlsAccessible(nodeId, targetNodeId, currentRefVideos = referenceVideos.value || []) {
  const hasBlobVideos = currentRefVideos.some(url => url.startsWith('blob:'))
  if (!hasBlobVideos) return currentRefVideos

  console.log('[VideoNode] 检测到参考视频含 blob URL，开始上传到云端...')
  canvasStore.updateNodeData(targetNodeId, { progress: translateUi('uiMessages.meb23b982fc46') })

  const accessibleVideos = [...currentRefVideos]
  for (const [videoIndex, videoUrl] of currentRefVideos.entries()) {
    if (!videoUrl.startsWith('blob:')) continue
    try {
      const resp = await fetch(videoUrl)
      if (!resp.ok) throw new Error(translateUi('uiMessages.m974f82632605', { value1: (resp.status) }))
      const blob = await resp.blob()
      const file = new File([blob], `ref_video_${Date.now()}.mp4`, { type: blob.type || 'video/mp4' })

      const uploadResult = await uploadCanvasMedia(file, 'video')
      if (uploadResult.status !== 'completed' || !uploadResult.url) {
        throw new Error(translateUi('uiMessages.m909a1763f7f8'))
      }
      accessibleVideos[videoIndex] = uploadResult.url
      console.log('[VideoNode] 参考视频 blob 上传成功:', uploadResult.url)
      const upstreamEdges = canvasStore.edges.filter(e => e.target === nodeId)
      for (const edge of upstreamEdges) {
        const sn = canvasStore.nodes.find(n => n.id === edge.source)
        if (!sn?.data) continue
        if (sn.data.sourceVideo === videoUrl) {
          canvasStore.updateNodeData(sn.id, { sourceVideo: uploadResult.url })
          break
        }
        if (sn.data.output?.url === videoUrl) {
          canvasStore.updateNodeData(sn.id, { output: { ...sn.data.output, url: uploadResult.url } })
          break
        }
      }
    } catch (err) {
      console.error('[VideoNode] 参考视频 blob 上传失败:', err.message)
      throw err
    }
  }

  console.log('[VideoNode] 参考视频处理完成，当前列表:', referenceVideos.value)
  return accessibleVideos
}

// 后台执行生成的重操作（图片压缩/上传/API提交），不阻塞UI
async function processGenerationInBackground(targetNodeId, allNodeIds, finalPrompt, finalImages, generateCount, capturedState, submitFingerprint = '') {
  const submissionTab = canvasStore.getCurrentTab?.()
  capturedState.submissionTabId = submissionTab?.id
  capturedState.submissionWorkflowId = submissionTab?.workflowId
  const updateNode = (id, data) => updateVideoSubmissionNode(id, data, capturedState)
  let submissionsStarted = false
  try {
    // 图片压缩：仅对有严格大小要求的 API 类型（如 kling）做前端预压缩，其他类型传原图
    if (finalImages.length > 0) {
      finalImages = await compressVideoInputImages(finalImages, capturedState.apiType, { wanMode: capturedState.wanMode })
    }
    
    // Seedance 2.0 角色素材处理
    // 进入与替换以实时收集的 characterReplacements 为准：capturedState.characterAssetUris 是
    // 提交瞬间的快照，与后台实时遍历存在竞态，快照为空会整体跳过替换，导致已过审角色资产
    // 以预览 URL 直传 API（seedance-2.0/2.5 表现一致）。
    if (capturedState.isSeedance2) {
      const characterReplacements = collectSeedanceMediaReplacements(capturedState.nodeId, {
        includeCharacters: true,
        includeQuickAssets: false
      })
      if (capturedState.isSeedanceOpenApiPro && capturedState.faceCodes?.length > 0) {
        const charHttpUrls = new Set(characterReplacements.flatMap(item => item.sourceUrls || []))
        finalImages = finalImages.filter(u => !charHttpUrls.has(u))
        console.log('[VideoNode] Seedance OpenAPI Pro 仅保留普通参考图，角色素材通过 face codes 传递:', capturedState.faceCodes, '最终图片列表:', finalImages)
      }
      if (!capturedState.isSeedanceOpenApiPro && characterReplacements.length > 0) {
        // finalImages 在捕获与 ensureAccessibleUrls 中会经 normalizeModelImageUrl 剥掉缩略参数/
        // 解包代理，sourceUrls 是角色节点原始 URL；两侧按同一规则归一化后匹配，避免精确匹配
        // 失配导致预览 URL 留在 @图片1、asset:// 被追加到末尾。
        finalImages = applyOrderedMediaReplacements(finalImages, characterReplacements, { normalizeUrl: normalizeModelImageUrl })
        console.log('[VideoNode] Seedance 2.0 注入角色素材 Asset URI:', capturedState.characterAssetUris, '最终图片列表:', finalImages)
      }
    }

    if (capturedState.apiType === 'bytefor' && capturedState.byteforFaceCodes?.length > 0) {
      const byteforCharHttpUrls = new Set()
      const upstreamEdges = canvasStore.edges.filter(e => e.target === capturedState.nodeId)
      for (const edge of upstreamEdges) {
        const sn = canvasStore.nodes.find(n => n.id === edge.source)
        if (sn?.type === 'bytefor-character') {
          if (sn.data?.assetUrl) byteforCharHttpUrls.add(sn.data.assetUrl)
          if (sn.data?.thumbnailUrl) byteforCharHttpUrls.add(sn.data.thumbnailUrl)
          if (sn.data?.thumbnail_url) byteforCharHttpUrls.add(sn.data.thumbnail_url)
          if (sn.data?.output?.url) byteforCharHttpUrls.add(sn.data.output.url)
          if (sn.data?.output?.urls) sn.data.output.urls.forEach(u => byteforCharHttpUrls.add(u))
        }
      }
      finalImages = finalImages.filter(u => !byteforCharHttpUrls.has(u))
      console.log('[VideoNode] Bytefor 角色素材通过 face codes 传递:', capturedState.byteforFaceCodes, '最终图片列表:', finalImages)
    }

    if (capturedState.isSeedance2) {
      const quickReplacements = collectSeedanceMediaReplacements(capturedState.nodeId, {
        includeCharacters: false,
        includeQuickAssets: true
      })
      if (quickReplacements.length > 0) {
        finalImages = applyOrderedMediaReplacements(finalImages, quickReplacements, { normalizeUrl: normalizeModelImageUrl })
        console.log('[VideoNode] Seedance 2.0 注入快捷过审 Asset URI:', capturedState.quickAssetUris, '最终图片列表:', finalImages)
      }
    }
    
    // 确保参考图片可访问（可能耗时：串行 fetch + upload）
    if (finalImages.length > 0) {
      console.log('[VideoNode] 后台处理参考图片 URL，确保可访问性...')
      await updateNode(targetNodeId, { progress: translateUi('uiMessages.m0c010352e01b') })
      finalImages = await ensureAccessibleUrls(finalImages)
      if (finalImages.length === 0) {
        throw new Error(translateUi('uiMessages.m141625726a02'))
      }
      console.log('[VideoNode] 处理后的可访问 URLs:', finalImages)
    }
    
    if (capturedState.isSeedance2 && ['seedance-2.0', 'seedance-2.5', 'ant', 'ctyun-seedance'].includes(capturedState.apiType) &&
        ['multimodal_ref', 'video_edit', 'video_extend'].includes(capturedState.seedanceMode)) {
      const upstreamIds = new Set(canvasStore.edges.filter(edge => edge.target === capturedState.nodeId).map(edge => edge.source))
      const videoNodes = canvasStore.nodes.filter(node => upstreamIds.has(node.id) && VIDEO_NODE_TYPES.includes(node.type))
      capturedState.referenceVideos = await refreshPendingSeedanceVideoReferences(capturedState.referenceVideos, videoNodes, {
        loadAsset: getSeedanceAsset,
        updateAsset(nodeId, asset) {
          if (canvasStore.getCurrentTab?.()?.id !== capturedState.submissionTabId) return
          const data = canvasStore.nodes.find(node => node.id === nodeId)?.data
          if (data?.seedanceQuickAsset?.assetId === asset.assetId && getSeedanceSourceUrl(data, 'Video') === asset.sourceUrl) {
            canvasStore.updateNodeData(nodeId, { seedanceQuickAsset: asset })
          }
        }
      })
    }

    const shouldPrepareReferenceVideos = capturedState.isSeedance2 ||
      capturedState.isOmniVideoModel ||
      capturedState.isCozeVideoSwapModel ||
      (capturedState.apiType === 'wan' && ['r2v', 'videoedit', 'animate_mix'].includes(capturedState.wanMode)) ||
      (capturedState.isMinimaxH3 && capturedState.minimaxH3Mode === 'multimodal_ref') ||
      (capturedState.apiType === 'atlascloud-wan3' && capturedState.wan3Mode === 'multimodal_ref')
    if (shouldPrepareReferenceVideos) {
      const accessibleReferenceVideos = await ensureReferenceVideoUrlsAccessible(capturedState.nodeId, targetNodeId, capturedState.referenceVideos)
      capturedState.referenceVideos = accessibleReferenceVideos
      if (capturedState.isOmniVideoModel) {
        capturedState.omniReferences = buildOmniReferenceUrls(finalImages, accessibleReferenceVideos)
      }
      if (capturedState.isCozeVideoSwapModel) {
        capturedState.motionVideoUrl = accessibleReferenceVideos?.[0] || capturedState.motionVideoUrl
      }
    }

    // 确保参考音频可访问（blob URL 无法被外部 API 使用）
    if (capturedState.isSeedance2 || capturedState.isMinimaxH3 || capturedState.apiType === 'atlascloud-wan3') {
      const currentRefAudios = [...(capturedState.referenceAudios || referenceAudios.value || [])]
      const hasBlobAudios = currentRefAudios.some(url => url.startsWith('blob:'))
      if (hasBlobAudios) {
        console.log('[VideoNode] 检测到参考音频含 blob URL，开始上传到云端...')
        await updateNode(targetNodeId, { progress: translateUi('uiMessages.m26f98c523ba4') })
        for (const [audioIndex, audioUrl] of currentRefAudios.entries()) {
          if (!audioUrl.startsWith('blob:')) continue
          try {
            const resp = await fetch(audioUrl)
            if (!resp.ok) throw new Error(translateUi('uiMessages.m526cc035dc4d', { value1: (resp.status) }))
            const blob = await resp.blob()
            const ext = blob.type?.includes('wav') ? '.wav' : '.mp3'
            const file = new File([blob], `ref_audio_${Date.now()}${ext}`, { type: blob.type || 'audio/mpeg' })
            
            const uploadResult = await uploadCanvasMedia(file, 'audio')
            if (uploadResult.status !== 'completed' || !uploadResult.url) {
              throw new Error(translateUi('uiMessages.m909a1763f7f8'))
            }
            currentRefAudios[audioIndex] = uploadResult.url
            console.log('[VideoNode] 参考音频 blob 上传成功:', uploadResult.url)
            const upstreamEdges = canvasStore.edges.filter(e => e.target === capturedState.nodeId)
            for (const edge of upstreamEdges) {
              const sn = canvasStore.nodes.find(n => n.id === edge.source)
              if (!sn?.data) continue
              if (sn.data.audioUrl === audioUrl) {
                await updateNode(sn.id, { audioUrl: uploadResult.url })
                break
              }
              if (sn.data.audioData === audioUrl) {
                await updateNode(sn.id, { audioData: uploadResult.url })
                break
              }
              if (sn.data.output?.url === audioUrl) {
                await updateNode(sn.id, { output: { ...sn.data.output, url: uploadResult.url } })
                break
              }
            }
          } catch (err) {
            console.error('[VideoNode] 参考音频 blob 上传失败:', err.message)
            throw err
          }
        }
        console.log('[VideoNode] 参考音频处理完成，当前列表:', referenceAudios.value)
      }
      capturedState.referenceAudios = currentRefAudios
    }
    
    await updateNode(targetNodeId, { progress: translateUi('uiMessages.mcc403ea1cff2') })
    
    // 提交所有任务
    submissionsStarted = true
    const submitPromises = allNodeIds.map((nodeId, index) =>
      executeNodeGeneration(nodeId, finalPrompt, finalImages, index, capturedState)
    )
    
    const allResults = await Promise.all(submitPromises)
    const successResults = allResults.filter(r => r !== null)
    const submittedNodes = canvasStore.getCurrentTab?.()?.id === capturedState.submissionTabId
      ? canvasStore.nodes : (submissionTab?.nodes || [])
    const batchSafetyError = findBatchSafetyError(allNodeIds.map(nodeId =>
      submittedNodes.find(node => node.id === nodeId)?.data
    ))
    
    console.log('[VideoNode] 全部任务已提交:', successResults.length, '/', generateCount)
    
    if (successResults.length > 0 && batchSafetyError) {
      const dialog = buildPromptSafetyDialog(batchSafetyError)
      errorMessage.value = dialog.message
      await showAlert(dialog.message, dialog.title, dialog.detail)
    }

    if (successResults.length === 0) {
      const firstNodeData = submittedNodes.find(n => n.id === allNodeIds[0])?.data
      if (batchSafetyError) {
        const safetyErr = new Error(batchSafetyError.message || firstNodeData?.error || translateUi('uiMessages.m41be950b9833'))
        safetyErr.code = batchSafetyError.code
        safetyErr.safety = batchSafetyError.safety
        safetyErr.payload = batchSafetyError.payload
        throw safetyErr
      }
      const specificError = firstNodeData?.error || translateUi('uiMessages.m083ec24da189')
      throw new Error(specificError)
    }
    
    window.dispatchEvent(new CustomEvent('user-info-updated'))
    
  } catch (error) {
    console.error('[VideoNode] 后台生成失败:', error)
    if (!submissionsStarted) {
      const model = capturedState.model || selectedModel.value
      const batchError = formatVideoNodeErrorMessage(error.message || translateUi('canvas.audioNode.generateFailed'), { model })
      for (const nodeId of allNodeIds) {
        await updateNode(nodeId, {
          status: 'error',
          progress: null,
          error: batchError
        })
      }
    }
    if (error.code === 'concurrent_limit_exceeded') {
      showAlert(error.message, translateUi('uiMessages.m44c5959863d8'))
      return
    }
    if (isPromptSafetyBlockedError(error)) {
      const dialog = buildPromptSafetyDialog(error)
      errorMessage.value = dialog.message
      await updateNode(targetNodeId, {
        status: 'error',
        error: dialog.message
      })
      await showAlert(dialog.message, dialog.title, dialog.detail)
      return
    }
    const model = capturedState.model || selectedModel.value
    errorMessage.value = formatVideoNodeErrorMessage(error.message || translateUi('canvas.audioNode.generateFailed'), { model })
    await updateNode(targetNodeId, {
      status: 'error',
      error: formatVideoNodeErrorMessage(error.message, { model })
    })
  } finally {
    if (submitFingerprint) {
      duplicateSubmitGuard.release(submitFingerprint)
    }
  }
}

// 开始生成（点击后立即响应，重操作全部后台执行）
const seedanceDraftQuote = ref(null)
const seedanceDraftQuoteError = ref('')
const generatingSeedanceFinal = ref(false)
const currentSeedanceDraftTaskId = computed(() => props.data.seedanceDraft === true && props.data.status === 'success'
  ? (props.data.taskId || props.data.soraTaskId || '') : '')

watch(currentSeedanceDraftTaskId, async taskId => {
  seedanceDraftQuote.value = null
  seedanceDraftQuoteError.value = ''
  if (!taskId || props.data.readonly) return
  try {
    const token = localStorage.getItem('token')
    const response = await fetch(getApiUrl(`/api/videos/task/${encodeURIComponent(taskId)}/draft-quote`), {
      headers: { ...getTenantHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    })
    const quote = await response.json()
    if (!response.ok) throw new Error(quote.message || translateUi('uiMessages.m4e4a65c2bb2a'))
    if (currentSeedanceDraftTaskId.value === taskId) seedanceDraftQuote.value = quote
  } catch (error) {
    if (currentSeedanceDraftTaskId.value === taskId) seedanceDraftQuoteError.value = error.message
  }
}, { immediate: true })

async function setSeedanceDraftEnabled(enabled, resolution = selectedVideoParameterResolution.value) {
  if (!supportsSeedanceDraft.value || props.data.readonly || savingSeedanceDraft.value || isGenerating.value) return
  if (enabled && resolution !== '480p') return
  savingSeedanceDraft.value = true
  const tabId = canvasStore.getCurrentTab()?.id
  try {
    const { workflowId } = await ensureCanvasWorkflowForVideoSubmission(props.id)
    const data = { seedanceDraftEnabled: enabled, seedanceResolution: resolution, videoResolution: resolution }
    const node = canvasStore.nodes?.find(item => item.id === props.id)
    const baseVersion = Number(node?.version) || Number(canvasStore.getCurrentTab()?.savedNodeVersions?.[props.id]) || Number(props.data?._baseVersion)
    if (!Number.isSafeInteger(baseVersion) || baseVersion < 1) throw new Error(translateUi('uiMessages.mb6d8baa52e0f'))
    const result = await patchWorkflowNode(workflowId, props.id, { data }, baseVersion)
    if (canvasStore.getCurrentTab()?.id === tabId) {
      canvasStore.updateNodeData(props.id, data, { silent: true })
      canvasStore.applyWorkflowSaveVersions({ id: workflowId, node_versions: { ...canvasStore.getCurrentTab().savedNodeVersions, [props.id]: result.version } })
      syncGenericVideoResolution(resolution)
    }
  } catch (error) { showToast(error.message || translateUi('uiMessages.m314feb0fc357'), 'error') }
  finally { savingSeedanceDraft.value = false }
}

async function handleSeedanceDraftFinal() {
  const quote = seedanceDraftQuote.value
  if (!quote || generatingSeedanceFinal.value || props.data.readonly) return
  if (Date.now() >= quote.expires_at) { showToast(translateUi('uiMessages.m305c6b0af2c7'), 'error'); return }
  if (userPoints.value < quote.points_cost) { await showInsufficientPointsDialog(quote.points_cost, userPoints.value, 1); return }
  generatingSeedanceFinal.value = true
  try {
    const nodeId = createNewOutputNode()
    if (!nodeId) throw new Error(translateUi('uiMessages.mc027186cd34c'))
    canvasStore.updateNodeData(nodeId, { model: quote.model, duration: String(quote.duration), seedanceResolution: '1080p', videoResolution: '1080p', seedanceDraftEnabled: false, seedanceDraft: false, seedanceDraftSourceTaskId: quote.task_id })
    await executeNodeGeneration(nodeId, props.data.prompt || '', [], 0, { model: quote.model, seedanceDraftTaskId: quote.task_id })
  } catch (error) { showToast(error.message || translateUi('uiMessages.me7ca49737ed1'), 'error') }
  finally { generatingSeedanceFinal.value = false }
}

async function handleGenerate(options = {}) {
  const { retry = false } = options
  if (isGenerating.value || selectedModelInputError.value) return
  if (findBlockingCanvasUploads(canvasStore.nodes, canvasStore.edges, props.id).length > 0) {
    showToast(translateUi('uiMessages.m97f1343b0c9b'), 'warning')
    return
  }
  collapseConfigPanel()
  
  // 动态获取上游节点的最新数据
  const upstreamData = getUpstreamData()
  const userPrompt = promptText.value.trim()
  
  // 拼接提示词
  const upstreamPromptText = upstreamData.prompts.join('\n')
  let finalPrompt = ''
  if (upstreamPromptText && userPrompt) {
    finalPrompt = `${upstreamPromptText}\n${userPrompt}`
  } else {
    finalPrompt = upstreamPromptText || userPrompt || inheritedPrompt.value
  }
  
  // 对提示词中的 @视频/@图片/@音频 标记进行转义
  if (supportsMediaTags.value) {
    finalPrompt = escapePromptTags(finalPrompt)
  }

  if (grsaiLimits.value && !String(finalPrompt || '').trim()) {
    await showAlert(t('canvas.grsai.promptRequired'), t('common.info'))
    return
  }

  if (isWan3Model.value || isRouterBeeWan3Model.value) {
    const index = findMissingVideoMention(finalPrompt, referenceVideos.value.length)
    if (index !== null) {
      await showAlert(translateUi('canvas.missingVideoReference', { index }), translateUi('common.info'))
      return
    }
  }

  const isHeygenFlow = isHeygenModelSelected.value || upstreamData.digitalHumans.length > 0
  const isDigitalHumanFlow = upstreamData.digitalHumans.length > 0
  if (isDigitalHumanFlow && upstreamData.digitalHumans.length > 1) {
    await showAlert(translateUi('uiMessages.m6c83ab9e8487'), translateUi('common.info'))
    return
  }
  if (isDigitalHumanFlow && upstreamData.audios.length === 0) {
    await showAlert(translateUi('uiMessages.m9c415b383fa7'), translateUi('common.info'))
    return
  }
  if (!isDigitalHumanFlow && isHeygenFlow && (upstreamData.videos.length === 0 || upstreamData.audios.length === 0)) {
    await showAlert(translateUi('uiMessages.m8a726ae40b68'), translateUi('common.info'))
    return
  }
  if (!isDigitalHumanFlow && isHeygenFlow && !props.data?.heygenChannelId) {
    await showAlert(translateUi('uiMessages.m6251977ab517'), translateUi('common.info'))
    return
  }
  
  // 校验参考视频与生成视频合计时长，GR 只限制参考视频总时长。
  let validatedVideoDuration
  const outputSeconds = Number(selectedDuration.value || 10)
  if (!isHeygenFlow && (isWan3Model.value || isRouterBeeWan3Model.value) && outputSeconds > 0) {
    const referenceUrls = wan3ReferenceUrls.value
    const model = selectedModel.value
    const duration = selectedDuration.value
    isGenerating.value = true
    try {
      await nextTick()
      const request = wan3ReferenceDurationRequest
      const durations = await request
      const currentReferenceUrls = wan3ReferenceUrls.value
      if (request !== wan3ReferenceDurationRequest || referenceUrls.length !== currentReferenceUrls.length ||
          referenceUrls.some((url, index) => url !== currentReferenceUrls[index]) ||
          model !== selectedModel.value || duration !== selectedDuration.value) return

      if (durations?.length !== referenceUrls.length || durations.some(seconds => !Number.isFinite(seconds) || seconds <= 0)) {
        await showAlert(translateUi('uiMessages.m856c308013df'), translateUi('common.info'))
        return
      }
      const inputSeconds = durations.reduce((total, seconds) => total + seconds, 0)
      if (grsaiLimits.value && inputSeconds > grsaiLimits.value.maxMediaSeconds) {
        await showAlert(t('canvas.grsai.videoDuration', { seconds: grsaiLimits.value.maxMediaSeconds }), t('common.info'))
        return
      }
      if (!grsaiLimits.value && inputSeconds + outputSeconds > 30 + 1e-9) {
        await showAlert(uiLanguage.value?.startsWith('zh')
          ? '该模型的参考视频秒数+生成秒数不能大于30秒，如参考视频较长建议裁剪后分段生成。'
          : 'Reference videos and generated output must total 30 seconds or less. For long references, trim them and generate the video in segments.',
        translateUi('common.info'))
        return
      }
      validatedVideoDuration = String(outputSeconds)
    } finally {
      isGenerating.value = false
    }
  }

  // 合并参考图片
  let finalImages = referenceImages.value.length > 0 ? normalizeModelImageUrls(referenceImages.value) : []
  
  console.log('[VideoNode] 生成参数（处理前）:', { 
    userPrompt,
    upstreamPrompts: upstreamData.prompts,
    upstreamPromptText,
    finalPrompt,
    upstreamImages: upstreamData.images,
    finalImages,
    model: selectedModel.value,
    duration: selectedDuration.value,
    longCatDuration: longCatDuration.value,
    motionTransferDuration: motionTransferDuration.value,
    count: selectedCount.value,
    currentStatus: props.data.status
  })
  
  if (!isHeygenFlow && isSeedance2Model.value) {
    const seedanceReferenceCountMessage = validateSeedanceReferenceCounts({
      imageCount: finalImages.length,
      videoCount: referenceVideos.value.length,
      audioCount: referenceAudios.value.length,
      limits: seedance2Limits.value
    })
    if (seedanceReferenceCountMessage) {
      await showAlert(seedanceReferenceCountMessage, translateUi('common.info'))
      return
    }
    const seedanceValidationMessage = validateSeedanceModeInputs({
      mode: selectedSeedance2Mode.value,
      imageCount: Math.min(finalImages.length, SEEDANCE_MAX_IMAGES),
      videoCount: Math.min(referenceVideos.value.length, SEEDANCE_MAX_VIDEOS),
      audioCount: Math.min(referenceAudios.value.length, SEEDANCE_MAX_AUDIOS)
    })
    if (seedanceValidationMessage) {
      await showAlert(seedanceValidationMessage, translateUi('common.info'))
      return
    }
    const seedance25PromptValidationMessage = validateSeedance25ModePrompt({
      modelConfig: currentModelConfig.value,
      mode: selectedSeedance2Mode.value,
      prompt: finalPrompt
    })
    if (seedance25PromptValidationMessage) {
      await showAlert(seedance25PromptValidationMessage, translateUi('common.info'))
      return
    }
    if (['multimodal_ref', 'video_edit', 'video_extend'].includes(selectedSeedance2Mode.value)) {
      const upstreamEdges = canvasStore.edges.filter(e => e.target === props.id)
      let totalVideoDuration = 0
      for (const edge of upstreamEdges) {
        const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
        const dur = Number(sourceNode?.data?.videoDuration)
        if (!Number.isFinite(dur) || dur <= 0) continue
        const minReferenceVideoDuration = seedance25ModeConstraints.value?.minReferenceVideoDuration || 2
        const maxReferenceVideoDuration = seedance25ModeConstraints.value?.maxReferenceVideoDuration || seedance2Limits.value.maxDuration
        if (dur < minReferenceVideoDuration || dur > maxReferenceVideoDuration) {
          await showAlert(translateUi('uiMessages.m93c2b74af905', { value1: (minReferenceVideoDuration), value2: (maxReferenceVideoDuration) }), translateUi('common.info'))
          return
        }
        totalVideoDuration += dur
      }
      const totalVideoCap = seedance2Limits.value.maxReferenceVideoDuration
      if (totalVideoDuration > totalVideoCap) {
        await showAlert(translateUi('uiMessages.mf222801ef042', { value1: (totalVideoCap) }), translateUi('common.info'))
        return
      }
    }
  }

  // MiniMax H3 官方直连：模式输入校验（多模态参考视频时长限制与 Seedance 一致）
  if (!isHeygenFlow && isMinimaxH3Model.value) {
    const h3Mode = selectedMinimaxH3Mode.value || minimaxH3DefaultMode.value
    if (h3Mode === 'image2video_first' && finalImages.length === 0) {
      await showAlert(translateUi('uiMessages.ma31080a10ece'), translateUi('common.info'))
      return
    }
    if (h3Mode === 'image2video_first_last' && finalImages.length < 2) {
      await showAlert(translateUi('uiMessages.mc75a643193dd'), translateUi('common.info'))
      return
    }
    if (h3Mode === 'multimodal_ref' && finalImages.length === 0 && referenceVideos.value.length === 0 && !(isAtlasCloudVideoModel.value && referenceAudios.value.length > 0)) {
      await showAlert(translateUi('uiMessages.m945b716e8aa9'), translateUi('common.info'))
      return
    }
    if (h3Mode === 'multimodal_ref') {
      const upstreamEdges = canvasStore.edges.filter(e => e.target === props.id)
      let totalH3VideoDuration = 0
      for (const edge of upstreamEdges) {
        const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
        const dur = Number(sourceNode?.data?.videoDuration)
        if (!Number.isFinite(dur) || dur <= 0) continue
        if (dur < 2 || dur > 15) {
          await showAlert(translateUi('uiMessages.m9876b6ee03c2'), translateUi('common.info'))
          return
        }
        totalH3VideoDuration += dur
      }
      if (totalH3VideoDuration > 15) {
        await showAlert(translateUi('uiMessages.me0e1486cb8ba'), translateUi('common.info'))
        return
      }
    }
  }

  if (!isHeygenFlow && isWanModel.value) {
    const wanMode = selectedWanMode.value
    const wanReferenceCount = finalImages.length + referenceVideos.value.length
    if (!finalPrompt) {
      await showAlert(translateUi('uiMessages.ma2e92420541f'), translateUi('common.info'))
      return
    }
    if (wanMode === 'i2v' && finalImages.length === 0) {
      await showAlert(translateUi('uiMessages.mc1e63404bd3f'), translateUi('common.info'))
      return
    }
    if (wanMode === 'i2v' && finalImages.length > 1) {
      await showAlert(translateUi('uiMessages.m2f6912e2ea02'), translateUi('common.info'))
      return
    }
    if (wanMode === 'r2v' && wanReferenceCount === 0) {
      await showAlert(translateUi('uiMessages.mb54e4887d7ae'), translateUi('common.info'))
      return
    }
    if (wanMode === 'r2v' && wanReferenceCount > 5) {
      await showAlert(translateUi('uiMessages.mb35987fb74a6'), translateUi('common.info'))
      return
    }
    if (wanMode === 'videoedit' && referenceVideos.value.length === 0) {
      await showAlert(translateUi('uiMessages.m5e80b6b4b36e'), translateUi('common.info'))
      return
    }
    if (wanMode === 'animate_mix' && finalImages.length === 0) {
      await showAlert(translateUi('uiMessages.m305913787abc'), translateUi('common.info'))
      return
    }
    if (wanMode === 'animate_mix' && finalImages.length > 1) {
      await showAlert(translateUi('uiMessages.mb7699c812133'), translateUi('common.info'))
      return
    }
    if (wanMode === 'animate_mix' && referenceVideos.value.length === 0) {
      await showAlert(translateUi('uiMessages.m801e31209673'), translateUi('common.info'))
      return
    }
  }

  if (!isHeygenFlow && isRouterBeeWan3Model.value) {
    const routerbeeWan3Mode = selectedRouterBeeWan3Mode.value
    const referenceVideoCount = referenceVideos.value.length
    const referenceAudioCount = referenceAudios.value.length
    const routerbeeConfig = currentModelConfig.value?.routerbeeConfig || {}
    const maxImages = Math.min(10, Math.max(0, Number(routerbeeConfig.maxImages) || 10))
    const maxVideos = Math.min(5, Math.max(0, Number(routerbeeConfig.maxVideos) || 5))
    const maxAudios = Math.min(5, Math.max(0, Number(routerbeeConfig.maxAudios) || 5))

    if (!finalPrompt) {
      await showAlert(translateUi('uiMessages.m30e5704ac268'), translateUi('common.info'))
      return
    }
    if (routerbeeWan3Mode === 'text2video' && (finalImages.length > 0 || referenceVideoCount > 0 || referenceAudioCount > 0)) {
      await showAlert(translateUi('uiMessages.m69cb267061fa'), translateUi('uiMessages.m85c0ccd2f097'))
      return
    }
    if (routerbeeWan3Mode === 'image2video') {
      if (referenceVideoCount > 0 || referenceAudioCount > 0 || finalImages.length !== 1) {
        await showAlert(translateUi('uiMessages.mba1cc109503a'), translateUi('uiMessages.ma8ea254180d7'))
        return
      }
    } else if (routerbeeWan3Mode === 'first_last_frame') {
      if (referenceVideoCount > 0 || referenceAudioCount > 0 || finalImages.length !== 2) {
        await showAlert(translateUi('uiMessages.m8e00297819a7'), translateUi('uiMessages.ma8ea254180d7'))
        return
      }
    } else if (routerbeeWan3Mode === 'multimodal_ref') {
      if (finalImages.length === 0 && referenceVideoCount === 0 && referenceAudioCount === 0) {
        await showAlert(translateUi('uiMessages.m720df07c5079'), translateUi('uiMessages.m5d20c1abb059'))
        return
      }
      if (finalImages.length > maxImages || referenceVideoCount > maxVideos || referenceAudioCount > maxAudios) {
        await showAlert(translateUi('uiMessages.m296745e6eccb'), translateUi('uiMessages.mddabc7653cf4'))
        return
      }
    }
  }

  if (!isHeygenFlow && isWan3Model.value) {
    if (wan3FileUploading.value) {
      await showAlert(translateUi('uiMessages.md29c50b9b427'), translateUi('uiMessages.m51f99b84e650'))
      return
    }

    const wan3Mode = selectedWan3Mode.value
    const wan3FileUrl = String(wan3File.value?.url || '').trim()
    const wan3LinkUrl = wan3Link.value.trim()
    const referenceVideoCount = referenceVideos.value.length
    const referenceAudioCount = referenceAudios.value.length
    const hasFrameOrReferenceMedia = finalImages.length > 0 || referenceVideoCount > 0 || referenceAudioCount > 0
    const grsai = grsaiLimits.value
    if (grsai) {
      const limitInfo = { images: grsai.maxImages, videos: grsai.maxVideos, audios: grsai.maxAudios, seconds: grsai.maxMediaSeconds }
      const rawDuration = Number(selectedDuration.value)
      if (!Number.isInteger(rawDuration) || rawDuration < 2 || rawDuration > grsai.maxDuration) {
        await showAlert(t('canvas.grsai.outputDuration', { seconds: grsai.maxDuration }), t('common.info'))
        return
      }
      if (wan3Mode === 'text2video' && hasFrameOrReferenceMedia) {
        await showAlert(t('canvas.grsai.textOnly'), t('common.info'))
        return
      }
      if (referenceVideoCount > grsai.maxVideos || referenceAudioCount > grsai.maxAudios || finalImages.length > grsai.maxImages) {
        await showAlert(t('canvas.grsai.limits', limitInfo), t('common.info'))
        return
      }
      if (referenceVideos.value.some(url => !isGrsaiVideoReference(url))) {
        await showAlert(t('canvas.grsai.mp4Only'), t('common.info'))
        return
      }
      if (grsaiSeed.value !== '' && !Number.isSafeInteger(Number(grsaiSeed.value))) {
        await showAlert(t('canvas.grsai.seedInteger'), t('common.info'))
        return
      }
      if (wan3Mode === 'multimodal_ref' && referenceAudioCount) {
        const urls = [...referenceAudios.value]
        const controller = new AbortController()
        isGenerating.value = true
        try {
          const durations = await Promise.all(urls.map(url => readWan3ReferenceDuration(toSameOriginUrl(url), controller.signal, 'audio')))
          if (grsai !== grsaiLimits.value || wan3Mode !== selectedWan3Mode.value ||
              urls.length !== referenceAudios.value.length || urls.some((url, index) => url !== referenceAudios.value[index])) return
          if (durations.some(seconds => !seconds || seconds > grsai.maxMediaSeconds)) {
            await showAlert(t('canvas.grsai.audioDuration', limitInfo), t('common.info'))
            return
          }
        } finally {
          isGenerating.value = false
        }
      }
    }

    if (wan3FileUrl && wan3LinkUrl) {
      await showAlert(translateUi('uiMessages.m069ddbb2a457'), translateUi('uiMessages.m85c0ccd2f097'))
      return
    }

    if (wan3Mode === 'file' || wan3Mode === 'link') {
      if (hasFrameOrReferenceMedia) {
        await showAlert(translateUi('uiMessages.m7e006a60fd20'), translateUi('uiMessages.m85c0ccd2f097'))
        return
      }
      if (wan3Mode === 'file' && !wan3FileUrl) {
        await showAlert(translateUi('uiMessages.m2b861145fb73'), translateUi('uiMessages.m7fdfd500d486'))
        return
      }
      if (wan3Mode === 'link') {
        try {
          const parsedLink = new URL(wan3LinkUrl)
          if (!['http:', 'https:'].includes(parsedLink.protocol)) throw new Error('unsupported_protocol')
        } catch {
          await showAlert(translateUi('uiMessages.m6a8a9f9cf3e4'), translateUi('uiMessages.m477a9f299cd6'))
          return
        }
      }
    } else if (wan3Mode === 'image2video_first') {
      if (wan3FileUrl || wan3LinkUrl || (!grsai && referenceVideoCount > 0) || referenceAudioCount > 0) {
        await showAlert(translateUi('uiMessages.m2f14c75a3c53'), translateUi('uiMessages.m85c0ccd2f097'))
        return
      }
      if (finalImages.length !== 1) {
        await showAlert(translateUi('uiMessages.ma4e1f711da44'), translateUi('uiMessages.m9a15adfc8f82'))
        return
      }
    } else if (wan3Mode === 'image2video_first_last') {
      if (wan3FileUrl || wan3LinkUrl || (!grsai && referenceVideoCount > 0) || referenceAudioCount > 0) {
        await showAlert(translateUi('uiMessages.m2f14c75a3c53'), translateUi('uiMessages.m85c0ccd2f097'))
        return
      }
      if (finalImages.length !== 2) {
        await showAlert(translateUi('uiMessages.m428f6edfa381'), translateUi('uiMessages.md7402465b654'))
        return
      }
    } else if (['multimodal_ref', 'video_edit', 'video_extend'].includes(wan3Mode)) {
      if (wan3FileUrl || wan3LinkUrl) {
        await showAlert(translateUi('uiMessages.m7e006a60fd20'), translateUi('uiMessages.m85c0ccd2f097'))
        return
      }
      if (['video_edit', 'video_extend'].includes(wan3Mode) && referenceVideoCount === 0) {
        await showAlert(translateUi('uiMessages.m98815a7f1a3c', { value1: (wan3Mode === 'video_edit' ? translateUi('canvas.nodeConfig.videoEdit.label') : translateUi('canvas.nodeConfig.videoExtend.label')) }), translateUi('uiMessages.m7054a49471b8'))
        return
      }
      const wan3Config = currentModelConfig.value?.wan3Config || {}
      const maxImages = grsai?.maxImages ?? Math.min(10, Math.max(0, Number(wan3Config.maxImages) || 10))
      const maxVideos = grsai?.maxVideos ?? Math.min(5, Math.max(0, Number(wan3Config.maxVideos) || 5))
      const maxAudios = grsai?.maxAudios ?? Math.min(5, Math.max(0, Number(wan3Config.maxAudios) || 5))
      if (finalImages.length === 0 && referenceVideoCount === 0 && referenceAudioCount === 0) {
        await showAlert(translateUi('uiMessages.mf45306b5c0da'), translateUi('uiMessages.m5d20c1abb059'))
        return
      }
      if (finalImages.length > maxImages || referenceVideoCount > maxVideos || referenceAudioCount > maxAudios) {
        await showAlert(translateUi('uiMessages.md9a7d6356f4b'), translateUi('uiMessages.mddabc7653cf4'))
        return
      }
    }
  }

  if (!isHeygenFlow && isCozeVideoSwapModel.value) {
    if (finalImages.length === 0) {
      await showAlert(translateUi('uiMessages.m13b661495ea7'), translateUi('common.info'))
      return
    }
    if (finalImages.length > 1) {
      await showAlert(translateUi('uiMessages.m84a0c63bd6f4'), translateUi('common.info'))
      return
    }
    if (referenceVideos.value.length === 0) {
      await showAlert(translateUi('uiMessages.m7ce1f075bd2b'), translateUi('common.info'))
      return
    }
  }

  if (!isHeygenFlow && isMotionTransferModel.value) {
    if (finalImages.length !== 1 || referenceVideos.value.length !== 1 || referenceAudios.value.length) {
      await showAlert(translateUi('uiMessages.m571b9e956ead'), translateUi('uiMessages.m235d84d2dfe7'))
      return
    }
    const seconds = Number(motionTransferDuration.value)
    if (upstreamVideoDuration.value > 45 || (motionTransferDuration.value && (!Number.isFinite(seconds) || seconds <= 0 || seconds > 45 || (upstreamVideoDuration.value > 0 && seconds > upstreamVideoDuration.value)))) {
      await showAlert(translateUi('uiMessages.m08f108c52ff0'), translateUi('uiMessages.me3aa264f738c'))
      return
    }
  }

  if (!isHeygenFlow && isLongCatModel.value) {
    if (finalImages.length !== 1 || referenceAudios.value.length !== 1) {
      await showAlert(translateUi('uiMessages.ma78e2e9a16d9'), translateUi('uiMessages.m235d84d2dfe7'))
      return
    }
    if (longCatAudioDuration.value > 45 || (longCatDuration.value && (Number(longCatDuration.value) <= 0 || (longCatAudioDuration.value > 0 && Number(longCatDuration.value) > longCatAudioDuration.value)))) {
      await showAlert(translateUi('uiMessages.mfe40fcfa3c4c'), translateUi('uiMessages.me3aa264f738c'))
      return
    }
  }

  // RunningHub 全能视频 V3.1：六种模式输入校验
  if (!isHeygenFlow && isRunningHubAiAppVideoV31Model.value) {
    const requiredImages = v31ModeConfig.value.needsImages
    if (requiredImages > 0 && finalImages.length === 0) {
      await showAlert(translateUi('uiMessages.m1bb817dc4980', { value1: (v31ModeConfig.value.label) }), translateUi('common.info'))
      return
    }
    if (v31Mode.value === 'first_last_frame' && finalImages.length < 2) {
      await showAlert(translateUi('uiMessages.mfe2d66d7c014'), translateUi('common.info'))
      return
    }
    if (v31Mode.value === 'multi_image' && finalImages.length > 3) {
      await showAlert(translateUi('uiMessages.m50b007f83320'), translateUi('common.info'))
      return
    }
    if (v31ModeConfig.value.needsAudio && referenceAudios.value.length === 0) {
      await showAlert(translateUi('uiMessages.m7a4b16b3e07f'), translateUi('common.info'))
      return
    }
  }

  const hasSeedanceVideoInput = isSeedance2Model.value && referenceVideos.value.length > 0
  const hasWanVideoInput = isWanModel.value && ['r2v', 'videoedit', 'animate_mix'].includes(selectedWanMode.value) && referenceVideos.value.length > 0
  const hasWan3AttachmentInput = isWan3Model.value && (
    (selectedWan3Mode.value === 'file' && Boolean(wan3File.value?.url)) ||
    (selectedWan3Mode.value === 'link' && Boolean(wan3Link.value.trim()))
  )
  const hasMotionVideoInput = isCozeVideoSwapModel.value && referenceVideos.value.length > 0
  if (!isHeygenFlow && !finalPrompt && finalImages.length === 0 && !hasSeedanceVideoInput && !hasWanVideoInput && !hasWan3AttachmentInput && !hasMotionVideoInput) {
    await showAlert(translateUi('canvas.imageNode.enterPromptOrRef'), translateUi('common.info'))
    return
  }

  if (!isHeygenFlow && currentModelConfig.value?.usable === false) {
    await showAlert(currentModelConfig.value.accessMessage || translateUi('uiMessages.m861a77c9f9fb'), translateUi('uiMessages.m220ae4856f14'))
    return
  }
  
  // 检查积分（同步校验，不阻塞）
  const totalCost = pointsCost.value * selectedCount.value
  if (!isHeygenFlow && userPoints.value < totalCost) {
    await showInsufficientPointsDialog(totalCost, userPoints.value, selectedCount.value)
    return
  }
  
  // 检查并发限制
  if (!isHeygenFlow && selectedCount.value > userConcurrentLimit.value) {
    await showAlert(translateUi('uiMessages.me1052afb3c10', { value1: (userConcurrentLimit.value) }), translateUi('uiMessages.m44c5959863d8'))
    return
  }

  let submitFingerprint = ''
  if (!retry) {
    submitFingerprint = buildCanvasSubmitFingerprint({
      nodeId: props.id,
      nodeType: 'video',
      prompt: finalPrompt,
      model: isHeygenFlow ? `heygen:${isDigitalHumanFlow ? 'avatar' : 'lipsync'}` : selectedModel.value,
      aspectRatio: selectedAspectRatio.value,
      duration: selectedDuration.value,
      longCatDuration: longCatDuration.value,
      motionTransferDuration: motionTransferDuration.value,
      resolution: genericVideoResolutionOptions.value.length > 0
        ? genericVideoResolution.value
        : (isRunningHubAiAppVideoModel.value ? runningHubResolution.value : ''),
      selectedCount: selectedCount.value,
      generationMode: generationMode.value,
      referenceImages: finalImages,
      referenceVideos: referenceVideos.value,
      referenceAudios: referenceAudios.value,
      seedanceMode: isSeedance2Model.value ? selectedSeedance2Mode.value : '',
      seedanceDraft: seedanceDraftEnabled.value,
      minimaxH3Mode: isMinimaxH3Model.value ? (selectedMinimaxH3Mode.value || minimaxH3DefaultMode.value) : '',
      wan3Mode: isWan3Model.value ? selectedWan3Mode.value : '',
      wan3PromptExtend: isOfficialWan3Model.value ? wan3PromptExtend.value : false,
      grsaiSeed: grsaiSeed.value,
      grsaiAudio: grsaiLimits.value ? grsaiAudioEnabled.value : undefined,
      grsaiReferenceTaskType: grsaiLimits.value ? grsaiReferenceTaskType.value.trim() : '',
      wan3File: isWan3Model.value ? wan3File.value : null,
      wan3Link: isWan3Model.value ? wan3Link.value : '',
      routerbeeWan3Mode: isRouterBeeWan3Model.value ? selectedRouterBeeWan3Mode.value : '',
      wanMode: isWanModel.value ? selectedWanMode.value : '',
      wanAnimateMode: isWanModel.value && selectedWanMode.value === 'animate_mix' ? selectedWanAnimateMode.value : '',
      klingO1Mode: isKlingO1Model.value ? selectedKlingO1Mode.value : '',
      klingV3OmniMode: isKlingV3OmniModel.value ? selectedKlingV3OmniMode.value : '',
      v31Mode: isRunningHubAiAppVideoV31Model.value ? v31Mode.value : ''
    })
    const duplicateResult = duplicateSubmitGuard.check(submitFingerprint)
    if (duplicateResult.blocked) {
      await showAlert(duplicateResult.message, translateUi('uiMessages.m5f0dcd88953e'))
      return
    }
  }
  
  // ✅ 验证通过，立即更新 UI 状态（不等待任何网络操作）
  isGenerating.value = true
  errorMessage.value = ''
  
  const generateCount = isHeygenFlow ? 1 : selectedCount.value

  if (generateCount > 1) {
    canvasStore.saveHistory({ force: true })
  }
  
  // 快照当前状态，供后台任务使用
  const capturedState = {
    validatedVideoDuration,
    seedanceDraft: seedanceDraftEnabled.value,
    autoReviewMaterials: autoReviewMaterials.value,
    nodeId: props.id,
    ledgerVideoMode: [
      activeVideoModeSelector.value?.options.find(option => option.value === activeVideoModeSelector.value.value)?.label,
      activeVideoSubmodeSelector.value?.options.find(option => option.value === activeVideoSubmodeSelector.value.value)?.label
    ].filter(Boolean).join(' / ') || (generationMode.value === 'image' ? '图生视频' : '文生视频'),
    model: selectedModel.value,
    referenceVideos: [...referenceVideos.value],
    referenceAudios: [...referenceAudios.value],
    longCatDuration: longCatDuration.value,
    motionTransferDuration: motionTransferDuration.value,
    isHeygenMode: isHeygenFlow,
    isDigitalHumanMode: isDigitalHumanFlow,
    digitalHuman: upstreamData.digitalHumans[0] || null,
    heygenChannelId: isDigitalHumanFlow ? upstreamData.digitalHumans[0]?.channelId : props.data?.heygenChannelId,
    isSeedance2: isSeedance2Model.value,
    seedanceMode: isSeedance2Model.value ? selectedSeedance2Mode.value : '',
    isMinimaxH3: isMinimaxH3Model.value,
    isSeedanceOpenApiPro: isSeedanceOpenApiProModel.value,
    isOmniVideoModel: isOmniVideoModel.value,
    isCozeVideoSwapModel: isCozeVideoSwapModel.value,
    omniReferences: isOmniVideoModel.value ? buildOmniReferenceUrls(finalImages, referenceVideos.value) : [],
    characterAssetUris: upstreamData.characterAssetUris || [],
    faceCodes: upstreamData.faceCodes || [],
    byteforFaceCodes: upstreamData.byteforFaceCodes || [],
    quickAssetUris: upstreamData.quickAssetUris || [],
    quickAssetSourceUrls: upstreamData.quickAssetSourceUrls || [],
    apiType: currentModelConfig.value?.apiType || '',
    v31Mode: isRunningHubAiAppVideoV31Model.value ? v31Mode.value : '',
    videoResolution: genericVideoResolutionOptions.value.length > 0 ? genericVideoResolution.value : '',
    resolution: isRunningHubAiAppVideoModel.value ? runningHubResolution.value : '',
    seedanceResolution: isSeedance2Model.value ? seedanceResolution.value : '',
    minimaxHailuoResolution: isMinimaxHailuoModel.value ? minimaxHailuoResolution.value : '',
    minimaxH3Resolution: isMinimaxH3Model.value ? minimaxH3Resolution.value : '',
    minimaxH3Mode: isMinimaxH3Model.value ? (selectedMinimaxH3Mode.value || minimaxH3DefaultMode.value) : '',
    wan3Mode: isWan3Model.value ? selectedWan3Mode.value : '',
    wan3PromptExtend: isOfficialWan3Model.value ? wan3PromptExtend.value : false,
    grsaiSeed: grsaiSeed.value,
    grsaiLimits: grsaiLimits.value,
    grsaiAudio: grsaiAudioEnabled.value,
    grsaiReferenceTaskType: grsaiReferenceTaskType.value.trim(),
    wan3File: isWan3Model.value ? wan3File.value : null,
    wan3Link: isWan3Model.value ? wan3Link.value : '',
    routerbeeWan3Mode: isRouterBeeWan3Model.value ? selectedRouterBeeWan3Mode.value : '',
    wanMode: isWanModel.value ? selectedWanMode.value : '',
    wanAnimateMode: isWanModel.value && selectedWanMode.value === 'animate_mix' ? selectedWanAnimateMode.value : ''
  }
  
  const targetNode = (!retry && props.data.status === 'processing')
    ? canvasStore.duplicateNodeWithIncomingEdges(props.id, {
        offset: { x: 40, y: 40 },
        skipHistory: generateCount > 1
      })
    : null
  const targetNodeId = targetNode?.id || props.id
  
  // 多批次生成时，创建网格输出节点并建立可视编组
  let allNodeIds = [targetNodeId]
  if (generateCount > 1) {
    const currentNode = canvasStore.nodes.find(n => n.id === targetNodeId)
    if (currentNode) {
      const displayWidth = Math.ceil(Number(
        currentNode.dimensions?.width ||
        currentNode.data?.nodeWidth ||
        currentNode.data?.width ||
        nodeWidth.value ||
        420
      ))
      const displayHeight = getCurrentNodeDisplayHeight(currentNode)
      const positions = getBatchGridPositions({
        origin: currentNode.position,
        count: generateCount,
        nodeWidth: displayWidth,
        nodeHeight: displayHeight
      })

      for (let i = 1; i < generateCount; i++) {
        const stackedNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
        canvasStore.addNode({
          id: stackedNodeId,
          type: 'video',
          position: positions[i],
          data: {
            title: `Video ${i + 1}`,
            status: 'pending',
            width: displayWidth,
            height: displayHeight,
            prompt: promptText.value,
            model: selectedModel.value,
            aspectRatio: selectedAspectRatio.value,
            duration: selectedDuration.value,
            longCatDuration: longCatDuration.value,
            motionTransferDuration: motionTransferDuration.value,
            videoResolution: genericVideoResolutionOptions.value.length > 0 ? genericVideoResolution.value : '',
            resolution: isRunningHubAiAppVideoModel.value ? runningHubResolution.value : '',
            v31Mode: isRunningHubAiAppVideoV31Model.value ? v31Mode.value : '',
            minimaxHailuoResolution: isMinimaxHailuoModel.value ? minimaxHailuoResolution.value : '',
            generationMode: generationMode.value,
            referenceImages: referenceImages.value
          }
        }, true)
        allNodeIds.push(stackedNodeId)
      }

      canvasStore.createVisibleGroup(allNodeIds, translateUi('uiMessages.m52b9b6c6d2ca', { value1: (generateCount) }), {
        skipHistory: true,
        defaultWidth: displayWidth,
        defaultHeight: displayHeight
      })
      canvasStore.saveHistory({ force: true })
      console.log('[VideoNode] 创建批量生成编组:', allNodeIds)
    }
  }
  
  // 立即设置节点为 processing 状态
  canvasStore.updateNodeData(targetNodeId, { 
    status: 'processing',
    output: null,
    videoUrl: null,
    error: null,
    progress: generateCount > 1 ? translateUi('uiMessages.m1c3b583a430d', { value1: (generateCount) }) : translateUi('uiMessages.m4b338d249147'),
    clientSubmissionId: null,
    processingStartedAt: Date.now(),
    taskId: null,
    soraTaskId: null,
    _preserveRawVideoError: false
  })
  
  // ✅ 立即释放按钮，用户可以继续操作
  isGenerating.value = false
  
  // 🔥 后台异步处理：图片压缩/上传/API提交，不阻塞UI
  processGenerationInBackground(targetNodeId, allNodeIds, finalPrompt, finalImages, generateCount, capturedState, submitFingerprint)
}

// 轮询视频任务状态
async function pollVideoTask(taskId, isOffPeak = false, taskCreatedAt = null) {
  const token = localStorage.getItem('token')
  // 所有视频任务统一 40 分钟硬超时，与后端一致。
  const MAX_POLL_TIME = 40 * 60 * 1000
  const NORMAL_POLL_INTERVAL = 4000 // 普通模式4秒轮询一次
  const startTime = taskCreatedAt || Date.now()
  
  // 轮询状态：用于处理临时URL等待云存储URL的场景
  const pollState = {
    waitedForCloudUrl: false,
    cloudUrlWaitCount: 0
  }
  
  const poll = async () => {
    try {
      const response = await fetch(getApiUrl(`/api/videos/task/${taskId}`), {
        headers: { 
          ...getTenantHeaders(), 
          ...(token ? { Authorization: `Bearer ${token}` } : {}) 
        }
      })
      
      if (!response.ok) {
        throw new Error(translateUi('uiMessages.m935974010ab6'))
      }
      
      const data = await response.json()
      console.log('[VideoNode] 任务状态:', data)
      
      // 更新进度
      canvasStore.updateNodeData(props.id, { 
        progress: translateUi('canvas.audioNode.generating'),
        processingStartedAt: props.data.processingStartedAt || startTime
      })
      
      // 检查完成状态
      const status = (data.status || '').toLowerCase()
      if (status === 'completed' || status === 'success') {
        const videoUrl = extractVideoUrl(data)
        if (videoUrl) {
          // 检查是否是临时外部URL（如即梦视频的capcut.com URL）
          const isTemporaryUrl = videoUrl.includes('capcut.com') || 
                                 videoUrl.includes('bytedance.com') ||
                                 videoUrl.includes('douyinvod.com')
          
          // 如果是临时URL，且还没有等待过云存储URL，继续轮询几次
          if (isTemporaryUrl && !pollState.waitedForCloudUrl) {
            pollState.cloudUrlWaitCount++
            if (pollState.cloudUrlWaitCount <= 3) {
              console.log(`[VideoNode] 检测到临时URL，等待云存储URL (第${pollState.cloudUrlWaitCount}次)...`)
              setTimeout(poll, NORMAL_POLL_INTERVAL)
              return
            }
            pollState.waitedForCloudUrl = true
            console.log('[VideoNode] 云存储URL等待超时，使用临时URL')
          }
          
          canvasStore.updateNodeData(props.id, {
            status: 'success',
            output: {
              type: 'video',
              url: videoUrl
            },
            // 保存任务 ID，用于角色创建等功能
            taskId: taskId,
            soraTaskId: data.task_id || taskId
          })
          isGenerating.value = false
          return
        }
      }
      
      // 检查失败状态
      if (status === 'failed' || status === 'failure' || status === 'error') {
        throw new Error(data.error || data.fail_reason || translateUi('uiMessages.m5a586025ef2c'))
      }

      // 后端查询优先，以确保超时任务进入统一退款链路；这里只保留前端兜底。
      if (Date.now() - startTime > MAX_POLL_TIME) {
        throw new Error(translateUi('uiMessages.maaa706624ce5'))
      }
      
      setTimeout(poll, NORMAL_POLL_INTERVAL)

    } catch (error) {
      console.error('[VideoNode] 轮询失败:', error)
      const model = props.data?.model || selectedModel.value
      errorMessage.value = formatVideoNodeAsyncErrorMessage(error.message || translateUi('canvas.audioNode.generateFailed'), model)
      canvasStore.updateNodeData(props.id, {
        status: 'error',
        ...buildAsyncVideoErrorData(error.message, model)
      })
      isGenerating.value = false
    }
  }
  
  // 开始轮询
  poll()
}

async function replaceVideoOutput(selection) {
  if (videoReplacementBusy.value || props.data?.readonly || isGenerating.value) return
  const tab = canvasStore.getCurrentTab?.()
  const originalUrl = props.data.output?.url
  if (!tab?.id || !originalUrl) return
  const tabId = tab.id
  videoReplacementBusy.value = true
  try {
    let url = selection?.url
    let assetId = selection?.source === 'asset' ? selection.id : null
    if (selection?.source === 'local') {
      const file = selection.file
      if (!file?.type?.startsWith('video/')) throw new Error(translateUi('uiMessages.m6d5320e8d373'))
      if (file.size > 500 * 1024 * 1024) throw new Error(translateUi('uiMessages.m21f3cd9d47de'))
      const uploaded = await uploadCanvasMedia(file, 'video', { nodeId: props.id, tabId })
      url = uploaded?.url
      assetId = uploaded?.assetId || null
    }
    if (typeof url !== 'string' || !url.trim() || /^(blob:|data:)/.test(url)) throw new Error(translateUi('uiMessages.mc61b81a7d1a5'))
    if (canvasStore.getCurrentTab?.()?.id !== tabId || props.data.output?.url !== originalUrl) throw new Error(translateUi('uiMessages.m179f01c3192b'))
    let context = tab.workflowId ? { workflowId: tab.workflowId } : await ensureCanvasWorkflowForVideoSubmission(props.id)
    if (canvasStore.getCurrentTab?.()?.id !== tabId || props.data.output?.url !== originalUrl) throw new Error(translateUi('uiMessages.m179f01c3192b'))
    let saved = await getWorkflowNodesBatch(context.workflowId, [props.id])
    if (!saved.nodes?.some(node => node.id === props.id)) {
      context = await ensureCanvasWorkflowForVideoSubmission(props.id)
      saved = await getWorkflowNodesBatch(context.workflowId, [props.id])
    }
    const savedNode = saved.nodes?.find(node => node.id === props.id)
    if (!savedNode) throw new Error(translateUi('uiMessages.m605e8e4fccdf'))
    if (canvasStore.getCurrentTab?.()?.id !== tabId || props.data.output?.url !== originalUrl) throw new Error(translateUi('uiMessages.m179f01c3192b'))
    const savedUrl = savedNode.data?.output?.url
    if (savedUrl && savedUrl !== originalUrl && !/^(blob:|data:)/.test(originalUrl)) throw new Error(translateUi('uiMessages.me8c14af99200'))
    const poster = selection?.thumbnail_url || selection?.thumbnailUrl || selection?.cover_url || selection?.coverUrl || null
    const duration = Number(selection?.duration) > 0 ? Number(selection.duration) : null
    const data = {
      sourceVideo: url, videoUrl: url,
      output: { type: 'video', url, ...(poster ? { thumbnail_url: poster, thumbnailUrl: poster } : {}) },
      cover_url: null, coverUrl: null, thumbnail_url: poster, thumbnailUrl: poster,
      videoWidth: Number(selection?.width) || null, videoHeight: Number(selection?.height) || null,
      videoDuration: duration, duration,
      status: 'success', progress: null, error: null,
      isUploading: false, uploadFailed: false, uploadError: null, uploadId: null, assetId,
      fromHistory: selection?.source === 'history', historyId: selection?.source === 'history' ? selection.id : null,
      fromAsset: selection?.source === 'asset', assetUri: null, seedanceQuickAsset: null,
      seedanceDraft: false, taskId: null, soraTaskId: null, _failedTaskId: null,
      videoEditDraft: null, isCharacterNode: false, clipStartTime: null, clipEndTime: null
    }
    const result = await patchWorkflowNode(context.workflowId, props.id, { data }, savedNode.version)
    if (canvasStore.getCurrentTab?.()?.id === tabId && props.data.output?.url === originalUrl) {
      canvasStore.commitMediaUpload?.({ nodeId: props.id, tabId, blobUrl: originalUrl, uploaded: { url, assetId, status: 'completed' }, mediaType: 'video' })
      canvasStore.updateNodeData(props.id, data, { silent: true, skipStoryboardBindingSync: true })
      for (const edge of canvasStore.edges.filter(edge => edge.source === props.id)) {
        canvasStore.propagateData(edge.source, edge.target, edge.targetHandle)
      }
      showVideoReplacementPicker.value = false
      showToast(translateUi('uiMessages.m985f5b8bf39b'), 'success')
    } else if (canvasStore.getCurrentTab?.()?.id !== tabId && tab.nodes?.find(node => node.id === props.id)?.data?.output?.url === originalUrl) {
      canvasStore.commitMediaUpload?.({ nodeId: props.id, tabId, blobUrl: originalUrl, uploaded: { url, assetId, status: 'completed' }, mediaType: 'video' })
      canvasStore.updateNodeDataForTab?.(tabId, props.id, data)
    }
    if (result?.version) {
      canvasStore.applyWorkflowSaveVersions?.({ id: context.workflowId, node_versions: { ...tab.savedNodeVersions, [props.id]: result.version } })
    }
  } catch (error) {
    showToast(error?.message || translateUi('uiMessages.m94a7ad5f895e'), 'error')
  } finally {
    videoReplacementBusy.value = false
  }
}

function handleReplacementVideoFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (file) replaceVideoOutput({ source: 'local', file })
}

function handleVideoReplaceMenuFocusout(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) showVideoReplaceMenu.value = false
}

// 处理键盘事件
function handleKeyDown(event) {
  if (showMentionPopup.value) {
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      mentionActiveIndex.value = Math.max(0, mentionActiveIndex.value - 1)
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      mentionActiveIndex.value = Math.min(referenceMediaList.value.length - 1, mentionActiveIndex.value + 1)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (referenceMediaList.value[mentionActiveIndex.value]) {
        handleMentionSelect(referenceMediaList.value[mentionActiveIndex.value])
      }
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      showMentionPopup.value = false
      return
    }
  }

  // 左右方向键穿越 @引用 标签：禁止光标停在标签内部
  if (
    (event.key === 'ArrowLeft' || event.key === 'ArrowRight') &&
    !event.shiftKey &&
    supportsMediaTags.value
  ) {
    const editor = promptTextareaRef.value
    const selection = editor ? getPromptEditorSelectionRange(editor) : null
    if (editor && selection && selection.start === selection.end) {
      const cursor = selection.start
      const tagRegex = /【?@(?:视频|图片|音频)\d*】?/g
      let match
      while ((match = tagRegex.exec(promptText.value)) !== null) {
        const tagStart = match.index
        const tagEnd = tagStart + match[0].length
        if (event.key === 'ArrowLeft' && cursor === tagEnd) {
          event.preventDefault()
          restorePromptEditorSelection(editor, tagStart, tagStart)
          nextTick(() => updatePromptOverlayCaret())
          return
        }
        if (event.key === 'ArrowRight' && cursor === tagStart) {
          event.preventDefault()
          restorePromptEditorSelection(editor, tagEnd, tagEnd)
          nextTick(() => updatePromptOverlayCaret())
          return
        }
      }
    }
  }

    if ((event.key === 'Backspace' || event.key === 'Delete') && supportsMediaTags.value) {
    const editor = promptTextareaRef.value
    const selection = editor ? getPromptEditorSelectionRange(editor) : null
    if (editor && selection && selection.start === selection.end) {
      const cursorPos = selection.start
      const text = promptText.value
      const tagRegex = /【?@(?:视频|图片|音频)\d*】?/g
      let match
      while ((match = tagRegex.exec(text)) !== null) {
        const tagStart = match.index
        const tagEnd = tagStart + match[0].length
        const shouldDelete = event.key === 'Backspace'
          ? (cursorPos > tagStart && cursorPos <= tagEnd)
          : (cursorPos >= tagStart && cursorPos < tagEnd)
        if (shouldDelete) {
          event.preventDefault()
          showMentionPopup.value = false
          const before = text.slice(0, tagStart)
          const after = text.slice(tagEnd)
          promptText.value = before + after
          nextTick(() => {
            restorePromptEditorSelection(editor, tagStart, tagStart)
            autoResizeTextarea()
          })
          return
        }
      }
    }
  }

  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    handleGenerate()
    return
  }

  if (event.key === 'Enter') {
    event.preventDefault()
    insertPromptEditorPlainText('\n')
  }
}

// 开始调整尺寸
function handleResizeStart(handle, event) {
  event.stopPropagation()
  event.preventDefault()
  
  isResizing.value = true
  resizeHandle.value = handle
  resizeStart.value = {
    x: event.clientX,
    y: event.clientY,
    width: nodeWidth.value,
    height: nodeHeight.value
  }
  
  document.addEventListener('mousemove', handleResizeMove)
  document.addEventListener('mouseup', handleResizeEnd)
}

function handleResizeMove(event) {
  if (!isResizing.value) return
  
  // 使用 requestAnimationFrame 节流，提高拖拽流畅度
  if (resizeRafId) {
    cancelAnimationFrame(resizeRafId)
  }
  
  const clientX = event.clientX
  const clientY = event.clientY
  
  resizeRafId = requestAnimationFrame(() => {
    if (!isResizing.value) return
    
    const deltaX = clientX - resizeStart.value.x
    const deltaY = clientY - resizeStart.value.y
    
    const viewport = canvasStore.viewport
    const zoom = viewport.zoom || 1
    
    if (resizeHandle.value === 'right' || resizeHandle.value === 'corner') {
      nodeWidth.value = Math.max(320, resizeStart.value.width + deltaX / zoom)
    }
    
    if (resizeHandle.value === 'bottom' || resizeHandle.value === 'corner') {
      nodeHeight.value = Math.max(200, resizeStart.value.height + deltaY / zoom)
    }
    
    // 实时更新连线位置
    updateNodeInternals(props.id)
    
    resizeRafId = null
  })
}

function handleResizeEnd() {
  // 取消未执行的 RAF
  if (resizeRafId) {
    cancelAnimationFrame(resizeRafId)
    resizeRafId = null
  }
  
  isResizing.value = false
  resizeHandle.value = null
  
  canvasStore.updateNodeData(props.id, {
    width: nodeWidth.value,
    height: nodeHeight.value
  })
  
  // 更新节点内部状态，确保连线位置跟随 Handle 位置变化
  nextTick(() => {
    updateNodeInternals(props.id)
  })
  
  document.removeEventListener('mousemove', handleResizeMove)
  document.removeEventListener('mouseup', handleResizeEnd)
}

// ========== 首尾帧图片/视频拖拽上传 ==========
// 后台异步上传图片 - 上传完成后静默更新节点URL
async function uploadImageFileAsync(file, blobUrl, nodeId) {
  const tabId = canvasStore.activeTabId
  try {
    console.log('[VideoNode] 后台异步上传开始:', file.name, '大小:', (file.size / 1024).toFixed(2), 'KB')
    
    const uploaded = await uploadCanvasMedia(file, 'image', { nodeId, tabId })
    if (uploaded.url) {
      const serverUrl = uploaded.url
      console.log('[VideoNode] 后台上传成功，服务器URL:', serverUrl)
      canvasStore.commitMediaUpload({ nodeId, blobUrl, mediaType: 'image', uploaded, tabId })
    }
  } catch (error) {
    // 主动取消（离开画布）也必须复位 isUploading，否则节点永久卡"上传中"；取消场景不注册自动重试
    if (error?.name === 'AbortError') {
      canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
      return
    }
    console.warn('[VideoNode] 后台上传失败，保持使用 blob URL:', error.message)
    canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
    uploadManager.registerFailedUpload(`img_${nodeId}_${Date.now()}`, {
      nodeId, tabId, file, type: 'image', blobUrl,
      field: 'sourceImages',
      error: error.message
    })
  }
}

// 后台异步上传视频 - 使用统一上传接口，内置重试机制
async function uploadVideoFileAsync(file, blobUrl, nodeId) {
  const tabId = canvasStore.activeTabId
  try {
    console.log('[VideoNode] 后台异步上传视频开始:', file.name, '大小:', (file.size / 1024 / 1024).toFixed(2), 'MB')
    
    if (file.size > 500 * 1024 * 1024) {
      console.warn('[VideoNode] 视频文件超过500MB限制，保持使用 blob URL')
      canvasStore.updateNodeData(nodeId, {
        isUploading: false,
        uploadFailed: true,
        uploadError: translateUi('uiMessages.m8bd2cd3ef789')
      })
      return
    }
    
    canvasStore.updateNodeData(nodeId, { isUploading: true })
    
    const result = await uploadCanvasMedia(file, 'video', { nodeId, tabId })
    const serverUrl = result.url
    
    if (serverUrl) {
      console.log('[VideoNode] 视频后台上传成功，服务器URL:', serverUrl)
      canvasStore.commitMediaUpload({ nodeId, blobUrl, mediaType: 'video', uploaded: result, tabId })
    }
  } catch (error) {
    // 主动取消（离开画布）也必须复位 isUploading，否则节点永久卡"上传中"；取消场景不注册自动重试
    if (error?.name === 'AbortError') {
      canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
      return
    }
    console.warn('[VideoNode] 视频后台上传失败:', error.message)
    canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
    uploadManager.registerFailedUpload(`vid_${nodeId}_${Date.now()}`, {
      nodeId, tabId, file, type: 'video', blobUrl,
      field: 'sourceVideo',
      error: error.message
    })
  }
}

// 上传本地视频到当前节点，复用现有媒体上传与持久化流程。
async function handleSourceVideoChange(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || props.data?.readonly || isGenerating.value) return
  if (!file.type.startsWith('video/')) {
    await showAlert(translateUi('uiMessages.m6d5320e8d373'), translateUi('common.info'))
    return
  }
  if (file.size > 500 * 1024 * 1024) {
    await showAlert(translateUi('uiMessages.m21f3cd9d47de'), translateUi('common.info'))
    return
  }

  const blobUrl = URL.createObjectURL(file)
  canvasStore.updateNodeData(props.id, {
    title: file.name,
    nodeRole: 'source',
    sourceVideo: blobUrl,
    output: { type: 'video', url: blobUrl },
    status: 'success',
    isUploading: true,
    uploadFailed: false,
    uploadError: null,
    uploadId: null,
    assetId: null,
    error: null
  })
  uploadVideoFileAsync(file, blobUrl, props.id)
}

// 触发文件选择并创建左侧图片节点
function triggerFrameUpload() {
  if (frameInputRef.value) {
    frameInputRef.value.click()
  }
}

// 处理文件选择 - 直接创建上游图片/视频/音频节点（秒加载优化）
async function handleFrameFileChange(event) {
  const files = event.target.files
  if (!files || files.length === 0) return
  
  // 先将 FileList 转换为数组
  const fileArray = Array.from(files)
  
  console.log('[VideoNode] 处理参考文件上传，文件数量:', fileArray.length)
  event.target.value = '' // 重置 input
  
  try {
    for (const file of fileArray) {
      if (file.type.startsWith('image/')) {
        let imageFile = file
        if (isSeedance2Model.value) {
          imageFile = await prepareSeedanceImageFile(file)
          if (!imageFile) continue
        }
        // 🚀 图片秒加载：立即使用 blob URL
        const blobUrl = URL.createObjectURL(imageFile)
        console.log('[VideoNode] 图片秒加载 - blob URL:', blobUrl)
        
        // 立即创建上游节点（使用 blob URL）
        const nodeId = createUpstreamImageNode(blobUrl)
        
        // 🔄 后台异步上传
        if (nodeId) {
          uploadImageFileAsync(imageFile, blobUrl, nodeId)
        }
      } else if (file.type.startsWith('video/')) {
        const videoDuration = isSeedance2Model.value ? await validateSeedanceVideoFile(file) : null
        // 🎬 视频秒加载：立即使用 blob URL
        const blobUrl = URL.createObjectURL(file)
        console.log('[VideoNode] 视频秒加载 - blob URL:', blobUrl)
        
        // 立即创建上游视频节点（使用 blob URL）
        const nodeId = createUpstreamVideoNode(blobUrl, { videoDuration })
        
        // 🔄 后台异步上传
        if (nodeId) {
          uploadVideoFileAsync(file, blobUrl, nodeId)
        }
      } else if (file.type.startsWith('audio/')) {
        const blobUrl = URL.createObjectURL(file)
        console.log('[VideoNode] 音频秒加载 - blob URL:', blobUrl)

        const nodeId = createUpstreamAudioNode(blobUrl, { fileName: file.name })

        if (nodeId) {
          uploadAudioFileAsync(file, blobUrl, nodeId)
        }
      }
    }
  } catch (error) {
    console.error('[VideoNode] 上传失败:', error)
    await showAlert(error.message || translateUi('uiMessages.m81f3ce4f42a9'), translateUi('common.info'))
  }
}

// 创建上游图片节点 - 返回创建的节点ID
function createUpstreamImageNode(imageUrl) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return null
  
  // 计算新节点位置（在当前节点左侧，根据已有上游节点数量垂直排列）
  const existingUpstreamCount = canvasStore.edges.filter(e => e.target === props.id).length
  const offsetY = existingUpstreamCount * 200
  
  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x - 500,
    y: currentNode.position.y + offsetY - 100
  }
  
  // 创建图片节点 - 使用 image-input 类型，与拖拽上传和文件选择器保持一致
  canvasStore.addNode({
    id: newNodeId,
    type: 'image-input',
    position: newNodePosition,
    data: {
      title: translateUi('uiMessages.m380b51de95cd', { value1: (existingUpstreamCount + 1) }),
      nodeRole: 'source',
      sourceImages: [imageUrl]
    }
  })
  
  // 创建连接
  canvasStore.addEdge({
    id: `edge_${newNodeId}_${props.id}`,
    source: newNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  return newNodeId
  
  // 更新图片顺序
  const currentOrder = props.data.imageOrder || [...referenceImages.value]
  canvasStore.updateNodeData(props.id, {
    imageOrder: [...currentOrder, imageUrl],
    hasUpstream: true
  })
}

// 创建上游视频节点 - 返回创建的节点ID（用于视频参考/视频转视频）
function createUpstreamVideoNode(videoUrl, metadata = {}) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return null
  
  // 计算新节点位置（在当前节点左侧，根据已有上游节点数量垂直排列）
  const existingUpstreamCount = canvasStore.edges.filter(e => e.target === props.id).length
  const offsetY = existingUpstreamCount * 200
  
  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x - 500,
    y: currentNode.position.y + offsetY - 100
  }
  
  // 创建视频输入节点 - 使用 video-input 类型
  canvasStore.addNode({
    id: newNodeId,
    type: 'video-input',
    position: newNodePosition,
    data: {
      title: translateUi('uiMessages.mbff051614a21', { value1: (existingUpstreamCount + 1) }),
      nodeRole: 'source',
      sourceVideo: videoUrl,
      videoDuration: metadata.videoDuration || null,
      output: {
        type: 'video',
        url: videoUrl
      }
    }
  })
  
  // 创建连接
  canvasStore.addEdge({
    id: `edge_${newNodeId}_${props.id}`,
    source: newNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  return newNodeId
}

// 创建上游音频节点 - 返回创建的节点ID（用于视频参考音频）
function createUpstreamAudioNode(audioUrl, metadata = {}) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return null

  const existingUpstreamCount = canvasStore.edges.filter(e => e.target === props.id).length
  const offsetY = existingUpstreamCount * 200

  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x - 500,
    y: currentNode.position.y + offsetY - 100
  }

  canvasStore.addNode({
    id: newNodeId,
    type: 'audio-input',
    position: newNodePosition,
    data: {
      title: metadata.fileName || translateUi('uiMessages.m8de0ada7e2ba', { value1: (existingUpstreamCount + 1) }),
      fileName: metadata.fileName || '',
      nodeRole: 'source',
      status: 'success',
      audioUrl,
      output: {
        type: 'audio',
        url: audioUrl
      },
      isUploading: true,
      uploadFailed: false,
      uploadError: null
    }
  })

  canvasStore.addEdge({
    id: `edge_${newNodeId}_${props.id}`,
    source: newNodeId,
    target: props.id,
    sourceHandle: 'output',
    targetHandle: 'input'
  })

  return newNodeId
}

async function uploadAudioFileAsync(file, blobUrl, nodeId) {
  const tabId = canvasStore.activeTabId
  try {
    console.log('[VideoNode] 后台异步上传音频开始:', file.name, '大小:', Math.round(file.size / 1024), 'KB')

    const result = await uploadCanvasMedia(file, 'audio', { nodeId, tabId })
    const serverUrl = result.url

    if (serverUrl) {
      canvasStore.commitMediaUpload({ nodeId, blobUrl, mediaType: 'audio', uploaded: result, tabId })
    }
  } catch (error) {
    // 主动取消（离开画布）也必须复位 isUploading，否则节点永久卡"上传中"；取消场景不注册自动重试
    if (error?.name === 'AbortError') {
      canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
      return
    }
    console.warn('[VideoNode] 音频后台上传失败:', error.message)
    canvasStore.markMediaUploadFailed({ nodeId, tabId, error })
    uploadManager.registerFailedUpload(`aud_${nodeId}_${Date.now()}`, {
      nodeId, tabId, file, type: 'audio', blobUrl,
      field: 'audioUrl',
      error: error.message
    })
  }
}

// 判断是否为外部文件拖拽（非内部排序）
function isExternalFileDrag(event) {
  const types = event.dataTransfer?.types || []
  // 如果是内部拖动排序，只有 text/plain
  // 如果是外部文件拖入，会有 Files
  return types.includes('Files') && !dragSortIndex.value !== -1 && dragSortIndex.value === -1
}

// 拖拽进入（仅处理外部文件）
function handleFrameDragEnter(event) {
  // 如果是内部排序拖拽，不处理
  if (dragSortIndex.value !== -1) return
  
  event.preventDefault()
  event.stopPropagation()
  
  // 只在外部文件拖入时显示覆盖层
  if (event.dataTransfer?.types?.includes('Files')) {
    dragCounter.value++
    isDragOver.value = true
  }
}

// 拖拽悬停（仅处理外部文件）
function handleFrameDragOver(event) {
  event.preventDefault()
  
  // 如果是内部排序拖拽，设置为 move 效果
  if (dragSortIndex.value !== -1) {
    event.dataTransfer.dropEffect = 'move'
    return
  }
  
  // 外部文件拖入，设置为 copy 效果
  if (event.dataTransfer?.types?.includes('Files')) {
    event.dataTransfer.dropEffect = 'copy'
  }
}

// 拖拽离开（仅处理外部文件）
function handleFrameDragLeave(event) {
  // 如果是内部排序拖拽，不处理
  if (dragSortIndex.value !== -1) return
  
  event.preventDefault()
  event.stopPropagation()
  dragCounter.value--
  if (dragCounter.value === 0) {
    isDragOver.value = false
  }
}

// 拖拽放置 - 仅处理外部文件上传（支持图片、视频和音频）
async function handleFrameDrop(event) {
  // 如果是内部排序拖拽，不在这里处理（由 handleImageDrop 处理）
  if (dragSortIndex.value !== -1) {
    return
  }
  
  event.preventDefault()
  event.stopPropagation()
  isDragOver.value = false
  dragCounter.value = 0
  
  const files = event.dataTransfer?.files
  if (!files || files.length === 0) return
  
  try {
    for (const file of files) {
      if (file.type.startsWith('image/')) {
        let imageFile = file
        if (isSeedance2Model.value) {
          imageFile = await prepareSeedanceImageFile(file)
          if (!imageFile) continue
        }
        // 🚀 图片秒加载：立即使用 blob URL
        const blobUrl = URL.createObjectURL(imageFile)
        console.log('[VideoNode] 拖拽上传图片 - 秒加载 blob URL:', blobUrl)
        
        // 立即创建上游节点
        const nodeId = createUpstreamImageNode(blobUrl)
        
        // 🔄 后台异步上传
        if (nodeId) {
          uploadImageFileAsync(imageFile, blobUrl, nodeId)
        }
      } else if (file.type.startsWith('video/')) {
        const videoDuration = isSeedance2Model.value ? await validateSeedanceVideoFile(file) : null
        // 🎬 视频秒加载：立即使用 blob URL
        const blobUrl = URL.createObjectURL(file)
        console.log('[VideoNode] 拖拽上传视频 - 秒加载 blob URL:', blobUrl)
        
        // 立即创建上游视频节点
        const nodeId = createUpstreamVideoNode(blobUrl, { videoDuration })
        
        // 🔄 后台异步上传
        if (nodeId) {
          uploadVideoFileAsync(file, blobUrl, nodeId)
        }
      } else if (file.type.startsWith('audio/')) {
        const blobUrl = URL.createObjectURL(file)
        console.log('[VideoNode] 拖拽上传音频 - 秒加载 blob URL:', blobUrl)

        const nodeId = createUpstreamAudioNode(blobUrl, { fileName: file.name })

        if (nodeId) {
          uploadAudioFileAsync(file, blobUrl, nodeId)
        }
      }
    }
  } catch (error) {
    console.error('[VideoNode] 拖拽上传失败:', error)
    await showAlert(error.message || translateUi('uiMessages.m81f3ce4f42a9'), translateUi('common.info'))
  }
}

// 删除某张参考图片（仅断开连线，不删除上游节点）
function removeReferenceImage(index) {
  const previousMediaItems = [...referenceMediaList.value]
  const currentImages = [...(referenceImages.value || [])]
  const removedImage = currentImages[index]
  currentImages.splice(index, 1)
  
  canvasStore.updateNodeData(props.id, {
    imageOrder: currentImages,
    hasUpstream: currentImages.length > 0
  })
  
  const edgesToRemove = []
  
  canvasStore.edges.forEach(edge => {
    if (edge.target === props.id) {
      const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
      if (!sourceNode?.data) return
      
      const isMatch =
        sourceNode.data.sourceImages?.includes(removedImage) ||
        sourceNode.data.output?.url === removedImage ||
        sourceNode.data.output?.urls?.includes(removedImage)
      
      if (isMatch) {
        edgesToRemove.push(edge.id)
      }
    }
  })
  
  edgesToRemove.forEach(edgeId => canvasStore.removeEdge(edgeId))
  syncPromptMentionsWithMedia({ previousMediaItems })
}

// 删除某个参考视频（仅断开连线，不删除上游节点）
function removeReferenceVideo(index) {
  const previousMediaItems = [...referenceMediaList.value]
  const currentVideos = [...(referenceVideos.value || [])]
  const removedVideo = currentVideos[index]
  currentVideos.splice(index, 1)

  canvasStore.updateNodeData(props.id, {
    videoOrder: currentVideos,
    // 只要还有图片、视频或音频，就认为仍然有上游参考
    hasUpstream: currentVideos.length > 0 || (referenceImages.value?.length || 0) > 0 || (referenceAudios.value?.length || 0) > 0
  })

  const edgesToRemove = []

  canvasStore.edges.forEach(edge => {
    if (edge.target === props.id) {
      const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
      if (!sourceNode?.data) return

      const isMatchedVideo =
        sourceNode.data?.sourceVideo === removedVideo ||
        sourceNode.data?.output?.url === removedVideo

      if (isMatchedVideo) {
        edgesToRemove.push(edge.id)
      }
    }
  })

  edgesToRemove.forEach(edgeId => canvasStore.removeEdge(edgeId))
  syncPromptMentionsWithMedia({ previousMediaItems })
}

// 删除某个参考音频（仅断开连线，不删除上游节点）
function removeReferenceAudio(index) {
  const previousMediaItems = [...referenceMediaList.value]
  const currentAudios = [...(referenceAudios.value || [])]
  const removedAudio = currentAudios[index]

  const edgesToRemove = []

  canvasStore.edges.forEach(edge => {
    if (edge.target === props.id) {
      const sourceNode = canvasStore.nodes.find(n => n.id === edge.source)
      if (!sourceNode?.data || !AUDIO_NODE_TYPES.includes(sourceNode.type)) return

      const audioUrl = sourceNode.data?.output?.url || sourceNode.data?.audioUrl || sourceNode.data?.audioData
      if (audioUrl !== removedAudio) return

      edgesToRemove.push(edge.id)
    }
  })

  edgesToRemove.forEach(edgeId => canvasStore.removeEdge(edgeId))
  syncPromptMentionsWithMedia({ previousMediaItems })
}

// ========== 图片/视频列表拖拽排序 ==========
// 阻止图片项的 mousedown 事件冒泡，防止触发节点拖拽
// 注意：不能 preventDefault，否则会阻止浏览器的 draggable 拖拽启动
function handleImageMouseDown(event) {
  event.stopPropagation()
  promptSelectionBeforeReferenceClick.value = capturePromptEditorSelection(promptTextareaRef.value)
}

function handleImageDragStart(event, index) {
  event.stopPropagation()
  dragSortType.value = 'image'
  dragSortIndex.value = index
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', index.toString())
  event.target.classList.add('dragging')
}

function handleImageDragOver(event, index) {
  if (dragSortType.value !== 'image') return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  dragOverIndex.value = index
}

function handleImageDragLeave(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) {
    dragOverIndex.value = -1
  }
}

function handleImageDrop(event, dropIndex) {
  event.preventDefault()
  if (dragSortType.value !== 'image') { resetDragState(); return }
  const dragIndex = dragSortIndex.value
  
  if (dragIndex === -1 || dragIndex === dropIndex) {
    resetDragState()
    return
  }
  
  const images = [...(referenceImages.value || [])]
  const [draggedImage] = images.splice(dragIndex, 1)
  images.splice(dropIndex, 0, draggedImage)
  
  canvasStore.updateNodeData(props.id, {
    imageOrder: images
  })
  
  resetDragState()
}

function handleImageDragEnd(event) {
  event.target.classList.remove('dragging')
  resetDragState()
}

function handleVideoMouseDown(event) {
  event.stopPropagation()
  promptSelectionBeforeReferenceClick.value = capturePromptEditorSelection(promptTextareaRef.value)
}

function handleVideoDragStart(event, index) {
  event.stopPropagation()
  dragSortType.value = 'video'
  dragSortIndex.value = index
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', index.toString())
  event.target.classList.add('dragging')
}

function handleVideoDragOver(event, index) {
  if (dragSortType.value !== 'video') return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  dragOverIndex.value = index
}

function handleVideoDragLeave(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) {
    dragOverIndex.value = -1
  }
}

function handleVideoDrop(event, dropIndex) {
  event.preventDefault()
  if (dragSortType.value !== 'video') { resetDragState(); return }
  const dragIndex = dragSortIndex.value

  if (dragIndex === -1 || dragIndex === dropIndex) {
    resetDragState()
    return
  }

  const videos = [...(referenceVideos.value || [])]
  const [draggedVideo] = videos.splice(dragIndex, 1)
  videos.splice(dropIndex, 0, draggedVideo)

  canvasStore.updateNodeData(props.id, {
    videoOrder: videos
  })

  resetDragState()
}

function handleVideoDragEnd(event) {
  event.target.classList.remove('dragging')
  resetDragState()
}

function handleAudioMouseDown(event) {
  event.stopPropagation()
  promptSelectionBeforeReferenceClick.value = capturePromptEditorSelection(promptTextareaRef.value)
}

function handleAudioDragStart(event, index) {
  event.stopPropagation()
  dragSortType.value = 'audio'
  dragSortIndex.value = index
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', index.toString())
  event.target.classList.add('dragging')
}

function handleAudioDragOver(event, index) {
  if (dragSortType.value !== 'audio') return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  dragOverIndex.value = index
}

function handleAudioDragLeave(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) {
    dragOverIndex.value = -1
  }
}

function handleAudioDrop(event, dropIndex) {
  event.preventDefault()
  if (dragSortType.value !== 'audio') { resetDragState(); return }
  const dragIndex = dragSortIndex.value
  if (dragIndex === -1 || dragIndex === dropIndex) {
    resetDragState()
    return
  }
  const audios = [...(referenceAudios.value || [])]
  const [draggedAudio] = audios.splice(dragIndex, 1)
  audios.splice(dropIndex, 0, draggedAudio)
  canvasStore.updateNodeData(props.id, { audioOrder: audios })
  resetDragState()
}

function handleAudioDragEnd(event) {
  event.target.classList.remove('dragging')
  resetDragState()
}

function resetDragState() {
  dragSortIndex.value = -1
  dragOverIndex.value = -1
  dragSortType.value = ''
}

// 右键菜单
function handleContextMenu(event) {
  event.preventDefault()
  canvasStore.openContextMenu(
    { x: event.clientX, y: event.clientY },
    { id: props.id, type: 'video', position: { x: 0, y: 0 }, data: props.data }
  )
}

// ========== 添加按钮交互（单击/长按） ==========
const LONG_PRESS_DURATION = 300 // 长按阈值（毫秒）
const addRightBtnRef = ref(null)
const addLeftBtnRef = ref(null)
let pressTimer = null
let isLongPress = false
let pressStartPos = { x: 0, y: 0 }

// 左侧添加按钮
// 左侧添加按钮 - 按下后拖动：反向拖出连线（松开在空白处推荐上游节点，落在其他节点上连接其输出）
function handleAddLeftMouseDown(event) {
  watchLeftAddButtonDrag(event, { onDragStart: startLeftDragConnection })
}

function startLeftDragConnection() {
  const buttonPosition = getElementCenterFlowPosition(addLeftBtnRef.value, getViewport())
  if (!buttonPosition) return
  canvasStore.startDragConnection(props.id, 'input', buttonPosition, null, 'reverse')
}

function handleAddLeftClick(event) {
  event.stopPropagation()
  canvasStore.openNodeSelector(
    { x: event.clientX, y: event.clientY },
    'node-left',
    props.id
  )
}

// 右侧添加按钮 - 鼠标按下（开始检测长按）
function handleAddRightMouseDown(event) {
  event.stopPropagation()
  event.preventDefault()
  
  isLongPress = false
  pressStartPos = { x: event.clientX, y: event.clientY }
  
  // 设置长按定时器
  pressTimer = setTimeout(() => {
    isLongPress = true
    // 长按：开始拖拽连线
    startDragConnection(event)
  }, LONG_PRESS_DURATION)
  
  // 添加鼠标移动和释放监听
  document.addEventListener('mousemove', handleAddRightMouseMove)
  document.addEventListener('mouseup', handleAddRightMouseUp)
}

// 右侧添加按钮 - 鼠标移动（如果移动了就开始连线）
function handleAddRightMouseMove(event) {
  const dx = event.clientX - pressStartPos.x
  const dy = event.clientY - pressStartPos.y
  const distance = Math.sqrt(dx * dx + dy * dy)
  
  // 如果移动超过 5px，认为是拖拽，立即开始连线
  if (distance > 5 && !isLongPress) {
    clearTimeout(pressTimer)
    isLongPress = true
    startDragConnection(event)
  }
}

// 右侧添加按钮 - 鼠标释放
function handleAddRightMouseUp(event) {
  clearTimeout(pressTimer)
  document.removeEventListener('mousemove', handleAddRightMouseMove)
  document.removeEventListener('mouseup', handleAddRightMouseUp)
  
  if (!isLongPress) {
    // 短按：打开节点选择器
    canvasStore.openNodeSelector(
      { x: event.clientX, y: event.clientY },
      'node',
      props.id
    )
  }
}

// 开始拖拽连线 - 直接调用 store 方法
function startDragConnection(event) {
  const buttonPosition = getElementCenterFlowPosition(addRightBtnRef.value, getViewport())
  if (buttonPosition) {
    canvasStore.startDragConnection(props.id, 'output', buttonPosition)
    return
  }

  // 获取当前节点在 store 中的数据
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) {
    console.warn('[VideoNode] 未找到当前节点')
    return
  }
  
  // 计算节点右侧输出端口的画布坐标
  // 使用响应式的节点尺寸（最准确）
  const currentNodeWidth = nodeWidth.value || props.data?.width || 420
  const currentNodeHeight = nodeHeight.value || props.data?.height || 280
  const labelHeight = 28 // 节点标签高度
  const labelMarginBottom = 8 // 标签与卡片之间的间距
  const labelOffset = labelHeight + labelMarginBottom // 标签总偏移（高度 + 间距）
  const handleOffset = 34 // +号按钮中心相对于节点卡片边缘的偏移量
  
  const outputX = currentNode.position.x + currentNodeWidth + handleOffset
  const outputY = currentNode.position.y + labelOffset + currentNodeHeight / 2
  
  console.log('[VideoNode] 开始拖拽连线，起始位置:', { 
    outputX, 
    outputY, 
    nodePosition: currentNode.position,
    nodeWidth: currentNodeWidth,
    nodeHeight: currentNodeHeight
  })
  
  // 调用 store 开始拖拽连线，使用节点输出端口位置作为起点
  canvasStore.startDragConnection(props.id, 'output', { x: outputX, y: outputY })
}

// 兼容旧的点击事件（备用）
function handleAddRightClick(event) {
  event.stopPropagation()
}

// 视频播放器引用
const videoPlayerRef = ref(null)
const videoOutputWrapperRef = ref(null)
const fullscreenVideoRef = ref(null)
const isVideoHovered = ref(false)
const isVideoMuted = ref(false)
const frameCaptureBusy = ref(false)
const detectedVideoDimensions = ref(null)

// 节点标题右侧显示原始视频分辨率
const mediaResolutionText = computed(() => {
  const detected = detectedVideoDimensions.value
  return formatResolution(detected?.width || props.data?.videoWidth, detected?.height || props.data?.videoHeight)
})

// 全屏预览状态
const isFullscreenPreview = ref(false)

// 视频元数据加载完成
function applyDetectedVideoDimensions(width, height) {
  const videoWidth = Number(width)
  const videoHeight = Number(height)
  if (!Number.isFinite(videoWidth) || !Number.isFinite(videoHeight) || videoWidth <= 0 || videoHeight <= 0) {
    return
  }

  detectedVideoDimensions.value = { width: videoWidth, height: videoHeight }

  const hasRatioSelector = availableAspectRatios.value.length > 0
  const configuredRatio = hasRatioSelector
    ? parseAspectRatioValue(props.data.aspectRatio || selectedAspectRatio.value)
    : null
  const updates = {}
  if (Number(props.data.videoWidth) !== videoWidth) updates.videoWidth = videoWidth
  if (Number(props.data.videoHeight) !== videoHeight) updates.videoHeight = videoHeight

  // 导入时只识别一次，后续加载不能覆盖用户为下一次生成选择的比例。
  if (props.data.detectAspectRatio) {
    let closestRatio = null
    let closestDistance = Infinity
    for (const option of availableAspectRatios.value) {
      const parsed = parseAspectRatioValue(option.value)
      if (!parsed) continue
      const distance = Math.abs(parsed.width / parsed.height - videoWidth / videoHeight)
      if (distance < closestDistance) {
        closestRatio = option.value
        closestDistance = distance
      }
    }
    if (closestRatio) {
      selectedAspectRatio.value = closestRatio
      updates.aspectRatio = closestRatio
    }
    updates.detectAspectRatio = false
  }

  // 导入节点和无比例选项的节点按实际尺寸调整；预览不受生成比例限制。
  if (props.data.detectAspectRatio || !configuredRatio) {
    const targetWidth = videoHeight > videoWidth ? 280 : 420
    const targetHeight = Math.round(targetWidth * videoHeight / videoWidth)
    const dimensionsChanged = nodeWidth.value !== targetWidth || nodeHeight.value !== targetHeight
    nodeWidth.value = targetWidth
    nodeHeight.value = targetHeight
    if (dimensionsChanged) {
      updates.width = targetWidth
      updates.height = targetHeight
    }
  }

  if (Object.keys(updates).length > 0) {
    canvasStore.updateNodeData(props.id, updates)
    const workflowId = canvasStore.getCurrentTab?.()?.workflowId
    if (updates.detectAspectRatio === false && workflowId && !props.data?.readonly) {
      patchWorkflowNode(workflowId, props.id, { data: updates }).catch(error => {
        console.warn('[VideoNode] 视频比例写入工作流失败:', error?.message || error)
      })
    }
  }
}

function handleVideoPosterLoad(event) {
  const image = event?.target
  applyDetectedVideoDimensions(image?.naturalWidth, image?.naturalHeight)
  const thumbnailUrl = recoveredVideoPosterSource.value
  if (!thumbnailUrl || props.data?.readonly || props.data.output?.cover_url === thumbnailUrl) return
  const output = { ...props.data.output, cover_url: thumbnailUrl, thumbnailUrl }
  canvasStore.updateNodeData(props.id, { output })
  const workflowId = canvasStore.getCurrentTab?.()?.workflowId
  if (workflowId && !props.data?.readonly) {
    patchWorkflowNode(workflowId, props.id, { data: { output } }).catch(error => {
      console.warn('[VideoNode] 视频封面写入工作流失败:', error?.message || error)
    })
  }
}

watch(availableAspectRatios, (ratios) => {
  if (ratios.length === 0) {
    applyDetectedVideoDimensions(props.data.videoWidth, props.data.videoHeight)
  }
}, { immediate: true })

function handleVideoLoaded(event) {
  const video = event.target
  applyDetectedVideoDimensions(video.videoWidth, video.videoHeight)
  const videoDuration = Number(video.duration)
  console.log('[VideoNode] 视频元数据加载完成:', {
    originalUrl: props.data.output?.url?.substring(0, 60),
    normalizedUrl: normalizedVideoUrl.value?.substring(0, 60),
    duration: videoDuration,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    isCharacterNode: props.data?.isCharacterNode,
    clipStartTime: props.data?.clipStartTime
  })

  if (Number.isFinite(videoDuration) && videoDuration > 0) {
    canvasStore.updateNodeData(props.id, {
      videoDuration,
      ...(props.data.output
        ? { output: { ...props.data.output, duration: videoDuration } }
        : {})
    })
  }
  
  // 视频尺寸由 applyDetectedVideoDimensions 保存；旧结果加载不能覆盖下一次生成的比例选择。
  
  // 恢复播放器卸载前的位置；首次播放角色节点时从裁剪起点开始。
  if (videoPreviewTime.value !== null) {
    video.currentTime = videoPreviewTime.value
  } else if (props.data?.isCharacterNode && props.data?.clipStartTime !== undefined) {
    video.currentTime = props.data.clipStartTime
  } else if (video.currentTime === 0) {
    // 普通视频设置到第一帧
    video.currentTime = 0.1
  }
}

// 视频可以播放时
function handleVideoCanPlay(event) {
  const video = event.target
  
  // 如果是角色节点（裁剪视频），确保在裁剪范围内
  if (props.data?.isCharacterNode && props.data?.clipStartTime !== undefined) {
    if (video.currentTime < props.data.clipStartTime) {
      video.currentTime = props.data.clipStartTime
    }
  } else if (video.currentTime === 0) {
    video.currentTime = 0.1
  }
}

// 视频时间更新 - 用于角色节点裁剪视频循环播放
function handleVideoTimeUpdate(event) {
  const video = event.target
  
  // 如果是角色节点（裁剪视频），在裁剪范围内循环播放
  if (props.data?.isCharacterNode && props.data?.clipEndTime !== undefined) {
    if (video.currentTime >= props.data.clipEndTime) {
      // 播放到结束时间，跳回起始时间
      video.currentTime = props.data.clipStartTime || 0
    }
  }
  if (Number.isFinite(video.currentTime)) videoPreviewTime.value = video.currentTime
}

// 视频加载错误处理 - 自动重新获取最新视频URL
// 用于处理即梦等视频API返回临时URL后，后端异步上传到云存储的场景
let videoRetryCount = 0
const MAX_VIDEO_RETRY = 3

async function handleVideoError(event) {
  const video = event.target
  const error = video.error
  const taskId = props.data?.taskId || props.data?.soraTaskId
  const isReadonlyPreview = !!props.data?.readonly

  if (isReadonlyPreview) {
    if (![3, 4].includes(error?.code)) readonlyPreviewVideoFailed.value = true
    return
  }

  console.error('[VideoNode] 视频加载失败:', {
    originalUrl: props.data.output?.url?.substring(0, 60),
    normalizedUrl: normalizedVideoUrl.value?.substring(0, 60),
    errorCode: error?.code,
    errorMessage: error?.message,
    taskId,
    retryCount: videoRetryCount
  })
  
  // 如果有任务ID且还有重试次数，尝试重新获取最新的视频URL
  if (taskId && videoRetryCount < MAX_VIDEO_RETRY) {
    videoRetryCount++
    console.log(`[VideoNode] 尝试重新获取视频URL (第${videoRetryCount}次)...`)
    
    try {
      // 等待2秒后重试（给后端时间完成异步上传）
      await new Promise(resolve => setTimeout(resolve, 2000))
      
      const data = await fetchCurrentVideoTaskStatus(taskId)
      const newVideoUrl = extractVideoUrl(data)
      
      // 如果获取到新的视频URL且与当前不同，更新节点
      if (newVideoUrl && newVideoUrl !== props.data.output?.url) {
        console.log('[VideoNode] 获取到新的视频URL:', newVideoUrl.substring(0, 60))
        canvasStore.updateNodeData(props.id, {
          output: {
            type: 'video',
            url: newVideoUrl
          }
        })
        // 重置重试计数（新URL可能也需要重试）
        videoRetryCount = 0
        return
      }
    } catch (e) {
      console.error('[VideoNode] 重新获取视频URL失败:', e.message)
    }
  }
  
  // 超过最大重试次数，显示错误状态
  if (videoRetryCount >= MAX_VIDEO_RETRY) {
    console.error('[VideoNode] 视频重试次数已达上限，标记为错误状态')
    // 不直接更新为错误状态，保留视频预览区域让用户可以手动重试
  }
}

// 鼠标进入视频区域 - 自动播放（带声音）
function activateVideoPreview(options = {}) {
  // 大画布也需要支持视频节点悬停预览；仅在拖拽节点时跳过播放，避免与画布交互冲突。
  const force = options?.force === true
  // 🚀 性能优化：拖拽时不自动播放视频
  if (isCanvasMediaMoving.value && !force) return

  isVideoPreviewActive.value = true
  nextTick(() => {
    if (isVideoPreviewActive.value && (isVideoHovered.value || force)) handleVideoMouseEnter()
  })
}

// 处理视频包装器点击 - 确保节点被选中
function handleVideoWrapperClick(event) {
  // 如果点击的是视频播放器本身（而不是工具栏按钮），选中节点
  if (event.target.tagName === 'VIDEO' || event.target.classList.contains('video-output-wrapper')) {
    const video = videoPlayerRef.value
    if (video?.dataset.autoplayMuted === 'true') {
      video.muted = false
      delete video.dataset.autoplayMuted
    }
    // 确保节点被选中
    canvasStore.selectNode(props.id)
    // 激活视频预览
    activateVideoPreview()
  }
}

function handleVideoMouseEnter() {
  const video = videoPlayerRef.value
  if (video && video.paused) {
    if (!video.dataset.volumeInitialized) {
      video.volume = 0.5
      video.dataset.volumeInitialized = 'true'
    }
    video.play().catch(err => {
      if (err.name !== 'NotAllowedError' || videoPlayerRef.value !== video || !isVideoPreviewActive.value) {
        console.log('[VideoNode] 悬停自动播放失败:', err.message)
        return
      }
      if (!video.muted) video.dataset.autoplayMuted = 'true'
      video.muted = true
      video.play().catch(error => console.log('[VideoNode] 悬停自动播放失败:', error.message))
    })
  }
}

function handleVideoVolumeWheel(event) {
  const video = videoPlayerRef.value
  if (!video || !event.deltaY) return
  event.preventDefault()
  event.stopPropagation()
  const currentVolume = video.muted && video.dataset.autoplayMuted !== 'true' ? 0 : video.volume
  const nextVolume = Math.max(0, Math.min(100, Math.round(currentVolume * 100) + (event.deltaY < 0 ? 5 : -5)))
  delete video.dataset.autoplayMuted
  video.volume = nextVolume / 100
  video.muted = nextVolume === 0
}

function handleVideoVolumeChange(event) {
  if (event.target === videoPlayerRef.value) isVideoMuted.value = event.target.muted
}

// 鼠标离开视频区域时保留播放器，以显示暂停的画面。
function handleVideoMouseLeave() {
  if (showSegmentClip.value) return
  const video = videoPlayerRef.value
  if (video) {
    if (!video.paused) video.pause()
    if (Number.isFinite(video.currentTime)) videoPreviewTime.value = video.currentTime
  } else {
    isVideoPreviewActive.value = false
  }
}

// 打开全屏预览
function openFullscreenPreview() {
  if (normalizedVideoUrl.value) {
    isFullscreenPreview.value = true
  }
}

// 关闭全屏预览
function closeFullscreenPreview() {
  isFullscreenPreview.value = false
  // 参考 ImageNode closePreviewModal 逻辑：关闭预览后确保画布内容可见
  // 全屏遮罩层会触发 video-output-wrapper 的 mouseleave，导致 isVideoPreviewActive=false
  // 关闭后鼠标不在 wrapper 上，mouseenter 不会触发，视频/poster 无法渲染
  nextTick(() => {
    if (shouldRenderVideoOutput.value) {
      isVideoPreviewActive.value = true
    }
  })
}

// ========== 视频工具栏 ==========
// 是否显示工具栏（单独选中且有视频内容）- 与 ImageNode 保持一致
// 使用 store 中的选中状态作为备选，确保响应及时
const showToolbar = computed(() => {
  if (props.data?.readonly) return false
  // 优先使用 props.selected，同时检查 store 中的选中状态
  const isSelected = props.selected || canvasStore.selectedNodeId === props.id
  if (!isSelected) return false
  // 检查是否多选（使用 Vue Flow 或 store 的状态）
  const isMultiSelect = getSelectedNodes.value.length > 1 || canvasStore.selectedNodeIds.length > 1
  if (isMultiSelect) return false
  return hasOutput.value
})

const subtitleEraseToolbarEnabled = ref(false)
const subtitleEraseToolbarLoading = ref(false)
const showSubtitleEraseToolbarAction = computed(() => showToolbar.value && subtitleEraseToolbarEnabled.value)

async function refreshSubtitleEraseToolbarAvailability() {
  if (subtitleEraseToolbarLoading.value) return
  subtitleEraseToolbarLoading.value = true
  try {
    const config = await getSubtitleEraseConfig()
    subtitleEraseToolbarEnabled.value = config?.enabled === true
  } catch {
    subtitleEraseToolbarEnabled.value = false
  } finally {
    subtitleEraseToolbarLoading.value = false
  }
}

watch(showToolbar, (visible) => {
  if (!visible) {
    subtitleEraseToolbarEnabled.value = false
    return
  }
  refreshSubtitleEraseToolbarAvailability()
}, { immediate: true })

watch(normalizedVideoUrl, () => { if (showSegmentClip.value) closeSegmentClip() })
watch(normalizedVideoUrl, () => { if (showFrameCrop.value) closeFrameCrop() })

function openFrameCrop() {
  if (!hasOutput.value || frameCropSubmitting.value) return
  frameCropSelection.value = null
  frameCropAspectRatio.value = ''
  frameCropRatioMenuOpen.value = false
  showFrameCrop.value = true
  isVideoPreviewActive.value = true
  nextTick(() => videoPlayerRef.value?.pause())
}

function toggleFrameCropRatioMenu(event) {
  event.stopPropagation()
  const trigger = event.currentTarget?.closest('.frame-crop-ratio-selector')
  const rect = trigger?.getBoundingClientRect()
  const dropdownHeight = 180
  frameCropRatioDirection.value = rect && rect.top > dropdownHeight && rect.bottom + dropdownHeight > window.innerHeight ? 'up' : 'down'
  frameCropRatioMenuOpen.value = !frameCropRatioMenuOpen.value
}

function selectFrameCropAspectRatio(value) {
  frameCropAspectRatio.value = value
  frameCropRatioMenuOpen.value = false
}

function closeFrameCrop() {
  showFrameCrop.value = false
  frameCropAspectRatio.value = ''
  frameCropRatioMenuOpen.value = false
  videoPlayerRef.value?.pause()
  isVideoPreviewActive.value = false
}

async function confirmFrameCrop() {
  if (!frameCropSelection.value || frameCropSubmitting.value) return
  const crop = { ...frameCropSelection.value }
  frameCropSubmitting.value = true
  let workflowId, nodeId, tabId
  try {
    const tab = canvasStore.getCurrentTab?.()
    const source = canvasStore.nodes.find(node => node.id === props.id)
    const sourceUrl = props.data.output?.url
    if (!tab?.id || !source || !sourceUrl) throw new Error(translateUi('uiMessages.m1fbcb846bdc1'))
    tabId = tab.id
    let videoUrl = sourceUrl
    if (/^(blob:|data:)/.test(videoUrl)) {
      const blob = await (await fetch(videoUrl)).blob()
      const uploaded = await uploadCanvasMedia(new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' }), 'video')
      if (!uploaded.url) throw new Error(translateUi('uiMessages.m8bc76392a011'))
      videoUrl = uploaded.url
    }
    let context = tab.workflowId ? { workflowId: tab.workflowId } : await ensureCanvasWorkflowForVideoSubmission(props.id)
    if (tab.workflowId) {
      const savedNodes = await getWorkflowNodesBatch(context.workflowId, [props.id])
      if (!savedNodes.nodes?.some(node => node.id === props.id)) context = await ensureCanvasWorkflowForVideoSubmission(props.id)
    }
    workflowId = context.workflowId
    if (canvasStore.getCurrentTab?.()?.id !== tabId || props.data.output?.url !== sourceUrl) throw new Error(translateUi('uiMessages.m33d94c89951a'))
    nodeId = `video_crop_${globalThis.crypto.randomUUID()}`
    const node = {
      id: nodeId, type: 'video',
      position: { x: source.position.x + (Number(source.data?.width) || 420) + 120, y: source.position.y },
      data: { label: translateUi('uiMessages.m5c3382d8f846'), title: translateUi('uiMessages.m5c3382d8f846'), status: 'processing', progress: translateUi('uiMessages.m221d87f6ec11'), processingStartedAt: Date.now(), sourceNodeId: props.id, videoToolMode: 'frame-crop', output: { type: 'video', url: '' } }
    }
    const edge = { id: `edge_${globalThis.crypto.randomUUID()}`, source: props.id, target: nodeId, sourceHandle: 'output', targetHandle: 'input' }
    await postWorkflowOps(workflowId, [{ op: 'add', target: 'node', payload: node }, { op: 'add', target: 'edge', payload: edge }])
    if (canvasStore.getCurrentTab?.()?.id === tabId) { canvasStore.addNode(node); canvasStore.addEdge(edge) }
    closeFrameCrop()
    const result = await cropVideoFrame({ videoUrl, crop })
    if (!result?.url) throw new Error(translateUi('uiMessages.m08f8eb25371e'))
    const data = { status: 'success', progress: null, output: { type: 'video', url: result.url }, videoWidth: result.width, videoHeight: result.height, duration: result.duration }
    await patchWorkflowNode(workflowId, nodeId, { data })
    if (canvasStore.getCurrentTab?.()?.id === tabId) canvasStore.updateNodeData(nodeId, data)
    window.dispatchEvent(new CustomEvent('canvas-history-invalidate', { detail: { type: 'video', phase: 'tool-completed', sourceNodeId: props.id, nodeId } }))
  } catch (error) {
    if (workflowId && nodeId) {
      const data = { status: 'error', progress: null, error: error.message || translateUi('uiMessages.m087f4055ad13') }
      await patchWorkflowNode(workflowId, nodeId, { data }).catch(() => {})
      if (canvasStore.getCurrentTab?.()?.id === tabId) canvasStore.updateNodeData(nodeId, data)
    }
    showToast(error.message || translateUi('uiMessages.m087f4055ad13'), 'error')
  } finally { frameCropSubmitting.value = false }
}

const showCreateCharacterToolbarAction = computed(() => isSoraCharacterLibraryEnabled())

async function handleCaptureVideoFrame({ mode, time, duration }) {
  if (frameCaptureBusy.value || props.data?.readonly) return
  frameCaptureBusy.value = true
  try {
    const tab = canvasStore.getCurrentTab?.()
    const source = canvasStore.nodes.find(node => node.id === props.id)
    const sourceUrl = props.data.output?.url
    if (!tab?.id || !source || !sourceUrl) throw new Error(translateUi('uiMessages.m1fbcb846bdc1'))
    const tabId = tab.id
    let videoUrl = sourceUrl
    if (/^(blob:|data:)/.test(videoUrl)) {
      const blob = await (await fetch(videoUrl)).blob()
      const uploaded = await uploadCanvasMedia(new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' }), 'video')
      if (!uploaded.url) throw new Error(translateUi('uiMessages.m8bc76392a011'))
      videoUrl = uploaded.url
    }
    const context = tab.workflowId ? { workflowId: tab.workflowId } : await ensureCanvasWorkflowForVideoSubmission(props.id)
    if (canvasStore.getCurrentTab?.()?.id !== tabId || props.data.output?.url !== sourceUrl) throw new Error(translateUi('uiMessages.md1ed3483416f'))
    const captureTime = mode === 'first' ? 0 : mode === 'last' ? Math.max(0, Number(duration) - 0.12) : Math.max(0, Number(time) || 0)
    const result = await extractVideoFrame({ videoUrl, time: captureTime, mode: mode === 'last' ? 'last' : 'time', nodeId: props.id })
    if (canvasStore.getCurrentTab?.()?.id !== tabId || props.data.output?.url !== sourceUrl) throw new Error(translateUi('uiMessages.md1ed3483416f'))
    const label = mode === 'first' ? translateUi('uiMessages.mc433c60f66b9') : mode === 'last' ? translateUi('uiMessages.m677e8e19bb2f') : translateUi('uiMessages.m6bd2def990a3')
    const nodeId = `video_frame_${globalThis.crypto.randomUUID()}`
    const node = {
      id: nodeId,
      type: 'image',
      position: { x: source.position.x + (Number(source.data?.width) || 420) + 120, y: source.position.y },
      data: { label, title: label, status: 'success', sourceImages: [result.url], output: { type: 'image', url: result.url, urls: [result.url] }, extractedFrameTime: result.time }
    }
    const edge = { id: `edge_${globalThis.crypto.randomUUID()}`, source: props.id, target: nodeId, sourceHandle: 'output', targetHandle: 'input' }
    await postWorkflowOps(context.workflowId, [
      { op: 'add', target: 'node', payload: node },
      { op: 'add', target: 'edge', payload: edge }
    ])
    if (canvasStore.getCurrentTab?.()?.id === tabId) {
      canvasStore.addNode(node)
      canvasStore.addEdge(edge)
    }
  } catch (error) {
    showToast(error?.message || translateUi('uiMessages.m462968fc4169'), 'error')
  } finally {
    frameCaptureBusy.value = false
  }
}

let videoEditContext = null

async function loadVideoEditDraft() {
  const tab = canvasStore.getCurrentTab?.()
  if (!tab?.id) throw new Error(translateUi('uiMessages.m167d23b2160e'))
  const saved = tab.workflowId ? { workflowId: tab.workflowId } : await ensureCanvasWorkflowForVideoSubmission(props.id)
  if (canvasStore.getCurrentTab?.()?.id !== tab.id) throw new Error(translateUi('uiMessages.m8d896f9bb12f'))
  let result = await getWorkflowNodesBatch(saved.workflowId, [props.id])
  if (!result.nodes?.some(entry => entry.id === props.id)) {
    await ensureCanvasWorkflowForVideoSubmission(props.id)
    result = await getWorkflowNodesBatch(saved.workflowId, [props.id])
  }
  const node = result.nodes?.find(entry => entry.id === props.id)
  if (!node) throw new Error(translateUi('uiMessages.m7c024673fcba'))
  if (canvasStore.getCurrentTab?.()?.id !== tab.id) throw new Error(translateUi('uiMessages.m8d896f9bb12f'))
  videoEditContext = { workflowId: saved.workflowId, tabId: tab.id, version: node.version, sourceUrl: videoToolInitialSource.value?.url }
  canvasStore.updateNodeData(props.id, { videoEditDraft: node.data?.videoEditDraft || null, _baseVersion: node.version }, { silent: true })
  return node.data?.videoEditDraft || null
}

async function saveVideoEditDraft(draft) {
  const context = videoEditContext
  const tab = canvasStore.getCurrentTab?.()
  if (!context || tab?.id !== context.tabId) throw new Error(translateUi('uiMessages.m8d896f9bb12f'))
  if (draft.sourceUrl !== context.sourceUrl || videoToolInitialSource.value?.url !== context.sourceUrl) throw new Error(translateUi('uiMessages.m0049c19edf7a'))
  const result = await patchWorkflowNode(context.workflowId, props.id, { data: { videoEditDraft: draft } }, context.version)
  context.version = result.version
  canvasStore.applyWorkflowSaveVersions({ id: context.workflowId, node_versions: { ...tab.savedNodeVersions, [props.id]: result.version } })
  if (canvasStore.getCurrentTab?.()?.id === context.tabId) {
    canvasStore.updateNodeData(props.id, { videoEditDraft: draft, _baseVersion: result.version }, { silent: true })
  }
}

async function exportEditedClipToCanvas(payload) {
  const context = videoEditContext
  const tab = canvasStore.getCurrentTab?.()
  const currentNode = canvasStore.nodes.find(entry => entry.id === props.id)
  if (!context || !currentNode || tab?.id !== context.tabId) throw new Error(translateUi('uiMessages.m167d23b2160e'))
  const nodeId = `video_tool_${globalThis.crypto.randomUUID()}`
  const node = {
    id: nodeId,
    type: 'video',
    position: { x: currentNode.position.x + (Number(currentNode.data?.width) || 420) + 120, y: currentNode.position.y },
    data: {
      label: translateUi('uiMessages.m11ca06291afe'), title: translateUi('uiMessages.m11ca06291afe'), status: 'processing', progress: translateUi('uiMessages.m6a31b7b4c710'),
      processingStartedAt: Date.now(), sourceNodeId: props.id, videoToolMode: 'edit',
      output: { type: 'video', url: '' }
    }
  }
  const edge = { id: `edge_${globalThis.crypto.randomUUID()}`, source: props.id, target: nodeId, sourceHandle: 'output', targetHandle: 'input' }
  const created = await postWorkflowOps(context.workflowId, [
    { op: 'add', target: 'node', payload: node },
    { op: 'add', target: 'edge', payload: edge }
  ])
  const createdVersion = Number(created.results?.find(item => item.target === 'node' && item.nodeId === nodeId)?.version)
  if (!Number.isSafeInteger(createdVersion) || createdVersion < 1) throw new Error(translateUi('uiMessages.mb6d8baa52e0f'))
  const applyResultVersion = version => canvasStore.applyWorkflowSaveVersions({
    id: context.workflowId,
    node_versions: { ...tab.savedNodeVersions, [nodeId]: version }
  })
  if (canvasStore.getCurrentTab?.()?.id === context.tabId) {
    canvasStore.addNode(node)
    applyResultVersion(createdVersion)
    canvasStore.addEdge(edge)
  }
  const persistResult = async data => {
    const baseVersion = tab.savedNodeVersions?.[nodeId] || createdVersion
    const saved = await patchWorkflowNode(context.workflowId, nodeId, { data }, baseVersion)
    applyResultVersion(saved.version)
  }
  try {
    const result = await exportVideoTimeline({ clips: payload.clips, ...(payload.operation === 'segment' ? { operation: 'segment' } : {}) })
    const url = result?.url || result?.video_url || result?.videoUrl || result?.resultUrl || result?.output?.url
    if (!url) throw new Error(translateUi('uiMessages.m5664e49b4c43'))
    const data = { status: 'success', progress: null, output: { type: 'video', url }, duration: payload.clips[0].duration }
    await persistResult(data)
    if (canvasStore.getCurrentTab?.()?.id === context.tabId) canvasStore.updateNodeData(nodeId, data)
    window.dispatchEvent(new CustomEvent('canvas-history-invalidate', { detail: { type: 'video', phase: 'tool-completed', sourceNodeId: props.id, nodeId } }))
    return url
  } catch (error) {
    const data = { status: payload.operation === 'segment' ? 'error' : 'failed', progress: null, error: error.message || translateUi('uiMessages.m0fa6bd077b1d') }
    await persistResult(data).catch(() => {})
    if (canvasStore.getCurrentTab?.()?.id === context.tabId) canvasStore.updateNodeData(nodeId, data)
    throw error
  }
}

function openSegmentClip() {
  if (!hasOutput.value) return
  showSegmentClip.value = true
  isVideoPreviewActive.value = true
  nextTick(() => videoPlayerRef.value?.pause())
}

function closeSegmentClip() {
  showSegmentClip.value = false
  videoPlayerRef.value?.pause()
  isVideoPreviewActive.value = false
}

async function confirmSegmentClip(range) {
  const sourceUrl = videoToolInitialSource.value?.url
  if (!sourceUrl || segmentClipSubmitting.value) return
  const duration = Math.round((range.end - range.start) * 1000) / 1000
  if (duration <= 0 || duration > 300) {
    showToast(translateUi('uiMessages.m5a40a3ee11ae'), 'warning')
    return
  }
  segmentClipSubmitting.value = true
  try {
    let url = sourceUrl
    if (/^(blob:|data:)/.test(url)) {
      const blob = await (await fetch(url)).blob()
      const uploaded = await uploadCanvasMedia(new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' }), 'video')
      if (!uploaded.url) throw new Error(translateUi('uiMessages.m8bc76392a011'))
      url = uploaded.url
    }
    await loadVideoEditDraft()
    if (videoToolInitialSource.value?.url !== sourceUrl) throw new Error(translateUi('uiMessages.md950fa6fe8b1'))
    const exporting = exportEditedClipToCanvas({ operation: 'segment', clips: [{ url, startTime: range.start, endTime: range.end, duration }] })
    closeSegmentClip()
    await exporting
  } catch (error) {
    showToast(error?.message || translateUi('uiMessages.ma25f2ebe2456'), 'error')
  } finally {
    segmentClipSubmitting.value = false
  }
}

function openVideoToolModal(mode) {
  if (!hasOutput.value) return
  if (mode === VIDEO_TOOL_MODAL_MODES.subtitle.initialMode && !subtitleEraseToolbarEnabled.value) return
  videoToolInitialMode.value = mode === VIDEO_TOOL_MODAL_MODES.edit.initialMode
    ? VIDEO_TOOL_MODAL_MODES.edit.initialMode
    : VIDEO_TOOL_MODAL_MODES.subtitle.initialMode
  showVideoToolModal.value = true
}

function handleVideoToolCompleted(payload) {
  const url = payload?.url || payload?.resultUrl || payload?.videoUrl || payload?.output?.url
  if (!url) return

  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return

  const newNodeId = `video_tool_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
  const label = payload?.mode === 'edit' ? translateUi('uiMessages.m11ca06291afe') : translateUi('pointsType.subtitle_erase_package')
  const width = Number(props.data.width) || Number(currentNode.data?.width) || 420

  canvasStore.addNode({
    id: newNodeId,
    type: 'video',
    position: {
      x: currentNode.position.x + width + 120,
      y: currentNode.position.y
    },
    data: {
      label,
      title: label,
      status: 'success',
      sourceNodeId: props.id,
      videoToolMode: payload?.mode || videoToolInitialMode.value,
      output: {
        type: 'video',
        url
      }
    }
  })

  canvasStore.addEdge({
    id: `edge_${props.id}_${newNodeId}`,
    source: props.id,
    target: newNodeId,
    sourceHandle: 'output',
    targetHandle: 'input'
  })

  showVideoToolModal.value = false
  window.dispatchEvent(new CustomEvent('canvas-history-invalidate', {
    detail: { type: 'video', phase: 'tool-completed', sourceNodeId: props.id, nodeId: newNodeId }
  }))
}

function handleVideoToolExportStarted(payload) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return

  const isSubtitleErase = payload?.mode === 'subtitle'
  const newNodeId = `video_tool_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
  const label = isSubtitleErase ? translateUi('pointsType.subtitle_erase_package') : translateUi('uiMessages.m1619dcc74871')
  const width = Number(props.data.width) || Number(currentNode.data?.width) || 420

  canvasStore.addNode({
    id: newNodeId,
    type: 'video',
    position: {
      x: currentNode.position.x + width + 120,
      y: currentNode.position.y
    },
    data: {
      label,
      title: label,
      status: 'processing',
      progress: isSubtitleErase ? translateUi('uiMessages.m2555c684aa39') : translateUi('uiMessages.mb7a9a402e0dc'),
      processingStartedAt: Date.now(),
      sourceNodeId: props.id,
      videoToolMode: isSubtitleErase ? 'subtitle' : 'edit',
      ...(isSubtitleErase ? { taskType: 'subtitle-erase', eraseMode: payload.eraseMode } : {}),
      output: { type: 'video', url: '' }
    }
  })

  canvasStore.addEdge({
    id: `edge_${props.id}_${newNodeId}`,
    source: props.id,
    target: newNodeId,
    sourceHandle: 'output',
    targetHandle: 'input'
  })

  showVideoToolModal.value = false

  const asyncTask = isSubtitleErase
    ? submitSubtitleEraseInBackground(payload, newNodeId)
    : exportVideoTimeline({ clips: payload.clips }).then(result =>
        result?.url || result?.video_url || result?.videoUrl || result?.resultUrl || result?.output?.url
      )

  asyncTask.then(url => {
    if (!url) {
      canvasStore.updateNodeData(newNodeId, { status: 'failed', error: isSubtitleErase ? translateUi('uiMessages.m342cdeb93f68') : translateUi('uiMessages.m5664e49b4c43') })
      return
    }
    canvasStore.updateNodeData(newNodeId, {
      status: 'success',
      output: { type: 'video', url }
    })
    window.dispatchEvent(new CustomEvent('canvas-history-invalidate', {
      detail: { type: 'video', phase: 'tool-completed', sourceNodeId: props.id, nodeId: newNodeId }
    }))
  }).catch(error => {
    canvasStore.updateNodeData(newNodeId, { status: 'failed', error: error?.message || (isSubtitleErase ? translateUi('uiMessages.m2a69493c0760') : translateUi('uiMessages.me4c6bbb16aec')) })
  })
}

async function submitSubtitleEraseInBackground(payload, nodeId) {
  const task = await createSubtitleEraseTask({
    clips: payload.clips,
    mode: payload.eraseMode,
    detectRect: payload.detectRect
  })
  const immediateUrl = task?.resultUrl || task?.url || task?.videoUrl || task?.video_url || task?.outputUrl || task?.output?.url
  if (immediateUrl) return immediateUrl

  const taskId = task?.taskId || task?.task_id || task?.id
  if (!taskId) throw new Error(translateUi('uiMessages.m18fd229aa6a2'))
  canvasStore.updateNodeData(nodeId, {
    subtitleEraseTaskId: taskId,
    progress: translateUi('uiMessages.m2555c684aa39')
  })
  return pollSubtitleEraseTask(taskId)
}

async function pollSubtitleEraseTask(taskId) {
  for (let attempt = 0; attempt < SUBTITLE_ERASE_POLL_ATTEMPTS; attempt++) {
    const task = await getSubtitleEraseTask(taskId)
    const url = task?.resultUrl || task?.url || task?.videoUrl || task?.video_url || task?.outputUrl || task?.output?.url
    const status = String(task?.status || '').toLowerCase()
    if (url) return url
    if (['completed', 'success', 'succeeded', 'done'].includes(status) && !url) return null
    if (['failed', 'error', 'cancelled'].includes(status)) throw new Error(task?.message || translateUi('uiMessages.m15601226b62e'))
    await new Promise(resolve => setTimeout(resolve, SUBTITLE_ERASE_POLL_INTERVAL_MS))
  }
  throw new Error(translateUi('uiMessages.mf6cf41ff9ee1'))
}

// 视频裁剪编辑器状态
const showClipEditor = ref(false)

// 关键帧编辑器状态
const showKeyframeEditor = ref(false)

// 高清处理状态（仅用于按钮禁用状态，任务由 backgroundTaskManager 管理）
const isHDProcessing = ref(false)

async function parseHDJsonResponse(response, fallbackMessage) {
  const contentType = response.headers.get('content-type') || ''
  const text = await response.text()

  if (contentType.includes('application/json')) {
    try {
      return text ? JSON.parse(text) : {}
    } catch (error) {
      console.warn('[VideoNode] 高清接口 JSON 解析失败:', error)
      throw new Error(fallbackMessage)
    }
  }

  const trimmed = text.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed)
    } catch (error) {
      console.warn('[VideoNode] 高清接口响应解析失败:', error)
    }
  }

  if (trimmed.startsWith('<')) {
    throw new Error(translateUi('uiMessages.m1d46370bb930', { value1: (response.status) }))
  }

  throw new Error(trimmed || fallbackMessage)
}

const isAudioSeparating = ref(false)

async function handleToolbarAudioSeparate() {
  if (isAudioSeparating.value) return
  isAudioSeparating.value = true
  try {
    const tab = canvasStore.getCurrentTab?.()
    const source = canvasStore.nodes.find(node => node.id === props.id)
    if (!tab?.id || !source) throw new Error(translateUi('uiMessages.m167d23b2160e'))
    const tabId = tab.id
    const position = { ...source.position }
    const width = Number(source.data?.width) || nodeWidth.value || 420
    const height = Number(source.data?.height) || nodeHeight.value || 280
    let videoUrl = props.data.output?.url || normalizedVideoUrl.value
    if (!videoUrl) throw new Error(translateUi('uiMessages.ma2cfc7387fcd'))
    if (/^(blob:|data:)/.test(videoUrl)) {
      const blob = await (await fetch(videoUrl)).blob()
      const uploaded = await uploadCanvasMedia(new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' }), 'video')
      if (!uploaded.url) throw new Error(translateUi('uiMessages.m8bc76392a011'))
      videoUrl = uploaded.url
    }
    if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
    const context = tab.workflowId ? { workflowId: tab.workflowId } : await ensureCanvasWorkflowForVideoSubmission(props.id)
    if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
    const result = await separateVideoAudio({ videoUrl })
    if (!result?.audioUrl || !result?.videoUrl) throw new Error(translateUi('uiMessages.mf3d54ede8ad6'))
    const x = position.x + width + 120
    const audio = {
      id: `audio_split_${globalThis.crypto.randomUUID()}`, type: 'audio', position: { x, y: position.y },
      data: {
        label: translateUi('uiMessages.m0560d2d23976'), title: translateUi('uiMessages.m0560d2d23976'), status: 'success', width: 420, height: 280,
        audioUrl: result.audioUrl, output: { type: 'audio', url: result.audioUrl }, duration: result.duration
      }
    }
    const video = {
      id: `video_split_${globalThis.crypto.randomUUID()}`, type: 'video', position: { x, y: position.y + 280 + 100 },
      data: {
        label: translateUi('uiMessages.m95b6c3c10d7a'), title: translateUi('uiMessages.m95b6c3c10d7a'), status: 'success', width, height,
        output: { type: 'video', url: result.videoUrl }, duration: result.duration,
        videoWidth: result.width, videoHeight: result.height
      }
    }
    await postWorkflowOps(context.workflowId, [
      { op: 'add', target: 'node', payload: audio },
      { op: 'add', target: 'node', payload: video }
    ])
    if (canvasStore.getCurrentTab?.()?.id === tabId) {
      canvasStore.closeNodeSelector()
      canvasStore.addNode(audio)
      canvasStore.addNode(video)
    }
    showToast(translateUi('uiMessages.md51f1bf38c3a'), 'success')
  } catch (error) {
    showToast(error.message || translateUi('uiMessages.m5e64cf4e5b2c'), 'error')
  } finally {
    isAudioSeparating.value = false
  }
}

const isDepthProcessing = ref(false)
const depthPriceHint = ref(translateUi('uiMessages.me7a488f4badf'))
async function refreshDepthPriceHint() {
  try {
    const response = await fetch(getApiUrl('/api/videos/depth/config'), {
      headers: { ...getTenantHeaders(), Authorization: `Bearer ${localStorage.getItem('token')}` }, signal: AbortSignal.timeout(10000)
    })
    const config = await response.json()
    if (!response.ok || !config.enabled) { depthPriceHint.value = translateUi('uiMessages.meef622b34761'); return }
    depthPriceHint.value = config.billing_mode === 'fixed'
      ? translateUi('uiMessages.md516a49b43aa', { value1: (formatPoints(config.points_cost)) })
      : translateUi('uiMessages.m87a7616e0396', { value1: (formatPoints(config.points_per_second)) })
  } catch { depthPriceHint.value = translateUi('uiMessages.mcea33acd74c9') }
}
async function handleToolbarDepth() {
  if (isDepthProcessing.value) return
  isDepthProcessing.value = true
  let context, nodeId, nodeVersion = 1
  try {
    let videoUrl = props.data.output?.url || normalizedVideoUrl.value
    if (!videoUrl) throw new Error(translateUi('uiMessages.ma2cfc7387fcd'))
    const token = localStorage.getItem('token')
    const headers = { ...getTenantHeaders(), 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    const configResponse = await fetch(getApiUrl('/api/videos/depth/config'), { headers })
    const config = await configResponse.json()
    if (!configResponse.ok || !config.enabled) throw new Error(config.message || translateUi('uiMessages.meef622b34761'))
    if (/^(blob:|data:)/.test(videoUrl)) {
      const blob = await (await fetch(videoUrl)).blob()
      const uploaded = await uploadCanvasMedia(new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' }), 'video')
      if (!uploaded.url) throw new Error(translateUi('uiMessages.m8bc76392a011'))
      videoUrl = uploaded.url
    }
    context = await ensureCanvasWorkflowForVideoSubmission(props.id)
    const source = canvasStore.nodes.find(n => n.id === props.id)
    const requestId = globalThis.crypto.randomUUID()
    nodeId = `depth_node_${globalThis.crypto.randomUUID()}`
    const node = { id: nodeId, type: 'video', position: { x: source.position.x + 500, y: source.position.y }, data: {
      label: translateUi('uiMessages.me7a488f4badf'), title: translateUi('uiMessages.me7a488f4badf'), status: 'processing', progress: translateUi('uiMessages.m5de74b62f0a5'),
      depthRequestId: requestId, depthExtracted: true, taskType: 'video', processingStartedAt: Date.now(), sourceNodeId: props.id,
      output: { type: 'video', url: '' }
    } }
    const edge = { id: `edge_${globalThis.crypto.randomUUID()}`, source: props.id, target: nodeId, sourceHandle: 'output', targetHandle: 'input' }
    const opsResult = await postWorkflowOps(context.workflowId, [{ op: 'add', target: 'node', payload: node }, { op: 'add', target: 'edge', payload: edge }])
    nodeVersion = Number(opsResult?.results?.find(item => item.target === 'node' && item.nodeId === nodeId)?.version) || 1
    canvasStore.addNode(node); canvasStore.addEdge(edge)
    canvasStore.applyWorkflowSaveVersions?.({ id: context.workflowId, node_versions: { ...(canvasStore.getCurrentTab?.()?.savedNodeVersions || {}), [nodeId]: nodeVersion } })
    const response = await fetch(getApiUrl('/api/videos/depth/tasks'), { method: 'POST', headers,
      body: JSON.stringify({ videoUrl, requestId, workflowId: context.workflowId, nodeId }) })
    const result = await response.json()
    if (!response.ok || !result.taskId) throw new Error(result.message || translateUi('uiMessages.m8e1870e1c2ed'))
    const data = { taskId: result.taskId, taskType: 'video', progress: translateUi('uiMessages.m3f943b78e243'), pointsCost: result.prepaid }
    const patched = await patchWorkflowNode(context.workflowId, nodeId, { data }, nodeVersion)
    nodeVersion = Number(patched?.version) || nodeVersion
    canvasStore.applyWorkflowSaveVersions?.({ id: context.workflowId, node_versions: { ...(canvasStore.getCurrentTab?.()?.savedNodeVersions || {}), [nodeId]: nodeVersion } })
    canvasStore.updateNodeData(nodeId, data, { silent: true })
    registerTask({ taskId: result.taskId, type: 'video', nodeId, tabId: context.currentTab.id, metadata: { sourceNodeId: props.id, workflowId: context.workflowId } })
    showToast(translateUi('uiMessages.m854c86fc9f91', { value1: (formatPoints(result.prepaid)) }), 'success')
  } catch (error) {
    if (nodeId && context) {
      const data = { status: 'error', progress: null, error: error.message }
      const errorPatch = await patchWorkflowNode(context.workflowId, nodeId, { data }, nodeVersion).catch(() => null)
      if (errorPatch?.version) {
        nodeVersion = Number(errorPatch.version) || nodeVersion
        canvasStore.applyWorkflowSaveVersions?.({ id: context.workflowId, node_versions: { ...(canvasStore.getCurrentTab?.()?.savedNodeVersions || {}), [nodeId]: nodeVersion } })
      }
      canvasStore.updateNodeData(nodeId, data, { silent: true })
    }
    showToast(error.message || translateUi('uiMessages.m4d062471e7f5'), 'error')
  } finally { isDepthProcessing.value = false }
}

// 工具栏处理函数 - 高清放大（异步任务模式）
async function handleToolbarHD() {
  console.log('[VideoNode] 工具栏：高清', props.id)
  
  const originalVideoUrl = props.data.output?.url
  if (!originalVideoUrl && !normalizedVideoUrl.value) {
    showToast(translateUi('uiMessages.ma2cfc7387fcd'), 'error')
    return
  }
  
  if (isHDProcessing.value) {
    showToast(translateUi('uiMessages.mbb1ed5e0c6fa'), 'warning')
    return
  }
  
  try {
    isHDProcessing.value = true
    const token = localStorage.getItem('token')
    
    // 获取要处理的视频 URL
    let videoUrlForHD = originalVideoUrl || normalizedVideoUrl.value
    
    // 检查是否是本地视频（blob URL 或 data URL 或相对路径）
    const isLocalVideo = videoUrlForHD.startsWith('blob:') || 
                         videoUrlForHD.startsWith('data:') ||
                         videoUrlForHD.startsWith('/api/')
    
    if (isLocalVideo) {
      showToast(translateUi('uiMessages.m5d0b1bf6d45f'), 'info')
      
      // 本地视频需要先上传到七牛云
      if (videoUrlForHD.startsWith('blob:')) {
        // 从 blob URL 获取视频并上传
        console.log('[VideoNode] 从 blob URL 获取视频数据...')
        let fileToUpload = props.data?.localFile
        
        if (!fileToUpload) {
          const response = await fetch(videoUrlForHD)
          const blob = await response.blob()
          fileToUpload = new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' })
        }
        
        const uploadResult = await uploadCanvasMedia(fileToUpload, 'video')
        if (uploadResult.status !== 'completed' || !uploadResult.url) {
          throw new Error(translateUi('uiMessages.m909a1763f7f8'))
        }
        videoUrlForHD = uploadResult.url
        console.log('[VideoNode] blob视频上传成功:', videoUrlForHD)
        
      } else {
        // 相对路径或其他本地 URL，通过 API 上传到七牛云
        let videoUrlForApi = videoUrlForHD
        if (videoUrlForHD.startsWith('/api/')) {
          videoUrlForApi = getApiUrl(videoUrlForHD)
        }
        
        const uploadResponse = await fetch(getApiUrl('/api/videos/upload-to-qiniu'), {
          method: 'POST',
          headers: {
            ...getTenantHeaders(),
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ videoUrl: videoUrlForApi })
        })
        const uploadResult = await parseHDJsonResponse(uploadResponse, translateUi('uiMessages.m8bc76392a011'))
        
        if (!uploadResponse.ok) {
          throw new Error(uploadResult.message || uploadResult.error || translateUi('uiMessages.m8bc76392a011'))
        }
        
        videoUrlForHD = uploadResult.url
        console.log('[VideoNode] 本地视频上传成功:', videoUrlForHD)
      }
    }
    
    showToast(translateUi('uiMessages.m81ef03497898'), 'info')
    
    // 提交异步任务（使用七牛云 URL）
    const response = await fetch(getApiUrl('/api/videos/hd-upscale'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({
        videoUrl: videoUrlForHD,
        nodeId: props.id
      })
    })
    
    const result = await parseHDJsonResponse(response, translateUi('uiMessages.m8c799ce57125'))
    
    if (!response.ok) {
      if (result.error === 'insufficient_points') {
        showToast(translateUi('uiMessages.mf02eb368d929'), 'error')
      } else if (result.error === 'hd_not_configured') {
        showAlert(translateUi('uiMessages.m102106862edf'), result.message || translateUi('uiMessages.med5a3d770a32'))
      } else {
        showToast(result.message || translateUi('uiMessages.m8c799ce57125'), 'error')
      }
      isHDProcessing.value = false
      return
    }
    
    const taskId = result.taskId || result.task_id || result.id
    if (!taskId) {
      throw new Error(translateUi('uiMessages.m8e6009f7da62'))
    }

    // 获取任务 ID
    console.log('[VideoNode] 高清任务已提交:', taskId)
    showToast(translateUi('uiMessages.m1334c73535ce'), 'success')
    
    // 立即恢复按钮状态（任务在后台处理）
    isHDProcessing.value = false
    
    // 立即创建一个"生成中"状态的节点
    const hdResultNodeId = createHDProcessingNode(taskId, videoUrlForHD)
    
    // 注册到后台任务管理器
    if (!hdResultNodeId) {
      throw new Error(translateUi('uiMessages.m0f3f5117f0d2'))
    }

    const currentTab = canvasStore.getCurrentTab()
    registerTask({
      taskId,
      type: 'video-hd',
      nodeId: hdResultNodeId, // 使用新创建的节点ID
      tabId: currentTab?.id,
      metadata: {
        sourceUrl: videoUrlForHD,
        sourceNodeId: props.id // 记录源节点ID
      }
    })
    
  } catch (error) {
    console.error('[VideoNode] 高清处理失败:', error)
    showToast(error.message || translateUi('uiMessages.m8c799ce57125'), 'error')
    isHDProcessing.value = false
  }
}

// 注：高清任务轮询已由 backgroundTaskManager 统一处理，不再需要 VideoNode 内部轮询

// 创建高清处理中节点（立即显示在画布上）
function createHDProcessingNode(taskId, sourceUrl = normalizedVideoUrl.value) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return null
  
  const newNodeId = `hd_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x + 380,
    y: currentNode.position.y
  }
  
  canvasStore.addNode({
    id: newNodeId,
    type: 'video',
    position: newNodePosition,
    data: {
      label: translateUi('uiMessages.m825da56855ae'),
      title: translateUi('uiMessages.m825da56855ae'),
      status: 'processing',
      progress: translateUi('uiMessages.m27f66d065ff4'),
      taskId: taskId,
      taskType: 'video-hd',
      hdUpscaled: true,
      sourceNodeId: props.id,
      sourceUrl
    }
  })
  
  // 创建从当前节点到新节点的连线
  const edgeId = `edge-${props.id}-${newNodeId}-${Date.now()}`
  canvasStore.addEdge({
    id: edgeId,
    source: props.id,
    target: newNodeId,
    sourceHandle: 'output',
    targetHandle: 'input',
    type: 'default'
  })
  
  console.log('[VideoNode] 创建高清处理中节点:', newNodeId)
  return newNodeId
}

// 创建高清结果节点（已废弃，改用 createHDProcessingNode + 后台任务管理器更新）
function createHDResultNode(outputUrl, pointsCost) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x + 380,
    y: currentNode.position.y
  }
  
  canvasStore.addNode({
    id: newNodeId,
    type: 'video',
    position: newNodePosition,
    data: {
      label: translateUi('uiMessages.m825da56855ae'),
      output: {
        url: outputUrl,
        sourceUrl: normalizedVideoUrl.value
      },
      hdUpscaled: true,
      sourceNodeId: props.id,
      pointsCost: pointsCost || 0
    }
  })
}

// 注：高清任务由 backgroundTaskManager 统一管理，组件卸载后任务继续在后台运行

const showAnalysisDialog = ref(false)
const isVideoAnalyzing = ref(false)
function handleToolbarAnalyze() {
  if (!isVideoAnalyzing.value) showAnalysisDialog.value = true
}
async function confirmVideoAnalysis(modelId) {
  if (isVideoAnalyzing.value) return
  showAnalysisDialog.value = false
  isVideoAnalyzing.value = true
  let tabId, workflowId, analysisNode, analysisEdge, persistence, accepted = false
  try {
    const tab = canvasStore.getCurrentTab?.()
    const source = canvasStore.nodes.find(node => node.id === props.id)
    if (!tab?.id || !source) throw new Error(translateUi('uiMessages.m167d23b2160e'))
    tabId = tab.id
    const requestId = crypto.randomUUID()
    analysisNode = {
      id: `analysis_${requestId}`, type: 'text-input',
      position: { x: source.position.x + (Number(source.data.width) || 420) + 120, y: source.position.y },
      data: { label: translateUi('uiMessages.mc3d51f9bfa05'), title: translateUi('uiMessages.mc3d51f9bfa05'), width: 520, height: 340, text: '', llmResponse: '', status: 'processing', processingText: translateUi('uiMessages.m7f6bc8aec3c9'), processingStartedAt: Date.now(), processingCompletedAt: null, analysisRequestId: requestId, analysisTaskId: null, sourceNodeId: props.id }
    }
    analysisEdge = { id: `analysis_edge_${requestId}`, source: props.id, target: analysisNode.id, sourceHandle: 'output', targetHandle: 'input' }
    canvasStore.closeNodeSelector()
    canvasStore.addNode(analysisNode)
    canvasStore.addEdge(analysisEdge)
    await nextTick()
    const existingWorkflowId = tab.workflowId
    const context = existingWorkflowId ? { workflowId: existingWorkflowId } : await ensureCanvasWorkflowForVideoSubmission(props.id)
    workflowId = context.workflowId
    if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
    // Persist the visible placeholder while source preparation runs, using the same IDs as the task.
    if (existingWorkflowId) persistence = postWorkflowOps(workflowId, [{ op: 'add', target: 'node', payload: analysisNode }, { op: 'add', target: 'edge', payload: analysisEdge }])
    const [loaded] = await Promise.all([getWorkflowNodesBatch(workflowId, [props.id]), persistence])
    let remote = loaded.nodes?.find(node => node.id === props.id)
    if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
    const localUrl = props.data.output?.url || normalizedVideoUrl.value
    let videoUrl = /^(blob:|data:)/.test(localUrl || '') ? localUrl : remote?.data.output?.url || remote?.data.videoUrl || remote?.data.url || localUrl
    if (!videoUrl) throw new Error(translateUi('uiMessages.m6bf531b419cc'))
    if (/^(blob:|data:)/.test(videoUrl)) {
      const blob = await (await fetch(videoUrl)).blob()
      const uploaded = await uploadCanvasMedia(new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' }), 'video')
      if (!uploaded.url) throw new Error(translateUi('uiMessages.m8bc76392a011'))
      videoUrl = uploaded.url
      if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
      remote = (await getWorkflowNodesBatch(context.workflowId, [props.id])).nodes?.find(node => node.id === props.id)
    }
    if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
    if (!remote) {
      await postWorkflowOps(context.workflowId, [{ op: 'add', target: 'node', payload: {
        ...source, data: { ...source.data, output: { ...source.data.output, type: 'video', url: videoUrl } }
      } }])
      remote = (await getWorkflowNodesBatch(context.workflowId, [props.id])).nodes?.find(node => node.id === props.id)
      if (!remote) throw new Error(translateUi('uiMessages.m15e9e9ba5a42'))
    } else if ((remote.data.output?.url || remote.data.videoUrl || remote.data.url) !== videoUrl) {
      await patchWorkflowNode(context.workflowId, props.id, {
        data: { output: { ...remote.data.output, type: 'video', url: videoUrl } }
      }, remote.version)
      remote = (await getWorkflowNodesBatch(context.workflowId, [props.id])).nodes?.find(node => node.id === props.id)
      if (!remote) throw new Error(translateUi('uiMessages.m9e0251dbbd6d'))
    }
    if (canvasStore.getCurrentTab?.()?.id !== tabId) throw new Error(translateUi('uiMessages.m6f6b5ff359e7'))
    canvasStore.applyIncrementalNode(remote)
    const applyAnalysisState = state => {
      if (state.taskId) accepted = true
      if (canvasStore.getCurrentTab?.()?.id !== tabId) return
      if (!canvasStore.nodes.some(node => node.id === state.node.id)) return
      canvasStore.applyIncrementalNode(state.node)
    }
    const result = await analyzeVideoNode({ workflowId, sourceNodeId: props.id, requestId, modelId, resultNodeId: analysisNode.id, resultEdgeId: analysisEdge.id, startedAt: analysisNode.data.processingStartedAt }, { onUpdate: applyAnalysisState })
    applyAnalysisState(result)
    window.dispatchEvent(new CustomEvent('user-info-updated'))
    showToast(translateUi('uiMessages.m1c88570bc342', { value1: (formatPoints(result.cost)) }), 'success')
  } catch (error) {
    if (analysisNode && !accepted) {
      const data = { status: 'error', processingText: null, error: error.message || translateUi('uiMessages.m66de99e87520'), processingCompletedAt: Date.now() }
      if (canvasStore.getCurrentTab?.()?.id === tabId) canvasStore.updateNodeData(analysisNode.id, data)
      await persistence?.catch(() => {})
      if (workflowId) await patchWorkflowNode(workflowId, analysisNode.id, { data }).catch(() => {})
    }
    showToast(error.message || translateUi('uiMessages.m66de99e87520'), 'error')
  }
  finally { isVideoAnalyzing.value = false }
}

function handleToolbarCreateCharacter() {
  console.log('[VideoNode] 工具栏：角色创建', props.id)
  if (!showCreateCharacterToolbarAction.value) return
  if (!normalizedVideoUrl.value) return
  showClipEditor.value = true
}

// 工具栏：关键帧
function handleToolbarKeyframe() {
  console.log('[VideoNode] 工具栏：关键帧', props.id)
  if (!normalizedVideoUrl.value) return
  showKeyframeEditor.value = true
}

// 关闭关键帧编辑器
function closeKeyframeEditor() {
  showKeyframeEditor.value = false
}

// 确认创建关键帧节点
function handleConfirmKeyframes(data) {
  console.log('[VideoNode] 创建关键帧节点:', data)
  const { keyframes } = data
  
  if (!keyframes || keyframes.length === 0) return
  
  // 获取当前节点位置
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  const baseX = currentNode.position.x + (currentNode.style?.width || 380) + 80
  const baseY = currentNode.position.y
  const nodeGap = 220 // 节点间距
  
  // 依次创建图片节点
  const newNodeIds = []
  keyframes.forEach((kf, index) => {
    const newNodeId = `keyframe-${Date.now()}-${index}`
    const newNodePosition = {
      x: baseX,
      y: baseY + index * nodeGap
    }
    
    canvasStore.addNode({
      id: newNodeId,
      type: 'image',
      position: newNodePosition,
      data: {
        get label() { return translateUi('uiMessages.m47382bac4b22', { value1: (index + 1) }) },
        get title() { return translateUi('uiMessages.m47382bac4b22', { value1: (index + 1) }) },
        time: kf.time,
        urls: [kf.image],
        output: {
          type: 'image',
          urls: [kf.image]
        }
      }
    }, true)
    
    newNodeIds.push(newNodeId)
    
    // 创建从当前视频节点到新图片节点的连线
    const edgeId = `edge-${props.id}-${newNodeId}-${Date.now()}`
    canvasStore.addEdge({
      id: edgeId,
      source: props.id,
      target: newNodeId,
      sourceHandle: 'output',
      targetHandle: 'input'
    })
  })
  
  // 关闭编辑器
  closeKeyframeEditor()
  
  console.log('[VideoNode] 创建了', newNodeIds.length, '个关键帧节点')
}

// 关闭裁剪编辑器
function closeClipEditor() {
  showClipEditor.value = false
}

// 确认创建角色
async function handleConfirmCreateCharacter(clipData) {
  console.log('[VideoNode] 确认创建角色:', clipData)
  
  // 立即关闭裁剪编辑器，返回画布
  showClipEditor.value = false
  
  // 在后台异步执行创建过程
  executeCharacterCreation(clipData)
}

// 后台执行角色创建
async function executeCharacterCreation(clipData) {
  console.log('[VideoNode] 开始后台创建角色:', clipData)
  
  try {
    const token = localStorage.getItem('token')
    
    // 1. 首先裁剪视频（获取真正裁剪后的视频文件）
    console.log('[VideoNode] 开始裁剪视频片段...')
    let clippedVideoUrl = null
    
    try {
      const clipResponse = await fetch(getApiUrl('/api/videos/clip'), {
        method: 'POST',
        headers: {
          ...getTenantHeaders(),
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          videoUrl: clipData.videoUrl,
          startTime: clipData.startTime,
          endTime: clipData.endTime
        })
      })
      
      if (clipResponse.ok) {
        const clipResult = await clipResponse.json()
        clippedVideoUrl = clipResult.url
        console.log('[VideoNode] 视频裁剪成功:', clippedVideoUrl)
      } else {
        console.warn('[VideoNode] 视频裁剪失败，使用原始视频 URL 带时间范围')
        // 裁剪失败时，回退到使用媒体片段 URL
        clippedVideoUrl = `${clipData.videoUrl}#t=${clipData.startTime},${clipData.endTime}`
      }
    } catch (clipError) {
      console.warn('[VideoNode] 视频裁剪出错，使用原始视频 URL:', clipError.message)
      clippedVideoUrl = `${clipData.videoUrl}#t=${clipData.startTime},${clipData.endTime}`
    }
    
    // 更新 clipData，使用裁剪后的视频 URL
    const updatedClipData = {
      ...clipData,
      clippedVideoUrl: clippedVideoUrl
    }
    
    // 获取用户选择的创建模式（sora 或 url）
    const createMode = clipData.createMode || 'url'
    const soraTaskId = props.data?.soraTaskId || props.data?.taskId
    let qiniuVideoUrl = null
    let useTaskId = false
    
    // 根据用户选择的创建模式决定使用哪种方式
    if (createMode === 'sora' && soraTaskId) {
      // 用户选择 Sora 模式且有任务ID
      console.log('[VideoNode] 用户选择 Sora 模式，使用任务 ID:', soraTaskId)
      useTaskId = true
      // 使用裁剪后的视频 URL
      qiniuVideoUrl = clippedVideoUrl
    } else {
      // 用户选择 URL 模式，或没有任务ID时强制使用 URL 模式
      console.log('[VideoNode] 使用 URL 模式，需要上传视频到七牛云...')
      
      // 检查是否是本地视频（通过拖放上传的 Object URL 或 base64）
      const isLocalVideo = props.data?.isLocalVideo || 
                           clipData.videoUrl.startsWith('blob:') || 
                           clipData.videoUrl.startsWith('data:')
      
      if (isLocalVideo) {
        // 本地视频需要先上传到服务器
        console.log('[VideoNode] 检测到本地视频，准备上传...')
        
        let fileToUpload = props.data?.localFile
        
        // 如果没有 localFile 但有 blob URL，需要先 fetch 获取 blob
        if (!fileToUpload && clipData.videoUrl.startsWith('blob:')) {
          console.log('[VideoNode] 从 blob URL 获取视频数据...')
          const response = await fetch(clipData.videoUrl)
          const blob = await response.blob()
          fileToUpload = new File([blob], 'video.mp4', { type: blob.type || 'video/mp4' })
        }
        
        if (!fileToUpload) {
          throw new Error(translateUi('uiMessages.m85f87538a825'))
        }
        
        const uploadResult = await uploadCanvasMedia(fileToUpload, 'video')
        if (uploadResult.status !== 'completed' || !uploadResult.url) {
          throw new Error(translateUi('uiMessages.m909a1763f7f8'))
        }
        qiniuVideoUrl = uploadResult.url
        console.log('[VideoNode] 本地视频上传成功:', qiniuVideoUrl)
      } else {
        // 远程 URL，通过 API 上传到七牛云
        let videoUrlForApi = clipData.videoUrl
        if (clipData.videoUrl.startsWith('/api/')) {
          // 相对路径，需要先获取完整 URL
          videoUrlForApi = getApiUrl(clipData.videoUrl)
        }
        
        // 上传视频到七牛云获取公开 URL
        const uploadResponse = await fetch(getApiUrl('/api/videos/upload-to-qiniu'), {
          method: 'POST',
          headers: {
            ...getTenantHeaders(),
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            videoUrl: videoUrlForApi
          })
        })
        
        if (!uploadResponse.ok) {
          const errorData = await uploadResponse.json()
          throw new Error(errorData.message || translateUi('uiMessages.m8bc76392a011'))
        }
        
        const uploadResult = await uploadResponse.json()
        qiniuVideoUrl = uploadResult.url
        console.log('[VideoNode] 视频上传成功:', qiniuVideoUrl)
      }
    }
    
    // 3. 调用角色创建 API
    console.log('[VideoNode] 调用角色创建 API...')
    
    // 获取角色名称（用户输入或默认值）
    const characterName = clipData.characterName || translateUi('uiMessages.mf56cdef56d26')
    
    // 构建请求体 - 使用角色名称作为 prompt
    const requestBody = {
      timestamps: clipData.timestamps,
      prompt: characterName
    }
    
    // 如果指定了通道类型，添加到请求体
    if (clipData.channel_type) {
      requestBody.channel_type = clipData.channel_type
      console.log('[VideoNode] 使用指定通道创建角色:', clipData.channel_type)
    }
    
    // 优先使用任务 ID，否则使用视频 URL
    if (useTaskId && soraTaskId) {
      requestBody.character = soraTaskId // 使用任务 ID 作为 character 参数
      console.log('[VideoNode] 使用 Sora 任务 ID 创建角色:', soraTaskId, '名称:', characterName)
    } else {
      requestBody.videoUrl = qiniuVideoUrl
      console.log('[VideoNode] 使用上传的视频 URL 创建角色:', qiniuVideoUrl, '名称:', characterName)
    }
    
    const createResponse = await fetch(getApiUrl('/api/sora/characters/create'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(requestBody)
    })
    
    if (!createResponse.ok) {
      const errorData = await createResponse.json()
      throw new Error(errorData.message || translateUi('uiMessages.m775c811763c4'))
    }
    
    const createResult = await createResponse.json()
    console.log('[VideoNode] 角色创建结果:', createResult)
    
    // 4. 在右侧创建新的视频节点显示裁剪片段
    const characterId = createResult.id || createResult.character_id
    // 使用裁剪后的视频 URL（如果裁剪成功），否则使用原始 URL
    const displayVideoUrl = updatedClipData.clippedVideoUrl || qiniuVideoUrl || clipData.videoUrl
    createCharacterOutputNode(characterId, displayVideoUrl, updatedClipData, createResult)
    
    // 5. 显示创建中提示
    showToast(translateUi('uiMessages.m15f35a64a892'), 'info', 5000)
    
    // 6. 延迟后开始轮询（角色训练需要时间，立即查询会失败）
    setTimeout(() => {
      pollCharacterStatus(characterId, displayVideoUrl, clipData)
    }, 8000) // 等待8秒后再开始轮询
    
  } catch (error) {
    console.error('[VideoNode] 角色创建失败:', error)
    // 显示错误 Toast 通知
    showToast(error.message || translateUi('uiMessages.m775c811763c4'), 'error', 3000)
  }
}

// 创建角色输出节点
function createCharacterOutputNode(characterId, videoUrl, clipData, apiResult) {
  const currentNode = canvasStore.nodes.find(n => n.id === props.id)
  if (!currentNode) return
  
  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  const newNodePosition = {
    x: currentNode.position.x + (props.data.width || 420) + 100,
    y: currentNode.position.y
  }
  
  // 解析裁剪时间
  const [startTime, endTime] = (clipData.timestamps || '0,3').split(',').map(Number)
  
  // 使用传入的视频 URL（已经是裁剪后的视频或带 #t= 的 URL）
  const clippedVideoUrl = clipData.clippedVideoUrl || videoUrl
  
  // 获取角色名称
  const characterName = clipData.characterName || translateUi('uiMessages.mf56cdef56d26')
  
  // 创建新的视频节点，显示裁剪后的视频片段
  // 节点标题使用角色名称
  canvasStore.addNode({
    id: newNodeId,
    type: 'video',
    position: newNodePosition,
    data: {
      label: characterName, // 使用角色名称作为标签
      title: characterName, // 使用角色名称作为标题
      status: 'success',
      output: {
        type: 'video',
        url: clippedVideoUrl // 使用裁剪后的视频 URL
      },
      characterId: characterId,
      characterName: characterName, // 保存角色名称
      characterData: apiResult,
      clipTimestamps: clipData.timestamps,
      clipStartTime: startTime,
      clipEndTime: endTime,
      originalVideoUrl: videoUrl, // 保存原始视频 URL
      isCharacterNode: true
    }
  })
  
  // 创建连接边
  canvasStore.addEdge({
    id: `edge_${props.id}_${newNodeId}`,
    source: props.id,
    target: newNodeId,
    sourceHandle: 'output',
    targetHandle: 'input'
  })
  
  console.log('[VideoNode] 创建角色输出节点:', newNodeId)
}

// 轮询查询角色状态
async function pollCharacterStatus(characterId, displayVideoUrl, clipData) {
  const token = localStorage.getItem('token')
  const maxAttempts = 90 // 最多轮询90次
  const pollInterval = 10000 // 每10秒查询一次（总共约15分钟）
  let consecutiveErrors = 0
  
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const response = await fetch(getApiUrl(`/api/sora/characters/${characterId}`), {
        method: 'GET',
        headers: {
          ...getTenantHeaders(),
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        }
      })
      
      if (!response.ok) {
        consecutiveErrors++
        // 连续3次错误才报告，避免偶发网络问题
        if (consecutiveErrors >= 3) {
          console.warn('[VideoNode] 查询角色状态连续失败', consecutiveErrors, '次')
        }
        await new Promise(resolve => setTimeout(resolve, pollInterval))
        continue
      }
      
      consecutiveErrors = 0 // 重置错误计数
      const result = await response.json()
      
      if (result.status === 'completed') {
        // 角色创建完成，添加到资产库（传递裁剪信息）
        await addCharacterToAssets(characterId, displayVideoUrl, result, clipData)
        showToast(translateUi('uiMessages.me003a24efc2f'), 'success', 3000)
        return
      } else if (result.status === 'failed') {
        // 角色创建失败，也添加到资产库（记录失败状态）
        const failReason = result.fail_reason || result.error || translateUi('canvas.unknownError')
        await addCharacterToAssets(characterId, displayVideoUrl, { ...result, fail_reason: failReason }, clipData)
        showToast(translateUi('uiMessages.mdbf58c44b9e0') + failReason, 'error', 5000)
        return
      }
      
      // 状态为 queued 或 processing，继续等待
      await new Promise(resolve => setTimeout(resolve, pollInterval))
    } catch (error) {
      console.error('[VideoNode] 轮询出错:', error.message)
      consecutiveErrors++
      await new Promise(resolve => setTimeout(resolve, pollInterval))
    }
  }
  
  // 超时 - 但角色可能仍在创建中
  showToast(translateUi('uiMessages.m630a1dc71b03'), 'warning', 3000)
}

// 添加角色到资产库
async function addCharacterToAssets(characterId, videoUrl, apiResult, clipData) {
  try {
    const token = localStorage.getItem('token')
    
    // 角色名称：优先使用用户输入的名称，其次使用 API 返回的 name
    const characterName = clipData?.characterName || apiResult.name || translateUi('uiMessages.mf56cdef56d26')
    // 角色 ID (username)：优先使用 API 返回的 username，其次使用 characterId
    const characterUsername = apiResult.username || characterId
    const avatarUrl = apiResult.avatar_url || videoUrl
    
    console.log('[VideoNode] 保存角色到资产库:', {
      characterName,
      characterUsername,
      apiResultName: apiResult.name,
      apiResultUsername: apiResult.username
    })
    
    // 解析裁剪时间信息
    const [clipStartTime, clipEndTime] = (clipData?.timestamps || '0,3').split(',').map(Number)
    // 使用已经裁剪好的视频 URL（如果存在）
    const clippedVideoUrl = clipData?.clippedVideoUrl || `${videoUrl}#t=${clipStartTime},${clipEndTime}`
    
    const response = await fetch(getApiUrl('/api/canvas/assets'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({
        type: 'sora-character',
        name: characterName, // 角色名称（可编辑）
        url: clippedVideoUrl, // 使用裁剪后的视频 URL
        thumbnail_url: avatarUrl, // 缩略图使用 avatar
        metadata: {
          characterId: characterId, // 角色ID（不可编辑）
          name: characterName, // 角色名称（可编辑）
          username: characterUsername, // 角色ID/用户名（不可编辑）
          avatar_url: avatarUrl,
          video_url: apiResult.video_url || videoUrl,
          clipped_video_url: clippedVideoUrl, // 裁剪后的视频 URL
          original_video_url: videoUrl, // 原始视频 URL
          clip_start_time: clipStartTime, // 裁剪起始时间
          clip_end_time: clipEndTime, // 裁剪结束时间
          clip_timestamps: clipData?.timestamps, // 裁剪时间戳
          cameo_id: apiResult.cameo_id || null,
          sora_character_id: apiResult.sora_character_id || null,
          model: apiResult.model || 'character-training',
          status: apiResult.status || 'completed',
          fail_reason: apiResult.fail_reason || null, // 失败原因
          instruction_set_hint: apiResult.instruction_set_hint || '',
          created_at: apiResult.created_at || Date.now(),
          completed_at: apiResult.completed_at || Date.now()
        }
      })
    })
    
    if (response.ok) {
      console.log('[VideoNode] 角色已添加到资产库:', { 
        characterName, 
        characterUsername, 
        avatarUrl,
        clippedVideoUrl,
        clipStartTime,
        clipEndTime
      })
      // 通知资产面板刷新
      window.dispatchEvent(new CustomEvent('assets-updated'))
    }
  } catch (error) {
    console.error('[VideoNode] 添加资产失败:', error)
  }
}

// 统一使用 smartDownload，优先直连 CDN，失败时回退代理
async function handleToolbarDownload() {
  // 使用原始 URL（可能是七牛云地址），而不是 normalizedVideoUrl（可能被转换为相对路径）
  let videoUrl = props.data.output?.url
  if (!videoUrl) return
  
  const filename = getCanvasNodeDownloadName({ type: 'video', data: props.data }, 'mp4')
  
  console.log('[VideoNode] 开始下载:', { url: videoUrl.substring(0, 60), filename })
  
  try {
    await smartDownload(videoUrl, filename)
    console.log('[VideoNode] 下载原视频成功:', filename)
  } catch (error) {
    console.error('[VideoNode] 下载失败:', error)
  }
}

function handleToolbarPreview() {
  if (!normalizedVideoUrl.value) return
  openFullscreenPreview()
}

function toggleFullscreenPlayback() {
  const video = fullscreenVideoRef.value
  if (!video) return
  if (video.paused || video.ended) video.play().catch(() => {})
  else video.pause()
}
</script>

<template>
  <div ref="videoNodeRootRef" :class="nodeClass" @contextmenu="handleContextMenu">
    <BreakdownReferenceDetails v-if="data.breakdown" :reference="data.breakdown" />
    <!-- 视频工具栏（选中且有视频时显示）- 与 ImageNode 保持一致 -->
    <Teleport to="body">
      <VideoSegmentClipBar
        v-if="showSegmentClip"
        :anchor-element="videoOutputWrapperRef"
        :video-element="videoPlayerRef"
        :video-url="normalizedVideoUrl"
        :poster-url="videoPosterUrl"
        :busy="segmentClipSubmitting"
        @cancel="closeSegmentClip"
        @confirm="confirmSegmentClip"
      />
    </Teleport>
    <div v-show="showToolbar && !showSegmentClip && !showFrameCrop" class="video-toolbar nodrag nopan nowheel" @pointerdown.stop @mousedown.stop>
      <SeedanceReviewButton :node-id="id" :data="data" asset-type="Video" />
      <VideoUpscaleButton :node-id="id" :video-url="data.output?.url || normalizedVideoUrl" :ensure-workflow="ensureCanvasWorkflowForVideoSubmission" @legacy="handleToolbarHD" v-slot="{ open, busy }">
      <button 
        class="toolbar-btn" 
        :class="{ 'processing': isHDProcessing }"
        :title="translateUi('uiMessages.m825da56855ae')"
        @mousedown.stop.prevent
        @click.stop.prevent="open"
        :disabled="isHDProcessing || busy"
      >
        <svg v-if="!isHDProcessing" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="3" y="3" width="18" height="18" rx="2" stroke-linecap="round" stroke-linejoin="round"/>
          <text x="12" y="15" text-anchor="middle" font-size="8" font-weight="bold" fill="currentColor" stroke="none">HD</text>
        </svg>
        <svg v-else class="animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
          <path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
        </svg>
        <span>{{ isHDProcessing ? translateUi('common.processing') : translateUi('videoGen.hd') }}</span>
      </button>
      </VideoUpscaleButton>
      <button class="toolbar-btn" :title="depthPriceHint" :disabled="isDepthProcessing" @mouseenter="refreshDepthPriceHint" @focus="refreshDepthPriceHint" @mousedown.stop.prevent="handleToolbarDepth" @click.stop.prevent>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 3L2 8l10 5 10-5-10-5zM2 12l10 5 10-5M2 16l10 5 10-5" /></svg>
        <span>{{ isDepthProcessing ? translateUi('uiMessages.m2fb1db2875cb') : translateUi('uiMessages.mb82a2aca43d5') }}</span>
      </button>
      <button class="toolbar-btn" :title="translateUi('uiMessages.mfbff7b5046d9')" :disabled="isVideoAnalyzing" :aria-busy="isVideoAnalyzing" @mousedown.stop.prevent @click.stop.prevent="handleToolbarAnalyze">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="3" y="3" width="7" height="7" rx="1" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="14" y="3" width="7" height="7" rx="1" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="3" y="14" width="7" height="7" rx="1" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="14" y="14" width="7" height="7" rx="1" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>{{ isVideoAnalyzing ? translateUi('uiMessages.m49972f2c9ee3') : translateUi('uiMessages.mfbff7b5046d9') }}</span>
      </button>
      <button v-if="showCreateCharacterToolbarAction" class="toolbar-btn" :title="translateUi('uiMessages.me8f3c544759a')" @mousedown.stop.prevent="handleToolbarCreateCharacter" @click.stop.prevent>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="8" r="4" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M6 21v-2a4 4 0 014-4h4a4 4 0 014 4v2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M16 3l2 2-2 2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>{{ translateUi('uiMessages.me8f3c544759a') }}</span>
      </button>
      <button class="toolbar-btn" :title="translateUi('uiMessages.m9269c5ff2cc0')" :disabled="isAudioSeparating" :aria-busy="isAudioSeparating" @mousedown.stop.prevent @click.stop.prevent="handleToolbarAudioSeparate">
        <svg v-if="!isAudioSeparating" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M9 18V5l12-2v13M9 9l12-2" stroke-linecap="round" stroke-linejoin="round"/>
          <ellipse cx="6" cy="18" rx="3" ry="3"/><ellipse cx="18" cy="16" rx="3" ry="3"/>
        </svg>
        <svg v-else class="animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" stroke-linecap="round"/>
        </svg>
        <span>{{ isAudioSeparating ? translateUi('uiMessages.mdf51abb9f5ee') : translateUi('uiMessages.m9269c5ff2cc0') }}</span>
      </button>
      <button class="toolbar-btn" :title="translateUi('uiMessages.m178fd037ae24')" @mousedown.stop.prevent="handleToolbarKeyframe" @click.stop.prevent>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="2" y="6" width="20" height="12" rx="2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M12 6v12" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M7 9v6" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M17 9v6" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="12" cy="12" r="2" fill="currentColor"/>
        </svg>
        <span>{{ translateUi('uiMessages.m178fd037ae24') }}</span>
      </button>
      <button class="toolbar-btn" :title="translateUi('uiMessages.m33a2543df255')" @mousedown.stop.prevent="openSegmentClip" @click.stop.prevent>
        <Scissors :size="16" />
        <span>{{ translateUi('uiMessages.m33a2543df255') }}</span>
      </button>
      <button class="toolbar-btn" :title="translateUi('uiMessages.m5c3382d8f846')" :disabled="frameCropSubmitting" @mousedown.stop.prevent="openFrameCrop" @click.stop.prevent>
        <Crop :size="16" />
        <span>{{ translateUi('uiMessages.m5c3382d8f846') }}</span>
      </button>
      <button class="toolbar-btn" :title="translateUi('uiMessages.m6d997bfb2e1d')" @mousedown.stop.prevent="openVideoToolModal('edit')" @click.stop.prevent>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="6" cy="6" r="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="6" cy="18" r="2.5" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M8 7.5l11 8" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M8 16.5l11-8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>{{ translateUi('uiMessages.m6d997bfb2e1d') }}</span>
      </button>
      <button v-if="showSubtitleEraseToolbarAction" class="toolbar-btn" :title="translateUi('user.ledgerType.subtitle_erase')" @mousedown.stop.prevent="openVideoToolModal('subtitle')" @click.stop.prevent>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="3" y="5" width="18" height="14" rx="2" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M7 15h4" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M13 15h4" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M15 9l4 4" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M19 9l-4 4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>{{ translateUi('user.ledgerType.subtitle_erase') }}</span>
      </button>
      <div class="toolbar-divider"></div>
      <button class="toolbar-btn icon-only" :title="translateUi('common.download')" @mousedown.stop.prevent @click.stop.prevent="handleToolbarDownload">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <button class="toolbar-btn icon-only" :title="translateUi('canvas.contextMenu.fullscreenPreview')" @mousedown.stop.prevent="handleToolbarPreview" @click.stop.prevent>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5v-4m0 4h-4m4 0l-5-5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
    </div>
    
    <!-- 节点标签（右侧显示原始分辨率） -->
    <div class="node-label-row">
    <div 
      v-if="!isEditingLabel" 
      class="node-label"
      @dblclick="handleLabelDoubleClick"
      :title="'双击重命名'"
    >
      {{ localLabel }}
    </div>
    <input
      v-else
      ref="labelInputRef"
      v-model="localLabel"
      type="text"
      class="node-label-input"
      @blur="saveLabelEdit"
      @keydown="handleLabelKeyDown"
      @click.stop
      @mousedown.stop
    />
    <span v-if="mediaResolutionText" class="node-resolution" :title="mediaResolutionText">{{ mediaResolutionText }}</span>
    </div>
    
    <!-- 节点主体 -->
    <div class="node-wrapper">
      <!-- 左侧输入端口 -->
      <Handle
        type="target"
        :position="Position.Left"
        id="input"
        class="node-handle node-handle-hidden"
        :style="{ position: 'absolute', left: '-34px', top: '50%', transform: 'translateY(-50%)' }"
      />

      <!-- 左侧添加按钮 -->
      <button 
        ref="addLeftBtnRef"
        class="node-add-btn node-add-btn-left nodrag"
        @mousedown.stop="handleAddLeftMouseDown"
        :title="translateUi('uiMessages.mbc42ca6eac63')"
        @click="handleAddLeftClick"
      >
        +
      </button>
      
      <!-- 节点卡片 -->
      <div 
        class="node-card" 
        :class="{ 
          'is-processing': data.status === 'processing',
          'is-stacked': data.isStackedNode
        }"
        :style="contentStyle"
      >
        <!-- 彗星环绕发光特效（生成中显示） -->
        <svg v-if="data.status === 'processing' && canvasStore.performanceMode === 'full'" class="comet-border" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <!-- 彗星渐变 -->
            <linearGradient id="comet-gradient-video" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="transparent" />
              <stop offset="70%" stop-color="rgba(74, 222, 128, 0.3)" />
              <stop offset="90%" stop-color="rgba(74, 222, 128, 0.8)" />
              <stop offset="100%" stop-color="#4ade80" />
            </linearGradient>
            <!-- 发光滤镜 -->
            <filter id="comet-glow-video" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <!-- 底层发光边框 -->
          <rect 
            x="1" y="1" width="98" height="98" rx="8" ry="8"
            fill="none" 
            stroke="rgba(74, 222, 128, 0.15)" 
            stroke-width="1"
          />
          <!-- 彗星轨迹 -->
          <rect 
            class="comet-path"
            x="1" y="1" width="98" height="98" rx="8" ry="8"
            fill="none" 
            stroke="url(#comet-gradient-video)" 
            stroke-width="2"
            filter="url(#comet-glow-video)"
          />
        </svg>
        
        <!-- 视频输出预览（无边框设计，悬停自动播放） -->
        <div
          v-if="shouldRenderVideoOutput && isNodeVisible"
          ref="videoOutputWrapperRef"
          class="video-output-wrapper"
          :style="videoWrapperStyle"
          @mouseenter="isVideoHovered = true; if (!showFrameCrop && !showSegmentClip) activateVideoPreview()"
          @canvas-directory-play="activateVideoPreview({ force: true })"
          @mouseleave="isVideoHovered = false; if (!showFrameCrop) handleVideoMouseLeave()"
          @click="handleVideoWrapperClick"
          @wheel="handleVideoVolumeWheel"
        >
          <img
            v-if="videoPosterUrl && !videoPosterFailed"
            :src="videoPosterUrl"
            class="video-poster-output"
            :alt="translateUi('uiMessages.mcd088db2247a')"
            loading="eager"
            decoding="async"
            @load="handleVideoPosterLoad"
            @error="handleVideoPosterError"
          />
          <video 
            v-if="shouldMountVideoElement && isNodeVisible"
            ref="videoPlayerRef"
            :src="normalizedVideoUrl" v-stream-video="normalizedVideoUrl"
            :preload="videoPreloadMode"
            :muted="isVideoMuted"
            :loop="!data?.isCharacterNode"
            class="video-player-output"
            playsinline
            webkit-playsinline
            x5-video-player-type="h5"
            x5-playsinline
            @loadedmetadata="handleVideoLoaded"
            @canplay="handleVideoCanPlay"
            @timeupdate="handleVideoTimeUpdate"
            @volumechange="handleVideoVolumeChange"
            @error="handleVideoError"
          ></video>
          <VideoFrameCropOverlay
            v-if="showFrameCrop"
            :video-element="videoPlayerRef"
            :busy="frameCropSubmitting"
            :aspect-ratio="frameCropAspectRatio"
            @change="frameCropSelection = $event"
            @cancel="closeFrameCrop"
            @confirm="confirmFrameCrop"
          />
          <VideoPlaybackControls
            v-if="videoPlayerRef && !showFrameCrop"
            :video-element="videoPlayerRef"
            :keyboard-active="isVideoHovered && !showSegmentClip && !isFullscreenPreview && !showVideoToolModal && !showClipEditor && !showKeyframeEditor && !showVideoReplacementPicker"
            :allow-capture="!data.readonly"
            :capture-busy="frameCaptureBusy"
            @capture="handleCaptureVideoFrame"
          />
          <button
            v-if="currentSeedanceDraftTaskId && !data.readonly"
            class="seedance-draft-final-button nodrag nopan"
            :disabled="generatingSeedanceFinal || !seedanceDraftQuote"
            :title="seedanceDraftQuoteError || translateUi('uiMessages.m1ae306ca7ac0')"
            @pointerdown.stop
            @click.stop="handleSeedanceDraftFinal"
          >
            {{ generatingSeedanceFinal ? translateUi('uiMessages.m18931020ad52') : translateUi('uiMessages.m5551f8aecc6a') }}
            <span v-if="seedanceDraftQuote">⚡ {{ seedanceDraftQuote.points_cost }}</span>
            <span v-else>{{ seedanceDraftQuoteError ? translateUi('uiMessages.mf36cac96220b') : translateUi('uiMessages.m13ef46e2b1ea') }}</span>
          </button>
          <!-- 播放指示器已移除：首帧不显示播放按钮 -->
          <div v-if="!showFrameCrop" class="video-overlay-actions">
            <button class="overlay-action-btn" @click.stop="openFullscreenPreview" :title="translateUi('canvas.contextMenu.fullscreenPreview')">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
              </svg>
            </button>
            <div v-if="!data.readonly" class="video-replace-anchor nodrag nopan" @mousedown.stop @focusout="handleVideoReplaceMenuFocusout" @keydown.esc.stop.prevent="showVideoReplaceMenu = false">
              <button type="button" class="overlay-action-btn" :title="translateUi('uiMessages.m1ac0acab457b')" :aria-label="translateUi('uiMessages.m1ac0acab457b')" :aria-expanded="showVideoReplaceMenu" :disabled="videoReplacementBusy || isGenerating || data.status === 'processing'" @click.stop="showVideoReplaceMenu = !showVideoReplaceMenu">
                <ArrowLeftRight :size="16" />
              </button>
              <div v-if="showVideoReplaceMenu" class="video-replace-menu" role="menu" @click.stop>
                <button type="button" role="menuitem" @click.stop="showVideoReplaceMenu = false; replacementVideoInputRef?.click()"><Upload :size="16" />{{ translateUi('uiMessages.m02413a69d5ca') }}</button>
                <button type="button" role="menuitem" @click.stop="showVideoReplaceMenu = false; showVideoReplacementPicker = true"><Library :size="16" />{{ translateUi('uiMessages.m1ec8b306f4c8') }}</button>
              </div>
            </div>
          </div>
        </div>

        <div v-else-if="hasOutput && props.data?.readonly" class="video-output-wrapper" :style="videoWrapperStyle">
          <div class="flex h-full w-full items-center justify-center bg-black/40 text-xs text-white/60">
            {{ translateUi('uiMessages.m83403f0b2c66') }}
          </div>
        </div>

        <!-- 主内容区域（非输出状态） -->
        <div v-else class="node-content">
          <!-- 加载中状态 -->
          <div v-if="data.status === 'processing'" class="preview-loading">
            <div class="loading-spinner"></div>
            <span class="loading-title">{{ data.depthExtracted ? translateUi('uiMessages.m3f943b78e243') : data.taskType === 'video-hd' ? translateUi('uiMessages.m27f66d065ff4') : translateUi('uiMessages.m4d608da5021e') }}</span>
            <!-- 生成中即显示请求比例（AI 助手/手动生图提交的参数），全部生成完成后结果按实际比例展示 -->
            <span v-if="processingAspectRatio" class="loading-aspect-ratio">{{ processingAspectRatio }}</span>
            <span v-if="data.taskType !== 'video-hd'" class="progress-text">{{ processingProgressText(data) }}</span>
            <span class="loading-hint">
              {{ data.taskType === 'video-hd' ? translateUi('uiMessages.mdbb3d607379c') : translateUi('uiMessages.m62b91048673b') }}
            </span>
            <span v-if="showProcessingTimeoutHint(data)" class="loading-timeout-hint">
              {{ translateUi('uiMessages.m8f3563f204fe') }}
            </span>
            <!-- 卡住时显示手动获取按钮：普通任务进度100%卡住时显示，高清任务不显示（由后台任务管理器自动轮询） -->
            <button v-if="data.taskType !== 'video-hd' && progressPercent >= 100 && (data.taskId || data.soraTaskId)" class="retry-fetch-btn" @click.stop="handleManualRetryFetch">{{ translateUi('uiMessages.mbfe69c13a97f') }}</button>
          </div>
          
          <!-- 错误状态 -->
          <div v-else-if="data.status === 'error'" class="preview-error" :class="{ 'content-safety': isContentSafetyError(data.error || errorMessage), 'timeout-error': isTimeoutError(data.error || errorMessage), 'duration-error': getDisplayErrorMessage(data.error || errorMessage).includes('时长超限') }">
            <div class="error-icon">{{ isContentSafetyError(data.error || errorMessage) ? '🛡️' : isTimeoutError(data.error || errorMessage) ? '⏱️' : getDisplayErrorMessage(data.error || errorMessage).includes('时长超限') ? '✂️' : '⚠️' }}</div>
            <div class="error-text">{{ getDisplayErrorMessage(data.error || errorMessage) }}</div>
            <div v-if="getErrorHint(data.error || errorMessage)" class="error-hint">{{ getErrorHint(data.error || errorMessage) }}</div>
            <div class="error-actions">
              <button v-if="data._failedTaskId || data.taskId || data.soraTaskId" class="retry-btn" @click.stop="handleManualRetryFetch">{{ translateUi('uiMessages.m1d2a90550a9d') }}</button>
            </div>
          </div>
          
          <!-- 有上游连接时 - 显示"已连接"等待状态 -->
          <div v-else-if="hasUpstream" class="ready-state">
            <div class="ready-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="2" y="6" width="14" height="12" rx="2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M16 10.5L21 7.5V16.5L16 13.5V10.5Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                <circle cx="6" cy="10" r="0.5" fill="currentColor"/>
              </svg>
            </div>
            <div class="ready-text">
              <template v-if="inheritedPrompt">
                <span class="prompt-preview">{{ inheritedPrompt.slice(0, 50) }}{{ inheritedPrompt.length > 50 ? '...' : '' }}</span>
              </template>
              <template v-else-if="hasReferenceVideos && referenceImages.length > 0">
                {{ translateUi('uiMessages.m00333d38f0a2') }}
              </template>
              <template v-else-if="hasReferenceVideos">
                {{ translateUi('uiMessages.m982798c61148') }}
              </template>
              <template v-else-if="referenceImages.length > 0">
                {{ translateUi('uiMessages.m56fa8741b0b2') }}
              </template>
              <template v-else>
                {{ translateUi('uiMessages.mbf7cffcbc40d') }}
              </template>
            </div>
            <div class="ready-hint">{{ translateUi('uiMessages.m6272949db761') }}</div>
          </div>
          
          <!-- 空状态 - 快捷操作 -->
          <div v-else class="empty-state node-quick-start">
            <div class="quick-start-heading">{{ t('canvas.textNode.try') }}</div>
            <button
              v-for="action in quickActions"
              type="button"
              :key="action.labelKey"
              class="quick-action nodrag nopan"
              @pointerdown.stop
              @touchstart.stop
              @touchmove.stop
              @keydown.stop
              @dblclick.stop
              @click.stop="action.action"
            >
              <span class="quick-start-icon"><component :is="action.icon" aria-hidden="true" /></span>
              <span class="quick-start-label">{{ t(action.labelKey) }}</span>
              <ChevronRight class="quick-start-arrow" aria-hidden="true" />
            </button>
          </div>
        </div>
        
        <!-- Resize Handles -->
        <div 
          class="resize-handle resize-handle-right"
          @mousedown="handleResizeStart('right', $event)"
        ></div>
        <div 
          class="resize-handle resize-handle-bottom"
          @mousedown="handleResizeStart('bottom', $event)"
        ></div>
        <div 
          class="resize-handle resize-handle-corner"
          @mousedown="handleResizeStart('corner', $event)"
        ></div>
      </div>

      <div v-if="showFrameCrop" class="frame-crop-controls nodrag nopan" @pointerdown.stop @mousedown.stop @click.stop @wheel.stop>
        <button type="button" class="frame-crop-cancel" :title="translateUi('uiMessages.mc292c2d938f6')" :aria-label="translateUi('uiMessages.mc292c2d938f6')" :disabled="frameCropSubmitting" @click="closeFrameCrop"><X :size="18" /></button>
        <div class="frame-crop-ratio-selector">
          <button type="button" class="frame-crop-ratio-trigger" :aria-expanded="frameCropRatioMenuOpen" aria-haspopup="menu" :title="translateUi('uiMessages.m6c6353a345da')" @click.stop="toggleFrameCropRatioMenu">
            <span class="frame-crop-ratio-icon" :class="`ratio-icon-${frameCropAspectRatio ? frameCropAspectRatio.replace(':', '-') : 'default'}`" aria-hidden="true"></span>
            <span class="frame-crop-ratio-value">{{ frameCropAspectRatio || translateUi('directorStudio.inspector.aspect') }}</span>
            <span class="frame-crop-ratio-arrow" :class="{ 'arrow-up': frameCropRatioMenuOpen }" aria-hidden="true">⌃</span>
          </button>
          <Transition name="dropdown-fade">
            <div v-if="frameCropRatioMenuOpen" class="frame-crop-ratio-menu" :class="{ 'dropdown-up': frameCropRatioDirection === 'up' }" role="menu" @click.stop @wheel.stop>
              <div class="frame-crop-ratio-title">{{ translateUi('directorStudio.inspector.aspect') }}</div>
              <button
                v-for="option in frameCropRatioOptions"
                :key="option.value"
                type="button"
                class="frame-crop-ratio-option"
                :class="{ active: frameCropAspectRatio === option.value }"
                role="menuitem"
                @click.stop="selectFrameCropAspectRatio(option.value)"
              >
                <span class="frame-crop-ratio-option-icon" :class="`ratio-icon-${option.value.replace(':', '-')}`" aria-hidden="true"></span>
                <span>{{ option.label }}</span>
              </button>
            </div>
          </Transition>
        </div>
        <span class="frame-crop-size">{{ frameCropSelection ? `${frameCropSelection.width} × ${frameCropSelection.height}` : translateUi('uiMessages.m77e8d12080b6') }}</span>
        <button type="button" class="frame-crop-confirm" :title="translateUi('uiMessages.m92aac30ee81e')" :aria-label="translateUi('uiMessages.m92aac30ee81e')" :disabled="!frameCropSelection || frameCropSubmitting" @click="confirmFrameCrop"><Loader2 v-if="frameCropSubmitting" :size="18" class="animate-spin" /><ArrowUp v-else :size="18" /></button>
      </div>
      
      <!-- 右侧输出端口 -->
      <Handle
        type="source"
        :position="Position.Right"
        id="output"
        class="node-handle node-handle-hidden"
        :style="{ position: 'absolute', right: '-34px', top: '50%', transform: 'translateY(-50%)' }"
      />

      <!-- 右侧添加按钮 - 单击打开选择器，长按/拖拽连线 -->
      <button 
        ref="addRightBtnRef"
        class="node-add-btn node-add-btn-right nodrag"
        :title="translateUi('canvas.imageNode.clickAddLongDrag')"
        @mousedown="handleAddRightMouseDown"
      >
        +
      </button>
    </div>
    
    <input
      ref="sourceVideoInputRef"
      type="file"
      accept="video/*"
      class="hidden-file-input"
      @change="handleSourceVideoChange"
    />
    <input
      ref="replacementVideoInputRef"
      type="file"
      accept="video/*"
      class="hidden-file-input"
      @change="handleReplacementVideoFile"
    />
    <VideoReplacementPicker
      v-if="showVideoReplacementPicker"
      :space-params="videoReplacementSpaceParams"
      :busy="videoReplacementBusy"
      @close="showVideoReplacementPicker = false"
      @select="replaceVideoOutput"
    />

    <!-- 隐藏的文件上传 input（支持多选，支持图片、视频和音频） -->
    <input 
      ref="frameInputRef"
      type="file" 
      accept="image/*,video/*,audio/*"
      multiple
      class="hidden-file-input"
      @change="handleFrameFileChange"
    />
    
    <!-- 全屏预览模态框 -->
    <Teleport to="body">
      <div v-if="isFullscreenPreview" class="fullscreen-preview-overlay">
        <div class="fullscreen-preview-header">
          <span>{{ data.title || data.label || translateUi('canvas.nodes.video') }}</span>
          <button class="fullscreen-close-btn" :aria-label="translateUi('uiMessages.m1eb05d311508')" :title="translateUi('uiMessages.m240d2127ad8d')" @click="closeFullscreenPreview">
            <X :size="20" />
          </button>
        </div>
        <div class="fullscreen-preview-container">
          <video 
            ref="fullscreenVideoRef"
            :src="normalizedVideoUrl" v-stream-video="normalizedVideoUrl"
            autoplay
            preload="metadata"
            playsinline
            webkit-playsinline
            class="fullscreen-video"
            @click="toggleFullscreenPlayback"
          ></video>
          <VideoPlaybackControls
            v-if="fullscreenVideoRef"
            :video-element="fullscreenVideoRef"
            :keyboard-active="true"
            fullscreen
            @close="closeFullscreenPreview"
          />
        </div>
      </div>
    </Teleport>
    
    <!-- 视频裁剪编辑器（角色创建） -->
    <VideoClipEditor
      v-if="showClipEditor"
      :video-url="normalizedVideoUrl"
      :node-id="id"
      :sora-task-id="props.data?.soraTaskId || props.data?.taskId || ''"
      @close="closeClipEditor"
      @confirm="handleConfirmCreateCharacter"
    />
    
    <!-- 关键帧编辑器 -->
    <KeyframeEditor
      v-if="showKeyframeEditor"
      :video-url="normalizedVideoUrl"
      :node-id="id"
      @close="closeKeyframeEditor"
      @confirm="handleConfirmKeyframes"
    />

    <FullVideoEditor
      v-if="showVideoToolModal && videoToolInitialMode === 'edit'"
      :node-id="id"
      :initial-source="videoToolInitialSource"
      :load-draft="loadVideoEditDraft"
      :save-draft="saveVideoEditDraft"
      @close="showVideoToolModal = false"
    />
    <VideoToolModal
      v-if="showVideoToolModal && videoToolInitialMode !== 'edit'"
      :initial-mode="videoToolInitialMode"
      :initial-source="videoToolInitialSource"
      :canvas-videos="canvasVideoToolSources"
      :load-draft="loadVideoEditDraft"
      :save-draft="saveVideoEditDraft"
      :export-clip-to-canvas="exportEditedClipToCanvas"
      @completed="handleVideoToolCompleted"
      @export-started="handleVideoToolExportStarted"
      @close="showVideoToolModal = false"
      @cancel="showVideoToolModal = false"
    />
    
    <!-- 底部配置面板（选中时显示） -->
    <Teleport to="body" :disabled="!isConfigPanelExpanded">
    <div
      v-if="isSoloSelected"
      v-show="!showFrameCrop && !showSegmentClip"
      ref="configPanelRef"
      class="config-panel"
      :class="{
        'config-panel-readonly': props.data?.readonly,
        'config-panel-expanded': isConfigPanelExpanded,
        'canvas-fixed-prompt-panel': isPromptInputFixedScale && !isConfigPanelExpanded
      }"
      :style="[{ '--config-panel-scale': configPanelScale }, promptInputFixedScaleStyle]"
      @mousedown.stop
      @wheel="handleConfigPanelWheel($event, isConfigPanelExpanded)"
    >
      <button
        class="config-expand-btn"
        type="button"
        :title="isConfigPanelExpanded ? translateUi('uiMessages.m49a90c53c3d5') : translateUi('uiMessages.mbe61c8937aa2')"
        :aria-label="isConfigPanelExpanded ? translateUi('uiMessages.m49a90c53c3d5') : translateUi('uiMessages.mbe61c8937aa2')"
        @click.stop="toggleConfigPanelExpanded"
      >
        <svg v-if="!isConfigPanelExpanded" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M15 3h6v6" />
          <path d="M21 3l-7 7" />
          <path d="M9 21H3v-6" />
          <path d="M3 21l7-7" />
        </svg>
        <svg v-else width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 14h6v6" />
          <path d="M10 14l-7 7" />
          <path d="M20 10h-6V4" />
          <path d="M14 10l7-7" />
        </svg>
      </button>
      <!-- 参考图片预览（支持拖拽上传） -->
      <div
        v-if="!isWan3AttachmentMode"
        class="panel-frames"
        :class="{ 'drag-over': isDragOver }"
        @mousedown.stop
        @dragenter="handleFrameDragEnter"
        @dragover="handleFrameDragOver"
        @dragleave="handleFrameDragLeave"
        @drop="handleFrameDrop"
      >
        <div class="panel-frames-header">
          <button type="button" class="panel-frames-label" :title="translateUi('uiMessages.m2053725df835')" @click.stop="openReferencePicker(id)">{{ translateUi('uiMessages.md329f1d67585') }}</button>
          <span class="panel-frames-hint">{{ translateUi('uiMessages.m05344bf94bf6', { value1: (hasReferenceAudios ? translateUi('uiMessages.mf791f0067d45') : hasReferenceVideos ? translateUi('uiMessages.m146d993274a9') : translateUi('canvas.templates.nodeTitle.referenceImage')) }) }}</span>
        </div>
        <div class="panel-frames-list">
          <!-- 参考视频（来自上游视频节点）- 点击插入 @视频 标记 -->
          <div 
            v-for="(video, index) in referenceVideos"
            :key="'video-' + index"
            class="panel-frame-item panel-frame-video"
            :class="{ 
              'panel-frame-clickable': supportsMediaTags,
              'drag-over': dragSortType === 'video' && dragOverIndex === index,
              'dragging': dragSortType === 'video' && dragSortIndex === index
            }"
            draggable="true"
            :title="supportsMediaTags ? translateUi('uiMessages.m1308d5c1eec5', { value1: (index + 1) }) : ''"
            @mousedown="handleVideoMouseDown"
            @click="supportsMediaTags && insertMediaTag({ type: 'video', index: index + 1, label: `视频${index + 1}` })"
            @dragstart="handleVideoDragStart($event, index)"
            @dragover="handleVideoDragOver($event, index)"
            @dragleave="handleVideoDragLeave"
            @drop="handleVideoDrop($event, index)"
            @dragend="handleVideoDragEnd"
            @mouseenter="onVideoHoverStart(video, $event)"
            @mouseleave="onHoverEnd"
          >
            <img
              v-if="shouldShowReferenceVideoImage(video)"
              :src="getReferenceVideoPreviewSrc(video)"
              class="video-thumb"
              :alt="translateUi('uiMessages.m78361d0df713')"
              loading="lazy"
              decoding="async"
              @error="handleReferenceVideoPreviewError(video)"
            />
            <video
              v-else
              :src="toSameOriginUrl(video)"
              class="video-thumb"
              muted
              preload="metadata"
              @loadeddata="$event.target.currentTime = 0.1"
            ></video>
            <span class="panel-frame-label">{{ index + 1 }}</span>
            <span class="panel-frame-play-icon">▶</span>
            <span v-if="supportsMediaTags" class="panel-frame-tag-badge">{{ translateUi('uiMessages.m174e46585c47', { value1: (index + 1) }) }}</span>
            <button class="panel-frame-remove" @click.stop="removeReferenceVideo(index)">×</button>
          </div>
          <!-- 现有图片（支持拖拽排序）- 点击插入 @图片N 标记 -->
          <div 
            v-for="(img, index) in referenceImages" 
            :key="img + index"
            class="panel-frame-item"
            :class="{ 
              'drag-over': dragSortType === 'image' && dragOverIndex === index,
              'dragging': dragSortType === 'image' && dragSortIndex === index,
              'panel-frame-clickable': supportsMediaTags
            }"
            draggable="true"
            :title="supportsMediaTags ? translateUi('uiMessages.m5b7e1aef10ce', { value1: (index + 1) }) : ''"
            @mousedown="handleImageMouseDown"
            @click="supportsMediaTags && insertMediaTag({ type: 'image', index: index + 1, label: `图片${index + 1}` })"
            @dragstart="handleImageDragStart($event, index)"
            @dragover="handleImageDragOver($event, index)"
            @dragleave="handleImageDragLeave"
            @drop="handleImageDrop($event, index)"
            @dragend="handleImageDragEnd"
            @mouseenter="onHoverStart(img, $event)"
            @mouseleave="onHoverEnd"
          >
            <CanvasNodeImage v-if="isNodeVisible" :src="getNodePreviewImageUrl(img)" :alt="translateUi('uiMessages.m6af55e777c95', { value1: (index + 1) })" loading="lazy" decoding="async" fetchpriority="low" />
            <span class="panel-frame-label">{{ index + 1 }}</span>
            <span v-if="supportsMediaTags" class="panel-frame-tag-badge">{{ translateUi('uiMessages.m4ce477e5a322', { value1: (index + 1) }) }}</span>
            <button class="panel-frame-remove" @click.stop="removeReferenceImage(index)">×</button>
          </div>
          <!-- 参考音频（来自上游音频节点）- 支持拖拽排序，点击插入 @音频N 标记 -->
          <div 
            v-for="(audio, index) in referenceAudios"
            :key="'audio-' + index"
            class="panel-frame-item panel-frame-audio"
            :class="{ 
              'panel-frame-clickable': supportsMediaTags,
              'drag-over': dragSortType === 'audio' && dragOverIndex === index,
              'dragging': dragSortType === 'audio' && dragSortIndex === index
            }"
            draggable="true"
            :title="supportsMediaTags ? translateUi('uiMessages.mde8a8270283c', { value1: (index + 1) }) : ''"
            @mousedown="handleAudioMouseDown"
            @click="supportsMediaTags && insertMediaTag({ type: 'audio', index: index + 1, label: `音频${index + 1}` })"
            @dragstart="handleAudioDragStart($event, index)"
            @dragover="handleAudioDragOver($event, index)"
            @dragleave="handleAudioDragLeave"
            @drop="handleAudioDrop($event, index)"
            @dragend="handleAudioDragEnd"
            @mouseenter="onAudioHoverStart(audio, $event)"
            @mouseleave="onHoverEnd"
          >
            <div class="audio-thumb">
              <span class="audio-thumb-icon">♪</span>
            </div>
            <span class="panel-frame-label">{{ index + 1 }}</span>
            <span v-if="supportsMediaTags" class="panel-frame-tag-badge">{{ translateUi('uiMessages.m713981fddc17', { value1: (index + 1) }) }}</span>
            <button class="panel-frame-remove" @click.stop="removeReferenceAudio(index)">×</button>
          </div>
          <!-- 添加按钮 -->
          <div 
            class="panel-frame-add"
            @mousedown.stop
            @click.stop="triggerFrameUpload"
          >
            <span class="add-icon">+</span>
            <span class="add-text">{{ translateUi('common.add') }}</span>
          </div>
        </div>
        <!-- 拖拽覆盖层 -->
        <div v-if="isDragOver" class="panel-drag-overlay">
          <span>{{ translateUi('uiMessages.m1284f46aba73') }}</span>
        </div>
      </div>
      
      <!-- 上下文文字参考（有上游文本时显示） -->
      <div v-if="hasUpstreamText" class="context-reference-section">
        <div class="context-reference-header">
          <span class="context-reference-icon">📝</span>
          <span class="context-reference-label">{{ translateUi('uiMessages.m2898d852616e') }}</span>
          <span class="context-reference-hint">{{ translateUi('uiMessages.m0f9b47568bb5') }}</span>
        </div>
        <div class="context-reference-content">
          {{ upstreamTextContent }}
        </div>
      </div>
      
      <!-- 模式标签 + 提示词输入 -->
      <div class="prompt-section">
        <div v-if="isWan3Model && !['wavespeed-wan3', 'siray-wan3', 'grsai-wan3'].includes(currentModelConfig?.apiType)" class="wan3-attachment-toolbar" @mousedown.stop @click.stop>
          <input
            ref="wan3FileInputRef"
            type="file"
            :accept="WAN3_DOCUMENT_ACCEPT"
            class="hidden-file-input"
            @change="handleWan3DocumentFile"
          />
          <button
            type="button"
            class="wan3-attachment-chip"
            :class="{ active: selectedWan3Mode === 'file' }"
            :disabled="wan3FileUploading"
            @click="toggleWan3AttachmentPanel('file')"
          >
            <span aria-hidden="true">▧</span>
            {{ wan3FileUploading ? translateUi('uiMessages.mce1c9d61565f') : translateUi('uiMessages.m2687ccdbb1d2') }}
          </button>
          <button
            type="button"
            class="wan3-attachment-chip"
            :class="{ active: selectedWan3Mode === 'link' }"
            @click="toggleWan3AttachmentPanel('link')"
          >
            <span aria-hidden="true">↗</span>
            {{ translateUi('uiMessages.m305378ddd2b8') }}
          </button>
          <div
            v-if="isWan3Model && wan3AttachmentPanel === 'file'"
            class="wan3-attachment-popover wan3-document-upload-popover"
          >
            <div
              v-if="wan3File"
              class="wan3-document-uploaded"
            >
              <div class="wan3-document-uploaded-main">
                <span class="wan3-document-file-icon" aria-hidden="true">▧</span>
                <span class="wan3-attachment-file-name" :title="wan3File.name">{{ wan3File.name }}</span>
                <span class="wan3-attachment-file-size">{{ (Number(wan3File.size || 0) / 1024 / 1024).toFixed(1) }}MB</span>
              </div>
              <div class="wan3-document-uploaded-actions">
                <button type="button" class="wan3-document-action" @click="triggerWan3DocumentPicker">{{ translateUi('uiMessages.m11b7c7173da2') }}</button>
                <button type="button" class="wan3-attachment-remove" @click="clearWan3Document">{{ translateUi('user.removeCoupon') }}</button>
              </div>
            </div>
            <div
              v-else
              class="wan3-document-dropzone"
              :class="{ 'is-drag-over': wan3DocumentDragOver, 'is-uploading': wan3FileUploading }"
              @dragenter.prevent="wan3DocumentDragOver = true"
              @dragover.prevent
              @dragleave.prevent="wan3DocumentDragOver = false"
              @drop.prevent="handleWan3DocumentDrop"
              @click="triggerWan3DocumentPicker"
            >
              <svg class="wan3-document-upload-icon" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 16V3" />
                <path d="m7 8 5-5 5 5" />
                <path d="M20 16.5v2A2.5 2.5 0 0 1 17.5 21h-11A2.5 2.5 0 0 1 4 18.5v-2" />
              </svg>
              <span class="wan3-document-upload-title">{{ wan3FileUploading ? translateUi('uiMessages.m3764c59cdaf7') : translateUi('uiMessages.mf5f89a1f77c0') }}</span>
              <span class="wan3-document-upload-hint">{{ translateUi('uiMessages.m3245461c1401') }}</span>
            </div>
          </div>

          <div
            v-if="isWan3Model && wan3AttachmentPanel === 'link'"
            class="wan3-attachment-popover wan3-link-upload-popover"
          >
            <label class="wan3-link-upload-label" :for="`wan3-link-input-${props.id}`">{{ translateUi('uiMessages.m2dc71cc5380b') }}</label>
            <div class="wan3-link-upload-form">
              <input
                :id="`wan3-link-input-${props.id}`"
                v-model="wan3LinkDraft"
                type="url"
                class="wan3-attachment-link-input"
                placeholder="https://example.com/article"
                @keydown.enter.prevent="addWan3Link"
              />
              <button type="button" class="wan3-link-add" :disabled="!wan3LinkDraft.trim()" @click="addWan3Link">{{ translateUi('common.add') }}</button>
            </div>
          </div>
        </div>

        <div class="prompt-input-wrapper">
          <div
            :key="promptEditorRenderKey"
            ref="promptTextareaRef"
            class="prompt-input nodrag"
            :class="{ 'is-empty': !promptText }"
            contenteditable="true"
            role="textbox"
            aria-multiline="true"
            :data-placeholder="currentModelConfig?.apiType === 'wan3' && selectedWan3Mode === 'video_edit' ? '连接参考视频，描述要修改的内容\n例：将人物的衣服改成红色，其他部分保持不变' : currentModelConfig?.apiType === 'wan3' && selectedWan3Mode === 'video_extend' ? '连接参考视频，描述延续的内容，可指定向前或向后延长\n例：向后延长，人物转身走向远处' : hasUpstreamText ? '可选：添加额外的提示词（将与上下文合并）' : supportsMediaTags ? '输入提示词，点击上方素材插入引用\n例：参考使用@视频中女孩的动作，让@图片1的女孩动起来' : '描述你想要生成的内容，并在下方调整生成参数。(Ctrl+Enter 生成，Enter 换行)'"
            @keydown="handleKeyDown"
            @beforeinput="handlePromptBeforeInput"
            @input="handlePromptInput"
            @paste="handlePromptPaste"
            @compositionstart="handlePromptCompositionStart"
            @compositionend="handlePromptCompositionEnd"
            @focus="handlePromptTextareaFocus"
            @scroll="syncPromptHighlightOverlayScroll"
            @wheel="handlePromptWheel"
            @mousedown.stop="wan3AttachmentPanel = ''; markPromptTextareaResizeIntent($event)"
            @pointerdown.stop
            @touchstart.stop
            @touchmove.stop
            @touchend.stop
            @touchcancel.stop
            @dblclick.stop
          >
            <span
              v-for="(seg, i) in highlightedPromptSegments"
              :key="i"
              class="prompt-highlight-segment"
              :class="{ 'is-prompt-tag-slot': seg.isTag }"
              :data-prompt-segment-index="i"
              :data-prompt-segment-start="seg.start"
              :data-prompt-segment-end="seg.end"
              :data-prompt-mention="seg.isTag ? seg.text : undefined"
              :contenteditable="seg.isTag ? 'false' : undefined"
            ><PromptMediaTag v-if="seg.isTag" :text="seg.text" :media="seg.media" @mouseenter="handlePromptTagHover(seg.media, $event)" @mouseleave="onHoverEnd" /><template v-else>{{ seg.text }}</template></span>
          </div>
        </div>
        <div v-if="supportsMediaTags && (referenceVideos.length > 0 || referenceImages.length > 0 || referenceAudios.length > 0)" class="prompt-tag-hint">
          {{ translateUi('uiMessages.m8e89c3ff8b77') }}
        </div>
        <PromptMentionPopup
          :visible="showMentionPopup"
          :items="referenceMediaList"
          :active-index="mentionActiveIndex"
          :position="mentionPosition"
          @select="handleMentionSelect"
          @update:active-index="mentionActiveIndex = $event"
        />
      </div>
      
      <!-- 参数配置行 -->
      <div class="config-row">
        <div class="config-left">
          <!-- 模型选择器（自定义下拉框，支持显示描述） -->
          <div v-if="!isHeygenMode || isHeygenModelSelected" class="model-selector-custom" ref="modelSelectorRef" @click.stop>
            <div 
              class="model-selector-trigger"
              :class="{ 'input-disabled': !!selectedModelInputError }"
              :title="selectedModelInputError"
              @click="toggleModelDropdown"
            >
              <span class="model-icon">{{ models.find(m => m.value === selectedModel)?.icon || '🎬' }}</span>
              <span class="model-name">{{ models.find(m => m.value === selectedModel)?.label || selectedModel }}</span>
              <span class="select-arrow" :class="{ 'arrow-up': isModelDropdownOpen }">▾</span>
            </div>
            
            <!-- 下拉选项列表 -->
            <Transition name="dropdown-fade">
              <div
                v-if="isModelDropdownOpen"
                ref="modelDropdownListRef"
                class="model-dropdown-list"
                :class="[{ 'dropdown-up': dropdownDirection === 'up' }, { 'vendor-layout': useVendorLayout }]"
                @wheel="handleDropdownWheel"
              >
                <!-- 两栏布局：有多个厂商时 -->
                <template v-if="useVendorLayout">
                  <!-- 左栏：厂商列表 -->
                  <div class="vendor-column">
                    <div
                      v-for="group in vendorGroups"
                      :key="group.name || '__ungrouped__'"
                      class="vendor-item"
                      :class="{ active: selectedVendor === group.name }"
                      @click.stop="selectedVendor = group.name"
                    >
                      <!-- Logo：有图片则显示，否则显示首字/首字母 -->
                      <div class="vendor-logo">
                        <img v-if="group.logo" :src="group.logo" class="vendor-logo-img" />
                        <span v-else class="vendor-logo-text">{{ group.name ? group.name.charAt(0) : '?' }}</span>
                      </div>
                      <span class="vendor-name">{{ group.name || translateUi('uiMessages.md2909f1647e7') }}</span>
                    </div>
                  </div>
                  <!-- 右栏：当前厂商的模型 -->
                  <div class="model-column">
                    <div
                      v-for="m in currentVendorModels"
                      :key="m.value"
                      class="model-dropdown-item"
                      :class="{ 'active': selectedModel === m.value, 'input-disabled': !!getModelInputError(m) }"
                      :aria-disabled="!!getModelInputError(m)"
                      :title="getModelInputError(m)"
                      @click="selectModel(m.value)"
                    >
                      <div class="model-item-main">
                        <span class="model-item-icon">{{ m.icon || selectedVendor?.charAt(0) || 'V' }}</span>
                        <div class="model-item-content">
                          <span class="model-item-label">{{ m.label }}</span>
                          <div v-if="m.description" class="model-item-desc">{{ m.description }}</div>
                        </div>
                        <div class="model-item-meta">
                          <div
                            v-if="hasModelStats(m.value)"
                            class="model-signal-indicator"
                            :class="getSignalClass(m.value)"
                          >
                            <div class="signal-bars">
                              <span class="bar bar-1" :class="{ active: getSignalLevel(m.value) >= 1 }"></span>
                              <span class="bar bar-2" :class="{ active: getSignalLevel(m.value) >= 2 }"></span>
                              <span class="bar bar-3" :class="{ active: getSignalLevel(m.value) >= 3 }"></span>
                              <span class="bar bar-4" :class="{ active: getSignalLevel(m.value) >= 4 }"></span>
                            </div>
                            <span class="signal-percent">{{ formatSuccessRate(m.value) }}</span>
                            <span v-if="formatModelAvgDuration(m.value)" class="model-duration-text">
                              {{ formatModelAvgDuration(m.value) }}
                            </span>
                          </div>
                          <span v-if="m.points" class="model-item-points">{{ translateUi('uiMessages.mce34bc46d6b9', { value1: (m.points) }) }}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </template>
                <!-- 单栏布局：无分组或只有一个厂商时（保持原样） -->
                <template v-else>
                  <div
                    v-for="m in models"
                    :key="m.value"
                    class="model-dropdown-item"
                    :class="{ 'active': selectedModel === m.value, 'input-disabled': !!getModelInputError(m) }"
                    :aria-disabled="!!getModelInputError(m)"
                    :title="getModelInputError(m)"
                    @click="selectModel(m.value)"
                  >
                    <div class="model-item-main">
                      <span class="model-item-icon">{{ m.icon }}</span>
                      <div class="model-item-content">
                        <span class="model-item-label">{{ m.label }}</span>
                        <div v-if="m.description" class="model-item-desc">
                          {{ m.description }}
                        </div>
                      </div>
                      <div class="model-item-meta">
                        <!-- 📊 成功率信号指示器 -->
                        <div
                          v-if="hasModelStats(m.value)"
                          class="model-signal-indicator"
                          :class="getSignalClass(m.value)"
                        >
                          <div class="signal-bars">
                            <span class="bar bar-1" :class="{ active: getSignalLevel(m.value) >= 1 }"></span>
                            <span class="bar bar-2" :class="{ active: getSignalLevel(m.value) >= 2 }"></span>
                            <span class="bar bar-3" :class="{ active: getSignalLevel(m.value) >= 3 }"></span>
                            <span class="bar bar-4" :class="{ active: getSignalLevel(m.value) >= 4 }"></span>
                          </div>
                          <span class="signal-percent">{{ formatSuccessRate(m.value) }}</span>
                          <span v-if="formatModelAvgDuration(m.value)" class="model-duration-text">
                            {{ formatModelAvgDuration(m.value) }}
                          </span>
                        </div>
                        <span v-if="m.points" class="model-item-points">{{ translateUi('uiMessages.mce34bc46d6b9', { value1: (m.points) }) }}</span>
                      </div>
                    </div>
                  </div>
                </template>
              </div>
            </Transition>
          </div>

          <div v-if="isHeygenMode" class="heygen-flow-control">
            <div class="heygen-channel-stack">
              <div class="heygen-channel-row">
                <span class="heygen-field-label">{{ translateUi('uiMessages.mc35ffb529d5d') }}</span>
                <span v-if="isDigitalHumanMode" class="heygen-flow-channel">{{ translateUi('uiMessages.ma3c43225385e') }}</span>
                <div v-else class="heygen-channel-selector" @mousedown.stop @click.stop>
                  <button
                    type="button"
                    class="video-mode-trigger heygen-channel-trigger"
                    @click="toggleVideoModeDropdown('heygen-channel', $event)"
                  >
                    <span class="video-mode-trigger-value">{{ selectedHeygenChannelName }}</span>
                    <span class="video-mode-trigger-arrow" :class="{ 'arrow-up': videoModeDropdownOpen === 'heygen-channel' }">⌃</span>
                  </button>
                  <Transition name="dropdown-fade">
                    <div
                      v-if="videoModeDropdownOpen === 'heygen-channel'"
                      class="video-mode-dropdown-panel heygen-channel-dropdown-panel"
                      :class="{ 'dropdown-up': videoModeDropdownDirection === 'up' }"
                    >
                      <div class="video-mode-dropdown-title">{{ translateUi('uiMessages.m2693c140595d') }}</div>
                      <button
                        v-for="channel in heygenChannels"
                        :key="channel.id"
                        type="button"
                        class="video-mode-dropdown-item"
                        :class="{ active: channel.id === heygenChannelId }"
                        @click="canvasStore.updateNodeData(id, { heygenChannelId: channel.id }); videoModeDropdownOpen = null"
                      >
                        <span>{{ heygenChannels.length === 1 ? translateUi('uiMessages.m86c05a5bbfdc') : channel.name }}</span>
                      </button>
                      <div class="heygen-channel-input-hint">{{ heygenInputHint }}</div>
                    </div>
                  </Transition>
                </div>
              </div>
            </div>
          </div>

          <!-- 视频模式选择器：统一放在模型与比例之间，沿用各模型原有状态 -->
          <div
            v-if="activeVideoModeSelector"
            class="video-mode-selector"
            @mousedown.stop
            @click.stop
          >
            <button
              type="button"
              class="video-mode-trigger"
              @click="toggleVideoModeDropdown('main', $event)"
            >
              <span
                class="video-mode-option-icon"
                :class="getVideoModeIconClass(activeVideoModeSelector.value)"
                aria-hidden="true"
              ></span>
              <span class="video-mode-trigger-value">
                {{ activeVideoModeSelector.options.find(option => option.value === activeVideoModeSelector.value)?.label || activeVideoModeSelector.label }}
              </span>
              <span class="video-mode-trigger-arrow" :class="{ 'arrow-up': videoModeDropdownOpen === 'main' }">⌃</span>
            </button>
            <Transition name="dropdown-fade">
              <div
                v-if="videoModeDropdownOpen === 'main'"
                class="video-mode-dropdown-panel"
                :class="{ 'dropdown-up': videoModeDropdownDirection === 'up' }"
              >
                <button
                  v-for="option in activeVideoModeSelector.options"
                  :key="option.value"
                  type="button"
                  class="video-mode-dropdown-item"
                  :class="{ active: option.value === activeVideoModeSelector.value }"
                  :disabled="option.disabled"
                  @click="setActiveVideoMode(option.value); videoModeDropdownOpen = null"
                >
                  <span
                    class="video-mode-option-icon"
                    :class="getVideoModeIconClass(option.value)"
                    aria-hidden="true"
                  ></span>
                  <span>{{ option.label }}</span>
                </button>
              </div>
            </Transition>
          </div>

          <div
            v-if="activeVideoSubmodeSelector"
            class="video-mode-selector"
            @mousedown.stop
            @click.stop
          >
            <button
              type="button"
              class="video-mode-trigger"
              @click="toggleVideoModeDropdown('sub', $event)"
            >
              <span
                class="video-mode-option-icon"
                :class="getVideoModeIconClass(activeVideoSubmodeSelector.value)"
                aria-hidden="true"
              ></span>
              <span class="video-mode-trigger-value">
                {{ activeVideoSubmodeSelector.options.find(option => option.value === activeVideoSubmodeSelector.value)?.label || activeVideoSubmodeSelector.label }}
              </span>
              <span class="video-mode-trigger-arrow" :class="{ 'arrow-up': videoModeDropdownOpen === 'sub' }">⌃</span>
            </button>
            <Transition name="dropdown-fade">
              <div
                v-if="videoModeDropdownOpen === 'sub'"
                class="video-mode-dropdown-panel"
                :class="{ 'dropdown-up': videoModeDropdownDirection === 'up' }"
              >
                <button
                  v-for="option in activeVideoSubmodeSelector.options"
                  :key="option.value"
                  type="button"
                  class="video-mode-dropdown-item"
                  :class="{ active: option.value === activeVideoSubmodeSelector.value }"
                  @click="setActiveVideoSubmode(option.value); videoModeDropdownOpen = null"
                >
                  <span
                    class="video-mode-option-icon"
                    :class="getVideoModeIconClass(option.value)"
                    aria-hidden="true"
                  ></span>
                  <span>{{ option.label }}</span>
                </button>
              </div>
            </Transition>
          </div>

          <div v-if="hasVideoParameterMenu" class="video-parameter-selector">
            <VideoParametersDropdown
              :aspect-ratios="availableAspectRatios"
              v-model:aspect-ratio="selectedAspectRatio"
              @update:aspect-ratio="data.detectAspectRatio && canvasStore.updateNodeData(id, { detectAspectRatio: false })"
              :resolution-options="videoParameterResolutionOptions"
              v-model:resolution="selectedVideoParameterResolution"
              :duration-options="durations"
              :duration="selectedDuration"
              @update:duration="selectVideoDuration"
              :show-duration="showVideoParameterDuration"
            >
              <template #before-duration>
                <section v-if="isMotionTransferModel" class="video-parameters-section longcat-duration-field">
                  <div class="longcat-duration-labels"><h3>{{ translateUi('uiMessages.md478e54659bd') }}</h3><span>{{ motionTransferDuration ? translateUi('uiMessages.mf1530240cab6', { value1: (motionTransferDuration) }) : translateUi('uiMessages.mfb00a884a7b0') }}</span></div>
                  <input :value="Number(motionTransferDuration) || 0" @input="motionTransferDuration = Number($event.target.value) === 0 ? '' : $event.target.value" type="range" min="0" :max="Math.min(upstreamVideoDuration || 45, 45)" step="0.01" class="nodrag nowheel" :aria-label="translateUi('uiMessages.m3de8af2b7643')" :aria-valuetext="motionTransferDuration ? `${motionTransferDuration}秒` : '参考视频时长'" />
                  <div class="longcat-duration-labels longcat-duration-bounds"><span>{{ translateUi('uiMessages.m363d21acf46a') }}</span><span>{{ upstreamVideoDuration ? translateUi('uiMessages.mf1530240cab6', { value1: (formatVideoNodePoints(upstreamVideoDuration)) }) : translateUi('uiMessages.md80109d7decd') }}</span></div>
                  <p class="longcat-duration-bounds">{{ translateUi('uiMessages.m5b5a35d6af4d') }}</p>
                </section>
                <section v-if="isLongCatModel" class="video-parameters-section longcat-duration-field">
                  <div class="longcat-duration-labels">
                    <h3>{{ translateUi('uiMessages.mf31965ea0789') }}</h3>
                    <span>{{ longCatDuration ? translateUi('uiMessages.mf1530240cab6', { value1: (formatVideoNodePoints(longCatDuration)) }) : translateUi('uiMessages.m929ef3eb0315') }}</span>
                  </div>
                  <input :value="Number(longCatDuration) || 0" @input="longCatDuration = Number($event.target.value) === 0 ? '' : $event.target.value" type="range" min="0" :max="Math.min(longCatAudioDuration || 45, 45)" step="0.01" :disabled="!longCatAudioDuration" class="nodrag nowheel" :aria-label="translateUi('uiMessages.md565a45e3de5')" :aria-valuetext="longCatDuration ? `${longCatDuration}秒` : '智能时长'" />
                  <div class="longcat-duration-labels longcat-duration-bounds">
                    <span>{{ translateUi('uiMessages.m929ef3eb0315') }}</span>
                    <span>{{ longCatAudioDuration ? translateUi('uiMessages.mf1530240cab6', { value1: (formatVideoNodePoints(Math.min(longCatAudioDuration, 45))) }) : translateUi('uiMessages.m1e1507f2a282') }}</span>
                  </div>
                </section>
                <section v-if="supportsSeedanceDraft" class="video-parameters-section seedance-draft-card">
                  <h3>{{ translateUi('uiMessages.m23c6a5e65a3c') }}</h3>
                  <div class="seedance-draft-options" role="group" :aria-label="translateUi('uiMessages.m23c6a5e65a3c')">
                    <button type="button" :class="{ active: seedanceDraftEnabled }" :aria-pressed="seedanceDraftEnabled" :disabled="selectedVideoParameterResolution !== '480p' || savingSeedanceDraft || isGenerating" :title="selectedVideoParameterResolution !== '480p' ? translateUi('uiMessages.m906946de4320') : ''" @click="setSeedanceDraftEnabled(true)">{{ translateUi('uiMessages.m8da97ddda990') }}</button>
                    <button type="button" :class="{ active: !seedanceDraftEnabled }" :aria-pressed="!seedanceDraftEnabled" :disabled="savingSeedanceDraft || isGenerating" @click="setSeedanceDraftEnabled(false)">{{ translateUi('common.close') }}</button>
                  </div>
                </section>
              </template>
            </VideoParametersDropdown>
          </div>

          <!-- Vidu 错峰模式开关 -->
          <label 
            v-if="isViduModel" 
            class="off-peak-toggle" 
            :class="{ active: viduOffPeak }"
            :title="translateUi('uiMessages.m5f8707519085')"
          >
            <input type="checkbox" v-model="viduOffPeak" />
            <span class="toggle-icon">🌙</span>
            <span class="toggle-text">{{ translateUi('uiMessages.m5f477f1c7f7b') }}</span>
          </label>
          
        </div>
        
        <div class="config-right">
          <!-- 生成次数（可点击切换） -->
          <span 
            class="count-display clickable" 
            @click="toggleCount"
            :title="translateUi('uiMessages.mbc225e577103', { value1: (userConcurrentLimit) })"
          >
            {{ selectedCount }}x
          </span>

          <PromptTranslateButton :text="promptText" @translated="handlePromptTranslated" />
          
          <!-- 积分消耗显示 -->
          <span class="points-cost-display">
            <template v-if="isHeygenMode">
              {{ heygenPointsPerSecond > 0 ? translateUi('uiMessages.m1726ba143a76', { value1: (formatVideoNodePoints(heygenPointsPerSecond)), value2: (formatVideoNodePoints(heygenPointsCost)) }) : translateUi('uiMessages.m58dd5407384d') }}
            </template>
            <template v-else-if="isKlingMotionControl">
              {{ translateUi('uiMessages.m6e91e6e164b7', { value1: (formatVideoNodePoints(motionCostPerSecond)) }) }}
            </template>
            <template v-else-if="isWanModel && selectedWanMode === 'animate_mix'">
              {{ translateUi('uiMessages.m6e91e6e164b7', { value1: (formatVideoNodePoints(wanAnimateCostPerSecond)) }) }}
            </template>
            <template v-else-if="isLongCatModel || isMotionTransferModel">
              {{ formatVideoNodePoints(pointsCost * selectedCount) }} {{ t('imageGen.points') }}
            </template>
            <template v-else-if="isRunningHubAiAppVideoV31Model">
              {{ runningHubV31CostText }}
            </template>
            <template v-else-if="isSeedance2Model && isSeedancePrePaidBilling && seedanceCostPerSecond > 0">
              {{ translateUi('uiMessages.m0b5bba8d3d7b', { value1: (formatVideoNodePoints(pointsCost * selectedCount)) }) }}
              <span v-if="shouldApplyVideoInputMultiplier" class="points-multiplier-chip">
                {{ formatVideoInputMultiplier(videoInputMultiplier) }}
              </span>
            </template>
            <template v-else-if="isPerSecondBilling">
              {{ translateUi('uiMessages.m6e91e6e164b7', { value1: (formatVideoNodePoints(perSecondBillingCostPerSecond)) }) }}
            </template>
            <template v-else-if="isKlingOfficialDurationModel(currentModelConfig)">
              {{ klingOfficialSelectedDurationCostText }}
            </template>
            <template v-else-if="isWan3Model || isRouterBeeWan3Model">
              <span v-if="wan3QuoteReady" :title="wan3BillingDetails">≈ {{ formatVideoNodePoints(pointsCost * selectedCount) }} {{ t('imageGen.points') }}</span>
              <span v-else>{{ wan3ReferenceDurations.length ? '暂无法读取参考视频时长' : '正在读取参考视频时长' }}</span>
              <span v-if="wan3QuoteReady && shouldApplyVideoInputMultiplier" class="points-multiplier-chip">
                {{ formatVideoInputMultiplier(videoInputMultiplier) }}
              </span>
            </template>
            <template v-else>
              {{ formatVideoNodePoints(pointsCost * selectedCount) }} {{ t('imageGen.points') }}
              <span v-if="shouldApplyVideoInputMultiplier" class="points-multiplier-chip">
                {{ formatVideoInputMultiplier(videoInputMultiplier) }}
              </span>
            </template>
          </span>
          
          <!-- 提交中或组合素材不齐时禁用；节点生成中仍可发起新任务 -->
          <button 
            class="generate-btn"
            :class="{ 'input-disabled': !!selectedModelInputError }"
            :disabled="isGenerating || !!selectedModelInputError"
            :title="selectedModelInputError"
            @click="handleGenerate"
          >
            <span v-if="isGenerating" class="btn-loading">...</span>
            <svg v-else class="btn-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7"/>
            </svg>
          </button>
        </div>
      </div>
      
      <!-- Sora2 高级选项 -->
      <template v-if="isSora2Model">
        <!-- 展开/收起按钮 -->
        <button class="sora2-collapse-trigger" @click="showSora2AdvancedOptions = !showSora2AdvancedOptions">
          <span class="sora2-collapse-icon" :class="{ 'expanded': showSora2AdvancedOptions }">∧</span>
          <span>{{ showSora2AdvancedOptions ? t('common.collapse') : t('common.expand') }}</span>
        </button>
        
        <!-- 高级选项内容 -->
        <Transition name="slide-down">
          <div v-if="showSora2AdvancedOptions" class="sora2-advanced-options">
            <!-- 去掉首帧开关 -->
            <div class="sora2-option-row">
              <span class="sora2-option-label">{{ t('canvas.videoNode.trimFirstFrame') }}</span>
              <label class="sora2-toggle-switch">
                <input type="checkbox" v-model="trimFirstFrame" />
                <span class="sora2-toggle-slider"></span>
              </label>
            </div>
            
            <!-- 故事板模式开关 -->
            <div class="sora2-option-row">
              <span class="sora2-option-label">{{ t('canvas.videoNode.storyboardMode') }}</span>
              <label class="sora2-toggle-switch">
                <input type="checkbox" v-model="storyboardMode" />
                <span class="sora2-toggle-slider"></span>
              </label>
            </div>
            
            <!-- 风格标签选择 -->
            <div class="sora2-option-row vertical">
              <div class="sora2-option-header">
                <span class="sora2-option-label">{{ t('canvas.videoNode.styleLabel') }}</span>
                <span class="sora2-tag-count">({{ selectedStyles.length }}/{{ SORA2_STYLE_OPTIONS.length }})</span>
              </div>
              <div class="sora2-style-tags">
                <button
                  v-for="style in SORA2_STYLE_OPTIONS"
                  :key="style.value"
                  @click="toggleStyle(style.value)"
                  :class="['sora2-style-tag', { selected: isStyleSelected(style.value) }]"
                >
                  {{ getStyleLabel(style) }}
                </button>
              </div>
            </div>
          </div>
        </Transition>
      </template>
      
      <!-- Kling 高级选项 - 摄像机控制（动作迁移模型不显示） -->
      <template v-if="isKlingModel && !isKlingMotionControl && !isKlingV3OmniModel">
        <!-- 展开/收起按钮 -->
        <button class="sora2-collapse-trigger" @click="showKlingAdvancedOptions = !showKlingAdvancedOptions">
          <span class="sora2-collapse-icon" :class="{ 'expanded': showKlingAdvancedOptions }">∧</span>
          <span>{{ showKlingAdvancedOptions ? translateUi('common.less') : translateUi('uiMessages.m99a4e1e59743') }}</span>
        </button>
        
        <!-- 高级选项内容 -->
        <Transition name="slide-down">
          <div v-if="showKlingAdvancedOptions" class="sora2-advanced-options kling-advanced">
            <!-- Kling 2.6+ 声音开关 -->
            <template v-if="isKling26Plus">
              <div class="sora2-option-row">
                <span class="sora2-option-label">{{ translateUi('uiMessages.meb75ddae67b5') }} <span v-if="klingSoundEnabled" class="kling-sound-multiplier">(2x)</span></span>
                <label class="sora2-toggle-switch">
                  <input type="checkbox" v-model="klingSoundEnabled" />
                  <span class="sora2-toggle-slider"></span>
                </label>
              </div>
              <div class="seedance-sound-hint">
                {{ translateUi('uiMessages.m675c3df64e33') }}
              </div>
            </template>
            
            <!-- 摄像机控制开关 -->
            <div class="sora2-option-row">
              <span class="sora2-option-label">{{ translateUi('uiMessages.m75fe05344f99') }}</span>
              <label class="sora2-toggle-switch">
                <input type="checkbox" v-model="klingCameraEnabled" />
                <span class="sora2-toggle-slider"></span>
              </label>
            </div>
            
            <!-- 启用后显示运镜类型选择 -->
            <template v-if="klingCameraEnabled">
              <!-- 运镜类型选择 -->
              <div class="sora2-option-row vertical">
                <span class="sora2-option-label">{{ translateUi('uiMessages.m282052c40bc7') }}</span>
                <div class="kling-camera-types">
                  <button
                    v-for="type in KLING_CAMERA_TYPES"
                    :key="type.value"
                    @click="klingCameraType = type.value"
                    :class="['kling-camera-type-btn', { active: klingCameraType === type.value }]"
                    :title="type.description"
                  >
                    {{ type.label }}
                  </button>
                </div>
              </div>
              
              <!-- simple 类型时显示配置选项 -->
              <template v-if="klingCameraType === 'simple'">
                <!-- 配置类型选择（6选1）-->
                <div class="sora2-option-row vertical">
                  <span class="sora2-option-label">{{ translateUi('uiMessages.ma895bf919c83') }}</span>
                  <div class="kling-camera-configs">
                    <button
                      v-for="cfg in KLING_CAMERA_CONFIGS"
                      :key="cfg.value"
                      @click="klingCameraConfig = cfg.value"
                      :class="['kling-camera-config-btn', { active: klingCameraConfig === cfg.value }]"
                      :title="cfg.description"
                    >
                      {{ cfg.label }}
                    </button>
                  </div>
                </div>
                
                <!-- 数值滑块 -->
                <div class="sora2-option-row vertical">
                  <div class="kling-slider-header">
                    <span class="sora2-option-label">{{ translateUi('uiMessages.m1109e4bad9d6') }}</span>
                    <span class="kling-slider-value">{{ klingCameraValue }}</span>
                  </div>
                  <div class="kling-slider-container">
                    <span class="kling-slider-label">-10</span>
                    <input 
                      type="range" 
                      v-model.number="klingCameraValue" 
                      min="-10" 
                      max="10" 
                      step="1"
                      class="kling-slider"
                    />
                    <span class="kling-slider-label">+10</span>
                  </div>
                  <div class="kling-slider-hint">
                    {{ KLING_CAMERA_CONFIGS.find(c => c.value === klingCameraConfig)?.description || '' }}
                  </div>
                </div>
              </template>
              
              <!-- 其他运镜类型的说明 -->
              <div v-if="klingCameraType && klingCameraType !== 'simple'" class="kling-camera-tip">
                💡 {{ KLING_CAMERA_TYPES.find(t => t.value === klingCameraType)?.description || '' }}
              </div>
            </template>
            
            <!-- Kling 动作迁移配置（Motion Control） -->
            <template v-if="isKlingMotionControl">
              <div class="kling-section-divider"></div>
              
              <div class="kling-motion-section">
                <div class="kling-motion-title">🎬 {{ isCozeVideoSwapModel ? translateUi('uiMessages.ma92ac2d23c3a') : translateUi('uiMessages.m98abfcfbf56e') }}</div>
                
                <!-- 参考视频来源提示 -->
                <div class="sora2-option-row vertical">
                  <div class="kling-motion-label-row">
                    <span class="sora2-option-label">{{ translateUi('canvas.videoNode.refVideo') }}</span>
                    <span v-if="hasUpstreamVideo" class="kling-motion-duration">{{ translateUi('uiMessages.m5ded56dff880') }}</span>
                    <span v-else class="kling-motion-error-tag">{{ translateUi('uiMessages.m5293c29bd79c') }}</span>
                  </div>
                  <div v-if="hasUpstreamVideo" class="kling-motion-hint">
                    {{ translateUi('uiMessages.m4adfa01964ca', { value1: (isCozeVideoSwapModel ? translateUi('uiMessages.me6b525fdda62') : translateUi('uiMessages.ma4c24b25a248')) }) }}
                  </div>
                  <div v-else class="kling-motion-error">
                    {{ translateUi('uiMessages.m409271211b64') }}
                  </div>
                </div>
              </div>
            </template>
          </div>
        </Transition>
      </template>
      
      <details v-if="assetReviewProvider" class="asset-review-settings nodrag nowheel">
        <summary class="sora2-collapse-trigger" @keydown.stop @keyup.stop>
          <span>{{ translateUi('uiMessages.m44455611b910') }}</span>
          <svg class="sora2-collapse-icon" aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="m9 5 7 7-7 7" />
          </svg>
        </summary>
        <div class="sora2-advanced-options seedance-advanced">
          <div class="sora2-option-row">
            <span class="sora2-option-label" :title="translateUi('uiMessages.m8a465977c656')">{{ translateUi('uiMessages.mcec51ac3d2cf') }}</span>
            <label class="sora2-toggle-switch">
              <input type="checkbox" :aria-label="translateUi('uiMessages.m4bff72acd766')" :checked="autoReviewMaterials" :disabled="savingAutoReview || isGenerating || !autoReviewConnected" @change="setAutoReviewMaterials" />
              <span class="sora2-toggle-slider"></span>
            </label>
          </div>
          <div v-if="assetReviewProvider && !autoReviewConnected" class="seedance-sound-hint">{{ translateUi('uiMessages.mfe12b6f70c5c') }}</div>
        </div>
      </details>

      <!-- Seedance 1.5 高级选项 - 声音生成（2.0 默认含声音，无需开关） -->
      <template v-if="isSeedanceModel && !isSeedance2Model">
        <!-- 展开/收起按钮 -->
        <button class="sora2-collapse-trigger" @click="showSeedanceAdvancedOptions = !showSeedanceAdvancedOptions">
          <span class="sora2-collapse-icon" :class="{ 'expanded': showSeedanceAdvancedOptions }">∧</span>
          <span>{{ showSeedanceAdvancedOptions ? translateUi('common.less') : translateUi('uiMessages.m99a4e1e59743') }}</span>
        </button>
        
        <!-- 高级选项内容 -->
        <Transition name="slide-down">
          <div v-if="showSeedanceAdvancedOptions" class="sora2-advanced-options seedance-advanced">
            <!-- 生成声音开关 -->
            <div class="sora2-option-row">
              <span class="sora2-option-label">{{ translateUi('uiMessages.meb75ddae67b5') }} <span v-if="seedanceSoundEnabled" class="kling-sound-multiplier">(2x)</span></span>
              <label class="sora2-toggle-switch">
                <input type="checkbox" v-model="seedanceSoundEnabled" />
                <span class="sora2-toggle-slider"></span>
              </label>
            </div>
            
            <div class="seedance-sound-hint">
              {{ translateUi('uiMessages.m675c3df64e33') }}
            </div>
          </div>
        </Transition>
      </template>
      
      <!-- 官方万相 3.0 高级选项 -->
      <template v-if="isOfficialWan3Model">
        <button class="sora2-collapse-trigger" @click="showWan3AdvancedOptions = !showWan3AdvancedOptions">
          <span class="sora2-collapse-icon" :class="{ 'expanded': showWan3AdvancedOptions }">∧</span>
          <span>{{ showWan3AdvancedOptions ? translateUi('common.less') : translateUi('uiMessages.m99a4e1e59743') }}</span>
        </button>

        <Transition name="slide-down">
          <div v-if="showWan3AdvancedOptions" class="sora2-advanced-options seedance-advanced">
            <div class="sora2-option-row">
              <span class="sora2-option-label">{{ translateUi('uiMessages.mad47a10ae688') }}</span>
              <label class="sora2-toggle-switch">
                <input type="checkbox" v-model="wan3PromptExtend" />
                <span class="sora2-toggle-slider"></span>
              </label>
            </div>
            <div class="seedance-sound-hint">
              {{ translateUi('uiMessages.mfda78ceae01f') }}
            </div>
          </div>
        </Transition>
      </template>

      <!-- Vidu 图生视频模式选择 -->
      <template v-if="isViduModel && referenceImages.length > 0">
        <div class="vidu-mode-section">
          <!-- 模式说明提示 -->
          <div v-if="viduMode === 'start-end'" class="vidu-mode-tip blue">
            {{ translateUi('uiMessages.m84c9a5992c33') }}
          </div>
          <div v-else-if="viduMode === 'reference'" class="vidu-mode-tip purple">
            {{ translateUi('uiMessages.mf624f1211284') }}
          </div>
          <!-- 图片数量验证提示 -->
          <div v-if="viduMode === 'i2v' && referenceImages.length > 1" class="vidu-mode-tip warning">
            {{ translateUi('uiMessages.m68d6321329fc') }}
          </div>
          <div v-if="viduMode === 'start-end' && referenceImages.length !== 2" class="vidu-mode-tip warning">
            {{ translateUi('uiMessages.mc2e688dbf566') }}
          </div>
        </div>
      </template>
      
      <!-- VEO 模型模式选择 -->
      <template v-if="isVeoModel">
        <div class="veo-mode-section">
          <!-- VEO 清晰度切换（根据模式动态显示可用选项） -->
          <div class="veo-resolution-section" v-if="availableVeoResolutions.length > 1">
            <span class="veo-resolution-label">{{ translateUi('uiMessages.m0e22652107f5') }}</span>
            <div class="veo-resolution-options">
              <button
                v-for="res in availableVeoResolutions"
                :key="res.value"
                @click="veoResolution = res.value"
                :class="['veo-resolution-btn', { active: veoResolution === res.value }]"
              >
                {{ res.label }}
                <span v-if="res.extraCost > 0" class="extra-cost">+{{ res.extraCost }}</span>
              </button>
            </div>
          </div>
          <!-- 模式说明提示 -->
          <div v-if="veoMode === 'fast'" class="veo-mode-tip blue">
            {{ translateUi('uiMessages.m798e99b92b64') }}
          </div>
          <div v-else-if="veoMode === 'components'" class="veo-mode-tip purple">
            {{ translateUi('uiMessages.mdd753f8a36ed') }}
          </div>
          <div v-else-if="veoMode === 'pro'" class="veo-mode-tip gold">
            {{ translateUi('uiMessages.m3dfc993db8d0') }}
          </div>
          <!-- 图片数量验证提示 -->
          <div v-if="referenceImages.length > 0 && referenceImages.length > currentVeoModeConfig.maxImages" class="veo-mode-tip warning">
            {{ translateUi('uiMessages.m432c5d01218b', { value1: (currentVeoModeConfig.label), value2: (currentVeoModeConfig.maxImages) }) }}
          </div>
        </div>
      </template>
      
      <!-- Kling O1 模型模式选择（使用 SD2 风格） -->
      <template v-if="isKlingO1Model">
        <div class="sd2-mode-section">
          <!-- 视频编辑模式：保留原声开关 -->
          <div v-if="selectedKlingO1Mode === 'video_edit'" class="sd2-o1-option-row">
            <span class="sd2-o1-option-label">{{ translateUi('uiMessages.mb9e7bdd429d0') }}</span>
            <div class="sd2-o1-option-btns">
              <button @click="omniKeepSound = 'yes'" :class="['sd2-mode-btn sd2-mode-btn-sm', { active: omniKeepSound === 'yes' }]">{{ translateUi('uiMessages.m670ec25af841') }}</button>
              <button @click="omniKeepSound = 'no'" :class="['sd2-mode-btn sd2-mode-btn-sm', { active: omniKeepSound === 'no' }]">{{ translateUi('uiMessages.m06323337cbd9') }}</button>
            </div>
          </div>
          <div class="sd2-mode-desc">{{ currentKlingO1ModeConfig.desc || '' }}</div>
          <div v-if="selectedKlingO1Mode === 'video_edit' && !hasUpstreamVideo" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m7fcf61ad4cdb') }}
          </div>
          <div v-if="referenceImages.length > 0 && referenceImages.length > currentKlingO1ModeConfig.maxImages && currentKlingO1ModeConfig.maxImages > 0" class="sd2-mode-warn">
            {{ translateUi('uiMessages.medcccdab7140', { value1: (currentKlingO1ModeConfig.label), value2: (currentKlingO1ModeConfig.maxImages) }) }}
          </div>
        </div>
      </template>

      <!-- Kling v3 Omni 模型模式选择（使用 SD2 风格） -->
      <template v-if="isKlingV3OmniModel">
        <div class="sd2-mode-section">
          <div class="sd2-mode-desc">{{ currentKlingV3OmniModeConfig.description || '' }}</div>
          <div v-if="selectedKlingV3OmniMode === 'video_reference' && !hasUpstreamVideo" class="sd2-mode-warn">
            {{ translateUi('uiMessages.ma2c8080b1a17') }}
          </div>
          <div v-if="referenceImages.length > 0 && referenceImages.length > currentKlingV3OmniModeConfig.maxImages && currentKlingV3OmniModeConfig.maxImages > 0" class="sd2-mode-warn">
            {{ translateUi('uiMessages.medcccdab7140', { value1: (currentKlingV3OmniModeConfig.label), value2: (currentKlingV3OmniModeConfig.maxImages) }) }}
          </div>
        </div>
      </template>

      <!-- RunningHub 全能视频 V3.1 六种模式提示 -->
      <template v-if="isRunningHubAiAppVideoV31Model">
        <div class="sd2-mode-section">
          <div class="sd2-mode-desc">{{ translateUi('uiMessages.mf869688c681d') }}</div>
          <div v-if="v31ModeConfig.needsImages > 0 && referenceImages.length === 0" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m2911c393c1fa', { value1: (v31ModeConfig.label) }) }}
          </div>
          <div v-if="v31Mode === 'first_last_frame' && referenceImages.length > 0 && referenceImages.length < 2" class="sd2-mode-warn">
            {{ translateUi('uiMessages.mcec980481ed4') }}
          </div>
          <div v-if="v31Mode === 'multi_image' && referenceImages.length > 3" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m16743f2436a1') }}
          </div>
          <div v-if="v31Mode === 'image_audio' && !hasReferenceAudios" class="sd2-mode-warn">
            {{ translateUi('uiMessages.mabc4f1810ef5') }}
          </div>
        </div>
      </template>

      <div v-if="grsaiLimits" class="sd2-mode-section">
        <div v-if="selectedWan3Mode === 'multimodal_ref'" class="sd2-mode-desc">{{ t('canvas.grsai.limits', { images: grsaiLimits.maxImages, videos: grsaiLimits.maxVideos, audios: grsaiLimits.maxAudios, seconds: grsaiLimits.maxMediaSeconds }) }}</div>
        <label class="sd2-mode-desc"><input v-model="grsaiAudioEnabled" class="nodrag" type="checkbox" @mousedown.stop /> {{ t('canvas.grsai.audio') }}</label>
        <label class="sd2-mode-desc">{{ translateUi('uiMessages.m4afb147a0424') }}
          <input v-model="grsaiSeed" type="number" step="1" :placeholder="translateUi('uiMessages.m4920f0881182')" class="nodrag nowheel" style="width: 100%; color: inherit; background: transparent; border: 1px solid var(--canvas-border, #8884); border-radius: 6px; padding: 4px 6px;" @mousedown.stop @keydown.stop />
        </label>
        <label v-if="selectedWan3Mode === 'multimodal_ref'" class="sd2-mode-desc">{{ t('canvas.grsai.referenceTaskType') }}
          <input v-model="grsaiReferenceTaskType" type="text" :placeholder="currentModelConfig?.wan3Config?.referenceTaskType || 'auto'" class="nodrag nowheel" style="width: 100%; color: inherit; background: transparent; border: 1px solid var(--canvas-border, #8884); border-radius: 6px; padding: 4px 6px;" @mousedown.stop @keydown.stop />
        </label>
      </div>

      <!-- RouterBee Wan 3.0 独立四模式提示 -->
      <template v-if="isRouterBeeWan3Model">
        <div class="sd2-mode-section">
          <div class="sd2-mode-desc">{{ currentRouterBeeWan3ModeConfig.desc }}</div>
          <div v-if="selectedRouterBeeWan3Mode === 'multimodal_ref'" class="sd2-mode-desc">
            {{ translateUi('uiMessages.me602dda6d507') }}
          </div>
          <div v-if="selectedRouterBeeWan3Mode === 'image2video' && referenceImages.length !== 1" class="sd2-mode-warn">
            {{ translateUi('uiMessages.md355c2c8127d') }}
          </div>
          <div v-if="selectedRouterBeeWan3Mode === 'first_last_frame' && referenceImages.length !== 2" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m1f07222334a2') }}
          </div>
        </div>
      </template>

      <!-- Wan 2.7 模式选择（使用 SD2 风格） -->
      <template v-if="isWanModel">
        <div class="sd2-mode-section">
          <div class="sd2-mode-desc">{{ currentWanModeConfig.desc }}</div>
          <div v-if="selectedWanMode === 'i2v' && referenceImages.length === 0" class="sd2-mode-warn">
            {{ translateUi('uiMessages.mbd0480448293') }}
          </div>
          <div v-if="selectedWanMode === 'i2v' && referenceImages.length > 1" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m616fd0394177') }}
          </div>
          <div v-if="selectedWanMode === 'r2v' && referenceImages.length + referenceVideos.length === 0" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m870b3a4c22cd') }}
          </div>
          <div v-if="selectedWanMode === 'r2v' && referenceImages.length + referenceVideos.length > 5" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m5c974d2e898a') }}
          </div>
          <div v-if="selectedWanMode === 'videoedit' && !hasUpstreamVideo" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m7fcf61ad4cdb') }}
          </div>
          <div v-if="selectedWanMode === 'animate_mix' && referenceImages.length === 0" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m5615bbf910eb') }}
          </div>
          <div v-if="selectedWanMode === 'animate_mix' && referenceImages.length > 1" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m0b409f81d367') }}
          </div>
          <div v-if="selectedWanMode === 'animate_mix' && !hasUpstreamVideo" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m8e9ce2d888da') }}
          </div>
        </div>
      </template>

      <!-- Seedance 2.0 模式选择 -->
      <template v-if="isSeedance2Model">
        <div class="sd2-mode-section">
          <div class="sd2-mode-desc">{{ currentSeedance2ModeConfig.desc }}</div>
          <div v-if="currentSeedance2ModeConfig.needsVideo && !hasUpstreamVideo" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m9e180d8b6525', { value1: (currentSeedance2ModeConfig.label) }) }}
          </div>
          <div v-if="currentSeedance2ModeConfig.needsImage && referenceImages.length === 0 && selectedSeedance2Mode !== 'text2video'" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m95b9c4351e49', { value1: (currentSeedance2ModeConfig.label) }) }}
          </div>
          <div v-if="isSeedancePrePaidBilling && seedanceCostPerSecond > 0" class="sd2-mode-billing-note">
            {{ translateUi('uiMessages.mb6155fc5098a', { value1: (shouldApplyVideoInputMultiplier ? translateUi('uiMessages.m2c7d6d752643') : '') }) }}
          </div>
        </div>
      </template>

      <!-- MiniMax H3 模式选择 -->
      <template v-if="isMinimaxH3Model">
        <div class="sd2-mode-section">
          <div class="sd2-mode-desc">{{ currentMinimaxH3ModeConfig.desc }}</div>
          <div v-if="currentMinimaxH3ModeConfig.needsImage && referenceImages.length === 0 && (selectedMinimaxH3Mode || minimaxH3DefaultMode) !== 'text2video'" class="sd2-mode-warn">
            {{ translateUi('uiMessages.m95b9c4351e49', { value1: (currentMinimaxH3ModeConfig.label) }) }}
          </div>
        </div>
      </template>
    </div>
    </Teleport>
    <VideoAnalysisDialog v-if="showAnalysisDialog" @close="showAnalysisDialog = false" @confirm="confirmVideoAnalysis" />
  </div>
</template>

<style scoped>
.longcat-duration-field { display: grid; gap: 8px; color: var(--canvas-text-primary, #eee); }
.longcat-duration-field h3 { font-size: 13px; font-weight: 500; }
.longcat-duration-labels { display: flex; align-items: center; justify-content: space-between; gap: 16px; font-size: 13px; }
.longcat-duration-bounds { font-size: 11px; color: var(--canvas-text-secondary, #aaa); }
.longcat-duration-field input { appearance: none; width: 100%; height: 24px; margin: 0; background: transparent; cursor: pointer; }
.longcat-duration-field input::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: var(--canvas-border-default, #444); }
.longcat-duration-field input::-webkit-slider-thumb { appearance: none; width: 14px; height: 14px; margin-top: -5px; border-radius: 50%; background: var(--canvas-text-primary, #eee); }
.longcat-duration-field input::-moz-range-track { height: 4px; border-radius: 2px; background: var(--canvas-border-default, #444); }
.longcat-duration-field input::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: var(--canvas-text-primary, #eee); }
.longcat-duration-field input:disabled { opacity: 0.4; cursor: not-allowed; }
.longcat-duration-field input:focus-visible { outline: 1px solid var(--canvas-text-secondary, #aaa); outline-offset: 2px; }

.seedance-draft-card {
  margin: 16px 0;
}

.seedance-draft-card h3 {
  margin: 0 0 9px;
  color: rgba(255, 255, 255, 0.57);
  font-size: 15px;
  font-weight: 700;
}

.seedance-draft-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.seedance-draft-options button {
  min-height: 42px;
  padding: 6px 10px;
  color: rgba(255, 255, 255, 0.58);
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.seedance-draft-options button:hover {
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.07);
}

.seedance-draft-options button.active {
  color: #fff;
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(255, 255, 255, 0.92);
}

.seedance-draft-options button:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.seedance-draft-options button:focus-visible {
  outline: 2px solid #2587d9;
  outline-offset: 2px;
}

.seedance-draft-final-button {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 5;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 8px;
  background: #fff;
  color: #171717;
  font-size: 12px;
  cursor: pointer;
}
.seedance-draft-final-button span { color: #737373; }
.seedance-draft-final-button:hover { background: #f5f5f5; }
.seedance-draft-final-button:disabled { opacity: 0.65; cursor: default; }
.seedance-draft-final-button:focus-visible { outline: 2px solid #60a5fa; outline-offset: 2px; }
.seedance-draft-final-button + .video-overlay-actions { top: auto; bottom: 12px; }
.video-node {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  contain: layout style;
  /* 确保配置面板不影响节点的选中框计算 */
  overflow: visible;
  /* 覆盖 canvas-node 的默认边框，只使用内部 node-card 的边框 */
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
}

/* 节点标题行右侧的原始分辨率 */
.node-label-row {
  position: relative;
  align-self: stretch;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.node-resolution {
  position: absolute;
  right: 2px;
  top: 4px;
  line-height: 20px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--canvas-text-tertiary, #8a8a8a);
  opacity: 0.85;
  pointer-events: none;
}

/* 节点标签 */
.node-label {
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 8px;
  text-align: center;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  transition: background-color 0.15s ease, color 0.15s ease;
  user-select: none;
  white-space: pre-line; /* 支持多行标签 */
}

.node-label:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--canvas-text-primary, #ffffff);
}

/* 标签编辑输入框 */
.node-label-input {
  color: var(--canvas-text-primary, #ffffff);
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 8px;
  text-align: center;
  background: var(--canvas-bg-tertiary, #1a1a1a);
  border: 1px solid var(--canvas-accent-primary, #3b82f6);
  border-radius: 4px;
  padding: 4px 8px;
  outline: none;
  min-width: 60px;
  max-width: 200px;
}

/* 节点包装器 */
.node-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.frame-crop-controls {
  position: absolute;
  top: calc(100% + 16px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 1001;
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 210px;
  padding: 8px;
  border: 1px solid var(--canvas-border-default);
  border-radius: 14px;
  background: var(--canvas-bg-elevated);
  box-shadow: var(--canvas-shadow-md);
  color: var(--canvas-text-primary);
}
.frame-crop-ratio-selector { position: relative; flex: 0 0 auto; }
.frame-crop-ratio-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 76px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--canvas-border-default);
  border-radius: 8px;
  background: var(--canvas-bg-tertiary);
  color: var(--canvas-text-primary);
  cursor: pointer;
  font-size: 12px;
}
.frame-crop-ratio-trigger:hover { background: var(--canvas-border-subtle); }
.frame-crop-ratio-value { white-space: nowrap; }
.frame-crop-ratio-arrow { color: var(--canvas-text-secondary); font-size: 11px; line-height: 1; transform: rotate(180deg); transition: transform .18s ease; }
.frame-crop-ratio-arrow.arrow-up { transform: rotate(0deg); }
.frame-crop-ratio-icon, .frame-crop-ratio-option-icon { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: 0 0 auto; color: currentColor; }
.frame-crop-ratio-icon::before, .frame-crop-ratio-option-icon::before { content: ''; display: block; border: 1.5px solid currentColor; border-radius: 2px; }
.frame-crop-ratio-icon::before { width: 11px; height: 13px; }
.frame-crop-ratio-icon.ratio-icon-default::before { width: 12px; height: 12px; border-style: dashed; }
.frame-crop-ratio-icon.ratio-icon-16-9::before, .frame-crop-ratio-icon.ratio-icon-21-9::before, .frame-crop-ratio-option-icon.ratio-icon-16-9::before, .frame-crop-ratio-option-icon.ratio-icon-21-9::before { width: 15px; height: 9px; }
.frame-crop-ratio-icon.ratio-icon-9-16::before, .frame-crop-ratio-icon.ratio-icon-3-4::before, .frame-crop-ratio-option-icon.ratio-icon-9-16::before, .frame-crop-ratio-option-icon.ratio-icon-3-4::before { width: 9px; height: 14px; }
.frame-crop-ratio-icon.ratio-icon-1-1::before, .frame-crop-ratio-option-icon.ratio-icon-1-1::before { width: 12px; height: 12px; }
.frame-crop-ratio-icon.ratio-icon-4-3::before, .frame-crop-ratio-option-icon.ratio-icon-4-3::before { width: 14px; height: 11px; }
.frame-crop-ratio-menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  display: grid;
  grid-template-columns: repeat(3, minmax(54px, 1fr));
  gap: 6px;
  min-width: 208px;
  padding: 9px;
  transform: translateX(-50%);
  background: var(--canvas-bg-elevated);
  border: 1px solid var(--canvas-border-default);
  border-radius: 12px;
  box-shadow: var(--canvas-shadow-md);
  z-index: 1100;
}
.frame-crop-ratio-menu.dropdown-down { top: calc(100% + 8px); bottom: auto; }
.frame-crop-ratio-title { grid-column: 1 / -1; padding: 2px 4px 4px; color: var(--canvas-text-secondary); font-size: 11px; font-weight: 600; }
.frame-crop-ratio-option {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 38px;
  padding: 5px 4px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--canvas-text-secondary);
  cursor: pointer;
  font-size: 12px;
}
.frame-crop-ratio-option:hover, .frame-crop-ratio-option.active { border-color: var(--canvas-border-default); background: var(--canvas-border-subtle); color: var(--canvas-text-primary); }
.frame-crop-cancel, .frame-crop-confirm {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}
.frame-crop-cancel { background: transparent; color: var(--canvas-text-secondary); }
.frame-crop-cancel:hover { background: var(--canvas-border-subtle); color: var(--canvas-text-primary); }
.frame-crop-size { flex: 1; font-size: 12px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.frame-crop-confirm { background: var(--canvas-text-primary); color: var(--canvas-bg-primary); }
.frame-crop-confirm:disabled, .frame-crop-cancel:disabled { opacity: .45; cursor: not-allowed; }
.frame-crop-cancel:focus-visible, .frame-crop-confirm:focus-visible { outline: 2px solid var(--canvas-text-primary); outline-offset: 2px; }

/* 节点卡片 */
.node-card {
  background: var(--canvas-bg-tertiary, #1a1a1a);
  border: 1px solid var(--canvas-border-subtle, #2a2a2a);
  border-radius: 16px;
  overflow: hidden;
  position: relative;
  display: flex;
  flex-direction: column;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.video-node:hover .node-card {
  border-color: var(--canvas-border-active, #4a4a4a);
}

.video-node.selected .node-card {
  border-color: var(--canvas-accent-primary, #3b82f6);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.2);
}

/* 有输出时 - 无边框设计，自适应内容高度 */
.video-node.has-output .node-card {
  background: transparent;
  border: none;
  overflow: visible;
  padding: 0;
  min-height: auto !important;
  height: auto !important;
}

.video-node.has-output:hover .node-card {
  border-color: transparent;
}

/* 有输出时选中状态 - 保持无边框，只显示视频容器的发光效果 */
.video-node.has-output.selected .node-card {
  background: transparent;
  border: none;
  box-shadow: none;
}

/* ========== 彗星环绕发光特效（生成中） ========== */
.node-card.is-processing {
  position: relative;
  overflow: visible;
}

.comet-border {
  position: absolute;
  inset: -4px;
  width: calc(100% + 8px);
  height: calc(100% + 8px);
  pointer-events: none;
  z-index: 10;
  border-radius: 18px;
}

.comet-path {
  stroke-dasharray: 25 75;
  stroke-dashoffset: 0;
  animation: comet-rotate 2.5s linear infinite;
}

@keyframes comet-rotate {
  from {
    stroke-dashoffset: 100;
  }
  to {
    stroke-dashoffset: 0;
  }
}

/* 处理中的节点边框发光 */
.node-card.is-processing {
  box-shadow: 
    0 0 10px rgba(74, 222, 128, 0.2),
    0 0 20px rgba(74, 222, 128, 0.1),
    inset 0 0 0 1px rgba(74, 222, 128, 0.3);
}

/* 堆叠节点样式 */
.node-card.is-stacked {
  opacity: 0.85;
  transform: scale(0.98);
  transition: opacity 0.3s ease, transform 0.3s ease;
}

.node-card.is-stacked:hover {
  opacity: 1;
  transform: scale(1);
  z-index: 10;
}

/* 主内容区域 */
.node-content {
  flex: 1;
  padding: 16px;
  display: flex;
  flex-direction: column;
  min-height: 200px;
  content-visibility: auto;
  contain-intrinsic-size: 300px 300px;
}

/* 首尾帧预览 */
.frames-preview {
  display: flex;
  gap: 12px;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--canvas-border-subtle, #2a2a2a);
}

.frame-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.frame-item img {
  width: 80px;
  height: 45px;
  object-fit: cover;
  border-radius: 6px;
  background: var(--canvas-bg-secondary, #141414);
}

.frame-label {
  font-size: 11px;
  color: var(--canvas-text-tertiary, #666);
}

/* 预览状态 */
.preview-loading {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 13px;
}

.loading-spinner {
  width: 24px;
  height: 24px;
  border: 2px solid var(--canvas-border-default, #3a3a3a);
  border-top-color: var(--canvas-accent-primary, #3b82f6);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* 生成中请求比例徽标：胶囊标签，与计时文字区分，突出请求的构图比例 */
.loading-aspect-ratio {
  padding: 3px 12px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  color: var(--canvas-text-secondary, #a0a0a0);
  background: var(--canvas-bg-secondary, #1f2937);
  border: 1px solid var(--canvas-border-default, #3a3a3a);
}

.loading-hint {
  font-size: 11px;
  color: var(--canvas-text-tertiary, #666);
}

.progress-percent {
  font-size: 24px;
  font-weight: 600;
  color: var(--canvas-accent-primary, #3b82f6);
  margin: 8px 0;
}

.progress-text {
  font-size: 14px;
  font-weight: 500;
  color: var(--canvas-accent-primary, #4ade80);
  margin: 6px 0;
  opacity: 0.9;
}

.loading-timeout-hint {
  max-width: 260px;
  color: #f59e0b;
  font-size: 11px;
  line-height: 1.4;
  text-align: center;
}

.preview-error {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-align: center;
  padding: 16px 14px;
  margin: 12px;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.error-icon {
  font-size: 24px;
  line-height: 1;
  color: #475569;
}

.error-text {
  font-size: 12px;
  color: #ef4444;
  max-width: 220px;
  line-height: 1.55;
  font-weight: 500;
}

.error-hint {
  font-size: 11px;
  color: var(--canvas-text-secondary, #64748b);
  max-width: 220px;
  line-height: 1.4;
}

.preview-error.content-safety .error-text {
  color: #ef4444;
}

.preview-error.content-safety .error-icon {
  color: #f59e0b;
}

.preview-error.timeout-error .error-text {
  color: #ef4444;
}

.preview-error.duration-error .error-text {
  color: #ef4444;
}

.retry-btn {
  margin-top: 8px;
  padding: 6px 16px;
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 6px;
  background: transparent;
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 12px;
  cursor: pointer;
}

.retry-btn:hover {
  border-color: var(--canvas-accent-primary, #3b82f6);
  color: var(--canvas-accent-primary, #3b82f6);
}

.error-actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}

.retry-fetch-btn {
  margin-top: 10px;
  padding: 6px 14px;
  border: 1px solid rgba(59, 130, 246, 0.5);
  border-radius: 6px;
  background: rgba(59, 130, 246, 0.1);
  color: #60a5fa;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.retry-fetch-btn:hover {
  background: rgba(59, 130, 246, 0.2);
  border-color: #3b82f6;
}

/* ========== 视频工具栏（与 ImageNode 的 image-toolbar 保持一致） ========== */
.video-toolbar {
  position: absolute;
  bottom: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
  background: #2a2a2a;
  border: 1px solid #3a3a3a;
  border-radius: 20px;
  padding: 6px 12px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  z-index: 1000;
  pointer-events: auto;
}

.video-toolbar .toolbar-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border: none;
  background: transparent;
  color: #888;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  transition: background-color 0.15s ease, color 0.15s ease;
  white-space: nowrap;
}

.video-toolbar .toolbar-btn:hover {
  background: #3a3a3a;
  color: #fff;
}

.video-toolbar .toolbar-btn svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.video-toolbar .toolbar-btn.icon-only {
  padding: 6px;
}

.video-toolbar .toolbar-btn.icon-only span {
  display: none;
}

.video-toolbar .toolbar-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.video-toolbar .toolbar-btn.processing {
  background: rgba(139, 92, 246, 0.2);
  color: #a78bfa;
}

.video-toolbar .toolbar-btn .animate-spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.video-toolbar .toolbar-divider {
  width: 1px;
  height: 20px;
  background: #3a3a3a;
  margin: 0 6px;
}

/* ========== 视频输出预览（无边框设计，悬停自动播放） ========== */
.video-output-wrapper {
  position: relative;
  width: 100%;
  border-radius: 12px;
  overflow: hidden;
  background: #000;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.4);
  cursor: pointer;
  transition: box-shadow 0.2s ease;
  /* aspect-ratio 通过 style 绑定动态设置 */
}

/* 选中状态 - 视频容器发光效果 */
.video-node.selected .video-output-wrapper {
  box-shadow: 
    0 4px 20px rgba(0, 0, 0, 0.4),
    0 0 0 2px var(--canvas-accent-primary, #3b82f6),
    0 0 20px rgba(59, 130, 246, 0.3);
}

.video-poster-output {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  background: #000;
  border-radius: 12px;
  -webkit-transform: translateZ(0);
  transform: translateZ(0);
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
}

.video-player-output {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  background: #000;
  border-radius: 12px;
  -webkit-transform: translateZ(0);
  transform: translateZ(0);
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
}

.video-output-wrapper :deep(.video-playback-controls) {
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s ease;
}

.video-output-wrapper:hover :deep(.video-playback-controls),
.video-output-wrapper:focus-within :deep(.video-playback-controls),
.video-node.selected .video-output-wrapper :deep(.video-playback-controls) {
  opacity: 1;
  pointer-events: auto;
}

/* 播放指示器已移除 */

/* 悬浮操作按钮 */
.video-overlay-actions {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  gap: 8px;
  opacity: 0;
  transition: opacity 0.2s ease;
  z-index: 20;
}

.video-output-wrapper:hover .video-overlay-actions,
.video-overlay-actions:focus-within {
  opacity: 1;
}

.video-replace-anchor { position: relative; }
.video-replace-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  width: 148px;
  padding: 5px;
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 10px;
  background: var(--canvas-bg-elevated, #242424);
  box-shadow: var(--canvas-shadow-md);
}
.video-replace-menu button {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px;
  border: 0;
  border-radius: 6px;
  color: var(--canvas-text-primary, #fff);
  background: transparent;
  font-size: 13px;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.video-replace-menu button:hover, .video-replace-menu button:focus-visible { background: var(--canvas-border-subtle, #2a2a2a); }
.video-replace-menu button:focus-visible, .video-replace-anchor > button:focus-visible { outline: 2px solid var(--canvas-text-primary, #fff); outline-offset: 2px; }
.video-replace-anchor > button:disabled { opacity: .45; cursor: not-allowed; }

.overlay-action-btn {
  width: 36px;
  height: 36px;
  background: rgba(0, 0, 0, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  color: white;
  font-size: 16px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s ease, border-color 0.2s ease, transform 0.2s ease;
}

.overlay-action-btn:hover {
  background: rgba(0, 0, 0, 0.9);
  border-color: rgba(255, 255, 255, 0.3);
  transform: scale(1.05);
}

.overlay-action-btn:active {
  transform: scale(0.95);
}

/* ========== 旧版视频预览样式（保留用于其他状态） ========== */
.video-preview {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.video-player {
  width: 100%;
  flex: 1;
  border-radius: 8px;
  background: #000;
}

.video-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.action-btn {
  flex: 1;
  padding: 8px 12px;
  background: var(--canvas-bg-elevated, #242424);
  border: 1px solid var(--canvas-border-subtle, #2a2a2a);
  border-radius: 6px;
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

.action-btn:hover {
  border-color: var(--canvas-accent-primary, #3b82f6);
  color: var(--canvas-text-primary, #fff);
}

/* 已连接等待状态（与 ImageNode 一致） */
.ready-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  text-align: center;
  padding: 20px;
}

.ready-icon {
  font-size: 48px;
  opacity: 0.6;
  color: var(--canvas-text-tertiary, #666);
  display: flex;
  align-items: center;
  justify-content: center;
}

.ready-text {
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 14px;
  max-width: 200px;
}

.prompt-preview {
  color: var(--canvas-text-primary, #fff);
  font-style: italic;
}

.ready-hint {
  color: var(--canvas-text-tertiary, #666);
  font-size: 12px;
}

/* 底部配置面板 - 扁平化设计，与图片节点对齐 */
.config-panel {
  position: absolute;
  top: calc(100% + 12px);
  left: 50%;
  transform: translateX(-50%);
  width: min(max(100%, 780px), 90vw);
  min-width: 0;
  max-width: 90vw;
  background: var(--canvas-bg-elevated, #1e1e1e);
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 12px;
  overflow: visible;
  animation: slideDown 0.2s ease;
  z-index: 1000;
  pointer-events: auto;
}

.config-panel-expanded {
  position: fixed;
  top: 50%;
  left: 50%;
  width: 70vw;
  min-width: 70vw;
  max-width: calc(100vw - 32px);
  height: 70vh;
  max-height: calc(100vh - 32px);
  transform: translate(-50%, -50%) scale(var(--config-panel-scale, 1));
  transform-origin: center center;
  animation: none;
  overflow-y: auto;
  overscroll-behavior: contain;
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.42);
  z-index: 5000;
}

.config-expand-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 30px;
  height: 30px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--canvas-text-secondary, #a0a0a0);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  z-index: 5;
}

.config-expand-btn:hover {
  background: rgba(59, 130, 246, 0.16);
  border-color: rgba(59, 130, 246, 0.45);
  color: var(--canvas-text-primary, #ffffff);
}

.config-panel-expanded .config-expand-btn {
  background: rgba(59, 130, 246, 0.18);
  border-color: rgba(59, 130, 246, 0.5);
  color: var(--canvas-text-primary, #ffffff);
}

.config-panel-expanded .panel-frames {
  padding-right: 48px;
}

.config-panel-expanded .prompt-input {
  min-height: 320px;
  max-height: calc(70vh - 220px);
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(-10px);
  }
  to {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
  }
}

/* 配置面板中的参考图片 */
.panel-frames {
  /* 底部增加一些空间，避免缩略图下方文字被截断 */
  padding: 12px 48px 20px 12px;
  border-bottom: 1px solid var(--canvas-border-subtle, #2a2a2a);
  position: relative;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.panel-frames.drag-over {
  background: rgba(34, 197, 94, 0.1);
  border-color: var(--canvas-accent-success, #22c55e);
}

.panel-frames-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.panel-frames-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--canvas-text-secondary, #888);
  padding: 4px 10px;
  background: var(--canvas-bg-tertiary, #2a2a2a);
  border-radius: 4px;
  border: 0;
  cursor: pointer;
}

.panel-frames-hint {
  font-size: 11px;
  color: var(--canvas-text-tertiary, #666);
}

.panel-frames-list {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

.panel-frame-item {
  position: relative;
  width: 60px;
  height: 60px;
  border-radius: 8px;
  overflow: hidden;
  border: 2px solid var(--canvas-border-default, #3a3a3a);
  cursor: grab;
  transition: border-color 0.2s ease;
  user-select: none;
}

.panel-frame-item:hover {
  border-color: var(--canvas-border-active, #4a4a4a);
}

.panel-frame-item:active {
  cursor: grabbing;
}

.panel-frame-item.dragging {
  opacity: 0.4;
  transform: scale(0.9);
  border-color: var(--canvas-accent-primary, #3b82f6);
  z-index: 10;
}

.panel-frame-item.drag-over {
  transform: scale(1.05);
  border-color: var(--canvas-accent-primary, #3b82f6);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.4);
}

/* 拖拽排序时的位置指示器 */
.panel-frame-item.drag-over::before {
  content: '';
  position: absolute;
  left: -6px;
  top: 0;
  bottom: 0;
  width: 3px;
  background: var(--canvas-accent-primary, #3b82f6);
  border-radius: 2px;
  z-index: 20;
  animation: pulse 0.8s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.panel-frame-item:hover .panel-frame-remove {
  opacity: 1;
}

.panel-frame-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}

/* 视频参考缩略图 */
.panel-frame-video {
  background: var(--canvas-bg-secondary, #1a1a1a);
  cursor: default;
}

.panel-frame-video .video-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}

/* 统一的左上角序号徽章样式（图片/视频共用） */
.panel-frame-label {
  position: absolute;
  top: 4px;
  left: 4px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 10px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 999px;
  text-align: left;
  pointer-events: none;
  z-index: 2;
}

/* 视频缩略图右下角播放图标 */
.panel-frame-play-icon {
  position: absolute;
  bottom: 4px;
  right: 4px;
  width: 18px;
  height: 18px;
  background: rgba(0, 0, 0, 0.7);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  color: #fff;
  pointer-events: none;
  z-index: 2;
}

/* 音频缩略图 */
.panel-frame-audio .audio-thumb {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.3), rgba(168, 85, 247, 0.1));
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
}

.panel-frame-audio .audio-thumb-icon {
  font-size: 22px;
  color: rgba(168, 85, 247, 0.8);
}

.panel-frame-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  background: rgba(239, 68, 68, 0.9);
  color: white;
  font-size: 14px;
  font-weight: 600;
  border-radius: 50%;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.2s;
}

.panel-frame-remove:hover {
  background: #ef4444;
}

.panel-frame-add {
  width: 60px;
  height: 60px;
  border-radius: 8px;
  border: 1px dashed var(--canvas-border-default, #3a3a3a);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  transition: border-color 0.2s ease, background-color 0.2s ease;
  background: transparent;
}

.panel-frame-add:hover {
  border-color: var(--canvas-accent-primary, #3b82f6);
  background: rgba(59, 130, 246, 0.1);
}

.panel-frame-add .add-icon {
  font-size: 20px;
  color: var(--canvas-text-tertiary, #666);
}

.panel-frame-add .add-text {
  font-size: 9px;
  color: var(--canvas-text-tertiary, #666);
}

.panel-frame-add:hover .add-icon,
.panel-frame-add:hover .add-text {
  color: var(--canvas-accent-primary, #3b82f6);
}

.panel-drag-overlay {
  position: absolute;
  inset: 0;
  background: rgba(34, 197, 94, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--canvas-accent-success, #22c55e);
  font-size: 13px;
  font-weight: 500;
  border-radius: 8px;
  pointer-events: none;
}

/* 上下文文字参考区域 */
.context-reference-section {
  padding: 12px;
  border-bottom: 1px solid var(--canvas-border-subtle, #2a2a2a);
  background: rgba(59, 130, 246, 0.05);
}

.context-reference-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.context-reference-icon {
  font-size: 14px;
}

.context-reference-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--canvas-accent-primary, #3b82f6);
}

.context-reference-hint {
  font-size: 11px;
  color: var(--canvas-text-tertiary, #666);
  margin-left: auto;
}

.context-reference-content {
  font-size: 13px;
  line-height: 1.6;
  color: var(--canvas-text-secondary, #a0a0a0);
  background: rgba(0, 0, 0, 0.2);
  border-radius: 8px;
  padding: 10px 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.prompt-section {
  padding: 12px;
  border-bottom: 1px solid var(--canvas-border-subtle, #2a2a2a);
}

.wan3-attachment-toolbar {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  width: fit-content;
  z-index: 120;
}

.wan3-attachment-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  padding: 4px 9px;
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  color: var(--canvas-text-secondary, #a0a0a0);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.wan3-attachment-chip:hover:not(:disabled),
.wan3-attachment-chip.active {
  border-color: rgba(255, 255, 255, 0.32);
  background: rgba(255, 255, 255, 0.14);
  color: var(--canvas-text-primary, #fff);
}

.wan3-attachment-chip:disabled {
  cursor: wait;
  opacity: 0.7;
}

.wan3-attachment-popover {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 121;
  box-sizing: border-box;
  width: min(430px, calc(90vw - 32px));
  padding: 12px;
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 14px;
  background: var(--canvas-bg-elevated, #242424);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.36);
}

.wan3-attachment-file-name,
.wan3-attachment-file-size {
  min-width: 0;
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 11px;
}

.wan3-attachment-file-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--canvas-text-primary, #fff);
}

.wan3-attachment-file-size {
  flex: none;
  color: var(--canvas-text-tertiary, #666);
}

.wan3-document-dropzone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 168px;
  padding: 18px 22px;
  border: 1px dashed rgba(255, 255, 255, 0.22);
  border-radius: 12px;
  color: var(--canvas-text-secondary, #a0a0a0);
  cursor: pointer;
  text-align: center;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.wan3-document-dropzone:hover,
.wan3-document-dropzone.is-drag-over {
  border-color: rgba(255, 255, 255, 0.52);
  background: rgba(255, 255, 255, 0.06);
  color: var(--canvas-text-primary, #fff);
}

.wan3-document-dropzone.is-uploading {
  cursor: wait;
  opacity: 0.72;
}

.wan3-document-upload-icon {
  margin-bottom: 12px;
  color: var(--canvas-text-secondary, #a0a0a0);
}

.wan3-document-upload-title {
  color: var(--canvas-text-primary, #fff);
  font-size: 14px;
  line-height: 1.45;
}

.wan3-document-upload-hint {
  margin-top: 9px;
  color: var(--canvas-text-tertiary, #666);
  font-size: 11px;
  line-height: 1.75;
}

.wan3-document-uploaded {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.wan3-document-uploaded-main,
.wan3-document-uploaded-actions,
.wan3-link-upload-form {
  display: flex;
  align-items: center;
  gap: 8px;
}

.wan3-document-uploaded-main {
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--canvas-border-subtle, #2a2a2a);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.035);
}

.wan3-document-file-icon {
  flex: none;
  color: var(--canvas-text-secondary, #a0a0a0);
}

.wan3-document-uploaded-actions {
  justify-content: flex-end;
}

.wan3-document-action,
.wan3-attachment-remove {
  flex: none;
  border: 0;
  padding: 3px 0;
  background: transparent;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}

.wan3-document-action {
  color: var(--canvas-text-secondary, #a0a0a0);
}

.wan3-document-action:hover {
  color: var(--canvas-text-primary, #fff);
}

.wan3-attachment-remove {
  color: #f87171;
}

.wan3-attachment-remove:hover {
  color: #fca5a5;
}

.wan3-attachment-link-input {
  flex: 1;
  width: 100%;
  min-width: 0;
  min-height: 34px;
  box-sizing: border-box;
  padding: 7px 10px;
  border: 1px solid var(--canvas-border-default, #3a3a3a);
  border-radius: 8px;
  outline: 0;
  background: rgba(0, 0, 0, 0.18);
  color: var(--canvas-text-primary, #fff);
  font: inherit;
  font-size: 12px;
}

.wan3-attachment-link-input:focus {
  border-color: rgba(255, 255, 255, 0.42);
}

.wan3-attachment-link-input::placeholder {
  color: var(--canvas-text-tertiary, #666);
}

.wan3-link-upload-label {
  display: block;
  margin-bottom: 8px;
  color: var(--canvas-text-secondary, #a0a0a0);
  font-size: 12px;
}

.wan3-link-add {
  flex: none;
  min-height: 34px;
  padding: 7px 14px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.1);
  color: var(--canvas-text-primary, #fff);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.wan3-link-add:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, 0.32);
  background: rgba(255, 255, 255, 0.17);
}

.wan3-link-add:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.mode-label {
  font-size: 14px;
  font-weight: 500;
  color: var(--canvas-text-primary, #fff);
  margin-bottom: 8px;
}

.prompt-input {
  position: relative;
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 63px;
  max-height: min(50vh, 420px);
  padding: 8px 10px;
  background: transparent;
  border: none;
  outline: none;
  color: var(--canvas-text-primary, #fff);
  font-size: 14px;
  line-height: 1.5;
  resize: vertical;
  overflow-y: auto;
  font-family: inherit;
  caret-color: var(--canvas-text-primary, #fff);
  cursor: text;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  word-break: break-word;
  user-select: text;
  -webkit-user-select: text;
  scrollbar-width: thin;
  scrollbar-color: rgba(150, 150, 150, 0.6) rgba(60, 60, 60, 0.3);
}

.prompt-input.is-empty:empty::before {
  content: attr(data-placeholder);
  position: absolute;
  top: 8px;
  left: 10px;
  right: 10px;
  color: var(--canvas-text-placeholder, #4a4a4a);
  pointer-events: none;
  white-space: pre-wrap;
}

.prompt-input::-webkit-scrollbar {
  width: 6px;
}

.prompt-input::-webkit-scrollbar-track {
  background: rgba(60, 60, 60, 0.3);
  border-radius: 3px;
}

.prompt-input::-webkit-scrollbar-thumb {
  background: rgba(150, 150, 150, 0.6);
  border-radius: 3px;
}

.prompt-input::-webkit-scrollbar-thumb:hover {
  background: rgba(180, 180, 180, 0.8);
}

.prompt-input::-webkit-scrollbar-thumb:active {
  background: rgba(200, 200, 200, 0.9);
}

.config-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-top: 1px solid var(--canvas-border-subtle, #2a2a2a);
  gap: 12px;
  flex-wrap: nowrap;
  min-height: 48px;
}

.config-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  min-width: 0;
}

.config-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  min-width: 0;
}

/* 模型选择器（自定义下拉框）- 扁平化设计 */
.heygen-flow-control { display: flex; align-items: center; min-width: 0; color: var(--canvas-text-secondary, #a0a0a0); font-size: 12px; }
.heygen-channel-stack { display: grid; grid-template-columns: max-content minmax(0, 1fr); column-gap: 6px; row-gap: 3px; min-width: 0; }
.heygen-channel-row { display: contents; }
.heygen-field-label { grid-column: 1; grid-row: 1; align-self: center; color: var(--canvas-text-secondary, #a0a0a0); white-space: nowrap; }
.heygen-channel-selector { position: relative; z-index: 109; grid-column: 2; grid-row: 1; }
.heygen-channel-trigger { min-width: 112px; max-width: 160px; }
.heygen-channel-dropdown-panel { min-width: 180px; }
.heygen-flow-channel { grid-column: 2; grid-row: 1; align-self: center; color: var(--canvas-text-muted, #888); white-space: nowrap; }
.heygen-channel-input-hint { margin-top: 6px; padding: 9px 12px 2px; border-top: 1px solid var(--canvas-border-subtle, #2a2a2a); color: var(--canvas-text-muted, #888); font-size: 11px; line-height: 1.4; }
.model-selector-custom {
  position: relative;
  z-index: 100;
  flex: 1 1 150px;
  min-width: 0;
}

.model-selector-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease;
  min-height: 32px;
}

.model-selector-trigger:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.15);
}

.model-selector-trigger.input-disabled {
  opacity: 0.5;
  filter: grayscale(1);
}

.model-dropdown-item.input-disabled {
  opacity: 0.5;
  filter: grayscale(1);
  cursor: not-allowed;
}

.generate-btn.input-disabled {
  filter: grayscale(1);
}

.model-icon {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
  line-height: 1;
  filter: grayscale(1);
}

.model-name {
  color: rgba(255, 255, 255, 0.9);
  font-size: 12px;
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.select-arrow {
  color: rgba(255, 255, 255, 0.5);
  font-size: 9px;
  margin-left: auto;
  transition: transform 0.2s;
}

.select-arrow.arrow-up {
  transform: rotate(180deg);
}

/* 下拉列表 - 黑曜石质感（暗色模式） */
.model-dropdown-list {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  min-width: 220px;
  max-height: 360px;
  overflow-y: auto;
  background: linear-gradient(135deg, rgba(18, 18, 22, 0.95), rgba(28, 28, 35, 0.92));
  backdrop-filter: blur(20px) saturate(1.2);
  -webkit-backdrop-filter: blur(20px) saturate(1.2);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  padding: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  z-index: 1000;
}

/* 向上展开时的样式 */
.model-dropdown-list.dropdown-up {
  top: auto;
  bottom: calc(100% + 4px);
}

/* 黑白灰滚动条样式 */
.model-dropdown-list::-webkit-scrollbar {
  width: 6px;
}

.model-dropdown-list::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.02);
  border-radius: 3px;
}

.model-dropdown-list::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.15);
  border-radius: 3px;
  transition: background 0.2s;
}

.model-dropdown-list::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.25);
}

.model-dropdown-list::-webkit-scrollbar-thumb:active {
  background: rgba(255, 255, 255, 0.35);
}

.model-dropdown-item {
  padding: 12px 14px;
  margin-bottom: 0;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.model-dropdown-item:last-child {
  margin-bottom: 0;
  border-bottom: 0;
}

.model-dropdown-item:hover {
  background: rgba(255, 255, 255, 0.05);
  border-bottom-color: rgba(255, 255, 255, 0.08);
}

.model-dropdown-item.active {
  background: rgba(255, 255, 255, 0.07);
  border-bottom-color: rgba(255, 255, 255, 0.1);
  box-shadow: none;
}

.model-item-main {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.model-item-icon {
  width: 42px;
  height: 42px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  color: rgba(255, 255, 255, 0.78);
  font-size: 18px;
  font-weight: 700;
  line-height: 1;
  filter: grayscale(1);
}

.model-item-content {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

.model-item-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  margin-left: 8px;
}

.model-item-label {
  color: rgba(255, 255, 255, 0.9);
  font-size: 16px;
  font-weight: 700;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-item-points {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.6);
  background: rgba(255, 255, 255, 0.08);
  padding: 2px 6px;
  border-radius: 4px;
}

.model-item-desc {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
  line-height: 1.4;
  white-space: normal;
}

/* 📊 模型成功率信号指示器 */
.model-signal-indicator {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  justify-content: flex-end;
  width: 54px;
}

.signal-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
}

.signal-bars .bar {
  width: 3px;
  border-radius: 1px;
  background: rgba(107, 114, 128, 0.3);
  transition: background-color 0.2s ease;
}

.signal-bars .bar-1 { height: 4px; }
.signal-bars .bar-2 { height: 7px; }
.signal-bars .bar-3 { height: 10px; }
.signal-bars .bar-4 { height: 14px; }

.signal-percent {
  font-size: 10px;
  font-weight: 600;
  min-width: 28px;
  text-align: right;
}

.model-duration-text {
  flex-basis: 100%;
  font-size: 10px;
  line-height: 1;
  color: #9ca3af;
  text-align: right;
}

/* 优秀 >= 95%：绿色 */
.model-signal-indicator.excellent .bar.active {
  background: #22c55e;
  box-shadow: 0 0 4px rgba(34, 197, 94, 0.4);
}
.model-signal-indicator.excellent .signal-percent {
  color: #22c55e;
}

/* 良好 80-95%：黄色 */
.model-signal-indicator.good .bar.active {
  background: #eab308;
  box-shadow: 0 0 4px rgba(234, 179, 8, 0.4);
}
.model-signal-indicator.good .signal-percent {
  color: #eab308;
}

/* 较差 < 80%：红色 */
.model-signal-indicator.poor .bar.active {
  background: #ef4444;
  box-shadow: 0 0 4px rgba(239, 68, 68, 0.4);
}
.model-signal-indicator.poor .signal-percent {
  color: #ef4444;
}

/* 无数据：灰色 */
.model-signal-indicator.none .signal-percent {
  color: #6b7280;
}

/* 下拉动画 */
.dropdown-fade-enter-active,
.dropdown-fade-leave-active {
  transition: all 0.2s ease;
}

.dropdown-fade-enter-from,
.dropdown-fade-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}

.model-dropdown-list.dropdown-up.dropdown-fade-enter-from,
.model-dropdown-list.dropdown-up.dropdown-fade-leave-to {
  transform: translateY(8px);
}

/* 兼容旧样式名称 */
.model-item-name {
  color: var(--canvas-text-primary, #ffffff);
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 2px;
}

.model-item-desc {
  color: var(--canvas-text-tertiary, #888);
  font-size: 11px;
  line-height: 1.4;
  white-space: normal;
  word-break: break-word;
}

/* 下拉面板滚动条 */
.model-dropdown-panel::-webkit-scrollbar {
  width: 5px;
}

.model-dropdown-panel::-webkit-scrollbar-track {
  background: transparent;
}

.model-dropdown-panel::-webkit-scrollbar-thumb {
  background: var(--canvas-border-default, #3a3a3a);
  border-radius: 3px;
}

.model-dropdown-panel::-webkit-scrollbar-thumb:hover {
  background: var(--canvas-border-active, #4a4a4a);
}

/* 视频模式选择器：参考底部工具栏的深色浮层风格 */
.video-mode-selector {
  position: relative;
  z-index: 110;
}

.video-mode-trigger {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 32px;
  max-width: 170px;
  padding: 5px 10px;
  color: rgba(255, 255, 255, 0.92);
  background: rgba(255, 255, 255, 0.09);
  border: 1px solid transparent;
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease;
}

.video-mode-trigger:hover {
  background: rgba(255, 255, 255, 0.13);
  border-color: rgba(255, 255, 255, 0.08);
}

.video-mode-option-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  color: rgba(255, 255, 255, 0.78);
  line-height: 1;
}

.video-mode-option-icon::before {
  display: block;
  line-height: 1;
}

.mode-icon-text::before {
  content: 'T';
  width: 14px;
  height: 14px;
  border: 1.5px solid currentColor;
  border-radius: 2px;
  font-size: 9px;
  font-weight: 700;
  line-height: 12px;
  text-align: center;
}

.mode-icon-image::before {
  content: '▱';
  font-size: 18px;
  transform: rotate(90deg);
}

.mode-icon-frames::before {
  content: '▶';
  font-size: 14px;
}

.mode-icon-video::before {
  content: '▷';
  width: 14px;
  height: 14px;
  border: 1.5px solid currentColor;
  border-radius: 3px;
  font-size: 9px;
  line-height: 11px;
  text-align: center;
}

.mode-icon-reference::before {
  content: '✦';
  font-size: 15px;
}

.mode-icon-audio::before {
  content: '♪';
  font-size: 17px;
  font-weight: 600;
}

.mode-icon-pro::before {
  content: '✦';
  font-size: 13px;
}

.mode-icon-motion::before {
  content: '↑';
  font-size: 17px;
  font-weight: 600;
}

.mode-icon-default::before {
  content: '□';
  font-size: 16px;
}

.video-mode-trigger-value {
  min-width: 0;
  overflow: hidden;
  color: inherit;
  font-size: 12px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video-mode-trigger-arrow {
  flex-shrink: 0;
  margin-left: 2px;
  color: rgba(255, 255, 255, 0.52);
  font-size: 11px;
  line-height: 1;
  transform: rotate(180deg);
  transition: transform 0.18s ease;
}

.video-mode-trigger-arrow.arrow-up {
  transform: rotate(0deg);
}

.video-mode-dropdown-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 210px;
  padding: 10px;
  overflow: hidden;
  background: #252525;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 14px;
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.46), inset 0 1px 0 rgba(255, 255, 255, 0.03);
  z-index: 1100;
}

.video-mode-dropdown-panel.dropdown-up {
  top: auto;
  bottom: calc(100% + 6px);
}

.video-mode-dropdown-title {
  padding: 6px 8px 8px;
  color: rgba(255, 255, 255, 0.42);
  font-size: 11px;
  font-weight: 600;
}

.video-mode-dropdown-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 40px;
  padding: 9px 12px;
  color: rgba(255, 255, 255, 0.58);
  font-size: 13px;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 9px;
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}

.video-mode-dropdown-item:hover:not(:disabled) {
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.07);
}

.video-mode-dropdown-item.active {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.18);
}

.video-mode-dropdown-item.active .video-mode-option-icon {
  color: #ffffff;
}

.video-mode-dropdown-item:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

/* 比例选择器：复用视频模式的自定义浮层 */
.ratio-selector {
  position: relative;
  z-index: 109;
}

.ratio-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  color: rgba(255, 255, 255, 0.78);
  line-height: 1;
}

.ratio-icon::before {
  content: '';
  display: block;
  border: 1.5px solid currentColor;
  border-radius: 2px;
}

.ratio-icon-landscape::before {
  width: 15px;
  height: 10px;
}

.ratio-icon-portrait::before {
  width: 10px;
  height: 15px;
}

.ratio-icon-square::before {
  width: 13px;
  height: 13px;
}

.ratio-icon-3-4::before {
  width: 11px;
  height: 14px;
}

.ratio-icon-4-3::before {
  width: 14px;
  height: 11px;
}

.ratio-mode-trigger {
  max-width: none;
}

/* 参数选择芯片 - 扁平化设计 */
.param-chip {
  padding: 4px 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 11px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  user-select: none;
  min-height: 32px;
  display: flex;
  align-items: center;
}

.param-chip:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.9);
}

.param-chip.active {
  background: rgba(59, 130, 246, 0.15);
  border-color: rgba(59, 130, 246, 0.4);
  color: rgba(59, 130, 246, 0.9);
}

.param-chip-group {
  display: flex;
  gap: 6px;
}

.duration-select-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.duration-select-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
  white-space: nowrap;
}

.duration-select {
  flex: 1;
  padding: 4px 8px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 12px;
  cursor: pointer;
  outline: none;
  transition: border-color 0.2s ease;
  appearance: auto;
}

.duration-select:hover {
  border-color: rgba(255, 255, 255, 0.2);
}

.duration-select:focus {
  border-color: rgba(59, 130, 246, 0.5);
}

.duration-select option {
  background: #1a1a2e;
  color: rgba(255, 255, 255, 0.9);
}

/* ==================== Seedance 2.0 模式选择器 ==================== */
.sd2-mode-section {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.sd2-mode-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.sd2-mode-title {
  font-size: 12px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.7);
}

.sd2-mode-current {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.4);
}

.sd2-mode-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  margin-bottom: 8px;
}

.sd2-mode-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 4px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.sd2-mode-btn:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.2);
}

.sd2-mode-btn.active {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.4);
}

.sd2-mode-label {
  font-size: 11px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.5);
  white-space: nowrap;
}

.sd2-mode-btn.active .sd2-mode-label {
  color: rgba(255, 255, 255, 0.95);
}

.sd2-mode-desc {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.35);
  margin-bottom: 4px;
}

.sd2-mode-warn {
  font-size: 10px;
  color: #d97706;
  margin-top: 4px;
}

.sd2-mode-billing-note {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.4);
  margin-top: 4px;
}

/* O1 选项行（保留原声等） */
.sd2-o1-option-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.sd2-o1-option-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
  white-space: nowrap;
}

.sd2-o1-option-btns {
  display: flex;
  gap: 4px;
}

.sd2-mode-btn-sm {
  padding: 4px 8px !important;
  font-size: 10px !important;
}

/* Seedance 2.0 模式 - 白昼模式 */
:root.canvas-theme-light .sd2-mode-section {
  border-top-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .sd2-mode-title {
  color: rgba(0, 0, 0, 0.6);
}

:root.canvas-theme-light .sd2-mode-current {
  color: rgba(0, 0, 0, 0.35);
}

:root.canvas-theme-light .sd2-mode-btn {
  border-color: rgba(0, 0, 0, 0.1);
  background: transparent;
}

:root.canvas-theme-light .sd2-mode-btn:hover {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.18);
}

:root.canvas-theme-light .sd2-mode-btn.active {
  background: rgba(0, 0, 0, 0.08);
  border-color: rgba(0, 0, 0, 0.3);
}

:root.canvas-theme-light .sd2-mode-label {
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .sd2-mode-btn.active .sd2-mode-label {
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .sd2-mode-desc {
  color: rgba(0, 0, 0, 0.3);
}

:root.canvas-theme-light .sd2-o1-option-label {
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .panel-frame-audio .audio-thumb {
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.2), rgba(168, 85, 247, 0.08));
}

:root.canvas-theme-light .panel-frame-audio .audio-thumb-icon {
  color: rgba(168, 85, 247, 0.7);
}

/* Vidu 错峰模式开关 */
.off-peak-toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  user-select: none;
  min-height: 32px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.6);
}

.off-peak-toggle input {
  display: none;
}

.off-peak-toggle:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.15);
}

.off-peak-toggle.active {
  background: rgba(99, 102, 241, 0.15);
  border-color: rgba(99, 102, 241, 0.4);
  color: rgb(165, 180, 252);
}

.off-peak-toggle .toggle-icon {
  font-size: 12px;
  line-height: 1;
}

/* Vidu 清晰度切换 */
.resolution-chip {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 12px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  user-select: none;
  min-height: 32px;
  font-size: 11px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.6);
}

.resolution-chip:hover {
  border-color: rgba(255, 255, 255, 0.35);
  color: rgba(255, 255, 255, 0.8);
}

.resolution-chip.is-720p {
  background: rgba(16, 185, 129, 0.12);
  border-color: rgba(16, 185, 129, 0.5);
  color: rgb(110, 231, 183);
}

.vectorengine-resolution-options {
  display: flex;
  gap: 4px;
}

.vectorengine-resolution-btn {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: var(--canvas-text-secondary, rgba(255, 255, 255, 0.62));
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.vectorengine-resolution-btn:hover,
.vectorengine-resolution-btn.active {
  border-color: rgba(255, 255, 255, 0.45);
  background: rgba(255, 255, 255, 0.14);
  color: #ffffff;
}

/* 白昼模式 - 清晰度切换 */
:root.canvas-theme-light .video-node .resolution-chip {
  background: transparent;
  border-color: rgba(0, 0, 0, 0.2);
  color: rgba(0, 0, 0, 0.6);
}

:root.canvas-theme-light .video-node .resolution-chip:hover {
  border-color: rgba(0, 0, 0, 0.35);
  color: rgba(0, 0, 0, 0.8);
}

:root.canvas-theme-light .video-node .resolution-chip.is-720p {
  background: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.45);
  color: rgb(5, 150, 105);
}

:root.canvas-theme-light .vectorengine-resolution-btn {
  border-color: rgba(0, 0, 0, 0.12);
  background: rgba(0, 0, 0, 0.03);
  color: #57534e;
}

:root.canvas-theme-light .vectorengine-resolution-btn:hover,
:root.canvas-theme-light .vectorengine-resolution-btn.active {
  border-color: rgba(0, 0, 0, 0.32);
  background: rgba(0, 0, 0, 0.1);
  color: #111827;
}

.off-peak-toggle .toggle-text {
  font-weight: 500;
}

/* 白昼模式 - 错峰开关 */
:root.canvas-theme-light .video-node .off-peak-toggle {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .video-node .off-peak-toggle:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.15);
}

:root.canvas-theme-light .video-node .off-peak-toggle.active {
  background: rgba(99, 102, 241, 0.1);
  border-color: rgba(99, 102, 241, 0.4);
  color: #6366f1;
}

.count-display {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.7);
  font-weight: 500;
}

.count-display.clickable {
  cursor: pointer;
  padding: 4px 10px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.1);
  transition: background-color 0.2s ease, border-color 0.2s ease;
  min-height: 32px;
  display: flex;
  align-items: center;
}

.count-display.clickable:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(59, 130, 246, 0.4);
  color: rgba(59, 130, 246, 0.9);
}

/* 积分消耗显示 - 黑白灰风格 */
.points-cost-display {
  font-size: 13px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.7);
  background: rgba(255, 255, 255, 0.08);
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  white-space: nowrap;
}

.points-multiplier-chip {
  margin-left: 6px;
  color: rgba(251, 191, 36, 0.95);
}

.generate-btn {
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--canvas-accent-primary, #3b82f6);
  border: none;
  color: white;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;
}

.generate-btn:hover:not(:disabled) {
  transform: scale(1.05);
  box-shadow: 0 0 16px rgba(59, 130, 246, 0.5);
}

.generate-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-arrow {
  stroke: white;
}

.btn-loading {
  font-size: 14px;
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
/* Handle 现已移入 node-wrapper，直接居中对齐 */
:deep(.vue-flow__handle.target) {
  left: -34px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
}

:deep(.vue-flow__handle.source) {
  right: -34px !important;
  top: 50% !important;
  transform: translateY(-50%) !important;
}

/* Resize 时禁用过渡，防止连线错位 */
.video-node.resizing .node-card {
  transition: none !important;
}

/* 添加按钮 */
.node-add-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.25);
  color: rgba(255, 255, 255, 0.5);
  font-size: 22px;
  font-weight: 300;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transition: opacity 0.2s ease;
  z-index: 10;
}

.node-wrapper:hover .node-add-btn,
.video-node.selected .node-add-btn {
  opacity: 1;
}

.node-add-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.4);
  color: rgba(255, 255, 255, 0.9);
  transform: translateY(-50%) scale(1.1);
}

.node-add-btn-left {
  left: -52px;
}

.node-add-btn-right {
  right: -52px;
}

/* Resize Handles */
.resize-handle {
  position: absolute;
  opacity: 0;
  transition: opacity 0.2s ease;
  z-index: 20;
}

.node-card:hover .resize-handle {
  opacity: 1;
}

.resize-handle-right {
  right: -2px;
  top: 0;
  width: 4px;
  height: 100%;
  cursor: ew-resize;
}

.resize-handle-right:hover {
  background: var(--canvas-accent-primary, #3b82f6);
}

.resize-handle-bottom {
  bottom: -2px;
  left: 0;
  width: 100%;
  height: 4px;
  cursor: ns-resize;
}

.resize-handle-bottom:hover {
  background: var(--canvas-accent-primary, #3b82f6);
}

.resize-handle-corner {
  right: 0;
  bottom: 0;
  width: 12px;
  height: 12px;
  cursor: nwse-resize;
  background: var(--canvas-accent-primary, #3b82f6);
  border-radius: 2px;
}

/* 隐藏的文件输入 - 使用更可靠的隐藏方式 */
.hidden-file-input {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  opacity: 0;
  overflow: hidden;
  z-index: -1;
}

/* ========== 全屏预览模态框 ========== */
.fullscreen-preview-overlay {
  position: fixed;
  inset: 0;
  background: #000;
  display: flex;
  flex-direction: column;
  z-index: 10000;
  animation: fadeIn 0.2s ease;
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.fullscreen-preview-container {
  position: relative;
  flex: 1;
  min-height: 0;
}

.fullscreen-preview-header {
  display: flex;
  flex: 0 0 56px;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  color: #f7f7f7;
  background: #111;
  border-bottom: 1px solid #252525;
  font-size: 14px;
}

.fullscreen-video {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
}

.fullscreen-close-btn {
  width: 32px;
  height: 32px;
  background: transparent;
  border: 0;
  border-radius: 50%;
  color: #aaa;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.2s ease;
}

.fullscreen-close-btn:hover, .fullscreen-close-btn:focus-visible { background: rgba(255, 255, 255, 0.12); color: #fff; }

/* 两栏厂商+模型布局 */
.model-dropdown-list.vendor-layout {
  display: flex;
  /* 两栏模型卡片保持图 2 的参考宽度，避免按标题长度忽宽忽窄。 */
  width: min(560px, calc(100vw - 32px));
  min-width: min(560px, calc(100vw - 32px));
  max-width: calc(100vw - 32px);
  max-height: 360px;
  overflow: hidden;
  border-radius: 12px;
}

/* 左栏：厂商列表 - 黑曜石质感 */
.vendor-column {
  width: 88px;
  flex-shrink: 0;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
  overflow-y: auto;
  background: linear-gradient(180deg, rgba(22, 22, 28, 0.6), rgba(15, 15, 20, 0.8));
}

.vendor-column::-webkit-scrollbar { width: 4px; }
.vendor-column::-webkit-scrollbar-track { background: transparent; }
.vendor-column::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 2px; }

.vendor-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  cursor: pointer;
  transition: all 0.2s ease;
  border-bottom: 1px solid rgba(255,255,255,0.03);
}

.vendor-item:hover {
  background: rgba(255, 255, 255, 0.06);
}

.vendor-item.active {
  background: linear-gradient(135deg, rgba(139, 92, 246, 0.15), rgba(139, 92, 246, 0.08));
  border-right: 2px solid rgba(139, 92, 246, 0.6);
}

.vendor-logo {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03));
  border: 1px solid rgba(255, 255, 255, 0.06);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
  transition: all 0.2s ease;
}

.vendor-item.active .vendor-logo {
  background: linear-gradient(135deg, rgba(139, 92, 246, 0.2), rgba(139, 92, 246, 0.08));
  border-color: rgba(139, 92, 246, 0.3);
}

.vendor-logo-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 9px;
}

.vendor-logo-text {
  font-size: 14px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.75);
  line-height: 1;
}

.vendor-item.active .vendor-logo-text {
  color: rgba(200, 180, 255, 0.95);
}

.vendor-name {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.5);
  text-align: center;
  word-break: break-all;
  line-height: 1.2;
  max-width: 72px;
}

.vendor-item.active .vendor-name {
  color: rgba(200, 180, 255, 0.9);
}

/* 右栏：模型列表 */
.model-column {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
}

.model-column::-webkit-scrollbar { width: 4px; }
.model-column::-webkit-scrollbar-track { background: transparent; }
.model-column::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 2px; }

</style>

<!-- 白昼模式样式（非 scoped） -->
<style>
html.canvas-theme-light .seedance-draft-card h3,
html.canvas-theme-light .seedance-draft-options button {
  color: rgba(0, 0, 0, 0.56);
  border-color: rgba(0, 0, 0, 0.2);
}

html.canvas-theme-light .seedance-draft-options button:hover {
  color: rgba(0, 0, 0, 0.85);
  background: rgba(0, 0, 0, 0.06);
}

html.canvas-theme-light .seedance-draft-options button.active {
  color: rgba(0, 0, 0, 0.92);
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.78);
}

/* ========================================
   VideoNode 白昼模式样式适配
   ======================================== */

/* 节点卡片 - 白昼模式（无边框设计） */
:root.canvas-theme-light .video-node .node-card {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .video-node:hover .node-card {
  border-color: rgba(0, 0, 0, 0.15);
}

:root.canvas-theme-light .video-node.selected .node-card {
  border-color: rgba(59, 130, 246, 0.5);
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15);
}

:root.canvas-theme-light .video-node .config-panel {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12) !important;
}

:root.canvas-theme-light .config-panel-expanded {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 22px 70px rgba(0, 0, 0, 0.18) !important;
}

:root.canvas-theme-light .config-panel-expanded .config-expand-btn {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.25);
  color: #2563eb;
}

:root.canvas-theme-light .config-panel-expanded .panel-frames,
:root.canvas-theme-light .config-panel-expanded .config-row,
:root.canvas-theme-light .config-panel-expanded .sora2-collapse-trigger,
:root.canvas-theme-light .config-panel-expanded .sora2-advanced-options {
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .config-panel-expanded .panel-frames-label {
  color: #57534e;
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .config-panel-expanded .panel-frames-hint,
:root.canvas-theme-light .config-panel-expanded .sora2-collapse-trigger,
:root.canvas-theme-light .config-panel-expanded .prompt-tag-hint {
  color: #78716c;
}

:root.canvas-theme-light .config-panel-expanded .panel-frame-add {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.1);
  color: #78716c;
}

:root.canvas-theme-light .config-panel-expanded .panel-frame-add:hover {
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.15);
  color: #57534e;
}

:root.canvas-theme-light .config-panel-expanded .context-reference-section {
  background: rgba(59, 130, 246, 0.06);
}

:root.canvas-theme-light .config-panel-expanded .context-reference-label {
  color: #2563eb;
}

:root.canvas-theme-light .config-panel-expanded .context-reference-hint {
  color: #78716c;
}

:root.canvas-theme-light .config-panel-expanded .context-reference-content {
  background: rgba(0, 0, 0, 0.03);
  color: #57534e;
}

:root.canvas-theme-light .config-panel-expanded .prompt-input,
:root.canvas-theme-light .config-panel-expanded .prompt-media-tag,
:root.canvas-theme-light .config-panel-expanded .model-name,
:root.canvas-theme-light .config-panel-expanded .model-item-label {
  color: #1c1917;
}

:root.canvas-theme-light .config-panel-expanded .prompt-input {
  scrollbar-color: rgba(120, 120, 120, 0.5) rgba(200, 200, 200, 0.3);
}

:root.canvas-theme-light .config-panel-expanded .prompt-input.is-empty:empty::before,
:root.canvas-theme-light .config-panel-expanded .model-item-desc,
:root.canvas-theme-light .config-panel-expanded .sora2-tag-count {
  color: #78716c;
}

:root.canvas-theme-light .config-panel-expanded .prompt-input::-webkit-scrollbar-track {
  background: rgba(200, 200, 200, 0.3);
}

:root.canvas-theme-light .config-panel-expanded .prompt-input::-webkit-scrollbar-thumb {
  background: rgba(120, 120, 120, 0.5);
}

:root.canvas-theme-light .config-panel-expanded .prompt-input::-webkit-scrollbar-thumb:hover {
  background: rgba(100, 100, 100, 0.7);
}

:root.canvas-theme-light .config-panel-expanded .model-selector-trigger,
:root.canvas-theme-light .config-panel-expanded .ratio-mode-trigger,
:root.canvas-theme-light .config-panel-expanded .duration-select,
:root.canvas-theme-light .config-panel-expanded .count-display.clickable,
:root.canvas-theme-light .config-panel-expanded .param-chip,
:root.canvas-theme-light .config-panel-expanded .sora2-style-tag,
:root.canvas-theme-light .config-panel-expanded .kling-camera-type-btn,
:root.canvas-theme-light .config-panel-expanded .kling-camera-config-btn {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #57534e;
}

:root.canvas-theme-light .config-panel-expanded .model-selector-trigger:hover,
:root.canvas-theme-light .config-panel-expanded .ratio-mode-trigger:hover,
:root.canvas-theme-light .config-panel-expanded .duration-select:hover,
:root.canvas-theme-light .config-panel-expanded .count-display.clickable:hover,
:root.canvas-theme-light .config-panel-expanded .param-chip:hover,
:root.canvas-theme-light .config-panel-expanded .sora2-style-tag:hover,
:root.canvas-theme-light .config-panel-expanded .kling-camera-type-btn:hover,
:root.canvas-theme-light .config-panel-expanded .kling-camera-config-btn:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.15);
}

:root.canvas-theme-light .config-panel-expanded .select-arrow,
:root.canvas-theme-light .config-panel-expanded .ratio-icon,
:root.canvas-theme-light .config-panel-expanded .points-cost-display,
:root.canvas-theme-light .config-panel-expanded .duration-select-label,
:root.canvas-theme-light .config-panel-expanded .count-display,
:root.canvas-theme-light .config-panel-expanded .kling-slider-label,
:root.canvas-theme-light .config-panel-expanded .kling-slider-hint,
:root.canvas-theme-light .config-panel-expanded .seedance-sound-hint {
  color: #78716c;
}

:root.canvas-theme-light .config-panel-expanded .duration-select {
  color: #1c1917;
}

:root.canvas-theme-light .config-panel-expanded .duration-select option {
  background: #ffffff;
  color: #1c1917;
}

:root.canvas-theme-light .config-panel-expanded .duration-select:focus {
  border-color: rgba(59, 130, 246, 0.5);
}

:root.canvas-theme-light .config-panel-expanded .count-display.clickable:hover {
  border-color: rgba(59, 130, 246, 0.4);
  color: #2563eb;
}

:root.canvas-theme-light .config-panel-expanded .points-cost-display {
  color: #b45309;
  background: rgba(245, 158, 11, 0.1);
  border-color: rgba(245, 158, 11, 0.2);
}

:root.canvas-theme-light .config-panel-expanded .param-chip.active,
:root.canvas-theme-light .config-panel-expanded .sora2-style-tag.selected,
:root.canvas-theme-light .config-panel-expanded .kling-camera-type-btn.active,
:root.canvas-theme-light .config-panel-expanded .kling-camera-config-btn.active {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.4);
  color: #2563eb;
}

:root.canvas-theme-light .config-panel-expanded .sora2-collapse-trigger:hover {
  color: #57534e;
  background: rgba(0, 0, 0, 0.03);
}

:root.canvas-theme-light .config-panel-expanded .sora2-advanced-options {
  background: rgba(0, 0, 0, 0.03);
}

:root.canvas-theme-light .config-panel-expanded .sora2-option-label {
  color: #44403c;
}

:root.canvas-theme-light .config-panel-expanded .sora2-toggle-slider {
  background-color: #d6d3d1;
}

:root.canvas-theme-light .config-panel-expanded .sora2-toggle-slider:before {
  background-color: #78716c;
}

:root.canvas-theme-light .config-panel-expanded .kling-camera-tip {
  background: rgba(59, 130, 246, 0.06);
  border-color: rgba(59, 130, 246, 0.18);
  color: #57534e;
}

:root.canvas-theme-light .video-node .panel-frames {
  border-bottom-color: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .video-node .panel-frames-label {
  color: #57534e;
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .video-node .panel-frames-hint {
  color: #a8a29e;
}

/* 上下文文字参考 - 白昼模式 */
:root.canvas-theme-light .video-node .context-reference-section {
  background: rgba(59, 130, 246, 0.06);
}

:root.canvas-theme-light .video-node .context-reference-label {
  color: #3b82f6;
}

:root.canvas-theme-light .video-node .context-reference-hint {
  color: #a8a29e;
}

:root.canvas-theme-light .video-node .context-reference-content {
  background: rgba(0, 0, 0, 0.03);
  color: #57534e;
}

:root.canvas-theme-light .video-node .prompt-input {
  color: #1c1917;
  scrollbar-color: rgba(120, 120, 120, 0.5) rgba(200, 200, 200, 0.3);
}

:root.canvas-theme-light .video-node .prompt-media-tag {
  color: #1c1917;
}

:root.canvas-theme-light .video-node .prompt-input.is-empty:empty::before {
  color: #a8a29e;
}

:root.canvas-theme-light .video-node .wan3-attachment-chip {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.1);
  color: #78716c;
}

:root.canvas-theme-light .video-node .wan3-attachment-chip:hover:not(:disabled),
:root.canvas-theme-light .video-node .wan3-attachment-chip.active {
  border-color: rgba(0, 0, 0, 0.25);
  background: rgba(0, 0, 0, 0.08);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .wan3-attachment-popover {
  border-color: rgba(0, 0, 0, 0.08);
  background: #fff;
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .video-node .wan3-attachment-file-name,
:root.canvas-theme-light .video-node .wan3-attachment-link-input {
  color: #1c1917;
}

:root.canvas-theme-light .video-node .wan3-document-dropzone {
  border-color: rgba(0, 0, 0, 0.18);
  color: #78716c;
}

:root.canvas-theme-light .video-node .wan3-document-dropzone:hover,
:root.canvas-theme-light .video-node .wan3-document-dropzone.is-drag-over {
  border-color: rgba(0, 0, 0, 0.38);
  background: rgba(0, 0, 0, 0.035);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .wan3-document-upload-title,
:root.canvas-theme-light .video-node .wan3-document-action:hover {
  color: #1c1917;
}

:root.canvas-theme-light .video-node .wan3-document-uploaded-main {
  border-color: rgba(0, 0, 0, 0.08);
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .video-node .wan3-attachment-link-input {
  border-color: rgba(0, 0, 0, 0.12);
  background: rgba(0, 0, 0, 0.025);
}

:root.canvas-theme-light .video-node .wan3-attachment-link-input:focus {
  border-color: rgba(0, 0, 0, 0.35);
}

:root.canvas-theme-light .video-node .wan3-link-add {
  border-color: rgba(0, 0, 0, 0.14);
  background: rgba(0, 0, 0, 0.08);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .wan3-link-add:hover:not(:disabled) {
  border-color: rgba(0, 0, 0, 0.26);
  background: rgba(0, 0, 0, 0.13);
}

:root.canvas-theme-light .video-node .prompt-input::-webkit-scrollbar-track {
  background: rgba(200, 200, 200, 0.3);
}

:root.canvas-theme-light .video-node .prompt-input::-webkit-scrollbar-thumb {
  background: rgba(120, 120, 120, 0.5);
}

:root.canvas-theme-light .video-node .prompt-input::-webkit-scrollbar-thumb:hover {
  background: rgba(100, 100, 100, 0.7);
}

:root.canvas-theme-light .video-node .model-selector-trigger {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .video-node .model-selector-trigger:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.15);
}

:root.canvas-theme-light .video-node .model-name {
  color: #1c1917;
}

:root.canvas-theme-light .video-node .select-arrow {
  color: #78716c;
}

:root.canvas-theme-light .video-node .model-dropdown-list {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.82), rgba(250, 248, 245, 0.78));
  backdrop-filter: blur(24px) saturate(1.4);
  -webkit-backdrop-filter: blur(24px) saturate(1.4);
  border: 1px solid rgba(255, 255, 255, 0.6);
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05), inset 0 1px 0 rgba(255, 255, 255, 0.8);
}

:root.canvas-theme-light .video-node .model-dropdown-list.vendor-layout {
  border-radius: 12px;
}

:root.canvas-theme-light .video-node .vendor-column {
  background: linear-gradient(180deg, rgba(245, 240, 235, 0.5), rgba(238, 232, 226, 0.4));
  border-right: 1px solid rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .video-node .vendor-item {
  border-bottom-color: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .video-node .vendor-item:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .video-node .vendor-item.active {
  background: linear-gradient(135deg, rgba(139, 92, 246, 0.1), rgba(139, 92, 246, 0.05));
  border-right: 2px solid rgba(139, 92, 246, 0.5);
}

:root.canvas-theme-light .video-node .vendor-logo {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.4));
  border-color: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .video-node .vendor-item.active .vendor-logo {
  background: linear-gradient(135deg, rgba(139, 92, 246, 0.12), rgba(139, 92, 246, 0.05));
  border-color: rgba(139, 92, 246, 0.2);
}

:root.canvas-theme-light .video-node .vendor-logo-text {
  color: rgba(0, 0, 0, 0.6);
}

:root.canvas-theme-light .video-node .vendor-item.active .vendor-logo-text {
  color: rgba(109, 62, 216, 0.9);
}

:root.canvas-theme-light .video-node .vendor-name {
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .video-node .vendor-item.active .vendor-name {
  color: rgba(109, 62, 216, 0.85);
}

:root.canvas-theme-light .video-node .model-dropdown-item {
  border-bottom-color: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .video-node .model-dropdown-item:hover {
  background: rgba(0, 0, 0, 0.03);
}

:root.canvas-theme-light .video-node .model-dropdown-item.active {
  background: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .video-node .model-item-name {
  color: #1c1917;
}

:root.canvas-theme-light .video-node .model-item-desc {
  color: #78716c;
}

:root.canvas-theme-light .video-node .count-selector {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .points-display {
  color: #78716c;
}

:root.canvas-theme-light .video-node .points-cost {
  color: #f59e0b;
}

:root.canvas-theme-light .video-node .ready-status {
  color: #57534e;
}

:root.canvas-theme-light .video-node .ready-hint {
  color: #a8a29e;
}

:root.canvas-theme-light .video-node .quick-actions-title {
  color: #f59e0b;
}

:root.canvas-theme-light .video-node .model-dropdown-list::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .video-node .model-dropdown-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .video-node .model-dropdown-list::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.2);
}

/* 模型下拉菜单项 - 白昼模式 */
:root.canvas-theme-light .video-node .model-item-label {
  color: #1c1917;
}

:root.canvas-theme-light .video-node .model-item-icon {
  color: #57534e;
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .video-node .model-item-points {
  color: rgba(28, 25, 23, 0.62);
  background: rgba(0, 0, 0, 0.05);
}

/* 📊 模型成功率信号指示器 - 白昼模式 */
:root.canvas-theme-light .video-node .signal-bars .bar {
  background: rgba(107, 114, 128, 0.2);
}

:root.canvas-theme-light .video-node .model-signal-indicator.excellent .bar.active {
  background: #16a34a;
  box-shadow: 0 0 4px rgba(22, 163, 74, 0.3);
}
:root.canvas-theme-light .video-node .model-signal-indicator.excellent .signal-percent {
  color: #16a34a;
}

:root.canvas-theme-light .video-node .model-signal-indicator.good .bar.active {
  background: #ca8a04;
  box-shadow: 0 0 4px rgba(202, 138, 4, 0.3);
}
:root.canvas-theme-light .video-node .model-signal-indicator.good .signal-percent {
  color: #ca8a04;
}

:root.canvas-theme-light .video-node .model-signal-indicator.poor .bar.active {
  background: #dc2626;
  box-shadow: 0 0 4px rgba(220, 38, 38, 0.3);
}
:root.canvas-theme-light .video-node .model-signal-indicator.poor .signal-percent {
  color: #dc2626;
}

:root.canvas-theme-light .video-node .model-signal-indicator.none .signal-percent {
  color: #9ca3af;
}

/* 时长选择器 - 白昼模式 */
:root.canvas-theme-light .video-node .duration-selector {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .video-node .duration-btn {
  color: #57534e;
  background: transparent;
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .video-node .duration-btn:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .video-node .duration-btn.active {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.4);
  color: #3b82f6;
}

:root.canvas-theme-light .video-node .duration-label {
  color: #57534e;
}

:root.canvas-theme-light .video-node .duration-points {
  color: #f59e0b;
}

/* 时长下拉选择器 - 白昼模式 */
:root.canvas-theme-light .video-node .duration-select-label {
  color: #57534e;
}

:root.canvas-theme-light .video-node .duration-select {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .duration-select:hover {
  border-color: rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .video-node .duration-select:focus {
  border-color: rgba(59, 130, 246, 0.5);
}

:root.canvas-theme-light .video-node .duration-select option {
  background: #ffffff;
  color: #1c1917;
}

/* 尺寸选择器 - 白昼模式 */
:root.canvas-theme-light .video-node .size-selector {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .video-node .size-btn {
  color: #57534e;
  background: transparent;
}

:root.canvas-theme-light .video-node .size-btn:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .video-node .size-btn.active {
  background: rgba(59, 130, 246, 0.1);
  color: #3b82f6;
}

:root.canvas-theme-light .video-node .size-label {
  color: #57534e;
}

/* 比例选择器 - 白昼模式 */
:root.canvas-theme-light .video-node .ratio-btn {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #57534e;
}

:root.canvas-theme-light .video-node .ratio-btn:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.15);
}

:root.canvas-theme-light .video-node .ratio-btn.active {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.4);
  color: #3b82f6;
}

/* 添加按钮 - 白昼模式 */
:root.canvas-theme-light .video-node .add-frame-btn {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.1);
  color: #78716c;
}

:root.canvas-theme-light .video-node .add-frame-btn:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.15);
  color: #57534e;
}

:root.canvas-theme-light .video-node .add-label {
  color: #f59e0b;
}

:root.canvas-theme-light .video-node .panel-frame-add {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.1);
  color: #78716c;
}

:root.canvas-theme-light .video-node .panel-frame-add:hover {
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.15);
  color: #57534e;
}

:root.canvas-theme-light .video-node .ratio-icon {
  color: #78716c;
}

:root.canvas-theme-light .video-node .video-mode-trigger {
  color: #292524;
  background: rgba(0, 0, 0, 0.07);
  border-color: transparent;
}

:root.canvas-theme-light .video-node .video-mode-trigger:hover {
  background: rgba(0, 0, 0, 0.1);
  border-color: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .video-node .video-mode-option-icon,
:root.canvas-theme-light .video-node .video-mode-trigger-arrow {
  color: #78716c;
}

:root.canvas-theme-light .video-node .video-mode-dropdown-panel {
  background: #f5f5f4;
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.7);
}

:root.canvas-theme-light .video-node .video-mode-dropdown-title {
  color: #78716c;
}

:root.canvas-theme-light .video-node .video-mode-dropdown-item {
  color: #57534e;
}

:root.canvas-theme-light .video-node .video-mode-dropdown-item:hover:not(:disabled) {
  color: #292524;
  background: rgba(0, 0, 0, 0.05);
}

:root.canvas-theme-light .video-node .video-mode-dropdown-item.active {
  color: #1c1917;
  background: rgba(0, 0, 0, 0.11);
}

/* 参数选择芯片 - 白昼模式 */
:root.canvas-theme-light .video-node .param-chip {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #57534e;
}

:root.canvas-theme-light .video-node .param-chip:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.15);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .param-chip.active {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.4);
  color: #3b82f6;
}

:root.canvas-theme-light .video-node .count-display {
  color: #57534e;
}

/* 提示文字 - 白昼模式 */
:root.canvas-theme-light .video-node .prompt-hint {
  color: #a8a29e;
}

/* 生成按钮禁用 - 白昼模式 */
:root.canvas-theme-light .video-node .generate-btn:disabled {
  background: rgba(0, 0, 0, 0.1);
}

/* 积分显示 - 白昼模式 */
:root.canvas-theme-light .video-node .points-cost-display {
  color: #f59e0b;
  background: rgba(245, 158, 11, 0.1);
  border-color: rgba(245, 158, 11, 0.2);
}

:root.canvas-theme-light .video-node .points-value {
  color: #f59e0b;
}

:root.canvas-theme-light .video-node .points-label {
  color: #78716c;
}

/* 批次显示 - 白昼模式 */
:root.canvas-theme-light .video-node .count-display {
  color: #57534e;
}

:root.canvas-theme-light .video-node .count-display.clickable {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #57534e;
}

:root.canvas-theme-light .video-node .count-display.clickable:hover {
  border-color: rgba(59, 130, 246, 0.4);
  color: #3b82f6;
}

/* 视频节点工具栏 - 白昼模式 */
:root.canvas-theme-light .video-node .video-toolbar {
  background: rgba(255, 255, 255, 0.95);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .video-node .video-toolbar .toolbar-btn {
  color: #57534e;
}

:root.canvas-theme-light .video-node .video-toolbar .toolbar-btn:hover {
  background: rgba(0, 0, 0, 0.05);
  color: #1c1917;
}

:root.canvas-theme-light .video-node .video-toolbar .toolbar-divider {
  background: rgba(0, 0, 0, 0.1);
}

/* 节点标签 - 白昼模式 */
:root.canvas-theme-light .video-node .node-label {
  color: #3b82f6;
}

/* ==================== Sora2 高级选项样式 ==================== */

/* 展开/收起按钮 */
.sora2-collapse-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 8px 0;
  background: transparent;
  border: none;
  border-top: 1px solid #2a2a2a;
  color: #666666;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease;
}

.sora2-collapse-trigger:hover {
  color: #888888;
  background: rgba(255, 255, 255, 0.02);
}

.sora2-collapse-icon {
  font-size: 10px;
  transition: transform 0.2s;
}

.sora2-collapse-icon.expanded {
  transform: rotate(180deg);
}

.asset-review-settings > summary {
  justify-content: flex-start;
  padding: 12px 16px;
  list-style: none;
}

.asset-review-settings > summary::-webkit-details-marker {
  display: none;
}

.asset-review-settings[open] .sora2-collapse-icon {
  transform: rotate(90deg);
}

/* 高级选项容器 */
.sora2-advanced-options {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
  border-top: 1px solid #2a2a2a;
  background: rgba(0, 0, 0, 0.2);
}

/* 选项行 */
.sora2-option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sora2-option-row.vertical {
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}

.sora2-option-header {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.sora2-option-label {
  font-size: 13px;
  color: #cccccc;
  font-weight: 500;
}

.sora2-tag-count {
  font-size: 11px;
  color: #555555;
  margin-left: auto;
}

/* 开关样式 */
.sora2-toggle-switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 22px;
}

.sora2-toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.sora2-toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #333333;
  border-radius: 22px;
  transition: 0.3s;
}

.sora2-toggle-slider:before {
  position: absolute;
  content: "";
  height: 16px;
  width: 16px;
  left: 3px;
  bottom: 3px;
  background-color: #666666;
  border-radius: 50%;
  transition: 0.3s;
}

.sora2-toggle-switch input:checked + .sora2-toggle-slider {
  background-color: #ffffff;
}

.sora2-toggle-switch input:checked + .sora2-toggle-slider:before {
  transform: translateX(18px);
  background-color: #000000;
}

/* 风格标签选择 */
.sora2-style-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  width: 100%;
  max-width: 320px;
}

.sora2-style-tag {
  padding: 5px 10px;
  border: 1px solid #333333;
  background: #252525;
  color: #aaaaaa;
  font-size: 12px;
  border-radius: 16px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  white-space: nowrap;
}

.sora2-style-tag:hover {
  border-color: #555555;
  background: #2a2a2a;
  color: #ffffff;
}

.sora2-style-tag.selected {
  border-color: #666666;
  background: #ffffff;
  color: #000000;
  font-weight: 500;
}

/* 滑入动画 */
.slide-down-enter-active,
.slide-down-leave-active {
  transition: all 0.2s ease;
  overflow: hidden;
}

.slide-down-enter-from,
.slide-down-leave-to {
  opacity: 0;
  max-height: 0;
  padding-top: 0;
  padding-bottom: 0;
}

.slide-down-enter-to,
.slide-down-leave-from {
  opacity: 1;
  max-height: 300px;
}

/* ==================== Kling 摄像机控制样式 ==================== */
.kling-advanced {
  max-height: none; /* 移除高度限制，允许内容自然撑开 */
}

.kling-camera-types,
.kling-camera-configs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.kling-camera-type-btn,
.kling-camera-config-btn {
  padding: 6px 10px;
  border: 1px solid #444444;
  border-radius: 6px;
  background: #1e1e1e;
  color: #a0a0a0;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.kling-camera-type-btn:hover,
.kling-camera-config-btn:hover {
  border-color: #555555;
  background: #2a2a2a;
  color: #ffffff;
}

.kling-camera-type-btn.active,
.kling-camera-config-btn.active {
  border-color: #8b5cf6;
  background: rgba(139, 92, 246, 0.15);
  color: #a78bfa;
}

.kling-slider-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.kling-slider-value {
  font-size: 14px;
  font-weight: 600;
  color: #8b5cf6;
  min-width: 32px;
  text-align: right;
}

.kling-slider-container {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
}

.kling-slider-label {
  font-size: 11px;
  color: #666666;
  min-width: 24px;
  text-align: center;
}

.kling-slider {
  flex: 1;
  height: 4px;
  -webkit-appearance: none;
  appearance: none;
  background: linear-gradient(to right, #ef4444 0%, #444444 50%, #22c55e 100%);
  border-radius: 2px;
  cursor: pointer;
}

.kling-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  background: #ffffff;
  border: 2px solid #8b5cf6;
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
}

.kling-slider::-moz-range-thumb {
  width: 16px;
  height: 16px;
  background: #ffffff;
  border: 2px solid #8b5cf6;
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
}

.kling-slider-hint {
  font-size: 11px;
  color: #666666;
  margin-top: 4px;
  text-align: center;
}

.kling-camera-tip {
  margin-top: 8px;
  padding: 8px 10px;
  background: rgba(139, 92, 246, 0.1);
  border: 1px solid rgba(139, 92, 246, 0.3);
  border-radius: 6px;
  font-size: 12px;
  color: #a78bfa;
}

/* Kling 2.6+ 音频样式 */
.kling-section-divider {
  height: 1px;
  background: linear-gradient(to right, transparent, rgba(139, 92, 246, 0.3), transparent);
  margin: 12px 0;
}

/* 音色列表独立容器 - 确保样式完全隔离 */
.kling-voice-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 0 12px 0; /* 增加底部内边距 */
  color: #cccccc;
  width: 100%;
}

.kling-voice-title {
  display: flex;
  flex-direction: row;
  justify-content: flex-start;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  font-weight: 500;
  color: #cccccc;
}

.kling-voice-title > span:first-child {
  color: #cccccc;
}

.kling-voice-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  color: #cccccc;
}

.kling-voice-header .sora2-option-label {
  color: #cccccc !important;
}

.kling-voice-title > span:first-child {
  color: #e5e5e5 !important;
  opacity: 1 !important;
}

.kling-voice-count {
  font-size: 12px;
  color: #a78bfa !important;
  opacity: 1 !important;
}

/* 确保音色列表区域的所有文字颜色正确 */
.kling-voice-section .kling-voice-input-row {
  display: flex;
  flex-direction: row;
  gap: 8px;
  width: 100%;
  color: #e0e0e0;
}

.kling-voice-section .kling-voice-input {
  flex: 1;
}

.kling-voice-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.kling-voice-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  background: rgba(139, 92, 246, 0.15);
  border: 1px solid rgba(139, 92, 246, 0.3);
  border-radius: 4px;
  font-size: 12px;
  color: #a78bfa;
}

.kling-voice-remove {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  padding: 0;
  background: transparent;
  border: none;
  color: #a78bfa;
  font-size: 14px;
  cursor: pointer;
  opacity: 0.7;
  transition: opacity 0.15s;
}

.kling-voice-remove:hover {
  opacity: 1;
}

.kling-voice-input-row {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}

.kling-voice-input {
  flex: 1;
  padding: 6px 10px;
  background: #1e1e1e;
  border: 1px solid #444444;
  border-radius: 6px;
  color: #e0e0e0;
  font-size: 12px;
  outline: none;
  transition: border-color 0.15s;
}

.kling-voice-input:focus {
  border-color: #8b5cf6;
}

.kling-voice-input::placeholder {
  color: #666666;
}

.kling-voice-add-btn {
  padding: 6px 12px;
  background: rgba(139, 92, 246, 0.15);
  border: 1px solid rgba(139, 92, 246, 0.3);
  border-radius: 6px;
  color: #a78bfa !important;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  white-space: nowrap;
  opacity: 1 !important;
}

.kling-voice-add-btn:hover:not(:disabled) {
  background: rgba(139, 92, 246, 0.25);
  border-color: rgba(139, 92, 246, 0.5);
}

.kling-voice-add-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.kling-voice-hint {
  font-size: 11px;
  color: #666666 !important;
  line-height: 1.4;
}

.kling-sound-multiplier {
  color: #fbbf24;
  font-weight: 600;
  font-size: 11px;
}

/* Seedance 高级选项样式 */
.seedance-advanced {
  border-color: #f97316;
}

.seedance-sound-hint {
  font-size: 11px;
  color: #f97316;
  line-height: 1.4;
  padding: 6px 8px;
  background: rgba(249, 115, 22, 0.1);
  border-radius: 4px;
  margin-top: 8px;
}

/* Kling 白昼模式 */
:root.canvas-theme-light .kling-camera-type-btn,
:root.canvas-theme-light .kling-camera-config-btn {
  border-color: #e5e5e5;
  background: #f8f8f8;
  color: #666666;
}

:root.canvas-theme-light .kling-camera-type-btn:hover,
:root.canvas-theme-light .kling-camera-config-btn:hover {
  border-color: #d4d4d4;
  background: #f0f0f0;
  color: #333333;
}

:root.canvas-theme-light .kling-camera-type-btn.active,
:root.canvas-theme-light .kling-camera-config-btn.active {
  border-color: #8b5cf6;
  background: rgba(139, 92, 246, 0.1);
  color: #7c3aed;
}

:root.canvas-theme-light .kling-slider-value {
  color: #7c3aed;
}

:root.canvas-theme-light .kling-slider-label {
  color: #999999;
}

:root.canvas-theme-light .kling-slider-hint {
  color: #888888;
}

:root.canvas-theme-light .kling-camera-tip {
  background: rgba(139, 92, 246, 0.08);
  border-color: rgba(139, 92, 246, 0.2);
  color: #7c3aed;
}

/* Kling 2.6+ 音频 - 白昼模式 */
:root.canvas-theme-light .kling-section-divider {
  background: linear-gradient(to right, transparent, rgba(139, 92, 246, 0.2), transparent);
}

:root.canvas-theme-light .kling-voice-count {
  color: #7c3aed !important;
}

:root.canvas-theme-light .kling-voice-header .sora2-option-label {
  color: #1c1917 !important;
}

:root.canvas-theme-light .kling-voice-header {
  color: #1c1917;
}

:root.canvas-theme-light .kling-voice-section {
  color: #1c1917;
}

:root.canvas-theme-light .kling-voice-title {
  color: #1c1917;
}

:root.canvas-theme-light .kling-voice-title > span:first-child {
  color: #1c1917 !important;
}

:root.canvas-theme-light .kling-voice-count {
  color: #7c3aed !important;
}

:root.canvas-theme-light .kling-voice-add-btn {
  background: rgba(139, 92, 246, 0.1);
  border-color: rgba(139, 92, 246, 0.2);
  color: #7c3aed !important;
}

/* =============================================
   Kling 动作迁移样式（Motion Control）
   ============================================= */

/* 动作迁移配置区域 */
.kling-motion-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: rgba(139, 92, 246, 0.05);
  border-radius: 8px;
  border: 1px solid rgba(139, 92, 246, 0.15);
}

.kling-motion-title {
  font-size: 13px;
  font-weight: 600;
  color: #e0e0e0;
  margin-bottom: 4px;
}

/* 必填标记 */
.kling-required {
  color: #ef4444;
  font-weight: bold;
}

/* 参考视频输入框 */
.kling-motion-input {
  width: 100%;
  padding: 8px 12px;
  background: rgba(30, 30, 30, 0.8);
  border: 1px solid rgba(139, 92, 246, 0.3);
  border-radius: 6px;
  color: #e0e0e0;
  font-size: 12px;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.kling-motion-input:focus {
  outline: none;
  border-color: rgba(139, 92, 246, 0.6);
  background: rgba(30, 30, 30, 0.95);
}

.kling-motion-input::placeholder {
  color: #888888;
}

/* 提示文字 */
.kling-motion-hint {
  font-size: 11px;
  color: #888888;
  line-height: 1.4;
}

/* 模式选择按钮组 */
.kling-motion-modes {
  display: flex;
  gap: 8px;
}

.kling-motion-mode-btn {
  flex: 1;
  padding: 8px 12px;
  background: rgba(30, 30, 30, 0.6);
  border: 1px solid rgba(139, 92, 246, 0.2);
  border-radius: 6px;
  color: #a0a0a0;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

.kling-motion-mode-btn:hover {
  background: rgba(139, 92, 246, 0.1);
  border-color: rgba(139, 92, 246, 0.3);
}

.kling-motion-mode-btn.active {
  background: rgba(139, 92, 246, 0.2);
  border-color: rgba(139, 92, 246, 0.5);
  color: #e0e0e0;
}

/* 模式说明 */
.kling-motion-mode-hint {
  font-size: 11px;
  color: #888888;
  text-align: center;
  margin-top: 4px;
}

/* 标签行（包含标签和状态） */
.kling-motion-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

/* 加载中状态 */
.kling-motion-loading {
  font-size: 11px;
  color: #f59e0b;
}

/* 视频时长显示 */
.kling-motion-duration {
  font-size: 11px;
  color: #10b981;
}

/* 错误标签 */
.kling-motion-error-tag {
  font-size: 11px;
  color: #ef4444;
}

/* 错误信息 */
.kling-motion-error {
  font-size: 11px;
  color: #ef4444;
  margin-top: 4px;
}

/* 输入框错误状态 */
.kling-motion-input.has-error {
  border-color: #ef4444;
}

/* 白昼模式 - 动作迁移 */
:root.canvas-theme-light .kling-motion-section {
  background: rgba(139, 92, 246, 0.05);
  border-color: rgba(139, 92, 246, 0.1);
}

:root.canvas-theme-light .kling-motion-title {
  color: #1c1917;
}

:root.canvas-theme-light .kling-motion-input {
  background: rgba(255, 255, 255, 0.8);
  border-color: rgba(139, 92, 246, 0.2);
  color: #1c1917;
}

:root.canvas-theme-light .kling-motion-input:focus {
  background: #ffffff;
  border-color: rgba(139, 92, 246, 0.4);
}

:root.canvas-theme-light .kling-motion-input::placeholder {
  color: #9ca3af;
}

:root.canvas-theme-light .kling-motion-hint {
  color: #6b7280;
}

:root.canvas-theme-light .kling-motion-mode-btn {
  background: rgba(255, 255, 255, 0.6);
  border-color: rgba(139, 92, 246, 0.15);
  color: #6b7280;
}

:root.canvas-theme-light .kling-motion-mode-btn:hover {
  background: rgba(139, 92, 246, 0.08);
  border-color: rgba(139, 92, 246, 0.25);
}

:root.canvas-theme-light .kling-motion-mode-btn.active {
  background: rgba(139, 92, 246, 0.15);
  border-color: rgba(139, 92, 246, 0.4);
  color: #1c1917;
}

:root.canvas-theme-light .kling-motion-mode-hint {
  color: #6b7280;
}


:root.canvas-theme-light .kling-voice-tag {
  background: rgba(139, 92, 246, 0.1);
  border-color: rgba(139, 92, 246, 0.2);
  color: #7c3aed;
}

:root.canvas-theme-light .kling-voice-remove {
  color: #7c3aed;
}

:root.canvas-theme-light .kling-voice-input {
  background: #f8f8f8;
  border-color: #e5e5e5;
  color: #333333;
}

:root.canvas-theme-light .kling-voice-input:focus {
  border-color: #8b5cf6;
}

:root.canvas-theme-light .kling-voice-input::placeholder {
  color: #999999;
}

:root.canvas-theme-light .kling-voice-add-btn {
  background: rgba(139, 92, 246, 0.1);
  border-color: rgba(139, 92, 246, 0.2);
  color: #7c3aed;
}

:root.canvas-theme-light .kling-voice-add-btn:hover:not(:disabled) {
  background: rgba(139, 92, 246, 0.15);
  border-color: rgba(139, 92, 246, 0.3);
}

:root.canvas-theme-light .kling-voice-hint {
  color: #888888 !important;
}

:root.canvas-theme-light .kling-sound-multiplier {
  color: #d97706;
}

/* Sora2 高级选项 - 白昼模式 */
:root.canvas-theme-light .sora2-collapse-trigger {
  border-top-color: rgba(0, 0, 0, 0.1);
  color: #78716c;
}

:root.canvas-theme-light .sora2-collapse-trigger:hover {
  color: #57534e;
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .sora2-advanced-options {
  border-top-color: rgba(0, 0, 0, 0.1);
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .sora2-option-label {
  color: #1c1917;
}

:root.canvas-theme-light .sora2-tag-count {
  color: #a8a29e;
}

:root.canvas-theme-light .sora2-toggle-slider {
  background-color: #e7e5e4;
}

:root.canvas-theme-light .sora2-toggle-slider:before {
  background-color: #a8a29e;
}

:root.canvas-theme-light .sora2-toggle-switch input:checked + .sora2-toggle-slider {
  background-color: #1c1917;
}

:root.canvas-theme-light .sora2-toggle-switch input:checked + .sora2-toggle-slider:before {
  background-color: #ffffff;
}

:root.canvas-theme-light .sora2-style-tag {
  border-color: rgba(0, 0, 0, 0.1);
  background: #f5f5f4;
  color: #57534e;
}

:root.canvas-theme-light .sora2-style-tag:hover {
  border-color: rgba(0, 0, 0, 0.2);
  background: #e7e5e4;
  color: #1c1917;
}

:root.canvas-theme-light .sora2-style-tag.selected {
  border-color: #1c1917;
  background: #1c1917;
  color: #ffffff;
}

/* ==================== Vidu 图生视频模式样式 ==================== */
.vidu-mode-section {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.vidu-mode-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.vidu-mode-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--canvas-text-primary, #e0e0e0);
}

.vidu-mode-hint {
  font-size: 11px;
  color: var(--canvas-text-muted, #888);
}

.vidu-mode-options {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  margin-bottom: 12px;
}

.vidu-mode-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 10px 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.vidu-mode-btn:hover {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.06);
}

.vidu-mode-btn.active {
  border-color: #8b5cf6;
  background: rgba(139, 92, 246, 0.15);
}

.vidu-mode-btn-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--canvas-text-primary, #e0e0e0);
}

.vidu-mode-btn.active .vidu-mode-btn-label {
  color: #a78bfa;
}

.vidu-mode-btn-desc {
  font-size: 10px;
  color: var(--canvas-text-muted, #888);
  margin-top: 2px;
}

.vidu-mode-tip {
  font-size: 11px;
  padding: 8px 10px;
  border-radius: 6px;
  line-height: 1.4;
}

.vidu-mode-tip.blue {
  background: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.2);
  color: #60a5fa;
}

.vidu-mode-tip.purple {
  background: rgba(139, 92, 246, 0.1);
  border: 1px solid rgba(139, 92, 246, 0.2);
  color: #a78bfa;
}

.vidu-mode-tip.warning {
  background: rgba(251, 191, 36, 0.1);
  border: 1px solid rgba(251, 191, 36, 0.2);
  color: #fbbf24;
}

/* Vidu 模式 - 白昼模式 */
:root.canvas-theme-light .vidu-mode-section {
  border-top-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .vidu-mode-label {
  color: #1c1917;
}

:root.canvas-theme-light .vidu-mode-hint {
  color: #78716c;
}

:root.canvas-theme-light .vidu-mode-btn {
  border-color: rgba(0, 0, 0, 0.1);
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .vidu-mode-btn:hover {
  border-color: rgba(0, 0, 0, 0.2);
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .vidu-mode-btn.active {
  border-color: #7c3aed;
  background: rgba(124, 58, 237, 0.1);
}

:root.canvas-theme-light .vidu-mode-btn-label {
  color: #1c1917;
}

:root.canvas-theme-light .vidu-mode-btn.active .vidu-mode-btn-label {
  color: #7c3aed;
}

:root.canvas-theme-light .vidu-mode-btn-desc {
  color: #78716c;
}

:root.canvas-theme-light .vidu-mode-tip.blue {
  background: rgba(59, 130, 246, 0.08);
  border-color: rgba(59, 130, 246, 0.15);
  color: #2563eb;
}

:root.canvas-theme-light .vidu-mode-tip.purple {
  background: rgba(139, 92, 246, 0.08);
  border-color: rgba(139, 92, 246, 0.15);
  color: #7c3aed;
}

:root.canvas-theme-light .vidu-mode-tip.warning {
  background: rgba(217, 119, 6, 0.08);
  border-color: rgba(217, 119, 6, 0.15);
  color: #d97706;
}

/* ==================== VEO 模型模式样式 ==================== */
.veo-mode-section {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.veo-mode-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.veo-mode-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--canvas-text-primary, #e0e0e0);
}

.veo-mode-hint {
  font-size: 11px;
  color: var(--canvas-text-muted, #888);
}

.veo-mode-options {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  margin-bottom: 12px;
}

.veo-mode-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 10px 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.veo-mode-btn:hover {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.06);
}

.veo-mode-btn.active {
  border-color: #ffffff;
  background: rgba(255, 255, 255, 0.15);
}

.veo-mode-btn-icon {
  font-size: 13px;
  line-height: 1;
}

.veo-mode-btn-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--canvas-text-primary, #e0e0e0);
}

.veo-mode-btn.active .veo-mode-btn-label {
  color: #ffffff;
}

.veo-mode-btn-desc {
  font-size: 10px;
  color: var(--canvas-text-muted, #888);
  margin-top: 2px;
}

/* VEO 清晰度选择 */
.veo-resolution-section {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
}

.veo-resolution-label {
  font-size: 12px;
  color: var(--canvas-text-secondary, #a0a0a0);
}

.veo-resolution-options {
  display: flex;
  gap: 6px;
}

.veo-resolution-btn {
  padding: 6px 12px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  font-size: 12px;
  color: var(--canvas-text-secondary, #a0a0a0);
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

.veo-resolution-btn:hover {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.06);
}

.veo-resolution-btn.active {
  border-color: #ffffff;
  background: rgba(255, 255, 255, 0.15);
  color: #ffffff;
}

.veo-resolution-btn .extra-cost {
  font-size: 10px;
  color: #a0a0a0;
  margin-left: 4px;
}

/* VEO 模式提示 */
.veo-mode-tip {
  padding: 8px 10px;
  border-radius: 6px;
  font-size: 11px;
  line-height: 1.4;
}

.veo-mode-tip.blue {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #a0a0a0;
}

.veo-mode-tip.purple {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #a0a0a0;
}

.veo-mode-tip.gold {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #d0d0d0;
}

.veo-mode-tip.warning {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #a0a0a0;
}

/* VEO 模式 - 白昼模式 */
:root.canvas-theme-light .veo-mode-section {
  border-top-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .veo-mode-label {
  color: #1c1917;
}

:root.canvas-theme-light .veo-mode-hint {
  color: #78716c;
}

:root.canvas-theme-light .veo-mode-btn {
  border-color: rgba(0, 0, 0, 0.1);
  background: rgba(0, 0, 0, 0.02);
}

:root.canvas-theme-light .veo-mode-btn:hover {
  border-color: rgba(0, 0, 0, 0.2);
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .veo-mode-btn.active {
  border-color: #1a1a1a;
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .veo-mode-btn-label {
  color: #1c1917;
}

:root.canvas-theme-light .veo-mode-btn.active .veo-mode-btn-label {
  color: #000000;
}

:root.canvas-theme-light .veo-mode-btn-desc {
  color: #78716c;
}

:root.canvas-theme-light .veo-resolution-btn {
  border-color: rgba(0, 0, 0, 0.1);
  background: rgba(0, 0, 0, 0.02);
  color: #57534e;
}

:root.canvas-theme-light .veo-resolution-btn:hover {
  border-color: rgba(0, 0, 0, 0.2);
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .veo-resolution-btn.active {
  border-color: #1a1a1a;
  background: rgba(0, 0, 0, 0.1);
  color: #000000;
}

:root.canvas-theme-light .veo-mode-tip.blue {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #525252;
}

:root.canvas-theme-light .veo-mode-tip.purple {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #525252;
}

:root.canvas-theme-light .veo-mode-tip.gold {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.12);
  color: #404040;
}

:root.canvas-theme-light .veo-mode-tip.warning {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: #525252;
}

/* ========== @标记引用功能样式 ========== */

/* 参考素材可点击状态（Kling O1 模型） */
.panel-frame-clickable {
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  position: relative;
  overflow: visible;
}
.panel-frame-clickable:hover {
  transform: scale(1.08);
  border-color: #7c3aed;
  box-shadow: 0 0 0 2px rgba(124, 58, 237, 0.3);
  z-index: 2;
}

/* 素材缩略图下方的 @标记 小徽章 */
.panel-frame-tag-badge {
  position: absolute;
  /* 完全放在缩略图内部，避免在任何缩放下被裁剪 */
  bottom: 4px;
  left: 50%;
  transform: translateX(-50%);
  /* 统一为画布风格的半透明灰底 */
  background: rgba(0, 0, 0, 0.65);
  color: #f9fafb;
  font-size: 9px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 3px;
  white-space: nowrap;
  pointer-events: none;
  z-index: 3;
}

.prompt-input-wrapper {
  position: relative;
  overflow: hidden;
}

.prompt-highlight-segment.is-prompt-tag-slot {
  display: inline-flex;
  align-items: center;
  vertical-align: baseline;
  box-sizing: border-box;
  user-select: all;
  -webkit-user-select: all;
}

.prompt-highlight-segment.is-prompt-tag-slot :deep(.prompt-media-tag-chip) {
  flex-shrink: 0;
}

/* @标记高亮样式 */
.prompt-media-tag {
  /* 深色主题下使用柔和的灰白高亮，而不是明显的紫色 */
  background: rgba(255, 255, 255, 0.12);
  color: var(--canvas-text-primary, #fff);
  border-radius: 3px;
  padding: 1px 2px;
  border-bottom: 2px solid rgba(255, 255, 255, 0.45);
  pointer-events: auto;
}

/* 提示词标记提示文字 */
.prompt-tag-hint {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.4);
  padding: 4px 0 0;
  line-height: 1.3;
}

/* 浅色主题（白昼模式） */
:root.canvas-theme-light .video-node .prompt-tag-hint {
  color: rgba(0, 0, 0, 0.45);
}
:root.canvas-theme-light .video-node .panel-frame-tag-badge {
  background: rgba(0, 0, 0, 0.6);
}
:root.canvas-theme-light .video-node .prompt-media-tag {
  background: rgba(0, 0, 0, 0.06);
  border-bottom-color: rgba(0, 0, 0, 0.3);
}

/* 只读预览模式 */
.config-panel-readonly {
  pointer-events: none;
  opacity: 0.85;
}
.config-panel-readonly .generate-btn {
  opacity: 0.4;
  cursor: not-allowed;
}
.config-panel-readonly .panel-frame-add,
.config-panel-readonly .panel-frame-remove,
.config-panel-readonly select,
.config-panel-readonly input,
.config-panel-readonly button {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>

<style scoped src="../node-quick-actions.css"></style>
