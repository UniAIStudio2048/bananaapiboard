<script setup>
import { t as translateUi, currentLanguage as uiLanguage } from '@/i18n'

/**
 * Canvas.vue - 创作者画布主页面
 */
import { ref, computed, watch, onMounted, onUnmounted, provide, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { getMe, updateUserPreferences } from '@/api/client'
import { readCanvasSessionUser } from '@/stores/canvas/canvasAuthSession'
import { getWorkflowShareStatus } from '@/api/canvas/workflowShare'
import { sumPoints } from '@/utils/format'
import { getSeedanceMediaType } from '@/utils/seedanceMedia'
import { getTenantHeaders, getBrand, isCanvasLogoEnabled, getApiUrl } from '@/config/tenant'
import { useCanvasStore, useUploadManager } from '@/stores/canvas'
import { useTeamStore } from '@/stores/team'
import { loadWorkflow as loadWorkflowFromServer } from '@/api/canvas/workflow'
import { useCanvasRealtimeSync } from '@/composables/useCanvasRealtimeSync'
import { useCanvasEditLease } from '@/composables/useCanvasEditLease'
import { canvasEditLease, getCanvasSessionId } from '@/api/canvas/editLease'
import CanvasEditLeaseBanner from '@/components/canvas/CanvasEditLeaseBanner.vue'
import { createIncrementalWriter, WriterStorage } from '@/stores/canvas/incrementalWriter'
import { hasActiveTextNodeLlmRequests } from '@/utils/textNodeLlmRequests'
import { postWorkflowOps } from '@/api/canvas/workflow'
import { useControlGroupCollapse } from '@/composables/useControlGroupCollapse'
import CanvasBoard from '@/components/canvas/CanvasBoard.vue'
import CanvasToolbar from '@/components/canvas/CanvasToolbar.vue'
import CanvasEmptyState from '@/components/canvas/CanvasEmptyState.vue'
import NodeSelector from '@/components/canvas/NodeSelector.vue'
import NodeContextMenu from '@/components/canvas/NodeContextMenu.vue'
import CanvasContextMenu from '@/components/canvas/CanvasContextMenu.vue'
import WorkflowTemplates from '@/components/canvas/WorkflowTemplates.vue'
import GroupToolbar from '@/components/canvas/GroupToolbar.vue'
import ImageToolbar from '@/components/canvas/ImageToolbar.vue'
import SaveWorkflowDialog from '@/components/canvas/SaveWorkflowDialog.vue'
import WorkflowPanel from '@/components/canvas/WorkflowPanel.vue'
import WorkflowShareDialog from '@/components/canvas/WorkflowShareDialog.vue'
import WorkflowTabs from '@/components/canvas/WorkflowTabs.vue'
import AssetPanel from '@/components/canvas/AssetPanel.vue'
import HistoryPanel from '@/components/canvas/HistoryPanel.vue'
import ImageEditMode from '@/components/canvas/ImageEditMode.vue'
import InplaceImageEditor from '@/components/canvas/InplaceImageEditor.vue'
import LanguageSwitcher from '@/components/LanguageSwitcher.vue'
import { eligibleForGuide } from '@/utils/signupJourney'
import FirstCreationGuide from '@/components/FirstCreationGuide.vue'
import OnboardingGuide from '@/components/canvas/OnboardingGuide.vue'
import AIAssistantPanel from '@/components/canvas/AIAssistantPanel.vue'
import AgentRuntimePanel from '@/components/canvas/AgentRuntimePanel.vue'
import { agentRequest } from '@/api/canvas/agentRuntime.js'
import SkillsPanel from '@/components/canvas/SkillsPanel.vue'
import SkillsMarket from '@/components/canvas/SkillsMarket.vue'
import CanvasNotification from '@/components/canvas/CanvasNotification.vue'
import CanvasSupport from '@/components/canvas/CanvasSupport.vue'
import CanvasToast from '@/components/canvas/CanvasToast.vue'
import PackageModal from '@/components/canvas/PackageModal.vue'
import TicketButton from '@/components/ticket/TicketButton.vue'
import CanvasSpaceSwitcher from '@/components/canvas/CanvasSpaceSwitcher.vue'
import TicketDrawer from '@/components/ticket/TicketDrawer.vue'
import TicketList from '@/components/ticket/TicketList.vue'
import TicketDetail from '@/components/ticket/TicketDetail.vue'
import CreateTicketForm from '@/components/ticket/CreateTicketForm.vue'
import {
  FolderKanban, Infinity as InfinityIcon, Keyboard, LayoutGrid, Link2, Link2Off,
  Magnet, MapPinned, MousePointer2, Pin, Sparkles, Workflow
} from '@lucide/vue'
import { useI18n } from '@/i18n'
import {
  startAutoSave as startHistoryAutoSave,
  stopAutoSave as stopHistoryAutoSave,
  manualSave as saveToHistory,
  getWorkflowHistory,
  getWorkflowSessionAsync,
  getLastActiveWorkflowPointer,
  saveWorkflowSession,
  saveWorkflowSessionAsync,
  clearWorkflowSession
} from '@/stores/canvas/workflowAutoSave'
import { initBackgroundTaskManager, getPendingTasks, registerTask, ensureTaskPolling, subscribeTask, removeCompletedTask, cleanup as cleanupBackgroundTasks } from '@/stores/canvas/backgroundTaskManager'
import {
  getPendingGenerationSubmissions,
  recoverPendingCanvasVideoSubmissions,
  removeGenerationSubmission
} from '@/stores/canvas/pendingGenerationSubmissions'
import {
  getCanvasNodeTaskId,
  getCanvasNodeBackgroundTaskType,
  shouldFailCanvasVideoNodeWithoutTask,
  shouldResumeCanvasVideoNodeWithoutTask
} from '@/stores/canvas/videoZombieTask'
import { showAlert, showConfirm } from '@/composables/useCanvasDialog'
import { needsMigration, analyzeWorkflow, migrateWorkflowData } from '@/utils/workflowMigration'
import { getTaskMediaUrl } from '@/utils/canvasTaskResult'
import { withNoChargeNotice } from '@/utils/mediaTaskBillingMessage'
import {
  PROMPT_INPUT_FIXED_SCALE_KEY,
  buildPromptInputScaleStyle,
  getPromptInputFixedScaleDefault,
  resolvePromptInputFixedScalePreference
} from '@/utils/canvasPromptInputScale'
import { buildOrganizationSignature } from '@/utils/canvasOrganization'
import { getCanvasNodeDownloadName, getCanvasNodeMedia } from '@/utils/canvasDirectory'
import { getSelectedMediaNodeIds } from '@/utils/canvasBatchDownload'
import { connectPromptAsset } from '@/utils/promptAssets'
import { findCanvasReferenceAssetNode, isCanvasReferenceSource } from '@/utils/canvasReferenceSelection'
import { createCanvasOrganizationPreviewController } from '@/utils/canvasOrganizationPreview'
import { createCanvasPresentationShortcut } from '@/utils/canvasPresentationShortcut'
import { normalizeWorkflowShareMode } from '@/utils/workflowShare'
import {
  CANVAS_GRID_SNAP_STORAGE_KEY,
  CANVAS_LAST_EDGE_STYLE_STORAGE_KEY,
  resolveCanvasGridSnap,
  resolveEdgeRestoreStyle,
  writeCanvasGridSnap,
  writeEdgeRestoreStyle
} from '@/utils/canvasControlPreferences'
// 🔧 画布诊断工具 - 用于调试画布强制重新加载问题
import { initCanvasDiagnostic, printCanvasDiagnosticReport, shouldEnableCanvasDiagnostic, stopCanvasStateMonitor } from '@/utils/canvasDiagnostic'
import { createCanvasFpsMonitor } from '@/utils/canvasFpsMonitor'
import { findBlockingCanvasUploads } from '@/utils/canvasUploadGuard'
import { cancelAllCanvasUploads } from '@/api/canvas/direct-upload.js'

// 导入画布样式
import '@/styles/canvas.css'
import '@/styles/canvas-chrome.css'

const { t } = useI18n()

const router = useRouter()
const route = useRoute()
const canvasStore = useCanvasStore()
const teamStore = useTeamStore()
const uploadManager = useUploadManager()

function collectImageTaskOutputUrls(result) {
  const urls = []
  const pushUrl = (url) => {
    if (typeof url !== 'string') return
    const trimmed = url.trim()
    if (trimmed && !urls.includes(trimmed)) urls.push(trimmed)
  }

  pushUrl(getTaskMediaUrl(result, 'image'))
  pushUrl(result?.url)
  if (Array.isArray(result?.urls)) {
    result.urls.forEach(pushUrl)
  }
  if (Array.isArray(result?.images)) {
    result.images.forEach(item => {
      if (typeof item === 'string') pushUrl(item)
      else pushUrl(item?.url || item?.image_url || item?.outputUrl || item?.output_url)
    })
  }
  if (Array.isArray(result?._groupImageUrls)) {
    result._groupImageUrls.forEach(item => {
      if (typeof item === 'string') pushUrl(item)
      else pushUrl(item?.url || item?.image_url || item?.outputUrl || item?.output_url)
    })
  }

  return urls
}

// 编辑租约：同一工作流同一时间只有一个标签页可编辑，其他会话只读并可抢占
function getCurrentLeaseWorkflowId() {
  return canvasStore.getCurrentTab()?.workflowId || null
}

// 从服务端重新加载工作流到已打开的标签页（抢占成功、或只读时编辑方已保存），保留当前视口
async function reloadLeaseWorkflow(workflowId) {
  const tab = canvasStore.workflowTabs.find(item => item.workflowId === workflowId)
  if (!tab || tab.id !== canvasStore.activeTabId) throw new Error('交接期间工作流已切换')
  const result = await loadWorkflowFromServer(workflowId)
  if (result?.workflow?.id !== workflowId || !Array.isArray(result.workflow.nodes) ||
      !Array.isArray(result.workflow.edges) || canvasStore.getCurrentTab() !== tab ||
      getCurrentLeaseWorkflowId() !== workflowId) throw new Error('未取得当前工作流的完整快照')
  tab.viewport = { ...canvasStore.viewport }
  canvasStore.openWorkflowInNewTab({ ...result.workflow, viewport: undefined })
  tab.hasChanges = false
  tab.collabStale = false
  tab.collabStaleReason = null
}

async function saveBeforeYield(workflowId) {
  // 等输入框失焦及节点 watcher 写回，再按原工作流清空在途请求。
  await nextTick()
  const tab = canvasStore.workflowTabs.find(item => item.workflowId === workflowId)
  if (!tab) return false
  const result = await collaborationWriter.flush(workflowId)
  if (result?.offline || result?.pending || collaborationWriter.hasUnconfirmedWrites(workflowId)) return false
  if (tab.id !== canvasStore.activeTabId || tab.workflowSpaceType === 'team') {
    if (result?.ok === false || result?.paused || tab.collabStale) return false
    if (tab.id === canvasStore.activeTabId) {
      if (findBlockingCanvasUploads(canvasStore.nodes, canvasStore.edges).length) return false
      saveCurrentWorkflowSession()
    }
    return true
  }
  if (getCurrentLeaseWorkflowId() !== workflowId) return false
  const saved = await autoSaveWorkflow({ force: true, reason: 'handover' })
  return saved === true && !collaborationWriter.hasUnconfirmedWrites(workflowId)
}

const editLease = useCanvasEditLease({
  lease: canvasEditLease,
  getOpenWorkflowIds: () => canvasStore.workflowTabs.map(tab => tab.workflowId).filter(Boolean),
  getCurrentWorkflowId: getCurrentLeaseWorkflowId,
  // 交接前把当前修改写入服务端：团队工作流刷新增量写入，个人工作流强制整份保存
  saveBeforeYield,
  reloadWorkflow: reloadLeaseWorkflow,
  onKicked: (workflowId, holder) => {
    if (getCurrentLeaseWorkflowId() !== workflowId) return
    const device = holder?.device || translateUi('uiMessages.m25c27fb1eedc')
    displayToast(translateUi('uiMessages.m89dc211c4f14', { value1: (device) }), 'warning', 5000)
  }
})
const isEditReadonly = editLease.isReadonly

// 转为只读时清空选择，关闭依赖选中节点的面板
watch(isEditReadonly, (readonly) => {
  if (readonly) canvasStore.clearSelection?.()
})

// 实时同步与编辑租约、增量保存使用同一活动标签，避免加载期间把目标节点写入旧画布。
// 失败时只在 console 提示，不影响主流程。
let realtimeSync
try {
  realtimeSync = useCanvasRealtimeSync({
    store: canvasStore,
    getWorkflowId: getCurrentLeaseWorkflowId,
    clientId: getCanvasSessionId(),
    onLeaseChanged: (workflowId, payload) => editLease.handleLeaseChanged(workflowId, payload),
    onHandoverRequest: (workflowId, payload) => editLease.handleHandoverRequest(workflowId, payload),
    onWorkflowSaved: (workflowId) => editLease.handleWorkflowSaved(workflowId),
    onStateChange: (st) => {
      if (st === 'reconnecting') console.warn('[CanvasWS] 正在重连…')
    },
    onError: (err) => console.warn('[CanvasWS] error:', err && err.message)
  })
} catch (wsErr) {
  console.warn('[Canvas] WebSocket 同步未启用:', wsErr.message)
}

// 团队协作工作流使用节点/连线增量写入；完整快照仅保留为显式兼容保存。
const collaborationWriter = createIncrementalWriter({
  api: { postWorkflowOps },
  storage: new WriterStorage(),
  workflowIdRef: () => canvasStore.getCurrentTab()?.workflowId || null,
  options: {
    allowOfflineReplay: false,
    canEnqueue: workflowId => !canvasEditLease.isReadonly(workflowId),
    collaboration: (workflowId) => {
      const tab = canvasStore.workflowTabs.find(item => item.workflowId === workflowId)
      return {
        protocolVersion: 2,
        clientId: getCanvasSessionId(),
        baseRevision: Number(tab?.collabRevision) || 0,
        collabEpoch: tab?.collabEpoch || undefined
      }
    },
    onFlushResult: ({ response, workflowId } = {}) => {
      if (getCurrentLeaseWorkflowId() !== workflowId) return
      canvasStore.acknowledgeIncrementalResults?.(
        response?.results,
        response?.collabRevision
      )
    },
    onError: (err, workflowId) => {
      // 编辑权已转移或只读：由编辑租约提示条说明，不再提示协作版本冲突
      if (['edit_lease_lost', 'edit_lease_held', 'edit_lease_readonly'].includes(err?.body?.code || err?.code)) {
        console.warn('[CanvasCollab] 增量写入暂停（编辑权不在本会话）:', err?.message || err)
        return
      }
      if (err?.status === 409 || ['workflow_revision_conflict', 'workflow_epoch_conflict', 'version_conflict'].includes(err?.body?.code || err?.code)) {
        // 个人工作流由编辑租约保证单一编辑方，并以整份自动保存落库：增量冲突只需交给下一次整份保存，不提示刷新
        const tab = workflowId
          ? canvasStore.workflowTabs.find(item => item.workflowId === workflowId)
          : canvasStore.getCurrentTab()
        if (tab?.workflowSpaceType !== 'team') {
          if (tab) tab.hasChanges = true
          console.warn('[CanvasCollab] 个人工作流增量写入冲突，改由整份自动保存:', err?.body?.code || err?.code)
          return
        }
        if (tab?.id === canvasStore.activeTabId) {
          canvasStore.markCollaborationStale?.(err?.body?.code || err?.code || 'conflict')
          displayToast(translateUi('uiMessages.m2b2692418bd0'), 'warning', 5000)
        }
      }
      console.warn('[CanvasCollab] 增量写入暂停:', err?.message || err)
    }
  }
})
canvasStore.setIncrementalWriter(collaborationWriter)
onUnmounted(() => {
  collaborationWriter.flush().catch(() => {})
  collaborationWriter.dispose()
  canvasStore.setIncrementalWriter(null)
})

// 画布底部Logo状态
const brandConfig = computed(() => getBrand())
const showCanvasLogo = computed(() => {
  if (!isCanvasLogoEnabled()) return false
  if (canvasStore.selectedNodeId) return false
  if (canvasStore.selectedNodeIds && canvasStore.selectedNodeIds.length > 0) return false
  if (canvasStore.editingNodeId) return false
  return true
})

// 用户信息
const canvasSessionToken = localStorage.getItem('token')
const me = ref(readCanvasSessionUser())

function handleCanvasSessionChange() {
  if (localStorage.getItem('token') === canvasSessionToken) return
  me.value = null
  teamStore.reset()
  router.replace('/')
}

const loading = ref(true)
const canvasReady = ref(false) // 画布是否准备好渲染（等待转场动画完成）

const {
  pinned: topControlsPinned,
  expanded: topControlsExpanded,
  toggle: toggleTopControls,
  enter: hoverTopControls,
  leave: leaveTopControls
} = useControlGroupCollapse()
const {
  pinned: bottomControlsPinned,
  expanded: bottomControlsExpanded,
  toggle: toggleBottomControls,
  enter: hoverBottomControls,
  leave: leaveBottomControls
} = useControlGroupCollapse()

// 模板面板
const showTemplates = ref(false)

// 帮助面板
const showHelp = ref(false)

// 保存工作流对话框
const showSaveDialog = ref(false)
const shareAfterSave = ref(false)

// 工作流分享对话框
const showWorkflowShareDialog = ref(false)
const workflowToShare = ref(null)
const teamWorkflowShareStatus = ref(null)
const teamWorkflowShareLoading = ref(false)
let teamWorkflowShareRequestId = 0

const currentTeamWorkflow = computed(() => {
  const currentTab = canvasStore.getCurrentTab()
  const spaceType = currentTab?.workflowSpaceType || teamStore.globalSpaceType.value
  const teamId = currentTab?.workflowTeamId || teamStore.globalTeamId.value
  if (!currentTab?.workflowId || spaceType !== 'team' || !teamId) return null
  return {
    id: String(currentTab.workflowId),
    teamId: String(teamId),
    name: currentTab.name || translateUi('uiMessages.mb030a2ccb43c')
  }
})

const teamWorkflowShareNotice = computed(() => {
  const currentWorkflow = currentTeamWorkflow.value
  const status = teamWorkflowShareStatus.value
  const mode = normalizeWorkflowShareMode(status?.mode)
  if (!currentWorkflow || !status || status.workflowId !== currentWorkflow.id || mode === 'disabled') return null
  return { ...status, mode }
})

// 工作流面板
const showWorkflowPanel = ref(false)
const workflowPanelRef = ref(null)

// 资产面板
const showAssetPanel = ref(false)
const referenceTargetNodeId = ref(null)

watch(() => canvasStore.activeTabId, () => {
  referenceTargetNodeId.value = null
})

// 历史记录面板
const showHistoryPanel = ref(false)
const historyPickerPosition = ref(null)
// 元素编辑等组件从历史图库选一张图片时的回调
let historyImagePickHandler = null

watch(showHistoryPanel, visible => {
  if (!visible) {
    historyPickerPosition.value = null
    historyImagePickHandler = null
  }
})

function handlePickHistoryImage(event) {
  const onSelect = event.detail?.onSelect
  if (typeof onSelect !== 'function') return
  closeLeftPanels()
  historyImagePickHandler = onSelect
  historyPickerPosition.value = { x: 0, y: 0 }
  showHistoryPanel.value = true
}

watch(() => canvasStore.activeTabId, () => {
  if (historyPickerPosition.value) closeHistoryPanel()
})

function closeLeftPanels() {
  showTemplates.value = false
  showWorkflowPanel.value = false
  closeAssetPanel()
  showHistoryPanel.value = false
}

function toggleLeftPanel(panel) {
  const wasOpen =
    (panel === 'templates' && showTemplates.value) ||
    (panel === 'workflow' && showWorkflowPanel.value) ||
    (panel === 'asset' && showAssetPanel.value) ||
    (panel === 'history' && showHistoryPanel.value)

  closeLeftPanels()

  showTemplates.value = panel === 'templates' && !wasOpen
  showWorkflowPanel.value = panel === 'workflow' && !wasOpen
  showAssetPanel.value = panel === 'asset' && !wasOpen
  showHistoryPanel.value = panel === 'history' && !wasOpen
}

// CanvasBoard组件引用
const canvasBoardRef = ref(null)

// 新手引导
const showOnboarding = ref(false)

// AI 灵感助手
const showAIAssistant = ref(false)
const runtimeEnabled = ref(true)
const runtimeAvailable = ref(false)
const runtimeHistory = ref(false)
onMounted(async () => {
  try {
    const status = await agentRequest({}, 'runtime')
    runtimeAvailable.value = status.enabled === true
    runtimeHistory.value = status.history === true
    runtimeEnabled.value = status.retired === true || runtimeAvailable.value
  } catch (error) {
    if (error.status === 404) runtimeEnabled.value = false
  }
})
const aiPanelWidth = ref(0) // AI 面板宽度
const aiAssistantRef = ref(null) // AI 面板组件引用
const canvasPickMode = ref(false) // 画布选择模式（从AI助手触发）
const showSkillsPanel = ref(false)
const showSkillsMarket = ref(false)
const skillsMarketAnchor = ref(null)

// 套餐购买弹窗
const showPackageModal = ref(false)
const packageModalRef = ref(null)

// 工单系统
const showTicketDrawer = ref(false)
const ticketView = ref('list') // list | detail | create
const selectedTicketId = ref(null)
const ticketButtonRef = ref(null)
const ticketListRef = ref(null)

// 画布主题切换 (dark / light)
const canvasTheme = ref('dark')

// 交互模式 (comfyui / infinite-canvas)
const interactionMode = ref('comfyui')
const showCanvasMiniMap = ref(false)
const gridSnapEnabled = ref(resolveCanvasGridSnap(
  {},
  localStorage.getItem(CANVAS_GRID_SNAP_STORAGE_KEY)
))
const selectedEdgeStyle = ref(localStorage.getItem('canvasEdgeStyle') || 'bezier')
const lastVisibleEdgeStyle = ref(resolveEdgeRestoreStyle(
  localStorage.getItem(CANVAS_LAST_EDGE_STYLE_STORAGE_KEY)
))
const edgesHidden = computed(() => selectedEdgeStyle.value === 'hidden')
const cleanCanvasMode = ref(false)
const showZoomMenu = ref(false)
const zoomInput = ref('100')
const organizationPreview = ref(null)
const organizationPreviewController = createCanvasOrganizationPreviewController({
  saveHistory: options => canvasStore.saveHistory(options),
  cancelHistory: () => canvasStore.cancelLatestHistory(),
  onChange: preview => {
    organizationPreview.value = preview
  }
})
let isApplyingOrganization = false
const promptInputFixedScale = ref(false)
const canvasPromptInputScale = computed(() => ({
  enabled: promptInputFixedScale.value,
  style: buildPromptInputScaleStyle({
    enabled: promptInputFixedScale.value,
    zoom: canvasStore.viewport.zoom
  })
}))
const canvasFullscreenOverlayIds = ref(new Set())
const isCanvasFullscreenOverlayOpen = computed(() => canvasFullscreenOverlayIds.value.size > 0)

function setCanvasFullscreenOverlayActive(id, active) {
  const overlayId = String(id || 'canvas-fullscreen-overlay')
  if (active) {
    canvasFullscreenOverlayIds.value.add(overlayId)
    return
  }
  canvasFullscreenOverlayIds.value.delete(overlayId)
}

// 自动保存定时器
const autoSaveInterval = ref(null)
const lastAutoSave = ref(null)
const autoSaveEnabled = ref(false) // 只有保存过的工作流才启用自动保存
let exitPersistInFlight = null
let lastExitPersistKey = ''
const AUTO_SAVE_INTERVAL_MS = 60 * 1000
const AUTO_SAVE_INTERVAL_LARGE_MS = 20 * 1000 // 🔧 节点 > 50 时用更短间隔，缩小丢失窗口

// 后台任务完成后的"立即持久化"防抖控制
// 原因：updateNodeFromTask 只改前端内存节点，不写库；如果用户不主动保存且未达 5 分钟
// 自动保存周期就刷新页面，会导致 canvas_workflows.workflow_data 里没有最新 output.urls，
// 表现为"刷新后才能看到图片"。这里在每次任务完成后短延迟（去抖）触发一次 autoSaveWorkflow，
// 把含有 output.urls 的节点数据立即落库。
let _persistAfterTaskTimer = null
// 任务完成后到落库的延迟：以前是 800ms 去抖，会与 BTM 5s 后清理任务、拖拽中跳过保存等
// 共同造成"已生成但刷新后丢失"的竞态。任务结果（图片/视频 URL）必须立即写库，因此降到 200ms。
const PERSIST_AFTER_TASK_DEBOUNCE_MS = 200
let _pendingVideoSubmissionRecoveryTimer = null
let _pendingVideoSubmissionRecoveryAttempts = 0
const PENDING_VIDEO_SUBMISSION_RECOVERY_INTERVAL_MS = 3000

// 🔧 Toast 通知状态（用于显示保存状态等）
const toastMessage = ref('')
const toastType = ref('info') // success | error | info | warning
const showToast = ref(false)
const toastDuration = ref(3000)

// 模式切换
const isTransitioning = ref(false)
const showModeDropdown = ref(false)
const isCommunityEnabled = import.meta.env.VITE_LANDING_MODE === '1'

// 性能优化: 追踪画布拖拽状态，防止自动保存在拖拽中途触发导致卡顿
// 监听 CanvasBoard 发出的 canvas-drag-start / canvas-drag-end 自定义事件
let _isCanvasDragging = false
function _onCanvasDragStart() { _isCanvasDragging = true }
function _onCanvasDragEnd() { _isCanvasDragging = false }

// 积分转让
const showPointsTransferModal = ref(false)
const showTransferConfirmModal = ref(false)
const pointsTransferForm = ref({
  recipientQuery: '',
  selectedRecipient: null,
  amount: null,
  memo: '',
  recipientError: '',
  amountError: ''
})
const recipientSuggestions = ref([])
const transferring = ref(false)
let searchTimeout = null

// 点击模式切换按钮 - 切换下拉菜单
function handleModeSwitchClick() {
  showModeDropdown.value = !showModeDropdown.value
}

function closeModeDropdown() {
  showModeDropdown.value = false
}

function goBackHome() {
  showModeDropdown.value = false
  router.push(isCommunityEnabled ? '/community' : '/generate')
}

function goToAllProjects() {
  showModeDropdown.value = false
  router.push('/workflows')
}

// 切换到新手模式
async function confirmSwitchToSimpleMode() {
  if (isTransitioning.value) return
  isTransitioning.value = true
  showModeDropdown.value = false
  
  localStorage.setItem('userMode', 'simple')
  window.dispatchEvent(new CustomEvent('user-info-updated'))
  
  await nextTick()
  setTimeout(() => {
    router.push('/generate')
  }, 600)
}

// 计算当前空间积分总和，包含子用户分配积分；个人空间时 team_points 为 0
const totalPoints = computed(() => {
  if (!me.value) return '0'
  return sumPoints(me.value.team_points, me.value.package_points, me.value.points, me.value.subuser_points)
})

// 🔧 监控节点数量，防止内存溢出 + 大画布性能优化（静默处理，不打扰用户）
let nodeCountWarningShown = false
let nodeCountCriticalShown = false
let performanceModeShown = false

watch(() => canvasStore.nodes.length, (count) => {
  const { NODE_WARNING_THRESHOLD, NODE_CRITICAL_THRESHOLD, performanceMode } = canvasStore
  
  // 🔧 大画布性能模式（30+节点时进入优化模式）- 静默处理
  if (count > 30 && !performanceModeShown) {
    performanceModeShown = true
    const modeText = performanceMode === 'minimal' ? translateUi('uiMessages.m678040ec22b3') :
                     performanceMode === 'reduced' ? translateUi('uiMessages.mc4977607e40e') : translateUi('uiMessages.m0d164dad2d41')
    console.log(`[Canvas] 🚀 已启用 ${modeText} 模式 (${count} 个节点)`)
    // 静默处理，不显示 toast 提示
  }
  
  // 警告阈值（50个节点）- 静默裁剪历史记录，保留最近5个操作
  if (count >= NODE_WARNING_THRESHOLD && !nodeCountWarningShown) {
    nodeCountWarningShown = true
    console.log(`[Canvas] ⚠️ 节点数量较多 (${count})，已静默启用性能优化模式`)
    // 静默裁剪历史记录，保留最近5个操作的撤销/重做能力
    canvasStore.trimHistory(5)
  }
  
  // 危险阈值（100个节点）- 静默自动保存
  if (count >= NODE_CRITICAL_THRESHOLD && !nodeCountCriticalShown) {
    nodeCountCriticalShown = true
    console.log(`[Canvas] 🚨 节点数量较多 (${count})，静默触发自动保存`)
    // 静默自动保存，不打扰用户
    autoSaveWorkflow()
  }
  
  // 重置警告标志
  if (count < 30) {
    performanceModeShown = false
  }
  if (count < NODE_WARNING_THRESHOLD) {
    nodeCountWarningShown = false
    nodeCountCriticalShown = false
  }
}, { immediate: true })

// 选中的编组节点
const selectedGroupNode = computed(() => {
  // 检查 selectedNodeId
  const selectedId = canvasStore.selectedNodeId
  if (!selectedId) return null

  // 查找节点
  const node = canvasStore.nodes.find(n => n.id === selectedId)
  if (node && node.type === 'group') {
    return node
  }
  return null
})

// 选中的图像节点（用于显示图像工具栏）
// 性能优化: 移除高频 console.log，避免每次节点选择都产生大量日志输出导致卡顿
const selectedImageNode = computed(() => {
  const selectedId = canvasStore.selectedNodeId
  if (!selectedId) return null

  const node = canvasStore.nodes.find(n => n.id === selectedId)
  if (!node) return null

  // 检查是否是图像类型节点（包括所有可能的图像类型）
  const imageTypes = ['image', 'image-input', 'image-gen', 'text-to-image', 'image-to-image']
  if (imageTypes.includes(node.type)) {
    // 检查是否有图片内容（输出图片或源图片）
    const hasOutput = node.data?.output?.urls?.length > 0 || node.data?.output?.url
    const hasSource = node.data?.sourceImages?.length > 0

    if (hasOutput || hasSource) {
      return node
    }
  }
  return null
})

// 显示编组工具栏
const showGroupToolbar = computed(() => {
  return selectedGroupNode.value !== null
})

// 显示图像工具栏（当有图像节点被选中且没有显示编组工具栏时）
const showImageToolbar = computed(() => {
  // 如果正在显示编组工具栏，不显示图像工具栏
  if (showGroupToolbar.value) return false
  return selectedImageNode.value !== null
})

// 🔧 缓存 DOM 元素引用，避免频繁查询
let cachedCanvasBoardRect = null
let lastRectUpdateTime = 0
const RECT_CACHE_DURATION = 100 // 缓存100ms

function getCanvasBoardRect() {
  const now = Date.now()
  if (cachedCanvasBoardRect && now - lastRectUpdateTime < RECT_CACHE_DURATION) {
    return cachedCanvasBoardRect
  }
  const container = document.querySelector('.canvas-board')
  if (container) {
    cachedCanvasBoardRect = container.getBoundingClientRect()
    lastRectUpdateTime = now
  }
  return cachedCanvasBoardRect
}

// 编组工具栏位置
const groupToolbarPosition = computed(() => {
  if (!selectedGroupNode.value) return { x: 0, y: 0 }
  
  const node = selectedGroupNode.value
  const viewport = canvasStore.viewport
  
  // 计算工具栏位置（在编组上方居中，保持一定距离）
  const rect = getCanvasBoardRect()
  if (!rect) return { x: window.innerWidth / 2, y: 100 }
  
  const nodeWidth = node.data?.width || 400
  
  const x = rect.left + (node.position.x * viewport.zoom) + viewport.x + (nodeWidth * viewport.zoom) / 2
  // 增加与编组的距离（-50 改为固定在屏幕顶部附近）
  const y = Math.max(60, rect.top + (node.position.y * viewport.zoom) + viewport.y - 50)
  
  return { x: Math.max(250, x), y }
})

// 图像工具栏位置（在图像节点上方居中）
const imageToolbarPosition = computed(() => {
  if (!selectedImageNode.value) return { x: 0, y: 0 }
  
  const node = selectedImageNode.value
  const viewport = canvasStore.viewport
  
  // 🔧 使用缓存的 rect，避免频繁 DOM 查询
  const rect = getCanvasBoardRect()
  if (!rect) return { x: window.innerWidth / 2, y: 100 }
  
  const nodeWidth = node.data?.width || 380
  
  // 计算节点在屏幕上的位置
  const x = rect.left + (node.position.x * viewport.zoom) + viewport.x + (nodeWidth * viewport.zoom) / 2
  const y = rect.top + (node.position.y * viewport.zoom) + viewport.y - 10 // 在节点上方10px
  
  return { 
    x: Math.max(300, Math.min(x, window.innerWidth - 300)), 
    y: Math.max(80, y) 
  }
})

// 提供用户信息给子组件
provide('userInfo', me)
provide('addToCanvasAgent', computed(() => runtimeAvailable.value ? handleSendToAssistant : null))
provide('openAccountAction', openAccountAction)

// 提供交互模式给子组件
provide('interactionMode', interactionMode)
provide('showCanvasMiniMap', showCanvasMiniMap)
provide('canvasPromptInputScale', canvasPromptInputScale)
provide('canvasFullscreenOverlayControls', {
  setActive: setCanvasFullscreenOverlayActive
})

function toggleCanvasMiniMap() {
  showCanvasMiniMap.value = !showCanvasMiniMap.value
}

// 打开模板面板
function openTemplates() {
  toggleLeftPanel('templates')
}

// 关闭模板面板
function closeTemplates() {
  showTemplates.value = false
}

// 提供打开模板函数给子组件
provide('openTemplates', openTemplates)

// 切换工作流面板（打开/关闭）
function openWorkflowPanel() {
  toggleLeftPanel('workflow')
}

// 关闭工作流面板
function closeWorkflowPanel() {
  showWorkflowPanel.value = false
}

// 工作流加载后的回调（在新标签中打开）
async function handleWorkflowLoaded(workflow) {
  try {
    console.log('[Canvas] 工作流已加载:', workflow?.name, 'nodes:', workflow?.nodes?.length)
    
    if (!workflow || !workflow.nodes) {
      console.error('[Canvas] 工作流数据无效:', workflow)
      displayToast(translateUi('uiMessages.m515a19f5fb5f'), 'error')
      return
    }
    
    // 检测是否需要迁移（旧的 blob URL 或 base64 数据）
    if (needsMigration(workflow)) {
      console.log('[Canvas] 检测到需要迁移的旧数据格式')
      const analysis = analyzeWorkflow(workflow)
      
      if (analysis.base64Data.length > 0) {
        try {
          displayToast(translateUi('uiMessages.made6f8786d56'), 'info', 30000)
          const result = await migrateWorkflowData(workflow, (current, total, status) => {
            console.log(`[Canvas] 迁移进度: ${current}/${total} - ${status}`)
          })
          workflow.nodes = result.nodes
          closeToast()
          if (result.migratedCount > 0) {
            displayToast(translateUi('uiMessages.m9738e53f014d', { value1: (result.migratedCount) }), 'success')
          }
        } catch (error) {
          console.error('[Canvas] 数据迁移失败:', error)
          closeToast()
          displayToast(translateUi('uiMessages.m51ffba4e662f') + error.message, 'error')
        }
      } else if (analysis.blobUrls.length > 0) {
        displayToast(translateUi('uiMessages.m0b2b51dc82c4', { value1: (analysis.blobUrls.length) }), 'warning')
      }
    }
    
    // 在新标签中打开
    const tab = organizationPreviewController.beforeCanvasSwitch(
      () => canvasStore.openWorkflowInNewTab(workflow)
    )
    if (!tab) {
      displayToast(translateUi('uiMessages.mc6b9b3400227'), 'warning')
      return
    }
    
    // 如果是已保存的工作流，启用自动保存
    if (workflow.id && !autoSaveEnabled.value) {
      autoSaveEnabled.value = true
      startAutoSave()
    }
    
    console.log('[Canvas] 工作流加载完成, tab:', tab?.id)
  } catch (error) {
    console.error('[Canvas] 工作流加载异常:', error)
    displayToast(translateUi('uiMessages.mf96732dff855') + error.message, 'error')
  }
}

// 新建工作流的回调
function handleWorkflowNew() {
  console.log('[Canvas] 新建工作流')
  organizationPreviewController.beforeCanvasSwitch(() => canvasStore.createTab())
}

// 标签切换
function handleTabSwitch(tab) {
  organizationPreviewController.beforeCanvasSwitch(() => canvasStore.switchToTab(tab.id))
}

// 标签关闭
function handleTabClose(tabId) {
  organizationPreviewController.beforeCanvasSwitch(() => canvasStore.closeTab(tabId))
}

// 新建标签
function handleTabNew() {
  organizationPreviewController.beforeCanvasSwitch(() => canvasStore.createTab())
}

// 标签保存
function handleTabSave(tabId) {
  // 切换到该标签并打开保存对话框
  organizationPreviewController.beforeCanvasSwitch(() => canvasStore.switchToTab(tabId))
  showSaveDialog.value = true
}

// 提供打开工作流面板函数给子组件
provide('openWorkflowPanel', openWorkflowPanel)

// 切换资产面板（打开/关闭）
function openAssetPanel() {
  referenceTargetNodeId.value = null
  toggleLeftPanel('asset')
}

function openReferencePicker(nodeId) {
  if (!canvasStore.nodes.some(node => node.id === nodeId)) return
  closeLeftPanels()
  referenceTargetNodeId.value = nodeId
  showAssetPanel.value = true
}

// 关闭资产面板
function closeAssetPanel() {
  showAssetPanel.value = false
  referenceTargetNodeId.value = null
}

function connectReferenceSource(source) {
  const targetId = referenceTargetNodeId.value
  if (!targetId || !isCanvasReferenceSource(source) || source.id === targetId ||
      !canvasStore.nodes.some(node => node.id === targetId)) return
  canvasStore.addEdge({ source: source.id, target: targetId })
  canvasStore.selectNode(targetId)
  autoSaveWorkflow({ force: true, reason: 'reference-picker' })
}

function handleAssetPanelNodeSelect(nodeId) {
  if (!referenceTargetNodeId.value) {
    handleDirectorySelectLocate(nodeId)
    return
  }
  connectReferenceSource(canvasStore.nodes.find(node => node.id === nodeId))
}

function handleReferenceAssetSelect(asset) {
  const target = canvasStore.nodes.find(node => node.id === referenceTargetNodeId.value)
  if (!target || !['image', 'video', 'audio'].includes(asset?.type) || !asset.url) return
  const existing = findCanvasReferenceAssetNode(canvasStore.nodes, asset)
  const source = existing || handleAssetInsert(asset, {
    x: target.position.x - 360,
    y: target.position.y + canvasStore.edges.filter(edge => edge.target === target.id).length * 90
  })
  connectReferenceSource(source)
}

// 资产插入到画布
function handleAssetInsert(asset, referencePosition = null) {
  console.log('[Canvas] 插入资产:', asset)
  
  // 计算当前画布视口中心偏左的位置
  const viewport = canvasStore.viewport
  const zoom = viewport.zoom || 1
  
  // 屏幕中心（考虑左侧工具栏约90px）
  const screenCenterX = (window.innerWidth - 90) / 2 + 90
  const screenCenterY = window.innerHeight / 2
  
  // 将屏幕坐标转换为画布坐标，并偏左200px
  const position = {
    x: (screenCenterX - viewport.x) / zoom - 200,
    y: (screenCenterY - viewport.y) / zoom - 100
  }
  
  let nodeType = 'text-input'
  let nodeData = {}
  
  switch (asset.type) {
    case 'text':
      nodeType = 'text-input'
      nodeData = {
        title: asset.name || translateUi('uiMessages.md896dd701835'),
        text: asset.content || '',  // TextNode 使用 text 字段
        fromAsset: true,
        assetId: asset.id
      }
      break
    case 'image':
      nodeType = 'image-input'
      nodeData = {
        title: asset.name || t('canvas.nodes.imageAsset'),
        label: asset.name || t('canvas.nodes.image'),
        // ImageNode 使用 sourceImages 数组存储上传的图片
        sourceImages: [asset.url],
        nodeRole: 'source',
        fromAsset: true,
        assetId: asset.id,
        metadata: asset.metadata || {},
        digitalHumanAssetId: asset.digitalHumanAssetId || asset.metadata?.digitalHumanAssetId || '',
        digitalHumanChannelId: asset.digitalHumanChannelId || asset.metadata?.channelId || '',
        assetType: asset.assetType || ''
      }
      break
    case 'video':
      nodeType = 'video-input'
      nodeData = {
        title: asset.name || t('canvas.nodes.videoAsset'),
        label: asset.name || t('canvas.nodes.video'),
        // VideoNode 使用 output.url 显示视频
        // 设置 status 为 success 触发视频预览显示
        status: 'success',
        detectAspectRatio: true,
        output: {
          type: 'video',
          url: asset.url
        },
        fromAsset: true,
        assetId: asset.id
      }
      break
    case 'audio':
      nodeType = 'audio-input'
      nodeData = {
        title: asset.name || t('canvas.nodes.audioAsset'),
        label: asset.name || t('canvas.nodes.audio'),
        // AudioNode 支持 audioUrl 和 output.url
        audioUrl: asset.url,
        status: 'success',
        output: {
          type: 'audio',
          url: asset.url
        },
        fromAsset: true,
        assetId: asset.id
      }
      break
    case 'sora-character':
      nodeType = 'character-card'
      nodeData = {
        title: asset.name || translateUi('uiMessages.m5bc33c18af21'),
        name: asset.name || translateUi('uiMessages.m440cf6aec248'),
        username: asset.metadata?.username || '',
        avatar: asset.url || asset.thumbnail_url || '',
        fromAsset: true,
        assetId: asset.id
      }
      break
    case 'seedance-character':
    case 'bytefor-character':
      nodeType = asset.type === 'bytefor-character' || asset.libraryType === 'bytefor' ? 'bytefor-character' : 'seedance-character'
      nodeData = {
        title: asset.assetName || (nodeType === 'bytefor-character' ? translateUi('uiMessages.meb2536ef9bc2') : translateUi('uiMessages.mf75444a8035e')),
        assetId: asset.assetId,
        assetUri: asset.assetUri || `asset://${asset.assetId}`,
        assetUrl: asset.assetUrl,
        groupId: asset.groupId,
        assetName: asset.assetName,
        status: asset.status || 'Active',
        assetType: asset.assetType,
        providerType: asset.providerType,
        thumbnailUrl: asset.thumbnailUrl,
        duration: asset.duration,
        width: 220,
        output: {
          type: getSeedanceMediaType(asset),
          url: asset.assetUri || `asset://${asset.assetId}`
        }
      }
      break
  }
  
  return canvasStore.addNode({
    type: nodeType,
    position: referencePosition || position,
    data: nodeData
  })
}

// 提供打开资产面板函数给子组件
provide('openAssetPanel', openAssetPanel)
provide('openReferencePicker', openReferencePicker)
provide('connectPromptAsset', (targetId, asset) => {
  const source = connectPromptAsset(canvasStore, targetId, asset, handleAssetInsert)
  if (!source) return null
  return { source, save: () => autoSaveWorkflow({ force: true, reason: 'prompt-asset' }) }
})

// 切换历史记录面板（打开/关闭）
function openHistoryPanel() {
  toggleLeftPanel('history')
}

// 关闭历史记录面板
function closeHistoryPanel() {
  showHistoryPanel.value = false
}

function openHistoryPicker(flowPosition = null) {
  closeLeftPanels()
  const { x, y, zoom = 1 } = canvasStore.viewport
  historyPickerPosition.value = flowPosition ? { ...flowPosition } : {
    x: (window.innerWidth / 2 - x) / zoom - 200,
    y: (window.innerHeight / 2 - y) / zoom - 100
  }
  showHistoryPanel.value = true
}

async function handleHistorySelection(items) {
  if (!historyPickerPosition.value || !items.length) return
  if (historyImagePickHandler) {
    const onSelect = historyImagePickHandler
    const image = items.find(item => item.type === 'image' && item.url)
    closeHistoryPanel()
    if (image) onSelect(image)
    return
  }
  const position = { ...historyPickerPosition.value }
  items.forEach((item, index) => {
    handleHistoryApply({ ...item, workflow_snapshot: null }, {
      x: position.x + index * 460,
      y: position.y
    })
  })
  closeHistoryPanel()
  await autoSaveWorkflow({ force: true, reason: 'history-picker' })
}

// 历史记录应用到画布（同时加载工作流节点）
function handleHistoryApply(historyItem, insertPosition = null) {
  console.log('[Canvas] 应用历史记录:', historyItem)
  
  // 计算当前画布视口中心偏左的位置
  const viewport = canvasStore.viewport
  const zoom = viewport.zoom || 1
  
  // 屏幕中心（考虑左侧工具栏约90px）
  const screenCenterX = (window.innerWidth - 90) / 2 + 90
  const screenCenterY = window.innerHeight / 2
  
  // 将屏幕坐标转换为画布坐标，并偏左200px
  const position = insertPosition || {
    x: (screenCenterX - viewport.x) / zoom - 200,
    y: (screenCenterY - viewport.y) / zoom - 100
  }
  
  let nodeType = 'image-input'
  let nodeData = {}
  
  switch (historyItem.type) {
    case 'image':
      nodeType = 'image-input'
      nodeData = {
        title: historyItem.name || t('canvas.historyPanel.imageResult'),
        label: historyItem.name || t('canvas.nodes.image'),
        sourceImages: [historyItem.url],
        nodeRole: 'source',
        fromHistory: true,
        historyId: historyItem.id,
        prompt: historyItem.prompt,
        model: historyItem.model
      }
      break
    case 'video':
      const historyVideoPosterUrl = historyItem.cover_url || historyItem.coverUrl || historyItem.thumbnail_url || historyItem.thumbnailUrl
      nodeType = 'video-input'
      nodeData = {
        title: historyItem.name || t('canvas.historyPanel.videoResult'),
        label: historyItem.name || t('canvas.nodes.video'),
        status: 'success',
        detectAspectRatio: true,
        output: {
          type: 'video',
          url: historyItem.url,
          thumbnail_url: historyVideoPosterUrl,
          thumbnailUrl: historyVideoPosterUrl
        },
        fromHistory: true,
        historyId: historyItem.id,
        thumbnail_url: historyVideoPosterUrl,
        thumbnailUrl: historyVideoPosterUrl,
        prompt: historyItem.prompt,
        model: historyItem.model,
        // 传递 task_id 用于角色创建
        taskId: historyItem.task_id,
        soraTaskId: historyItem.task_id
      }
      break
    case 'audio':
      nodeType = 'audio-input'
      nodeData = {
        title: historyItem.name || t('canvas.historyPanel.audioResult'),
        label: historyItem.name || t('canvas.nodes.audio'),
        audioUrl: historyItem.url,
        status: 'success',
        output: {
          type: 'audio',
          url: historyItem.url
        },
        fromHistory: true,
        historyId: historyItem.id,
        prompt: historyItem.prompt,
        model: historyItem.model
      }
      break
  }
  
  // 添加节点
  const newNode = canvasStore.addNode({
    type: nodeType,
    position,
    data: nodeData
  })
  
  // 如果有工作流快照，尝试恢复相关节点
  if (historyItem.workflow_snapshot) {
    try {
      const snapshot = typeof historyItem.workflow_snapshot === 'string' 
        ? JSON.parse(historyItem.workflow_snapshot) 
        : historyItem.workflow_snapshot
      
      if (snapshot.nodes && Array.isArray(snapshot.nodes)) {
        console.log('[Canvas] 恢复工作流快照节点:', snapshot.nodes.length)
        // 在新节点右侧依次添加快照中的节点
        let offsetX = 450
        snapshot.nodes.forEach((snapshotNode, index) => {
          if (snapshotNode.type && snapshotNode.data) {
            canvasStore.addNode({
              type: snapshotNode.type,
              position: {
                x: position.x + offsetX,
                y: position.y + (index * 50)
              },
              data: {
                ...snapshotNode.data,
                fromSnapshot: true
              }
            })
            offsetX += 400
          }
        })
      }
    } catch (error) {
      console.error('[Canvas] 解析工作流快照失败:', error)
    }
  }
}

// 提供打开历史记录面板函数给子组件
provide('openHistoryPanel', openHistoryPanel)

const historyDraftSaves = new Map()
async function persistNodeResult() {
  const tab = canvasStore.getCurrentTab()
  if (!tab) return
  // 等下游输入和 @ 引用的 watcher 写回，再一并提交。
  await nextTick()
  if (canvasStore.getCurrentTab()?.id !== tab.id) return
  saveCurrentWorkflowSession()
  if (!tab.workflowId) {
    let draft = historyDraftSaves.get(tab.id)
    if (!draft) {
      draft = autoSaveWorkflow({ force: true, reason: 'node-history' })
        .finally(() => historyDraftSaves.delete(tab.id))
      historyDraftSaves.set(tab.id, draft)
    }
    await draft
    if (!tab.workflowId) return
    saveCurrentWorkflowSession()
  }
  const result = await collaborationWriter.flush(tab.workflowId)
  if (result?.ok === false || result?.offline || result?.paused) {
    tab.hasChanges = true
    if (canvasStore.getCurrentTab()?.id !== tab.id) return
    if (tab.workflowSpaceType !== 'team' && !result.offline && !result.pending) {
      await autoSaveWorkflow({ force: true, reason: 'node-history' })
    }
    if (tab.hasChanges) displayToast(translateUi('canvas.syncPending'), 'warning')
  }
}
provide('persistNodeResult', persistNodeResult)

// 打开保存对话框
function openSaveDialog() {
  shareAfterSave.value = false
  showSaveDialog.value = true
}

function getEditorShareWorkflow(workflow = {}) {
  const currentTab = canvasStore.getCurrentTab()
  return {
    ...currentTab,
    ...workflow,
    id: workflow.id || currentTab?.workflowId || canvasStore.workflowMeta?.id || '',
    name: workflow.name || currentTab?.name || canvasStore.workflowMeta?.name || translateUi('onboarding.workflow.title'),
    description: workflow.description || currentTab?.description || canvasStore.workflowMeta?.description || '',
    space_type: workflow.space_type || currentTab?.workflowSpaceType || teamStore.globalSpaceType.value,
    team_id: workflow.team_id || currentTab?.workflowTeamId || teamStore.globalTeamId.value || ''
  }
}

function openWorkflowShareDialog(workflow) {
  const shareWorkflow = getEditorShareWorkflow(workflow)
  if (!shareWorkflow.id) return
  workflowToShare.value = shareWorkflow
  showWorkflowShareDialog.value = true
}

async function loadCurrentTeamWorkflowShareStatus() {
  const currentWorkflow = currentTeamWorkflow.value
  const requestId = ++teamWorkflowShareRequestId
  if (!currentWorkflow) {
    teamWorkflowShareStatus.value = null
    teamWorkflowShareLoading.value = false
    return
  }

  teamWorkflowShareLoading.value = true
  try {
    const result = await getWorkflowShareStatus(currentWorkflow.id)
    if (requestId !== teamWorkflowShareRequestId) return
    const data = result?.data || result || {}
    teamWorkflowShareStatus.value = { ...data, workflowId: currentWorkflow.id }
  } catch (error) {
    if (requestId === teamWorkflowShareRequestId) teamWorkflowShareStatus.value = null
    console.warn('[Canvas] 获取团队工作流分享状态失败:', error.message || error)
  } finally {
    if (requestId === teamWorkflowShareRequestId) teamWorkflowShareLoading.value = false
  }
}

watch(
  () => [currentTeamWorkflow.value?.id || '', currentTeamWorkflow.value?.teamId || ''],
  () => loadCurrentTeamWorkflowShareStatus(),
  { immediate: true }
)

function handleWorkflowShareUpdated() {
  workflowPanelRef.value?.forceRefresh?.()
  loadCurrentTeamWorkflowShareStatus()
}

async function openShareWorkflow() {
  const currentTab = canvasStore.getCurrentTab()
  if (!currentTab?.workflowId) {
    shareAfterSave.value = true
    showSaveDialog.value = true
    return
  }

  const saved = await quickSaveWorkflow()
  if (saved) openWorkflowShareDialog({
    id: currentTab.workflowId,
    name: currentTab.name,
    space_type: currentTab.workflowSpaceType,
    team_id: currentTab.workflowTeamId
  })
}

// 快速保存工作流（Ctrl+S 调用）
// 已有工作流直接更新，新工作流弹出对话框
async function quickSaveWorkflow() {
  const currentTab = canvasStore.getCurrentTab()

  if (findBlockingCanvasUploads(canvasStore.nodes, canvasStore.edges).length > 0) {
    displayToast(translateUi('uiMessages.m97f1343b0c9b'), 'warning', 3000)
    return false
  }
  
  // 检查是否有内容
  let workflowData
  try {
    workflowData = canvasStore.exportWorkflowForSave()
  } catch (error) {
    displayToast(translateUi('uiMessages.mab11eeb05921', { value1: (error.message || translateUi('canvas.unknownError')) }), 'warning', 3000)
    return false
  }
  if (!workflowData.nodes || workflowData.nodes.length === 0) {
    displayToast(translateUi('uiMessages.m02acc63e024a'), 'warning', 2000)
    return false
  }
  
  // 如果是已保存过的工作流，直接更新
  if (currentTab?.workflowId) {
    try {
      displayToast(translateUi('uiMessages.m91a18d716662'), 'info', 10000)
      
      const spaceParams = teamStore.getSpaceParams('current')
      const { saveWorkflow } = await import('@/api/canvas/workflow')
      
      await saveWorkflow({
        id: currentTab.workflowId,
        name: currentTab.name,
        uploadToCloud: false,
        spaceType: spaceParams.spaceType,
        teamId: spaceParams.teamId,
        ...workflowData
      })
      
      canvasStore.markCurrentTabSaved(currentTab.workflowId, null, null, currentTab.id)
      persistManualSaveRecoverySnapshot()
      lastAutoSave.value = new Date()
      displayToast(translateUi('uiMessages.mdda64dc2bbe2', { value1: (currentTab.name) }), 'success', 2000)
      console.log('[Canvas] 快速保存成功:', currentTab.name)
      
      // 刷新工作流面板
      if (workflowPanelRef.value && typeof workflowPanelRef.value.forceRefresh === 'function') {
        workflowPanelRef.value.forceRefresh()
      }
      return true
    } catch (error) {
      console.error('[Canvas] 快速保存失败:', error)
      displayToast(translateUi('uiMessages.mab11eeb05921', { value1: (error.message || translateUi('canvas.unknownError')) }), 'error', 3000)
      return false
    }
  } else {
    // 新建工作流，打开保存对话框
    showSaveDialog.value = true
    return false
  }
}

// 提供快速保存函数给子组件（Ctrl+S 使用）
provide('quickSaveWorkflow', quickSaveWorkflow)

// 提供打开保存对话框函数给子组件
provide('openSaveDialog', openSaveDialog)

// 关闭保存对话框
function closeSaveDialog() {
  showSaveDialog.value = false
}

// 🔧 显示 Toast 通知
function displayToast(message, type = 'info', duration = 3000) {
  toastMessage.value = message
  toastType.value = type
  toastDuration.value = duration
  showToast.value = true
}

// 🔧 关闭 Toast
function closeToast() {
  showToast.value = false
}

// 🔧 保存中回调（立即显示保存中提示）
function handleWorkflowSaving(data) {
  console.log('[Canvas] 工作流保存中:', data.name)
  displayToast(translateUi('uiMessages.m0ad1155a4a69', { value1: (data.name) }), 'info', 10000) // 10秒超时
}

// 🔧 保存失败回调
function handleWorkflowSaveError(data) {
  console.error('[Canvas] 工作流保存失败:', data.message)
  shareAfterSave.value = false
  displayToast(translateUi('uiMessages.mab11eeb05921', { value1: (data.message) }), 'error', 5000)
}

// 保存成功回调
function handleWorkflowSaved(workflow) {
  console.log('[Canvas] 工作流保存成功:', workflow)
  const shouldOpenShare = shareAfterSave.value
  shareAfterSave.value = false

  // 🔧 显示保存成功提示
  displayToast(translateUi('uiMessages.me14d603e9d29', { value1: (workflow.name) }), 'success', 2000)

  canvasStore.markCurrentTabSaved(workflow.id, workflow.workflow_uid, workflow, workflow.client_tab_id)
  persistManualSaveRecoverySnapshot()

  // 启用自动保存
  if (!autoSaveEnabled.value) {
    autoSaveEnabled.value = true
    startAutoSave()
  }

  lastAutoSave.value = new Date()

  // 🔧 修复：立即刷新工作流面板，确保用户能立即看到最新保存的工作流
  if (workflowPanelRef.value && typeof workflowPanelRef.value.forceRefresh === 'function') {
    workflowPanelRef.value.forceRefresh()
    console.log('[Canvas] 已触发工作流面板刷新')
  }

  if (shouldOpenShare) openWorkflowShareDialog(workflow)
}

function persistManualSaveRecoverySnapshot() {
  try {
    saveCurrentWorkflowSession()
    const workflowData = getCurrentWorkflowData()
    if (workflowData?.nodes?.length > 0) {
      saveToHistory(workflowData)
    }
  } catch (error) {
    console.warn('[Canvas] 手动保存后刷新本地恢复快照失败:', error?.message || error)
  }
}

// 自动保存函数
async function autoSaveWorkflow(options = {}) {
  const { force = false, reason = 'autosave' } = options
  // 性能优化: 拖拽中途跳过自动保存，避免在高频事件期间触发昂贵的序列化和网络请求
  if (_isCanvasDragging && !force) {
    console.log('[Canvas] 自动保存跳过：节点拖拽中')
    return
  }

  const currentTab = canvasStore.getCurrentTab()

  // 检查是否有内容需要保存
  if (!currentTab) {
    return
  }

  // 只读（工作流正在其他会话编辑）时不保存
  if (currentTab.workflowId && canvasEditLease.isReadonly(currentTab.workflowId)) {
    return
  }

  if (findBlockingCanvasUploads(canvasStore.nodes, canvasStore.edges).length > 0) {
    console.log('[Canvas] 自动保存跳过：素材仍在上传，请等待完成后重试')
    return
  }
  
  // 检查是否有节点正在上传文件，如果有则延迟保存，避免丢失数据
  const uploadingNodes = canvasStore.nodes.filter(n => n.data?.isUploading)
  if (uploadingNodes.length > 0) {
    console.log(`[Canvas] 自动保存跳过：${uploadingNodes.length} 个节点正在上传文件，等待上传完成`)
    return
  }
  
  // 检查是否有上传失败的节点，触发后台重试
  const failedNodes = canvasStore.nodes.filter(n => n.data?.uploadFailed)
  if (failedNodes.length > 0 && uploadManager.failedCount > 0) {
    console.log(`[Canvas] 发现 ${failedNodes.length} 个上传失败的节点，触发后台重试`)
    uploadManager.retryAllFailed()
  }
  
  // 🔧 使用 exportWorkflowForSave 清理 base64/blob 数据，避免存储膨胀
  const workflowData = canvasStore.exportWorkflowForSave()
  
  // Agent 在空白画布首次发消息时也需要持久化的目标工作流。
  const agentDraft = !currentTab.workflowId && reason === 'agent-draft'
  if (!workflowData.nodes || (!agentDraft && workflowData.nodes.length === 0)) {
    if (reason === 'handover' && workflowData.nodes?.length === 0) return true
    return
  }

  // 团队工作流的服务端写入只走增量协议；自动保存仅保留本地恢复快照，
  // 避免旧的完整节点集合覆盖其他成员刚提交的节点。
  if (currentTab.workflowId && currentTab.workflowSpaceType === 'team') {
    saveCurrentWorkflowSession()
    await collaborationWriter.flush()
    return
  }
  
  // 如果是已保存的工作流且没有变更，跳过
  if (currentTab.workflowId && !currentTab.hasChanges && !force) {
    return
  }
  
  const spaceParams = teamStore.getSpaceParams('current')
  try {
    const [{ saveWorkflowRaw }, { serializeWorkflow }] = await Promise.all([
      import('@/api/canvas/workflow'),
      import('@/utils/workflowSerializer')
    ])

    // 🚀 序列化全部丢给 Worker，主线程不再被 JSON.stringify 卡 200-500ms
    const MAX_AUTO_SAVE_SIZE = 100 * 1024 * 1024 // 100MB

    // 🔧 新建工作流也支持自动保存（作为草稿）
    if (currentTab.workflowId) {
      const payload = {
        id: currentTab.workflowId,
        name: currentTab.name,
        uploadToCloud: false,
        spaceType: spaceParams.spaceType,
        teamId: spaceParams.teamId,
        ...workflowData
      }
      const { json, size, viaWorker, elapsed } = await serializeWorkflow(payload)
      if (size > MAX_AUTO_SAVE_SIZE) {
        console.warn(`[Canvas] 自动保存跳过：数据过大 (${(size / 1024 / 1024).toFixed(1)}MB)，请手动保存`)
        displayToast(translateUi('uiMessages.m631532087868', { value1: ((size / 1024 / 1024).toFixed(0)) }), 'warning', 3000)
        return
      }
      console.log(`[Canvas] autosave 序列化 ${(size / 1024).toFixed(1)}KB ${viaWorker ? '(worker)' : '(main)'} ${elapsed?.toFixed?.(1) || '?'}ms`)
      const saved = await saveWorkflowRaw(json)
      if (saved?.success === false) return false
      canvasStore.markCurrentTabSaved(payload.id, null, null, currentTab.id)
      lastAutoSave.value = new Date()
      console.log(`[Canvas] 自动保存成功（更新, reason=${reason}）:`, currentTab.name)
      return true
    } else {
      // 🔧 新建工作流：创建草稿保存
      if (agentDraft || workflowData.nodes.length >= 2 || reason === 'history-picker' || reason === 'node-history') {
        const payload = {
          name: currentTab.name || translateUi('uiMessages.mb0f9ff13e0a1', { value1: (new Date().toLocaleTimeString(uiLanguage.value, { hour: '2-digit', minute: '2-digit' })) }),
          uploadToCloud: false,
          isDraft: true,
          spaceType: spaceParams.spaceType,
          teamId: spaceParams.teamId,
          ...workflowData
        }
        const { json, size, viaWorker, elapsed } = await serializeWorkflow(payload)
        if (size > MAX_AUTO_SAVE_SIZE) {
          console.warn(`[Canvas] 自动保存跳过：数据过大 (${(size / 1024 / 1024).toFixed(1)}MB)，请手动保存`)
          displayToast(translateUi('uiMessages.m631532087868', { value1: ((size / 1024 / 1024).toFixed(0)) }), 'warning', 3000)
          return
        }
        console.log(`[Canvas] autosave 序列化 ${(size / 1024).toFixed(1)}KB ${viaWorker ? '(worker)' : '(main)'} ${elapsed?.toFixed?.(1) || '?'}ms`)
        const result = await saveWorkflowRaw(json)
        
        // 更新标签信息
        if (result?.workflow?.id) {
          canvasStore.markCurrentTabSaved(result.workflow.id, result.workflow.workflow_uid, result.workflow, currentTab.id)
          lastAutoSave.value = new Date()
          console.log(`[Canvas] 自动保存成功（新建草稿, reason=${reason}）:`, result.workflow.name)
          
          // 显示保存成功提示
          displayToast(translateUi('uiMessages.m5425ebbe9ce0'), 'success', 2000)
        }
      }
    }
  } catch (error) {
    // 自动保存失败时，只记录日志不打断用户
    if (error.message?.includes('过大') || error.message?.includes('too large')) {
      console.warn('[Canvas] 自动保存失败：数据过大，请手动保存')
    } else {
      console.error('[Canvas] 自动保存失败:', error.message || error)
    }
  }
}

// ========== 🚀 FPS 自适应降级监控 ==========
let canvasFpsMonitor = null
let fpsLargeCanvasNotified = false

function startCanvasFpsMonitor() {
  if (canvasFpsMonitor) return
  if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') return
  canvasFpsMonitor = createCanvasFpsMonitor({
    windowMs: 1000,
    degradeThreshold: 30,
    recoverThreshold: 55,
    degradeWindows: 3,
    recoverWindows: 5,
    getBaselineTier: () => canvasStore.baselinePerformanceMode,
    getCurrentTier: () => canvasStore.performanceMode,
    applyTier: (tier, info) => {
      console.log(`[CanvasFPS] ${info.reason} fps=${info.fps?.toFixed(1)} ${info.from} → ${tier}`)
      if (tier === canvasStore.baselinePerformanceMode) {
        canvasStore.setPerformanceMode(null)
      } else {
        canvasStore.setPerformanceMode(tier)
      }
      // 节点数 >1500 时一次性提示用户已进入高性能模式
      if (!fpsLargeCanvasNotified && canvasStore.nodes.length > 1500 && tier !== 'full') {
        fpsLargeCanvasNotified = true
        try {
          displayToast(translateUi('uiMessages.m8eb389e9bc19'), 'info', 4000)
        } catch (_) { /* noop */ }
      }
    }
  })
  canvasFpsMonitor.start()
}

function stopCanvasFpsMonitor() {
  if (canvasFpsMonitor) {
    canvasFpsMonitor.stop()
    canvasFpsMonitor = null
  }
}

// 启动自动保存定时器（后台静默保存已保存工作流进度）
// 🔧 节点多时缩短间隔，并用 setTimeout 递归按当前节点数动态调整下次延迟
function startAutoSave() {
  if (autoSaveInterval.value) {
    clearTimeout(autoSaveInterval.value)
    autoSaveInterval.value = null
  }

  const scheduleNext = () => {
    // 节点 > 50 时用 20 秒，缩小大画布的丢失窗口
    const delay = canvasStore.nodes.length > 50
      ? AUTO_SAVE_INTERVAL_LARGE_MS
      : AUTO_SAVE_INTERVAL_MS
    autoSaveInterval.value = setTimeout(async () => {
      try {
        await autoSaveWorkflow({ reason: 'interval' })
      } catch (e) {
        // autoSaveWorkflow 内部已处理异常，这里兜底防止打断定时链
      }
      // 🔧 周期性刷新本地会话快照（不再只依赖退出事件），大会话 await 落 IndexedDB
      try {
        await saveCurrentWorkflowSessionAsync()
      } catch (e) {
        // 会话快照失败不影响下一周期
      }
      scheduleNext()
    }, delay)
  }

  scheduleNext()
  console.log(`[Canvas] 自动保存已启用，间隔: 节点>50 时 ${AUTO_SAVE_INTERVAL_LARGE_MS / 1000}秒，否则 ${AUTO_SAVE_INTERVAL_MS / 1000}秒`)
}

// 停止自动保存
function stopAutoSave() {
  if (autoSaveInterval.value) {
    clearTimeout(autoSaveInterval.value)
    autoSaveInterval.value = null
  }
}

// 获取当前工作流数据（用于历史自动保存）
function getCurrentWorkflowData() {
  const currentTab = canvasStore.getCurrentTab()
  if (!currentTab) return null
  
  // 同步当前画布状态到 tab
  const workflowData = canvasStore.exportWorkflow()
  
  return {
    name: currentTab.name || translateUi('uiMessages.m9e1ed202e684'),
    description: currentTab.description || canvasStore.workflowMeta?.description || '',
    tabId: currentTab.id,
    workflowId: currentTab.workflowId,
    nodes: workflowData.nodes,
    edges: workflowData.edges,
    viewport: workflowData.viewport
  }
}

function saveCurrentWorkflowSession() {
  const session = canvasStore.exportWorkflowSession()
  if (!session?.tabs?.length) {
    clearWorkflowSession()
    return false
  }
  return saveWorkflowSession(session)
}

// 🔧 周期性快照专用：大会话能 await IndexedDB 完整落盘
async function saveCurrentWorkflowSessionAsync() {
  const session = canvasStore.exportWorkflowSession()
  if (!session?.tabs?.length) {
    clearWorkflowSession()
    return false
  }
  return saveWorkflowSessionAsync(session)
}

async function tryAutoRestoreWorkflowSession() {
  const sessionToken = localStorage.getItem('token')
  if (!sessionToken) return false
  try {
    // 🔧 异步读取：同时兼顾 localStorage 内联会话与 IndexedDB 大会话
    const session = await getWorkflowSessionAsync()
    if (localStorage.getItem('token') !== sessionToken) return false
    if (!session?.tabs?.length) {
      return false
    }

    const restored = canvasStore.restoreWorkflowSession(session)
    if (restored) {
      console.log(`[Canvas] 已恢复 ${session.tabs.length} 个工作流标签`)
    }
    return restored
  } catch (error) {
    console.error('[Canvas] 恢复工作流标签会话失败:', error)
    return false
  }
}

// 🆕 自动恢复最近的工作流（进入画布时使用）
// 历史记录已在 workflowAutoSave 中按保留期清理，这里直接恢复最新一条。
function tryAutoRestoreRecentWorkflow() {
  try {
    const history = getWorkflowHistory()
    if (!history || history.length === 0) {
      console.log('[Canvas] 没有工作流历史记录')
      return false
    }
    
    // 获取最近的历史记录
    const recentWorkflow = history[0]
    const now = Date.now()
    const savedAt = recentWorkflow.savedAt || 0
    const ageMinutes = (now - savedAt) / (1000 * 60)
    
    // 检查是否有有效的节点数据
    if (!recentWorkflow.nodes || recentWorkflow.nodes.length === 0) {
      console.log('[Canvas] 最近的工作流没有节点数据')
      return false
    }
    
    console.log(`[Canvas] 自动恢复工作流: "${recentWorkflow.name}" | 节点数: ${recentWorkflow.nodeCount} | ${ageMinutes.toFixed(1)} 分钟前保存`)
    
    // 使用 canvasStore 恢复工作流
    canvasStore.openWorkflowInNewTab({
      id: recentWorkflow.workflowId || null,
      name: recentWorkflow.name || translateUi('uiMessages.ma18f30d692a3'),
      description: recentWorkflow.description || '',
      nodes: recentWorkflow.nodes,
      edges: recentWorkflow.edges || [],
      viewport: recentWorkflow.viewport || { x: 0, y: 0, zoom: 1 }
    })
    
    return true
  } catch (error) {
    console.error('[Canvas] 自动恢复工作流失败:', error)
    return false
  }
}

// 🔧 服务器恢复回退：本地会话/历史都失效时，从上次活动的已保存工作流加载（userId 隔离）
async function tryRestoreFromServerPointer() {
  const sessionToken = localStorage.getItem('token')
  if (!sessionToken) return false
  try {
    const pointer = getLastActiveWorkflowPointer()
    if (!pointer?.workflowId) {
      return false
    }
    // userId 隔离：指针的 userId 必须与当前登录用户一致
    if (me.value && String(pointer.userId) !== String(me.value.id)) {
      console.log('[Canvas] 服务器回退跳过：指针 userId 与当前用户不匹配')
      return false
    }

    console.log('[Canvas] 本地恢复失败，尝试从服务器加载上次工作流:', pointer.workflowId)
    const result = await loadWorkflowFromServer(pointer.workflowId)
    if (localStorage.getItem('token') !== sessionToken) return false
    if (result?.workflow) {
      canvasStore.openWorkflowInNewTab(result.workflow)
      console.log('[Canvas] 已从服务器恢复工作流:', result.workflow.name)
      return true
    }
    return false
  } catch (error) {
    console.warn('[Canvas] 从服务器回退加载工作流失败:', error.message || error)
    return false
  }
}

// 启动历史工作流自动保存（localStorage，1分钟间隔）
function initHistoryAutoSave() {
  startHistoryAutoSave(getCurrentWorkflowData)
  console.log('[Canvas] 历史工作流自动保存已启动')
}

// 恢复后台任务 - 为未完成的任务订阅更新
function restoreBackgroundTasks() {
  const pendingTasks = getPendingTasks()
  console.log(`[Canvas] 恢复 ${pendingTasks.length} 个后台任务`)
  
  for (const task of pendingTasks) {
    // 订阅任务更新
    subscribeTask(task.taskId, {
      onProgress: (updatedTask) => {
        // 更新节点状态
        updateNodeFromTask(updatedTask)
      },
      onComplete: (completedTask) => {
        console.log('[Canvas] 后台任务完成:', completedTask.taskId)
        updateNodeFromTask(completedTask)
        if (completedTask.metadata?.clientSubmissionId) {
          removeGenerationSubmission(completedTask.metadata.clientSubmissionId)
        }
        // 与全局事件路径保持一致：完成后立即去抖落库
        schedulePersistAfterTask(`restore-complete:${completedTask.taskId}`)
        // 延迟清理完成的任务
        setTimeout(() => removeCompletedTask(completedTask.taskId), 5000)
      },
      onError: (failedTask) => {
        console.log('[Canvas] 后台任务失败:', failedTask.taskId)
        updateNodeFromTask(failedTask)
        if (failedTask.metadata?.clientSubmissionId) {
          removeGenerationSubmission(failedTask.metadata.clientSubmissionId)
        }
        schedulePersistAfterTask(`restore-failed:${failedTask.taskId}`)
        setTimeout(() => removeCompletedTask(failedTask.taskId), 5000)
      }
    })
  }
}

async function fetchVideoSubmissionRecovery(submissionId) {
  const token = localStorage.getItem('token')
  const response = await fetch(getApiUrl(`/api/videos/submission/${encodeURIComponent(submissionId)}`), {
    headers: {
      ...getTenantHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  })

  if (response.status === 404) return null

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.message || data.error || translateUi('uiMessages.m1c1240925644', { value1: (response.status) }))
  }
  return data
}

function clearPendingVideoSubmissionRecoveryTimer() {
  if (_pendingVideoSubmissionRecoveryTimer) {
    clearTimeout(_pendingVideoSubmissionRecoveryTimer)
    _pendingVideoSubmissionRecoveryTimer = null
  }
}

function shouldRetryPendingVideoSubmissionRecovery(result) {
  if (!result || (result.notFound || result.errors || result.missingNode) <= 0) return false
  return getPendingGenerationSubmissions({ type: 'video', includeDeleted: false })
    .some(submission => !submission.taskId && submission.status !== 'task-created')
}

function schedulePendingVideoSubmissionRecoveryRetry(result) {
  clearPendingVideoSubmissionRecoveryTimer()
  if (!shouldRetryPendingVideoSubmissionRecovery(result)) return

  _pendingVideoSubmissionRecoveryTimer = setTimeout(() => {
    _pendingVideoSubmissionRecoveryTimer = null
    startPendingVideoSubmissionRecovery({ retry: true }).catch(error => {
      console.warn('[Canvas] 视频提交恢复重试失败:', error?.message || error)
    })
  }, PENDING_VIDEO_SUBMISSION_RECOVERY_INTERVAL_MS)
}

async function startPendingVideoSubmissionRecovery({ retry = false } = {}) {
  if (!retry) {
    _pendingVideoSubmissionRecoveryAttempts = 0
  }
  _pendingVideoSubmissionRecoveryAttempts += 1

  const result = await recoverPendingCanvasVideoSubmissions({
    canvasStore,
    fetchSubmissionStatus: fetchVideoSubmissionRecovery,
    ensureTaskPolling
  })

  if (result.recovered || result.completed || result.failed) {
    console.log('[Canvas] 已恢复视频提交任务:', result)
    saveCurrentWorkflowSession()
    schedulePersistAfterTask('pending-video-submission-recovered')
  } else if (result.checked || result.notFound || result.errors || result.missingNode || result.skippedDeleted) {
    console.log('[Canvas] 视频提交恢复检查完成:', result)
  }

  if (result.recovered || result.completed || result.failed) {
    restoreBackgroundTasks()
  }
  schedulePendingVideoSubmissionRecoveryRetry(result)
  return result
}

function handleVideoSubmissionRecoveryRequested() {
  startPendingVideoSubmissionRecovery({ retry: true }).catch(error => {
    console.warn('[Canvas] 视频提交恢复请求失败:', error?.message || error)
  })
}

function reconcileTasksForActiveTab() {
  for (const node of canvasStore.nodes) {
    if (node.data?.status !== 'processing' || !node.data?.taskId) continue
    if (node.data.taskType === 'audio-generation') continue

    const task = ensureTaskPolling({
      taskId: node.data.taskId,
      type: node.data.taskType || 'image',
      nodeId: node.id,
      tabId: canvasStore.activeTabId
    })

    if (task && (task.status === 'completed' || task.status === 'failed')) {
      updateNodeFromTask(task)
    }
  }

  restoreBackgroundTasks()
}

function failZombieCanvasVideoNodes() {
  const pendingTaskIds = new Set(getPendingTasks().map(task => task.taskId))

  for (const node of canvasStore.nodes) {
    const taskId = getCanvasNodeTaskId(node)
    const hasBackgroundTask = taskId ? pendingTaskIds.has(taskId) : false

    if (shouldResumeCanvasVideoNodeWithoutTask(node, hasBackgroundTask)) {
      // 用泛化后的 taskType 推断（视频/图像/音频共享同一恢复路径）
      const backgroundType = getCanvasNodeBackgroundTaskType(node)
      registerTask({
        taskId,
        type: backgroundType,
        nodeId: node.id,
        tabId: canvasStore.activeTabId,
        metadata: {
          restoredFromCanvasNode: true
        }
      })
      pendingTaskIds.add(taskId)
      console.log(`[Canvas] 续接画布节点 ${node.id} 的任务 ${taskId} (type=${backgroundType})`)
      continue
    }

    if (shouldFailCanvasVideoNodeWithoutTask(node, hasBackgroundTask)) {
      const taskType = node?.data?.taskType
      const errorMsg = taskType === 'image-cutout'
        ? translateUi('uiMessages.m7dab233f8f06')
        : taskType === 'image-panorama'
          ? translateUi('uiMessages.m5f8b97183575')
          : (taskType === 'image-hd' || taskType === 'video-hd')
            ? translateUi('uiMessages.mdfe3696a74a7')
            : taskType === 'image' || taskType?.startsWith?.('image')
              ? translateUi('uiMessages.m68914f1f4116')
              : taskType === 'audio-edit'
                ? translateUi('uiMessages.mbdb9d6fede47')
                : translateUi('uiMessages.me0488332fb85')
      canvasStore.updateNodeData(node.id, {
        status: 'error',
        progress: null,
        error: withNoChargeNotice(errorMsg)
      })
    }
  }
}

function handleBackgroundTaskProgress(event) {
  const task = event.detail?.task
  if (!task) return
  updateNodeFromTask(task)
}

function handleBackgroundTaskComplete(event) {
  const task = event.detail?.task
  if (!task) return
  console.log('[Canvas] 后台任务完成:', task.taskId)
  updateNodeFromTask(task)
  if (task.metadata?.clientSubmissionId) {
    removeGenerationSubmission(task.metadata.clientSubmissionId)
  }
  // 任务完成结果（图片/视频/音频 URL）只在前端内存里更新，必须立即写库，
  // 避免刷新页面后 canvas_workflows.workflow_data 仍是旧值导致画布看不到结果。
  schedulePersistAfterTask(`complete:${task.taskId}`)
  if (task.type === 'image' && import.meta.env.VITE_FRAMETANGO === '1') refreshImageBalance()
  setTimeout(() => removeCompletedTask(task.taskId), 5000)
}

function handleBackgroundTaskFailed(event) {
  const task = event.detail?.task
  if (!task) return
  console.log('[Canvas] 后台任务失败:', task.taskId)
  updateNodeFromTask(task)
  if (task.metadata?.clientSubmissionId) {
    removeGenerationSubmission(task.metadata.clientSubmissionId)
  }
  // 失败状态也需要落库，否则刷新后节点会回到 processing 重新轮询拿到失败再次扣分前端体验差
  schedulePersistAfterTask(`failed:${task.taskId}`)
  setTimeout(() => removeCompletedTask(task.taskId), 5000)
}

function handleCanvasMediaUploadComplete(event) {
  schedulePersistAfterTask(`media-upload:${event.detail?.nodeId || 'unknown'}`)
}

// 任务完成后，去抖触发一次"立即持久化"
// 仅在工作流已经存在 workflowId 时直接调用 autoSaveWorkflow（已支持 hasChanges 检查）
// 新建工作流场景由 autoSaveWorkflow 内部"节点 >= 2 时自动建草稿"逻辑兜底
function schedulePersistAfterTask(reason = 'background-task') {
  if (_persistAfterTaskTimer) {
    clearTimeout(_persistAfterTaskTimer)
  }
  _persistAfterTaskTimer = setTimeout(() => {
    _persistAfterTaskTimer = null
    const currentTab = canvasStore.getCurrentTab?.()
    if (!currentTab) return
    // 注意：拖拽中不再跳过保存。
    // 原本跳过是为了减少拖拽期间的脏写，但任务完成结果（图片/视频 URL）是关键持久化点，
    // 一旦此时被拖拽 + 5s removeCompletedTask 清理叠加，就会出现"刷新后画布丢图"的事故。
    // 拖拽中触发的普通自动保存已被 autoSaveWorkflow 内部去抖控制，这里强制落库不会引入新风险。
    if (_isCanvasDragging) {
      console.log(`[Canvas] 任务完成期间正在拖拽，仍强制落库 (reason=${reason})`)
    }
    console.log(`[Canvas] 任务完成后触发立即持久化 (reason=${reason}, workflowId=${currentTab.workflowId || 'draft'})`)
    autoSaveWorkflow({ force: true, reason }).catch(err => {
      console.warn('[Canvas] 任务完成后立即持久化失败:', err?.message || err)
    })
  }, PERSIST_AFTER_TASK_DEBOUNCE_MS)
}

// 根据任务更新节点状态
function updateNodeFromTask(task) {
  const taskTabId = task.tabId || null
  const targetsActiveTab = !taskTabId || taskTabId === canvasStore.activeTabId
  const activeNode = targetsActiveTab
    ? canvasStore.nodes.find(n => n.id === task.nodeId)
    : null
  const inactiveTarget = activeNode
    ? null
    : canvasStore.findInactiveWorkflowTabNode(task.nodeId, taskTabId)
  const node = activeNode || inactiveTarget?.node || null
  const applyNodePatch = (patch) => {
    if (activeNode) {
      canvasStore.updateNodeData(task.nodeId, patch)
      return { active: true }
    }
    return canvasStore.updateInactiveWorkflowTabNodeData(task.nodeId, patch, taskTabId)
  }

  if (!node) {
    console.log(`[Canvas] 找不到任务关联的节点 (可能已被删除): ${task.nodeId}, 触发历史面板刷新作为兜底`)
    // 关键兜底：节点已删除时，生成结果仍然写入了后端历史表（image_history / video_history / music_history），
    // 显式派发一次历史失效事件，保证历史面板立刻拉到这条记录。
    // backgroundTaskManager.notifyTaskComplete 也会派发，这里是 progress/失败/恢复路径的额外加固。
    try {
      window.dispatchEvent(new CustomEvent('canvas-history-invalidate', {
        detail: { taskId: task.taskId, task, source: 'orphan-task' }
      }))
    } catch (e) {
      // ignore
    }
    return
  }
  
  if (task.status === 'completed' && task.result) {
    // 任务完成，更新节点数据
    const result = task.result
    
    // 各分支统一：用 getTaskMediaUrl 兜底 URL 提取；
    // 保留 taskId 防止刷新后丢失；status:'success' + progress:null 与节点级处理对齐。
    if (task.type === 'image') {
      const urls = collectImageTaskOutputUrls(result)
      if (urls.length > 0) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          output: {
            type: 'image',
            urls: [urls[0]],
            url: urls[0]
          }
        })
        console.log(`[Canvas] 图像任务完成，节点 ${task.nodeId} 已更新（${urls.length} 张）`)
      } else {
        console.warn(`[Canvas] 图像任务完成但未提取到 URL，保留 taskId: ${task.taskId}`)
        applyNodePatch({ taskId: task.taskId })
      }
    } else if (task.type === 'video-hd') {
      // 视频高清任务完成
      const videoUrl = getTaskMediaUrl(result, 'video')
      if (videoUrl) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          output: {
            type: 'video',
            url: videoUrl,
            sourceUrl: task.metadata?.sourceUrl
          },
          pointsCost: result.pointsCost || 0
        })
        console.log(`[Canvas] 高清任务完成，节点 ${task.nodeId} 已更新`)
      } else {
        applyNodePatch({ taskId: task.taskId })
      }
    } else if (task.type === 'image-hd') {
      const imageUrl = getTaskMediaUrl(result, 'image') || result.outputUrl || result.url
      if (imageUrl) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          output: {
            type: 'image',
            urls: [imageUrl]
          },
          pointsCost: result.pointsCost || 0,
          hdUpscaled: true
        })
        console.log(`[Canvas] 图片高清任务完成，节点 ${task.nodeId} 已更新`)
      } else {
        applyNodePatch({ taskId: task.taskId })
      }
    } else if (task.type === 'image-panorama') {
      const imageUrl = getTaskMediaUrl(result, 'image') || result.outputUrl || result.url
      if (imageUrl) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          output: {
            type: 'image',
            urls: [imageUrl]
          },
          pointsCost: result.pointsCost || 0,
          panoramaGenerated: true
        })
        console.log(`[Canvas] 生成全景图任务完成，节点 ${task.nodeId} 已更新`)
      } else {
        applyNodePatch({ taskId: task.taskId })
      }
    } else if (task.type === 'image-cutout') {
      const imageUrl = getTaskMediaUrl(result, 'image') || result.outputUrl || result.url
      if (imageUrl) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          output: {
            type: 'image',
            urls: [imageUrl]
          },
          cutoutResult: true,
          isTransparent: result.isTransparent,
          cutoutBgType: result.bgType
        })
        console.log(`[Canvas] 图片抠图任务完成，节点 ${task.nodeId} 已更新`)
      } else {
        applyNodePatch({ taskId: task.taskId })
      }
    } else if (task.type === 'audio-edit') {
      // 音频编辑任务完成
      const audioUrl = getTaskMediaUrl(result, 'audio') || result.audio_url || result.outputUrl || result.url
      if (audioUrl) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          audioUrl,
          audioData: audioUrl,
          ...(task.metadata?.operation === 'speed' ? { playbackRate: 1 } : {}),
          output: {
            ...(node.data.output || {}),
            type: 'audio',
            url: audioUrl,
            ...(Number.isFinite(Number(result.duration)) && Number(result.duration) > 0
              ? { duration: Number(result.duration) }
              : {})
          }
        })
        console.log(`[Canvas] 音频编辑任务完成，节点 ${task.nodeId} 已更新`)
      } else {
        applyNodePatch({ taskId: task.taskId })
      }
    } else if (task.type === 'video') {
      // 视频任务完成。
      // 使用 getTaskMediaUrl 提取 URL（与 video-hd / VideoNode 处理一致），
      // 并落盘 taskId/soraTaskId，刷新后可继续命中节点；
      // 状态写 'success'（与 VideoNode 节点级处理对齐，否则 success 样式不生效）。
      const videoUrl = getTaskMediaUrl(result, 'video')
      if (videoUrl) {
        applyNodePatch({
          status: 'success',
          progress: null,
          taskId: task.taskId,
          soraTaskId: result?.task_id || task.taskId,
          output: {
            ...node.data.output,
            type: 'video',
            url: videoUrl,
            thumbnail: result.thumbnail
          }
        })
        console.log(`[Canvas] 视频任务完成，节点 ${task.nodeId} 已更新`)
      } else {
        console.warn(`[Canvas] 视频任务完成但未提取到 URL，保留 taskId 等待节点级兜底重试: ${task.taskId}`)
        applyNodePatch({
          taskId: task.taskId,
          soraTaskId: result?.task_id || task.taskId
        })
      }
    }
    
    console.log(`[Canvas] 节点 ${task.nodeId} 已更新为完成状态`)
  } else if (task.status === 'failed') {
    // 任务失败
    const errorMsg = task.type === 'image-cutout'
      ? translateUi('uiMessages.me14905f40ed0')
      : (task.type === 'image-panorama' ? translateUi('uiMessages.m540570c4e3cd') : ((task.type === 'video-hd' || task.type === 'image-hd') ? translateUi('uiMessages.m8c799ce57125') : translateUi('uiMessages.ma3cfc7bf0426')))
    applyNodePatch({
      status: 'error',
      progress: null,
      error: withNoChargeNotice(task.error || errorMsg, errorMsg)
    })
  } else if (task.status === 'processing') {
    if (task.type === 'video' && node.data.status === 'success' &&
        node.data.taskId === task.taskId && node.data.output?.url) return
    // 任务进行中
    const progressText = task.type === 'image-cutout'
      ? translateUi('uiMessages.m265c6562cdfa')
      : (task.type === 'image-panorama' ? translateUi('uiMessages.m0db8ec220584') : ((task.type === 'video-hd' || task.type === 'image-hd') ? translateUi('uiMessages.m27f66d065ff4') : task.progress))
    applyNodePatch({
      status: 'processing',
      progress: progressText || task.progress
    })
  }
}

watch(() => canvasStore.activeTabId, (id, old) => {
  if (id && id !== old) {
    nextTick(() => reconcileTasksForActiveTab())
  }
})

function saveCanvasExitState(reason = 'exit') {
  const sessionSaved = saveCurrentWorkflowSession()
  const workflowData = getCurrentWorkflowData()
  const currentTab = canvasStore.getCurrentTab()

  try {
    sessionStorage.setItem('canvas_unload_timestamp', Date.now().toString())
    sessionStorage.setItem('canvas_unload_reason', reason)
    sessionStorage.setItem(
      'canvas_had_unsaved_work',
      workflowData?.nodes?.length > 0 ? 'true' : 'false'
    )
  } catch (e) {
    // 忽略卸载诊断写入失败
  }

  if (!workflowData || !workflowData.nodes || workflowData.nodes.length === 0) {
    return { sessionSaved, currentTab, workflowData: null, cleanedData: null }
  }

  saveToHistory(workflowData)
  console.log(`[Canvas] ${reason} 保存工作流标签会话和最近历史`)

  let cleanedData = null
  if (currentTab?.workflowId) {
    const hasUploading = canvasStore.nodes.some(n => n.data?.isUploading)
    if (hasUploading) {
      console.log(`[Canvas] ${reason} 跳过服务器保存：有文件正在上传`)
    } else {
      cleanedData = canvasStore.exportWorkflowForSave()
    }
  }

  return { sessionSaved, currentTab, workflowData, cleanedData }
}

function buildExitSavePayload(state) {
  if (!state?.currentTab?.workflowId || !state.cleanedData?.nodes?.length) return null

  const currentTab = state.currentTab
  const spaceParams = currentTab.workflowSpaceType
    ? {
        spaceType: currentTab.workflowSpaceType,
        teamId: currentTab.workflowSpaceType === 'team' ? currentTab.workflowTeamId : null
      }
    : teamStore.getSpaceParams('current')

  return {
    id: currentTab.workflowId,
    name: currentTab.name || translateUi('uiMessages.m9e1ed202e684'),
    description: currentTab.description || '',
    nodes: state.cleanedData.nodes,
    edges: state.cleanedData.edges,
    viewport: state.cleanedData.viewport,
    baseNodeVersions: state.cleanedData.baseNodeVersions,
    clientTabId: state.cleanedData.clientTabId,
    uploadToCloud: false,
    isBeforeUnload: true,
    spaceType: spaceParams.spaceType,
    teamId: spaceParams.teamId
  }
}

function sendBeaconExitSave(payload) {
  if (!payload || typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return false

  try {
    const headers = getTenantHeaders()
    const token = localStorage.getItem('token')
    const blob = new Blob([JSON.stringify({
      ...payload,
      _headers: {
        ...headers,
        ...canvasEditLease.getLeaseHeaders(payload.id),
        Authorization: token ? `Bearer ${token}` : undefined
      }
    })], { type: 'application/json' })

    if (blob.size >= 64 * 1024) {
      console.log('[Canvas] 关闭保存数据超过 sendBeacon 限制，仅保留本地恢复')
      return false
    }

    const sent = navigator.sendBeacon(getApiUrl('/api/canvas/workflows/beacon-save'), blob)
    console.log(`[Canvas] sendBeacon 关闭保存${sent ? '已发送' : '发送失败'}`)
    return sent
  } catch (e) {
    console.warn('[Canvas] sendBeacon 保存失败:', e)
    return false
  }
}

async function persistCurrentWorkflowOnExit(reason = 'exit', options = {}) {
  const state = saveCanvasExitState(reason)
  if (state.currentTab?.workflowId && canvasEditLease.isReadonly(state.currentTab.workflowId)) return false
  if (findBlockingCanvasUploads(canvasStore.nodes, canvasStore.edges).length > 0) {
    console.log(`[Canvas] ${reason} 跳过服务器保存：素材仍在上传，请等待完成后重试`)
    return false
  }
  const payload = buildExitSavePayload(state)
  if (!payload) return false

  if (state.currentTab?.workflowId && state.currentTab.workflowSpaceType === 'team') {
    try {
      const result = await collaborationWriter.flush(state.currentTab.workflowId)
      if (result?.paused || result?.offline || result?.ok === false) return false
      saveCurrentWorkflowSession()
      return true
    } catch (error) {
      console.warn(`[Canvas] ${reason} 团队协作增量提交失败，已保留本地恢复:`, error?.message || error)
      return false
    }
  }

  const persistKey = `${payload.id}:${state.currentTab?.hasChanges}:${payload.nodes.length}:${payload.edges?.length || 0}`
  if (exitPersistInFlight && lastExitPersistKey === persistKey) {
    return exitPersistInFlight
  }
  lastExitPersistKey = persistKey

  if (options.beaconOnly) {
    if (collaborationWriter.hasUnconfirmedWrites(payload.id)) return false
    return sendBeaconExitSave(payload)
  }

  exitPersistInFlight = (async () => {
    try {
      const { saveWorkflow } = await import('@/api/canvas/workflow')
      await saveWorkflow(payload)
      canvasStore.markCurrentTabSaved(payload.id, null, null, state.currentTab.id)
      lastAutoSave.value = new Date()
      console.log(`[Canvas] ${reason} 已更新已保存工作流: ${payload.name}`)
      return true
    } catch (error) {
      console.warn(`[Canvas] ${reason} 更新工作流失败，已保留本地恢复:`, error.message || error)
      return false
    } finally {
      exitPersistInFlight = null
    }
  })()

  return exitPersistInFlight
}

// 仍有未确认的编辑或与页面绑定的生成时，刷新前让用户有机会等待。
function handleBeforeUnload(event) {
  const pendingWrites = canvasStore.workflowTabs.some(tab => tab.workflowId && collaborationWriter.hasUnconfirmedWrites(tab.workflowId))
  persistCurrentWorkflowOnExit('beforeunload', { beaconOnly: true })
  if (pendingWrites || hasActiveTextNodeLlmRequests()) {
    if (pendingWrites) handleCanvasOnline()
    event.preventDefault()
    event.returnValue = ''
  }
}

function handleCanvasOnline() {
  collaborationWriter.flushPendingWorkflows().catch(error => console.warn('[CanvasCollab] 重连同步失败:', error?.message || error))
}

function handlePageHide() {
  persistCurrentWorkflowOnExit('pagehide', { beaconOnly: true })
}

function handleVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    persistCurrentWorkflowOnExit('visibility_hidden')
  }
}

// 加载用户信息
async function loadUserInfo() {
  try {
    const token = localStorage.getItem('token')
    if (!token) {
      console.log('[Canvas] 无 token，跳转到落地页')
      router.push('/')
      return
    }
    
    const hasProfile = !!me.value
    if (!hasProfile) {
      const user = await getMe()
      if (localStorage.getItem('token') !== token) return
      me.value = user
    }
    if (!me.value) {
      // getMe 返回 null 可能是网络错误、超时或 token 过期
      // 🔧 修复：不再跳转，保留在画布页面。用户已通过路由守卫认证，
      // 临时的 API 失败（网络抖动、后端重启）不应将用户踢出画布
      console.warn('[Canvas] 获取用户信息失败，保留在当前页面（不跳转）')
    } else {
      // 🔧 修复：检查是否切换了用户，如果是则清除上一个用户的工作流历史
      // 通过检查 sessionStorage 中保存的用户ID来判断
      const lastUserId = sessionStorage.getItem('canvas_last_user_id')
      if (lastUserId && lastUserId !== me.value.id.toString()) {
        console.log('[Canvas] 检测到用户切换，清除上一个用户的工作流历史')
        try {
          localStorage.removeItem('workflow_auto_saves')
          clearWorkflowSession()
          localStorage.removeItem('canvas_background_tasks')
          canvasStore.closeAllTabs()
          console.log('[Canvas] 已清除上一个用户的工作流历史和后台任务')
        } catch (e) {
          console.warn('[Canvas] 清除用户数据失败:', e)
        }
      }
      // 保存当前用户ID到 sessionStorage
      sessionStorage.setItem('canvas_last_user_id', me.value.id.toString())
      
      // 初始化团队空间
      teamStore.setCurrentUserId(me.value.id)
      await teamStore.restoreSpaceState({ deferPersonalLists: true })
      if (localStorage.getItem('token') !== token) return
      const teamId = teamStore.globalTeamId.value
      // 登录已返回基本资料，后续刷新不再阻塞画布，也不因超时清空头像和积分。
      if (hasProfile || teamId) {
        void applyCanvasProfile(getMe(!!teamId, { teamId }), teamId)
      }
    }
  } catch (e) {
    console.error('[Canvas] 加载用户信息失败:', e)
  } finally {
    loading.value = false
  }
}

// 完成通知可能早于扣分入账。短时间内连续出图时，仅保留最后一组复查。
let imageBalanceTimers = []
function refreshImageBalance() {
  const teamId = teamStore.globalTeamId.value
  const refresh = () => {
    if (!canvasSessionToken || localStorage.getItem('token') !== canvasSessionToken) return
    if (teamId !== teamStore.globalTeamId.value) return
    void handleUserInfoUpdated()
  }
  imageBalanceTimers.forEach(clearTimeout)
  refresh()
  imageBalanceTimers = [1500, 5000].map(delay => setTimeout(refresh, delay))
}

let canvasProfileRevision = 0
async function applyCanvasProfile(request, teamId) {
  const revision = ++canvasProfileRevision
  const token = localStorage.getItem('token')
  const user = await request
  if (revision !== canvasProfileRevision || !user || !token || token !== localStorage.getItem('token')) return
  if ((teamId || null) !== (teamStore.globalTeamId.value || null)) return
  me.value = user
}

async function handleUserInfoUpdated() {
  const teamId = teamStore.globalTeamId.value
  await applyCanvasProfile(getMe(true, { teamId }), teamId)
}

async function handleSpaceSwitched(e) {
  const { teamId } = e.detail || {}
  if (me.value) me.value.team_points = 0
  await applyCanvasProfile(getMe(true, { teamId }), teamId)
}

// 🔧 处理浏览器后退/前进按钮，防止意外离开画布
function handlePopState(event) {
  const workflowData = getCurrentWorkflowData()
  const hasWork = workflowData?.nodes?.length > 0
  
  if (hasWork) {
    // 有未保存的工作，阻止导航并提示用户
    console.log('[Canvas] 检测到 popstate 事件，有未保存的工作')
    
    // 将用户推回当前页面
    history.pushState(null, '', window.location.href)
    
    // 可以在这里显示一个确认对话框
    // 暂时只记录日志，不打断用户操作
  }
}

// 🔧 页面卸载时记录，用于调试意外刷新
function handleUnload() {
  saveCanvasExitState('unload_event')
}

// 检查并显示新手引导
function checkOnboarding() {
  const completed = localStorage.getItem('canvasOnboardingCompleted')
  const enabled = localStorage.getItem('canvasOnboardingEnabled')
  
  // 如果从未完成过（新用户），或者用户启用了每次提示
  if (!completed || enabled === 'true') {
    // 延迟显示，让画布先渲染完成
    setTimeout(() => {
      showOnboarding.value = true
    }, 500)
  }
}

// 关闭新手引导
function closeOnboarding() {
  showOnboarding.value = false
}

const guideImage = computed(() => canvasStore.nodes.find(node =>
  node.type === 'image-input' && node.data?.nodeRole === 'generator' && node.data?.status !== 'running'
))

async function prepareFirstImage(prompt) {
  if (isEditReadonly.value || canvasStore.triggerNodeId || canvasStore.getCurrentTab()?.workflowSpaceType === 'team') return
  let node = guideImage.value
  if (!node) {
    node = canvasStore.addNode({
      type: 'image-input',
      position: findCanvasFreePosition(),
      data: { nodeRole: 'generator', sourceImages: [], status: 'idle', prompt }
    })
    await nextTick()
  }
  if (node) {
    // 给节点下方的提示词和生成按钮留出空间。
    await canvasBoardRef.value?.focusCanvasNode?.(node.id, {
      select: true, zoom: Math.min(0.8, canvasStore.viewport.zoom || 1)
    })
  }
}

// 新手引导完成回调
function handleOnboardingComplete({ skipped }) {
  console.log('[Canvas] 新手引导已完成', skipped ? '(跳过)' : '(完整)')
}

// 处理画布双击 - 双击空白处弹出节点选择器
function handleCanvasDoubleClick(event) {
  const target = event.target
  if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || 
      target.isContentEditable || target.closest('[contenteditable="true"]') ||
      target.closest('.vue-flow__node')) {
    return
  }

  // 获取画布容器来计算画布坐标
  const container = document.querySelector('.canvas-board')
  if (!container) return
  
  const rect = container.getBoundingClientRect()
  const viewport = canvasStore.viewport
  
  // 将屏幕坐标转换为画布坐标
  const flowX = (event.clientX - rect.left - viewport.x) / viewport.zoom
  const flowY = (event.clientY - rect.top - viewport.y) / viewport.zoom
  
  // 打开节点选择器，并传入 flowPosition
  canvasStore.openNodeSelector(
    { x: event.clientX, y: event.clientY }, 
    'canvas', 
    null, 
    { x: flowX, y: flowY }
  )
}

// 处理画布空白区域点击（来自 CanvasBoard 的 pane-click 事件）
function handlePaneClick(event) {
  closeLeftPanels()
}

function toggleSkillsPanel() {
  const nextOpen = !showSkillsPanel.value
  showSkillsPanel.value = nextOpen
  if (nextOpen) {
    showAIAssistant.value = false
  }
}

function toggleSkillsMarket(event) {
  const nextOpen = !showSkillsMarket.value
  showSkillsMarket.value = nextOpen
  if (!nextOpen) {
    skillsMarketAnchor.value = null
    return
  }

  if (!event?.currentTarget) {
    skillsMarketAnchor.value = null
    return
  }

  const rect = event.currentTarget.getBoundingClientRect()
  const popoverWidth = Math.min(780, window.innerWidth - 24)
  const left = Math.min(window.innerWidth - popoverWidth - 12, Math.max(12, rect.left - 16))
  skillsMarketAnchor.value = rect.top > window.innerHeight / 2
    ? { left: `${left}px`, bottom: `${Math.max(12, window.innerHeight - rect.top + 12)}px` }
    : { left: `${left}px`, top: `${Math.min(window.innerHeight - 12, rect.bottom + 12)}px` }
}

function toggleAIAssistantPanel() {
  const nextOpen = !showAIAssistant.value
  showAIAssistant.value = nextOpen
  if (nextOpen) {
    showSkillsPanel.value = false
    showSkillsMarket.value = false
  }
}

async function handleSkillReference(skill) {
  showSkillsMarket.value = false
  showAIAssistant.value = true
  await nextTick()
  aiAssistantRef.value?.referenceSkill(skill)
}

async function prepareAgentCanvas() {
  const tab = canvasStore.getCurrentTab()
  if (!tab) throw new Error('请先打开画布')
  if (!tab.workflowId) {
    let draft = historyDraftSaves.get(tab.id)
    if (!draft) {
      draft = autoSaveWorkflow({ force: true, reason: 'agent-draft' }).finally(() => historyDraftSaves.delete(tab.id))
      historyDraftSaves.set(tab.id, draft)
    }
    await draft
    await nextTick()
    if (!tab.workflowId) throw new Error('画布尚未保存，请等待上传完成后重试')
  }
  if (canvasStore.getCurrentTab()?.id !== tab.id) throw new Error('画布已切换')
  const id = tab.workflowId
  const lease = canvasEditLease.getState(id)
  const owner = lease?.mode === 'editor' || lease?.mode === 'readonly' ? lease : await canvasEditLease.acquire(id)
  // 只读端可随消息提交节点引用，不同步其他设备正在编辑的画布。
  if (owner?.mode === 'readonly') {
    if (canvasStore.getCurrentTab()?.id !== tab.id || tab.workflowId !== id) throw new Error('画布已切换')
    return id
  }
  if (owner?.mode !== 'editor') throw new Error('请先获得画布编辑权')
  const result = await collaborationWriter.flush(id)
  if (canvasStore.getCurrentTab()?.id !== tab.id || tab.workflowId !== id) throw new Error('画布已切换')
  // 旧冲突标记不代表本轮同步失败；实际还有未确认写入时，仍可用本地引用提问。
  const readOnly = { workflowId: id, readOnly: true }
  if (result?.offline || result?.pending || collaborationWriter.hasUnconfirmedWrites(id)) return readOnly
  if (result?.paused || result?.ok === false) {
    // 个人画布增量冲突时沿用自动保存机制。团队画布不能用整份快照覆盖其他成员的修改。
    if (tab.workflowSpaceType === 'team' || !tab.hasChanges || canvasEditLease.getState(id)?.mode !== 'editor') return readOnly
    const saved = await autoSaveWorkflow({ force: true, reason: 'agent-sync' })
    if (canvasStore.getCurrentTab()?.id !== tab.id || tab.workflowId !== id) throw new Error('画布已切换')
    if (!saved || collaborationWriter.hasUnconfirmedWrites(id)) return readOnly
  }
  saveCurrentWorkflowSession()
  return id
}

async function syncAgentSlot(slot) {
  const tab = canvasStore.getCurrentTab()
  if (!tab?.workflowId || !slot.nodeId || slot.writeback === 'conflict') return
  const find = () => canvasStore.nodes.find(node => node.id === slot.nodeId)
  if (!find() || slot.status === 'completed' && !find()?.data?.output?.url) await realtimeSync?.syncAgentNodes()
  if (canvasStore.getCurrentTab()?.id !== tab.id) return
  const node = find()
  if (!node) return
  if (slot.status === 'sending') {
    // 把本次结果和相邻参考图放在助手左侧，远处的引用不拉远整个画布。
    const width = document.querySelector('.runtime.canvas-panel')?.getBoundingClientRect().left || window.innerWidth
    const sources = canvasStore.edges.filter(edge => edge.target === node.id).map(edge => canvasStore.nodesById.get(edge.source))
    const nearby = sources.filter(source => source && Math.abs(source.position.x - node.position.x) <= 2 * 520 && Math.abs(source.position.y - node.position.y) < 900)
    const left = Math.min(node.position.x, ...nearby.map(source => source.position.x))
    const top = Math.min(node.position.y, ...nearby.map(source => source.position.y))
    const right = node.position.x + 400
    const bottom = Math.max(node.position.y, ...nearby.map(source => source.position.y)) + 400
    const zoom = Math.max(0.25, Math.min(canvasStore.viewport.zoom || 1, (width - 160) / (right - left), (window.innerHeight - 160) / (bottom - top)))
    canvasStore.updateViewport({ x: (width - (left + right) * zoom) / 2, y: (window.innerHeight - (top + bottom) * zoom) / 2, zoom })
  }
  saveCurrentWorkflowSession()
}

const agentCanvasContext = computed(() => {
  const currentTab = canvasStore.getCurrentTab()
  const space = currentTab?.workflowSpaceType
    ? {
        spaceType: currentTab.workflowSpaceType,
        teamId: currentTab.workflowSpaceType === 'team' ? currentTab.workflowTeamId : null
      }
    : teamStore.getSpaceParams('current')
  const selectedFromNodes = canvasStore.nodes.filter(node => node.selected).map(node => node.id)
  const nodeIds = canvasStore.selectedNodeIds?.length
    ? [...canvasStore.selectedNodeIds]
    : (canvasStore.selectedNodeId ? [canvasStore.selectedNodeId] : selectedFromNodes)
  return {
    tab_id: currentTab?.id,
    workflow_id: currentTab?.workflowId || null,
    node_ids: nodeIds,
    space_type: space?.spaceType || 'personal',
    team_id: space?.teamId || null
  }
})

function handleAIAssistantCanvasWriteback(payload = {}) {
  const selectedNodeIds = canvasStore.selectedNodeIds?.length
    ? [...canvasStore.selectedNodeIds]
    : (canvasStore.selectedNodeId ? [canvasStore.selectedNodeId] : [])
  const nodeId = payload.node_id || payload.nodeId || selectedNodeIds[0]
  const urls = Array.isArray(payload.result_urls) ? payload.result_urls.filter(Boolean) : []
  if (!urls.length) return
  const mediaType = payload.media_type === 'video' ? 'video' : 'image'
  // 优先：结果写回 AI 助手创建的同任务节点（taskId 匹配，processing → success 升级）。
  // 这样生成结果始终回到发起生成的节点，不受用户中途点选其他节点影响（与手动生图一致）。
  const taskId = payload.history_id || null
  const taskWritebackNode = taskId
    ? canvasStore.nodes.find(node => node.type === mediaType && node.data?.taskId === taskId)
    : null
  if (taskWritebackNode) {
    const output = mediaType === 'video'
      ? { type: 'video', url: urls[0], urls }
      : { type: 'image', url: urls[0], urls }
    canvasStore.updateNodeData(taskWritebackNode.id, {
      status: 'success',
      progress: null,
      taskId: taskId || taskWritebackNode.data?.taskId || undefined,
      output
    })
    schedulePersistAfterTask('ai-assistant-skill-writeback')
    return
  }
  const selectedNode = canvasStore.nodes.find(node => node.id === nodeId)
  // A media result cannot be rendered by a node of the other media type
  // (for example, a video output inside an image node). Create a matching
  // node instead of silently writing data that its renderer ignores.
  const targetNodeId = selectedNode?.type === mediaType ? nodeId : null
  // 幂等写回：同一任务（history_id/taskId）或同一结果 URL 重复到达时更新已有节点，
  // 避免主流与重连流重复投递导致画布出现两个相同图片节点。
  const existingWritebackNode = !targetNodeId
    ? canvasStore.nodes.find(node =>
        node.type === mediaType && (
          (payload.history_id && node.data?.taskId === payload.history_id) ||
          (Array.isArray(node.data?.output?.urls) && node.data.output.urls.some(u => urls.includes(u)))
        )
      )
    : null
  const output = mediaType === 'video'
    ? { type: 'video', url: urls[0], urls }
    : { type: 'image', url: urls[0], urls }
  if (existingWritebackNode) {
    canvasStore.updateNodeData(existingWritebackNode.id, {
      status: 'success',
      progress: null,
      taskId: payload.history_id || existingWritebackNode.data?.taskId || undefined,
      output
    })
    schedulePersistAfterTask('ai-assistant-skill-writeback')
    displayToast(translateUi('uiMessages.m0c97a75d8352'), 'success')
    return
  }
  if (!targetNodeId) {
    const node = canvasStore.addNode({
      type: mediaType,
      position: getVisibleCanvasFlowPosition(),
      data: {
        status: 'success',
        progress: null,
        taskId: payload.history_id || undefined,
        output
      }
    })
    if (node?.id) {
      schedulePersistAfterTask('ai-assistant-skill-writeback')
      displayToast(translateUi('uiMessages.m0c97a75d8352'), 'success')
    }
    return
  }
  canvasStore.updateNodeData(targetNodeId, {
    status: 'success',
    progress: null,
    taskId: payload.history_id || undefined,
    output
  })
  schedulePersistAfterTask('ai-assistant-skill-writeback')
  displayToast(translateUi('uiMessages.m0c97a75d8352'), 'success')
}

// AI 助手任务提交时同步创建画布节点（与手动生图一致：生成中 processing、参数对应、参考图连线）。
// 事件源：tool.completed（提交响应）与 task.started/progress（后端参数透传）。幂等按 task_id 去重，
// 主流 + 重连流重复投递不会重复建节点；结果到达由 handleAIAssistantCanvasWriteback 升级为 success。
function handleAIAssistantCanvasTaskStarted(payload = {}) {
  const taskId = payload.task_id || payload.taskId || null
  if (!taskId) return
  const mediaType = payload.media_type === 'video' ? 'video' : 'image'
  // 幂等：该任务已存在节点（tool.completed 建过 / 重连流重复投递）→ 只补参数不重建
  const existing = canvasStore.nodes.find((node) =>
    node.type === mediaType && node.data?.taskId === taskId
  )
  if (existing) {
    const patch = {}
    if (payload.prompt && !existing.data?.prompt) patch.prompt = payload.prompt
    if (payload.model && !existing.data?.model) patch.model = payload.model
    if (payload.aspect_ratio && !existing.data?.aspectRatio) patch.aspectRatio = payload.aspect_ratio
    if (payload.duration && !existing.data?.duration) patch.duration = String(payload.duration)
    if (Object.keys(patch).length) {
      canvasStore.updateNodeData(existing.id, patch)
      schedulePersistAfterTask('ai-assistant-skill-writeback')
    }
    return
  }

  // 参考图连线：优先按来源节点 id 精确匹配（从画布选图时附件携带 sourceNodeId，
  // 最可靠）；URL 反查兜底（output/sourceImages 含该 URL 的节点）。
  const referenceUrls = Array.isArray(payload.reference_images) ? payload.reference_images : []
  const referenceNodeIds = Array.isArray(payload.reference_node_ids) ? payload.reference_node_ids : []
  const refNode = referenceNodeIds.length
    ? canvasStore.nodes.find((node) => referenceNodeIds.includes(node.id))
    : referenceUrls.length
      ? canvasStore.nodes.find((node) => {
          const outputs = Array.isArray(node.data?.output?.urls) ? node.data.output.urls : []
          const sources = Array.isArray(node.data?.sourceImages) ? node.data.sourceImages : []
          const url = node.data?.output?.url || ''
          return [...outputs, ...sources, url].some((u) => referenceUrls.includes(u))
        })
      : null

  // 就近原则：有参考图来源节点时，新节点紧邻来源节点右侧放置（避开已占用区域）；
  // 否则在可视区域查找最近的空白位置。两者都不重叠。
  const position = findCanvasFreePosition({
    nearNode: refNode || null,
    preferNear: Boolean(refNode)
  })
  const node = canvasStore.addNode({
    type: mediaType,
    position,
    data: {
      nodeRole: 'output',
      status: 'processing',
      progress: mediaType === 'video' ? translateUi('uiMessages.m4d608da5021e') : translateUi('canvas.audioNode.generating'),
      processingStartedAt: Date.now(),
      taskType: mediaType,
      taskId,
      prompt: payload.prompt || '',
      model: payload.model || undefined,
      aspectRatio: payload.aspect_ratio || undefined,
      ...(payload.duration ? { duration: String(payload.duration) } : {}),
    }
  })
  if (node?.id) {
    // 参考图来源节点连线
    if (refNode) {
      canvasStore.addEdge({ source: refNode.id, target: node.id, sourceHandle: 'output', targetHandle: 'input' })
    }
    // 平移视口到新节点：AI 生成节点可能创建在视口外（如参考图下方），
    // 自动滚动让用户看到新节点（保持缩放不变）。
    panCanvasViewportToNode(node)
    schedulePersistAfterTask('ai-assistant-skill-writeback')
  }
}

/**
 * 排版算法：为新建节点寻找不重叠的放置位置。
 * - preferNear + nearNode：就近原则——从参考图来源节点右侧开始向右/向下搜索空白；
 * - 否则：从可视区域中心偏左上起始，按网格螺旋/逐行扫描查找第一个不与任何节点
 *   矩形相交的位置（就近原则：优先靠近可视中心，越远优先级越低）。
 * 用节点实际包围盒（dimensions/data.width/fallback 320×240 + 间距 40）做碰撞检测，
 * 保证新建节点不会盖在已有节点上。
 */
function findCanvasFreePosition({ nearNode = null, preferNear = false } = {}) {
  // 竖排格子：新节点在参考图正下方逐行向下（列优先），避免连线交叉。
  // 用实际渲染尺寸（dimensions）做碰撞检测，未渲染节点用小 fallback（220×180），
  // 避免 320×240 大包围盒误判附近空位为重叠。
  const NODE_W = 220
  const NODE_H = 180
  const GAP = 40
  const nodeRects = (canvasStore.nodes || []).map((node) => {
    const w = Number(node?.dimensions?.width || node?.data?.width || node?.style?.width || NODE_W)
    const h = Number(node?.dimensions?.height || node?.data?.height || node?.style?.height || NODE_H)
    return { x: node.position?.x ?? 0, y: node.position?.y ?? 0, w, h }
  })
  const overlaps = (x, y, w, h) => nodeRects.some((r) => x < r.x + r.w + GAP && x + w + GAP > r.x && y < r.y + r.h + GAP && y + h + GAP > r.y)

  // 就近原则（有参考图来源节点）：竖排——新节点紧贴参考图正下方逐行向下（同 X 列），
  // 该列被占满再右移一列继续竖排。连线从参考图右侧输出到新节点左侧输入，竖排不交叉。
  if (preferNear && nearNode?.position) {
    const baseW = Number(nearNode.dimensions?.width || nearNode.data?.width || NODE_W)
    const baseH = Number(nearNode.dimensions?.height || nearNode.data?.height || NODE_H)
    for (let col = 0; col < 8; col += 1) {
      for (let row = 0; row < 16; row += 1) {
        const x = nearNode.position.x + col * (NODE_W + GAP)
        const y = nearNode.position.y + baseH + GAP + row * (NODE_H + GAP)
        if (!overlaps(x, y, NODE_W, NODE_H)) return { x, y }
      }
    }
    // 参考图下方整块都被占满：退回可视区域查找
  }

  // 无参考图：从可视区域中心（偏左上）起始，列优先竖排扫描（先向下排满一列再换列），
  // 就近原则：越靠近可视中心优先级越高。
  const start = getVisibleCanvasFlowPosition()
  const startX = start.x
  const startY = start.y
  for (let col = 0; col < 12; col += 1) {
    for (let row = 0; row < 16; row += 1) {
      const x = startX + col * (NODE_W + GAP)
      const y = startY + row * (NODE_H + GAP)
      if (!overlaps(x, y, NODE_W, NODE_H)) return { x, y }
    }
  }
  // 可视区域全满：返回起始点（理论不可达，保证总有返回值）
  return { x: startX, y: startY }
}

function getVisibleCanvasFlowPosition() {
  const container = document.querySelector('.canvas-board')
  const rect = container?.getBoundingClientRect()
  const viewport = canvasStore.viewport || { x: 0, y: 0, zoom: 1 }
  const zoom = viewport.zoom || 1
  const screenX = rect ? rect.width / 2 : window.innerWidth / 2
  const screenY = rect ? rect.height / 2 : window.innerHeight / 2
  return {
    x: (screenX - (viewport.x || 0)) / zoom - 120,
    y: (screenY - (viewport.y || 0)) / zoom - 50
  }
}

/**
 * 平移画布视口到指定节点，使其出现在可视区域中心（保持缩放不变）。
 * 视口变换：screenX = node.x * zoom + viewport.x → 要让节点居中，
 * viewport.x = 视口宽/2 - node.x * zoom。
 */
function panCanvasViewportToNode(node) {
  if (!node?.position) return
  const container = document.querySelector('.canvas-board')
  const rect = container?.getBoundingClientRect()
  const viewport = canvasStore.viewport || { x: 0, y: 0, zoom: 1 }
  const zoom = viewport.zoom || 1
  const cx = rect ? rect.width / 2 : window.innerWidth / 2
  const cy = rect ? rect.height / 2 : window.innerHeight / 2
  canvasStore.updateViewport({
    x: cx - node.position.x * zoom,
    y: cy - node.position.y * zoom,
    zoom
  })
}

// 节点工具栏和右键菜单共用草稿附件入口
async function handleSendToAssistant({ url, type, nodeId, text }) {
  canvasPickMode.value = false
  // 打开 AI 面板
  showAIAssistant.value = true
  showSkillsPanel.value = false
  showSkillsMarket.value = false
  // 等待面板渲染完成后添加附件
  await nextTick()
  // 再等一帧确保 AIAssistantPanel 已完全挂载
  await nextTick()
  if (type === 'text') return aiAssistantRef.value?.addText(text, nodeId)
  return aiAssistantRef.value?.addAttachmentFromUrl(url, type, undefined, nodeId)
}

// 进入画布选择模式（从AI助手附件菜单触发）
function startCanvasPick() {
  canvasPickMode.value = true
}

// 退出画布选择模式
function cancelCanvasPick() {
  canvasPickMode.value = false
}

// 画布选择模式下点击节点
function handlePickNode(nodeId) {
  const node = canvasStore.nodes.find(n => n.id === nodeId)
  if (!node) return

  const nodeType = node.type
  if (runtimeEnabled.value && (nodeType === 'text-input' || nodeType === 'text')) {
    canvasPickMode.value = false
    aiAssistantRef.value?.addText(node.data.llmResponse || node.data.output?.content || node.data.text, nodeId)
    return
  }

  // 提取媒体 URL
  let url = null
  let type = null

  // 图片类节点
  const imageTypes = ['image', 'image-input', 'image-gen', 'imageGen', 'text-to-image', 'image-to-image', 'grid-preview']
  // 视频类节点
  const videoTypes = ['video', 'video-input', 'video-gen', 'videoGen', 'text-to-video', 'image-to-video']
  // 音频类节点
  const audioTypes = ['audio', 'audio-input']

  if (imageTypes.includes(nodeType)) {
    const source = node.data.sourceImages?.[0]
    const output = node.data.output?.urls?.[0] || node.data.output?.url
    const preferOutput = runtimeEnabled.value && node.data.nodeRole !== 'source'
    url = (preferOutput ? output || source : source || output) || node.data.images?.[0]
    type = 'image'
  } else if (videoTypes.includes(nodeType)) {
    url = node.data.output?.url || node.data.sourceVideo
    type = 'video'
  }else if (audioTypes.includes(nodeType)) {
    // 优先使用音频专用字段
    url = node.data.audioUrl || node.data.audioData || node.data.output?.url
    type = 'audio'
    
    // 如果 URL 存在，确保文件名有正确的扩展名
    if (url) {
      const urlLower = url.toLowerCase()
      // 检查 URL 是否看起来像音频文件
      const isAudioUrl = urlLower.includes('/audio/') || 
                        urlLower.includes('/canvas/audio/') ||
                        /\.(mp3|wav|ogg|flac|aac|m4a)(\?|$)/i.test(url)
      
      // 如果 URL 看起来不像音频文件，但节点类型是音频，记录警告
      if (!isAudioUrl && !urlLower.includes('/images/')) {
        console.warn('[CanvasPick] 音频节点的 URL 可能不正确:', url, node.data)
      }
    }
  }

  if (!url && runtimeEnabled.value && type && node.data.prompt?.trim()) {
    return handleSendToAssistant({ type: 'text', nodeId, text: node.data.prompt })
  }
  if (!url) {
    console.warn('[CanvasPick] 该节点没有可引用的媒体文件', nodeType, node.data)
    return
  }

  // 退出选择模式
  canvasPickMode.value = false

  // 添加到 AI 助手附件
  showAIAssistant.value = true
  showSkillsPanel.value = false
  showSkillsMarket.value = false
  nextTick(() => {
    nextTick(() => {
      // 从 URL 或节点数据中提取文件名
      let name = node.data.title || node.data.fileName
      if (!name) {
        // 尝试从 URL 中提取文件名
        const urlMatch = url.match(/([^/]+\.(mp3|wav|ogg|flac|aac|m4a|mp4|webm|mov|jpg|jpeg|png|gif|webp))(\?|$)/i)
        if (urlMatch) {
          name = urlMatch[1]
        } else {
          // 根据类型生成默认文件名
          const ext = type === 'audio' ? '.mp3' : type === 'video' ? '.mp4' : '.png'
          name = `${type}_${Date.now()}${ext}`
        }
      } else {
        // 确保文件名有正确的扩展名
        const ext = name.split('.').pop()?.toLowerCase()
        if (type === 'audio' && !['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a'].includes(ext)) {
          name = name.replace(/\.[^.]+$/, '') + '.mp3'
        } else if (type === 'video' && !['mp4', 'webm', 'mov', 'avi', 'mkv'].includes(ext)) {
          name = name.replace(/\.[^.]+$/, '') + '.mp4'
        } else if (type === 'image' && !['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
          name = name.replace(/\.[^.]+$/, '') + '.png'
        }
      }
      
      console.log(`[CanvasPick] 添加附件到 AI 助手: type=${type}, url=${url}, name=${name}`)
      aiAssistantRef.value?.addAttachmentFromUrl(url, type, name, nodeId)
    })
  })
}

// 处理画布右键菜单的上传事件（复用 handleClipboardFiles 确保数据结构一致 + 云上传）
function handleCanvasUpload(type) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = type === 'image' ? 'image/*' : type === 'video' ? 'video/*' : 'audio/*'
  input.multiple = type === 'image'

  input.onchange = (e) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    if (!canvasBoardRef.value?.handleClipboardFiles) return

    const position = canvasStore.canvasContextMenuPosition
    const flowPos = {
      x: position.flowX || 100,
      y: position.flowY || 100
    }
    canvasBoardRef.value.handleClipboardFiles(files, flowPos)
  }

  input.click()
}

// 处理画布右键菜单的添加节点事件
function handleCanvasAddNode(position) {
  // 从位置对象中提取 flowPosition
  const flowPosition = (position.flowX !== undefined && position.flowY !== undefined)
    ? { x: position.flowX, y: position.flowY }
    : null

  canvasStore.openNodeSelector(position, 'canvas', null, flowPosition)
}

// 处理画布右键菜单的编组事件
function handleCanvasGroup() {
  console.log('[Canvas] 右键菜单触发编组')
  if (canvasBoardRef.value?.groupSelectedNodes) {
    canvasBoardRef.value.groupSelectedNodes()
  }
}

// 处理画布右键菜单的剪贴板粘贴事件
function handlePasteClipboard(files) {
  if (!canvasBoardRef.value?.handleClipboardFiles) return
  const position = canvasStore.canvasContextMenuPosition
  const flowPos = {
    x: position.flowX || 100,
    y: position.flowY || 100
  }
  canvasBoardRef.value.handleClipboardFiles(files, flowPos)
}

// ========== 缩放控制 ==========
const ZOOM_STEP = 0.1
const MIN_ZOOM = 0.1  // 最小10%
const MAX_ZOOM = 5.0  // 最大500%

function clampZoom(newZoom) {
  return Math.min(Math.max(Number(newZoom), MIN_ZOOM), MAX_ZOOM)
}

async function saveCanvasControlPreference(key, value) {
  try {
    const currentPreferences = me.value?.preferences || {}
    const updatedPreferences = {
      ...currentPreferences,
      canvas: {
        ...(currentPreferences.canvas || {}),
        [key]: value
      }
    }
    const result = await updateUserPreferences(updatedPreferences)
    if (result && me.value) me.value.preferences = updatedPreferences
  } catch (error) {
    console.error(`[Canvas] 保存 ${key} 偏好失败:`, error)
  }
}

function toggleGridSnap() {
  gridSnapEnabled.value = !gridSnapEnabled.value
  writeCanvasGridSnap(localStorage, gridSnapEnabled.value)
  saveCanvasControlPreference('gridSnap', gridSnapEnabled.value)
}

function applyCanvasEdgeStyle(style, { persist = true } = {}) {
  const nextStyle = style === 'hidden' ? 'hidden' : resolveEdgeRestoreStyle(style)
  selectedEdgeStyle.value = nextStyle
  localStorage.setItem('canvasEdgeStyle', nextStyle)
  if (nextStyle !== 'hidden') {
    lastVisibleEdgeStyle.value = nextStyle
    writeEdgeRestoreStyle(localStorage, nextStyle)
  }
  window.dispatchEvent(new CustomEvent('canvas-edge-style-change', {
    detail: { style: nextStyle }
  }))
  if (persist) saveCanvasControlPreference('edgeStyle', nextStyle)
}

function toggleEdgesHidden() {
  if (edgesHidden.value) {
    applyCanvasEdgeStyle(lastVisibleEdgeStyle.value)
    return
  }
  lastVisibleEdgeStyle.value = resolveEdgeRestoreStyle(selectedEdgeStyle.value)
  writeEdgeRestoreStyle(localStorage, lastVisibleEdgeStyle.value)
  applyCanvasEdgeStyle('hidden')
}

function enterCleanCanvasMode() {
  showAIAssistant.value = false
  cleanCanvasMode.value = true
}

function exitCleanCanvasMode() {
  cleanCanvasMode.value = false
}

const presentationShortcut = createCanvasPresentationShortcut({
  isClean: () => cleanCanvasMode.value,
  toggleEdges: toggleEdgesHidden,
  showEdges: () => {
    if (edgesHidden.value) applyCanvasEdgeStyle(lastVisibleEdgeStyle.value)
  },
  enterClean: enterCleanCanvasMode,
  exitClean: exitCleanCanvasMode
})

function handleCanvasEdgeStyleChanged(event) {
  const style = event.detail?.style
  if (!style) return
  selectedEdgeStyle.value = style
  if (style !== 'hidden') {
    lastVisibleEdgeStyle.value = resolveEdgeRestoreStyle(style)
    writeEdgeRestoreStyle(localStorage, lastVisibleEdgeStyle.value)
  }
}

async function requestCanvasOrganization() {
  if (!canvasBoardRef.value?.organizeCanvas) return
  keepOrganizedCanvas()
  canvasStore.saveHistory({ force: true })
  isApplyingOrganization = true

  try {
    const result = await canvasBoardRef.value.organizeCanvas()
    if (result?.failed) {
      displayToast(translateUi('uiMessages.maafecf36e02a'), 'error')
      return
    }
    if (!result?.changed) return

    await nextTick()
    organizationPreviewController.open({
      snapshot: result.snapshot,
      arrangedSignature: buildOrganizationSignature(canvasStore.nodes, canvasStore.edges)
    })
  } catch (error) {
    console.error('[Canvas] 整理画布失败:', error)
    displayToast(translateUi('uiMessages.maafecf36e02a'), 'error')
  } finally {
    await nextTick()
    isApplyingOrganization = false
  }
}

function keepOrganizedCanvas() {
  return organizationPreviewController.keep()
}

function handleOrganizationMutationStart() {
  organizationPreviewController.beginContinuousMutation()
}

function handleOrganizationMutationEnd() {
  organizationPreviewController.finishContinuousMutation()
}

async function restoreOrganizedCanvas() {
  const preview = organizationPreview.value
  if (!preview) return
  isApplyingOrganization = true
  try {
    canvasBoardRef.value?.restoreOrganizedCanvas?.(preview.snapshot)
    await nextTick()
    organizationPreviewController.cancel()
  } finally {
    isApplyingOrganization = false
  }
}

watch(
  () => buildOrganizationSignature(canvasStore.nodes, canvasStore.edges),
  (signature) => {
    if (isApplyingOrganization || !organizationPreview.value) return
    if (signature !== organizationPreview.value.arrangedSignature) {
      organizationPreviewController.keepAfterMutation()
    }
  }
)

// 放大画布
function handleZoomIn() {
  const newZoom = Math.min(canvasStore.viewport.zoom + ZOOM_STEP, MAX_ZOOM)
  zoomToCenter(newZoom)
}

// 缩小画布
function handleZoomOut() {
  const newZoom = Math.max(canvasStore.viewport.zoom - ZOOM_STEP, MIN_ZOOM)
  zoomToCenter(newZoom)
}

function toggleZoomMenu() {
  showZoomMenu.value = !showZoomMenu.value
  zoomInput.value = String(Math.round(canvasStore.viewport.zoom * 100))
}

function commitZoomInput() {
  const percentage = Number.parseFloat(zoomInput.value)
  if (!Number.isFinite(percentage)) {
    zoomInput.value = String(Math.round(canvasStore.viewport.zoom * 100))
    return
  }
  const zoom = clampZoom(percentage / 100)
  zoomInput.value = String(Math.round(zoom * 100))
  zoomToCenter(zoom)
}

function setZoomPreset(percentage) {
  zoomInput.value = String(percentage)
  zoomToCenter(percentage / 100)
  showZoomMenu.value = false
}

function fitCanvasToScreen() {
  canvasBoardRef.value?.fitCanvasToScreen?.()
  showZoomMenu.value = false
}

function handleDocumentPointerDown(event) {
  if (!showZoomMenu.value) return
  if (event.target?.closest?.('.canvas-zoom-controls')) return
  showZoomMenu.value = false
}

// 以画布中心点为锚点进行缩放
function zoomToCenter(newZoom) {
  const clampedZoom = Math.min(Math.max(Number(newZoom), MIN_ZOOM), MAX_ZOOM)
  // 获取画布容器
  const canvasContainer = document.querySelector('.canvas-board')
  if (!canvasContainer) {
    // 如果没有找到容器，直接更新 zoom
    canvasStore.updateViewport({
      ...canvasStore.viewport,
      zoom: clampedZoom
    })
    return
  }
  
  const rect = canvasContainer.getBoundingClientRect()
  const centerX = rect.width / 2
  const centerY = rect.height / 2
  
  const oldZoom = canvasStore.viewport.zoom
  const oldViewport = canvasStore.viewport
  
  // 计算画布中心点在画布坐标系中的位置
  const canvasCenterX = (centerX - oldViewport.x) / oldZoom
  const canvasCenterY = (centerY - oldViewport.y) / oldZoom
  
  // 计算新的偏移，使画布中心点保持在屏幕中心
  const newX = centerX - canvasCenterX * clampedZoom
  const newY = centerY - canvasCenterY * clampedZoom
  
  canvasStore.updateViewport({
    x: newX,
    y: newY,
    zoom: clampedZoom
  })
}

// 键盘快捷键（页面级别）
// 注意：大部分快捷键已移至 CanvasBoard.vue 中实现
function isEditableShortcutTarget(target) {
  const tagName = target?.tagName
  return (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT' ||
    target?.isContentEditable ||
    Boolean(target?.closest?.('[contenteditable="true"]'))
  )
}

async function handleKeyDown(event) {
  // 检查是否在输入框或可编辑区域中
  const target = event.target
  const isInInput = isEditableShortcutTarget(target)

  // 只读：屏蔽会修改画布的快捷键（删除、粘贴、剪切、撤销重做、复制节点、编组、保存）
  if (isEditReadonly.value && !isInInput) {
    const key = event.key.toLowerCase()
    if (key === 'delete' || key === 'backspace' ||
        ((event.ctrlKey || event.metaKey) && ['v', 'x', 'z', 'y', 'd', 'g', 's'].includes(key))) {
      event.preventDefault()
      return
    }
  }

  if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
      event.key.toLowerCase() === 'b' && !isEditableShortcutTarget(target)) {
    event.preventDefault()
    if (!event.repeat) presentationShortcut.press()
    return
  }

  if (!event.repeat && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
      event.key.toLowerCase() === 'c' && !isInInput) {
    event.preventDefault()
    toggleInteractionMode()
    return
  }

  if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
      event.key.toLowerCase() === 'm' && !isEditableShortcutTarget(target)) {
    event.preventDefault()
    toggleCanvasMiniMap()
    return
  }

  if (event.key === 'Escape' && cleanCanvasMode.value) {
    event.preventDefault()
    event.stopImmediatePropagation()
    presentationShortcut.escape()
    return
  }

  if (!event.repeat && event.shiftKey && event.altKey && event.key.toLowerCase() === 'f') {
    if (isEditableShortcutTarget(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    requestCanvasOrganization()
    return
  }
  
  // Tab 键切换 AI 灵感助手面板（在任何情况下都生效）
  if (event.key === 'Tab') {
    event.preventDefault() // 完全阻止 Tab 的默认焦点切换行为
    event.stopPropagation()
    toggleAIAssistantPanel()
    return
  }
  
  // Escape 关闭弹窗
  if (event.key === 'Escape') {
    if (showZoomMenu.value) {
      showZoomMenu.value = false
      return
    }
    // 如果在画布选择模式，先退出
    if (canvasPickMode.value) {
      canvasPickMode.value = false
      return
    }
    // 如果 AI 助手面板打开，先关闭它
    if (showAIAssistant.value) {
      showAIAssistant.value = false
      return
    }
    canvasStore.closeNodeSelector()
    canvasStore.closeAllContextMenus()
    // 不清除选择，让用户可以继续操作选中的节点
  }
  
  // Delete/Backspace 删除已移至 CanvasBoard.vue 统一处理，避免双重触发导致画布冻结
  
  // ========== 快捷创建节点 (i/v/t/a) ==========
  // 在选中节点的下游快速创建对应类型节点并连线
  if (!isInInput && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const key = event.key.toLowerCase()
    const nodeTypeMap = {
      'i': { type: 'image-input', title: translateUi('canvas.nodeConfig.imageInput.label') },
      'v': { type: 'video', title: translateUi('canvas.nodeConfig.videoInput.label') },
      't': { type: 'text-input', title: translateUi('canvas.nodeConfig.textInput.label') },
      'a': { type: 'audio-input', title: translateUi('canvas.nodeConfig.audioInput.label') }
    }
    
    if (nodeTypeMap[key]) {
      event.preventDefault()
      createDownstreamNode(nodeTypeMap[key].type, nodeTypeMap[key].title)
      return
    }
    
    // D 键下载选中节点的文件
    if (key === 'd') {
      event.preventDefault()
      downloadSelectedNodeFile()
      return
    }
  }
}

// 在选中节点下游创建新节点并连线
// 多选时：创建一个下游节点，所有选中节点同时连接到该节点
function createDownstreamNode(nodeType, nodeTitle) {
  // 获取选中的节点（支持多选）
  // 优先从 VueFlow 节点的 selected 属性获取（最准确）
  const selectedFromNodes = canvasStore.nodes.filter(n => n.selected).map(n => n.id)
  // 备选：从 store 的多选列表获取
  const selectedFromStore = canvasStore.selectedNodeIds.length > 0 
    ? [...canvasStore.selectedNodeIds] 
    : (canvasStore.selectedNodeId ? [canvasStore.selectedNodeId] : [])
  
  // 使用节点 selected 属性为主，如果为空则使用 store 的选中状态
  const selectedIds = selectedFromNodes.length > 0 ? selectedFromNodes : selectedFromStore
  
  console.log('[Canvas] 创建下游节点 - 选中状态:', {
    fromNodes: selectedFromNodes,
    fromStore: selectedFromStore,
    final: selectedIds
  })
  
  if (selectedIds.length === 0) {
    console.log('[Canvas] 没有选中的节点，无法创建下游节点')
    return
  }
  
  const NODE_WIDTH = 280
  const GAP_X = 80
  
  // 获取所有选中节点的位置信息
  const selectedNodes = selectedIds
    .map(id => canvasStore.nodes.find(n => n.id === id))
    .filter(Boolean)
  
  if (selectedNodes.length === 0) return
  
  // 计算新节点位置：在所有选中节点的右侧，垂直居中
  const maxX = Math.max(...selectedNodes.map(n => n.position.x))
  const minY = Math.min(...selectedNodes.map(n => n.position.y))
  const maxY = Math.max(...selectedNodes.map(n => n.position.y))
  const centerY = (minY + maxY) / 2
  
  const newPosition = {
    x: maxX + NODE_WIDTH + GAP_X,
    y: centerY
  }
  
  // 生成唯一 ID
  const newNodeId = `node_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
  
  // 根据节点类型准备正确的初始数据
  let nodeData = { title: nodeTitle }
  
  switch (nodeType) {
    case 'image-input':
      nodeData = {
        title: nodeTitle,
        nodeRole: 'generator',  // 作为生成器，接收上游输入
        sourceImages: [],
        status: 'idle'
      }
      break
    case 'video':
      nodeData = {
        title: nodeTitle,
        label: nodeTitle,
        status: 'idle',
        generationMode: 'image'  // 默认图生视频模式（有上游输入）
      }
      break
    case 'text-input':
      nodeData = {
        title: nodeTitle,
        text: '',
        placeholder: translateUi('uiMessages.mc91fa0e4556e')
      }
      break
    case 'audio-input':
      nodeData = {
        title: nodeTitle,
        audioUrl: null,
        status: 'idle'
      }
      break
  }
  
  // 保存历史记录
  canvasStore.saveHistory({ force: true })

  // 创建新节点
  const newNode = canvasStore.addNode({
    id: newNodeId,
    type: nodeType,
    position: newPosition,
    data: nodeData
  }, true) // skipHistory = true，最后统一保存
  
  // 为所有选中节点创建到新节点的连线
  if (newNode) {
    selectedIds.forEach(sourceNodeId => {
      canvasStore.addEdge({
        id: `e-${sourceNodeId}-${newNodeId}`,
        source: sourceNodeId,
        target: newNodeId,
        sourceHandle: 'output',
        targetHandle: 'input'
      })
    })
  }
  
  console.log(`[Canvas] 快捷键创建 ${nodeType} 节点，${selectedIds.length} 个源节点连接到该节点`)
}

function getActiveDirectoryNode(nodeId) {
  return canvasStore.nodes.find(node => node.id === nodeId) || null
}

async function handleDirectorySelectLocate(nodeId) {
  const node = getActiveDirectoryNode(nodeId)
  if (!node) return
  await canvasBoardRef.value?.focusCanvasNode?.(nodeId, {
    select: true,
    playVideo: node.type?.includes('video')
  })
}

async function handleDirectoryLocate(nodeId) {
  if (!getActiveDirectoryNode(nodeId)) return
  await canvasBoardRef.value?.focusCanvasNode?.(nodeId, { select: false })
}

function handleAgentLocate(nodeId) {
  if (!getActiveDirectoryNode(nodeId)) return
  // 窄屏下助手覆盖画布，先让出查看节点的空间。
  if (window.innerWidth - aiPanelWidth.value < 280) showAIAssistant.value = false
  canvasBoardRef.value?.focusCanvasNode?.(nodeId, {
    agentPanelWidth: showAIAssistant.value ? aiPanelWidth.value : 0
  })
}

function handleDirectoryRename({ nodeId, name, isGroup }) {
  const node = getActiveDirectoryNode(nodeId)
  const normalizedName = typeof name === 'string' ? name.trim() : ''
  if (!node || !normalizedName) return
  canvasStore.updateNodeData(nodeId, isGroup || node.type === 'group'
    ? { groupName: normalizedName }
    : { title: normalizedName, label: normalizedName })
}

async function handleDirectoryDuplicate(nodeId) {
  const sourceNode = getActiveDirectoryNode(nodeId)
  if (!sourceNode || sourceNode.type === 'group') return
  const duplicate = canvasStore.duplicateNodeWithIncomingEdges(nodeId, { preserveResults: true })
  if (!duplicate) return

  const sourceGroupId = sourceNode.data?.groupId
  if (sourceGroupId && getActiveDirectoryNode(sourceGroupId)?.type === 'group') {
    canvasStore.addNodeToGroup(duplicate.id, sourceGroupId)
  }
  await canvasBoardRef.value?.focusCanvasNode?.(duplicate.id, { select: true })
}

function handleDirectoryMoveToGroup({ nodeId, targetGroupId }) {
  if (!getActiveDirectoryNode(nodeId)) return
  canvasStore.moveNodeToGroup(nodeId, targetGroupId || null)
}

async function handleDirectoryDownload(nodeId) {
  await downloadNodeFile(nodeId)
}

async function downloadNodeFile(nodeId) {
  const node = getActiveDirectoryNode(nodeId)
  const media = getCanvasNodeMedia(node)
  if (!node || !media) {
    console.log('[Canvas] 节点没有可下载的文件')
    return false
  }

  const fileName = getCanvasNodeDownloadName(node, media.extension)

  if (media.kind === 'text') {
    const blobUrl = URL.createObjectURL(new Blob([media.text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = fileName
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(blobUrl)
    return true
  }

  try {
    if (media.url.startsWith('data:') || media.url.startsWith('blob:')) {
      const response = await fetch(media.url)
      const blobUrl = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = fileName
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(blobUrl)
      return true
    }

    const { downloadCanvasImageFile } = await import('@/api/ownedImageDownload')
    await downloadCanvasImageFile(media.url, fileName, media.kind === 'image' ? node.data : undefined)
    return true
  } catch (error) {
    console.error('[Canvas] 下载失败:', error)
    return false
  }
}

function downloadSelectedNodeFile() {
  return downloadNodeFile(canvasStore.selectedNodeId)
}

async function downloadSelectedMedia() {
  const nodeIds = getSelectedMediaNodeIds(
    canvasStore.nodes,
    canvasStore.selectedNodeIds,
    canvasStore.selectedNodeId
  )
  let started = 0
  for (const [index, nodeId] of nodeIds.entries()) {
    if (await downloadNodeFile(nodeId)) started++
    if (index < nodeIds.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 500))
    }
  }
  if (started < nodeIds.length) {
    displayToast(translateUi('uiMessages.m26a779ecd9f1', { value1: (started), value2: (nodeIds.length - started) }), 'warning')
  }
}

// 处理解散编组
function handleDisbandGroup() {
  if (selectedGroupNode.value) {
    const groupId = selectedGroupNode.value.id
    const nodeIds = selectedGroupNode.value.data?.nodeIds || []
    
    // 恢复组内节点的可拖拽状态
    nodeIds.forEach(nodeId => {
      const node = canvasStore.nodes.find(n => n.id === nodeId)
      if (node) {
        node.draggable = true
      }
    })
    
    canvasStore.disbandGroup(groupId)
    canvasStore.removeNode(groupId)
  }
}

// 处理整组执行
async function handleExecuteGroup() {
  if (selectedGroupNode.value) {
    const groupId = selectedGroupNode.value.id
    const nodeIds = selectedGroupNode.value.data?.nodeIds || []
    if (!nodeIds.length) {
      await showAlert(translateUi('uiMessages.m06d9b77afbaf'), translateUi('common.info'))
      return
    }
    console.log('[Canvas] 整组执行', groupId, nodeIds)
    canvasStore.executeGroup(groupId)
  }
}

// 处理保存工作流
async function handleSaveWorkflow() {
  const workflow = canvasStore.exportWorkflow()
  console.log('[Canvas] 保存工作流', workflow)
  // TODO: 实现保存工作流逻辑
  await showAlert(translateUi('uiMessages.m9d128250d2bb'), translateUi('common.info'))
}

// ========== 图像工具栏事件处理 ==========
// 重绘（预留接口）
async function handleImageRepaint(data) {
  console.log('[Canvas] 图像重绘', data)
  // TODO: 接入重绘API
  await showAlert(translateUi('uiMessages.mc93953aa310c'), translateUi('common.info'))
}

// 擦除（预留接口）
async function handleImageErase(data) {
  console.log('[Canvas] 图像擦除', data)
  // TODO: 接入擦除API
  await showAlert(translateUi('uiMessages.mfad0c53c9278'), translateUi('common.info'))
}

// 增强（预留接口）
async function handleImageEnhance(data) {
  console.log('[Canvas] 图像增强', data)
  // TODO: 接入图像增强/超分辨率API
  await showAlert(translateUi('uiMessages.m782e6e3e7754'), translateUi('common.info'))
}

// 抠图（预留接口）
async function handleImageCutout(data) {
  console.log('[Canvas] 图像抠图', data)
  // TODO: 接入抠图/去背景API
  await showAlert(translateUi('uiMessages.m60fb64de11cc'), translateUi('common.info'))
}

// 扩图（预留接口）
async function handleImageExpand(data) {
  console.log('[Canvas] 图像扩图', data)
  // TODO: 接入扩图/outpainting API
  await showAlert(translateUi('uiMessages.mda000a7d442a'), translateUi('common.info'))
}

// 标注（预留接口）
async function handleImageAnnotate(data) {
  console.log('[Canvas] 图像标注', data)
  // TODO: 打开标注工具
  await showAlert(translateUi('uiMessages.m2405adcc25ba'), translateUi('common.info'))
}

// 裁剪（预留接口，可后续实现裁剪组件）
async function handleImageCrop(data) {
  console.log('[Canvas] 图像裁剪', data)
  // TODO: 打开裁剪工具
  await showAlert(translateUi('uiMessages.m0450a03a29eb'), translateUi('common.info'))
}

// 下载
function handleImageDownload(data) {
  console.log('[Canvas] 图像下载', data)
  // 下载功能已在 ImageToolbar 组件中实现
}

// 放大预览
function handleImagePreview(data) {
  console.log('[Canvas] 图像放大预览', data)
  // 预览功能已在 ImageToolbar 组件中实现
}

// 主题切换功能
function toggleCanvasTheme() {
  const newTheme = canvasTheme.value === 'dark' ? 'light' : 'dark'
  applyCanvasTheme(newTheme)
}

// 应用画布主题
function applyCanvasTheme(theme) {
  canvasTheme.value = theme
  const root = document.documentElement

  if (theme === 'light') {
    root.classList.add('canvas-theme-light')
  } else {
    root.classList.remove('canvas-theme-light')
  }

  // 保存到用户偏好
  saveCanvasThemePreference(theme)
}

// 保存主题偏好到后端
async function saveCanvasThemePreference(theme) {
  try {
    const currentPreferences = me.value?.preferences || {}
    const updatedPreferences = {
      ...currentPreferences,
      canvas: {
        ...(currentPreferences.canvas || {}),
        theme: theme
      }
    }

    const result = await updateUserPreferences(updatedPreferences)
    if (result) {
      console.log('[Canvas] 主题偏好已保存:', theme)
      // 更新本地用户信息
      if (me.value) {
        me.value.preferences = updatedPreferences
      }
    }
  } catch (error) {
    console.error('[Canvas] 保存主题偏好失败:', error)
  }
}

// 个人中心快捷入口复用购物车内的功能卡片
function openAccountAction(action) {
  if (action === 'convert') packageModalRef.value?.openConvertModal()
  else if (action === 'recharge') packageModalRef.value?.openRechargeModal()
  else openPackageModal()
}

// 打开套餐购买弹窗
function openPackageModal() {
  showPackageModal.value = true
}

// 关闭套餐购买弹窗
function closePackageModal() {
  showPackageModal.value = false
}

// 按业务订单类型显示支付成功提示
function handlePurchaseSuccess(data) {
  if (data?.kind === 'recharge') displayToast(translateUi('uiMessages.m0378d512775c'), 'success', 3000)
  else if (data?.kind === 'package') displayToast(translateUi('uiMessages.ma0b3f49debaa'), 'success', 3000)
  // 刷新用户信息（余额划转等无订单事件只刷新）
  handleUserInfoUpdated()
}

// 工单系统处理函数
function handleSelectTicket(ticket) {
  selectedTicketId.value = ticket.id
  ticketView.value = 'detail'
}

function handleBackToList() {
  ticketView.value = 'list'
  selectedTicketId.value = null
  // 刷新列表
  nextTick(() => {
    ticketListRef.value?.refresh()
  })
}

function handleCreateSuccess() {
  ticketView.value = 'list'
  // 刷新列表和未读数
  nextTick(() => {
    ticketListRef.value?.refresh()
    ticketButtonRef.value?.refresh()
  })
  displayToast(translateUi('uiMessages.m20a3702bcc0d'), 'success', 3000)
}

function handleTicketUpdated() {
  // 刷新列表和未读数
  nextTick(() => {
    ticketListRef.value?.refresh()
    ticketButtonRef.value?.refresh()
  })
}

// 加载主题偏好
function loadCanvasThemePreference() {
  const userTheme = me.value?.preferences?.canvas?.theme
  if (userTheme) {
    applyCanvasTheme(userTheme)
    console.log('[Canvas] 已加载用户主题偏好:', userTheme)
  } else {
    applyCanvasTheme('dark')
  }
}

// 加载交互模式偏好
function loadInteractionMode() {
  const mode = me.value?.preferences?.canvas?.interactionMode
  if (mode === 'infinite-canvas' || mode === 'comfyui') {
    interactionMode.value = mode
  } else {
    interactionMode.value = 'comfyui'
  }
}

function loadCanvasControlPreferences() {
  gridSnapEnabled.value = resolveCanvasGridSnap(
    me.value?.preferences,
    localStorage.getItem(CANVAS_GRID_SNAP_STORAGE_KEY)
  )
  writeCanvasGridSnap(localStorage, gridSnapEnabled.value)

  const savedEdgeStyle = me.value?.preferences?.canvas?.edgeStyle ||
    localStorage.getItem('canvasEdgeStyle') ||
    'bezier'
  selectedEdgeStyle.value = savedEdgeStyle
  localStorage.setItem('canvasEdgeStyle', savedEdgeStyle)
  if (savedEdgeStyle !== 'hidden') {
    lastVisibleEdgeStyle.value = resolveEdgeRestoreStyle(savedEdgeStyle)
    writeEdgeRestoreStyle(localStorage, lastVisibleEdgeStyle.value)
  }
}

function loadPromptInputFixedScalePreference() {
  const fallback = getPromptInputFixedScaleDefault(interactionMode.value)
  promptInputFixedScale.value = resolvePromptInputFixedScalePreference(me.value?.preferences, fallback)
}

// 保存交互模式到后端
async function saveInteractionMode(mode) {
  try {
    const currentPreferences = me.value?.preferences || {}
    const updatedPreferences = {
      ...currentPreferences,
      canvas: {
        ...(currentPreferences.canvas || {}),
        interactionMode: mode
      }
    }
    const result = await updateUserPreferences(updatedPreferences)
    if (result && me.value) {
      me.value.preferences = updatedPreferences
    }
  } catch (error) {
    console.error('[Canvas] 保存交互模式失败:', error)
  }
}

async function savePromptInputFixedScalePreference(enabled) {
  const nextEnabled = !!enabled
  promptInputFixedScale.value = nextEnabled

  try {
    const currentPreferences = me.value?.preferences || {}
    const updatedPreferences = {
      ...currentPreferences,
      canvas: {
        ...(currentPreferences.canvas || {}),
        [PROMPT_INPUT_FIXED_SCALE_KEY]: nextEnabled
      }
    }

    const result = await updateUserPreferences(updatedPreferences)
    if (result && me.value) {
      me.value.preferences = updatedPreferences
    }
  } catch (error) {
    console.error('[Canvas] 保存提示词输入框固定缩放偏好失败:', error)
  }
}

// 切换交互模式
function toggleInteractionMode() {
  const newMode = interactionMode.value === 'comfyui' ? 'infinite-canvas' : 'comfyui'
  interactionMode.value = newMode
  saveInteractionMode(newMode)
}

// 新手引导中选择交互模式
function handleOnboardingModeSelect(mode, promptFixedScale = getPromptInputFixedScaleDefault(mode)) {
  interactionMode.value = mode
  saveInteractionMode(mode)
  savePromptInputFixedScalePreference(promptFixedScale)
}

watch(() => me.value?.preferences?.canvas?.[PROMPT_INPUT_FIXED_SCALE_KEY], (value) => {
  if (typeof value === 'boolean' && value !== promptInputFixedScale.value) {
    promptInputFixedScale.value = value
  }
})

watch(() => me.value?.preferences?.canvas?.gridSnap, (value) => {
  if (typeof value !== 'boolean' || value === gridSnapEnabled.value) return
  gridSnapEnabled.value = value
  writeCanvasGridSnap(localStorage, value)
})

watch(() => me.value?.preferences?.canvas?.edgeStyle, (style) => {
  if (!style || style === selectedEdgeStyle.value) return
  applyCanvasEdgeStyle(style, { persist: false })
})

onMounted(async () => {
  // 🔧 初始化画布诊断工具 - 用于调试画布强制重新加载问题
  // 在浏览器控制台运行 printCanvasDiagnosticReport() 查看诊断报告
  // 仅开发环境或 URL 带 ?debug 时启用
  if (shouldEnableCanvasDiagnostic()) {
    initCanvasDiagnostic(canvasStore)
  }

  // 🚀 启动画布 FPS 自适应监控（连续低帧自动降一档，恢复后自动升回 baseline）
  startCanvasFpsMonitor()

  // 性能优化: 监听拖拽状态，防止自动保存在拖拽中途触发
  window.addEventListener('canvas-drag-start', _onCanvasDragStart)
  window.addEventListener('canvas-drag-end', _onCanvasDragEnd)

  window.addEventListener('storage', handleCanvasSessionChange)
  window.addEventListener('auth-session-updated', handleCanvasSessionChange)
  window.addEventListener('auth-session-cleared', handleCanvasSessionChange)
  await loadUserInfo()
  if (localStorage.getItem('token') !== canvasSessionToken) return

  // 加载画布主题偏好
  loadCanvasThemePreference()
  
  // 加载交互模式偏好
  loadInteractionMode()

  // 加载网格吸附和连线显示偏好
  loadCanvasControlPreferences()

  // 加载提示词输入框缩放偏好
  loadPromptInputFixedScalePreference()
  
  // 🔧 检测是否是异常刷新后的恢复（用于调试页面意外刷新问题）
  // 仅在当前页面确实由浏览器刷新重新加载时才提示，避免将正常进入 /canvas 误判为异常刷新。
  const lastUnloadTimestamp = sessionStorage.getItem('canvas_unload_timestamp')
  const hadUnsavedWork = sessionStorage.getItem('canvas_had_unsaved_work')
  const navigationEntry = performance.getEntriesByType('navigation')?.[0]
  const isReloadNavigation = navigationEntry?.type === 'reload'
  if (lastUnloadTimestamp) {
    const elapsed = Date.now() - parseInt(lastUnloadTimestamp)
    // 只有真正的 reload 且距离上次卸载很近时，才认为可能是异常刷新
    if (isReloadNavigation && elapsed < 3000) {
      console.warn('[Canvas] ⚠️ 检测到可能的异常刷新，距上次卸载:', elapsed, 'ms')
      if (hadUnsavedWork === 'true') {
        console.warn('[Canvas] ⚠️ 上次退出时有未保存的工作')
      }
    }
    // 清理标记
    sessionStorage.removeItem('canvas_unload_timestamp')
    sessionStorage.removeItem('canvas_had_unsaved_work')
    sessionStorage.removeItem('canvas_unload_reason')
  }
  
  // 启动历史工作流自动保存服务（localStorage 缓存）
  initHistoryAutoSave()

  window.addEventListener('background-task-progress', handleBackgroundTaskProgress)
  window.addEventListener('background-task-complete', handleBackgroundTaskComplete)
  window.addEventListener('background-task-failed', handleBackgroundTaskFailed)
  window.addEventListener('canvas-media-upload-complete', handleCanvasMediaUploadComplete)
  window.addEventListener('canvas-video-submission-recovery-requested', handleVideoSubmissionRecoveryRequested)

  // 监听页面关闭事件，保存工作流到历史
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('online', handleCanvasOnline)
  window.addEventListener('pagehide', handlePageHide)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  
  // 监听用户信息更新事件，实时更新积分余额
  window.addEventListener('user-info-updated', handleUserInfoUpdated)
  window.addEventListener('space-switched', handleSpaceSwitched)
  
  // 🔧 防止页面意外刷新：监听 popstate 事件（浏览器后退/前进）
  window.addEventListener('popstate', handlePopState)
  
  // 🔧 防止页面意外刷新：监听 unload 事件，记录异常退出
  if (document.featurePolicy?.allowsFeature?.('unload') !== false) window.addEventListener('unload', handleUnload)
  
  const loadWorkflowId = route.query.load
  const projectId = route.query.projectId ? String(route.query.projectId) : ''
  let restoredOrLoaded = false

  // 检查URL参数，如果有load参数则优先加载指定工作流，不自动恢复上次会话
  if (loadWorkflowId && me.value) {
    try {
      console.log('[Canvas] 从URL加载工作流:', loadWorkflowId)
      const result = await loadWorkflowFromServer(loadWorkflowId)
      
      if (result.workflow) {
        const workflow = result.workflow
        
        // 在新标签中打开工作流
        canvasStore.openWorkflowInNewTab(workflow)
        restoredOrLoaded = true
      }
    } catch (error) {
      console.error('[Canvas] 加载工作流失败:', error)
      await showAlert(translateUi('uiMessages.m76c4889c1c05') + error.message, translateUi('common.error'))
    }
  }

  // 从社区空项目进入时，跳过上次会话恢复，确保新工作流归入目标项目。
  if (!restoredOrLoaded && !loadWorkflowId && !projectId) {
    // 🔧 会话恢复改为异步（兼顾 IndexedDB 大会话），并在本地恢复全部失败时从服务器回退
    restoredOrLoaded = await tryAutoRestoreWorkflowSession()
      || tryAutoRestoreRecentWorkflow()
      || await tryRestoreFromServerPointer()
  }

  // 如果没有指定加载且没有自动恢复，则初始化默认标签
  if (!restoredOrLoaded) {
    canvasStore.initDefaultTab()
    if (projectId) {
      canvasStore.workflowMeta = { project_id: projectId }
    }
  }

  // 初始化后台任务管理器，恢复未完成的任务。必须在节点恢复/创建后启动，
  // 否则初始化轮询可能先发出完成事件，导致节点尚不存在时丢失回写。
  initBackgroundTaskManager()
  restoreBackgroundTasks()

  await startPendingVideoSubmissionRecovery()

  failZombieCanvasVideoNodes()
  
  document.addEventListener('keydown', handleKeyDown)
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  window.addEventListener('canvas-edge-style-change', handleCanvasEdgeStyleChanged)
  window.addEventListener('canvas:pick-history-image', handlePickHistoryImage)
  
  // 延迟设置画布就绪状态，确保转场动画完成后再渲染 VueFlow
  // 这解决了转场动画与 VueFlow 初始化冲突导致画布卡住的问题
  await nextTick()
  
  // 使用更长的延迟确保页面完全稳定
  setTimeout(() => {
    canvasReady.value = true
    console.log('[Canvas] 画布已就绪')
    
    // 强制触发一次重绘
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'))
    })
    
    // 检查是否需要显示新手引导
    checkOnboarding()
  }, 150)
})

onUnmounted(() => {
  imageBalanceTimers.forEach(clearTimeout)
  canvasProfileRevision++
  window.removeEventListener('storage', handleCanvasSessionChange)
  window.removeEventListener('auth-session-updated', handleCanvasSessionChange)
  window.removeEventListener('auth-session-cleared', handleCanvasSessionChange)
  stopCanvasStateMonitor()
  presentationShortcut.dispose()
  cancelAllCanvasUploads()
  uploadManager.cancelAllRetries()
  keepOrganizedCanvas()
  persistCurrentWorkflowOnExit('unmounted')

  document.removeEventListener('keydown', handleKeyDown)
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  window.removeEventListener('canvas-edge-style-change', handleCanvasEdgeStyleChanged)
  window.removeEventListener('canvas:pick-history-image', handlePickHistoryImage)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('online', handleCanvasOnline)
  window.removeEventListener('pagehide', handlePageHide)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('user-info-updated', handleUserInfoUpdated)
  window.removeEventListener('space-switched', handleSpaceSwitched)
  window.removeEventListener('popstate', handlePopState)
  window.removeEventListener('unload', handleUnload)
  window.removeEventListener('background-task-progress', handleBackgroundTaskProgress)
  window.removeEventListener('background-task-complete', handleBackgroundTaskComplete)
  window.removeEventListener('background-task-failed', handleBackgroundTaskFailed)
  window.removeEventListener('canvas-media-upload-complete', handleCanvasMediaUploadComplete)
  window.removeEventListener('canvas-video-submission-recovery-requested', handleVideoSubmissionRecoveryRequested)
  // 性能优化: 清理拖拽状态监听器
  window.removeEventListener('canvas-drag-start', _onCanvasDragStart)
  window.removeEventListener('canvas-drag-end', _onCanvasDragEnd)
  // 清理"任务完成后立即持久化"的去抖定时器
  if (_persistAfterTaskTimer) {
    clearTimeout(_persistAfterTaskTimer)
    _persistAfterTaskTimer = null
  }
  clearPendingVideoSubmissionRecoveryTimer()
  stopAutoSave()
  stopHistoryAutoSave()
  stopCanvasFpsMonitor()

  if (searchTimeout) {
    clearTimeout(searchTimeout)
    searchTimeout = null
  }

  // 🔧 清理后台任务管理器
  cleanupBackgroundTasks()
  
  // 清理上传管理器定时器
  uploadManager.destroy()
})
</script>

<template>
  <div class="canvas-page" :class="{ 'is-transitioning': isTransitioning, 'is-clean-canvas': cleanCanvasMode }">
    <!-- 转场遮罩 -->
    <Transition name="page-transition">
      <div v-if="isTransitioning" class="transition-overlay">
        <div class="transition-content">
          <div class="transition-spinner"></div>
          <span>{{ t('canvas.switching') }}</span>
        </div>
      </div>
    </Transition>

    <!-- 模式切换按钮 + 下拉菜单 -->
    <div class="mode-switch-wrapper">
      <div class="mode-switch-btn" @click="handleModeSwitchClick">
        <div class="mode-switch-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <rect x="14" y="14" width="7" height="7" rx="1" />
          </svg>
        </div>
      </div>
      <Transition name="dropdown-fade">
        <div v-if="showModeDropdown" class="mode-dropdown">
          <div class="mode-dropdown-item" @click="goBackHome">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M19 12H5" /><path d="M12 19l-7-7 7-7" />
            </svg>
            <span>{{ isCommunityEnabled ? translateUi('uiMessages.m939bc79bd1c9') : translateUi('uiMessages.md66f4359dae3') }}</span>
          </div>
          <div class="mode-dropdown-item" @click="goToAllProjects">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 6h18" /><path d="M3 6v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6" /><path d="M5 4h14l2 2H3l2-2z" />
            </svg>
            <span>{{ translateUi('uiMessages.me3040dfd6b30') }}</span>
          </div>
          <div class="mode-dropdown-item" @click="confirmSwitchToSimpleMode">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 12h6" /><path d="M12 9v6" />
            </svg>
            <span>{{ t('canvas.switchToSimpleMode') }}</span>
          </div>
        </div>
      </Transition>
      <div v-if="showModeDropdown" class="mode-dropdown-backdrop" @click="closeModeDropdown"></div>
    </div>

    <!-- 加载状态 -->
    <div v-if="loading || !canvasReady" class="canvas-loading-screen">
      <div class="canvas-loading">
        <div class="canvas-loading-spinner"></div>
        <span>{{ loading ? t('canvas.loading') : t('canvas.preparingCanvas') }}</span>
      </div>
    </div>
    
    <!-- 画布主体 -->
    <div 
      v-else 
      class="canvas-container" 
      :class="{ 'ai-panel-open': showAIAssistant, 'pick-mode': canvasPickMode }"
      :style="{ '--ai-panel-offset': (aiPanelWidth / 2) + 'px' }"
    >
      <Transition name="canvas-team-share-banner">
        <div v-if="teamWorkflowShareNotice" class="canvas-team-share-banner" role="status">
          <span>
            {{ translateUi('uiMessages.m5eb93304b402', { value1: (currentTeamWorkflow?.name), value2: (teamWorkflowShareNotice.mode === 'clone' ? translateUi('uiMessages.m2d338d19a516') : translateUi('uiMessages.m39395c1df20e')) }) }}
          </span>
          <button type="button" @click="openWorkflowShareDialog(getEditorShareWorkflow())">
            {{ teamWorkflowShareNotice.canManage ? translateUi('uiMessages.mbf180cfcec3c') : translateUi('uiMessages.mf7381c80595f') }}
          </button>
        </div>
      </Transition>

      <!-- 编辑租约只读提示条 -->
      <CanvasEditLeaseBanner
        :state="editLease.currentState.value"
        :is-team="canvasStore.getCurrentTab()?.workflowSpaceType === 'team'"
        :busy="editLease.takingOver.value"
        @takeover="editLease.takeover()"
      />

      <!-- 画布选择模式提示条 -->
      <Transition name="pick-banner">
        <div v-if="canvasPickMode" class="canvas-pick-banner">
          <div class="pick-banner-content">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/>
              <path d="M13 13l6 6"/>
            </svg>
            <span>{{ runtimeEnabled ? '点击画布上的文本、图片、视频或音频节点进行引用' : translateUi('uiMessages.mad9a30cf17ac') }}</span>
          </div>
          <button class="pick-banner-cancel" @click="cancelCanvasPick">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 6L6 18M6 6l12 12"/>
            </svg>
            <span>{{ translateUi('common.cancel') }}</span>
          </button>
        </div>
      </Transition>
      <!-- 无限画布 - 使用 key 强制在就绪后重新挂载 -->
      <CanvasBoard
        ref="canvasBoardRef"
        :key="'canvas-board-' + canvasReady"
        :pick-mode="canvasPickMode"
        :grid-snap-enabled="gridSnapEnabled"
        :edit-readonly="isEditReadonly"
        @dblclick="handleCanvasDoubleClick"
        @pane-click="handlePaneClick"
        @pick-node="handlePickNode"
        @apply-history="handleHistoryApply"
        @organization-mutation-start="handleOrganizationMutationStart"
        @organization-mutation-end="handleOrganizationMutationEnd"
      />
      
      <!-- 顶部标签栏 - 仅在有标签时显示 -->
      <div v-if="canvasStore.workflowTabs.length > 0" class="tabs-container">
        <WorkflowTabs
          :tabs="canvasStore.workflowTabs"
          :active-tab-id="canvasStore.activeTabId"
          @switch="handleTabSwitch"
          @close="handleTabClose"
          @new="handleTabNew"
          @save="handleTabSave"
        />
      </div>
      
      <!-- 左侧工具栏 -->
      <CanvasToolbar
        :class="{ 'is-asset-panel-open': showAssetPanel }"
        :aria-hidden="showAssetPanel || cleanCanvasMode || isEditReadonly"
        :inert="showAssetPanel || cleanCanvasMode || isEditReadonly"
        @open-save-dialog="openSaveDialog"
        @open-share="openShareWorkflow"
      />
      
      <!-- 空白状态引导 - 当画布为空或没有标签时显示 -->
      <CanvasEmptyState v-if="canvasStore.isEmpty || canvasStore.workflowTabs.length === 0" />
      
      <!-- 底部品牌 Logo -->
      <Transition name="canvas-logo-fade">
        <div v-if="showCanvasLogo" class="canvas-bottom-logo">
          <img 
            v-if="brandConfig.logo && brandConfig.logo !== '/logo.png'" 
            :src="brandConfig.logo" 
            :alt="brandConfig.name"
            class="canvas-bottom-logo-img"
          />
          <span v-else class="canvas-bottom-logo-text">{{ brandConfig.name }}</span>
        </div>
      </Transition>

      <Transition name="canvas-organization-banner">
        <div
          v-if="organizationPreview"
          class="canvas-organization-confirm"
          role="status"
          aria-live="polite"
        >
          <span>{{ translateUi('uiMessages.m542d99d75012') }}</span>
          <button type="button" @click="keepOrganizedCanvas">{{ translateUi('uiMessages.m670ec25af841') }}</button>
          <button type="button" @click="restoreOrganizedCanvas">{{ translateUi('uiMessages.ma00efe557ba7') }}</button>
        </div>
      </Transition>

      <!-- 底部左侧控制区域 -->
      <div class="canvas-bottom-left-controls" :class="{ 'is-collapsed': !bottomControlsExpanded }" @mouseleave="leaveBottomControls">
        <button
          type="button"
          class="canvas-control-btn canvas-bottom-collapse-btn"
          :aria-label="bottomControlsPinned ? translateUi('uiMessages.m29dc2304ea6a') : translateUi('uiMessages.m90dd1e690771')"
          :aria-expanded="bottomControlsExpanded"
          :data-tooltip="bottomControlsPinned ? '收起左下角工具' : '点击固定展开，悬停临时展开'"
          @mouseenter="hoverBottomControls"
          @click="toggleBottomControls"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline :points="bottomControlsPinned ? '15 18 9 12 15 6' : '9 18 15 12 9 6'" />
          </svg>
        </button>
        <div class="canvas-bottom-left-content" :aria-hidden="!bottomControlsExpanded" :inert="!bottomControlsExpanded">
        <button
          type="button"
          class="canvas-control-btn canvas-asset-toggle-btn"
          @click="openAssetPanel"
          @mousedown.stop
          @touchstart.stop
          data-tooltip="资产管理"
          :aria-label="translateUi('uiMessages.m76b6b29831ea')"
        >
          <FolderKanban aria-hidden="true" />
          <span class="canvas-control-label">{{ translateUi('uiMessages.m76b6b29831ea') }}</span>
        </button>

        <button
          type="button"
          class="canvas-control-btn canvas-organize-btn"
          @click="requestCanvasOrganization"
          @mousedown.stop
          @touchstart.stop
          data-tooltip="整理画布 Shift+Alt+F"
          :aria-label="translateUi('uiMessages.mec31121190fd')"
        >
          <LayoutGrid aria-hidden="true" />
        </button>

        <!-- 小地图开关 -->
        <button
          type="button"
          class="canvas-control-btn canvas-map-toggle-btn"
          :class="{ active: showCanvasMiniMap }"
          @click="toggleCanvasMiniMap"
          @mousedown.stop
          @touchstart.stop
          data-tooltip="小地图（M）· 鼠标悬停快速定位画布"
          :aria-label="showCanvasMiniMap ? translateUi('uiMessages.m8755138a451e') : translateUi('uiMessages.m437e35f838c0')"
        >
          <MapPinned class="map-icon" aria-hidden="true" />
        </button>

        <!-- 交互模式切换 -->
        <button 
          type="button"
          class="canvas-control-btn canvas-mode-switch-btn"
          @click="toggleInteractionMode"
          @mousedown.stop
          :data-tooltip="`${interactionMode === 'comfyui' ? t('canvas.switchToInfiniteCanvas') : t('canvas.switchToComfyui')}（C）`"
          :aria-label="interactionMode === 'comfyui' ? t('canvas.switchToInfiniteCanvas') : t('canvas.switchToComfyui')"
          aria-keyshortcuts="C"
        >
          <Workflow v-if="interactionMode === 'comfyui'" class="mode-icon" aria-hidden="true" />
          <InfinityIcon v-else class="mode-icon" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="canvas-control-btn canvas-edge-toggle-btn"
          :class="{ active: edgesHidden }"
          @click="toggleEdgesHidden"
          @mousedown.stop
          @touchstart.stop
          :data-tooltip="`${edgesHidden ? '显示' : '隐藏'}节点连线：Ctrl+B；纯净模式：快速按两次 Ctrl+B（Esc 退出）`"
          :aria-label="edgesHidden ? translateUi('uiMessages.m55b0d7d2ecae') : translateUi('uiMessages.m7bc78092ebc9')"
        >
          <Link2Off v-if="edgesHidden" aria-hidden="true" />
          <Link2 v-else aria-hidden="true" />
        </button>

        <button
          type="button"
          class="canvas-control-btn canvas-grid-snap-btn"
          :class="{ active: gridSnapEnabled }"
          @click="toggleGridSnap"
          @mousedown.stop
          @touchstart.stop
          :data-tooltip="gridSnapEnabled ? '关闭节点网格吸附' : '开启节点网格吸附'"
          :aria-label="gridSnapEnabled ? translateUi('uiMessages.m39929746e8d7') : translateUi('uiMessages.mbabe98b5dc97')"
        >
          <Magnet aria-hidden="true">
            <path v-if="!gridSnapEnabled" d="M3 3L21 21" />
          </Magnet>
        </button>

        <!-- 缩放控制 -->
        <div class="canvas-zoom-controls" @mousedown.stop @touchstart.stop>
          <button
            type="button"
            class="canvas-zoom-trigger"
            :aria-expanded="showZoomMenu"
            aria-haspopup="menu"
            data-tooltip="缩放画布"
            @click="toggleZoomMenu"
          >{{ Math.round(canvasStore.viewport.zoom * 100) }}%</button>

          <div v-if="showZoomMenu" class="canvas-zoom-menu" role="menu">
            <label class="canvas-zoom-input-row">
              <input
                v-model="zoomInput"
                type="number"
                min="10"
                max="500"
                step="1"
                :aria-label="translateUi('uiMessages.mc34f2c326f6a')"
                @keydown.enter.prevent="commitZoomInput"
                @blur="commitZoomInput"
              />
              <span>%</span>
            </label>
            <button type="button" role="menuitem" @click="handleZoomIn"><span>{{ translateUi('canvas.zoomIn') }}</span><kbd>+</kbd></button>
            <button type="button" role="menuitem" @click="handleZoomOut"><span>{{ translateUi('canvas.zoomOut') }}</span><kbd>−</kbd></button>
            <button type="button" role="menuitem" @click="fitCanvasToScreen"><span>{{ translateUi('uiMessages.mdddf6a8339da') }}</span><kbd>0</kbd></button>
            <div class="canvas-zoom-menu-divider"></div>
            <button type="button" role="menuitem" @click="setZoomPreset(50)">{{ translateUi('uiMessages.mdc9d530c85c1') }}</button>
            <button type="button" role="menuitem" @click="setZoomPreset(100)">{{ translateUi('uiMessages.m40e4445cd46c') }}</button>
            <button type="button" role="menuitem" @click="setZoomPreset(500)">{{ translateUi('uiMessages.mf2fbc159b648') }}</button>
          </div>
        </div>
        </div>
      </div>
      
      <!-- 右上角控制区域 -->
      <div 
        v-if="!isCanvasFullscreenOverlayOpen"
        class="canvas-top-right-controls" 
        :class="{ 'panel-open': showAIAssistant, 'is-collapsed': !topControlsExpanded }"
        :style="showAIAssistant ? { right: (aiPanelWidth + 24) + 'px' } : {}"
        @mouseleave="leaveTopControls"
      >
        <div class="canvas-top-right-content" :aria-hidden="!topControlsExpanded" :inert="!topControlsExpanded">
        <!-- 空间切换 -->
        <CanvasSpaceSwitcher />

        <!-- 积分显示 -->
        <div v-if="me" class="canvas-points-display" :title="t('canvas.pointsDetail')">
          <svg class="points-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <path d="M12 6v12"/>
            <path d="M8 10h8"/>
            <path d="M8 14h8"/>
          </svg>
          <span class="points-value">{{ totalPoints }}</span>
        </div>

        <!-- 购物车按钮 -->
        <button
          class="canvas-icon-btn canvas-cart-btn"
          :title="translateUi('user.ledgerType.package')"
          @click="openPackageModal"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="9" cy="21" r="1"/>
            <circle cx="20" cy="21" r="1"/>
            <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
          </svg>
        </button>

        <!-- 通知铃铛 -->
        <CanvasNotification :theme="canvasTheme" />
        
        <!-- 客服支持 -->
        <CanvasSupport :theme="canvasTheme" />

        <!-- Skills 按钮 -->
        <button
          class="canvas-icon-btn canvas-skills-btn"
          title="Skills"
          @click="toggleSkillsPanel"
        >
          <Sparkles class="skills-burst-icon" :stroke-width="2.35" />
          <span class="skills-button-label">Skills</span>
        </button>

        <!-- 主题切换按钮 -->
        <button
          class="canvas-icon-btn canvas-theme-toggle"
          :title="canvasTheme === 'dark' ? translateUi('uiMessages.md06a757e1171') : translateUi('uiMessages.mf44f2f8366dd')"
          @click="toggleCanvasTheme"
        >
          <!-- 太阳图标（白昼模式） -->
          <svg v-if="canvasTheme === 'dark'" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2v2"/>
            <path d="M12 20v2"/>
            <path d="m4.93 4.93 1.41 1.41"/>
            <path d="m17.66 17.66 1.41 1.41"/>
            <path d="M2 12h2"/>
            <path d="M20 12h2"/>
            <path d="m6.34 17.66-1.41 1.41"/>
            <path d="m19.07 4.93-1.41 1.41"/>
          </svg>
          <!-- 月亮图标（夜晚模式） -->
          <svg v-else class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
          </svg>
        </button>

        <!-- 语言切换 -->
        <LanguageSwitcher :isDark="canvasTheme === 'dark'" direction="down" :compact="true" />

        <!-- 工单按钮 -->
        <TicketButton ref="ticketButtonRef" @open="showTicketDrawer = true" />

        <!-- 帮助/快捷键按钮（仅图标） -->
        <button class="canvas-icon-btn" :title="t('common.help')" @click="showHelp = true">
          <svg class="canvas-shortcut-icon w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="5" width="18" height="14" rx="3"/>
            <circle cx="7" cy="10" r="0.75" fill="currentColor" stroke="none"/>
            <circle cx="12" cy="10" r="0.75" fill="currentColor" stroke="none"/>
            <circle cx="17" cy="10" r="0.75" fill="currentColor" stroke="none"/>
            <circle cx="8.5" cy="13" r="0.75" fill="currentColor" stroke="none"/>
            <circle cx="15.5" cy="13" r="0.75" fill="currentColor" stroke="none"/>
            <path d="M7 15h10"/>
          </svg>
        </button>
        </div>
        <button
          type="button"
          class="canvas-icon-btn canvas-top-collapse-btn"
          :aria-label="topControlsPinned ? translateUi('uiMessages.m5466327654de') : translateUi('uiMessages.mce35be4224f5')"
          :aria-expanded="topControlsExpanded"
          :title="topControlsPinned ? translateUi('uiMessages.m5466327654de') : translateUi('uiMessages.m3b06530d2867')"
          @mouseenter="hoverTopControls"
          @click="toggleTopControls"
        >
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline :points="topControlsPinned ? '9 18 15 12 9 6' : '15 18 9 12 15 6'" />
          </svg>
        </button>
      </div>

      
      <!-- 帮助弹窗 -->
      <div v-if="showHelp" class="canvas-help-modal" @click.self="showHelp = false">
        <div class="canvas-help-content">
          <div class="canvas-help-header">
            <h3><Keyboard :size="16" aria-hidden="true" /> {{ t('canvas.helpGuide') }}</h3>
            <button class="canvas-help-close" @click="showHelp = false">×</button>
          </div>
          <div class="canvas-help-body">
            <div class="help-columns">
              <div class="help-column-left">
                <div class="help-section">
                  <h4><MousePointer2 :size="15" aria-hidden="true" /> {{ t('canvas.mouseOperations') }}
                    <span class="help-mode-badge">{{ interactionMode === 'comfyui' ? t('canvas.comfyuiModeShort') : t('canvas.infiniteCanvasModeShort') }}</span>
                  </h4>
                  <!-- ComfyUI 模式 -->
                  <ul v-if="interactionMode === 'comfyui'">
                    <li><kbd>{{ t('canvas.leftDrag') }}</kbd> {{ t('canvas.leftDragDesc') }}</li>
                    <li><kbd>{{ t('canvas.rightClick') }}</kbd> {{ t('canvas.rightClickDesc') }}</li>
                    <li><kbd>{{ t('canvas.ctrlDrag') }}</kbd> {{ t('canvas.ctrlDragDesc') }}</li>
                    <li><kbd>{{ t('canvas.spaceDrag') }}</kbd> {{ t('canvas.spaceDragDesc') }}</li>
                    <li><kbd>{{ t('canvas.leftClick') }}</kbd> {{ t('canvas.leftClickDesc') }}</li>
                    <li><kbd>{{ t('canvas.doubleClickBlank') }}</kbd> {{ t('canvas.doubleClickBlankDesc') }}</li>
                    <li><kbd>{{ t('canvas.scrollUp') }}</kbd> {{ t('canvas.scrollUpDesc') }}</li>
                    <li><kbd>{{ t('canvas.scrollDown') }}</kbd> {{ t('canvas.scrollDownDesc') }}</li>
                    <li><kbd>{{ t('canvas.shiftScroll') }}</kbd> {{ t('canvas.shiftScrollDesc') }}</li>
                    <li><kbd>{{ t('canvas.ctrlScroll') }}</kbd> {{ t('canvas.ctrlScrollDesc') }}</li>
                    <li><kbd>{{ t('canvas.middleDrag') }}</kbd> {{ t('canvas.middleDragDesc') }}</li>
                  </ul>
                  <!-- 无限画布模式 -->
                  <ul v-else>
                    <li><kbd>{{ t('canvas.leftDrag') }}</kbd> {{ t('canvas.infiniteLeftDragDesc') }}</li>
                    <li><kbd>{{ t('canvas.rightClick') }}</kbd> {{ t('canvas.rightClickDesc') }}</li>
                    <li><kbd>{{ t('canvas.spaceDrag') }}</kbd> {{ t('canvas.spaceDragDesc') }}</li>
                    <li><kbd>{{ t('canvas.leftClick') }}</kbd> {{ t('canvas.leftClickDesc') }}</li>
                    <li><kbd>{{ t('canvas.doubleClickBlank') }}</kbd> {{ t('canvas.doubleClickBlankDesc') }}</li>
                    <li><kbd>{{ t('canvas.scrollUp') }}</kbd> {{ t('canvas.infiniteScrollDesc') }}</li>
                    <li><kbd>{{ t('canvas.scrollDown') }}</kbd> {{ t('canvas.infiniteScrollDesc') }}</li>
                    <li><kbd>{{ t('canvas.shiftScroll') }}</kbd> {{ t('canvas.shiftScrollDesc') }}</li>
                    <li><kbd>{{ t('canvas.ctrlScroll') }}</kbd> {{ t('canvas.infiniteCtrlScrollDesc') }}</li>
                    <li><kbd>{{ t('canvas.middleDrag') }}</kbd> {{ t('canvas.middleDragDesc') }}</li>
                  </ul>
                </div>
                <div class="help-section">
                  <h4><Pin :size="15" aria-hidden="true" /> {{ t('canvas.nodeOperations') }}</h4>
                  <ul>
                    <li>{{ t('canvas.dragConnection') }}</li>
                    <li>{{ t('canvas.rightClickNode') }}</li>
                    <li>{{ t('canvas.clickPlus') }}</li>
                    <li><kbd>{{ translateUi('uiMessages.mdad9b6978ff3') }}</kbd> {{ translateUi('uiMessages.m7076a437ca3f') }}</li>
                    <li><kbd>{{ translateUi('uiMessages.m684d6314d446') }}</kbd> {{ translateUi('uiMessages.m502578b2d6aa') }}</li>
                  </ul>
                </div>
              </div>
              <div class="help-column-right">
                <div class="help-section">
                  <h4>⌨️ {{ t('canvas.keyboardShortcuts') }}</h4>
                  <ul>
                    <li><kbd>Ctrl+S</kbd> {{ t('canvas.saveWorkflow') }}</li>
                    <li><kbd>Ctrl+Z</kbd> {{ t('canvas.undoShortcut') }}</li>
                    <li><kbd>Ctrl+X</kbd> / <kbd>Ctrl+Y</kbd> {{ t('canvas.redoShortcut') }}</li>
                    <li><kbd>Ctrl+C</kbd> {{ t('canvas.copyNode') }}</li>
                    <li><kbd>Ctrl+V</kbd> {{ t('canvas.pasteNode') }}</li>
                    <li><kbd>Ctrl+A</kbd> {{ t('canvas.selectAllNodes') }}</li>
                    <li><kbd>Ctrl+G</kbd> {{ t('canvas.groupNodes') }}</li>
                    <li><kbd>Ctrl+B</kbd> {{ translateUi('uiMessages.me1c704f05aa3') }}</li>
                    <li><kbd>Ctrl+B</kbd> {{ translateUi('uiMessages.m0874a5bce5a5') }}<kbd>Escape</kbd> {{ translateUi('uiMessages.m498e1d59b4d7') }}</li>
                    <li><kbd>C</kbd> {{ translateUi('uiMessages.m9fd39e74d20a') }}</li>
                    <li><kbd>M</kbd> {{ translateUi('uiMessages.me987b5fc326d') }}</li>
                    <li><kbd>Delete</kbd> / <kbd>Backspace</kbd> {{ t('canvas.deleteSelected') }}</li>
                    <li><kbd>Escape</kbd> {{ t('canvas.closeDialog') }}</li>
                    <li><kbd>Ctrl+Enter</kbd> {{ t('canvas.startGenerate') }}</li>
                    <li><kbd>Tab</kbd> {{ t('canvas.toggleAIAssistant') || translateUi('canvas.toggleAIAssistant') }}</li>
                    <li><kbd>I</kbd> {{ t('canvas.createImageNode') || translateUi('uiMessages.m1b4c68dd7371') }}</li>
                    <li><kbd>V</kbd> {{ t('canvas.createVideoNode') || translateUi('uiMessages.ma521b6e03f19') }}</li>
                    <li><kbd>T</kbd> {{ t('canvas.createTextNode') || translateUi('uiMessages.mfb88bf207e3e') }}</li>
                    <li><kbd>A</kbd> {{ t('canvas.createAudioNode') || translateUi('uiMessages.me117484e7ef2') }}</li>
                    <li><kbd>D</kbd> {{ t('canvas.downloadNodeFile') || translateUi('canvas.downloadNodeFile') }}</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      
      <!-- 节点选择器弹窗 -->
      <NodeSelector 
        v-if="canvasStore.isNodeSelectorOpen"
        :position="canvasStore.nodeSelectorPosition"
        :trigger="canvasStore.nodeSelectorTrigger"
        :trigger-node-id="canvasStore.triggerNodeId"
        @select-history="openHistoryPicker"
        @close="canvasStore.closeNodeSelector()"
      />
      
      <!-- 节点右键菜单 -->
      <NodeContextMenu
        v-if="canvasStore.isContextMenuOpen"
        :position="canvasStore.contextMenuPosition"
        :node="canvasStore.contextMenuTargetNode"
        @close="canvasStore.closeContextMenu()"
        @send-to-assistant="handleSendToAssistant"
      />
      
      <!-- 画布右键菜单（空白区域） -->
      <CanvasContextMenu
        v-if="canvasStore.isCanvasContextMenuOpen"
        :position="canvasStore.canvasContextMenuPosition"
        @close="canvasStore.closeCanvasContextMenu()"
        @upload="handleCanvasUpload"
        @add-node="handleCanvasAddNode"
        @select-history="openHistoryPicker"
        @group="handleCanvasGroup"
        @download-selected-media="downloadSelectedMedia"
        @paste-clipboard="handlePasteClipboard"
      />

      <!-- 工作流模板面板 -->
      <WorkflowTemplates
        :visible="showTemplates"
        @close="closeTemplates"
        @select="closeTemplates"
      />
      
      <!-- 保存工作流对话框 -->
      <SaveWorkflowDialog
        :visible="showSaveDialog"
        @close="closeSaveDialog"
        @saving="handleWorkflowSaving"
        @saved="handleWorkflowSaved"
        @error="handleWorkflowSaveError"
      />

      <WorkflowShareDialog
        v-model="showWorkflowShareDialog"
        :workflow="workflowToShare"
        :workflow-id="workflowToShare?.id || ''"
        :space-type="workflowToShare?.space_type || 'personal'"
        :team-id="workflowToShare?.team_id || ''"
        @updated="handleWorkflowShareUpdated"
      />
      
      <!-- 工作流面板 -->
      <WorkflowPanel
        ref="workflowPanelRef"
        :visible="showWorkflowPanel"
        :can-delete-history="!!me && me.can_delete_history !== false"
        @close="closeWorkflowPanel"
        @load="handleWorkflowLoaded"
        @new="handleWorkflowNew"
      />
      
      <!-- 资产面板 -->
      <AssetPanel
        :visible="showAssetPanel"
        :reference-target-node-id="referenceTargetNodeId"
        :nodes="canvasStore.nodes"
        :selected-node-id="canvasStore.selectedNodeId"
        :selected-node-ids="canvasStore.selectedNodeIds"
        :workflow-key="canvasStore.activeTabId || ''"
        :workflow-id="canvasStore.workflowTabs.find(tab => tab.id === canvasStore.activeTabId)?.workflowId || canvasStore.workflowMeta?.id"
        @close="closeAssetPanel"
        @insert-asset="handleAssetInsert"
        @select-locate="handleAssetPanelNodeSelect"
        @select-reference-asset="handleReferenceAssetSelect"
        @locate="handleDirectoryLocate"
        @rename="handleDirectoryRename"
        @duplicate="handleDirectoryDuplicate"
        @download="handleDirectoryDownload"
        @move-to-group="handleDirectoryMoveToGroup"
      />
      
      <!-- 历史记录面板 -->
      <HistoryPanel
        :visible="showHistoryPanel"
        :selection-mode="historyPickerPosition !== null"
        :can-delete-history="!!me && me.can_delete_history !== false"
        @close="closeHistoryPanel"
        @apply-history="handleHistoryApply"
        @select-history="handleHistorySelection"
      />
      
      <!-- 编组工具栏 -->
      <GroupToolbar
        v-if="showGroupToolbar"
        :group-node="selectedGroupNode"
        :position="groupToolbarPosition"
        :style="{
          position: 'fixed',
          left: `${groupToolbarPosition.x}px`,
          top: `${groupToolbarPosition.y}px`,
          transform: 'translateX(-50%)',
          zIndex: 9999
        }"
        @disband="handleDisbandGroup"
        @execute="handleExecuteGroup"
        @save-workflow="handleSaveWorkflow"
      />
      
      <!-- 图像节点工具栏已移至 ImageNode.vue 内部，使用 props.selected 控制显示 -->
      
      <!-- 图片编辑模式（全屏覆盖层） - 用于裁剪、标注等 -->
      <ImageEditMode />
      
      <!-- 原地图片编辑器 - 用于重绘、擦除 -->
      <InplaceImageEditor />

      <SkillsPanel
        v-if="showSkillsPanel"
        :canvas-context="agentCanvasContext"
        @close="showSkillsPanel = false"
      />

      <SkillsMarket
        v-if="showSkillsMarket"
        :anchor="skillsMarketAnchor"
        @close="showSkillsMarket = false"
        @reference="handleSkillReference"
      />
      
      <FirstCreationGuide
        v-if="canvasReady && eligibleForGuide(me) && !isEditReadonly && canvasStore.getCurrentTab()?.workflowSpaceType !== 'team'"
        canvas :user="me" :has-draft="!!guideImage"
        :paused="showOnboarding || cleanCanvasMode || !!canvasStore.triggerNodeId || showPackageModal"
        :completed="canvasStore.nodes.filter(n => n.data?.status === 'success' || n.data?.status === 'completed').length"
        @draft="prepareFirstImage" @plans="openPackageModal"
      />

      <!-- 新手引导 -->
      <OnboardingGuide
        :visible="showOnboarding"
        :interaction-mode="interactionMode"
        :prompt-input-fixed-scale="promptInputFixedScale"
        @close="closeOnboarding"
        @complete="handleOnboardingComplete"
        @mode-select="handleOnboardingModeSelect"
        @prompt-input-fixed-scale-change="savePromptInputFixedScalePreference"
      />

      <!-- AI 灵感助手面板 -->
      <AgentRuntimePanel
        v-if="runtimeEnabled"
        :available="runtimeAvailable"
        :has-history="runtimeHistory"
        :prepare-canvas="prepareAgentCanvas"
        :canvas="canvasStore"
        @canvas-slot="syncAgentSlot"
        @locate="handleAgentLocate"
        ref="aiAssistantRef"
        :visible="showAIAssistant"
        :canvas-context="agentCanvasContext"
        @close="showAIAssistant = false"
        @width-change="aiPanelWidth = $event"
        @start-canvas-pick="startCanvasPick"
        @open-skills="toggleSkillsMarket"
      />
      <AIAssistantPanel
        v-else
        ref="aiAssistantRef"
        :visible="showAIAssistant"
        :canvas-context="agentCanvasContext"
        @close="showAIAssistant = false"
        @width-change="aiPanelWidth = $event"
        @canvas-writeback="handleAIAssistantCanvasWriteback"
        @canvas-task-started="handleAIAssistantCanvasTaskStarted"
        @start-canvas-pick="startCanvasPick"
        @open-skills="toggleSkillsMarket"
      />

      <!-- AI 助手触发按钮 - 苹果风格3D图标 -->
      <button
        class="ai-assistant-trigger"
        :class="{ active: showAIAssistant }"
        :style="showAIAssistant ? { right: (aiPanelWidth + 24) + 'px' } : {}"
        @click="toggleAIAssistantPanel"
        :title="showAIAssistant ? translateUi('uiMessages.mad9062a7437a') : translateUi('uiMessages.md4ea6a7403d1')"
      >
        <div class="trigger-icon">
          <!-- 星光图标 - 灵感/AI -->
          <svg viewBox="0 0 24 24" fill="none">
            <defs>
              <linearGradient id="sparkle-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#a78bfa"/>
                <stop offset="50%" stop-color="#818cf8"/>
                <stop offset="100%" stop-color="#6366f1"/>
              </linearGradient>
            </defs>
            <!-- 主星 -->
            <path
              d="M12 2L13.5 8.5L20 10L13.5 11.5L12 18L10.5 11.5L4 10L10.5 8.5L12 2Z"
              fill="url(#sparkle-gradient)"
            />
            <!-- 小星1 -->
            <path
              d="M19 15L19.75 17.25L22 18L19.75 18.75L19 21L18.25 18.75L16 18L18.25 17.25L19 15Z"
              fill="url(#sparkle-gradient)"
              opacity="0.8"
            />
            <!-- 小星2 -->
            <path
              d="M5 15L5.5 16.5L7 17L5.5 17.5L5 19L4.5 17.5L3 17L4.5 16.5L5 15Z"
              fill="url(#sparkle-gradient)"
              opacity="0.6"
            />
          </svg>
        </div>
        <div class="trigger-glow"></div>
      </button>

    </div>
    
    <!-- 🔧 Toast 通知 -->
    <CanvasToast
      v-if="showToast"
      :message="toastMessage"
      :type="toastType"
      :duration="toastDuration"
      @close="closeToast"
    />

    <!-- 套餐购买弹窗 -->
    <PackageModal
      ref="packageModalRef"
      :visible="showPackageModal"
      @close="closePackageModal"
      @purchase-success="handlePurchaseSuccess"
    />

    <!-- 工单弹窗 -->
    <TicketDrawer :visible="showTicketDrawer" @close="showTicketDrawer = false">
      <!-- 工单列表 -->
      <TicketList
        v-show="ticketView === 'list'"
        ref="ticketListRef"
        @select="handleSelectTicket"
        @create="ticketView = 'create'"
        @close="showTicketDrawer = false"
      />

      <!-- 工单详情 -->
      <TicketDetail
        v-if="selectedTicketId"
        v-show="ticketView === 'detail'"
        :ticket-id="selectedTicketId"
        @back="handleBackToList"
        @updated="handleTicketUpdated"
        @close="showTicketDrawer = false"
      />

      <!-- 创建工单 -->
      <CreateTicketForm
        v-show="ticketView === 'create'"
        @back="ticketView = 'list'"
        @success="handleCreateSuccess"
        @close="showTicketDrawer = false"
      />
    </TicketDrawer>
  </div>
</template>

<style scoped>
.canvas-page {
  --canvas-top-control-height: 34px;
  width: 100%;
  height: 100vh;
  overflow: hidden;
  position: relative;
}

.canvas-page.is-transitioning {
  pointer-events: none;
}

.canvas-bottom-left-controls [data-tooltip] {
  position: relative;
}

.canvas-bottom-left-controls [data-tooltip]::after {
  content: attr(data-tooltip);
  position: absolute;
  bottom: calc(100% + 10px);
  left: 0;
  z-index: 1000;
  box-sizing: border-box;
  width: max-content;
  max-width: 320px;
  padding: 8px 11px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 8px;
  background: rgba(20, 20, 24, 0.96);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
  color: #fff;
  font-size: 18px;
  line-height: 1.4;
  font-weight: 500;
  text-align: left;
  white-space: normal;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
}

.canvas-bottom-left-controls [data-tooltip]:is(:hover, :focus-visible)::after {
  opacity: 1;
  visibility: visible;
}

.canvas-bottom-left-controls .canvas-mode-switch-btn::after,
.canvas-bottom-left-controls .canvas-edge-toggle-btn::after,
.canvas-bottom-left-controls .canvas-grid-snap-btn::after,
.canvas-bottom-left-controls .canvas-zoom-trigger::after {
  left: auto;
  right: 0;
}

.canvas-bottom-left-controls .canvas-zoom-trigger[aria-expanded='true']::after {
  opacity: 0;
  visibility: hidden;
}

/* 纯净模式按控件所在边缘退场，节点和画布保持原位。 */
.canvas-page .mode-switch-wrapper,
.canvas-container > :is(
  .canvas-team-share-banner,
  .tabs-container,
  .canvas-toolbar,
  .canvas-empty-state,
  .canvas-bottom-logo,
  .canvas-bottom-left-controls,
  .canvas-top-right-controls,
  .ai-assistant-trigger,
  .workflow-panel-container,
  .asset-panel-container,
  .history-panel-wrapper
),
.canvas-container :deep(.canvas-workflow-minimap),
.canvas-container :deep(.canvas-minimap-overview) {
  translate: 0 0;
  transition: translate 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease, filter 360ms ease, visibility 0s, right 250ms ease, transform 300ms ease, box-shadow 300ms ease;
}

.canvas-container > .canvas-toolbar.is-asset-panel-open,
.canvas-page.is-clean-canvas .mode-switch-wrapper,
.canvas-page.is-clean-canvas .canvas-container > :is(
  .canvas-team-share-banner,
  .tabs-container,
  .canvas-toolbar,
  .canvas-empty-state,
  .canvas-bottom-logo,
  .canvas-bottom-left-controls,
  .canvas-top-right-controls,
  .ai-assistant-trigger,
  .workflow-panel-container,
  .asset-panel-container,
  .history-panel-wrapper
),
.canvas-page.is-clean-canvas .canvas-container :deep(.canvas-workflow-minimap),
.canvas-page.is-clean-canvas .canvas-container :deep(.canvas-minimap-overview) {
  translate: var(--clean-shift-x, 0px) var(--clean-shift-y, -72px);
  opacity: 0;
  filter: blur(8px);
  visibility: hidden;
  pointer-events: none;
  transition: translate 460ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease, filter 360ms ease, visibility 0s 460ms, right 250ms ease, transform 300ms ease, box-shadow 300ms ease;
}

.canvas-container > .canvas-toolbar,
.canvas-container > .workflow-panel-container,
.canvas-container > .asset-panel-container,
.canvas-container > .history-panel-wrapper {
  --clean-shift-x: -88px;
  --clean-shift-y: 0px;
}

.canvas-container > .canvas-empty-state {
  --clean-shift-y: 0px;
}

.canvas-container > .canvas-top-right-controls {
  --clean-shift-x: 88px;
  --clean-shift-y: 0px;
}

.canvas-container > .canvas-bottom-left-controls,
.canvas-container > .canvas-bottom-logo,
.canvas-container > .ai-assistant-trigger,
.canvas-container :deep(.canvas-workflow-minimap),
.canvas-container :deep(.canvas-minimap-overview) {
  --clean-shift-x: 0px;
  --clean-shift-y: 88px;
}

@media (prefers-reduced-motion: reduce) {
  .canvas-page .mode-switch-wrapper,
  .canvas-container > :is(
    .canvas-team-share-banner,
    .tabs-container,
    .canvas-toolbar,
    .canvas-empty-state,
    .canvas-bottom-logo,
    .canvas-bottom-left-controls,
    .canvas-top-right-controls,
    .ai-assistant-trigger,
    .workflow-panel-container,
    .asset-panel-container,
    .history-panel-wrapper
  ),
  .canvas-container :deep(.canvas-workflow-minimap),
  .canvas-container :deep(.canvas-minimap-overview),
  .canvas-container > .canvas-toolbar.is-asset-panel-open,
  .canvas-page.is-clean-canvas .mode-switch-wrapper,
  .canvas-page.is-clean-canvas .canvas-container > :is(
    .canvas-team-share-banner,
    .tabs-container,
    .canvas-toolbar,
    .canvas-empty-state,
    .canvas-bottom-logo,
    .canvas-bottom-left-controls,
    .canvas-top-right-controls,
    .ai-assistant-trigger,
    .workflow-panel-container,
    .asset-panel-container,
    .history-panel-wrapper
  ),
  .canvas-page.is-clean-canvas .canvas-container :deep(.canvas-workflow-minimap),
  .canvas-page.is-clean-canvas .canvas-container :deep(.canvas-minimap-overview) {
    transition: none;
  }
}

/* 标签容器 - 左上角，在模式切换按钮右侧 */
.tabs-container {
  position: fixed;
  top: 16px;
  left: 70px;
  z-index: 100;
}

.tabs-container :deep(.workflow-tabs) {
  height: var(--canvas-top-control-height);
  padding: 3px 8px;
  box-sizing: border-box;
}

@media (orientation: portrait) and (max-width: 900px) {
  .tabs-container {
    top: 60px;
    left: 16px;
    right: 16px;
    max-width: calc(100vw - 32px);
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .tabs-container::-webkit-scrollbar {
    display: none;
  }
}

@media (max-width: 640px) {
  .tabs-container {
    top: 64px;
    left: 12px;
    right: 12px;
    max-width: calc(100vw - 24px);
  }
}

/* 模式切换按钮容器 */
.mode-switch-wrapper {
  position: fixed;
  top: 16px;
  left: 16px;
  z-index: 1000;
}

.mode-switch-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  position: relative;
  z-index: 2;
}

.mode-switch-icon {
  width: var(--canvas-top-control-height);
  height: var(--canvas-top-control-height);
  background: rgba(30, 30, 30, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--canvas-text-secondary, #cbd5e1);
  transition: all 0.3s ease;
  backdrop-filter: blur(10px);
}

.mode-switch-icon svg {
  width: 20px;
  height: 20px;
}

.mode-switch-btn:hover .mode-switch-icon {
  background: rgba(60, 60, 60, 0.95);
  border-color: rgba(255, 255, 255, 0.25);
  color: var(--canvas-text-primary, #ffffff);
  transform: scale(1.05);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}

/* 模式切换下拉菜单 */
.mode-dropdown {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  min-width: 180px;
  background: var(--canvas-bg-elevated, rgba(30, 30, 30, 0.98));
  border: 1px solid var(--canvas-border, rgba(255, 255, 255, 0.12));
  border-radius: 12px;
  padding: 6px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(20px);
  z-index: 2;
}

.mode-dropdown-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--canvas-text-primary, #f8fafc);
  font-size: 14px;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.mode-dropdown-item:hover {
  background: var(--canvas-bg-hover, rgba(255, 255, 255, 0.1));
  color: var(--canvas-text-primary, #fff);
}

.mode-dropdown-item svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.mode-dropdown-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  z-index: 1;
}

@media (max-width: 640px) {
  .mode-switch-wrapper {
    top: 16px;
    left: 12px;
    z-index: 9200;
  }

  .mode-dropdown {
    min-width: 176px;
    max-width: calc(100vw - 24px);
  }
}

.dropdown-fade-enter-active {
  transition: all 0.15s ease-out;
}
.dropdown-fade-leave-active {
  transition: all 0.1s ease-in;
}
.dropdown-fade-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}
.dropdown-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

/* 转场遮罩 */
.transition-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: radial-gradient(ellipse at center, rgba(20, 20, 20, 0.98) 0%, rgba(0, 0, 0, 0.99) 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}

.transition-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 16px;
}

.transition-spinner {
  width: 48px;
  height: 48px;
  border: 3px solid rgba(255, 255, 255, 0.15);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.page-transition-enter-active {
  animation: transitionIn 0.4s ease-out;
}

.page-transition-leave-active {
  animation: transitionOut 0.3s ease-in;
}

@keyframes transitionIn {
  from {
    opacity: 0;
    transform: scale(1.1);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@keyframes transitionOut {
  from {
    opacity: 1;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(0.95);
  }
}

.canvas-loading-screen {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--canvas-bg-primary);
}

/* 帮助弹窗 - 支持日夜模式 */
.canvas-help-modal {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  padding: 12px;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}

.canvas-help-content {
  background: var(--canvas-bg-secondary);
  border: 1px solid var(--canvas-border-default);
  border-radius: var(--canvas-radius-lg);
  width: min(100%, 1000px);
  font-size: clamp(11px, 1.65dvh, 13px);
  box-shadow: var(--canvas-shadow-lg);
}

.canvas-help-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-bottom: 1px solid var(--canvas-border-default);
}

.canvas-help-header h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--canvas-text-primary);
}

.canvas-help-close {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--canvas-text-tertiary);
  font-size: 20px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.canvas-help-close:hover {
  background: var(--canvas-bg-elevated);
  color: var(--canvas-text-primary);
}

.canvas-help-body {
  padding: 16px 20px;
}

.help-columns {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 24px;
}

.help-column-left,
.help-column-right {
  min-width: 0;
}

.help-section {
  margin-bottom: 20px;
}

.help-section:last-child {
  margin-bottom: 0;
}

.help-section h4 {
  margin: 0 0 8px;
  font-size: 1.08em;
  font-weight: 600;
  color: var(--canvas-text-primary);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.help-mode-badge {
  font-size: 0.75em;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);
  color: var(--canvas-text-secondary);
  border: 1px solid var(--canvas-border-subtle);
}

.help-section ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.help-section li {
  padding: clamp(2px, 0.45dvh, 5px) 0;
  color: var(--canvas-text-secondary);
  line-height: 1.5;
  overflow-wrap: anywhere;
  break-inside: avoid;
  border-bottom: 1px solid var(--canvas-border-subtle);
}

.help-section li:last-child {
  border-bottom: none;
}

.help-section kbd {
  display: inline-block;
  padding: 2px 6px;
  margin-inline-end: 4px;
  font-size: 0.9em;
  line-height: 1.4;
  white-space: nowrap;
  font-family: 'SF Mono', Monaco, Consolas, monospace;
  color: var(--canvas-text-primary);
  background: var(--canvas-bg-elevated);
  border: 1px solid var(--canvas-border-active);
  border-radius: 6px;
  box-shadow: 0 2px 0 var(--canvas-border-subtle);
}

.help-section strong {
  color: var(--canvas-text-primary);
}

/* 较矮的横屏增加快捷键分栏，节点操作仍紧跟鼠标操作。 */
@media (min-width: 700px) and (max-height: 740px) {
  .canvas-help-content {
    width: min(100%, 1280px);
  }

  .help-columns {
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  }

  .help-column-right ul {
    columns: 2;
    column-gap: 24px;
  }
}

@media (max-width: 600px) {
  .canvas-help-modal {
    padding: 8px;
  }

  .canvas-help-content {
    font-size: clamp(9px, 1.65dvh, 12px);
  }

  .canvas-help-header {
    padding: 6px 10px;
  }

  .canvas-help-header h3 {
    font-size: 15px;
  }

  .canvas-help-body {
    padding: 10px;
  }

  .help-columns {
    grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
    gap: 10px;
  }

  .help-section li {
    padding: 2px 0;
    line-height: 1.35;
  }

  .help-section kbd {
    padding: 1px 3px;
    margin-inline-end: 2px;
  }
}

@media (max-height: 600px) and (orientation: landscape) {
  .canvas-help-modal {
    padding: 8px;
  }

  .canvas-help-content {
    width: 100%;
    font-size: clamp(8px, 2.4dvh, 10px);
  }

  .canvas-help-header {
    padding: 4px 12px;
  }

  .canvas-help-header h3 {
    font-size: 15px;
  }

  .canvas-help-body {
    padding: 8px 12px;
  }

  .help-columns {
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    gap: 16px;
  }

  .help-column-right ul {
    columns: 2;
    column-gap: 16px;
  }

  .help-section {
    margin-bottom: 8px;
  }

  .help-section h4 {
    margin-bottom: 4px;
  }

  .help-section li {
    padding: 1px 0;
    line-height: 1.3;
  }

  .help-section kbd {
    padding: 1px 3px;
    margin-inline-end: 2px;
  }
}

/* 小屏仍保留全部说明，优先压缩行间留白。 */
@media (max-width: 380px) and (max-height: 700px),
       (orientation: landscape) and (max-height: 350px) {
  .canvas-help-header {
    padding-block: 2px;
  }

  .canvas-help-body {
    padding-block: 4px;
  }

  .help-section {
    margin-bottom: 4px;
  }

  .help-section li {
    padding: 0;
    line-height: 1.25;
  }

  .help-section kbd {
    padding-block: 0;
  }
}

/* 右上角控制区域 */
.canvas-team-share-banner {
  position: fixed;
  top: 62px;
  left: 50%;
  z-index: 8999;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(680px, calc(100vw - 32px));
  padding: 8px 12px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(39, 48, 64, 0.92);
  border: 1px solid rgba(147, 197, 253, 0.28);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
  transform: translateX(-50%);
  backdrop-filter: blur(14px);
  font-size: 12px;
}

.canvas-team-share-banner button {
  flex: 0 0 auto;
  padding: 4px 9px;
  color: #dbeafe;
  background: rgba(59, 130, 246, 0.2);
  border: 1px solid rgba(147, 197, 253, 0.32);
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
}

.canvas-team-share-banner button:hover {
  background: rgba(59, 130, 246, 0.34);
}

.canvas-top-right-controls {
  position: fixed;
  top: 16px;
  right: 16px;
  z-index: 9000;
  display: flex;
  align-items: center;
  gap: 8px;
  width: var(--canvas-top-control-height);
  height: var(--canvas-top-control-height);
  transition: right 0.25s ease;
}

.canvas-top-right-content {
  position: absolute;
  top: 0;
  right: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  width: max-content;
  max-width: calc(100vw - 100px);
  height: 100%;
  padding-right: 8px;
  box-sizing: content-box;
  opacity: 1;
  visibility: visible;
  transition: opacity 0.2s ease, transform 0.2s ease, visibility 0.2s;
}

@media (min-width: 901px) {
  .canvas-container:has(> .runtime.canvas-panel) .canvas-top-right-content {
    max-width: calc(100vw - 2 * var(--ai-panel-offset) - 138px);
    height: auto;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
}

.canvas-top-right-controls.is-collapsed .canvas-top-right-content {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateX(18px);
}

.canvas-top-collapse-btn {
  flex: 0 0 var(--canvas-top-control-height);
}

.canvas-top-collapse-btn:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .canvas-top-right-content {
    transition: none;
  }
}

.canvas-top-right-controls :deep(.space-trigger),
.canvas-top-right-controls :deep(.canvas-notification-trigger),
.canvas-top-right-controls :deep(.canvas-support-trigger),
.canvas-top-right-controls :deep(.ticket-btn),
.canvas-top-right-controls :deep(.lang-trigger) {
  height: var(--canvas-top-control-height);
  box-sizing: border-box;
  border-radius: 10px;
}

.canvas-top-right-controls :deep(.canvas-notification-trigger),
.canvas-top-right-controls :deep(.canvas-support-trigger),
.canvas-top-right-controls :deep(.ticket-btn) {
  width: var(--canvas-top-control-height);
}

@media (orientation: portrait) and (max-width: 900px) {
  .canvas-top-right-controls {
    left: 16px;
    right: 16px;
    max-width: calc(100vw - 32px);
    justify-content: flex-end;
    gap: 6px;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .canvas-top-right-controls::-webkit-scrollbar {
    display: none;
  }

  .canvas-top-right-controls :deep(.space-label) {
    max-width: 56px;
  }

  .canvas-top-right-controls :deep(.lang-trigger) {
    padding: 8px 10px;
  }

  .canvas-points-display {
    padding: 8px 10px;
  }
}

@media (max-width: 640px) {
  .canvas-top-right-controls {
    left: 68px;
    right: 12px;
    max-width: calc(100vw - 80px);
    justify-content: flex-start;
    z-index: 900;
    padding-bottom: 2px;
    overscroll-behavior-x: contain;
  }

  .canvas-top-right-controls > * {
    flex: 0 0 auto;
  }
}

@media (orientation: portrait) and (max-width: 900px) {
  .canvas-top-right-controls {
    left: auto;
    max-width: none;
    overflow: visible;
  }

  .canvas-top-right-content {
    max-width: calc(100vw - 100px);
    overflow-x: auto;
    scrollbar-width: none;
  }
}

@media (max-width: 640px) {
  .canvas-top-right-controls {
    left: auto;
    right: 12px;
    max-width: none;
    justify-content: flex-end;
    overflow: visible;
    padding-bottom: 0;
  }

  .canvas-top-right-content {
    max-width: calc(100vw - 114px);
    overflow-x: auto;
    scrollbar-width: none;
  }
}

/* 积分显示 */
.canvas-points-display {
  display: flex;
  align-items: center;
  height: var(--canvas-top-control-height);
  box-sizing: border-box;
  gap: 6px;
  padding: 0 14px;
  background: rgba(18, 18, 18, 0.68);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.82);
  font-size: 13px;
  font-weight: 500;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  backdrop-filter: blur(18px) saturate(120%);
  -webkit-backdrop-filter: blur(18px) saturate(120%);
  cursor: default;
  transition: all 0.25s ease;
}

.canvas-points-display:hover {
  background: rgba(28, 28, 28, 0.76);
  border-color: rgba(255, 255, 255, 0.22);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
}

.canvas-points-display .points-icon {
  width: 16px;
  height: 16px;
  color: rgba(255, 255, 255, 0.68);
  flex-shrink: 0;
}

.canvas-points-display .points-value {
  color: rgba(255, 255, 255, 0.9);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* 积分显示 - 白昼模式 */
:root.canvas-theme-light .canvas-points-display {
  background: rgba(255, 255, 255, 0.64);
  border: 1px solid rgba(24, 24, 27, 0.12);
  color: rgba(24, 24, 27, 0.82);
  box-shadow: 0 8px 24px rgba(24, 24, 27, 0.08);
}

:root.canvas-theme-light .canvas-points-display:hover {
  background: rgba(255, 255, 255, 0.78);
  border-color: rgba(24, 24, 27, 0.18);
  box-shadow: 0 10px 28px rgba(24, 24, 27, 0.12);
}

:root.canvas-theme-light .canvas-points-display .points-icon {
  color: rgba(24, 24, 27, 0.62);
}

:root.canvas-theme-light .canvas-points-display .points-value {
  color: rgba(24, 24, 27, 0.9);
}

/* 当 AI 面板打开时，右上角控制区域向左移动 - 通过内联样式动态控制 */

.canvas-help-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  background: rgba(18, 18, 18, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.25s ease;
  backdrop-filter: blur(20px);
}

.canvas-help-btn:hover {
  background: rgba(30, 30, 30, 0.98);
  border-color: rgba(255, 255, 255, 0.2);
  color: rgba(255, 255, 255, 0.95);
  transform: translateY(-1px);
}

.canvas-help-btn .btn-label {
  font-weight: 500;
}

/* 仅图标的按钮样式 */
.canvas-icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--canvas-top-control-height);
  height: var(--canvas-top-control-height);
  box-sizing: border-box;
  padding: 0;
  background: rgba(18, 18, 18, 0.68);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  transition: all 0.25s ease;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  backdrop-filter: blur(18px) saturate(120%);
  -webkit-backdrop-filter: blur(18px) saturate(120%);
}

.canvas-icon-btn:hover {
  background: rgba(28, 28, 28, 0.76);
  border-color: rgba(255, 255, 255, 0.22);
  color: rgba(255, 255, 255, 0.92);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
  transform: translateY(-1px);
}

.canvas-skills-btn {
  position: relative;
  width: auto;
  min-width: 112px;
  height: var(--canvas-top-control-height);
  gap: 8px;
  padding: 0 15px 0 12px;
  overflow: hidden;
  background:
    linear-gradient(135deg, #fff8d6 0%, #f6d77d 28%, #b87a19 54%, #f5c96a 78%, #7b4b0b 100%);
  border-color: rgba(255, 231, 158, 0.58);
  border-radius: 10px;
  color: #2d1a03;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.72),
    inset 0 -1px 0 rgba(74, 42, 0, 0.3),
    0 10px 28px rgba(177, 115, 21, 0.28),
    0 4px 14px rgba(0, 0, 0, 0.22);
}

.canvas-skills-btn::before {
  content: '';
  position: absolute;
  inset: 1px;
  pointer-events: none;
  border-radius: 9px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.48), rgba(255, 255, 255, 0.08) 42%, rgba(60, 33, 0, 0.16));
  mix-blend-mode: screen;
}

.canvas-skills-btn::after {
  content: '';
  position: absolute;
  top: -55%;
  bottom: -55%;
  left: -34%;
  width: 42%;
  pointer-events: none;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.55), transparent);
  transform: rotate(18deg);
  transition: left 0.45s ease;
}

.canvas-skills-btn:hover {
  background:
    linear-gradient(135deg, #fffbe5 0%, #ffe08d 28%, #c98b23 54%, #ffd477 78%, #8a560d 100%);
  border-color: rgba(255, 239, 184, 0.78);
  color: #241301;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.8),
    inset 0 -1px 0 rgba(74, 42, 0, 0.26),
    0 12px 32px rgba(198, 134, 28, 0.36),
    0 8px 22px rgba(0, 0, 0, 0.28);
}

.canvas-skills-btn:hover::after {
  left: 96%;
}

.skills-burst-icon {
  position: relative;
  z-index: 1;
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  color: #7a4b00;
  filter: drop-shadow(0 1px 0 rgba(255, 248, 214, 0.68));
}

.skills-button-label {
  position: relative;
  z-index: 1;
  color: #2d1a03;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0;
  text-shadow: 0 1px 0 rgba(255, 245, 207, 0.56);
}

/* 亮色主题下的按钮样式 */
:root.canvas-theme-light .canvas-icon-btn {
  background: rgba(255, 255, 255, 0.64);
  border: 1px solid rgba(24, 24, 27, 0.12);
  color: rgba(24, 24, 27, 0.72);
  box-shadow: 0 8px 24px rgba(24, 24, 27, 0.08);
}

:root.canvas-theme-light .canvas-icon-btn:hover {
  background: rgba(255, 255, 255, 0.78);
  border-color: rgba(24, 24, 27, 0.18);
  color: rgba(24, 24, 27, 0.92);
  box-shadow: 0 10px 28px rgba(24, 24, 27, 0.12);
}

:root.canvas-theme-light .canvas-skills-btn {
  background:
    linear-gradient(135deg, #fff8d6 0%, #f6d77d 28%, #b87a19 54%, #f5c96a 78%, #7b4b0b 100%);
  border-color: rgba(171, 113, 18, 0.32);
  color: #2d1a03;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.78),
    inset 0 -1px 0 rgba(74, 42, 0, 0.22),
    0 10px 24px rgba(156, 111, 24, 0.18),
    0 6px 18px rgba(24, 24, 27, 0.1);
}

:root.canvas-theme-light .canvas-skills-btn:hover {
  background:
    linear-gradient(135deg, #fffbe5 0%, #ffe08d 28%, #c98b23 54%, #ffd477 78%, #8a560d 100%);
  border-color: rgba(171, 113, 18, 0.46);
  color: #241301;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.82),
    inset 0 -1px 0 rgba(74, 42, 0, 0.22),
    0 12px 28px rgba(156, 111, 24, 0.24),
    0 8px 20px rgba(24, 24, 27, 0.12);
}

/* 主题切换按钮特殊效果 */
.canvas-theme-toggle:hover {
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
}

/* 购物车按钮特殊效果 */
.canvas-cart-btn,
.canvas-cart-btn:hover {
  color: var(--canvas-accent-success);
}

:root.canvas-theme-light .canvas-cart-btn,
:root.canvas-theme-light .canvas-cart-btn:hover {
  color: #b8860b;
}

.canvas-cart-btn:hover {
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.24);
}

:root.canvas-theme-light .canvas-theme-toggle:hover,
:root.canvas-theme-light .canvas-cart-btn:hover {
  box-shadow: 0 10px 28px rgba(24, 24, 27, 0.12);
}

/* 确保语言切换器在画布模式下样式正确 */
.canvas-top-right-controls :deep(.language-switcher) {
  z-index: 9001;
}

.canvas-top-right-controls :deep(.lang-trigger) {
  background: rgba(30, 30, 30, 0.9);
  border-color: rgba(255, 255, 255, 0.15);
  padding: 8px 12px;
}

.canvas-top-right-controls :deep(.lang-trigger:hover) {
  background: rgba(50, 50, 50, 0.95);
  border-color: rgba(255, 255, 255, 0.25);
}

/* AI 助手触发按钮 - 苹果风格3D效果 */
.ai-assistant-trigger {
  position: fixed;
  bottom: 24px;
  right: 24px;
  z-index: 8999;
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: linear-gradient(145deg, #2a2a2e 0%, #1a1a1e 100%);
  border: none;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  /* 3D 阴影效果 */
  box-shadow:
    0 2px 4px rgba(0, 0, 0, 0.3),
    0 8px 16px rgba(0, 0, 0, 0.3),
    0 16px 32px rgba(0, 0, 0, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.1),
    inset 0 -1px 0 rgba(0, 0, 0, 0.2);
  /* 玻璃质感边框 */
  outline: 1px solid rgba(255, 255, 255, 0.08);
  outline-offset: -1px;
}

.ai-assistant-trigger .trigger-icon {
  width: 26px;
  height: 26px;
  position: relative;
  z-index: 2;
  transition: transform 0.3s ease;
}

.ai-assistant-trigger .trigger-icon svg {
  width: 100%;
  height: 100%;
  filter: drop-shadow(0 2px 4px rgba(99, 102, 241, 0.4));
}

.ai-assistant-trigger .trigger-glow {
  position: absolute;
  inset: -2px;
  border-radius: 18px;
  background: radial-gradient(circle at center, rgba(139, 92, 246, 0.3) 0%, transparent 70%);
  opacity: 0;
  transition: opacity 0.3s ease;
  z-index: 1;
}

.ai-assistant-trigger:hover {
  transform: translateY(-3px) scale(1.05);
  box-shadow:
    0 4px 8px rgba(0, 0, 0, 0.3),
    0 12px 24px rgba(0, 0, 0, 0.3),
    0 24px 48px rgba(0, 0, 0, 0.2),
    0 0 40px rgba(139, 92, 246, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.15),
    inset 0 -1px 0 rgba(0, 0, 0, 0.2);
}

.ai-assistant-trigger:hover .trigger-icon {
  transform: scale(1.1);
}

.ai-assistant-trigger:hover .trigger-glow {
  opacity: 1;
}

.ai-assistant-trigger:active {
  transform: translateY(-1px) scale(1.02);
}

.ai-assistant-trigger.active {
  background: linear-gradient(145deg, #3a3a42 0%, #2a2a32 100%);
  box-shadow:
    0 2px 4px rgba(0, 0, 0, 0.3),
    0 8px 16px rgba(0, 0, 0, 0.3),
    0 0 30px rgba(139, 92, 246, 0.25),
    inset 0 1px 0 rgba(255, 255, 255, 0.12),
    inset 0 -1px 0 rgba(0, 0, 0, 0.2);
}

.ai-assistant-trigger.active .trigger-glow {
  opacity: 0.8;
}

/* 当 AI 面板打开时，按钮位置调整避免遮挡 - 通过内联样式动态控制 */

/* 缩放滑块样式 */
.canvas-zoom-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 120px;
  height: 4px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 2px;
  outline: none;
  cursor: pointer;
  transition: all 0.2s ease;
}

.canvas-zoom-slider:hover {
  background: rgba(255, 255, 255, 0.15);
}

/* 滑块按钮 - WebKit浏览器 */
.canvas-zoom-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  background: linear-gradient(145deg, #ffffff 0%, #e0e0e0 100%);
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(0, 0, 0, 0.2);
  transition: all 0.2s ease;
}

.canvas-zoom-slider::-webkit-slider-thumb:hover {
  transform: scale(1.15);
  box-shadow: 0 3px 6px rgba(0, 0, 0, 0.4), 0 0 0 2px rgba(255, 255, 255, 0.2);
}

.canvas-zoom-slider::-webkit-slider-thumb:active {
  transform: scale(1.05);
  background: linear-gradient(145deg, #e0e0e0 0%, #c0c0c0 100%);
}

/* 滑块按钮 - Firefox */
.canvas-zoom-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  background: linear-gradient(145deg, #ffffff 0%, #e0e0e0 100%);
  border: none;
  border-radius: 50%;
  cursor: pointer;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(0, 0, 0, 0.2);
  transition: all 0.2s ease;
}

.canvas-zoom-slider::-moz-range-thumb:hover {
  transform: scale(1.15);
  box-shadow: 0 3px 6px rgba(0, 0, 0, 0.4), 0 0 0 2px rgba(255, 255, 255, 0.2);
}

.canvas-zoom-slider::-moz-range-thumb:active {
  transform: scale(1.05);
  background: linear-gradient(145deg, #e0e0e0 0%, #c0c0c0 100%);
}

/* 滑块轨道 - Firefox */
.canvas-zoom-slider::-moz-range-track {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 2px;
}

/* 百分比值可点击重置 */
.canvas-zoom-value {
  cursor: pointer;
  user-select: none;
  transition: color 0.2s ease;
}

.canvas-zoom-value:hover {
  color: rgba(255, 255, 255, 0.9);
}

/* 缩放按钮禁用状态 */
.canvas-zoom-btn:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}

.canvas-zoom-btn:disabled:hover {
  background: transparent;
  color: var(--canvas-text-secondary, rgba(255, 255, 255, 0.5));
}

/* ========================================
   白昼模式额外样式适配
   ======================================== */

/* 模式切换按钮 - 白昼模式 */
:root.canvas-theme-light .mode-switch-icon {
  background: rgba(255, 255, 255, 0.95);
  border-color: rgba(0, 0, 0, 0.1);
  color: #57534e;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .mode-switch-btn:hover .mode-switch-icon {
  background: #ffffff;
  border-color: rgba(0, 0, 0, 0.15);
  color: #1c1917;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .mode-switch-btn span {
  color: #57534e;
}

/* 右上角控制按钮 - 白昼模式 */
:root.canvas-theme-light .canvas-top-right-controls :deep(.lang-trigger) {
  background: rgba(255, 255, 255, 0.95);
  border-color: rgba(0, 0, 0, 0.1);
  color: #57534e;
}

:root.canvas-theme-light .canvas-top-right-controls :deep(.lang-trigger:hover) {
  background: #ffffff;
  border-color: rgba(0, 0, 0, 0.15);
}

/* AI 助手触发按钮 - 白昼模式 */
:root.canvas-theme-light .ai-assistant-trigger {
  background: linear-gradient(145deg, #ffffff 0%, #f5f5f4 100%);
  box-shadow:
    0 2px 4px rgba(0, 0, 0, 0.08),
    0 8px 16px rgba(0, 0, 0, 0.08),
    0 16px 32px rgba(0, 0, 0, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 1),
    inset 0 -1px 0 rgba(0, 0, 0, 0.05);
  outline-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .ai-assistant-trigger:hover {
  transform: translateY(-3px) scale(1.05);
  box-shadow:
    0 4px 8px rgba(0, 0, 0, 0.1),
    0 12px 24px rgba(0, 0, 0, 0.1),
    0 24px 48px rgba(0, 0, 0, 0.08),
    0 0 40px rgba(139, 92, 246, 0.15),
    inset 0 1px 0 rgba(255, 255, 255, 1),
    inset 0 -1px 0 rgba(0, 0, 0, 0.05);
}

:root.canvas-theme-light .ai-assistant-trigger.active {
  background: linear-gradient(145deg, #f5f5f4 0%, #e7e5e4 100%);
  box-shadow:
    0 2px 4px rgba(0, 0, 0, 0.1),
    0 8px 16px rgba(0, 0, 0, 0.1),
    0 0 30px rgba(139, 92, 246, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.8),
    inset 0 -1px 0 rgba(0, 0, 0, 0.05);
}

:root.canvas-theme-light .ai-assistant-trigger .trigger-icon svg {
  filter: drop-shadow(0 2px 4px rgba(99, 102, 241, 0.3));
}

/* 缩放控制 - 白昼模式 */
:root.canvas-theme-light .canvas-zoom-slider {
  background: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .canvas-zoom-slider:hover {
  background: rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .canvas-zoom-slider::-webkit-slider-thumb {
  background: linear-gradient(145deg, #1c1917 0%, #292524 100%);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .canvas-zoom-slider::-moz-range-thumb {
  background: linear-gradient(145deg, #1c1917 0%, #292524 100%);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .canvas-zoom-slider::-moz-range-track {
  background: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .canvas-zoom-value {
  color: #57534e;
}

:root.canvas-theme-light .canvas-zoom-value:hover {
  color: #1c1917;
}

/* 模式切换下拉菜单 - 白昼模式 */
:root.canvas-theme-light .mode-dropdown {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.1);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .mode-dropdown-item {
  color: var(--canvas-text-primary, #1c1917);
}

:root.canvas-theme-light .mode-dropdown-item:hover {
  background: rgba(0, 0, 0, 0.05);
  color: #1c1917;
}

/* 画布选择模式 */
.canvas-container.pick-mode {
  cursor: crosshair;
}

.canvas-pick-banner {
  position: fixed;
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 9500;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 20px;
  background: rgba(59, 130, 246, 0.95);
  border-radius: 12px;
  box-shadow: 0 4px 24px rgba(59, 130, 246, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.15) inset;
  backdrop-filter: blur(12px);
  color: white;
  font-size: 14px;
  pointer-events: auto;
}

.pick-banner-content {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pick-banner-content svg {
  flex-shrink: 0;
  opacity: 0.9;
}

.pick-banner-cancel {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 12px;
  background: rgba(255, 255, 255, 0.2);
  border: none;
  border-radius: 6px;
  color: white;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s;
}

.pick-banner-cancel:hover {
  background: rgba(255, 255, 255, 0.3);
}

.pick-banner-enter-active,
.pick-banner-leave-active {
  transition: all 0.25s ease;
}

.pick-banner-enter-from,
.pick-banner-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-12px);
}

</style>
