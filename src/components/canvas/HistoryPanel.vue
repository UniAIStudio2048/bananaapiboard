<script setup>
import { t as translateUi } from '@/i18n'

/**
 * HistoryPanel.vue - 历史记录面板
 * 使用真正的虚拟滚动实现，只渲染可视区域的内容
 * 历史记录的保留期限由租户设置
 * 支持放大预览（滚轮缩放、拖拽平移）、下载、删除
 * 支持右键菜单（加入资产、下载、添加到画布、预览、删除）
 * 支持直接拖拽到画布
 * 
 * 性能优化:
 * - 虚拟滚动: 只渲染可视区域内的项目
 * - 数据缓存: 避免重复加载
 * - 并行请求: 图片和视频同时获取
 * - 延迟渲染: 面板动画完成后再渲染列表
 * - 视频缩略图节流: 限制同时提取数量
 */
import { ref, computed, watch, onMounted, onUnmounted, nextTick, shallowRef } from 'vue'
import { useElementSize } from '@vueuse/core'
import { AudioLines, Check, Film, History, Image, LayoutGrid, Maximize2, Minimize2, SquareCheck, X } from '@lucide/vue'
import { getHistory, getHistoryDetail, deleteHistory, getHistoryRetention } from '@/api/canvas/history'
import { saveAsset } from '@/api/canvas/assets'
import { extractVideoFrame } from '@/api/canvas/workflow'
import { getTenantHeaders, getMediaUrl, getApiUrl, getTenantId } from '@/config/tenant'
import { privateCanvasImagePath } from '@/utils/privateCanvasImage'
import PrivateCanvasImage from './PrivateCanvasImage.vue'
import { useI18n } from '@/i18n'
import { useTeamStore } from '@/stores/team'
import { getCachedHistory, cacheHistory, invalidateCache } from '@/utils/historyCache'
import { preloadImages } from '@/utils/imageCache'
import { toSameOriginUrl, getOriginalImageUrl, getVideoPosterUrl } from '@/utils/canvasThumbnail'
import { requestCanvasVideoPoster } from '@/utils/canvasVideoPosterQueue'
import { getCosProxyUrl, isCosCdn, isVideoUrl as isVideoMediaFile } from '@/utils/cloudMediaUrl'
import { getHistoryAspectRatioStyle, normalizeHistoryAspectRatio } from '@/utils/historyAspectRatio'
import { buildHistoryMediaDetails, enrichHistoryMediaDetails } from '@/utils/historyMediaDetails'
import CachedImage from '@/components/CachedImage.vue'
import { canvasVideo as vCanvasVideo } from '@/directives/privateVideo'
import { privateVideoUrl } from '@/directives/canvasVideo'
import HistoryAudioCard from './HistoryAudioCard.vue'
import SpaceSwitcher from './SpaceSwitcher.vue'
import CopyToSpaceDialog from './CopyToSpaceDialog.vue'
import {
  setCanvasSpaceFilterFromGlobal,
  syncGlobalSpaceFromFilter,
  useCanvasSpaceFilter
} from './spaceFilterState'

const { t, currentLanguage } = useI18n()
const isPrivateImage = url => Boolean(privateCanvasImagePath(url, getTenantId()))
const teamStore = useTeamStore()

const props = defineProps({
  visible: Boolean,
  selectionMode: Boolean,
  canDeleteHistory: { type: Boolean, default: true }
})

const emit = defineEmits(['close', 'apply-history', 'select-history'])

// ========== 状态 ==========
const loading = ref(false)
const historyList = shallowRef([]) // 使用 shallowRef 优化大数组
const selectedType = ref('all') // all | image | video | audio
const searchQuery = ref('')
const spaceFilter = useCanvasSpaceFilter(teamStore)
const retentionDays = ref(null)
const retentionHint = computed(() => retentionDays.value === null
  ? ''
  : retentionDays.value === 0 ? translateUi('uiMessages.ma769e6f4d508') : translateUi('uiMessages.m2f01fe7760d7', { value1: (retentionDays.value) }))

watch(() => props.visible, async (visible) => {
  if (!visible) return
  retentionDays.value = null
  try { retentionDays.value = await getHistoryRetention() }
  catch (error) { console.warn('[HistoryPanel] 获取保留期限失败:', error) }
}, { immediate: true })

// 全屏模式
const isFullscreen = ref(false)

// 批量选择模式
const isSelectMode = ref(false)
const selectedItems = ref(new Set())
const pickerItems = ref(new Map())
const pickerCloseRef = ref(null)

function isHistoryPickable(item) {
  return !!item?.url && ['image', 'video', 'audio'].includes(item.type) &&
    (!item.status || ['completed', 'success', 'succeeded'].includes(String(item.status).toLowerCase()))
}

function toggleHistoryPick(item) {
  if (!isHistoryPickable(item)) return
  const key = `${item.type}:${item.id}`
  const next = new Map(pickerItems.value)
  if (next.has(key)) next.delete(key)
  else next.set(key, item)
  pickerItems.value = next
}

function confirmHistorySelection() {
  const items = historyList.value.filter(item =>
    pickerItems.value.has(`${item.type}:${item.id}`) && isHistoryPickable(item)
  )
  if (items.length) emit('select-history', items)
}

watch([() => props.visible, () => props.selectionMode, spaceFilter], () => {
  pickerItems.value = new Map()
  if (props.visible && props.selectionMode) {
    isSelectMode.value = false
    nextTick(() => pickerCloseRef.value?.focus())
  }
})

function handlePickerKeydown(event) {
  if (!props.selectionMode) return
  // 选择弹窗内的快捷键不应触发画布删除、粘贴等操作。
  event.stopPropagation()
  if (event.key === 'Escape') emit('close')
  if (event.key === 'Tab') {
    const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input, [tabindex="0"]')]
      .filter(element => element.getClientRects().length)
    const first = controls[0]
    const last = controls.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }
}

// 滚动容器引用
const scrollContainerRef = ref(null)
const { width: historyListWidth } = useElementSize(scrollContainerRef)
let scrollRAF = null
let pendingScrollTop = 0

// ========== 瀑布流状态 ==========
const scrollTop = ref(0)
const isContentReady = ref(false) // 内容是否准备好渲染（延迟渲染用）

// ========== 渐进式渲染（滚动加载更多）==========
// 一次性渲染所有卡片会触发大量 CDN 缩略图和视频元数据请求，
// 这里改为先渲染一个窗口，滚动接近底部时再追加，避免带宽小的客户长时间等待
const INITIAL_DISPLAY_COUNT = 30
const LOAD_MORE_STEP = 30
const LOAD_MORE_THRESHOLD_PX = 600 // 距底部多少像素触发追加
const displayCount = ref(INITIAL_DISPLAY_COUNT)

// 全屏预览状态
const showPreview = ref(false)
const previewItem = ref(null)
const previewVideoRef = ref(null)

// 音频可视化状态
const audioRef = ref(null)
const audioVisualizerRef = ref(null)
let audioContext = null
let analyser = null
let audioSource = null
let animationId = null
let particles = []
let audioSourceConnected = false // 标记音频源是否已连接

// 预览图片缩放和平移状态
const previewScale = ref(1)
const previewTranslate = ref({ x: 0, y: 0 })
const isDragging = ref(false)
const dragStart = ref({ x: 0, y: 0 })
const lastTranslate = ref({ x: 0, y: 0 })

// 视频缩略图缓存
const videoThumbnails = ref({})
const videoAspectRatios = ref({}) // 视频宽高比缓存
const videoThumbnailQueue = ref([]) // 待处理队列
const processingThumbnails = ref(0) // 正在处理的数量
const MAX_CONCURRENT_THUMBNAILS = 2 // 视频截帧很重，限制并发数
const videoPosterLoadErrors = ref({})
const serverVideoThumbnailPending = ref({})
const serverVideoThumbnailFailed = ref({})
let serverVideoThumbnailController = new AbortController()

// 图片加载失败的记录
const imageLoadErrors = ref({})
// 缩略图加载失败，需要回退到原图的记录
const thumbnailFallback = ref({})

// 删除确认弹窗状态
const showDeleteConfirm = ref(false)
const deleteTarget = ref(null)

// 右键菜单状态
const showContextMenu = ref(false)
const contextMenuPosition = ref({ x: 0, y: 0 })
const contextMenuItem = ref(null)

// 数据缓存标记
const dataCached = ref(false)
const lastLoadTime = ref(0)
const CACHE_DURATION = 5 * 60 * 1000 // 缓存有效期 5 分钟

// 团队空间实时同步
const TEAM_SYNC_INTERVAL = 30000 // 团队空间同步间隔 30 秒
let teamSyncTimer = null
const lastSyncId = ref(null) // 记录最新一条记录的ID，用于检测新数据
let historyRevision = 0

function updateContainerHeight() {
  // 旧虚拟滚动实现遗留的尺寸同步入口，当前瀑布流布局不需要额外计算
}

// 通用自动刷新（面板打开时，定期检测新数据）
const AUTO_REFRESH_INTERVAL = 30000 // 30 秒检测一次（避免频繁刷新导致图片跳闪）
let autoRefreshTimer = null

// 保存中状态
const savingAsset = ref(false)

// 复制到空间状态
const showCopyDialog = ref(false)
const copyItems = ref([])
const batchCopying = ref(false)

const fileTypeIcons = { all: LayoutGrid, image: Image, video: Film, audio: AudioLines }

// 文件类型
const fileTypes = [
  { key: 'all', labelKey: 'common.all', icon: '◈' },
  { key: 'image', labelKey: 'canvas.nodes.image', icon: '◫' },
  { key: 'video', labelKey: 'canvas.nodes.video', icon: '▷' },
  { key: 'audio', labelKey: 'canvas.nodes.audio', icon: '♪' }
]

// 筛选后的历史记录（全部）
const filteredHistory = computed(() => {
  let result = historyList.value

  // 按类型筛选
  if (selectedType.value !== 'all') {
    result = result.filter(h => h.type === selectedType.value)
  }

  // 搜索
  if (searchQuery.value.trim()) {
    const query = searchQuery.value.toLowerCase()
    result = result.filter(h => 
      h.name?.toLowerCase().includes(query) ||
      h.prompt?.toLowerCase().includes(query) ||
      h.model?.toLowerCase().includes(query) ||
      getHistoryModelDisplayName(h).toLowerCase().includes(query)
    )
  }

  return result
})

// 当前实际渲染的历史记录（受 displayCount 限制，滚动到底部时追加）
const displayedHistory = computed(() => {
  return filteredHistory.value.slice(0, displayCount.value)
})

// 是否还有未渲染的历史项目
const hasMoreToRender = computed(() => {
  return displayCount.value < filteredHistory.value.length
})

// ========== 瀑布流计算 ==========
// 两种入口共用实际容器宽度，避免选择弹窗沿用侧栏两列后放大缩略图。
const columnCount = computed(() => Math.min(6, Math.max(1, Math.floor(historyListWidth.value / 220))))

// 动态生成列数据（按估算高度自动分配到最短列）
const columnItems = computed(() => {
  const cols = columnCount.value
  const columns = Array.from({ length: cols }, () => ({ items: [], weight: 0 }))

  displayedHistory.value.forEach(item => {
    let targetColumn = columns[0]
    for (const column of columns) {
      if (column.weight < targetColumn.weight) targetColumn = column
    }
    targetColumn.items.push(item)
    targetColumn.weight += estimateItemWeight(item)
  })

  return columns.map(column => column.items)
})

// 按类型分组的统计
const historyStats = computed(() => {
  const stats = { all: 0, image: 0, video: 0, audio: 0 }
  historyList.value.forEach(h => {
    stats.all++
    if (stats[h.type] !== undefined) {
      stats[h.type]++
    }
  })
  return stats
})

// ========== 方法 ==========

// 处理滚动事件（节流）
function handleScroll(e) {
  const target = e.target
  scrollTop.value = target.scrollTop
  maybeLoadMore(target)
}

// 接近底部时追加渲染下一批卡片
function maybeLoadMore(target) {
  if (!target) return
  if (!hasMoreToRender.value) return
  const distanceToBottom = target.scrollHeight - target.scrollTop - target.clientHeight
  if (distanceToBottom < LOAD_MORE_THRESHOLD_PX) {
    displayCount.value = Math.min(
      displayCount.value + LOAD_MORE_STEP,
      filteredHistory.value.length
    )
  }
}

// 数据变化后，如果列表不够撑满容器，自动追加直到出现滚动条
// （否则用户没机会触发滚动事件）
function ensureScrollableOrLoadAll() {
  const target = scrollContainerRef.value
  if (!target) return
  if (!hasMoreToRender.value) return
  // 内容高度 <= 容器高度 + 阈值，说明还没有可滚动空间，直接追加一批
  if (target.scrollHeight <= target.clientHeight + LOAD_MORE_THRESHOLD_PX) {
    displayCount.value = Math.min(
      displayCount.value + LOAD_MORE_STEP,
      filteredHistory.value.length
    )
  }
}

function syncScrollPosition(nextTop = scrollTop.value) {
  if (!scrollContainerRef.value) return
  const normalizedTop = Math.max(0, nextTop)
  scrollTop.value = normalizedTop
  scrollContainerRef.value.scrollTop = normalizedTop
}

// 加载历史记录（带 IndexedDB 持久化缓存 + 内存缓存）
async function loadHistory(forceRefresh = false) {
  const now = Date.now()
  
  // 获取空间筛选参数
  const spaceParams = teamStore.getSpaceParams(spaceFilter.value)
  const { spaceType, teamId } = spaceParams
  
  // 1. 内存缓存检查（最快）
  if (!forceRefresh && dataCached.value && (now - lastLoadTime.value < CACHE_DURATION)) {
    console.log('[HistoryPanel] 使用内存缓存')
    return
  }
  
  // 2. IndexedDB 缓存检查 + stale-while-revalidate
  // 先展示缓存数据（快速响应），然后后台刷新确保数据最新
  if (!forceRefresh) {
    try {
      const cachedData = await getCachedHistory('all', spaceType, teamId)
      if (Array.isArray(cachedData) && cachedData.length > 0) {
        historyList.value = cachedData
        dataCached.value = true
        lastLoadTime.value = now
        console.log('[HistoryPanel] 🎯 使用 IndexedDB 缓存:', cachedData.length, '条，后台刷新中...')
        // 后台静默刷新，不显示 loading
        _refreshHistoryInBackground(spaceParams, spaceType, teamId)
        return
      } else if (Array.isArray(cachedData) && cachedData.length === 0) {
        console.log('[HistoryPanel] IndexedDB 缓存为空，回源刷新')
      }
    } catch (e) {
      console.warn('[HistoryPanel] IndexedDB 读取失败:', e)
    }
  }
  
  // 3. 从服务器加载（无缓存或强制刷新）
  loading.value = true
  try {
    const freshData = await _fetchFromServer(spaceParams, spaceType, teamId, {
      noCache: forceRefresh,
      maxPages: 1,
      cacheResult: false
    })
    if (!freshData) return
    // 精确比较，避免数据相同时替换数组引用导致图片跳闪
    if (!_isHistoryEqual(freshData, historyList.value)) {
      historyList.value = freshData
    }
    dataCached.value = true
    lastLoadTime.value = Date.now()
    _refreshHistoryInBackground(spaceParams, spaceType, teamId, { noCache: forceRefresh })
  } catch (error) {
    console.error('[HistoryPanel] 加载历史记录失败:', error)
  } finally {
    loading.value = false
  }
}

// 从服务器获取历史数据并缓存
async function _fetchFromServer(spaceParams, spaceType, teamId, options = {}) {
  const normalizedOptions = typeof options === 'boolean' ? { noCache: options } : (options || {})
  const requestRevision = historyRevision
  const {
    noCache = false,
    maxPages,
    cacheResult = true
  } = normalizedOptions
  const query = {
    ...spaceParams,
    ...(noCache ? { noCache: true } : {}),
    ...(maxPages ? { maxPages } : {})
  }
  const result = await getHistory(query)
  if (requestRevision !== historyRevision) return null
  const freshData = result.history || []
  console.log('[HistoryPanel] 从服务器加载:', freshData.length, '条')
  
  if (cacheResult) {
    cacheHistory('all', spaceType, teamId, freshData).catch(() => {})
  }
  
  const preloadUrls = freshData
    .filter(item => item.type === 'image' && item.url && !isPrivateImage(item.url))
    .slice(0, 8)
    .map(item => item.url)
  if (preloadUrls.length > 0) {
    preloadImages(preloadUrls, 3).catch(() => {})
  }
  return freshData
}

// 比较两个历史列表是否实质相同（避免不必要的数组替换导致图片跳闪）
function _isHistoryEqual(a, b) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id) return false
    if (a[i].url !== b[i].url) return false
    if (a[i].thumbnail_url !== b[i].thumbnail_url) return false
    if (a[i].status !== b[i].status) return false
  }
  return true
}

function _isHistoryPrefixEqual(freshPrefix, currentList) {
  if (freshPrefix.length === 0 && currentList.length === 0) return true
  if (freshPrefix.length === 0 || currentList.length === 0) return false
  return _isHistoryEqual(freshPrefix, currentList.slice(0, freshPrefix.length))
}

function getHistoryCardAspectStyle(item) {
  if (item.type === 'audio') return { aspectRatio: 'auto' }
  const fallback = item.type === 'video' ? '16 / 9' : item.type === 'audio' ? '1 / 1' : '1 / 1'
  const raw = item.aspect_ratio || item.aspectRatio || (item.type === 'video' ? videoAspectRatios.value[item.id] : null)
  return { aspectRatio: normalizeHistoryAspectRatio(raw, fallback) }
}

function estimateItemWeight(item) {
  if (item.type === 'audio') return 0.85
  const raw = item.aspect_ratio || item.aspectRatio || (item.type === 'video' ? videoAspectRatios.value[item.id] : null)
  const ratioText = normalizeHistoryAspectRatio(raw, item.type === 'video' ? '16 / 9' : '1 / 1')
  const parsed = ratioText.includes('/') ? ratioText.split('/').map(part => Number.parseFloat(part.trim())) : [Number.parseFloat(ratioText), 1]
  const width = Number.isFinite(parsed[0]) && parsed[0] > 0 ? parsed[0] : 1
  const height = Number.isFinite(parsed[1]) && parsed[1] > 0 ? parsed[1] : 1
  return height / width
}

// 后台静默刷新：不阻塞 UI，刷新完毕后对比更新
async function _refreshHistoryInBackground(spaceParams, spaceType, teamId, options = {}) {
  try {
    const freshData = await _fetchFromServer(spaceParams, spaceType, teamId, options)
    if (!freshData) return
    if (!_isHistoryEqual(freshData, historyList.value)) {
      historyList.value = freshData
      dataCached.value = true
      lastLoadTime.value = Date.now()
      console.log('[HistoryPanel] 后台刷新完成，数据已更新:', freshData.length, '条')
    } else {
      // 数据相同，只更新时间戳，不替换数组引用
      lastLoadTime.value = Date.now()
    }
  } catch (e) {
    // 后台刷新失败不影响已展示的缓存数据
  }
}

async function refreshOpenHistorySilently(options = {}) {
  const spaceParams = teamStore.getSpaceParams(spaceFilter.value)
  const { spaceType, teamId } = spaceParams
  await _refreshHistoryInBackground(spaceParams, spaceType, teamId, { noCache: true, ...options })
}

/**
 * 团队空间实时同步 - 检查是否有新数据
 * 获取全量数据后精确比较，避免 limit:1 过滤不一致导致误判
 */
async function checkTeamSync() {
  // 仅在团队空间且面板可见时同步
  if (!teamStore.isInTeamSpace.value || !props.visible) return

  // 仅在筛选团队空间时同步
  if (!spaceFilter.value.startsWith('team-')) return

  try {
    const spaceParams = teamStore.getSpaceParams(spaceFilter.value)
    const { spaceType, teamId } = spaceParams
    const result = await getHistory({ ...spaceParams, noCache: true, maxPages: 1 })
    const freshData = result.history || []

    if (!_isHistoryPrefixEqual(freshData, historyList.value)) {
      console.log('[HistoryPanel] 团队空间检测到新数据，更新列表')
      dataCached.value = false
      await refreshOpenHistorySilently()
    }
  } catch (error) {
    console.error('[HistoryPanel] 团队同步检查失败:', error)
  }
}

/**
 * 启动团队空间实时同步
 */
function startTeamSync() {
  stopTeamSync()
  if (teamStore.isInTeamSpace.value && props.visible) {
    // 记录当前最新ID
    if (historyList.value.length > 0) {
      lastSyncId.value = historyList.value[0].id
    }
    teamSyncTimer = setInterval(checkTeamSync, TEAM_SYNC_INTERVAL)
    console.log('[HistoryPanel] 启动团队空间实时同步')
  }
}

/**
 * 停止团队空间实时同步
 */
function stopTeamSync() {
  if (teamSyncTimer) {
    clearInterval(teamSyncTimer)
    teamSyncTimer = null
    console.log('[HistoryPanel] 停止团队空间实时同步')
  }
}

/**
 * 通用自动刷新 - 面板打开时定期检测新数据
 * 获取全量数据后与当前列表做 ID 级别精确比较，
 * 只在真正有变化时才替换数组引用（避免图片跳闪）
 */
function startAutoRefresh() {
  stopAutoRefresh()
  if (!props.visible) return

  autoRefreshTimer = setInterval(async () => {
    if (!props.visible) return
    try {
      const spaceParams = teamStore.getSpaceParams(spaceFilter.value)
      const { spaceType, teamId } = spaceParams
      const result = await getHistory({ ...spaceParams, noCache: true, maxPages: 1 })
      const freshData = result.history || []

      if (!_isHistoryPrefixEqual(freshData, historyList.value)) {
        console.log('[HistoryPanel] 检测到新数据，更新列表')
        dataCached.value = false
        await refreshOpenHistorySilently()
      }
    } catch (e) {
      // 静默失败
    }
  }, AUTO_REFRESH_INTERVAL)
}

function stopAutoRefresh() {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer)
    autoRefreshTimer = null
  }
}

async function handleSpaceChange(newSpace) {
  await syncGlobalSpaceFromFilter(teamStore, newSpace)
}

function refreshForSpaceChange(newSpace) {
  dataCached.value = false
  if (props.visible) {
    loadHistory(true)
  }

  if (newSpace.startsWith('team-')) {
    startTeamSync()
  } else {
    stopTeamSync()
  }
}

// 监听团队空间状态变化，控制同步
watch(() => teamStore.isInTeamSpace.value, (isTeam) => {
  if (isTeam && props.visible && spaceFilter.value.startsWith('team-')) {
    startTeamSync()
  } else {
    stopTeamSync()
  }
})

watch(spaceFilter, (newSpace) => {
  refreshForSpaceChange(newSpace)
})

// 任何会改变 filteredHistory 内容范围的因素变化时，重置渲染窗口到初始大小
watch([selectedType, searchQuery, spaceFilter], () => {
  displayCount.value = INITIAL_DISPLAY_COUNT
  syncScrollPosition(0)
})

// 数据/筛选变化后，如果当前内容撑不满容器，自动补足一批，保证用户能继续滚动
watch(
  [() => filteredHistory.value.length, displayCount, isContentReady],
  () => {
    nextTick(() => ensureScrollableOrLoadAll())
  }
)

watch([() => teamStore.globalSpaceType.value, () => teamStore.globalTeamId.value], () => {
  setCanvasSpaceFilterFromGlobal(teamStore)
})

function isVideoMediaUrl(url) {
  const lower = (url || '').split('?')[0].toLowerCase()
  return lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.mov') ||
         lower.includes('/videos/') || lower.includes('/video-files/') ||
         lower.includes('/character-videos/')
}

function getQiniuThumbnailUrl(url, width = 400) {
  if (!url || typeof url !== 'string') return url
  const lower = url.toLowerCase()
  
  if (url.includes('imageView2') || url.includes('imageMogr2')) {
    return url
  }
  
  // COS 代理 URL → imageMogr2 缩略图（跳过视频）
  if (url.includes('/api/cos-proxy/')) {
    const lower = url.split('?')[0].toLowerCase()
    const isVideo = lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.mov') ||
                    lower.includes('/videos/') || lower.includes('/video-files/') || lower.includes('/character-videos/')
    if (!isVideo) {
      const separator = url.includes('?') ? '|' : '?'
      return `${url}${separator}imageMogr2/thumbnail/${width}x/format/webp`
    }
  }

  if ((lower.includes('filescos.nananobanana.cn') ||
       (lower.includes('.cos.') && lower.includes('.myqcloud.com')) ||
       lower.includes('.tencentcos.cn')) && !isVideoMediaUrl(url)) {
    const separator = url.includes('?') ? '|' : '?'
    return `${url}${separator}imageMogr2/thumbnail/${width}x/format/webp`
  }
  
  if (url.includes('files.nananobanana.cn') ||  
      url.includes('qiniucdn.com') || 
      url.includes('clouddn.com') || 
      url.includes('qnssl.com') ||
      url.includes('qbox.me')) {
    const separator = url.includes('?') ? '|' : '?'
    return `${url}${separator}imageView2/2/w/${width}/format/webp`
  }
  
  return url
}

// 获取预览内容（仅用于列表缩略图显示，下载和全屏预览使用原图）
function getPreviewContent(item) {
  switch (item.type) {
    case 'image':
      // 如果缩略图加载失败过，直接使用原图（不使用thumbnail_url）
      if (thumbnailFallback.value[item.id]) {
        return item.url
      }
      // 优先使用thumbnail_url，如果没有则使用url生成缩略图
      const imageUrl = item.thumbnail_url || item.url
      if (!imageUrl) return null
      // 列表使用小缩略图(400px宽)，加快加载速度
      return getQiniuThumbnailUrl(imageUrl, 400)
    case 'video':
      return item.thumbnail_url || item.url
    case 'audio':
      // 音频使用封面图片作为缩略图
      return item.thumbnail_url || null
    default:
      return null
  }
}

// 格式化时间
function formatDate(date) {
  if (!date) return '-'
  const d = new Date(date)
  const now = new Date()
  const diff = now - d
  
  if (diff < 60000) return t('time.justNow')
  if (diff < 3600000) return t('time.minutesAgo', { '0': Math.floor(diff / 60000) })
  if (diff < 86400000) return t('time.hoursAgo', { '0': Math.floor(diff / 3600000) })
  if (diff < 604800000) return t('time.daysAgo', { '0': Math.floor(diff / 86400000) })
  
  return d.toLocaleDateString()
}

// 格式化尺寸/分辨率
function formatSize(item) {
  if (item.size) return item.size
  if (item.aspect_ratio) return item.aspect_ratio
  return ''
}

function getHistoryModelDisplayName(item) {
  return item?.model_display_name || item?.modelDisplayName || ''
}

function getHistoryPreviewDetails(item) {
  return buildHistoryMediaDetails(item, {
    modelName: getHistoryModelDisplayName(item) || item?.model
  })
}

async function copyHistoryPrompt(e, item) {
  if (e) e.stopPropagation()
  const prompt = item?.prompt || ''
  if (!prompt) return

  try {
    await navigator.clipboard.writeText(prompt)
    showToast(translateUi('uiMessages.m07ccffa34aa4'), 'success')
  } catch (error) {
    console.error('[HistoryPanel] 复制提示词失败:', error)
    showToast(translateUi('uiMessages.m97f4308501ff'), 'error')
  }
}

// 删除历史记录 - 打开确认弹窗
function handleDelete(e, item) {
  if (e) e.stopPropagation()
  closeContextMenu()
  deleteTarget.value = item
  showDeleteConfirm.value = true
}

// 取消删除
function cancelDelete() {
  showDeleteConfirm.value = false
  deleteTarget.value = null
}

// 确认删除
async function confirmDelete() {
  if (!deleteTarget.value) return
  
  const item = deleteTarget.value
  showDeleteConfirm.value = false
  
  try {
    historyRevision += 1
    await deleteHistory(item.id, item.type)
    historyList.value = historyList.value.filter(h => h.id !== item.id)
    
    // 🔥 使 IndexedDB 缓存失效
    await invalidateCache(item.type)
    dataCached.value = false
    lastLoadTime.value = 0
    
    // 如果在预览模式下删除了当前预览的项，关闭预览
    if (previewItem.value && previewItem.value.id === item.id) {
      closePreview()
    }
    
    deleteTarget.value = null
  } catch (error) {
    console.error('[HistoryPanel] 删除历史记录失败:', error)
    deleteTarget.value = null
  }
}

// 获取正确的文件扩展名
function getFileExtension(type, url) {
  // 优先从URL中提取扩展名
  if (url) {
    const urlPath = url.split('?')[0] // 去掉查询参数
    const match = urlPath.match(/\.([a-zA-Z0-9]+)$/)
    if (match) {
      if (type === 'video' && match[1].toLowerCase() === 'bin') return '.mp4'
      return '.' + match[1].toLowerCase()
    }
  }
  // 根据类型返回默认扩展名
  switch (type) {
    case 'video': return '.mp4'
    case 'image': return '.png'
    case 'audio': return '.mp3'
    default: return ''
  }
}

async function handleDownload(item) {
  if (!item.url) return
  closeContextMenu()
  
  // 获取原始图片 URL（去除缩略图参数），确保下载原图
  const downloadUrl = getOriginalImageUrl(item.url)
  
  // 确保文件名有正确的扩展名
  const ext = getFileExtension(item.type, downloadUrl)
  let filename = item.name || `${item.type}_${item.id}`
  if (!filename.match(/\.[a-zA-Z0-9]+$/)) {
    filename += ext
  }
  
  console.log('[HistoryPanel] 开始下载:', { url: downloadUrl.substring(0, 60), filename })
  
  try {
    const { downloadCanvasImageFile } = await import('@/api/ownedImageDownload')
    await downloadCanvasImageFile(downloadUrl, filename)
    console.log('[HistoryPanel] 已开始下载:', filename)
  } catch (error) {
    console.error('[HistoryPanel] 下载失败:', error)
  }
}

// ========== 全屏模式 ==========
function toggleFullscreen() {
  isFullscreen.value = !isFullscreen.value
  nextTick(() => {
    syncScrollPosition(scrollTop.value)
  })
}

// ========== 批量选择模式 ==========
function toggleSelectMode() {
  isSelectMode.value = !isSelectMode.value
  if (!isSelectMode.value) {
    // 退出选择模式时清空选中
    selectedItems.value.clear()
  }
}

// 切换选中状态
function toggleSelectItem(item, event) {
  if (event) {
    event.stopPropagation()
  }
  const newSet = new Set(selectedItems.value)
  if (newSet.has(item.id)) {
    newSet.delete(item.id)
  } else {
    newSet.add(item.id)
  }
  selectedItems.value = newSet
}

// 全选/取消全选
function toggleSelectAll() {
  const filtered = filteredHistory.value
  if (selectedItems.value.size === filtered.length) {
    // 已全选，取消全选
    selectedItems.value = new Set()
  } else {
    // 全选
    selectedItems.value = new Set(filtered.map(item => item.id))
  }
}

// 检查是否选中
function isItemSelected(item) {
  return selectedItems.value.has(item.id)
}

// 批量下载进度状态
const batchDownloading = ref(false)
const batchDownloadProgress = ref({ current: 0, total: 0 })

// 批量下载
async function handleBatchDownload() {
  const selectedList = filteredHistory.value.filter(item => selectedItems.value.has(item.id))
  if (selectedList.length === 0) return
  
  batchDownloading.value = true
  batchDownloadProgress.value = { current: 0, total: selectedList.length }
  
  console.log('[HistoryPanel] 开始批量下载:', selectedList.length, '个文件')
  
  // 逐个下载（避免并发太高）
  for (let i = 0; i < selectedList.length; i++) {
    const item = selectedList[i]
    batchDownloadProgress.value.current = i + 1
    
    try {
      await handleDownload(item)
      // 每个文件下载之间添加延迟，避免浏览器阻止
      await new Promise(resolve => setTimeout(resolve, 500))
    } catch (error) {
      console.error('[HistoryPanel] 批量下载单个文件失败:', item.id, error)
    }
  }
  
  batchDownloading.value = false
  console.log('[HistoryPanel] 批量下载完成')
  
  // 下载完成后退出选择模式
  isSelectMode.value = false
  selectedItems.value = new Set()
}

// 点击历史记录 - 打开全屏预览
function handleHistoryClick(item) {
  previewItem.value = item
  showPreview.value = true
  // 私有图由预览组件鉴权加载，避免元数据探测再发送匿名 HEAD 和图片请求。
  enrichHistoryMediaDetails(item, { resolveUrl: url => isPrivateImage(url) ? '' : getMediaUrl(url) }).then(details => {
    if (previewItem.value?.id === details.id) {
      previewItem.value = details
    }
  })
  // 重置缩放和平移状态
  previewScale.value = 1
  previewTranslate.value = { x: 0, y: 0 }
}

const previewableHistoryItems = computed(() => {
  return filteredHistory.value.filter(item => item?.url && ['image', 'video', 'audio'].includes(item.type))
})

const currentPreviewIndex = computed(() => {
  if (!previewItem.value) return -1
  return previewableHistoryItems.value.findIndex(item => item.id === previewItem.value.id)
})

const canPreviewPrevious = computed(() => currentPreviewIndex.value > 0)
const canPreviewNext = computed(() => {
  return currentPreviewIndex.value >= 0 && currentPreviewIndex.value < previewableHistoryItems.value.length - 1
})

function switchHistoryPreview(offset) {
  const nextIndex = currentPreviewIndex.value + offset
  const nextItem = previewableHistoryItems.value[nextIndex]
  if (!nextItem) return
  handleHistoryClick(nextItem)
}

// 关闭全屏预览
function closePreview() {
  // 释放视频资源，避免后台继续缓冲
  if (previewVideoRef.value) {
    previewVideoRef.value.pause()
    previewVideoRef.value.removeAttribute('src')
    previewVideoRef.value.load()
  }
  showPreview.value = false
  previewItem.value = null
  previewScale.value = 1
  previewTranslate.value = { x: 0, y: 0 }
  // 完全销毁音频可视化（因为下次打开的是新的 audio 元素）
  destroyAudioVisualizer()
}

// ========== 音频可视化 ==========

// 粒子类
class Particle {
  constructor(x, y, canvas) {
    this.x = x
    this.y = y
    this.canvas = canvas
    this.baseY = y
    this.vx = (Math.random() - 0.5) * 2
    this.vy = (Math.random() - 0.5) * 2
    this.radius = Math.random() * 3 + 1
    this.baseRadius = this.radius
    this.life = 1
    this.decay = Math.random() * 0.01 + 0.005
    // 蓝色系渐变
    this.hue = 200 + Math.random() * 40 // 200-240 蓝色范围
    this.saturation = 80 + Math.random() * 20
    this.lightness = 50 + Math.random() * 20
  }

  update(intensity) {
    // 根据音频强度影响运动
    const boost = intensity * 3
    this.x += this.vx * (1 + boost)
    this.y += this.vy * (1 + boost) + Math.sin(Date.now() * 0.003 + this.x * 0.01) * intensity * 2
    
    // 脉冲效果
    this.radius = this.baseRadius * (1 + intensity * 2)
    
    // 边界反弹
    if (this.x < 0 || this.x > this.canvas.width) this.vx *= -1
    if (this.y < 0 || this.y > this.canvas.height) this.vy *= -1
    
    this.life -= this.decay * (1 - intensity * 0.5)
    return this.life > 0
  }

  draw(ctx, intensity) {
    const alpha = this.life * (0.6 + intensity * 0.4)
    const glow = intensity * 15
    
    // 发光效果
    ctx.shadowBlur = glow + 10
    ctx.shadowColor = `hsla(${this.hue}, ${this.saturation}%, ${this.lightness}%, ${alpha})`
    
    ctx.beginPath()
    ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2)
    ctx.fillStyle = `hsla(${this.hue}, ${this.saturation}%, ${this.lightness}%, ${alpha})`
    ctx.fill()
    
    ctx.shadowBlur = 0
  }
}

// 初始化音频可视化
function initAudioVisualizer() {
  if (!audioRef.value || !audioVisualizerRef.value) return
  
  const canvas = audioVisualizerRef.value
  const ctx = canvas.getContext('2d')
  
  // 设置 canvas 大小
  const rect = canvas.parentElement.getBoundingClientRect()
  canvas.width = rect.width || 400
  canvas.height = rect.height || 300
  
  try {
    // 如果已有 audioContext 且状态正常，复用它
    if (!audioContext || audioContext.state === 'closed') {
      audioContext = new (window.AudioContext || window.webkitAudioContext)()
      audioSourceConnected = false
    }
    
    // 恢复暂停的音频上下文
    if (audioContext.state === 'suspended') {
      audioContext.resume()
    }
    
    // 创建分析器
    if (!analyser) {
      analyser = audioContext.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.8
    }
    
    // 连接音频源（每个 audio 元素只能连接一次）
    if (!audioSourceConnected && audioRef.value) {
      try {
        audioSource = audioContext.createMediaElementSource(audioRef.value)
        audioSource.connect(analyser)
        analyser.connect(audioContext.destination)
        audioSourceConnected = true
      } catch (e) {
        // 如果音频源已经连接过，忽略错误
        console.warn('[AudioVisualizer] 音频源连接:', e.message)
        audioSourceConnected = true
      }
    }
    
    // 初始化粒子
    particles = []
    for (let i = 0; i < 80; i++) {
      particles.push(new Particle(
        Math.random() * canvas.width,
        Math.random() * canvas.height,
        canvas
      ))
    }
    
    // 开始动画
    animateVisualizer(ctx, canvas)
  } catch (e) {
    console.error('[AudioVisualizer] 初始化失败:', e)
  }
}

// 动画循环
function animateVisualizer(ctx, canvas) {
  if (!analyser) return
  
  const bufferLength = analyser.frequencyBinCount
  const dataArray = new Uint8Array(bufferLength)
  
  function draw() {
    animationId = requestAnimationFrame(draw)
    
    analyser.getByteFrequencyData(dataArray)
    
    // 计算平均音频强度
    let sum = 0
    for (let i = 0; i < bufferLength; i++) {
      sum += dataArray[i]
    }
    const average = sum / bufferLength / 255
    
    // 低频、中频、高频分析
    const bass = dataArray.slice(0, bufferLength / 4).reduce((a, b) => a + b, 0) / (bufferLength / 4) / 255
    const mid = dataArray.slice(bufferLength / 4, bufferLength / 2).reduce((a, b) => a + b, 0) / (bufferLength / 4) / 255
    const treble = dataArray.slice(bufferLength / 2).reduce((a, b) => a + b, 0) / (bufferLength / 2) / 255
    
    // 清除画布（带拖尾效果）
    ctx.fillStyle = 'rgba(0, 0, 0, 0.15)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    
    // 在低音强时添加新粒子
    if (bass > 0.5 && particles.length < 150) {
      for (let i = 0; i < 3; i++) {
        particles.push(new Particle(
          canvas.width / 2 + (Math.random() - 0.5) * 100,
          canvas.height / 2 + (Math.random() - 0.5) * 100,
          canvas
        ))
      }
    }
    
    // 绘制中心波形圆环
    drawWaveCircle(ctx, canvas, dataArray, bufferLength, average)
    
    // 更新和绘制粒子
    particles = particles.filter(p => {
      const alive = p.update(average)
      if (alive) p.draw(ctx, average)
      return alive
    })
    
    // 保持最小粒子数
    while (particles.length < 50) {
      particles.push(new Particle(
        Math.random() * canvas.width,
        Math.random() * canvas.height,
        canvas
      ))
    }
    
    // 绘制频谱条
    drawSpectrumBars(ctx, canvas, dataArray, bufferLength)
  }
  
  draw()
}

// 绘制中心波形圆环
function drawWaveCircle(ctx, canvas, dataArray, bufferLength, intensity) {
  const centerX = canvas.width / 2
  const centerY = canvas.height / 2
  const baseRadius = Math.min(canvas.width, canvas.height) * 0.15
  
  ctx.beginPath()
  
  for (let i = 0; i < bufferLength; i++) {
    const angle = (i / bufferLength) * Math.PI * 2
    const amplitude = dataArray[i] / 255
    const radius = baseRadius + amplitude * 40
    
    const x = centerX + Math.cos(angle) * radius
    const y = centerY + Math.sin(angle) * radius
    
    if (i === 0) {
      ctx.moveTo(x, y)
    } else {
      ctx.lineTo(x, y)
    }
  }
  
  ctx.closePath()
  
  // 渐变填充
  const gradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, baseRadius + 50)
  gradient.addColorStop(0, `rgba(59, 130, 246, ${0.1 + intensity * 0.3})`)
  gradient.addColorStop(0.5, `rgba(99, 102, 241, ${0.05 + intensity * 0.2})`)
  gradient.addColorStop(1, 'rgba(139, 92, 246, 0)')
  
  ctx.fillStyle = gradient
  ctx.fill()
  
  ctx.strokeStyle = `rgba(59, 130, 246, ${0.5 + intensity * 0.5})`
  ctx.lineWidth = 2
  ctx.shadowBlur = 20
  ctx.shadowColor = 'rgba(59, 130, 246, 0.8)'
  ctx.stroke()
  ctx.shadowBlur = 0
}

// 绘制底部频谱条
function drawSpectrumBars(ctx, canvas, dataArray, bufferLength) {
  const barCount = 32
  const barWidth = canvas.width / barCount - 2
  const barSpacing = 2
  
  for (let i = 0; i < barCount; i++) {
    const dataIndex = Math.floor(i * bufferLength / barCount)
    const value = dataArray[dataIndex] / 255
    const barHeight = value * canvas.height * 0.3
    
    const x = i * (barWidth + barSpacing)
    const y = canvas.height - barHeight
    
    // 渐变颜色
    const gradient = ctx.createLinearGradient(x, y + barHeight, x, y)
    gradient.addColorStop(0, `rgba(59, 130, 246, ${0.3 + value * 0.4})`)
    gradient.addColorStop(0.5, `rgba(99, 102, 241, ${0.4 + value * 0.4})`)
    gradient.addColorStop(1, `rgba(139, 92, 246, ${0.5 + value * 0.5})`)
    
    ctx.fillStyle = gradient
    
    // 圆角矩形
    const radius = Math.min(barWidth / 2, 4)
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.lineTo(x + barWidth - radius, y)
    ctx.quadraticCurveTo(x + barWidth, y, x + barWidth, y + radius)
    ctx.lineTo(x + barWidth, y + barHeight)
    ctx.lineTo(x, y + barHeight)
    ctx.lineTo(x, y + radius)
    ctx.quadraticCurveTo(x, y, x + radius, y)
    ctx.closePath()
    ctx.fill()
  }
}

// 清理音频可视化（关闭预览时调用）
function cleanupAudioVisualizer() {
  if (animationId) {
    cancelAnimationFrame(animationId)
    animationId = null
  }
  // 不关闭 audioContext，只停止动画
  // audioContext 和 audioSource 保持，因为同一个 audio 元素只能连接一次
  particles = []
}

// 完全销毁音频可视化（组件卸载时调用）
function destroyAudioVisualizer() {
  cleanupAudioVisualizer()
  if (audioContext && audioContext.state !== 'closed') {
    audioContext.close().catch(() => {})
  }
  audioContext = null
  analyser = null
  audioSource = null
  audioSourceConnected = false
}

// 处理音频播放
function handleAudioPlay() {
  if (audioContext && audioContext.state === 'suspended') {
    audioContext.resume()
  }
  if (!animationId) {
    initAudioVisualizer()
  }
}

// ========== 右键菜单 ==========

// 打开右键菜单
function handleContextMenu(e, item) {
  e.preventDefault()
  e.stopPropagation()
  
  contextMenuItem.value = item
  contextMenuPosition.value = { x: e.clientX, y: e.clientY }
  showContextMenu.value = true
}

// 关闭右键菜单
function closeContextMenu() {
  showContextMenu.value = false
  contextMenuItem.value = null
}

function handleCopyToSpace(item) {
  closeContextMenu()
  const type = item.type === 'image' ? 'image' : item.type === 'video' ? 'video' : 'music'
  copyItems.value = [{ type, id: item.id, name: item.prompt?.substring(0, 30) || item.id }]
  showCopyDialog.value = true
}

function handleBatchCopyToSpace() {
  const items = []
  selectedItems.value.forEach(itemId => {
    const item = filteredHistory.value.find(h => h.id === itemId)
    if (item) {
      const type = item.type === 'image' ? 'image' : item.type === 'video' ? 'video' : 'music'
      items.push({ type, id: item.id, name: item.prompt?.substring(0, 30) || item.id })
    }
  })
  copyItems.value = items
  showCopyDialog.value = true
}

function handleCopySuccess() {
  showCopyDialog.value = false
}

// Toast 通知
function showToast(message, type = 'info') {
  const toast = document.createElement('div')
  toast.className = `history-toast history-toast-${type}`
  toast.innerHTML = `
    <span class="toast-icon">${type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ'}</span>
    <span class="toast-text">${message}</span>
  `
  toast.style.cssText = `
    position: fixed;
    top: 80px;
    left: 50%;
    transform: translateX(-50%);
    background: ${type === 'success' ? 'linear-gradient(135deg, #10b981, #059669)' : type === 'error' ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'linear-gradient(135deg, #3b82f6, #2563eb)'};
    color: white;
    padding: 12px 20px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    font-weight: 500;
    box-shadow: 0 10px 40px rgba(0,0,0,0.3);
    z-index: 100000;
    animation: historyToastIn 0.3s ease;
  `
  
  const style = document.createElement('style')
  style.textContent = `
    @keyframes historyToastIn {
      from { opacity: 0; transform: translateX(-50%) translateY(-20px); }
      to { opacity: 1; transform: translateX(-50%) translateY(0); }
    }
    @keyframes historyToastOut {
      from { opacity: 1; transform: translateX(-50%) translateY(0); }
      to { opacity: 0; transform: translateX(-50%) translateY(-20px); }
    }
  `
  document.head.appendChild(style)
  document.body.appendChild(toast)
  
  setTimeout(() => {
    toast.style.animation = 'historyToastOut 0.3s ease forwards'
    setTimeout(() => {
      toast.remove()
      style.remove()
    }, 300)
  }, 2500)
}

// 加入我的资产
async function handleAddToAssets(item) {
  closeContextMenu()
  
  if (!item || !item.url) {
    console.warn('[HistoryPanel] 无效的项目，无法加入资产')
    showToast(translateUi('uiMessages.maea6f5848c59'), 'error')
    return
  }
  
  savingAsset.value = true
  
  try {
    // 获取当前空间参数
    const spaceParams = teamStore.getSpaceParams('current')
    await saveAsset({
      type: item.type,
      name: item.name || item.prompt?.slice(0, 30) || `${item.type}_${item.id}`,
      url: item.url,
      content: item.prompt || '',
      source: 'history',
      metadata: {
        model: item.model,
        prompt: item.prompt,
        historyId: item.id
      },
      // 空间参数
      spaceType: spaceParams.spaceType,
      teamId: spaceParams.teamId
    })
    
    // 显示成功提示
    showToast(t('canvas.contextMenu.assetSaved', { type: t(`canvas.nodes.${item.type}`) }), 'success')
  } catch (error) {
    console.error('[HistoryPanel] 加入资产失败:', error)
    showToast(translateUi('uiMessages.md35fe001fd2f') + (error.message || translateUi('canvas.unknownError')), 'error')
  } finally {
    savingAsset.value = false
  }
}

// 添加到画布
async function handleAddToCanvas(item) {
  closeContextMenu()
  
  try {
    // 获取完整的历史记录详情（包含工作流快照）
    const detail = await getHistoryDetail(item.id)
    
    emit('apply-history', {
      ...item,
      workflow_snapshot: detail.history?.workflow_snapshot || null
    })
    
    emit('close')
  } catch (error) {
    console.error('[HistoryPanel] 获取历史记录详情失败:', error)
    // 即使获取详情失败，也尝试应用基本信息
    emit('apply-history', item)
    emit('close')
  }
}

// 预览
function handlePreview(item) {
  closeContextMenu()
  handleHistoryClick(item)
}

// ========== 预览图片缩放和平移 ==========

// 鼠标滚轮缩放
function handlePreviewWheel(e) {
  e.preventDefault()
  
  const delta = e.deltaY > 0 ? -0.1 : 0.1
  const newScale = Math.max(0.1, Math.min(10, previewScale.value + delta))
  
  // 以鼠标位置为中心缩放
  const rect = e.currentTarget.getBoundingClientRect()
  const x = e.clientX - rect.left - rect.width / 2
  const y = e.clientY - rect.top - rect.height / 2
  
  const scaleRatio = newScale / previewScale.value
  previewTranslate.value = {
    x: x - (x - previewTranslate.value.x) * scaleRatio,
    y: y - (y - previewTranslate.value.y) * scaleRatio
  }
  
  previewScale.value = newScale
}

// 开始拖拽
function handlePreviewMouseDown(e) {
  if (e.button !== 0) return // 只响应左键
  isDragging.value = true
  dragStart.value = { x: e.clientX, y: e.clientY }
  lastTranslate.value = { ...previewTranslate.value }
  e.preventDefault()
}

// 拖拽移动
function handlePreviewMouseMove(e) {
  if (!isDragging.value) return
  
  const dx = e.clientX - dragStart.value.x
  const dy = e.clientY - dragStart.value.y
  
  previewTranslate.value = {
    x: lastTranslate.value.x + dx,
    y: lastTranslate.value.y + dy
  }
}

// 结束拖拽
function handlePreviewMouseUp() {
  isDragging.value = false
}

// 双击重置
function handlePreviewDoubleClick() {
  previewScale.value = 1
  previewTranslate.value = { x: 0, y: 0 }
}

// 缩放按钮
function zoomIn() {
  previewScale.value = Math.min(10, previewScale.value + 0.25)
}

function zoomOut() {
  previewScale.value = Math.max(0.1, previewScale.value - 0.25)
}

function resetZoom() {
  previewScale.value = 1
  previewTranslate.value = { x: 0, y: 0 }
}

// 应用到画布（包含工作流快照）
async function applyToCanvas() {
  if (!previewItem.value) return
  
  try {
    // 获取完整的历史记录详情（包含工作流快照）
    const detail = await getHistoryDetail(previewItem.value.id)
    
    emit('apply-history', {
      ...previewItem.value,
      workflow_snapshot: detail.history?.workflow_snapshot || null
    })
    
    closePreview()
    emit('close')
  } catch (error) {
    console.error('[HistoryPanel] 获取历史记录详情失败:', error)
    // 即使获取详情失败，也尝试应用基本信息
    emit('apply-history', previewItem.value)
    closePreview()
    emit('close')
  }
}

// 视频缩略图提取失败的记录（避免重复尝试）
const videoThumbnailFailed = ref({})

// 提取视频首帧作为缩略图（带节流，限制并发）
function extractVideoThumbnail(item, useProxy = false) {
  if (item.type !== 'video' || !item.url) return
  if (videoThumbnails.value[item.id]) return
  // 如果已经失败过且不是代理模式，跳过
  if (videoThumbnailFailed.value[item.id] && !useProxy) return
  
  // 如果正在处理的数量已达上限，加入队列
  if (processingThumbnails.value >= MAX_CONCURRENT_THUMBNAILS) {
    if (!videoThumbnailQueue.value.includes(item.id)) {
      videoThumbnailQueue.value.push(item.id)
    }
    return
  }
  
  processingThumbnails.value++
  
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'metadata'
  video.crossOrigin = 'anonymous'
  
  let safeUrl = toSameOriginUrl(item.url)
  // COS CDN 视频需要通过 cos-proxy 才能跨域 canvas 绘制
  if (isCosCdn(item.url) && isVideoMediaFile(item.url)) {
    const proxyUrl = getCosProxyUrl(item.url)
    if (proxyUrl) safeUrl = getApiUrl(proxyUrl)
  }
  // 添加 _thumb 参数隔离缓存，避免 CORS 缓存与非 CORS 视频播放器冲突
  safeUrl += (safeUrl.includes('?') ? '&' : '?') + '_thumb=1'

  const cleanup = () => {
    video.remove()
    processingThumbnails.value--
    processNextThumbnail()
  }
  
  video.onloadeddata = () => {
    video.currentTime = 0.1
  }
  
  video.onseeked = () => {
    try {
      const canvas = document.createElement('canvas')
      const videoWidth = video.videoWidth || 320
      const videoHeight = video.videoHeight || 180

      videoAspectRatios.value[item.id] = videoWidth / videoHeight

      const maxDim = 480
      let scale = 1
      if (videoWidth > maxDim || videoHeight > maxDim) {
        scale = Math.min(maxDim / videoWidth, maxDim / videoHeight)
      }
      
      canvas.width = videoWidth * scale
      canvas.height = videoHeight * scale
      
      const ctx = canvas.getContext('2d')
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      videoThumbnails.value[item.id] = canvas.toDataURL('image/jpeg', 0.7)
    } catch (e) {
      console.warn('[HistoryPanel] 无法提取视频缩略图:', e)
    }
    cleanup()
  }
  
  video.onerror = () => {
    console.warn('[HistoryPanel] 视频缩略图提取失败:', safeUrl?.substring(0, 50))
    videoThumbnailFailed.value[item.id] = true
    cleanup()
  }
  
  setTimeout(() => {
    if (processingThumbnails.value > 0 && !videoThumbnails.value[item.id]) {
      videoThumbnailFailed.value[item.id] = true
      cleanup()
    }
  }, 5000)
  
  video.src = safeUrl
}

// 处理队列中的下一个缩略图
function processNextThumbnail() {
  if (videoThumbnailQueue.value.length === 0) return
  if (processingThumbnails.value >= MAX_CONCURRENT_THUMBNAILS) return
  
  const nextId = videoThumbnailQueue.value.shift()
  const item = historyList.value.find(h => h.id === nextId)
  if (item) {
    extractVideoThumbnail(item)
  }
}

// 获取视频缩略图（优化版：不会重复触发）
function requestServerVideoThumbnail(item) {
  if (!props.visible || !item?.id || !item.url) return
  if (videoThumbnails.value[item.id]) return
  if (serverVideoThumbnailPending.value[item.id] || serverVideoThumbnailFailed.value[item.id]) return

  serverVideoThumbnailPending.value = {
    ...serverVideoThumbnailPending.value,
    [item.id]: true
  }

  requestCanvasVideoPoster(signal => {
    const existing = videoThumbnails.value[item.id]
    return existing ? { url: existing } : extractVideoFrame({ videoUrl: item.url, time: 0.3, nodeId: `history-${item.id}`, signal })
  }, serverVideoThumbnailController.signal)
    .then(result => {
      const thumbnailUrl = result?.url ? getMediaUrl(result.url) : ''
      if (thumbnailUrl) {
        videoThumbnails.value = {
          ...videoThumbnails.value,
          [item.id]: thumbnailUrl
        }
      } else {
        serverVideoThumbnailFailed.value = {
          ...serverVideoThumbnailFailed.value,
          [item.id]: true
        }
      }
    })
    .catch(error => {
      if (error?.name === 'AbortError') return
      console.warn('[HistoryPanel] 服务端视频缩略图提取失败:', error?.message || error)
      serverVideoThumbnailFailed.value = {
        ...serverVideoThumbnailFailed.value,
        [item.id]: true
      }
    })
    .finally(() => {
      const nextPending = { ...serverVideoThumbnailPending.value }
      delete nextPending[item.id]
      serverVideoThumbnailPending.value = nextPending
    })
}

function getVideoThumbnail(item) {
  if (privateVideoUrl(item.url)) return null
  if (item.thumbnail_url && !videoPosterLoadErrors.value[item.id]) return getMediaUrl(item.thumbnail_url)
  if (videoThumbnails.value[item.id]) return videoThumbnails.value[item.id]
  const generatedPosterUrl = getVideoPosterUrl(toSameOriginUrl(item.url), 400)
  if (generatedPosterUrl && !videoPosterLoadErrors.value[item.id]) return generatedPosterUrl
  requestServerVideoThumbnail(item)

  // 只有在可见区域内才触发提取
  if (isContentReady.value && !videoThumbnailQueue.value.includes(item.id)) {
    // 使用 requestIdleCallback 在空闲时处理
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => extractVideoThumbnail(item), { timeout: 2000 })
    } else {
      setTimeout(() => extractVideoThumbnail(item), 100)
    }
  }
  return null
}

function handleVideoPosterError(item) {
  videoPosterLoadErrors.value = {
    ...videoPosterLoadErrors.value,
    [item.id]: true
  }
}

// 判断视频是否是竖屏（宽高比 < 1）
function isPortraitVideo(item) {
  if (item.type !== 'video') return false
  // 先检查是否有缓存的宽高比
  if (videoAspectRatios.value[item.id]) {
    return videoAspectRatios.value[item.id] < 1
  }
  // 如果后端返回了 aspect_ratio 字段（如 "9:16"），解析它
  if (item.aspect_ratio && typeof item.aspect_ratio === 'string') {
    const parts = item.aspect_ratio.split(':')
    if (parts.length === 2) {
      const width = parseFloat(parts[0])
      const height = parseFloat(parts[1])
      if (!isNaN(width) && !isNaN(height)) {
        return width / height < 1
      }
    }
  }
  return false
}

// 处理图片加载错误（支持回退到原图）
function handleImageError(item) {
  // 如果还没有尝试过回退到原图，先尝试回退
  if (!thumbnailFallback.value[item.id]) {
    console.log('[HistoryPanel] 缩略图加载失败，回退到原图:', item.id, item.url)
    // 使用对象展开确保响应式更新
    thumbnailFallback.value = {
      ...thumbnailFallback.value,
      [item.id]: true
    }
    return
  }
  // 原图也加载失败了，显示占位符
  console.log('[HistoryPanel] 原图也加载失败:', item.id, item.url)
  imageLoadErrors.value = {
    ...imageLoadErrors.value,
    [item.id]: true
  }
}

// 检查图片是否加载失败（原图也失败才显示占位符）
function hasImageError(item) {
  return imageLoadErrors.value[item.id] === true
}

// 开始拖拽到画布
function handleDragStart(e, item) {
  e.dataTransfer.setData('application/json', JSON.stringify({
    type: 'history-insert',
    history: {
      id: item.id,
      type: item.type,
      name: item.name,
      url: item.url,
      thumbnail_url: item.thumbnail_url,
      prompt: item.prompt,
      model: item.model
    }
  }))
  e.dataTransfer.effectAllowed = 'copy'
  
  // 创建拖拽预览图
  if (item.type === 'image' && item.thumbnail_url && !isPrivateImage(item.thumbnail_url)) {
    const img = new Image()
    img.src = item.thumbnail_url
    e.dataTransfer.setDragImage(img, 50, 50)
  }
}

// 拖拽结束
function handleDragEnd(e) {
  // 拖拽结束后不自动关闭面板，让用户可以继续拖拽其他项目
}

// ========== 生命周期 ==========

watch(() => props.visible, async (visible) => {
  if (visible) {
    // 重置滚动位置和渲染窗口（避免上次留下的大量卡片继续占用 DOM/CDN）
    scrollTop.value = 0
    pendingScrollTop = 0
    displayCount.value = INITIAL_DISPLAY_COUNT
    
    // 加载数据
    await loadHistory()
    
    // 启动自动刷新（检测新生成的内容）
    startAutoRefresh()
    
    // 启动团队空间实时同步
    startTeamSync()
    
    // 延迟渲染内容，让面板动画先完成
    isContentReady.value = false
    await nextTick()
    
    // 等待面板动画完成后再渲染内容（250ms 是动画时长）
    setTimeout(() => {
      isContentReady.value = true
      syncScrollPosition(0)
    }, 280)
  } else {
    // 面板关闭时重置状态
    serverVideoThumbnailController.abort()
    serverVideoThumbnailController = new AbortController()
    isContentReady.value = false
    closeContextMenu()
    
    // 停止自动刷新
    stopAutoRefresh()
    
    // 停止团队空间实时同步
    stopTeamSync()
  }
})

// 键盘事件
function handleKeydown(e) {
  if (!props.visible) return
  if (showPreview.value && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    e.stopPropagation()
    e.stopImmediatePropagation?.()
    if (previewItem.value) {
      handleDownload(previewItem.value)
    }
  } else if (e.key === 'Escape') {
    if (showContextMenu.value) {
      closeContextMenu()
    } else if (showPreview.value) {
      closePreview()
    } else {
      emit('close')
    }
  } else if (showPreview.value && e.key === 'ArrowLeft') {
    e.preventDefault()
    switchHistoryPreview(-1)
  } else if (showPreview.value && e.key === 'ArrowRight') {
    e.preventDefault()
    switchHistoryPreview(1)
  }
}

// 全局鼠标事件（用于拖拽）
function handleGlobalMouseMove(e) {
  handlePreviewMouseMove(e)
}

function handleGlobalMouseUp() {
  handlePreviewMouseUp()
}

// 全局点击事件（关闭右键菜单）
function handleGlobalClick(e) {
  if (showContextMenu.value) {
    closeContextMenu()
  }
}

// ResizeObserver 引用
let resizeObserver = null

function handleCanvasHistoryInvalidate() {
  historyRevision += 1
  dataCached.value = false
  invalidateCache('all').catch(() => {})
  refreshOpenHistorySilently()
}

onMounted(() => {
  window.addEventListener('canvas-history-invalidate', handleCanvasHistoryInvalidate)
  document.addEventListener('keydown', handleKeydown, true)
  document.addEventListener('mousemove', handleGlobalMouseMove)
  document.addEventListener('mouseup', handleGlobalMouseUp)
  document.addEventListener('click', handleGlobalClick)
  
  // 监听容器大小变化
  if (scrollContainerRef.value && 'ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(() => {
      updateContainerHeight()
    })
    resizeObserver.observe(scrollContainerRef.value)
  }
})

onUnmounted(() => {
  window.removeEventListener('canvas-history-invalidate', handleCanvasHistoryInvalidate)
  document.removeEventListener('keydown', handleKeydown, true)
  document.removeEventListener('mousemove', handleGlobalMouseMove)
  document.removeEventListener('mouseup', handleGlobalMouseUp)
  document.removeEventListener('click', handleGlobalClick)
  
  // 停止自动刷新和团队空间实时同步
  stopAutoRefresh()
  stopTeamSync()
  
  // 清理 ResizeObserver
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
  
  // 完全销毁音频可视化
  destroyAudioVisualizer()
  
  // 清理 RAF
  if (scrollRAF) {
    cancelAnimationFrame(scrollRAF)
    scrollRAF = null
  }
  
  // 清理视频缩略图队列
  serverVideoThumbnailController.abort()
  videoThumbnailQueue.value = []
  processingThumbnails.value = 0
})
</script>

<template>
  <!-- 侧边栏模式：不使用全屏遮罩，让拖拽可以直接到画布 -->
  <Transition name="panel">
    <div 
      v-if="visible" 
      class="history-panel-wrapper"
      :class="{ fullscreen: isFullscreen || selectionMode, 'history-picker': selectionMode }"
      @click.self="selectionMode && $emit('close')"
      @keydown="handlePickerKeydown"
    >
      <div class="history-panel canvas-panel" :class="{ fullscreen: isFullscreen || selectionMode }"
        :role="selectionMode ? 'dialog' : undefined"
        :aria-modal="selectionMode ? 'true' : undefined"
        :aria-label="selectionMode ? translateUi('uiMessages.m73c8136b0056') : undefined"
      >
        <!-- 头部 -->
        <div class="panel-header">
          <div class="header-title">
            <History :size="20" aria-hidden="true" />
            <span>{{ selectionMode ? translateUi('uiMessages.m73c8136b0056') : t('canvas.historyPanel.title') }}</span>
          </div>
          <div class="header-actions">
            <!-- 批量选择按钮 -->
            <button
              v-if="!selectionMode"
              class="header-btn"
              :class="{ active: isSelectMode }"
              @click="toggleSelectMode"
              :title="isSelectMode ? translateUi('uiMessages.m63de082c7269') : translateUi('uiMessages.m9ab296886086')"
            >
              <SquareCheck :size="18" aria-hidden="true" />
            </button>
            <!-- 全屏展开按钮 -->
            <button
              v-if="!selectionMode"
              class="header-btn"
              :class="{ active: isFullscreen }"
              @click="toggleFullscreen"
              :title="isFullscreen ? translateUi('uiMessages.m0f1505b6ad3f') : translateUi('uiMessages.m2ea6efe45979')"
            >
              <Maximize2 v-if="!isFullscreen" :size="18" aria-hidden="true" />
              <Minimize2 v-else :size="18" aria-hidden="true" />
            </button>
            <!-- 关闭按钮 -->
            <button ref="pickerCloseRef" class="close-btn" :aria-label="translateUi('uiMessages.m9a8d3f051023')" @click="$emit('close')">
              <X :size="18" aria-hidden="true" />
            </button>
          </div>
        </div>
        
        <!-- 批量操作栏（选择模式下显示） -->
        <div v-if="isSelectMode && !selectionMode" class="batch-action-bar">
          <div class="select-info">
            <button class="select-all-btn" @click="toggleSelectAll">
              {{ selectedItems.size === filteredHistory.length ? translateUi('common.deselectAll') : translateUi('common.selectAll') }}
            </button>
            <span class="select-count">{{ translateUi('uiMessages.mc762e8837022', { value1: (selectedItems.size) }) }}</span>
          </div>
          <button 
            class="batch-download-btn" 
            :disabled="selectedItems.size === 0 || batchDownloading"
            @click="handleBatchDownload"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            <span v-if="batchDownloading">
              {{ translateUi('uiMessages.m5d34205ac629', { value1: (batchDownloadProgress.current), value2: (batchDownloadProgress.total) }) }}
            </span>
            <span v-else>{{ translateUi('uiMessages.m61522095240d') }}</span>
          </button>
          <button 
            class="batch-copy-btn" 
            :disabled="selectedItems.size === 0 || batchCopying"
            @click="handleBatchCopyToSpace"
          >
            {{ batchCopying ? translateUi('uiMessages.m9c195f89cf41') : translateUi('uiMessages.m6a9819d3c84f') }}
          </button>
        </div>

        <div class="history-filters">
          <div class="space-control">
            <SpaceSwitcher
              v-model="spaceFilter"
              @change="handleSpaceChange"
              compact
            />
          </div>

          <!-- 文件类型筛选 -->
          <div class="type-filter">
            <button
              v-for="ft in fileTypes"
              :key="ft.key"
              class="type-btn"
              :class="{ active: selectedType === ft.key }"
              @click="selectedType = ft.key"
            >
              <component :is="fileTypeIcons[ft.key]" class="type-icon" aria-hidden="true" />
              <span class="type-label">{{ t(ft.labelKey) }}</span>
              <span class="type-count">{{ historyStats[ft.key] || 0 }}</span>
            </button>
          </div>

          <!-- 搜索栏 -->
          <div class="search-bar">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('canvas.historyPanel.searchPlaceholder')"
              class="search-input"
            />
            <span v-if="searchQuery" class="search-clear" @click="searchQuery = ''">✕</span>
          </div>
        </div>

        <!-- 历史记录列表 - 虚拟滚动 -->
        <div 
          class="history-list" 
          ref="scrollContainerRef"
          @scroll="handleScroll"
        >
          <div v-if="loading" class="loading-state">
            <div class="spinner"></div>
            <span>{{ t('common.loading') }}</span>
          </div>
          
          <!-- 内容准备中的骨架屏 -->
          <div v-else-if="!isContentReady && filteredHistory.length > 0" class="loading-state skeleton-loading">
            <div class="skeleton-grid">
              <div class="skeleton-card" v-for="i in 6" :key="i"></div>
            </div>
          </div>

          <div v-else-if="filteredHistory.length === 0" class="empty-state">
            <div class="empty-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
            </div>
            <p v-if="historyList.length === 0">{{ t('canvas.historyPanel.noHistory') }}</p>
            <p v-else>{{ t('canvas.historyPanel.noMatch') }}</p>
            <p class="empty-hint">{{ t('canvas.historyPanel.autoSaveHint') }}</p>
            <p v-if="retentionHint" class="empty-hint retention">{{ retentionHint }}</p>
          </div>

          <!-- 虚拟滚动列表 -->
          <div 
            v-else 
            class="virtual-scroll-container"
          >
            <div 
              class="waterfall-grid"
              :class="{ 'fullscreen-grid': isFullscreen || selectionMode }"
            >
              <div 
                v-for="(colItems, colIndex) in columnItems"
                :key="colIndex"
                class="waterfall-column"
              >
                <div
                  v-for="item in colItems"
                  :key="`${item.type}:${item.id}`"
                  class="history-card"
                  :class="[
                    `type-${item.type}`,
                    { 'portrait-video': item.type === 'video' && isPortraitVideo(item) },
                    { 'selected': selectionMode ? pickerItems.has(`${item.type}:${item.id}`) : isSelectMode && isItemSelected(item) },
                    { 'picker-unavailable': selectionMode && !isHistoryPickable(item) }
                  ]"
                  :style="getHistoryCardAspectStyle(item)"
                  :draggable="!selectionMode"
                  :role="selectionMode ? 'checkbox' : undefined"
                  :tabindex="selectionMode && isHistoryPickable(item) ? 0 : undefined"
                  :aria-checked="selectionMode ? pickerItems.has(`${item.type}:${item.id}`) : undefined"
                  :aria-disabled="selectionMode ? !isHistoryPickable(item) : undefined"
                  :aria-label="selectionMode ? (item.name || item.type) : undefined"
                  @keydown.space.prevent="selectionMode && toggleHistoryPick(item)"
                  @keydown.enter.prevent="selectionMode && toggleHistoryPick(item)"
                  @click="selectionMode ? toggleHistoryPick(item) : isSelectMode ? toggleSelectItem(item, $event) : handleHistoryClick(item)"
                  @contextmenu.prevent="!selectionMode && handleContextMenu($event, item)"
                  @dragstart="handleDragStart($event, item)"
                  @dragend="handleDragEnd"
                >
                  <div v-if="selectionMode" class="picker-checkbox" :class="{ checked: pickerItems.has(`${item.type}:${item.id}`) }" aria-hidden="true">
                    <Check v-if="pickerItems.has(`${item.type}:${item.id}`)" :size="14" />
                  </div>
                  <!-- 批量选择复选框 -->
                  <div 
                    v-if="isSelectMode && !selectionMode"
                    class="select-checkbox"
                    :class="{ checked: isItemSelected(item) }"
                    @click.stop="toggleSelectItem(item, $event)"
                  >
                    <svg v-if="isItemSelected(item)" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  </div>
                  <!-- 图片预览 -->
                  <template v-if="item.type === 'image'">
                    <CachedImage 
                      v-if="getPreviewContent(item) && !hasImageError(item)" 
                      :key="`img-${item.id}-${thumbnailFallback[item.id] ? 'fallback' : 'thumb'}`"
                      :src="getPreviewContent(item)" 
                      :thumbnail-src="item.thumbnail_url"
                      :alt="item.name"
                      progressive
                      img-class="card-image"
                      wrapper-class="card-media"
                      loading="lazy"
                      @error="handleImageError(item)"
                    />
                    <div v-else class="card-placeholder image">
                      <span class="placeholder-icon">◫</span>
                      <span class="placeholder-text" v-if="item.prompt">{{ item.prompt.length > 20 ? item.prompt.slice(0, 20) + '...' : item.prompt }}</span>
                    </div>
                  </template>
                  
                  <!-- 视频预览 -->
                  <template v-else-if="item.type === 'video'">
                    <!-- 优先使用缩略图 -->
                    <CachedImage 
                      v-if="getVideoThumbnail(item)" 
                      :src="getVideoThumbnail(item)" 
                      :alt="item.name"
                      img-class="card-image"
                      wrapper-class="card-media"
                      loading="lazy"
                      @error="handleVideoPosterError(item)"
                    />
                    <!-- 备用：直接使用 video 元素显示首帧 -->
                    <video 
                      v-else-if="item.url"
                      v-canvas-video.direct.lazy="toSameOriginUrl(item.url)"
                      class="card-image card-video-preview"
                      muted
                      preload="metadata"
                      @loadeddata="$event.target.currentTime = 0.1"
                    />
                    <div v-else class="card-placeholder video">
                      <span class="placeholder-icon">▶</span>
                    </div>
                  </template>
                  
                  <!-- 音频预览 -->
                  <template v-else-if="item.type === 'audio'">
                    <HistoryAudioCard
                      :src="toSameOriginUrl(item.url)"
                      :title="item.title || item.name"
                      :duration="Number(item.duration) || 0"
                      :active="!showPreview"
                    />
                  </template>
                  
                  <!-- 其他类型占位符 -->
                  <div v-else class="card-placeholder">
                    <span class="placeholder-icon">◈</span>
                    <span class="placeholder-text" v-if="item.prompt">{{ item.prompt.length > 20 ? item.prompt.slice(0, 20) + '...' : item.prompt }}</span>
                  </div>

                  <!-- 视频标识 -->
                  <div v-if="item.type === 'video'" class="video-badge">▶</div>

                  <!-- 悬停信息遮罩 -->
                  <div v-if="item.type !== 'audio'" class="hover-overlay">
                    <div class="overlay-content">
                      <div class="overlay-model" v-if="getHistoryModelDisplayName(item)">{{ getHistoryModelDisplayName(item) }}</div>
                      <div class="overlay-prompt-full" v-if="item.prompt">{{ item.prompt }}</div>
                      <div class="overlay-time">{{ formatDate(item.created_at) }}</div>
                      <!-- 团队空间用户署名 -->
                      <div v-if="teamStore.isInTeamSpace.value && item.last_updated_by_username" class="overlay-author">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                          <circle cx="12" cy="7" r="4"/>
                        </svg>
                        {{ item.last_updated_by_username }}
                      </div>
                    </div>
                  </div>
                  <div v-if="!selectionMode" class="history-card-actions">
                    <button
                      v-if="item.prompt"
                      class="overlay-copy-prompt"
                      @click.stop="copyHistoryPrompt($event, item)"
                      :title="translateUi('uiMessages.m3ed2c259da32')"
                      :aria-label="translateUi('uiMessages.m3ed2c259da32')"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                      </svg>
                    </button>
                    <button
                      v-if="canDeleteHistory"
                      class="overlay-delete"
                      @click.stop="handleDelete($event, item)"
                      :title="t('common.delete')"
                      :aria-label="t('common.delete')"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="3 6 5 6 21 6"/>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 滚动加载更多提示 -->
          <div v-if="hasMoreToRender" class="load-more-hint">
            <div class="spinner"></div>
            <span>{{ t('common.loading') }}</span>
          </div>
        </div>

        <!-- 底部统计 -->
        <div v-if="selectionMode" class="picker-footer">
          <span>{{ translateUi('uiMessages.mdb1c80d27797', { value1: (pickerItems.size) }) }}</span>
          <div class="picker-footer-actions">
            <button type="button" @click="$emit('close')">{{ translateUi('common.cancel') }}</button>
            <button type="button" class="picker-confirm" :disabled="pickerItems.size === 0" @click="confirmHistorySelection">
              {{ translateUi('canvas.assetPanel.addToCanvas') }}
            </button>
          </div>
        </div>
        <div v-else class="panel-footer">
          <span class="stats">{{ historyStats.all }} {{ t('canvas.historyPanel.items') }}</span>
          <span v-if="retentionHint" class="retention-tip">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            {{ retentionHint }}
          </span>
        </div>
      </div>
    </div>
  </Transition>
  
  <!-- 右键菜单 -->
  <Teleport to="body">
    <Transition name="context-menu">
      <div 
        v-if="showContextMenu && contextMenuItem"
        class="history-context-menu"
        :style="{ left: contextMenuPosition.x + 'px', top: contextMenuPosition.y + 'px' }"
        @click.stop
      >
        <div class="context-menu-item" @click="handlePreview(contextMenuItem)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
          <span>{{ t('canvas.contextMenu.fullscreenPreview') }}</span>
        </div>
        <div class="context-menu-item" @click="handleAddToCanvas(contextMenuItem)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 5v14M5 12h14"/>
          </svg>
          <span>{{ t('canvas.historyPanel.applyToCanvas') }}</span>
        </div>
        <div class="context-menu-item" @click="handleAddToAssets(contextMenuItem)" :class="{ disabled: savingAsset }">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
            <polyline points="17 21 17 13 7 13 7 21"/>
            <polyline points="7 3 7 8 15 8"/>
          </svg>
          <span>{{ savingAsset ? t('canvas.contextMenu.saving') : t('canvas.contextMenu.addToAssets') }}</span>
        </div>
        <div class="context-menu-divider"></div>
        <div class="context-menu-item" @click="handleDownload(contextMenuItem)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          <span>{{ contextMenuItem.type === 'video' ? t('canvas.contextMenu.downloadVideo') : t('canvas.contextMenu.downloadImage') }}</span>
        </div>
        <div class="context-menu-item" @click="handleCopyToSpace(contextMenuItem)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
          <span>{{ translateUi('uiMessages.m6a9819d3c84f') }}</span>
        </div>
        <div class="context-menu-divider"></div>
        <div v-if="canDeleteHistory" class="context-menu-item danger" @click="handleDelete(null, contextMenuItem)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
          <span>{{ t('common.delete') }}</span>
        </div>
      </div>
    </Transition>
  </Teleport>
  
  <!-- 全屏预览模态框 - 支持缩放和平移 -->
  <Teleport to="body">
    <Transition name="preview">
      <div 
        v-if="showPreview && previewItem" 
        class="history-preview-overlay" 
        @click.self="closePreview"
      >
        <div class="history-preview-modal">
          <!-- 顶部关闭按钮 -->
          <button class="close-preview-btn" @click="closePreview" :title="translateUi('uiMessages.ma0168ae06f99')">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>

          <button
            class="preview-nav-btn preview-nav-prev"
            type="button"
            :disabled="!canPreviewPrevious"
            @click.stop="switchHistoryPreview(-1)"
            :title="translateUi('uiMessages.mbcf200709dbc')"
            :aria-label="translateUi('uiMessages.mbcf200709dbc')"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M15 18l-6-6 6-6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>

          <button
            class="preview-nav-btn preview-nav-next"
            type="button"
            :disabled="!canPreviewNext"
            @click.stop="switchHistoryPreview(1)"
            :title="translateUi('uiMessages.mdcd4eb027369')"
            :aria-label="translateUi('uiMessages.mdcd4eb027369')"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M9 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
          
          <!-- 预览内容 - 支持缩放和拖拽 -->
          <div 
            class="preview-content"
            @wheel.prevent="handlePreviewWheel"
            @mousedown="handlePreviewMouseDown"
            @dblclick="handlePreviewDoubleClick"
            :class="{ dragging: isDragging }"
          >
            <!-- 图片预览 -->
            <component
              v-if="previewItem.type === 'image'"
              :is="isPrivateImage(previewItem.url) ? PrivateCanvasImage : 'img'"
              :src="isPrivateImage(previewItem.url) ? previewItem.url : getMediaUrl(previewItem.url)"
              :alt="previewItem.name"
              class="preview-image"
              :style="{
                transform: `translate(${previewTranslate.x}px, ${previewTranslate.y}px) scale(${previewScale})`,
                cursor: isDragging ? 'grabbing' : 'grab'
              }"
              draggable="false"
            />
            
            <!-- 视频预览 -->
            <video 
              v-else-if="previewItem.type === 'video'"
              ref="previewVideoRef"
              v-canvas-video.direct="toSameOriginUrl(previewItem.url)"
              controls
              autoplay
              preload="metadata"
              class="preview-video"
            ></video>
            
            <!-- 音频预览 -->
            <div v-else-if="previewItem.type === 'audio'" class="preview-audio">
              <div class="audio-visualizer-container">
                <canvas ref="audioVisualizerRef" class="audio-visualizer-canvas"></canvas>
                <div class="audio-center-icon">♪</div>
              </div>
              <div class="audio-info" v-if="previewItem.title || previewItem.name">
                <span class="audio-title-text">{{ previewItem.title || previewItem.name }}</span>
              </div>
              <audio 
                ref="audioRef"
                :src="getMediaUrl(previewItem.url)"
                crossorigin="anonymous"
                controls
                autoplay
                class="audio-player"
                @play="handleAudioPlay"
                @loadeddata="initAudioVisualizer"
              ></audio>
            </div>
          </div>
          
          <!-- 底部信息和操作栏 -->
          <div class="preview-footer">
            <!-- 信息区 -->
            <div class="preview-detail-grid">
              <div
                v-for="detail in getHistoryPreviewDetails(previewItem)"
                :key="detail.label"
                class="preview-detail-item"
              >
                <span class="preview-detail-label">{{ detail.label }}</span>
                <span class="preview-detail-value" :title="detail.value">{{ detail.value }}</span>
              </div>
            </div>
            
            <!-- 提示词 -->
            <div v-if="previewItem.prompt" class="preview-prompt">{{ previewItem.prompt }}</div>
            
            <!-- 操作按钮组 -->
            <div class="preview-actions">
              <button class="action-btn apply-btn" @click="applyToCanvas">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 5v14M5 12h14"/>
                </svg>
                {{ t('canvas.historyPanel.applyToCanvas') }}
              </button>
              <button class="action-btn asset-btn" @click="handleAddToAssets(previewItem)" :disabled="savingAsset">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
                  <polyline points="17 21 17 13 7 13 7 21"/>
                  <polyline points="7 3 7 8 15 8"/>
                </svg>
                {{ savingAsset ? t('canvas.contextMenu.saving') : t('canvas.contextMenu.addToAssets') }}
              </button>
              <button class="action-btn download-btn" @click="handleDownload(previewItem)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7 10 12 15 17 10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                {{ t('common.download') }}
              </button>
              <button v-if="canDeleteHistory" class="action-btn delete-btn" @click="handleDelete(null, previewItem)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
                {{ t('common.delete') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
    
    <!-- 删除确认弹窗 -->
    <Transition name="modal-fade">
      <div v-if="showDeleteConfirm" class="delete-confirm-overlay" @click="cancelDelete">
        <div class="delete-confirm-modal" @click.stop>
          <div class="delete-modal-icon">
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
              <line x1="10" y1="11" x2="10" y2="17"/>
              <line x1="14" y1="11" x2="14" y2="17"/>
            </svg>
          </div>
          <div class="delete-modal-title">{{ t('canvas.historyPanel.deleteConfirm') }}</div>
          <div class="delete-modal-desc">{{ translateUi('uiMessages.m1f1a8e3dece2') }}</div>
          <div class="delete-modal-preview" v-if="deleteTarget">
            <component
              v-if="deleteTarget.type === 'image' && getPreviewContent(deleteTarget)"
              :is="isPrivateImage(deleteTarget.url) ? PrivateCanvasImage : 'img'"
              :src="isPrivateImage(deleteTarget.url) ? deleteTarget.url : getPreviewContent(deleteTarget)"
              :alt="deleteTarget.name"
            />
            <div v-else class="preview-placeholder">
              <span>{{ deleteTarget.type === 'video' ? '▶' : deleteTarget.type === 'audio' ? '♪' : '◫' }}</span>
            </div>
          </div>
          <div class="delete-modal-actions">
            <button class="modal-btn cancel-btn" @click="cancelDelete">
              {{ translateUi('common.cancel') }}
            </button>
            <button class="modal-btn confirm-btn" @click="confirmDelete">
              {{ translateUi('uiMessages.ma3ea3c17b401') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <CopyToSpaceDialog 
    v-model:visible="showCopyDialog" 
    :items="copyItems"
    @success="handleCopySuccess"
  />
</template>

<style scoped>
.history-panel-wrapper.history-picker {
  inset: 0;
  padding: 24px;
}

.history-picker .history-panel {
  color: var(--canvas-text-primary);
}

.history-picker .history-panel .history-card.selected {
  box-shadow: 0 0 0 2px var(--canvas-text-primary);
}

.history-picker .history-panel .history-card.selected::after {
  background: var(--canvas-text-primary);
  opacity: 0.2;
}

.history-picker .picker-unavailable {
  opacity: 0.45;
  cursor: not-allowed;
}

.picker-checkbox {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 20;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 1px solid var(--canvas-border-default);
  border-radius: 5px;
  background: var(--canvas-bg-secondary);
}

.picker-checkbox.checked,
.picker-footer .picker-confirm {
  color: var(--canvas-bg-primary);
  background: var(--canvas-text-primary);
  border-color: var(--canvas-text-primary);
}

.picker-footer,
.picker-footer-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.picker-footer {
  justify-content: space-between;
  flex-shrink: 0;
  padding: 14px 20px;
  border-top: 1px solid var(--canvas-border-subtle);
  font-size: 13px;
}

.picker-footer button {
  border: 1px solid var(--canvas-border-default);
  border-radius: 7px;
  padding: 8px 14px;
  color: var(--canvas-text-primary);
  background: var(--canvas-bg-secondary);
}

.picker-footer button:hover:not(:disabled) { opacity: 0.8; }
.picker-footer button:disabled { opacity: 0.4; cursor: not-allowed; }
.history-picker :is(button, .history-card):focus-visible {
  outline: 2px solid var(--canvas-text-primary);
  outline-offset: 3px;
}

/* 侧边栏容器 - 无遮罩，不阻挡画布操作 */
.history-panel-wrapper {
  position: fixed;
  top: 40px;
  left: 90px;
  bottom: 40px;
  z-index: 200;
  pointer-events: none;
}

/* 全屏模式 */
.history-panel-wrapper.fullscreen {
  top: max(20px, calc(env(safe-area-inset-top) + 20px));
  left: 20px;
  right: 20px;
  bottom: max(20px, calc(env(safe-area-inset-bottom) + 20px));
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(8px);
  pointer-events: auto;
  z-index: 11000;
}

/* 面板 */
.history-panel {
  width: 480px;
  height: 100%;
  max-height: calc(100vh - 80px);
  background: var(--canvas-bg-secondary);
  backdrop-filter: blur(20px);
  border: 1px solid var(--canvas-border-subtle);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  box-shadow:
    0 24px 80px rgba(0, 0, 0, 0.5),
    0 0 0 1px rgba(255, 255, 255, 0.05) inset;
  pointer-events: auto;
}

/* 全屏模式下的面板 */
.history-panel.fullscreen {
  width: 90vw;
  max-width: 1400px;
  height: 100%;
  max-height: 100%;
}

/* 头部 */
.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 16px 20px;
  border-bottom: 1px solid var(--canvas-border-subtle);
}

.header-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--canvas-text-primary);
}

.header-title span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.header-title svg {
  opacity: 0.6;
  color: var(--canvas-text-secondary);
}

/* 头部按钮组 */
.header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-left: auto;
}

.header-btn {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 8px;
  color: var(--canvas-text-tertiary);
  cursor: pointer;
  transition: all 0.15s;
}

.header-btn:hover {
  background: var(--canvas-bg-tertiary);
  color: var(--canvas-text-primary);
}

.header-btn.active {
  background: rgba(59, 130, 246, 0.2);
  color: #3b82f6;
}

/* 批量操作栏 */
.batch-action-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 16px;
  background: rgba(59, 130, 246, 0.1);
  border-bottom: 1px solid rgba(59, 130, 246, 0.2);
}

.select-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.select-all-btn {
  padding: 4px 12px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  color: #fff;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}

.select-all-btn:hover {
  background: rgba(255, 255, 255, 0.15);
}

.select-count {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
}

.batch-download-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%);
  border: none;
  border-radius: 8px;
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}

.batch-download-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.4);
}

.batch-download-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.batch-copy-btn {
  padding: 6px 14px;
  background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);
  border: none;
  border-radius: 8px;
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}

.batch-copy-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);
}

.batch-copy-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.close-btn {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 8px;
  color: var(--canvas-text-tertiary);
  cursor: pointer;
  transition: all 0.15s;
}

.close-btn:hover {
  background: var(--canvas-bg-tertiary);
  color: var(--canvas-text-primary);
}

/* 筛选工具栏 */
.history-filters {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--canvas-border-subtle);
  flex-shrink: 0;
}

.space-control {
  flex: 0 0 178px;
  min-width: 0;
}

.space-control :deep(.dropdown-wrapper) {
  width: 138px;
}

.space-control :deep(.dropdown-trigger) {
  width: 100%;
  min-width: 0;
}

/* 文件类型筛选 */
.type-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 0;
  min-width: 0;
  overflow-x: hidden;
  scrollbar-width: none;
  flex: 0 1 auto;
}

.history-panel.fullscreen .type-filter {
  flex-wrap: nowrap;
  overflow-x: auto;
}

/* 隐藏滚动条但保留滚动功能 */
.type-filter::-webkit-scrollbar {
  display: none;
}

.type-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.6);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
  flex: 0 0 auto;
  min-width: 0;
}

.type-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.1);
  color: #fff;
}

.type-btn.active {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.type-icon {
  font-size: 13px;
}

.type-count {
  font-size: 10px;
  font-weight: 600;
  background: rgba(255, 255, 255, 0.1);
  padding: 1px 5px;
  border-radius: 4px;
}

.type-btn.active .type-count {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}

/* 搜索栏 */
.search-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 220px;
  min-width: 0;
  margin: 0;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 12px;
  transition: all 0.2s;
}

.history-panel.fullscreen .type-btn,
.history-panel.fullscreen .search-bar {
  box-sizing: border-box;
  height: 32px;
}

.history-panel.fullscreen .search-bar {
  padding-block: 0;
}

.history-panel.fullscreen .search-input {
  height: 100%;
  min-height: 0;
  padding: 0;
}

.search-bar:focus-within {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.06);
}

.search-bar svg {
  color: rgba(255, 255, 255, 0.4);
  flex-shrink: 0;
}

.search-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  outline: none;
  color: #fff;
  font-size: 13px;
}

.search-input::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.search-clear {
  color: rgba(255, 255, 255, 0.4);
  cursor: pointer;
  font-size: 12px;
  padding: 2px 6px;
}

.search-clear:hover {
  color: rgba(255, 255, 255, 0.7);
}

.history-panel:not(.fullscreen) .history-filters {
  display: grid;
  grid-template-columns: 178px minmax(0, 1fr);
  gap: 8px;
}

.history-panel:not(.fullscreen) .type-filter {
  grid-column: 1 / -1;
  grid-row: 2;
  width: 100%;
}

.history-panel:not(.fullscreen) .type-btn {
  flex: 1 1 0;
}

.history-panel:not(.fullscreen) .search-bar {
  grid-column: 2;
  grid-row: 1;
}

@media (max-width: 900px) {
  .history-panel.fullscreen .history-filters {
    display: grid;
    grid-template-columns: 178px minmax(0, 1fr);
    gap: 8px;
  }

  .history-panel.fullscreen .type-filter {
    grid-column: 1 / -1;
    grid-row: 2;
    width: 100%;
    flex-wrap: wrap;
    overflow-x: hidden;
  }

  .history-panel.fullscreen .type-btn {
    flex: 1 1 0;
  }

  .history-panel.fullscreen .search-bar {
    grid-column: 2;
    grid-row: 1;
  }
}

/* 历史记录列表 */
.history-list {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 0;
  min-height: 0;
}

.history-list::-webkit-scrollbar {
  width: 4px;
}

.history-list::-webkit-scrollbar-track {
  background: transparent;
}

.history-list::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.15);
  border-radius: 2px;
}

/* 虚拟滚动容器 */
.virtual-scroll-container {
  position: relative;
  width: 100%;
}

.waterfall-grid {
  display: flex;
  gap: 8px; /* 列之间间隙 */
  padding: 0 12px; /* 左右内边距 */
  will-change: transform;
}

.waterfall-column {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px; /* 卡片之间间隙 */
  min-width: 0;
}

/* 全屏模式下的瀑布流 - 6列 */
.fullscreen-grid {
  gap: 12px;
  padding: 0 20px;
}

.fullscreen-grid .waterfall-column {
  flex: 1;
  min-width: 0;
}

/* 骨架屏样式 */
.skeleton-loading {
  padding: 0 12px;
}

.skeleton-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}

.skeleton-card {
  aspect-ratio: 1;
  background: linear-gradient(90deg, #2a2a2e 25%, #3a3a3e 50%, #2a2a2e 75%);
  background-size: 200% 100%;
  border-radius: 8px;
  animation: skeleton-shimmer 1.5s infinite;
}

@keyframes skeleton-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

/* 加载状态 */
.loading-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  color: rgba(255, 255, 255, 0.4);
  gap: 12px;
  height: 100%;
}

.spinner {
  width: 24px;
  height: 24px;
  border: 2px solid rgba(255, 255, 255, 0.1);
  border-top-color: rgba(255, 255, 255, 0.7);
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
}

/* 滚动加载更多提示 */
.load-more-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 0 12px;
  color: rgba(255, 255, 255, 0.4);
  font-size: 12px;
}

.load-more-hint .spinner {
  width: 16px;
  height: 16px;
  border-width: 2px;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* 空状态 */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  text-align: center;
  height: 100%;
}

.empty-icon {
  margin-bottom: 16px;
  opacity: 0.4;
  color: rgba(255, 255, 255, 0.5);
}

.empty-icon svg {
  stroke: currentColor;
}

.empty-state p {
  color: rgba(255, 255, 255, 0.5);
  font-size: 14px;
  margin-bottom: 8px;
}

.empty-hint {
  font-size: 12px !important;
  color: rgba(255, 255, 255, 0.3) !important;
}

.empty-hint.retention {
  color: rgba(255, 180, 100, 0.5) !important;
  margin-top: 4px;
}

/* 历史记录卡片 */
.history-card {
  position: relative;
  background: #1a1a1c;
  border-radius: 8px; /* 圆角 */
  overflow: hidden;
  cursor: grab;
  box-sizing: border-box;
  display: block;
  transition: all 0.15s;
  min-height: 96px;
}

.history-card:active {
  cursor: grabbing;
}

.history-card:hover {
  z-index: 10;
  box-shadow: 0 4px 12px rgba(0,0,0,0.3);
}

.history-card:hover .hover-overlay {
  opacity: 1;
}

/* 选中状态 */
.history-card.selected {
  box-shadow: 0 0 0 3px #3b82f6, 0 4px 12px rgba(59, 130, 246, 0.3);
}

.history-card.selected::after {
  content: '';
  position: absolute;
  inset: 0;
  background: rgba(59, 130, 246, 0.15);
  pointer-events: none;
}

/* 复选框 */
.select-checkbox {
  position: absolute;
  top: 8px;
  left: 8px;
  width: 22px;
  height: 22px;
  background: rgba(0, 0, 0, 0.6);
  border: 2px solid rgba(255, 255, 255, 0.4);
  border-radius: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s;
  z-index: 20;
}

.select-checkbox:hover {
  border-color: #3b82f6;
  background: rgba(59, 130, 246, 0.3);
}

.select-checkbox.checked {
  background: #3b82f6;
  border-color: #3b82f6;
}

.select-checkbox.checked svg {
  color: #fff;
}

/* 卡片图片 */
.card-image {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  background: #111113;
}

.history-card :deep(.cached-image-wrapper) {
  width: 100%;
  height: 100%;
  display: block;
  overflow: hidden;
}

.history-card :deep(.card-image) {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  background: #111113;
}

/* 视频预览元素样式 */
.card-video-preview {
  pointer-events: none; /* 禁止视频交互 */
  background: #1a1a1c;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* 竖屏视频特殊样式 */
.history-card.portrait-video {
  display: block;
}

.history-card.portrait-video .card-image {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.history-card.portrait-video :deep(.cached-image-wrapper),
.history-card.portrait-video :deep(.card-image) {
  width: 100%;
  height: 100%;
}

/* 占位符 */
.card-placeholder {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #2a2a2e 0%, #1a1a1c 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  box-sizing: border-box;
  overflow: hidden;
}

.card-placeholder.image {
  background: linear-gradient(135deg, #1e3a5f 0%, #1a1a1c 100%);
}

.card-placeholder.video {
  background: linear-gradient(135deg, #3d1a5f 0%, #1a1a1c 100%);
}

/* 竖屏视频的占位符 */
.history-card.portrait-video .card-placeholder {
  aspect-ratio: auto;
  min-height: 0;
}

.placeholder-icon {
  font-size: 24px;
  color: rgba(255, 255, 255, 0.4);
}

.placeholder-text {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.4);
  text-align: center;
  line-height: 1.3;
  word-break: break-all;
  max-width: 100%;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

/* 视频标识 */
.video-badge {
  position: absolute;
  top: 6px;
  left: 6px;
  width: 22px;
  height: 22px;
  background: rgba(0, 0, 0, 0.7);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 8px;
}

/* 悬停信息遮罩 */
.hover-overlay {
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.9) 0%, rgba(0, 0, 0, 0.4) 50%, transparent 100%);
  opacity: 0;
  transition: opacity 0.2s;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 8px;
}

.overlay-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.overlay-model {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.15);
  padding: 2px 6px;
  border-radius: 3px;
  width: fit-content;
}

.overlay-prompt-full {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.7);
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 112px;
  overflow-y: auto;
  padding-right: 2px;
}

.overlay-prompt-full::-webkit-scrollbar {
  width: 4px;
}

.overlay-prompt-full::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.25);
  border-radius: 999px;
}

.history-card-actions {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  gap: 4px;
  z-index: 30;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.15s ease;
}

.history-card:hover .history-card-actions,
.history-card:focus-within .history-card-actions {
  opacity: 1;
  pointer-events: auto;
}

.overlay-copy-prompt {
  width: 28px;
  height: 28px;
  padding: 0;
  background: rgba(0, 0, 0, 0.7);
  border: none;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.82);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
}

.overlay-copy-prompt:hover {
  background: #3b82f6;
  color: #fff;
}

.overlay-time {
  font-size: 9px;
  color: rgba(255, 255, 255, 0.5);
}

.overlay-author {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.7);
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.overlay-author svg {
  opacity: 0.7;
}

.overlay-delete {
  width: 28px;
  height: 28px;
  background: rgba(0, 0, 0, 0.7);
  border: none;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.15s;
}

.overlay-delete:hover {
  background: #ef4444;
  color: #fff;
}

/* 底部 */
.panel-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}

.stats {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
}

.retention-tip {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: rgba(255, 180, 100, 0.7);
}

.tip {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.35);
}

/* 动画 */
.panel-enter-active,
.panel-leave-active {
  transition: all 0.25s ease;
}

.panel-enter-from,
.panel-leave-to {
  opacity: 0;
}

.panel-enter-from .history-panel,
.panel-leave-to .history-panel {
  transform: translateX(-20px);
  opacity: 0;
}

/* ========== 右键菜单 ========== */
.history-context-menu {
  position: fixed;
  z-index: 10001;
  min-width: 180px;
  background: rgba(30, 30, 34, 0.98);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 6px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
}

.context-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.85);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s;
}

.context-menu-item:hover {
  background: rgba(255, 255, 255, 0.1);
}

.context-menu-item.danger {
  color: #ef4444;
}

.context-menu-item.danger:hover {
  background: rgba(239, 68, 68, 0.15);
}

.context-menu-item.disabled {
  opacity: 0.5;
  pointer-events: none;
}

.context-menu-item svg {
  opacity: 0.7;
  flex-shrink: 0;
}

.context-menu-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.08);
  margin: 6px 0;
}

/* 右键菜单动画 */
.context-menu-enter-active,
.context-menu-leave-active {
  transition: all 0.15s ease;
}

.context-menu-enter-from,
.context-menu-leave-to {
  opacity: 0;
  transform: scale(0.95);
}

/* ========== 全屏预览模态框 ========== */
.history-preview-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.95);
  z-index: 12000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.history-preview-modal {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  max-width: 1200px;
  max-height: 90vh;
  margin: auto;
  position: relative;
}

.history-preview-modal .preview-nav-btn {
  position: absolute;
  top: 50%;
  z-index: 20;
  width: 56px;
  height: 80px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transform: translateY(-50%);
  transition: background-color 0.2s ease, opacity 0.2s ease;
}

.history-preview-modal .preview-nav-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.16);
}

.history-preview-modal .preview-nav-btn:disabled {
  opacity: 0.28;
  cursor: default;
}

.history-preview-modal .preview-nav-prev {
  left: 24px;
}

.history-preview-modal .preview-nav-next {
  right: 24px;
}

/* 关闭按钮 */
.close-preview-btn {
  position: absolute;
  top: max(16px, calc(env(safe-area-inset-top) + 16px));
  right: 16px;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 50%;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  transition: all 0.2s;
  z-index: 30;
}

.close-preview-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

/* 预览内容区域 */
.preview-content {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  position: relative;
  cursor: grab;
  padding: 20px;
}

.preview-content.dragging {
  cursor: grabbing;
}

.preview-image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transition: transform 0.1s ease-out;
  user-select: none;
  -webkit-user-drag: none;
  border-radius: 8px;
}

.preview-video {
  max-width: 100%;
  max-height: 100%;
  border-radius: 8px;
  background: #000;
}

.preview-audio {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  padding: 24px;
  background: rgba(0, 0, 0, 0.9);
  border: 1px solid rgba(59, 130, 246, 0.3);
  border-radius: 16px;
  min-width: 420px;
  box-shadow: 0 0 40px rgba(59, 130, 246, 0.2);
}

.audio-visualizer-container {
  position: relative;
  width: 400px;
  height: 280px;
  background: #000;
  border-radius: 12px;
  overflow: hidden;
}

.audio-visualizer-canvas {
  width: 100%;
  height: 100%;
  display: block;
}

.audio-center-icon {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  font-size: 32px;
  color: rgba(59, 130, 246, 0.3);
  pointer-events: none;
  text-shadow: 0 0 20px rgba(59, 130, 246, 0.5);
}

.audio-info {
  text-align: center;
  padding: 0 16px;
}

.audio-title-text {
  font-size: 16px;
  font-weight: 500;
  color: #fff;
  text-shadow: 0 0 10px rgba(59, 130, 246, 0.5);
}

.audio-player {
  width: 380px;
  max-width: 100%;
  height: 40px;
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.1);
}

/* 自定义音频播放器样式 */
.audio-player::-webkit-media-controls-panel {
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.2) 0%, rgba(99, 102, 241, 0.2) 100%);
  border-radius: 20px;
}

.audio-player::-webkit-media-controls-play-button,
.audio-player::-webkit-media-controls-mute-button {
  filter: invert(1);
}

.audio-player::-webkit-media-controls-current-time-display,
.audio-player::-webkit-media-controls-time-remaining-display {
  color: #fff;
}

/* 底部信息和操作栏 */
.preview-footer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 24px;
  background: rgba(20, 20, 22, 0.95);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.preview-info-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}

.info-tag {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.6);
  background: rgba(255, 255, 255, 0.08);
  padding: 4px 10px;
  border-radius: 4px;
}

.preview-detail-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  align-items: flex-start;
  user-select: text;
}

.preview-detail-item {
  min-width: 0;
  max-width: 320px;
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 0;
  background: transparent;
}

.preview-detail-label {
  flex: 0 0 auto;
  display: inline;
  margin: 0;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.45);
}

.preview-detail-value {
  display: inline;
  min-width: 0;
  overflow: visible;
  text-overflow: clip;
  white-space: normal;
  word-break: break-all;
  font-size: 12px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.86);
}

/* 提示词 */
.preview-prompt {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.72);
  line-height: 1.5;
  text-align: left;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: min(28vh, 220px);
  overflow-y: auto;
  padding: 0 8px 0 0;
}

.preview-prompt::-webkit-scrollbar {
  width: 4px;
}

.preview-prompt::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.25);
  border-radius: 999px;
}

/* 操作按钮组 */
.preview-actions {
  display: flex;
  gap: 8px;
  justify-content: center;
  padding-top: 8px;
  flex-wrap: wrap;
}

.preview-actions .action-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 16px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s;
}

.preview-actions .action-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}

.preview-actions .action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.preview-actions .apply-btn {
  background: #fff;
  border-color: #fff;
  color: #000;
}

.preview-actions .apply-btn:hover {
  background: #f0f0f0;
}

.preview-actions .asset-btn:hover {
  background: rgba(59, 130, 246, 0.3);
  border-color: rgba(59, 130, 246, 0.5);
}

.preview-actions .download-btn:hover {
  background: rgba(255, 255, 255, 0.2);
}

.preview-actions .delete-btn:hover {
  background: rgba(239, 68, 68, 0.6);
  border-color: rgba(239, 68, 68, 0.8);
}

/* 预览动画 */
.preview-enter-active,
.preview-leave-active {
  transition: all 0.25s ease;
}

.preview-enter-from,
.preview-leave-to {
  opacity: 0;
}

/* 响应式 */
@media (max-width: 800px) {
  .history-panel-wrapper {
    left: 20px;
    right: 20px;
    top: 20px;
    bottom: 20px;
  }
  
  .history-panel {
    width: 100%;
    max-width: 480px;
  }
  
  .preview-actions {
    flex-wrap: wrap;
  }
  
  .preview-actions .action-btn {
    flex: 1;
    min-width: 100px;
    justify-content: center;
  }
}

/* ========== 删除确认弹窗 ========== */
.delete-confirm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10100;
}

.delete-confirm-modal {
  background: linear-gradient(145deg, #1e1e22, #141417);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 20px;
  padding: 32px 40px;
  min-width: 320px;
  max-width: 400px;
  text-align: center;
  box-shadow: 
    0 25px 60px rgba(0, 0, 0, 0.5),
    0 0 0 1px rgba(255, 255, 255, 0.05) inset;
  animation: modal-scale-in 0.2s ease-out;
}

@keyframes modal-scale-in {
  from {
    opacity: 0;
    transform: scale(0.9) translateY(10px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.delete-modal-icon {
  width: 72px;
  height: 72px;
  margin: 0 auto 20px;
  background: linear-gradient(135deg, rgba(239, 68, 68, 0.15), rgba(239, 68, 68, 0.05));
  border: 1px solid rgba(239, 68, 68, 0.2);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ef4444;
}

.delete-modal-title {
  font-size: 18px;
  font-weight: 600;
  color: #ffffff;
  margin-bottom: 8px;
}

.delete-modal-desc {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 20px;
}

.delete-modal-preview {
  width: 120px;
  height: 120px;
  margin: 0 auto 24px;
  border-radius: 12px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.delete-modal-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.delete-modal-preview .preview-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
  color: rgba(255, 255, 255, 0.3);
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.05), transparent);
}

.delete-modal-actions {
  display: flex;
  gap: 12px;
}

.modal-btn {
  flex: 1;
  padding: 12px 24px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
  border: none;
}

.cancel-btn {
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.cancel-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.confirm-btn {
  background: linear-gradient(135deg, #ef4444, #dc2626);
  color: #ffffff;
  box-shadow: 0 4px 15px rgba(239, 68, 68, 0.3);
}

.confirm-btn:hover {
  background: linear-gradient(135deg, #f87171, #ef4444);
  transform: translateY(-1px);
  box-shadow: 0 6px 20px rgba(239, 68, 68, 0.4);
}

.confirm-btn:active {
  transform: translateY(0);
}

/* 弹窗动画 */
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: all 0.2s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}

.modal-fade-enter-from .delete-confirm-modal,
.modal-fade-leave-to .delete-confirm-modal {
  transform: scale(0.9) translateY(10px);
}
</style>

<!-- 白昼模式样式（非 scoped） -->
<style>
/* ========================================
   HistoryPanel 白昼模式样式适配
   ======================================== */

/* 全屏模式容器 */
:root.canvas-theme-light .history-panel-wrapper.fullscreen {
  background: rgba(255, 255, 255, 0.85) !important;
}

/* 面板背景 */
:root.canvas-theme-light .history-panel {
  background: var(--canvas-bg-secondary) !important;
  border-color: var(--canvas-border-subtle) !important;
  box-shadow:
    0 24px 80px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.03) inset !important;
}

/* 头部 */
:root.canvas-theme-light .history-panel .panel-header {
  border-bottom-color: var(--canvas-border-subtle) !important;
}

:root.canvas-theme-light .history-panel .header-title {
  color: var(--canvas-text-primary) !important;
}

:root.canvas-theme-light .history-panel .header-title svg {
  color: var(--canvas-text-secondary) !important;
}

:root.canvas-theme-light .history-panel .header-btn {
  color: var(--canvas-text-tertiary) !important;
}

:root.canvas-theme-light .history-panel .header-btn:hover {
  background: var(--canvas-bg-tertiary) !important;
  color: var(--canvas-text-primary) !important;
}

:root.canvas-theme-light .history-panel .header-btn.active {
  background: rgba(59, 130, 246, 0.12) !important;
  color: #3b82f6 !important;
}

:root.canvas-theme-light .history-panel .close-btn {
  color: var(--canvas-text-tertiary) !important;
}

:root.canvas-theme-light .history-panel .close-btn:hover {
  background: var(--canvas-bg-tertiary) !important;
  color: var(--canvas-text-primary) !important;
}

/* 批量操作栏 */
:root.canvas-theme-light .history-panel .batch-action-bar {
  background: rgba(59, 130, 246, 0.06) !important;
  border-bottom-color: rgba(59, 130, 246, 0.15) !important;
}

:root.canvas-theme-light .history-panel .select-all-btn {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .history-panel .select-all-btn:hover {
  background: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .history-panel .select-count {
  color: rgba(0, 0, 0, 0.7) !important;
}

:root.canvas-theme-light .history-panel .batch-download-btn {
  background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%) !important;
}

/* 文件类型筛选 */
:root.canvas-theme-light .history-panel .history-filters {
  border-bottom-color: var(--canvas-border-subtle) !important;
}

:root.canvas-theme-light .history-panel .type-filter {
  border-bottom-color: rgba(0, 0, 0, 0.04) !important;
}

:root.canvas-theme-light .history-panel .type-btn {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.06) !important;
  color: rgba(0, 0, 0, 0.6) !important;
}

:root.canvas-theme-light .history-panel .type-btn:hover {
  background: rgba(0, 0, 0, 0.06) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .history-panel .type-btn.active {
  background: rgba(0, 0, 0, 0.08) !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .history-panel .type-count {
  background: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .history-panel .type-btn.active .type-count {
  background: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

/* 搜索栏 */
:root.canvas-theme-light .history-panel .search-bar {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .history-panel .search-bar:focus-within {
  border-color: rgba(0, 0, 0, 0.15) !important;
  background: rgba(0, 0, 0, 0.04) !important;
}

:root.canvas-theme-light .history-panel .search-bar svg {
  color: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .history-panel .search-input {
  color: #1c1917 !important;
}

:root.canvas-theme-light .history-panel .search-input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

:root.canvas-theme-light .history-panel .search-clear {
  color: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .history-panel .search-clear:hover {
  color: rgba(0, 0, 0, 0.7) !important;
}

/* 历史记录列表滚动条 */
:root.canvas-theme-light .history-panel .history-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.12) !important;
}

/* 骨架屏 */
:root.canvas-theme-light .history-panel .skeleton-card {
  background: linear-gradient(90deg, #f0f0f0 25%, #e8e8e8 50%, #f0f0f0 75%) !important;
}

/* 加载状态 */
:root.canvas-theme-light .history-panel .loading-state {
  color: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .history-panel .spinner {
  border-color: rgba(0, 0, 0, 0.1) !important;
  border-top-color: rgba(0, 0, 0, 0.6) !important;
}

/* 空状态 */
:root.canvas-theme-light .history-panel .empty-state p {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .history-panel .empty-icon {
  color: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .history-panel .empty-hint {
  color: rgba(0, 0, 0, 0.35) !important;
}

:root.canvas-theme-light .history-panel .empty-hint.retention {
  color: rgba(180, 120, 60, 0.7) !important;
}

/* 历史记录卡片 */
:root.canvas-theme-light .history-panel .history-card {
  background: #fafafa !important;
}

:root.canvas-theme-light .history-panel .history-card:hover {
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .history-panel .history-card.selected {
  box-shadow: 0 0 0 3px #3b82f6, 0 4px 12px rgba(59, 130, 246, 0.2) !important;
}

:root.canvas-theme-light .history-panel .history-card.selected::after {
  background: rgba(59, 130, 246, 0.08) !important;
}

/* 复选框 */
:root.canvas-theme-light .history-panel .select-checkbox {
  background: rgba(255, 255, 255, 0.9) !important;
  border-color: rgba(0, 0, 0, 0.3) !important;
}

:root.canvas-theme-light .history-panel .select-checkbox:hover {
  border-color: #3b82f6 !important;
  background: rgba(59, 130, 246, 0.1) !important;
}

:root.canvas-theme-light .history-panel .select-checkbox.checked {
  background: #3b82f6 !important;
  border-color: #3b82f6 !important;
}

/* 卡片占位符 */
:root.canvas-theme-light .history-panel .card-placeholder {
  background: linear-gradient(135deg, #f0f0f0 0%, #e8e8e8 100%) !important;
}

:root.canvas-theme-light .history-panel .card-placeholder.image {
  background: linear-gradient(135deg, #e0e8f0 0%, #d8e0e8 100%) !important;
}

:root.canvas-theme-light .history-panel .card-placeholder.video {
  background: linear-gradient(135deg, #ece0f0 0%, #e4d8e8 100%) !important;
}

:root.canvas-theme-light .history-panel .placeholder-icon {
  color: rgba(0, 0, 0, 0.3) !important;
}

:root.canvas-theme-light .history-panel .placeholder-text {
  color: rgba(0, 0, 0, 0.35) !important;
}

/* 视频标识 */
:root.canvas-theme-light .history-panel .video-badge {
  background: rgba(0, 0, 0, 0.6) !important;
}

/* 悬停信息遮罩 */
:root.canvas-theme-light .history-panel .hover-overlay {
  background: linear-gradient(to top, rgba(255, 255, 255, 0.95) 0%, rgba(255, 255, 255, 0.7) 50%, transparent 100%) !important;
}

:root.canvas-theme-light .history-panel .overlay-model {
  color: #1c1917 !important;
  background: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .history-panel .overlay-prompt-full {
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .history-panel .overlay-prompt-full::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.22) !important;
}

:root.canvas-theme-light .history-panel .overlay-time {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .history-panel .overlay-author {
  color: rgba(0, 0, 0, 0.6) !important;
  border-top-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .history-panel .overlay-delete {
  background: rgba(255, 255, 255, 0.9) !important;
  color: rgba(0, 0, 0, 0.6) !important;
}

:root.canvas-theme-light .history-panel .overlay-copy-prompt {
  background: rgba(255, 255, 255, 0.9) !important;
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .history-panel .overlay-copy-prompt:hover {
  background: #3b82f6 !important;
  color: #fff !important;
}

:root.canvas-theme-light .history-panel .overlay-delete:hover {
  background: #ef4444 !important;
  color: #fff !important;
}

/* 底部 */
:root.canvas-theme-light .history-panel .panel-footer {
  border-top-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .history-panel .stats {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .history-panel .retention-tip {
  color: rgba(180, 120, 60, 0.8) !important;
}

:root.canvas-theme-light .history-panel .tip {
  color: rgba(0, 0, 0, 0.4) !important;
}

/* 右键菜单 */
:root.canvas-theme-light .history-context-menu {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .history-context-menu .context-menu-item {
  color: rgba(0, 0, 0, 0.8) !important;
}

:root.canvas-theme-light .history-context-menu .context-menu-item:hover {
  background: rgba(0, 0, 0, 0.05) !important;
}

:root.canvas-theme-light .history-context-menu .context-menu-item.danger {
  color: #ef4444 !important;
}

:root.canvas-theme-light .history-context-menu .context-menu-item.danger:hover {
  background: rgba(239, 68, 68, 0.08) !important;
}

:root.canvas-theme-light .history-context-menu .context-menu-divider {
  background: rgba(0, 0, 0, 0.06) !important;
}

/* 全屏预览 */
:root.canvas-theme-light .history-preview-overlay {
  background: rgba(255, 255, 255, 0.98) !important;
}

:root.canvas-theme-light .history-preview-modal .close-preview-btn {
  background: rgba(0, 0, 0, 0.06) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.6) !important;
}

:root.canvas-theme-light .history-preview-modal .close-preview-btn:hover {
  background: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .history-preview-modal .preview-audio {
  background: rgba(59, 130, 246, 0.04) !important;
  border-color: rgba(59, 130, 246, 0.2) !important;
}

:root.canvas-theme-light .history-preview-modal .audio-title-text {
  color: #1c1917 !important;
  text-shadow: none !important;
}

/* 底部信息栏 */
:root.canvas-theme-light .history-preview-modal .preview-footer {
  background: rgba(250, 250, 252, 0.98) !important;
  border-top-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .history-preview-modal .info-tag {
  color: rgba(0, 0, 0, 0.6) !important;
  background: rgba(0, 0, 0, 0.05) !important;
}

:root.canvas-theme-light .history-preview-modal .preview-detail-label {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .history-preview-modal .preview-detail-value {
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .history-preview-modal .preview-prompt {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .history-preview-modal .preview-actions .action-btn {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
  color: rgba(0, 0, 0, 0.7) !important;
}

:root.canvas-theme-light .history-preview-modal .preview-actions .action-btn:hover {
  background: rgba(0, 0, 0, 0.08) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .history-preview-modal .preview-actions .apply-btn {
  background: #1c1917 !important;
  border-color: #1c1917 !important;
  color: #fff !important;
}

:root.canvas-theme-light .history-preview-modal .preview-actions .apply-btn:hover {
  background: #292524 !important;
}

:root.canvas-theme-light .history-preview-modal .preview-actions .asset-btn:hover {
  background: rgba(59, 130, 246, 0.1) !important;
  border-color: rgba(59, 130, 246, 0.3) !important;
}

:root.canvas-theme-light .history-preview-modal .preview-actions .delete-btn:hover {
  background: rgba(239, 68, 68, 0.1) !important;
  border-color: rgba(239, 68, 68, 0.3) !important;
  color: #ef4444 !important;
}

/* 删除确认弹窗 */
:root.canvas-theme-light .delete-confirm-overlay {
  background: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .delete-confirm-modal {
  background: linear-gradient(145deg, #ffffff, #fafafa) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 
    0 25px 60px rgba(0, 0, 0, 0.15),
    0 0 0 1px rgba(0, 0, 0, 0.03) inset !important;
}

:root.canvas-theme-light .delete-confirm-modal .delete-modal-icon {
  background: linear-gradient(135deg, rgba(239, 68, 68, 0.08), rgba(239, 68, 68, 0.03)) !important;
  border-color: rgba(239, 68, 68, 0.15) !important;
}

:root.canvas-theme-light .delete-confirm-modal .delete-modal-title {
  color: #1c1917 !important;
}

:root.canvas-theme-light .delete-confirm-modal .delete-modal-desc {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .delete-confirm-modal .delete-modal-preview {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .delete-confirm-modal .preview-placeholder {
  background: linear-gradient(135deg, rgba(0, 0, 0, 0.03), transparent) !important;
  color: rgba(0, 0, 0, 0.25) !important;
}

:root.canvas-theme-light .delete-confirm-modal .cancel-btn {
  background: rgba(0, 0, 0, 0.04) !important;
  color: rgba(0, 0, 0, 0.7) !important;
  border: 1px solid rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .delete-confirm-modal .cancel-btn:hover {
  background: rgba(0, 0, 0, 0.08) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .delete-confirm-modal .confirm-btn {
  background: linear-gradient(135deg, #ef4444, #dc2626) !important;
}
</style>
