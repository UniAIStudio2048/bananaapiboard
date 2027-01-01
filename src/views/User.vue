<script setup>
import { t as translateUi, currentLanguage as uiLanguage } from '@/i18n'

import { openCheckout } from '@/utils/openCheckout'
import CheckoutOrders from '@/components/payment/CheckoutOrders.vue'
import { streamVideo as vStreamVideo } from '@/directives/streamVideo'
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from '@/i18n'
import { redeemVoucher, invalidateMeCache } from '@/api/client'
import { getMyWorks, getMyPurchases, getMyIncome, deleteWork, toggleWorkVisibility } from '@/api/community'
import { buildStreamDownloadPath } from '@/api/downloadRouting'
import CachedImage from '@/components/CachedImage.vue'
import { getTheme, setTheme, toggleTheme as toggleThemeUtil, themes } from '@/utils/theme'
import { getTenantHeaders, getModelDisplayName, getApiUrl, getMediaUrl, getRechargeLimits, useTenantConfigVersion, isInviteRewardAfterFirstPayment } from '@/config/tenant'
import { formatPoints, formatBalance } from '@/utils/format'
import { getHistoryImageDisplayUrl, makeHistoryImagePlaceholder } from '@/utils/historyImageDisplay'
import { getHistoryAspectRatioStyle } from '@/utils/historyAspectRatio'
import { getHistoryImageDownloadFilename, getHistoryImageShortcutAction } from '@/utils/historyImageDownload'
import { buildHistoryMediaDetails, enrichHistoryMediaDetails } from '@/utils/historyMediaDetails'
import { toPointsNumber, getTotalUserPoints, getPermanentUserPoints, getAllocatedPermanentPoints, getDisplayedPackagePoints } from '@/utils/points'
import { getPointsLedgerTypeText } from '@/utils/pointsLedger'
import { normalizePointsSources, getPointsSourcesMaxTotal } from '@/utils/pointsSources'
import { useCurrencyDisplay } from '@/utils/currencyDisplay'

const { t } = useI18n()
const { formatMoney, symbol: currencySymbol, unitLabel: currencyUnitLabel } = useCurrencyDisplay()

const route = useRoute()
const tenantConfigVersion = useTenantConfigVersion()
const inviteRewardAfterFirstPayment = computed(() => { void tenantConfigVersion.value; return isInviteRewardAfterFirstPayment() })

// 获取交易类型文字（使用i18n翻译）
const getTransactionTypeText = (type) => {
  return getPointsLedgerTypeText(type, t)
}

const token = localStorage.getItem('token')
const me = ref(null)
const ledger = ref([])
const invite = ref({ invite_code: '', uses: [] })
const error = ref('')
const stats = ref(null)
const recentImages = ref([])
const recentVideos = ref([]) // 视频作品
const loading = ref(true)
const pointsTrend = ref([])
const pointsSources = ref([])
const activeTab = ref('overview') // overview, images, videos, points, invite, settings
const generationRecordTab = ref('images') // images, videos

// 积分统计（分类）
const pointsStats = ref({
  permanent: { earned: 0, spent: 0, balance: 0, transactions: [] },
  package: { earned: 0, spent: 0, balance: 0, transactions: [] }
})
const pointsStatsTab = ref('all') // all, permanent, package
const normalizedPointsSources = computed(() => normalizePointsSources(pointsSources.value))
const pointsSourcesMaxTotal = computed(() => getPointsSourcesMaxTotal(normalizedPointsSources.value))

// 无限滚动相关（图片）
const imagesPage = ref(0)
const imagesLimit = ref(20)
const imagesTotal = ref(0)
const imagesHasMore = ref(true)
const imagesLoading = ref(false)

// 无限滚动相关（视频）
const videosPage = ref(0)
const videosLimit = ref(20)
const videosTotal = ref(0)
const videosHasMore = ref(true)
const videosLoading = ref(false)

// 图片筛选相关
const imageFilter = ref({
  rating: 0, // 0=全部, 1-5=具体星级
  keyword: '', // 关键词搜索（提示词/备注）
  dateFrom: '',
  dateTo: '',
  sortBy: 'date',
  sortOrder: 'desc'
})
const imageSelectMode = ref(false)
const selectedImages = ref(new Set())
const imageDownloading = ref(false)

// 视频筛选相关
const videoFilter = ref({
  rating: 0, // 0=全部, 1-5=具体星级
  keyword: '', // 关键词搜索（提示词/备注）
  dateFrom: '',
  dateTo: '',
  sortBy: 'date',
  sortOrder: 'desc'
})
const videoSelectMode = ref(false)
const selectedVideos = ref(new Set())
const videoDownloading = ref(false)

// 备注编辑
const editingNote = ref(null) // { type: 'image'|'video', id: string, note: string }
const noteInput = ref('')

// 签到相关
const checkinStatus = ref({
  hasCheckedInToday: false,
  totalDays: 0,
  consecutiveDays: 0,
  todayDate: ''
})
const checkinLoading = ref(false)

// 设置相关
const showSettingsModal = ref(false)
const settingsTab = ref('profile') // profile, password, theme
const profileForm = ref({ username: '', email: '' })
const passwordForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })
const saveLoading = ref(false)
const successMessage = ref('')
const errorMessage = ref('')

// 图片查看
const showImageModal = ref(false)
const selectedImage = ref(null)
const historyImageDownloadDirectoryHandle = ref(null)
const historyImageSaving = ref(false)
const HISTORY_IMAGE_DOWNLOAD_DB = 'banana-history-image-download'
const HISTORY_IMAGE_DOWNLOAD_STORE = 'handles'
const HISTORY_IMAGE_DOWNLOAD_DIRECTORY_KEY = 'image-preview-directory'

// 视频查看
const showVideoModal = ref(false)
const selectedVideo = ref(null)
const videoPlayerRef = ref(null)

// 主题
const currentTheme = ref(getTheme())

// 兑换券相关
const showVoucherModal = ref(false)
const voucherCode = ref('')
const voucherLoading = ref(false)
const voucherError = ref('')
const voucherSuccess = ref('')
const externalLinkConfig = ref({
  enabled: false,
  get button_text() { return translateUi('voucher.getVoucher') },
  url: '',
  open_in_new_tab: true
})

// 邀请进度奖励相关
const inviteProgress = ref({
  invite_count: 0,
  milestones: [],
  claimed_milestones: []
})

// 余额划转相关
const showTransferModal = ref(false)

// 返利中心相关
const referralStats = ref({ available: 0, total_earned: 0, pending: 0, withdrawn: 0, transferred: 0, invitee_count: 0 })
const referralRecords = ref([])
const referralWithdrawals = ref([])
const referralActionAmount = ref('')
const referralAlipayName = ref('')
const referralAlipayAccount = ref('')
const referralSubmitting = ref(false)

// 我的社区相关
const communitySubTab = ref('works') // works, purchases, income
const communityWorksFilter = ref('') // '' = 全部, pending, approved, rejected
const communityWorks = ref([])
const communityWorksTotal = ref(0)
const communityWorksPage = ref(1)
const communityWorksLoading = ref(false)
const communityPurchases = ref([])
const communityPurchasesTotal = ref(0)
const communityPurchasesPage = ref(1)
const communityPurchasesLoading = ref(false)
const communityIncome = ref({ total_income: 0, records: [], total: 0 })
const communityIncomePage = ref(1)
const communityIncomeLoading = ref(false)

// 余额划转相关（原有）
const transferForm = ref({ amount: '' })
const transferLoading = ref(false)
const transferError = ref('')
const transferSuccess = ref('')
const exchangeRate = ref(10)

// 积分转让相关
const pointsTransferForm = ref({
  recipientQuery: '',         // 收款人搜索输入
  selectedRecipient: null,    // 已选择的收款人 { id, username, email }
  amount: null,               // 转让金额
  memo: '',                   // 备注
  recipientError: '',         // 收款人错误提示
  amountError: ''             // 金额错误提示
})
const recipientSuggestions = ref([])  // 用户搜索建议列表
const transferring = ref(false)        // 转账进行中
let searchTimeout = null               // 防抖计时器
const showTransferConfirmModal = ref(false)  // 显示转账确认弹窗

// 充值相关
const showRechargeModal = ref(false)
const rechargeAmount = ref('')
const rechargeCustomAmount = ref('')

const rechargeLoading = ref(false)
const rechargeError = ref('')

const quickAmounts = [300, 500, 1000, 5000, 10000] // 单位：分
const rechargeCards = ref([]) // 充值卡片列表
const selectedRechargeCard = ref(null) // 选中的充值卡片
const rechargeLimits = computed(() => getRechargeLimits())

// 账单中心相关
const billOrders = ref([])
const billLoading = ref(false)
const billPage = ref(1)
const billTotal = ref(0)
const refreshingBalance = ref(false)
let meRequest = 0, billRequest = 0
let rechargeTimers = []
const sameSession = () => token === localStorage.getItem('token')

// 转让结果 Toast 通知相关
const transferToast = ref({
  show: false,
  type: 'success', // success | error
  title: '',
  message: '',
  icon: ''
})
let transferToastTimer = null

// 显示转让结果 Toast 通知
function showTransferToast(type, title, message, duration = 3000) {
  if (transferToastTimer) {
    clearTimeout(transferToastTimer)
  }
  transferToast.value = {
    show: true,
    type,
    title,
    message,
    icon: type === 'success' ? '🎉' : '❌'
  }
  transferToastTimer = setTimeout(() => {
    transferToast.value.show = false
  }, duration)
}

// 关闭转让结果 Toast
function closeTransferToast() {
  transferToast.value.show = false
  if (transferToastTimer) {
    clearTimeout(transferToastTimer)
  }
}

// 获取模型显示名称（图片）
const getImageModelName = (modelKey) => {
  if (modelKey && typeof modelKey === 'object') {
    return modelKey.model_display_name || modelKey.modelDisplayName || getImageModelName(modelKey.model)
  }
  const customName = getModelDisplayName(modelKey, 'image')
  if (customName) return customName
  
  // 默认名称
  const defaultNames = {
    'nano-banana': 'Nano Banana',
    'nano-banana-hd': 'Nano Banana HD',
    'nano-banana-2': 'Nano Banana 2'
  }
  return defaultNames[modelKey] || translateUi('uiMessages.m0a9156766e0a')
}

// 获取模型显示名称（视频）
const getVideoModelName = (modelKey) => {
  if (modelKey && typeof modelKey === 'object') {
    return modelKey.model_display_name || modelKey.modelDisplayName || getVideoModelName(modelKey.model)
  }
  const customName = getModelDisplayName(modelKey, 'video')
  if (customName) return customName
  
  // 默认名称
  const defaultNames = {
    'sora-2': 'Sora 2',
    'sora-2-pro': 'Sora 2 Pro',
    'veo3.1-components': 'VEO 3.1',
    'veo3.1': translateUi('uiMessages.md16c42eba9bb'),
    'veo3.1-pro': 'VEO 3.1 Pro'
  }
  return defaultNames[modelKey] || translateUi('uiMessages.m0a9156766e0a')
}

const generationHistorySpaceQuery = 'spaceType=all'

async function load() {
  const request = ++meRequest
  refreshingBalance.value = false
  error.value = ''
  loading.value = true
  try {
    const headers = { ...getTenantHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    
    // 并行请求所有数据
    const [meRes, ledgerRes, inviteRes, statsRes, imagesRes, videosRes, trendRes, sourcesRes, checkinRes, pointsStatsRes, inviteProgressRes] = await Promise.all([
      fetch(getApiUrl('/api/user/me'), { headers, cache: 'no-store' }),
      fetch(getApiUrl('/api/user/points'), { headers }),
      fetch(getApiUrl('/api/user/invite-code'), { headers }),
      fetch(getApiUrl('/api/user/stats'), { headers }),
      fetch(getApiUrl(`/api/user/recent-images?limit=${imagesLimit.value}&offset=0&${generationHistorySpaceQuery}`), { headers }),
      fetch(getApiUrl(`/api/user/recent-videos?limit=${videosLimit.value}&offset=0&${generationHistorySpaceQuery}`), { headers }),
      fetch(getApiUrl('/api/user/points-trend?days=7'), { headers }),
      fetch(getApiUrl('/api/user/points-sources'), { headers }),
      fetch(getApiUrl('/api/user/checkin-status'), { headers }),
      fetch(getApiUrl('/api/user/points-stats'), { headers }),
      fetch(getApiUrl('/api/invite/progress'), { headers })
    ])
    
    if (!meRes.ok) throw new Error('unauth')
    
    const profile = await meRes.json()
    if (request === meRequest && sameSession()) {
      me.value = profile
      profileForm.value = { username: profile.username, email: profile.email }
    }
    
    if (ledgerRes.ok) ledger.value = (await ledgerRes.json()).ledger
    if (inviteRes.ok) invite.value = await inviteRes.json()
    if (inviteProgressRes.ok) inviteProgress.value = await inviteProgressRes.json()
    if (statsRes.ok) stats.value = await statsRes.json()
    if (imagesRes.ok) {
      const data = await imagesRes.json()
      recentImages.value = data.images
      imagesTotal.value = data.total || 0
      imagesHasMore.value = data.hasMore || false
    }
    if (videosRes.ok) {
      const data = await videosRes.json()
      recentVideos.value = data.videos
      videosTotal.value = data.total || 0
      videosHasMore.value = data.hasMore || false
    }
    if (trendRes.ok) pointsTrend.value = (await trendRes.json()).trend
    if (sourcesRes.ok) {
      const data = await sourcesRes.json()
      pointsSources.value = Array.isArray(data.sources) ? data.sources : []
    }
    if (checkinRes.ok) checkinStatus.value = await checkinRes.json()
    if (pointsStatsRes.ok) pointsStats.value = (await pointsStatsRes.json()).stats
    
  } catch (e) {
    error.value = translateUi('uiMessages.m0f9346d56868')
  } finally {
    loading.value = false
  }
}

// 构建图片筛选URL参数
function buildImageFilterParams() {
  const params = new URLSearchParams()
  params.set('limit', imagesLimit.value.toString())
  params.set('spaceType', 'all')
  
  if (imageFilter.value.rating > 0) params.set('rating', imageFilter.value.rating.toString())
  if (imageFilter.value.keyword && imageFilter.value.keyword.trim()) params.set('keyword', imageFilter.value.keyword.trim())
  if (imageFilter.value.dateFrom) params.set('dateFrom', new Date(imageFilter.value.dateFrom).getTime().toString())
  if (imageFilter.value.dateTo) params.set('dateTo', new Date(imageFilter.value.dateTo + 'T23:59:59').getTime().toString())
  if (imageFilter.value.sortBy) params.set('sortBy', imageFilter.value.sortBy)
  if (imageFilter.value.sortOrder) params.set('sortOrder', imageFilter.value.sortOrder)
  
  return params
}

// 构建视频筛选URL参数
function buildVideoFilterParams() {
  const params = new URLSearchParams()
  params.set('limit', videosLimit.value.toString())
  params.set('spaceType', 'all')
  
  if (videoFilter.value.rating > 0) params.set('rating', videoFilter.value.rating.toString())
  if (videoFilter.value.keyword && videoFilter.value.keyword.trim()) params.set('keyword', videoFilter.value.keyword.trim())
  if (videoFilter.value.dateFrom) params.set('dateFrom', new Date(videoFilter.value.dateFrom).getTime().toString())
  if (videoFilter.value.dateTo) params.set('dateTo', new Date(videoFilter.value.dateTo + 'T23:59:59').getTime().toString())
  if (videoFilter.value.sortBy) params.set('sortBy', videoFilter.value.sortBy)
  if (videoFilter.value.sortOrder) params.set('sortOrder', videoFilter.value.sortOrder)
  
  return params
}

// 加载图片（带筛选）
async function loadImages(reset = false) {
  if (imagesLoading.value) return
  
  imagesLoading.value = true
  try {
    const headers = { ...getTenantHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    const params = buildImageFilterParams()
    const offset = reset ? 0 : recentImages.value.length
    params.set('offset', offset.toString())
    
    const res = await fetch(getApiUrl(`/api/user/recent-images?${params.toString()}`), { headers })
    
    if (res.ok) {
      const data = await res.json()
      if (reset) {
        recentImages.value = data.images
        selectedImages.value = new Set()
      } else {
        recentImages.value = [...recentImages.value, ...data.images]
      }
      imagesTotal.value = data.total || 0
      imagesHasMore.value = data.hasMore || false
    }
  } catch (e) {
    console.error('加载图片失败:', e)
  } finally {
    imagesLoading.value = false
  }
}

// 加载更多图片
async function loadMoreImages() {
  if (!imagesHasMore.value) return
  await loadImages(false)
}

// 加载视频（带筛选）
async function loadVideos(reset = false) {
  if (videosLoading.value) return
  
  videosLoading.value = true
  try {
    const headers = { ...getTenantHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) }
    const params = buildVideoFilterParams()
    const offset = reset ? 0 : recentVideos.value.length
    params.set('offset', offset.toString())
    
    const res = await fetch(getApiUrl(`/api/user/recent-videos?${params.toString()}`), { headers })
    
    if (res.ok) {
      const data = await res.json()
      if (reset) {
        recentVideos.value = data.videos
        selectedVideos.value = new Set()
      } else {
        recentVideos.value = [...recentVideos.value, ...data.videos]
      }
      videosTotal.value = data.total || 0
      videosHasMore.value = data.hasMore || false
    }
  } catch (e) {
    console.error('加载视频失败:', e)
  } finally {
    videosLoading.value = false
  }
}

// 加载更多视频
async function loadMoreVideos() {
  if (!videosHasMore.value) return
  await loadVideos(false)
}

// 应用图片筛选
async function applyImageFilter() {
  await loadImages(true)
}

// 应用视频筛选
async function applyVideoFilter() {
  await loadVideos(true)
}

// 重置图片筛选
async function resetImageFilter() {
  imageFilter.value = {
    rating: 0,
    keyword: '',
    dateFrom: '',
    dateTo: '',
    sortBy: 'date',
    sortOrder: 'desc'
  }
  await loadImages(true)
}

// 重置视频筛选
async function resetVideoFilter() {
  videoFilter.value = {
    rating: 0,
    keyword: '',
    dateFrom: '',
    dateTo: '',
    sortBy: 'date',
    sortOrder: 'desc'
  }
  await loadVideos(true)
}

// 切换图片选择模式
function toggleImageSelectMode() {
  imageSelectMode.value = !imageSelectMode.value
  if (!imageSelectMode.value) {
    selectedImages.value = new Set()
  }
}

// 切换视频选择模式
function toggleVideoSelectMode() {
  videoSelectMode.value = !videoSelectMode.value
  if (!videoSelectMode.value) {
    selectedVideos.value = new Set()
  }
}

// 选择/取消选择图片
function toggleImageSelection(imageId) {
  const newSet = new Set(selectedImages.value)
  if (newSet.has(imageId)) {
    newSet.delete(imageId)
  } else {
    newSet.add(imageId)
  }
  selectedImages.value = newSet
}

// 选择/取消选择视频
function toggleVideoSelection(videoId) {
  const newSet = new Set(selectedVideos.value)
  if (newSet.has(videoId)) {
    newSet.delete(videoId)
  } else {
    newSet.add(videoId)
  }
  selectedVideos.value = newSet
}

// 全选/取消全选图片
function toggleAllImages() {
  if (selectedImages.value.size === recentImages.value.length) {
    selectedImages.value = new Set()
  } else {
    selectedImages.value = new Set(recentImages.value.map(img => img.id))
  }
}

// 全选/取消全选视频
function toggleAllVideos() {
  const completedVideos = recentVideos.value.filter(v => v.video_url)
  if (selectedVideos.value.size === completedVideos.length) {
    selectedVideos.value = new Set()
  } else {
    selectedVideos.value = new Set(completedVideos.map(v => v.id))
  }
}

// 生成安全的文件名
function sanitizeFilename(name) {
  return name.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_').substring(0, 100)
}

// 下载单个文件
async function downloadFile(url, filename) {
  try {
    const { smartDownload } = await import('@/api/client')
    await smartDownload(url, filename)
  } catch (e) {
    console.error('下载失败:', e)
  }
}

// 批量下载图片
async function batchDownloadImages() {
  if (selectedImages.value.size === 0) {
    showToast(translateUi('uiMessages.m9b6ff97d4200'), 'error')
    return
  }
  
  imageDownloading.value = true
  const selectedList = recentImages.value.filter(img => selectedImages.value.has(img.id))
  
  try {
    for (let i = 0; i < selectedList.length; i++) {
      const img = selectedList[i]
      // 如果有备注，使用备注作为文件名；否则使用默认名称
      let filename
      if (img.note && img.note.trim()) {
        filename = `${sanitizeFilename(img.note)}.png`
      } else {
        filename = `image-${img.id.substring(0, 8)}.png`
      }
      
      await downloadFile(getMediaUrl(img.url), filename)
      
      // 短暂延迟，避免同时下载太多文件
      if (i < selectedList.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    }
    
    showToast(translateUi('uiMessages.mccb2d712d590', { value1: (selectedList.length) }), 'success')
    imageSelectMode.value = false
    selectedImages.value = new Set()
  } catch (e) {
    showToast(translateUi('uiMessages.mf5cfbf6b4244'), 'error')
  } finally {
    imageDownloading.value = false
  }
}

// 批量下载视频
async function batchDownloadVideos() {
  if (selectedVideos.value.size === 0) {
    showToast(translateUi('uiMessages.mad052fe3b79a'), 'error')
    return
  }
  
  videoDownloading.value = true
  const selectedList = recentVideos.value.filter(v => selectedVideos.value.has(v.id) && v.video_url)
  
  try {
    for (let i = 0; i < selectedList.length; i++) {
      const video = selectedList[i]
      // 如果有备注，使用备注作为文件名；否则使用默认名称
      let filename
      if (video.note && video.note.trim()) {
        filename = `${sanitizeFilename(video.note)}.mp4`
      } else {
        filename = `video-${video.id.substring(0, 8)}.mp4`
      }
      
      await downloadFile(getMediaUrl(video.video_url), filename)
      
      // 短暂延迟，避免同时下载太多文件
      if (i < selectedList.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    }
    
    showToast(translateUi('uiMessages.m99d6817c5bc1', { value1: (selectedList.length) }), 'success')
    videoSelectMode.value = false
    selectedVideos.value = new Set()
  } catch (e) {
    showToast(translateUi('uiMessages.mf5cfbf6b4244'), 'error')
  } finally {
    videoDownloading.value = false
  }
}

// 更新图片星标
async function updateImageRating(imageId, rating) {
  try {
    const headers = { 
      ...getTenantHeaders(), 
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl(`/api/images/history/${imageId}`), {
      method: 'PUT',
      headers,
      body: JSON.stringify({ rating })
    })
    
    if (res.ok) {
      // 更新本地数据
      const idx = recentImages.value.findIndex(img => img.id === imageId)
      if (idx !== -1) {
        recentImages.value[idx].rating = rating
      }
      showToast(rating > 0 ? translateUi('uiMessages.m3d66d184d134') : translateUi('uiMessages.m9b9f6672bb6b'), 'success')
    }
  } catch (e) {
    console.error('更新星标失败:', e)
    showToast(translateUi('uiMessages.mec99e5c45d64'), 'error')
  }
}

// 更新视频星标
async function updateVideoRating(videoId, rating) {
  try {
    const headers = {
      ...getTenantHeaders(),
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl(`/api/videos/history/${videoId}`), {
      method: 'PUT',
      headers,
      body: JSON.stringify({ rating })
    })
    
    if (res.ok) {
      // 更新本地数据
      const idx = recentVideos.value.findIndex(v => v.id === videoId)
      if (idx !== -1) {
        recentVideos.value[idx].rating = rating
      }
      showToast(rating > 0 ? translateUi('uiMessages.m3d66d184d134') : translateUi('uiMessages.m9b9f6672bb6b'), 'success')
    }
  } catch (e) {
    console.error('更新星标失败:', e)
    showToast(translateUi('uiMessages.mec99e5c45d64'), 'error')
  }
}

// 开始编辑备注
function startEditNote(type, id, currentNote) {
  editingNote.value = { type, id }
  noteInput.value = currentNote || ''
}

// 保存备注
async function saveNote() {
  if (!editingNote.value) return
  
  const { type, id } = editingNote.value
  const note = noteInput.value.trim()
  
  try {
    const headers = { 
      ...getTenantHeaders(), 
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const url = getApiUrl(type === 'image' ? `/api/images/history/${id}` : `/api/videos/history/${id}`)
    
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ note })
    })
    
    if (res.ok) {
      // 更新本地数据
      if (type === 'image') {
        const idx = recentImages.value.findIndex(img => img.id === id)
        if (idx !== -1) {
          recentImages.value[idx].note = note
        }
      } else {
        const idx = recentVideos.value.findIndex(v => v.id === id)
        if (idx !== -1) {
          recentVideos.value[idx].note = note
        }
      }
      showToast(translateUi('uiMessages.m2d59e320f223'), 'success')
      editingNote.value = null
      noteInput.value = ''
    }
  } catch (e) {
    console.error('保存备注失败:', e)
    showToast(translateUi('errors.saveFailed'), 'error')
  }
}

// 取消编辑备注
function cancelEditNote() {
  editingNote.value = null
  noteInput.value = ''
}

// 监听滚动事件实现无限滚动（图片）
function handleScroll(event) {
  const element = event.target
  const scrollBottom = element.scrollHeight - element.scrollTop - element.clientHeight
  
  // 距离底部100px时加载更多
  if (scrollBottom < 100 && !imagesLoading.value && imagesHasMore.value) {
    loadMoreImages()
  }
}

// 监听滚动事件实现无限滚动（视频）
function handleVideoScroll(event) {
  const element = event.target
  const scrollBottom = element.scrollHeight - element.scrollTop - element.clientHeight
  
  // 距离底部100px时加载更多
  if (scrollBottom < 100 && !videosLoading.value && videosHasMore.value) {
    loadMoreVideos()
  }
}

function copyInvite() {
  const url = `${location.origin}/?invite=${invite.value.invite_code}`
  navigator.clipboard.writeText(url)
  showToast(translateUi('uiMessages.mdd856c9fa774'), 'success')
}

// ==================== 返利中心 ====================
// 加载社区 - 我发布的作品
async function loadCommunityWorks(reset = false) {
  if (communityWorksLoading.value) return
  communityWorksLoading.value = true
  if (reset) communityWorksPage.value = 1
  try {
    const params = { page: communityWorksPage.value, pageSize: 12 }
    if (communityWorksFilter.value) params.status = communityWorksFilter.value
    const res = await getMyWorks(params)
    if (res.success) {
      communityWorks.value = res.data.works || []
      communityWorksTotal.value = res.data.total || 0
    }
  } catch (e) {
    console.error('加载我的作品失败:', e)
  } finally {
    communityWorksLoading.value = false
  }
}

// 加载社区 - 我购买的工作流
async function loadCommunityPurchases(reset = false) {
  if (communityPurchasesLoading.value) return
  communityPurchasesLoading.value = true
  if (reset) communityPurchasesPage.value = 1
  try {
    const res = await getMyPurchases({ page: communityPurchasesPage.value, pageSize: 12 })
    if (res.success) {
      communityPurchases.value = res.data.records || []
      communityPurchasesTotal.value = res.data.total || 0
    }
  } catch (e) {
    console.error('加载购买记录失败:', e)
  } finally {
    communityPurchasesLoading.value = false
  }
}

// 加载社区 - 我的收入
async function loadCommunityIncome(reset = false) {
  if (communityIncomeLoading.value) return
  communityIncomeLoading.value = true
  if (reset) communityIncomePage.value = 1
  try {
    const res = await getMyIncome({ page: communityIncomePage.value, pageSize: 12 })
    if (res.success) {
      communityIncome.value = res.data
    }
  } catch (e) {
    console.error('加载收入记录失败:', e)
  } finally {
    communityIncomeLoading.value = false
  }
}

// 切换社区子标签
function switchCommunitySubTab(tab) {
  communitySubTab.value = tab
  if (tab === 'works') loadCommunityWorks(true)
  else if (tab === 'purchases') loadCommunityPurchases(true)
  else if (tab === 'income') loadCommunityIncome(true)
}

// 切换作品状态筛选
function filterCommunityWorks(status) {
  communityWorksFilter.value = status
  loadCommunityWorks(true)
}

// 格式化日期
function formatCommunityDate(ts) {
  if (!ts) return ''
  const d = new Date(typeof ts === 'number' ? ts : ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const h = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${day} ${h}:${min}`
}

// 作品状态配置
const workStatusConfig = {
  pending: { get label() { return translateUi('uiMessages.m7bf25421c6df') }, class: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400' },
  approved: { get label() { return translateUi('uiMessages.m3fa9b684903a') }, class: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' },
  rejected: { get label() { return translateUi('uiMessages.mf098218a3032') }, class: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
  draft: { get label() { return translateUi('uiMessages.m2a2fd29bd27a') }, class: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300' },
  offline: { get label() { return translateUi('uiMessages.m88e7b1ccfff8') }, class: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300' }
}

function getWorkVisibilityState(work) {
  if (!work || typeof work !== 'object') return false

  if (typeof work.is_public === 'boolean') return work.is_public
  if (typeof work.is_visible === 'boolean') return work.is_visible

  if (typeof work.visibility === 'string') {
    const visibility = work.visibility.toLowerCase()
    if (['public', 'visible', 'published', 'online'].includes(visibility)) return true
    if (['private', 'hidden', 'offline'].includes(visibility)) return false
  }

  if (typeof work.status === 'string') {
    const status = work.status.toLowerCase()
    if (['approved', 'public', 'visible', 'published', 'online'].includes(status)) return true
    if (['offline', 'hidden', 'private'].includes(status)) return false
  }

  return false
}

function getVisibilityButtonLabel(work) {
  return getWorkVisibilityState(work) ? translateUi('onboarding.settings.edgeStyleHidden') : translateUi('uiMessages.m7a73baf0ce9a')
}

function getVisibilityBadgeLabel(work) {
  return getWorkVisibilityState(work) ? translateUi('uiMessages.m7a73baf0ce9a') : translateUi('onboarding.settings.edgeStyleHidden')
}

function getVisibilityBadgeClass(work) {
  return getWorkVisibilityState(work)
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
    : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
}

async function handleDeleteCommunityWork(work) {
  if (!work?.id) return
  const title = work.title || translateUi('uiMessages.m8c6614932aca')
  if (!window.confirm(translateUi('uiMessages.m396d2bfb82fc', { value1: (title) }))) return

  try {
    await deleteWork(work.id)
    showToast(translateUi('uiMessages.mf53a0f76ecbc'), 'success')
    await loadCommunityWorks(true)
  } catch (e) {
    console.error('删除社区作品失败:', e)
    showToast(e?.message || translateUi('errors.deleteFailed'), 'error')
  }
}

async function handleToggleCommunityWorkVisibility(work) {
  if (!work?.id) return
  const nextVisible = !getWorkVisibilityState(work)

  try {
    await toggleWorkVisibility(work.id, { is_public: nextVisible })
    showToast(nextVisible ? translateUi('uiMessages.m76d4f0a023e3') : translateUi('uiMessages.m8f0c703a915e'), 'success')
    await loadCommunityWorks(true)
  } catch (e) {
    console.error('切换作品可见性失败:', e)
    showToast(e?.message || translateUi('uiMessages.m42aef6e0402e'), 'error')
  }
}

async function loadReferralData() {
  const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
  try {
    const [statsRes, recordsRes, withdrawalsRes] = await Promise.all([
      fetch(getApiUrl('/api/user/referral/stats'), { headers }),
      fetch(getApiUrl('/api/user/referral/records?page_size=50'), { headers }),
      fetch(getApiUrl('/api/user/referral/withdrawals?page_size=50'), { headers })
    ])
    if (statsRes.ok) referralStats.value = await statsRes.json()
    if (recordsRes.ok) { const d = await recordsRes.json(); referralRecords.value = d.records || [] }
    if (withdrawalsRes.ok) { const d = await withdrawalsRes.json(); referralWithdrawals.value = d.withdrawals || [] }
  } catch (e) {
    console.error('[referral] load error:', e)
  }
}

async function doReferralWithdraw() {
  const amt = Number(referralActionAmount.value)
  if (!amt || amt <= 0) { showToast(translateUi('uiMessages.maaf9196c9b53'), 'error'); return }
  if (!referralAlipayName.value.trim()) { showToast(translateUi('uiMessages.mf8c543d10668'), 'error'); return }
  if (!referralAlipayAccount.value.trim()) { showToast(translateUi('uiMessages.m9c42b89e096d'), 'error'); return }
  const amtFen = Math.round(amt * 100)
  if (!confirm(translateUi('uiMessages.m118bed5879a9', { value1: (currencySymbol.value), value2: (amt.toFixed(2)), value3: (referralAlipayAccount.value) }))) return
  referralSubmitting.value = true
  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const res = await fetch(getApiUrl('/api/user/referral/withdraw'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        amount: amtFen,
        alipay_name: referralAlipayName.value.trim(),
        alipay_account: referralAlipayAccount.value.trim()
      })
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.message || translateUi('uiMessages.mc77b03159dce'))
    showToast(translateUi('uiMessages.m331550be5683'), 'success')
    referralActionAmount.value = ''
    referralAlipayName.value = ''
    referralAlipayAccount.value = ''
    loadReferralData()
  } catch (e) {
    showToast(e.message, 'error')
  } finally {
    referralSubmitting.value = false
  }
}

async function doReferralTransfer() {
  const amt = Number(referralActionAmount.value)
  if (!amt || amt <= 0) { showToast(translateUi('uiMessages.maaf9196c9b53'), 'error'); return }
  const amtFen = Math.round(amt * 100)
  if (!confirm(translateUi('uiMessages.m64f6ebdc6e36', { value1: (currencySymbol.value), value2: (amt.toFixed(2)) }))) return
  referralSubmitting.value = true
  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const res = await fetch(getApiUrl('/api/user/referral/transfer'), { method: 'POST', headers, body: JSON.stringify({ amount: amtFen }) })
    const data = await res.json()
    if (!res.ok) throw new Error(data.message || translateUi('uiMessages.m035abb665e84'))
    showToast(translateUi('uiMessages.m04b75ad2999a'), 'success')
    referralActionAmount.value = ''
    loadReferralData()
    // 刷新用户信息以更新余额
    const meRes = await fetch(getApiUrl('/api/user/me'), { headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` } })
    if (meRes.ok) me.value = await meRes.json()
  } catch (e) {
    showToast(e.message, 'error')
  } finally {
    referralSubmitting.value = false
  }
}

function formatRebateAmount(fen) {
  return ((fen || 0) / 100).toFixed(2)
}

function formatRebateTime(ts) {
  if (!ts) return '-'
  return new Date(ts).toLocaleString(uiLanguage.value)
}

function showToast(message, type = 'info') {
  if (type === 'success') {
    successMessage.value = message
    setTimeout(() => successMessage.value = '', 3000)
  } else {
    errorMessage.value = message
    setTimeout(() => errorMessage.value = '', 3000)
  }
}

async function saveProfile() {
  saveLoading.value = true
  errorMessage.value = ''
  try {
    const headers = {
      ...getTenantHeaders(),
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl('/api/user/profile'), {
      method: 'PUT',
      headers,
      body: JSON.stringify(profileForm.value)
    })
    
    if (!res.ok) {
      const data = await res.json()
      throw new Error(data.error || 'update_failed')
    }
    
    invalidateMeCache()
    const updated = await res.json()
    me.value = { ...me.value, ...updated }
    showToast(translateUi('uiMessages.m3708430cc66d'), 'success')
  } catch (e) {
    if (e.message === 'username_taken') {
      errorMessage.value = translateUi('uiMessages.mb003d15dd2be')
    } else if (e.message === 'email_taken') {
      errorMessage.value = translateUi('uiMessages.m7c7420d8c70a')
    } else {
      errorMessage.value = translateUi('uiMessages.m67a9f3bdbd88')
    }
  } finally {
    saveLoading.value = false
  }
}

async function changePassword() {
  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    errorMessage.value = translateUi('uiMessages.m58807745708e')
    return
  }
  
  if (passwordForm.value.newPassword.length < 6) {
    errorMessage.value = translateUi('uiMessages.m8eee17404155')
    return
  }
  
  saveLoading.value = true
  errorMessage.value = ''
  try {
    const headers = {
      ...getTenantHeaders(),
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl('/api/user/password'), {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        oldPassword: passwordForm.value.oldPassword,
        newPassword: passwordForm.value.newPassword
      })
    })
    
    if (!res.ok) {
      const data = await res.json()
      throw new Error(data.error || 'update_failed')
    }
    
    passwordForm.value = { oldPassword: '', newPassword: '', confirmPassword: '' }
    showToast(translateUi('uiMessages.m878d350ab983'), 'success')
  } catch (e) {
    if (e.message === 'invalid_old_password') {
      errorMessage.value = translateUi('uiMessages.m4281e3a054ef')
    } else if (e.message === 'password_too_short') {
      errorMessage.value = translateUi('uiMessages.m74e77ac52162')
    } else {
      errorMessage.value = translateUi('uiMessages.m7e0bbb6c2b51')
    }
  } finally {
    saveLoading.value = false
  }
}

function toggleTheme() {
  const newTheme = toggleThemeUtil()
  currentTheme.value = newTheme
  // setTheme已经会触发theme-changed事件，这里不需要重复触发
  showToast(translateUi('uiMessages.m19a5ea071886', { value1: (newTheme === 'dark' ? translateUi('uiMessages.ma6b75d068032') : translateUi('uiMessages.maa0819dfc4d8')) }), 'success')
}

// 直接设置主题（用于点击主题卡片时）
function setThemeDirect(theme) {
  setTheme(theme)
  currentTheme.value = theme
  // setTheme已经会触发theme-changed事件，这里不需要重复触发
  showToast(translateUi('uiMessages.m19a5ea071886', { value1: (theme === 'dark' ? translateUi('uiMessages.ma6b75d068032') : translateUi('uiMessages.maa0819dfc4d8')) }), 'success')
}

async function doCheckin() {
  if (checkinLoading.value || checkinStatus.value.hasCheckedInToday) return
  
  checkinLoading.value = true
  try {
    const headers = {
      ...getTenantHeaders(),
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl('/api/user/checkin'), {
      method: 'POST',
      headers
    })
    
    const data = await res.json()
    
    if (!res.ok) {
      if (data.error === 'already_checked_in') {
        showToast(data.message || translateUi('uiMessages.m08880779e7bd'), 'info')
      } else {
        throw new Error(data.message || 'checkin_failed')
      }
      return
    }
    
    checkinStatus.value.hasCheckedInToday = true
    invalidateMeCache()
    window.dispatchEvent(new CustomEvent('user-info-updated'))
    if (data.already_checked_in) {
      showToast(data.message, 'info')
      return
    }
    showToast(data.message || translateUi('uiMessages.m836071e94f09'), 'success')
  } catch (e) {
    showToast(translateUi('uiMessages.m673cb6100e6f'), 'error')
  } finally {
    checkinLoading.value = false
  }
}

function viewImage(image) {
  selectedImage.value = { ...image, type: 'image' }
  showImageModal.value = true
  enrichHistoryMediaDetails(selectedImage.value, { resolveUrl: getMediaUrl }).then(details => {
    if (selectedImage.value?.id === details.id) {
      selectedImage.value = details
    }
  })
}

function getSelectedImageDownloadFilename() {
  return getHistoryImageDownloadFilename(selectedImage.value)
}

function getSelectedImageDownloadUrl() {
  return selectedImage.value?.url ? getMediaUrl(selectedImage.value.url) : ''
}

function supportsDirectoryImageSave() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

function openHistoryImageDownloadDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(HISTORY_IMAGE_DOWNLOAD_DB, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(HISTORY_IMAGE_DOWNLOAD_STORE)) {
        db.createObjectStore(HISTORY_IMAGE_DOWNLOAD_STORE)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function saveHistoryImageDownloadDirectoryHandle(directoryHandle) {
  try {
    const db = await openHistoryImageDownloadDb()
    if (!db) return
    await new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_IMAGE_DOWNLOAD_STORE, 'readwrite')
      tx.objectStore(HISTORY_IMAGE_DOWNLOAD_STORE).put(directoryHandle, HISTORY_IMAGE_DOWNLOAD_DIRECTORY_KEY)
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch (e) {
    console.warn('保存图片下载路径失败:', e)
  }
}

async function loadHistoryImageDownloadDirectoryHandle() {
  try {
    const db = await openHistoryImageDownloadDb()
    if (!db) return
    const directoryHandle = await new Promise((resolve, reject) => {
      const tx = db.transaction(HISTORY_IMAGE_DOWNLOAD_STORE, 'readonly')
      const request = tx.objectStore(HISTORY_IMAGE_DOWNLOAD_STORE).get(HISTORY_IMAGE_DOWNLOAD_DIRECTORY_KEY)
      request.onsuccess = () => resolve(request.result || null)
      request.onerror = () => reject(request.error)
    })
    db.close()
    if (directoryHandle) {
      historyImageDownloadDirectoryHandle.value = directoryHandle
    }
  } catch (e) {
    console.warn('读取图片下载路径失败:', e)
  }
}

async function ensureDirectoryWritePermission(directoryHandle) {
  if (!directoryHandle) return false
  const options = { mode: 'readwrite' }
  if (typeof directoryHandle.queryPermission === 'function') {
    const currentPermission = await directoryHandle.queryPermission(options)
    if (currentPermission === 'granted') return true
  }
  if (typeof directoryHandle.requestPermission === 'function') {
    return await directoryHandle.requestPermission(options) === 'granted'
  }
  return true
}

async function fetchSelectedImageDownloadBlob(url, filename) {
  const headers = {
    ...getTenantHeaders(),
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  }
  const res = await fetch(getApiUrl(buildStreamDownloadPath(url, filename)), { headers })
  if (!res.ok) throw new Error(`download_failed_${res.status}`)
  return await res.blob()
}

async function saveSelectedImageToDirectory(directoryHandle) {
  const url = getSelectedImageDownloadUrl()
  if (!url || !directoryHandle) return

  const filename = getSelectedImageDownloadFilename()
  const canWrite = await ensureDirectoryWritePermission(directoryHandle)
  if (!canWrite) throw new Error('directory_permission_denied')

  const blob = await fetchSelectedImageDownloadBlob(url, filename)
  const fileHandle = await directoryHandle.getFileHandle(filename, { create: true })
  const writable = await fileHandle.createWritable()
  try {
    await writable.write(blob)
  } finally {
    await writable.close()
  }
}

async function downloadSelectedImageFromPreview(requireDirectory = false) {
  if (!selectedImage.value || historyImageSaving.value) return

  const url = getSelectedImageDownloadUrl()
  const filename = getSelectedImageDownloadFilename()
  if (!url) {
    showToast(translateUi('uiMessages.mdbd4d688f306'), 'error')
    return
  }

  historyImageSaving.value = true
  try {
    if (requireDirectory) {
      if (!supportsDirectoryImageSave()) {
        showToast(translateUi('uiMessages.m4c1b995cce47'), 'info')
        await downloadFile(url, filename)
        return
      }
      historyImageDownloadDirectoryHandle.value = await window.showDirectoryPicker({ mode: 'readwrite' })
      await saveHistoryImageDownloadDirectoryHandle(historyImageDownloadDirectoryHandle.value)
      await saveSelectedImageToDirectory(historyImageDownloadDirectoryHandle.value)
      showToast(translateUi('uiMessages.m597081555d27'), 'success')
      return
    }

    if (historyImageDownloadDirectoryHandle.value) {
      await saveSelectedImageToDirectory(historyImageDownloadDirectoryHandle.value)
      showToast(translateUi('uiMessages.mb11941a1da12'), 'success')
      return
    }

    await downloadFile(url, filename)
  } catch (e) {
    if (e?.name === 'AbortError') {
      return
    }
    console.error('预览图片保存失败:', e)
    showToast(translateUi('uiMessages.m37a615195930'), 'error')
  } finally {
    historyImageSaving.value = false
  }
}

function handleImagePreviewShortcut(event) {
  if (!showImageModal.value || !selectedImage.value || editingNote.value) return
  const action = getHistoryImageShortcutAction(event)
  if (!action) return

  event.preventDefault()
  event.stopPropagation()
  downloadSelectedImageFromPreview(action === 'saveAs')
}

function getImageDisplayUrl(image) {
  return getHistoryImageDisplayUrl(image, getMediaUrl)
}

function getImagePreviewAspectStyle(image) {
  return getHistoryAspectRatioStyle(image, '1 / 1')
}

function getVideoPreviewAspectStyle(video) {
  return getHistoryAspectRatioStyle(video, '16 / 9')
}

function getImagePreviewDetails(image) {
  return buildHistoryMediaDetails(image, { modelName: getImageModelName(image) })
}

function getVideoPreviewDetails(video) {
  return buildHistoryMediaDetails({ ...video, type: 'video' }, { modelName: getVideoModelName(video) })
}

function viewVideo(video) {
  selectedVideo.value = { ...video, type: 'video' }
  showVideoModal.value = true
  enrichHistoryMediaDetails(selectedVideo.value, { resolveUrl: getMediaUrl }).then(details => {
    if (selectedVideo.value?.id === details.id) {
      selectedVideo.value = details
    }
  })
  // 使用 setTimeout 确保 DOM 更新后再尝试播放
  setTimeout(() => {
    if (videoPlayerRef.value) {
      videoPlayerRef.value.muted = false
      videoPlayerRef.value.volume = 1
      videoPlayerRef.value.play().catch(e => {
        console.log('[video] 自动播放失败，需用户交互:', e.message)
      })
    }
  }, 100)
}

function closeVideoModal() {
  // 关闭模态框时暂停视频
  if (videoPlayerRef.value) {
    videoPlayerRef.value.pause()
  }
  showVideoModal.value = false
  selectedVideo.value = null
}

// 视频加载完成后自动播放（带声音）
function onUserVideoLoaded() {
  if (videoPlayerRef.value) {
    videoPlayerRef.value.muted = false
    videoPlayerRef.value.volume = 1
    videoPlayerRef.value.play().catch(e => {
      console.log('[video] 自动播放失败:', e.message)
    })
  }
}

function isContentSafetyMsg(msg) {
  if (!msg) return false
  const keywords = ['敏感', '安全', '拦截', '违规', 'sensitive', 'moderation', 'content safety', 'illegal']
  return keywords.some(k => msg.toLowerCase().includes(k.toLowerCase()))
}

function formatVideoStatus(status) {
  const map = {
    pending: translateUi('uiMessages.md6f766f2adf5'),
    processing: translateUi('uiMessages.m969ef41f7e5b'),
    COMPLETED: translateUi('canvas.assetPanel.tagCompleted'),
    SUCCESS: translateUi('canvas.assetPanel.tagCompleted'),
    FAILURE: translateUi('canvas.audioNode.generateFailed'),
    failed: translateUi('canvas.audioNode.generateFailed'),
    completed: translateUi('canvas.assetPanel.tagCompleted')
  }
  return map[status] || status || translateUi('uiMessages.mec0d9bdb00a4')
}

function displayVideoProgress(video) {
  const progress = String(video?.progress || '').trim()
  if (!progress) return ''

  const status = String(video?.status || '').toLowerCase()
  if (['pending', 'processing', 'in_progress', 'queued', 'running'].some(s => status.includes(s))) {
    if (/^\d+%$/.test(progress) || /预计.*分钟/.test(progress) || /1\s*[-~到]\s*3\s*分钟/.test(progress)) {
      return ''
    }
  }

  return progress
}

function videoStatusColor(status) {
  if (!status) return 'text-slate-500'
  const normalized = status.toString().toLowerCase()
  if (normalized.includes('success') || normalized.includes('completed')) {
    return 'text-green-500'
  }
  if (normalized.includes('fail') || normalized.includes('error')) {
    return 'text-red-500'
  }
  if (normalized.includes('process')) {
    return 'text-blue-500'
  }
  return 'text-amber-500'
}

// 兑换券相关方法
function openVoucherModal() {
  showVoucherModal.value = true
  voucherCode.value = ''
  voucherError.value = ''
  voucherSuccess.value = ''
}

function closeVoucherModal() {
  showVoucherModal.value = false
  voucherCode.value = ''
  voucherError.value = ''
  voucherSuccess.value = ''
}

async function submitVoucher() {
  if (!voucherCode.value || !voucherCode.value.trim()) {
    voucherError.value = translateUi('user.enterVoucherCode')
    return
  }
  
  voucherLoading.value = true
  voucherError.value = ''
  voucherSuccess.value = ''
  
  try {
    const result = await redeemVoucher(voucherCode.value.trim().toUpperCase())
    
    // 获取兑换券的面值余额（不是用户总余额）
    const voucherBalance = result.balance || 0
    
    console.log('[User/submitVoucher] 兑换成功，兑换券面值余额:', voucherBalance, '分 (' + formatMoney(voucherBalance) + ')')
    
    // 如果兑换券有余额，尝试自动购买套餐
    if (voucherBalance > 0) {
      console.log('[User/submitVoucher] 开始自动购买套餐流程（使用兑换券面值）...')
      const autoPurchaseResult = await tryAutoPurchasePackage(voucherBalance)
      
      if (autoPurchaseResult.success) {
        // 自动购买成功 - 根据续费/升级/新购显示不同消息
        let actionText = translateUi('uiMessages.m70c8e4b8b88f')
        let detailText = ''
        if (autoPurchaseResult.isRenewal) {
          actionText = translateUi('uiMessages.m49b07b6addbb')
          detailText = translateUi('uiMessages.mefbcdc2900ad', { value1: (autoPurchaseResult.durationDays), value2: (formatPoints(autoPurchaseResult.points)) })
        } else if (autoPurchaseResult.isUpgrade) {
          actionText = translateUi('uiMessages.maf38b7044aa6')
          detailText = translateUi('uiMessages.mc8fdf67881b2', { value1: (formatPoints(autoPurchaseResult.points)), value2: (autoPurchaseResult.concurrentLimit), value3: (autoPurchaseResult.durationDays) })
        } else {
          detailText = translateUi('uiMessages.m9cf21a388339', { value1: (formatPoints(autoPurchaseResult.points)), value2: (autoPurchaseResult.concurrentLimit), value3: (autoPurchaseResult.durationDays) })
        }
        voucherSuccess.value = translateUi('uiMessages.m79f806059512', { value1: (formatMoney(result.balance)), value2: (actionText), value3: (autoPurchaseResult.packageName), value4: (detailText), value5: (formatMoney(autoPurchaseResult.remainingBalance)) })
        // 刷新用户信息
        await load()
      } else if (autoPurchaseResult.reason === 'no_package') {
        // 没有可购买的套餐
        voucherSuccess.value = translateUi('uiMessages.mfe5a41b441af', { value1: (formatMoney(result.balance)), value2: (autoPurchaseResult.message) })
        await load() // 刷新用户信息
      } else if (autoPurchaseResult.reason === 'purchase_failed') {
        // 购买失败
        voucherSuccess.value = translateUi('uiMessages.m8b4e0ba801e8', { value1: (formatMoney(result.balance)), value2: (autoPurchaseResult.message) })
        await load() // 刷新用户信息
      } else {
        // 其他情况（只兑换了积分没有余额等）
        voucherSuccess.value = result.message || translateUi('uiMessages.m54d0432acd4c', { value1: (formatPoints(result.points)) })
        await load()
      }
    } else if (result.points > 0) {
      voucherSuccess.value = translateUi('uiMessages.m9af7b466b352', { value1: (formatPoints(result.points)) })
      await load() // 刷新用户信息
    } else {
      voucherSuccess.value = result.message || translateUi('voucher.redeemSuccess')
      await load() // 刷新用户信息
    }
    
    // 触发全局用户信息更新事件（更新导航栏）
    window.dispatchEvent(new CustomEvent('user-info-updated'))
    
    // 5秒后关闭模态框（给用户更多时间查看详情）
    setTimeout(() => {
      closeVoucherModal()
    }, 5000)
  } catch (e) {
    voucherError.value = e.message || translateUi('uiMessages.m5fbc20de118c')
  } finally {
    voucherLoading.value = false
  }
}

// 尝试自动购买套餐（使用兑换券面值余额）
async function tryAutoPurchasePackage(voucherBalance) {
  try {
    if (!token) {
      return { success: false, reason: 'no_token', message: translateUi('uiMessages.mc1f658373079') }
    }
    
    console.log('[User/tryAutoPurchasePackage] 兑换券面值:', voucherBalance, '分 (' + formatMoney(voucherBalance) + ')')
    
    // 获取套餐列表
    console.log('[User/tryAutoPurchasePackage] 获取套餐列表...')
    const pkgRes = await fetch(getApiUrl('/api/packages'), {
      headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    })
    if (!pkgRes.ok) {
      console.log('[User/tryAutoPurchasePackage] 获取套餐列表失败')
      return { success: false, reason: 'fetch_failed', message: translateUi('uiMessages.m570ee0e20eed') }
    }
    const pkgData = await pkgRes.json()
    const packages = pkgData.packages || []
    
    console.log('[User/tryAutoPurchasePackage] 套餐列表:', packages.map(p => ({ name: p.name, price: p.price, type: p.type })))
    
    if (packages.length === 0) {
      return { success: false, reason: 'no_package', message: translateUi('packages.noPackages') }
    }
    
    // 获取当前用户套餐
    const activeRes = await fetch(getApiUrl('/api/user/package'), {
      headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    })
    let activePackage = null
    if (activeRes.ok) {
      const activeData = await activeRes.json()
      activePackage = activeData.package
    }
    
    console.log('[User/tryAutoPurchasePackage] 当前活跃套餐:', activePackage ? `${activePackage.package_name} (${activePackage.package_type})` : '无')
    
    // 套餐等级定义
    const packageOrder = { daily: 1, weekly: 2, monthly: 3, quarterly: 4, yearly: 5 }
    const currentOrder = activePackage ? (packageOrder[activePackage.package_type] || 0) : 0
    
    // 找到兑换券面值范围内可以购买的套餐（同级续费或升级，不能降级）
    const affordablePackages = packages.filter(pkg => {
      // 兑换券面值足够
      if (pkg.price > voucherBalance) {
        console.log(`[User/tryAutoPurchasePackage] 套餐 "${pkg.name}" 价格 ${pkg.price} > 兑换券面值 ${voucherBalance} - 跳过`)
        return false
      }
      
      const newOrder = packageOrder[pkg.type] || 0
      
      // 不能降级（降级套餐不允许购买）
      if (activePackage && newOrder < currentOrder) {
        console.log(`[User/tryAutoPurchasePackage] 套餐 "${pkg.name}" 会导致降级(${newOrder} < ${currentOrder}) - 跳过`)
        return false
      }
      
      // 同级续费或升级都可以
      if (activePackage) {
        if (newOrder === currentOrder) {
          console.log(`[User/tryAutoPurchasePackage] 套餐 "${pkg.name}" 同级续费 - 符合条件`)
        } else {
          console.log(`[User/tryAutoPurchasePackage] 套餐 "${pkg.name}" 升级(${currentOrder} → ${newOrder}) - 符合条件`)
        }
      } else {
        console.log(`[User/tryAutoPurchasePackage] 套餐 "${pkg.name}" 新购 - 符合条件`)
      }
      return true
    })
    
    if (affordablePackages.length === 0) {
      // 分析原因并给出准确提示
      const minPricePackage = packages.reduce((min, p) => (!min || p.price < min.price) ? p : min, null)
      const minPrice = minPricePackage ? minPricePackage.price : 0
      
      // 检查是否所有套餐都是降级
      const allDowngrade = activePackage && packages.every(pkg => {
        const newOrder = packageOrder[pkg.type] || 0
        return newOrder < currentOrder
      })
      
      // 检查是否面值不够买同级或更高级套餐
      const sameOrHigherPackages = packages.filter(pkg => {
        const newOrder = packageOrder[pkg.type] || 0
        return !activePackage || newOrder >= currentOrder
      })
      const minSameOrHigherPrice = sameOrHigherPackages.reduce((min, p) => (!min || p.price < min.price) ? p : min, null)?.price || 0
      
      let hint = translateUi('uiMessages.mf61291b2b2f3')
      if (allDowngrade) {
        hint = translateUi('uiMessages.m880343e40a8a', { value1: (activePackage.package_name) })
      } else if (minSameOrHigherPrice > 0 && voucherBalance < minSameOrHigherPrice) {
        hint = translateUi('uiMessages.mce127c09aa4e', { value1: (formatMoney(minSameOrHigherPrice)), value2: (formatMoney(voucherBalance)) })
      } else if (minPrice > 0 && voucherBalance < minPrice) {
        hint = translateUi('uiMessages.m0616278584c2', { value1: (formatMoney(minPrice)), value2: (formatMoney(voucherBalance)) })
      }
      return { success: false, reason: 'no_package', message: hint }
    }
    
    // 按套餐等级排序，选择最大的（优先升级，其次续费）
    affordablePackages.sort((a, b) => {
      const orderA = packageOrder[a.type] || 0
      const orderB = packageOrder[b.type] || 0
      return orderB - orderA
    })
    
    const selectedPackage = affordablePackages[0]
    const selectedOrder = packageOrder[selectedPackage.type] || 0
    const isRenewal = activePackage && selectedOrder === currentOrder
    const isUpgrade = activePackage && selectedOrder > currentOrder
    
    console.log(`[User/tryAutoPurchasePackage] 选择套餐: "${selectedPackage.name}" (${isRenewal ? '续费' : isUpgrade ? '升级' : '新购'})`)
    
    // 购买套餐（后端会自动处理续费延期、升级折抵等逻辑）
    console.log('[User/tryAutoPurchasePackage] 开始购买套餐...')
    const purchaseRes = await fetch(getApiUrl('/api/packages/purchase'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ package_id: selectedPackage.id })
    })
    
    const purchaseData = await purchaseRes.json()
    console.log('[User/tryAutoPurchasePackage] 购买结果:', purchaseData)
    
    if (purchaseRes.ok && !purchaseData.pay_url) {
      // 购买成功
      // 刷新用户信息获取最新余额
      const userRes = await fetch(getApiUrl('/api/user/me'), {
        headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
      })
      let remainingBalance = 0
      if (userRes.ok) {
        const userData = await userRes.json()
        remainingBalance = userData.balance || 0
      }
      
      return {
        success: true,
        packageName: selectedPackage.name,
        points: selectedPackage.points,
        isRenewal: isRenewal,
        isUpgrade: isUpgrade,
        concurrentLimit: selectedPackage.concurrent_limit,
        durationDays: selectedPackage.duration_days,
        remainingBalance: remainingBalance
      }
    } else {
      return { success: false, reason: 'purchase_failed', message: purchaseData.message || translateUi('uiMessages.m0f18b9ba38bf') }
    }
  } catch (e) {
    console.error('[User/tryAutoPurchasePackage] 异常:', e)
    return { success: false, reason: 'error', message: e.message || translateUi('uiMessages.m7707369dc11d') }
  }
}

// 领取邀请进度奖励
async function claimMilestoneReward(milestone) {
  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const res = await fetch(getApiUrl('/api/invite/claim-milestone'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ milestone })
    })
    
    if (!res.ok) {
      const errorData = await res.json()
      throw new Error(errorData.error || translateUi('uiMessages.m2c6aa560ba19'))
    }
    
    const data = await res.json()
    showToast(translateUi('uiMessages.m3f980c20452f', { value1: (formatPoints(data.points_awarded)) }), 'success')
    
    // 刷新用户信息和邀请进度
    await load()
    
    // 触发全局用户信息更新事件（更新导航栏）
    window.dispatchEvent(new CustomEvent('user-info-updated'))
  } catch (e) {
    if (e.message === 'already_claimed') {
      showToast(translateUi('uiMessages.mb1af45131066'), 'error')
    } else if (e.message === 'milestone_not_reached') {
      showToast(translateUi('uiMessages.m15abdf836f7a'), 'error')
    } else {
      showToast(e.message || translateUi('uiMessages.mcf5c4d2f4720'), 'error')
    }
  }
}

// 打开余额划转模态框
function openTransferModal() {
  showTransferModal.value = true
  transferForm.value = { amount: '' }
  transferError.value = ''
  transferSuccess.value = ''
}

// 关闭余额划转模态框
function closeTransferModal() {
  showTransferModal.value = false
  transferForm.value = { amount: '' }
  transferError.value = ''
  transferSuccess.value = ''
}

// 计算可以兑换的积分
const calculatedPoints = computed(() => {
  const yuan = parseFloat(transferForm.value.amount) || 0
  return Math.floor(yuan * exchangeRate.value)
})

// 提交余额划转
async function submitTransfer() {
  const yuan = parseFloat(transferForm.value.amount)
  
  if (!yuan || yuan <= 0) {
    transferError.value = translateUi('uiMessages.m66f60bc8a056')
    return
  }
  
  if (yuan < 1) {
    transferError.value = translateUi('uiMessages.ma05f75ffcb36', { value1: (currencyUnitLabel.value) })
    return
  }
  
  const amountInCents = Math.floor(yuan * 100) // 转换为分
  
  if (me.value.balance < amountInCents) {
    transferError.value = translateUi('uiMessages.m0da544c506a5', { value1: ((me.value.balance / 100).toFixed(2)), value2: (currencyUnitLabel.value) })
    return
  }
  
  transferLoading.value = true
  transferError.value = ''
  transferSuccess.value = ''
  
  try {
    const headers = {
      ...getTenantHeaders(),
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    
    // 添加30秒超时控制
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 30000)
    
    const res = await fetch(getApiUrl('/api/user/balance-to-points'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ amount: amountInCents }),
      signal: controller.signal
    })
    
    clearTimeout(timeoutId)
    const data = await res.json()
    
    if (!res.ok) {
      throw new Error(data.message || translateUi('uiMessages.m035abb665e84'))
    }
    
    transferSuccess.value = data.message || translateUi('uiMessages.m0db3c48b482c', { value1: (yuan.toFixed(2)), value2: (currencyUnitLabel.value), value3: (formatPoints(data.points)) })
    
    // 立即使用API返回的最新数据更新本地状态（无需再次请求）
    if (data.newBalance !== undefined && data.newPoints !== undefined) {
      me.value = {
        ...me.value,
        balance: data.newBalance,
        points: data.newPoints,
        package_points: data.newPackagePoints !== undefined ? data.newPackagePoints : me.value.package_points
      }
      console.log('[submitTransfer] 用户信息已立即更新(使用API返回值):', {
        balance: data.newBalance,
        points: data.newPoints,
        package_points: data.newPackagePoints
      })
    }
    
    // 立即更新积分统计（使用API返回的最新数据）
    if (data.pointsStats) {
      pointsStats.value = data.pointsStats
      console.log('[submitTransfer] 积分统计已立即更新:', data.pointsStats)
    }
    
    // 立即更新积分流水（使用API返回的最新数据）
    if (data.ledger && Array.isArray(data.ledger)) {
      ledger.value = data.ledger
      console.log('[submitTransfer] 积分流水已立即更新，共', data.ledger.length, '条记录')
    }
    
    // 触发全局用户信息更新事件（立即更新导航栏）
    window.dispatchEvent(new CustomEvent('user-info-updated'))
    
    // 异步刷新其他数据（不阻塞，作为补充刷新）
    load().catch(e => console.error('[submitTransfer] 刷新数据失败:', e))
    
    // 2秒后关闭模态框
    setTimeout(() => {
      closeTransferModal()
    }, 2000)
    
  } catch (e) {
    if (e.name === 'AbortError') {
      transferError.value = translateUi('uiMessages.m98d83d7cd4bf')
    } else {
      transferError.value = e.message || translateUi('user.transferFailed')
    }
  } finally {
    transferLoading.value = false
  }
}

// 积分转让 - 是否可以转让（所有字段验证通过）
const canTransfer = computed(() => {
  return pointsTransferForm.value.selectedRecipient
    && pointsTransferForm.value.amount > 0
    && pointsTransferForm.value.amount <= (me.value?.points || 0)
    && !pointsTransferForm.value.recipientError
    && !pointsTransferForm.value.amountError
})

// 积分转让 - 处理收款人搜索（防抖300ms）
function handleRecipientSearch() {
  const query = pointsTransferForm.value.recipientQuery.trim()

  // 清除已选择的收款人
  if (pointsTransferForm.value.selectedRecipient) {
    pointsTransferForm.value.selectedRecipient = null
  }

  // 清除错误提示
  pointsTransferForm.value.recipientError = ''

  // 清空建议列表
  if (query.length < 3) {
    recipientSuggestions.value = []
    if (query.length > 0 && query.length < 3) {
      pointsTransferForm.value.recipientError = translateUi('uiMessages.m4587b57f554b')
    }
    return
  }

  // 防抖
  clearTimeout(searchTimeout)
  searchTimeout = setTimeout(async () => {
    try {
      const headers = {
        ...getTenantHeaders(),
        Authorization: `Bearer ${token}`
      }
      const res = await fetch(getApiUrl(`/api/user/search-users?q=${encodeURIComponent(query)}`), { headers })

      if (!res.ok) {
        throw new Error(translateUi('uiMessages.m6b5dde6e3a59'))
      }

      const data = await res.json()
      recipientSuggestions.value = data.users || []

      if (data.users.length === 0) {
        pointsTransferForm.value.recipientError = translateUi('uiMessages.me939c7818e0d')
      }
    } catch (e) {
      console.error('[search-users] error:', e)
      pointsTransferForm.value.recipientError = translateUi('uiMessages.md7b6b97f66b2')
      recipientSuggestions.value = []
    }
  }, 300)
}

// 积分转让 - 选择收款人
function selectRecipient(user) {
  pointsTransferForm.value.selectedRecipient = user
  pointsTransferForm.value.recipientQuery = user.username
  recipientSuggestions.value = []
  pointsTransferForm.value.recipientError = ''
}

// 积分转让 - 清除收款人选择
function clearRecipient() {
  pointsTransferForm.value.selectedRecipient = null
  pointsTransferForm.value.recipientQuery = ''
  pointsTransferForm.value.recipientError = ''
  recipientSuggestions.value = []
}

// 积分转让 - 确认转让
async function confirmTransfer() {
  // 重新验证
  pointsTransferForm.value.recipientError = ''
  pointsTransferForm.value.amountError = ''

  if (!pointsTransferForm.value.selectedRecipient) {
    pointsTransferForm.value.recipientError = translateUi('uiMessages.m6c10a219be9f')
    return
  }

  const rawAmount = Number(pointsTransferForm.value.amount)
  const amount = Number.isFinite(rawAmount) ? Math.round(rawAmount * 100) / 100 : 0
  if (amount <= 0) {
    pointsTransferForm.value.amountError = translateUi('uiMessages.m4f0f7eb286c2')
    return
  }

  if (amount > (me.value?.points || 0)) {
    pointsTransferForm.value.amountError = translateUi('imageGen.insufficientPoints')
    return
  }

  // 显示确认弹窗
  showTransferConfirmModal.value = true
}

// 执行转账
async function executeTransfer() {
  showTransferConfirmModal.value = false
  transferring.value = true

  const amount = pointsTransferForm.value.amount

  try {
    const headers = {
      ...getTenantHeaders(),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }

    const res = await fetch(getApiUrl('/api/user/transfer-points'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to_user_id: pointsTransferForm.value.selectedRecipient.id,
        amount: amount,
        memo: pointsTransferForm.value.memo.trim()
      })
    })

    const data = await res.json()

    if (!res.ok) {
      throw new Error(data.message || data.error || translateUi('uiMessages.m078a1a9b0281'))
    }

    // 成功提示 - 使用美观的 Toast 通知
    showTransferToast(
      'success',
      translateUi('uiMessages.mc5c09175e3b6'),
      data.message || translateUi('uiMessages.md9503edda07f', { value1: (formatPoints(amount)), value2: (pointsTransferForm.value.selectedRecipient.username) }),
      4000
    )

    // 重置表单
    pointsTransferForm.value = {
      recipientQuery: '',
      selectedRecipient: null,
      amount: null,
      memo: '',
      recipientError: '',
      amountError: ''
    }

    // 刷新用户数据和流水
    await load()

  } catch (e) {
    console.error('[transfer-points] error:', e)
    showTransferToast('error', translateUi('uiMessages.m078a1a9b0281'), e.message, 4000)
  } finally {
    transferring.value = false
  }
}

// 打开充值弹窗
async function openRechargeModal() {
  showRechargeModal.value = true
  rechargeAmount.value = 0
  rechargeCustomAmount.value = ''
  rechargeError.value = ''
  selectedRechargeCard.value = null
  try {
    const response = await fetch(getApiUrl('/api/recharge-cards'), { headers: getTenantHeaders() })
    if (!response.ok) throw new Error(translateUi('uiMessages.mc54d2d8aaf79'))
    rechargeCards.value = (await response.json()).recharge_cards || []
  } catch (e) { rechargeCards.value = []; rechargeError.value = e.message }
}

// 关闭充值弹窗
function closeRechargeModal() {
  showRechargeModal.value = false
  rechargeAmount.value = ''
  rechargeCustomAmount.value = ''
  selectedRechargeCard.value = null
  rechargeError.value = ''
}

// 选择充值卡片
function selectRechargeCard(card) {
  selectedRechargeCard.value = card
  rechargeAmount.value = card.amount
  rechargeCustomAmount.value = ''
}

// 选择快捷金额
function selectQuickAmount(amount) {
  rechargeAmount.value = amount
  rechargeCustomAmount.value = ''
  selectedRechargeCard.value = null
}

// 获取最终充值金额（分）
function getFinalRechargeAmount() {
  if (rechargeAmount.value) {
    return parseInt(rechargeAmount.value)
  }
  if (rechargeCustomAmount.value) {
    const yuan = parseFloat(rechargeCustomAmount.value)
    if (Number.isFinite(yuan)) {
      return Math.floor(yuan * 100)
    }
  }
  return 0
}

// 提交充值
async function submitRecharge() {
  const amount = getFinalRechargeAmount()
  if (amount < rechargeLimits.value.minAmount * 100 || amount > rechargeLimits.value.maxAmount * 100) {
    rechargeError.value = translateUi('uiMessages.m726e1c06b4a0', { value1: (rechargeLimits.value.minAmount), value2: (rechargeLimits.value.maxAmount), value3: (currencyUnitLabel.value) })
    return
  }
  const input = { kind: 'recharge', amount, ...(selectedRechargeCard.value ? { recharge_card_id: selectedRechargeCard.value.id } : {}) }
  closeRechargeModal()
  const result = await openCheckout(input, '账户充值')
  if (result) { await load(); await loadBillOrders() }
}

// 只读刷新，避免整页加载卸载订单组件。余额和流水分别以接口响应为准。
function refreshAccount(afterPaid = false) {
  if (!sameSession()) return
  if (afterPaid) {
    rechargeTimers.forEach(clearTimeout)
    rechargeTimers = [2000, 5000].map(delay => setTimeout(() => refreshAccount(), delay))
  }
  return Promise.all([refreshBalance(), loadBillOrders(false)])
}

function handleCheckoutPaid(event) {
  if (event.detail?.kind === 'recharge') refreshAccount(true)
}

async function refreshBalance() {
  const request = ++meRequest
  refreshingBalance.value = true
  invalidateMeCache()
  try {
    const headers = { ...getTenantHeaders(), Authorization: `Bearer ${token}` }
    const res = await fetch(getApiUrl(`/api/user/me?_t=${Date.now()}`), { headers, cache: 'no-store' })
    if (!res.ok) throw new Error('balance_refresh_failed')
    const profile = await res.json()
    if (request === meRequest && sameSession()) me.value = profile
  } catch (e) {
    if (request === meRequest && sameSession()) showToast(translateUi('uiMessages.m0f9346d56868'), 'error')
  } finally {
    if (request === meRequest) refreshingBalance.value = false
  }
}

// 加载账单列表
async function loadBillOrders(checkReturn = true) {
  const request = ++billRequest
  billLoading.value = checkReturn || !billOrders.value.length
  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    const res = await fetch(getApiUrl(`/api/user/recharge/orders?page=${billPage.value}&page_size=20&_t=${Date.now()}`), { headers, cache: 'no-store' })
    if (res.ok) {
      const data = await res.json()
      if (request !== billRequest || !sameSession()) return
      billOrders.value = data.orders || []
      billTotal.value = data.total || 0
      
      // 只有在URL中有order_no参数时（支付完成后返回），才执行轮询刷新
      // 避免每次查看账单列表时都触发刷新
      const urlOrderNo = route.query.order_no
      
      if (checkReturn && urlOrderNo) {
        console.log('[loadBillOrders] 检测到支付返回参数，立即刷新用户信息...')
        
        // 立即刷新一次
        await load()
        // 触发全局用户信息更新事件（更新导航栏余额）
        window.dispatchEvent(new CustomEvent('user-info-updated'))
        
        // 轮询刷新，确保获取到最新余额（最多重试5次，每次间隔2秒）
        const maxRetries = 5
        const pollInterval = 2000 // 2秒间隔
        
        for (let i = 0; i < maxRetries; i++) {
          await new Promise(resolve => setTimeout(resolve, pollInterval))
          console.log(`[loadBillOrders] 轮询刷新余额 (${i + 1}/${maxRetries})...`)
          await load()
          // 触发全局用户信息更新事件
          window.dispatchEvent(new CustomEvent('user-info-updated'))
        }
        
        console.log('[loadBillOrders] 轮询结束，已重试', maxRetries, '次')
        
        // 清除URL参数，避免重复执行
        const newUrl = window.location.pathname + (route.query.tab ? `?tab=${route.query.tab}` : '')
        window.history.replaceState({}, '', newUrl)
      }
    }
  } catch (e) {
    console.error('[loadBillOrders] error:', e)
  } finally {
    if (request === billRequest) billLoading.value = false
  }
}

// 格式化订单状态
function formatOrderStatus(status) {
  const map = {
    'pending': translateUi('uiMessages.m25f4ba580022'),
    'paid': translateUi('uiMessages.m0a52f8af1bda'),
    'failed': translateUi('packages.paymentFailed'),
    'cancelled': translateUi('uiMessages.ma37778f17c5f'),
    'expired': translateUi('packages.expired')
  }
  return map[status] || status
}

// 获取订单状态颜色
function getOrderStatusColor(status) {
  const colors = {
    'pending': 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20',
    'paid': 'text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/20',
    'failed': 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20',
    'cancelled': 'text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/20',
    'expired': 'text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/20'
  }
  return colors[status] || 'text-slate-600 bg-slate-50'
}

async function deleteImage(imageId) {
  if (!confirm(translateUi('uiMessages.m41248a1fc902'))) return
  
  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    const res = await fetch(getApiUrl(`/api/user/images/${imageId}`), {
      method: 'DELETE',
      headers
    })
    
    if (!res.ok) throw new Error('delete_failed')
    
    recentImages.value = recentImages.value.filter(img => img.id !== imageId)
    showToast(translateUi('uiMessages.m74823b7d2807'), 'success')
  } catch (e) {
    showToast(translateUi('uiMessages.m2026b0d30e91'), 'error')
  }
}

async function deleteVideo(videoId) {
  if (!confirm(translateUi('uiMessages.mfc1a83cd712e'))) return

  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    const res = await fetch(getApiUrl(`/api/videos/history/${videoId}`), {
      method: 'DELETE',
      headers
    })
    
    if (!res.ok) throw new Error('delete_failed')
    
    recentVideos.value = recentVideos.value.filter(v => v.id !== videoId)
    videosTotal.value = Math.max(0, videosTotal.value - 1)
    showToast(translateUi('uiMessages.m97f7f74b0d07'), 'success')
  } catch (e) {
    showToast(translateUi('uiMessages.m2026b0d30e91'), 'error')
  }
}

// 计算属性
const memberLevel = computed(() => {
  if (!stats.value) return { get name() { return translateUi('uiMessages.mdcfce30c4577') }, icon: '🌱', color: 'gray' }
  const points = stats.value.totalPointsEarned
  if (points >= 1000) return { get name() { return translateUi('uiMessages.mb651da7324da') }, icon: '👑', color: 'purple' }
  if (points >= 500) return { get name() { return translateUi('uiMessages.mc3a73c5eecea') }, icon: '💎', color: 'blue' }
  if (points >= 100) return { get name() { return translateUi('uiMessages.m624e85f61389') }, icon: '⭐', color: 'green' }
  return { get name() { return translateUi('uiMessages.mdcfce30c4577') }, icon: '🌱', color: 'gray' }
})

const daysRegistered = computed(() => {
  if (!me.value?.created_at) return 0
  return Math.floor((Date.now() - me.value.created_at) / (1000 * 60 * 60 * 24))
})

// 筛选积分流水
const filteredLedger = computed(() => {
  if (pointsStatsTab.value === 'all') {
    return ledger.value
  } else if (pointsStatsTab.value === 'permanent') {
    return ledger.value.filter(item => (item.points_type || 'permanent') === 'permanent')
  } else if (pointsStatsTab.value === 'package') {
    return ledger.value.filter(item => item.points_type === 'package')
  }
  return ledger.value
})

// 格式化过期时间
function formatExpireTime(timestamp) {
  const now = Date.now()
  const diff = timestamp - now
  
  if (diff <= 0) return translateUi('user.expired')
  
  const days = Math.floor(diff / (24 * 60 * 60 * 1000))
  const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
  
  if (days > 0) return translateUi('uiMessages.mb4baa30d48ff', { value1: (days) })
  if (hours > 0) return translateUi('uiMessages.mf512482fac29', { value1: (hours) })
  return translateUi('uiMessages.mf37e7d89f0d9')
}

// 检查并处理支付返回后的刷新
async function checkPaymentReturn() {
  const pendingRefresh = localStorage.getItem('pending_payment_refresh')
  const timestamp = localStorage.getItem('payment_timestamp')
  
  if (pendingRefresh === 'true') {
    // 清除标记
    localStorage.removeItem('pending_payment_refresh')
    localStorage.removeItem('payment_timestamp')
    
    // 检查时间戳，如果是最近5分钟内的支付，才刷新
    const paymentTime = parseInt(timestamp) || 0
    const now = Date.now()
    const fiveMinutes = 5 * 60 * 1000
    
    if (now - paymentTime < fiveMinutes) {
      console.log('[User] 检测到支付返回，立即刷新用户信息...')
      
      // 立即刷新一次
      await load()
      window.dispatchEvent(new CustomEvent('user-info-updated'))
      
      // 延迟2秒后开始轮询刷新，确保获取到最新数据（最多重试5次）
      await new Promise(resolve => setTimeout(resolve, 2000))
      
      for (let i = 0; i < 5; i++) {
        console.log(`[User] 轮询刷新余额 (${i + 1}/5)...`)
        await load()
        window.dispatchEvent(new CustomEvent('user-info-updated'))
        if (i < 4) {
          await new Promise(resolve => setTimeout(resolve, 2000))
        }
      }
      
      // 显示成功提示
      successMessage.value = translateUi('uiMessages.m25335f32743f')
      setTimeout(() => {
        successMessage.value = ''
      }, 5000)
    }
  }
}

// 监听页面可见性变化
function handleVisibilityChange() {
  if (document.visibilityState === 'visible') {
    checkPaymentReturn()
  }
}

onMounted(async () => {
  window.addEventListener('checkout-paid', handleCheckoutPaid)
  load()
  loadHistoryImageDownloadDirectoryHandle()
  // 确保主题已应用
  currentTheme.value = getTheme()
  
  // 立即检查是否有待刷新的标记
  checkPaymentReturn()
  
  // 如果URL中有order_no参数且当前在bills tab，加载订单列表
  if (route.query.order_no || route.query.tab === 'bills') {
    activeTab.value = 'bills'
    await loadBillOrders()
  }
  
  // 监听页面可见性变化
  document.addEventListener('visibilitychange', handleVisibilityChange)
  
  // 加载兑换券外部链接配置和余额兑换率
  try {
    // 🔧 添加租户头信息，确保读取租户特定配置
    const configRes = await fetch(getApiUrl('/api/points-config'), { headers: getTenantHeaders() })
    if (configRes.ok) {
      const configData = await configRes.json()
      if (configData.voucher_external_link) {
        externalLinkConfig.value = {
          enabled: !!configData.voucher_external_link.enabled,
          button_text: configData.voucher_external_link.button_text || translateUi('voucher.getVoucher'),
          url: configData.voucher_external_link.url || '',
          open_in_new_tab: configData.voucher_external_link.open_in_new_tab !== false
        }
      }
      // 加载余额兑换率
      if (configData.exchange_rate_points_per_currency) {
        exchangeRate.value = Number(configData.exchange_rate_points_per_currency)
        console.log('[User] 余额兑换汇率:', exchangeRate.value)
      }
    }
  } catch (e) {
    console.warn('[User] 获取配置失败:', e)
  }
  
  // 监听主题变化
  window.addEventListener('storage', handleThemeChange)
  window.addEventListener('theme-changed', handleThemeChange)
  
  // 监听兑换券入口点击事件
  window.addEventListener('open-voucher-modal', openVoucherModal)
  
  // 监听用户信息更新事件（支付成功后刷新）
  window.addEventListener('user-info-updated', handleUserInfoUpdated)
  window.addEventListener('keydown', handleImagePreviewShortcut)
})

// 处理主题变化
function handleThemeChange() {
  currentTheme.value = getTheme()
}

// 处理用户信息更新
async function handleUserInfoUpdated() {
  console.log('[User] 用户信息已更新，刷新页面数据')
  await load()
}

// 组件卸载时移除监听
onUnmounted(() => {
  window.removeEventListener('checkout-paid', handleCheckoutPaid)
  rechargeTimers.forEach(clearTimeout)
  ++meRequest
  ++billRequest
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('open-voucher-modal', openVoucherModal)
  window.removeEventListener('user-info-updated', handleUserInfoUpdated)
  window.removeEventListener('keydown', handleImagePreviewShortcut)
  window.removeEventListener('storage', handleThemeChange)
  window.removeEventListener('theme-changed', handleThemeChange)
})
</script>

<template>
  <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
    <!-- Toast 提示 -->
    <div v-if="successMessage" class="fixed top-20 right-4 z-50 animate-slide-down">
      <div class="bg-green-500 text-white px-6 py-3 rounded-lg shadow-lg flex items-center space-x-2">
        <span>✓</span>
        <span>{{ successMessage }}</span>
      </div>
    </div>
    
    <div v-if="errorMessage" class="fixed top-20 right-4 z-50 animate-slide-down">
      <div class="bg-red-500 text-white px-6 py-3 rounded-lg shadow-lg flex items-center space-x-2">
        <span>✗</span>
        <span>{{ errorMessage }}</span>
      </div>
    </div>

    <!-- 错误提示 -->
    <div v-if="error" class="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
      <div class="flex items-center">
        <svg class="w-5 h-5 text-red-500 mr-2" fill="currentColor" viewBox="0 0 20 20">
          <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"></path>
        </svg>
        <p class="text-sm text-red-700 dark:text-red-400">{{ error }}</p>
      </div>
    </div>

    <!-- 加载骨架屏 -->
    <div v-if="loading" class="space-y-6">
      <div class="animate-pulse">
        <div class="h-48 bg-slate-200 dark:bg-dark-600 rounded-xl mb-6"></div>
        <div class="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <div class="h-32 bg-slate-200 dark:bg-dark-600 rounded-xl"></div>
          <div class="h-32 bg-slate-200 dark:bg-dark-600 rounded-xl"></div>
          <div class="h-32 bg-slate-200 dark:bg-dark-600 rounded-xl"></div>
          <div class="h-32 bg-slate-200 dark:bg-dark-600 rounded-xl"></div>
        </div>
      </div>
    </div>

    <!-- 主内容 -->
    <div v-else-if="me" class="space-y-6">
      <!-- 顶部个人资料卡片 -->
      <div class="relative overflow-hidden rounded-2xl shadow-xl">
        <!-- 背景封面 -->
        <div class="h-32 bg-gradient-to-r from-purple-500 via-pink-500 to-red-500 animate-gradient-x"></div>
        
        <!-- 个人信息 -->
        <div class="relative px-6 pb-6 bg-white dark:bg-dark-700 -mt-16">
          <div class="flex flex-col md:flex-row md:items-end md:justify-between">
            <!-- 头像和基本信息 -->
            <div class="flex items-end space-x-4">
              <div class="relative">
                <div class="w-28 h-28 bg-gradient-to-br from-primary-500 to-primary-600 rounded-2xl flex items-center justify-center shadow-xl border-4 border-white dark:border-dark-700">
                  <span class="text-white font-bold text-4xl">{{ me.username.charAt(0).toUpperCase() }}</span>
                </div>
                <!-- 等级徽章 -->
                <div :class="`absolute -bottom-2 -right-2 px-2 py-1 bg-${memberLevel.color}-500 rounded-lg shadow-lg text-white text-xs font-bold flex items-center space-x-1`">
                  <span>{{ memberLevel.icon }}</span>
                  <span>{{ memberLevel.name }}</span>
                </div>
              </div>
              
              <div class="pb-2">
                <h1 class="text-2xl font-bold text-slate-900 dark:text-slate-100">{{ me.username }}</h1>
                <p class="text-slate-500 dark:text-slate-400">{{ me.email }}</p>
                <p class="text-sm text-slate-400 dark:text-slate-500 mt-1">
                  {{ translateUi('uiMessages.m46d5fb107bd0', { value1: (daysRegistered) }) }}
                </p>
              </div>
            </div>
            
            <!-- 快速操作按钮 -->
            <div class="flex space-x-3 mt-4 md:mt-0">
              <button @click="showSettingsModal = true" class="btn-secondary px-4 py-2 text-sm">
                {{ translateUi('uiMessages.m6cebf2b41be8') }}
              </button>
              <button @click="$router.push('/')" class="btn-primary px-4 py-2 text-sm">
                {{ translateUi('uiMessages.m9929f3cdfaf0') }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 积分数据看板 -->
      <div v-if="stats" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <!-- 套餐积分 -->
        <div class="card p-6 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border-2 border-amber-200 dark:border-amber-700">
          <div class="flex items-center space-x-3 mb-4">
            <div class="w-12 h-12 bg-gradient-to-br from-amber-500 to-orange-600 rounded-xl flex items-center justify-center flex-shrink-0">
              <span class="text-2xl">💎</span>
            </div>
            <div>
              <p class="text-sm font-medium text-slate-600 dark:text-slate-400">{{ translateUi('imageGen.packagePoints') }}</p>
              <p v-if="(me.paid_package_points ?? me.package_points) > 0 && me.package_points_expires_at > Date.now()" class="text-xs text-amber-600 dark:text-amber-400">
                <span v-if="me.checkin_packages?.length">{{ formatPoints(me.paid_package_points) }} {{ translateUi('user.points') }} · </span>{{ translateUi('uiMessages.m0661973a2ebb', { value1: (formatExpireTime(me.package_points_expires_at)) }) }}
              </p>
            </div>
          </div>
          
          <div class="bg-white dark:bg-dark-700 rounded-lg p-4 space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400 flex-shrink-0">{{ translateUi('uiMessages.ma3b8cf736df2') }}</span>
              <span class="text-lg font-bold text-green-600 dark:text-green-400 truncate min-w-0 ml-2 text-right" :title="'+' + formatPoints(toPointsNumber(pointsStats.package.earned))">+{{ formatPoints(toPointsNumber(pointsStats.package.earned)) }}</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400 flex-shrink-0">{{ translateUi('uiMessages.m9845c165151d') }}</span>
              <span class="text-lg font-bold text-red-600 dark:text-red-400 truncate min-w-0 ml-2 text-right" :title="'-' + formatPoints(toPointsNumber(pointsStats.package.spent))">-{{ formatPoints(toPointsNumber(pointsStats.package.spent)) }}</span>
            </div>
            <div class="border-t-2 border-purple-200 dark:border-purple-700 pt-3">
              <div class="flex items-center justify-between">
                <span class="text-base font-semibold text-purple-700 dark:text-purple-300 flex-shrink-0">{{ translateUi('uiMessages.m32cdac4f29d7') }}</span>
                <span class="text-3xl font-bold text-purple-600 dark:text-purple-400 truncate min-w-0 ml-2 text-right" :title="formatPoints(getDisplayedPackagePoints(me))">{{ formatPoints(getDisplayedPackagePoints(me)) }}</span>
              </div>
              <p v-if="me.checkin_packages?.length" class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('user.checkinExpiry', { points: formatPoints(me.checkin_packages[0].points), date: new Date(me.checkin_packages[0].expiresAt).toLocaleString(uiLanguage) }) }}</p>
              <p v-if="me.subuser_package_points > 0" class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m11df74d8a241', { value1: formatPoints(me.subuser_package_points) }) }}<span v-if="me.subuser_package_expires_at"> · {{ translateUi('subuserList.nextExpiry', { date: new Date(me.subuser_package_expires_at).toLocaleString(uiLanguage) }) }}</span></p>
            </div>
          </div>
        </div>

        <!-- 永久积分 -->
        <div class="card p-6 bg-gradient-to-br from-purple-50 to-indigo-50 dark:from-purple-900/20 dark:to-indigo-900/20 border-2 border-purple-200 dark:border-purple-700">
          <div class="flex items-center space-x-3 mb-4">
            <div class="w-12 h-12 bg-gradient-to-br from-purple-500 to-indigo-600 rounded-xl flex items-center justify-center flex-shrink-0">
              <span class="text-2xl">⭐</span>
            </div>
            <div>
              <p class="text-sm font-medium text-slate-600 dark:text-slate-400">{{ translateUi('imageGen.permanentPoints') }}</p>
              <p class="text-xs text-purple-600 dark:text-purple-400">{{ me.is_subuser ? translateUi('uiMessages.m69f1b2587742') : translateUi('packages.neverExpires') }}</p>
            </div>
          </div>
          
          <div class="bg-white dark:bg-dark-700 rounded-lg p-4 space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400 flex-shrink-0">{{ translateUi('uiMessages.ma3b8cf736df2') }}</span>
              <span class="text-lg font-bold text-green-600 dark:text-green-400 truncate min-w-0 ml-2 text-right" :title="'+' + formatPoints(toPointsNumber(pointsStats.permanent.earned))">+{{ formatPoints(toPointsNumber(pointsStats.permanent.earned)) }}</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400 flex-shrink-0">{{ translateUi('uiMessages.m9845c165151d') }}</span>
              <span class="text-lg font-bold text-red-600 dark:text-red-400 truncate min-w-0 ml-2 text-right" :title="'-' + formatPoints(toPointsNumber(pointsStats.permanent.spent))">-{{ formatPoints(toPointsNumber(pointsStats.permanent.spent)) }}</span>
            </div>
            <div class="border-t-2 border-blue-200 dark:border-blue-700 pt-3">
              <div class="flex items-center justify-between">
                <span class="text-base font-semibold text-blue-700 dark:text-blue-300 flex-shrink-0">{{ translateUi('uiMessages.m32cdac4f29d7') }}</span>
                <span class="text-3xl font-bold text-blue-600 dark:text-blue-400 truncate min-w-0 ml-2 text-right" :title="formatPoints(getPermanentUserPoints(me))">{{ formatPoints(getPermanentUserPoints(me)) }}</span>
              </div>
              <p v-if="me.is_subuser" class="text-xs text-slate-500 dark:text-slate-400 mt-2">{{ translateUi('uiMessages.m737109751ae2', { value1: (formatPoints(getAllocatedPermanentPoints(me))) }) }}</p>
            </div>
          </div>
        </div>

        <!-- 账户余额 -->
        <div class="card p-6 bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border-2 border-green-200 dark:border-green-800">
          <div class="flex items-center justify-between mb-4">
            <div class="w-12 h-12 bg-gradient-to-br from-green-400 to-emerald-600 rounded-xl flex items-center justify-center">
              <span class="text-2xl">💰</span>
            </div>
            <div class="text-right">
              <p class="text-3xl font-bold text-green-600 dark:text-green-400">{{ formatMoney(me.balance) }}</p>
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.mffcbda29a59a') }}</p>
            </div>
          </div>
          <div class="flex items-center justify-between mb-3">
            <p class="text-sm font-medium text-slate-700 dark:text-slate-300">{{ translateUi('packages.accountBalance') }}</p>
            <button
              @click="refreshAccount()"
              :disabled="refreshingBalance"
              class="text-xs px-2 py-1 text-green-600 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/30 rounded transition-colors disabled:opacity-50"
              :title="translateUi('uiMessages.m6a676e75a839')"
            >
              🔄 {{ refreshingBalance ? translateUi('uiMessages.m609140d9c661') : translateUi('common.refresh') }}
            </button>
          </div>
          <div class="space-y-2">
            <button
              @click="openTransferModal"
              class="w-full px-4 py-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white text-sm font-medium rounded-lg hover:from-green-600 hover:to-emerald-700 transition-all duration-300 shadow-md hover:shadow-lg"
            >
              {{ translateUi('uiMessages.m116dd2a3df6e') }}
            </button>
            <button
              @click="openRechargeModal"
              class="w-full px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-medium rounded-lg hover:from-amber-600 hover:to-orange-600 transition-all duration-300 shadow-md hover:shadow-lg"
            >
              {{ translateUi('uiMessages.mcdc129558175') }}
            </button>
          </div>
        </div>

        <!-- 总积分 -->
        <div class="card p-6 hover:scale-105 transition-transform duration-300 bg-gradient-to-br from-indigo-500 to-purple-600">
          <div class="flex items-center justify-between mb-4">
            <div class="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center backdrop-blur">
              <span class="text-2xl">✨</span>
            </div>
            <div class="text-right min-w-0 flex-1 ml-3 overflow-hidden">
              <p class="text-3xl font-bold text-white truncate" :title="formatPoints(getTotalUserPoints(me))">{{ formatPoints(getTotalUserPoints(me)) }}</p>
              <p class="text-xs text-white/80">{{ translateUi('uiMessages.mdd4909c091ff') }}</p>
            </div>
          </div>
          <p class="text-sm font-medium text-white">{{ translateUi('uiMessages.m26849e6fee0c') }}</p>
        </div>
      </div>

      <!-- 创作统计看板 -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <!-- 生图数量 -->
        <div class="card p-5 bg-gradient-to-br from-blue-50 to-cyan-50 dark:from-blue-900/20 dark:to-cyan-900/20 border border-blue-200 dark:border-blue-800 hover:shadow-lg transition-all duration-300">
          <div class="flex items-center space-x-4">
            <div class="w-14 h-14 bg-gradient-to-br from-blue-500 to-cyan-600 rounded-xl flex items-center justify-center shadow-lg flex-shrink-0">
              <span class="text-2xl">🖼️</span>
            </div>
            <div class="flex-1">
              <p class="text-sm font-medium text-slate-600 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.m4eb58a7a05cc') }}</p>
              <p class="text-2xl font-bold text-blue-600 dark:text-blue-400">{{ stats?.totalImages || 0 }} <span class="text-sm font-normal text-slate-500">{{ translateUi('uiMessages.mf56a049fcc23') }}</span></p>
            </div>
          </div>
        </div>

        <!-- 生视频数量 -->
        <div class="card p-5 bg-gradient-to-br from-rose-50 to-pink-50 dark:from-rose-900/20 dark:to-pink-900/20 border border-rose-200 dark:border-rose-800 hover:shadow-lg transition-all duration-300">
          <div class="flex items-center space-x-4">
            <div class="w-14 h-14 bg-gradient-to-br from-rose-500 to-pink-600 rounded-xl flex items-center justify-center shadow-lg flex-shrink-0">
              <span class="text-2xl">🎬</span>
            </div>
            <div class="flex-1">
              <p class="text-sm font-medium text-slate-600 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.m2eef611b9f07') }}</p>
              <p class="text-2xl font-bold text-rose-600 dark:text-rose-400">{{ stats?.totalVideos || 0 }} <span class="text-sm font-normal text-slate-500">{{ translateUi('uiMessages.m0477dbbdee99') }}</span></p>
            </div>
          </div>
        </div>

        <!-- 邀请好友 -->
        <div class="card p-5 bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-900/20 dark:to-teal-900/20 border border-emerald-200 dark:border-emerald-800 hover:shadow-lg transition-all duration-300">
          <div class="flex items-center space-x-4">
            <div class="w-14 h-14 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-xl flex items-center justify-center shadow-lg flex-shrink-0">
              <span class="text-2xl">🎁</span>
            </div>
            <div class="flex-1">
              <p class="text-sm font-medium text-slate-600 dark:text-slate-400 mb-1">{{ translateUi('user.inviteShort') }}</p>
              <p class="text-2xl font-bold text-emerald-600 dark:text-emerald-400">{{ stats?.totalInvites || 0 }} <span class="text-sm font-normal text-slate-500">{{ translateUi('uiMessages.m50f5d65d5729') }}</span></p>
            </div>
          </div>
        </div>
      </div>

      <!-- 快捷入口区域 -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <!-- 套餐入口卡片 -->
        <div class="card p-6 bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-900/20 dark:to-indigo-900/20 border-2 border-blue-200 dark:border-blue-800 cursor-pointer hover:scale-105 transition-transform duration-300" @click="$router.push('/packages')">
          <div class="flex items-center justify-between">
            <!-- 左侧：图标和文字 -->
            <div class="flex items-center space-x-4">
              <div class="w-16 h-16 bg-gradient-to-br from-blue-400 to-indigo-500 rounded-2xl flex items-center justify-center shadow-lg">
                <span class="text-3xl">💎</span>
              </div>
              <div>
                <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1">{{ translateUi('nav.packages') }}</h3>
                <p class="text-sm text-slate-600 dark:text-slate-400">
                  {{ translateUi('uiMessages.m27234624854f') }}
                </p>
              </div>
            </div>

            <!-- 右侧：箭头 -->
            <div class="flex items-center">
              <svg class="w-6 h-6 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
              </svg>
            </div>
          </div>
        </div>

        <!-- 兑换券入口卡片 -->
        <div class="card p-6 bg-gradient-to-r from-pink-50 to-purple-50 dark:from-pink-900/20 dark:to-purple-900/20 border-2 border-pink-200 dark:border-pink-800 cursor-pointer hover:scale-105 transition-transform duration-300" @click="openVoucherModal">
          <div class="flex items-center justify-between">
            <!-- 左侧：图标和文字 -->
            <div class="flex items-center space-x-4">
              <div class="w-16 h-16 bg-gradient-to-br from-pink-400 to-purple-500 rounded-2xl flex items-center justify-center shadow-lg">
                <span class="text-3xl">🎫</span>
              </div>
              <div>
                <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1">{{ translateUi('nav.voucher') }}</h3>
                <p class="text-sm text-slate-600 dark:text-slate-400">
                  {{ translateUi('uiMessages.m2c45ee99d7fc') }}
                </p>
              </div>
            </div>

            <!-- 右侧：按钮 -->
          <div class="flex items-center">
            <button class="px-6 py-3 bg-gradient-to-r from-pink-500 to-purple-600 text-white font-bold rounded-xl shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-300">
              {{ translateUi('user.redeemNow') }}
            </button>
          </div>
        </div>
      </div>
      </div>

      <!-- 每日签到卡片 -->
      <div class="card p-6 bg-gradient-to-r from-orange-50 to-red-50 dark:from-orange-900/20 dark:to-red-900/20 border-2 border-orange-200 dark:border-orange-800">
        <div class="flex flex-col md:flex-row items-center justify-between gap-4">
          <!-- 左侧：签到信息 -->
          <div class="flex items-center space-x-4">
            <div class="w-16 h-16 bg-gradient-to-br from-orange-400 to-red-500 rounded-2xl flex items-center justify-center shadow-lg">
              <span class="text-3xl">📅</span>
            </div>
            <div>
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 mb-1">{{ translateUi('user.dailyCheckin') }}</h3>
              <div class="flex items-center space-x-4 text-sm">
                <div class="flex items-center space-x-1">
                  <span class="text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m53b333e7b09d') }}</span>
                  <span class="font-bold text-orange-600 dark:text-orange-400">{{ checkinStatus.consecutiveDays }}</span>
                  <span class="text-slate-600 dark:text-slate-400">{{ translateUi('time.days') }}</span>
                </div>
                <div class="w-px h-4 bg-slate-300 dark:bg-slate-600"></div>
                <div class="flex items-center space-x-1">
                  <span class="text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m23585a20337f') }}</span>
                  <span class="font-bold text-orange-600 dark:text-orange-400">{{ checkinStatus.totalDays }}</span>
                  <span class="text-slate-600 dark:text-slate-400">{{ translateUi('time.days') }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- 右侧：签到按钮 -->
          <button
            @click="doCheckin"
            :disabled="checkinStatus.hasCheckedInToday || checkinLoading"
            class="btn-primary px-8 py-3 text-lg font-bold shadow-lg transition-all duration-300"
            :class="{
              'opacity-50 cursor-not-allowed': checkinStatus.hasCheckedInToday,
              'hover:scale-105': !checkinStatus.hasCheckedInToday,
              'bg-gray-400': checkinStatus.hasCheckedInToday
            }"
          >
            <span v-if="checkinLoading">{{ translateUi('uiMessages.m8b95ce78c489') }}</span>
            <span v-else-if="checkinStatus.hasCheckedInToday">{{ translateUi('uiMessages.m143e7826da46') }}</span>
            <span v-else>{{ translateUi('uiMessages.m4925bd061bf7', { points: checkinStatus.reward ?? 1 }) }}</span>
          </button>
        </div>

        <!-- 签到说明 -->
        <div class="mt-4 pt-4 border-t border-orange-200 dark:border-orange-800">
          <p class="text-xs text-slate-600 dark:text-slate-400 flex items-center">
            <span class="mr-2">💡</span>
            {{ translateUi('uiMessages.mcbce2820a860') }}
          </p>
        </div>
      </div>

      <!-- 标签页导航 -->
      <div class="card p-1">
        <div class="flex space-x-1 overflow-x-auto">
          <button
            @click="activeTab = 'overview'"
            :class="['tab-button', { active: activeTab === 'overview' }]"
          >
            {{ translateUi('uiMessages.mb635a13efecb') }}
          </button>
          <button
            @click="activeTab = 'generation-records'; generationRecordTab = 'images'"
            :class="['tab-button', { active: activeTab === 'generation-records' }]"
          >
            {{ translateUi('uiMessages.m353b914156c6') }}
          </button>
          <button
            @click="activeTab = 'points'"
            :class="['tab-button', { active: activeTab === 'points' }]"
          >
            {{ translateUi('uiMessages.m2938d6870a73') }}
          </button>
          <button
            @click="activeTab = 'bills'; loadBillOrders()"
            :class="['tab-button', { active: activeTab === 'bills' }]"
          >
            {{ translateUi('uiMessages.ma4c734da1234') }}
          </button>
          <button
            @click="activeTab = 'invite'"
            :class="['tab-button', { active: activeTab === 'invite' }]"
          >
            {{ translateUi('uiMessages.m9bcf101e1ace') }}
          </button>
          <button
            v-if="me?.referral_enabled"
            @click="activeTab = 'referral'; loadReferralData()"
            :class="['tab-button', { active: activeTab === 'referral' }]"
          >
            {{ translateUi('uiMessages.m07eb9f15f061') }}
          </button>
          <button
            @click="activeTab = 'community'; switchCommunitySubTab(communitySubTab)"
            :class="['tab-button', { active: activeTab === 'community' }]"
          >
            {{ translateUi('uiMessages.m340e180ae22c') }}
          </button>
        </div>
      </div>

      <!-- 标签页内容 -->
      <div class="space-y-6">
        <!-- 概览 Tab -->
        <div v-show="activeTab === 'overview'" class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <!-- 最近作品 -->
          <div class="card p-6">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center">
                <span class="mr-2">🖼️</span>
                {{ translateUi('uiMessages.m71f8135a4eac') }}
              </h3>
              <button @click="activeTab = 'generation-records'; generationRecordTab = 'images'" class="text-sm text-primary-600 hover:text-primary-700">
                {{ translateUi('uiMessages.m5c5e7ecb6133') }}
              </button>
            </div>
            
            <div v-if="recentImages.length === 0" class="text-center py-8">
              <div class="w-16 h-16 mx-auto mb-3 bg-slate-100 dark:bg-dark-600 rounded-full flex items-center justify-center">
                <span class="text-2xl">🎨</span>
              </div>
              <p class="text-slate-500 dark:text-slate-400 text-sm">{{ translateUi('uiMessages.me1f1b277b0cf') }}</p>
            </div>
            
            <div v-else class="grid grid-cols-3 gap-2">
              <div
                v-for="image in recentImages.slice(0, 6)"
                :key="image.id"
                @click="viewImage(image)"
                class="aspect-square rounded-lg overflow-hidden cursor-pointer hover:scale-105 transition-transform duration-200 shadow-md bg-slate-100 dark:bg-dark-700"
              >
                <CachedImage
                  :src="getImageDisplayUrl(image)"
                  :placeholder="makeHistoryImagePlaceholder(image)"
                  :alt="image.prompt || translateUi('uiMessages.m8e0a6fa69dca')"
                  wrapper-class="w-full h-full"
                  img-class="w-full h-full object-contain"
                  loading="lazy"
                />
              </div>
            </div>
          </div>

          <!-- 积分流水预览 -->
          <div class="card p-6">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center">
                <span class="mr-2">📈</span>
                {{ translateUi('uiMessages.md634d7bb0c5b') }}
              </h3>
              <button @click="activeTab = 'points'" class="text-sm text-primary-600 hover:text-primary-700">
                {{ translateUi('uiMessages.m786577183846') }}
              </button>
            </div>
            
            <div v-if="ledger.length === 0" class="text-center py-8">
              <p class="text-slate-500 dark:text-slate-400 text-sm">{{ translateUi('uiMessages.m23069a877b5d') }}</p>
            </div>
            
            <div v-else class="space-y-2">
              <div
                v-for="(item, index) in ledger.slice(0, 5)"
                :key="index"
                class="flex items-center justify-between p-3 bg-slate-50 dark:bg-dark-600/30 rounded-lg"
              >
                <div class="flex items-center space-x-3">
                  <div class="w-8 h-8 rounded-full flex items-center justify-center" :class="getTransactionIcon(item.type).bg">
                    <span class="text-sm">{{ getTransactionIcon(item.type).icon }}</span>
                  </div>
                  <div>
                    <p class="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {{ getTransactionTypeText(item.type) }}
                    </p>
                    <p class="text-xs text-slate-500 dark:text-slate-400">
                      {{ new Date(item.ts).toLocaleDateString() }}
                    </p>
                  </div>
                </div>
                <p
                  class="font-bold"
                  :class="item.value > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'"
                >
                  {{ item.value > 0 ? '+' : '' }}{{ formatPoints(item.value) }}
                </p>
              </div>
            </div>
          </div>
        </div>

        <!-- 我的生成记录 Tab -->
        <div v-show="activeTab === 'generation-records'" class="space-y-6">
          <div class="card p-2">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                @click="generationRecordTab = 'images'"
                :class="['w-full px-4 py-2 rounded-lg text-sm font-medium transition-colors text-center whitespace-nowrap', generationRecordTab === 'images' ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-dark-600']"
              >
                {{ translateUi('uiMessages.me8f01fdccb7d') }}
              </button>
              <button
                @click="generationRecordTab = 'videos'"
                :class="['w-full px-4 py-2 rounded-lg text-sm font-medium transition-colors text-center whitespace-nowrap', generationRecordTab === 'videos' ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-dark-600']"
              >
                {{ translateUi('uiMessages.mceeb6d5bd898') }}
              </button>
            </div>
          </div>

          <div v-show="generationRecordTab === 'images'">
          <div class="card p-6">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-xl font-bold gradient-text flex items-center">
                <span class="mr-2">🖼️</span>
                {{ translateUi('uiMessages.m1aaf1ff935bf') }}
              </h3>
              <div class="text-sm text-slate-600 dark:text-slate-400">
                {{ translateUi('uiMessages.mc8c04a35da48', { value1: (imagesTotal) }) }}
              </div>
            </div>
            
            <!-- 历史记录保留提示 -->
            <div class="mb-4 p-4 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border-2 border-amber-200 dark:border-amber-800 rounded-xl">
              <div class="flex items-start space-x-3">
                <div class="flex-shrink-0 w-10 h-10 bg-amber-500 rounded-full flex items-center justify-center">
                  <span class="text-xl">⚠️</span>
                </div>
                <div class="flex-1">
                  <h4 class="font-bold text-amber-900 dark:text-amber-300 mb-1">
                    {{ translateUi('uiMessages.m282accd29ee5') }}
                  </h4>
                  <p class="text-sm text-amber-800 dark:text-amber-400 leading-relaxed">
                    {{ translateUi('uiMessages.m95523ab1c909') }}
                  </p>
                  <div class="mt-2 flex items-center space-x-2 text-xs text-amber-700 dark:text-amber-500">
                    <span>💡</span>
                    <span>{{ translateUi('uiMessages.ma8e9edbe7280') }}</span>
                  </div>
                </div>
              </div>
            </div>
            
            <!-- 筛选工具栏 -->
            <div class="mb-4 p-4 bg-slate-50 dark:bg-dark-700 rounded-xl space-y-3">
              <div class="image-history-filter-toolbar grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(150px,170px)_minmax(180px,1fr)_minmax(280px,300px)_auto_auto_auto_auto] items-center gap-3">
                <!-- 星级筛选下拉 -->
                <select
                  v-model="imageFilter.rating"
                  :class="[
                    'w-full px-3 py-2 rounded-lg text-sm font-medium transition-all border',
                    imageFilter.rating > 0 
                      ? 'bg-amber-500 text-white border-amber-500' 
                      : 'bg-white dark:bg-dark-600 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-dark-500'
                  ]"
                >
                  <option :value="0">{{ translateUi('uiMessages.m485e3f288c8d') }}</option>
                  <option :value="5">{{ translateUi('uiMessages.m3746a4aa4d91') }}</option>
                  <option :value="4">{{ translateUi('uiMessages.m4c0a7c502ce6') }}</option>
                  <option :value="3">{{ translateUi('uiMessages.me1452b0f2927') }}</option>
                  <option :value="2">{{ translateUi('uiMessages.m0ea2cdf0e832') }}</option>
                  <option :value="1">{{ translateUi('uiMessages.md93883019383') }}</option>
                </select>
                
                <!-- 关键词搜索 -->
                <input
                  v-model="imageFilter.keyword"
                  type="text"
                  :placeholder="translateUi('uiMessages.mf39e32dab749')"
                  class="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                  @keyup.enter="applyImageFilter"
                />
                
                <!-- 日期筛选 -->
                <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <input
                    v-model="imageFilter.dateFrom"
                    type="date"
                    class="w-full min-w-0 px-2 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                  />
                  <span class="text-slate-400">-</span>
                  <input
                    v-model="imageFilter.dateTo"
                    type="date"
                    class="w-full min-w-0 px-2 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                  />
                </div>
                
                <!-- 排序 -->
                <select
                  v-model="imageFilter.sortBy"
                  class="w-full px-2 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                >
                  <option value="date">{{ translateUi('uiMessages.mda59a7e8ebc6') }}</option>
                  <option value="rating">{{ translateUi('uiMessages.m5a26c6329b61') }}</option>
                </select>
                <button
                  @click="imageFilter.sortOrder = imageFilter.sortOrder === 'desc' ? 'asc' : 'desc'"
                  class="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-dark-500 whitespace-nowrap"
                >
                  {{ imageFilter.sortOrder === 'desc' ? translateUi('uiMessages.m3443ef9e6848') : translateUi('uiMessages.mb612a2ab4329') }}
                </button>
                
                <!-- 查询按钮 -->
                <button
                  @click="applyImageFilter"
                  class="w-full px-4 py-2 rounded-lg text-sm font-medium bg-primary-500 text-white hover:bg-primary-600 transition-all flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  {{ translateUi('uiMessages.mc2560260fc58') }}
                </button>
                
                <!-- 重置按钮 -->
                <button
                  @click="resetImageFilter"
                  class="w-full px-3 py-2 rounded-lg text-sm font-medium bg-slate-200 dark:bg-dark-500 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-dark-400 transition-all whitespace-nowrap"
                >
                  {{ translateUi('common.reset') }}
                </button>
                
                <!-- 批量操作 -->
                <button
                  @click="toggleImageSelectMode"
                  :class="[
                    'w-full px-3 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-1 whitespace-nowrap',
                    imageSelectMode 
                      ? 'bg-primary-500 text-white' 
                      : 'bg-white dark:bg-dark-600 text-slate-600 dark:text-slate-300 hover:bg-primary-50 dark:hover:bg-primary-900/20'
                  ]"
                >
                  ☑️ {{ imageSelectMode ? translateUi('uiMessages.m74966e20df2e') : translateUi('uiMessages.m9ab296886086') }}
                </button>
              </div>
              
              <!-- 批量操作栏 -->
              <div v-if="imageSelectMode" class="flex items-center gap-3 pt-2 border-t border-slate-200 dark:border-dark-600">
                <button
                  @click="toggleAllImages"
                  class="px-3 py-1.5 rounded-lg text-sm font-medium bg-slate-200 dark:bg-dark-500 text-slate-700 dark:text-slate-300 hover:bg-slate-300 transition-all"
                >
                  {{ selectedImages.size === recentImages.length ? translateUi('common.deselectAll') : translateUi('common.selectAll') }}
                </button>
                <span class="text-sm text-slate-500 dark:text-slate-400">
                  {{ translateUi('uiMessages.mdb1c80d27797', { value1: (selectedImages.size) }) }}
                </span>
                <button
                  @click="batchDownloadImages"
                  :disabled="selectedImages.size === 0 || imageDownloading"
                  class="px-4 py-1.5 rounded-lg text-sm font-medium bg-green-500 text-white hover:bg-green-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                >
                  <span v-if="imageDownloading">{{ translateUi('uiMessages.m4387b3f472ea') }}</span>
                  <span v-else>{{ translateUi('uiMessages.mec24282ffe3d') }}</span>
                </button>
              </div>
            </div>
            
            <div v-if="recentImages.length === 0 && !loading" class="text-center py-12">
              <div class="w-20 h-20 mx-auto mb-4 bg-gradient-to-br from-slate-100 to-slate-200 dark:from-dark-600 dark:to-dark-700 rounded-full flex items-center justify-center">
                <span class="text-3xl">🎨</span>
              </div>
              <p class="text-slate-500 dark:text-slate-400 mb-4">{{ translateUi('uiMessages.me1f1b277b0cf') }}</p>
              <button @click="$router.push('/')" class="btn-primary px-6 py-2">
                {{ translateUi('landing.startCreating') }}
              </button>
            </div>
            
            <!-- 瀑布流网格 + 无限滚动 -->
            <div 
              v-else
              class="max-h-[800px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-dark-600 scrollbar-track-transparent"
              @scroll="handleScroll"
            >
              <div class="history-masonry history-masonry-images">
                <div
                  v-for="image in recentImages"
                  :key="image.id"
                  :class="[
                    'history-masonry-item group relative rounded-xl overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 bg-white dark:bg-dark-700 border border-slate-200/70 dark:border-dark-600',
                    imageSelectMode && selectedImages.has(image.id) ? 'ring-4 ring-primary-500' : ''
                  ]"
                  @click="imageSelectMode ? toggleImageSelection(image.id) : viewImage(image)"
                >
                  <div class="relative bg-slate-100 dark:bg-dark-800 flex items-center justify-center history-image-stage" :style="getImagePreviewAspectStyle(image)">
                    <CachedImage
                      :src="getImageDisplayUrl(image)"
                      :placeholder="makeHistoryImagePlaceholder(image)"
                      :alt="image.prompt || translateUi('uiMessages.m8e0a6fa69dca')"
                      wrapper-class="w-full h-full"
                      img-class="w-full h-full object-contain"
                      loading="lazy"
                    />
                  
                    <!-- 选择复选框 -->
                    <div v-if="imageSelectMode" class="absolute top-2 left-2 z-10">
                      <div :class="[
                        'w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all',
                        selectedImages.has(image.id) 
                          ? 'bg-primary-500 border-primary-500 text-white' 
                          : 'bg-white/80 border-slate-300'
                      ]">
                        <span v-if="selectedImages.has(image.id)" class="text-xs">✓</span>
                      </div>
                    </div>
                    
                    <!-- 星标和备注标识 -->
                    <div class="absolute top-2 right-2 z-10 flex items-center gap-1 history-image-overlay-actions">
                      <!-- 星级显示/编辑 -->
                      <div v-if="!imageSelectMode" class="relative group/rating">
                        <button
                          :class="[
                            'px-2 py-1 rounded-lg flex items-center gap-0.5 transition-all text-xs shadow-sm backdrop-blur',
                            image.rating > 0 
                              ? 'bg-amber-500 text-white' 
                              : 'bg-black/35 text-white/80 hover:bg-amber-500 hover:text-white'
                          ]"
                        >
                          <span v-if="image.rating > 0">{{ '⭐'.repeat(image.rating) }}</span>
                          <span v-else>☆</span>
                        </button>
                        <!-- 星级选择弹出 -->
                        <div class="absolute right-0 top-full mt-1 hidden group-hover/rating:flex flex-col bg-white dark:bg-dark-700 rounded-lg shadow-xl border border-slate-200 dark:border-dark-600 overflow-hidden z-20">
                          <button @click.stop="updateImageRating(image.id, 5)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.m3746a4aa4d91') }}</button>
                          <button @click.stop="updateImageRating(image.id, 4)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.m4c0a7c502ce6') }}</button>
                          <button @click.stop="updateImageRating(image.id, 3)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.me1452b0f2927') }}</button>
                          <button @click.stop="updateImageRating(image.id, 2)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.m0ea2cdf0e832') }}</button>
                          <button @click.stop="updateImageRating(image.id, 1)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.md93883019383') }}</button>
                          <button @click.stop="updateImageRating(image.id, 0)" class="px-3 py-1.5 text-xs hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500 whitespace-nowrap">{{ translateUi('uiMessages.m21e4efe5fec4') }}</button>
                        </div>
                      </div>
                      <div v-if="image.note" class="w-7 h-7 rounded-full bg-blue-500 text-white flex items-center justify-center text-xs shadow-sm">
                        📝
                      </div>
                    </div>
                    
                    <!-- 悬停遮罩 -->
                    <div v-if="!imageSelectMode" class="absolute inset-0 z-10 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center space-x-2">
                      <button
                        @click.stop="viewImage(image)"
                        class="p-2 bg-white/20 backdrop-blur rounded-lg hover:bg-white/30 transition-colors"
                        :title="translateUi('uiMessages.mdb8db0530432')"
                      >
                        <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path>
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path>
                        </svg>
                      </button>
                      <button
                        @click.stop="startEditNote('image', image.id, image.note)"
                        class="p-2 bg-blue-500/80 backdrop-blur rounded-lg hover:bg-blue-600 transition-colors"
                        :title="translateUi('uiMessages.m2d22af42a79f')"
                      >
                        <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path>
                        </svg>
                      </button>
                      <a
                        :href="getMediaUrl(image.url)"
                        :download="image.note ? `${sanitizeFilename(image.note)}.png` : `image-${image.id}.png`"
                        class="p-2 bg-green-500/80 backdrop-blur rounded-lg hover:bg-green-600 transition-colors"
                        :title="translateUi('common.download')"
                        @click.stop
                      >
                        <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
                        </svg>
                      </a>
                      <button v-if="me && me.can_delete_history !== false"
                        @click.stop="deleteImage(image.id)"
                        class="p-2 bg-red-500/80 backdrop-blur rounded-lg hover:bg-red-600 transition-colors"
                        :title="translateUi('common.delete')"
                      >
                        <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path>
                        </svg>
                      </button>
                    </div>
                  </div>
                  
                  <!-- 信息标签 -->
                  <div class="p-3 bg-white dark:bg-dark-700">
                    <p v-if="image.note" class="text-xs text-amber-600 dark:text-amber-300 font-medium line-clamp-2 mb-1">📝 {{ image.note }}</p>
                    <p class="text-xs text-slate-700 dark:text-slate-200 line-clamp-3 break-words leading-relaxed">{{ image.prompt || translateUi('uiMessages.m827d156d9b4f') }}</p>
                  </div>
                </div>
              </div>
              
              <!-- 加载更多状态 -->
              <div v-if="imagesLoading" class="text-center py-8">
                <div class="inline-flex items-center space-x-2 text-primary-600 dark:text-primary-400">
                  <svg class="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  <span class="text-sm font-medium">{{ translateUi('common.loading') }}</span>
                </div>
              </div>
              
              <!-- 没有更多数据 -->
              <div v-else-if="!imagesHasMore && recentImages.length > 0" class="text-center py-8">
                <p class="text-sm text-slate-500 dark:text-slate-400">
                  {{ translateUi('uiMessages.m06d8dd7432c7') }}
                </p>
              </div>
              
              <!-- 滚动提示 -->
              <div v-else-if="imagesHasMore" class="text-center py-4">
                <p class="text-xs text-slate-400 dark:text-slate-500">
                  {{ translateUi('uiMessages.m3cb3220f39ee') }}
                </p>
              </div>
            </div>
          </div>
        </div>

          <div v-show="generationRecordTab === 'videos'">
          <div class="card p-6">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-xl font-bold gradient-text flex items-center">
                <span class="mr-2">🎬</span>
                {{ translateUi('uiMessages.m71976de9794c') }}
              </h3>
              <div class="text-sm text-slate-600 dark:text-slate-400">
                {{ translateUi('uiMessages.m8729d418390e', { value1: (videosTotal) }) }}
              </div>
            </div>
            
            <!-- 历史记录保留提示 -->
            <div class="mb-4 p-4 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border-2 border-amber-200 dark:border-amber-800 rounded-xl">
              <div class="flex items-start space-x-3">
                <div class="flex-shrink-0 w-10 h-10 bg-amber-500 rounded-full flex items-center justify-center">
                  <span class="text-xl">⚠️</span>
                </div>
                <div class="flex-1">
                  <h4 class="font-bold text-amber-900 dark:text-amber-300 mb-1">
                    {{ translateUi('uiMessages.mc671f98fe00a') }}
                  </h4>
                  <p class="text-sm text-amber-800 dark:text-amber-400 leading-relaxed">
                    {{ translateUi('uiMessages.meccfb5024ba5') }}
                  </p>
                  <div class="mt-2 flex items-center space-x-2 text-xs text-amber-700 dark:text-amber-500">
                    <span>💡</span>
                    <span>{{ translateUi('uiMessages.me69a8c525821') }}</span>
                  </div>
                </div>
              </div>
            </div>
            
            <!-- 筛选工具栏 -->
            <div class="mb-4 p-4 bg-slate-50 dark:bg-dark-700 rounded-xl space-y-3">
              <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(150px,170px)_minmax(180px,1fr)_minmax(280px,300px)_auto_auto_auto_auto] items-center gap-3">
                <!-- 星级筛选下拉 -->
                <select
                  v-model="videoFilter.rating"
                  :class="[
                    'w-full px-3 py-2 rounded-lg text-sm font-medium transition-all border',
                    videoFilter.rating > 0 
                      ? 'bg-amber-500 text-white border-amber-500' 
                      : 'bg-white dark:bg-dark-600 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-dark-500'
                  ]"
                >
                  <option :value="0">{{ translateUi('uiMessages.m485e3f288c8d') }}</option>
                  <option :value="5">{{ translateUi('uiMessages.m3746a4aa4d91') }}</option>
                  <option :value="4">{{ translateUi('uiMessages.m4c0a7c502ce6') }}</option>
                  <option :value="3">{{ translateUi('uiMessages.me1452b0f2927') }}</option>
                  <option :value="2">{{ translateUi('uiMessages.m0ea2cdf0e832') }}</option>
                  <option :value="1">{{ translateUi('uiMessages.md93883019383') }}</option>
                </select>
                
                <!-- 关键词搜索 -->
                <input
                  v-model="videoFilter.keyword"
                  type="text"
                  :placeholder="translateUi('uiMessages.mf39e32dab749')"
                  class="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                  @keyup.enter="applyVideoFilter"
                />
                
                <!-- 日期筛选 -->
                <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <input
                    v-model="videoFilter.dateFrom"
                    type="date"
                    class="w-full min-w-0 px-2 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                  />
                  <span class="text-slate-400">-</span>
                  <input
                    v-model="videoFilter.dateTo"
                    type="date"
                    class="w-full min-w-0 px-2 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                  />
                </div>
                
                <!-- 排序 -->
                <select
                  v-model="videoFilter.sortBy"
                  class="w-full px-2 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300"
                >
                  <option value="date">{{ translateUi('uiMessages.mda59a7e8ebc6') }}</option>
                  <option value="rating">{{ translateUi('uiMessages.m5a26c6329b61') }}</option>
                </select>
                <button
                  @click="videoFilter.sortOrder = videoFilter.sortOrder === 'desc' ? 'asc' : 'desc'"
                  class="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-dark-600 border border-slate-200 dark:border-dark-500 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-dark-500 whitespace-nowrap"
                >
                  {{ videoFilter.sortOrder === 'desc' ? translateUi('uiMessages.m3443ef9e6848') : translateUi('uiMessages.mb612a2ab4329') }}
                </button>
                
                <!-- 查询按钮 -->
                <button
                  @click="applyVideoFilter"
                  class="w-full px-4 py-2 rounded-lg text-sm font-medium bg-primary-500 text-white hover:bg-primary-600 transition-all flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  {{ translateUi('uiMessages.mc2560260fc58') }}
                </button>
                
                <!-- 重置按钮 -->
                <button
                  @click="resetVideoFilter"
                  class="w-full px-3 py-2 rounded-lg text-sm font-medium bg-slate-200 dark:bg-dark-500 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-dark-400 transition-all whitespace-nowrap"
                >
                  {{ translateUi('common.reset') }}
                </button>
                
                <!-- 批量操作 -->
                <button
                  @click="toggleVideoSelectMode"
                  :class="[
                    'w-full px-3 py-2 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-1 whitespace-nowrap',
                    videoSelectMode 
                      ? 'bg-primary-500 text-white' 
                      : 'bg-white dark:bg-dark-600 text-slate-600 dark:text-slate-300 hover:bg-primary-50 dark:hover:bg-primary-900/20'
                  ]"
                >
                  ☑️ {{ videoSelectMode ? translateUi('uiMessages.m74966e20df2e') : translateUi('uiMessages.m9ab296886086') }}
                </button>
              </div>
              
              <!-- 批量操作栏 -->
              <div v-if="videoSelectMode" class="flex items-center gap-3 pt-2 border-t border-slate-200 dark:border-dark-600">
                <button
                  @click="toggleAllVideos"
                  class="px-3 py-1.5 rounded-lg text-sm font-medium bg-slate-200 dark:bg-dark-500 text-slate-700 dark:text-slate-300 hover:bg-slate-300 transition-all"
                >
                  {{ selectedVideos.size === recentVideos.filter(v => v.video_url).length ? translateUi('common.deselectAll') : translateUi('uiMessages.m52e1023ccc79') }}
                </button>
                <span class="text-sm text-slate-500 dark:text-slate-400">
                  {{ translateUi('uiMessages.mdb1c80d27797', { value1: (selectedVideos.size) }) }}
                </span>
                <button
                  @click="batchDownloadVideos"
                  :disabled="selectedVideos.size === 0 || videoDownloading"
                  class="px-4 py-1.5 rounded-lg text-sm font-medium bg-green-500 text-white hover:bg-green-600 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1"
                >
                  <span v-if="videoDownloading">{{ translateUi('uiMessages.m4387b3f472ea') }}</span>
                  <span v-else>{{ translateUi('uiMessages.mec24282ffe3d') }}</span>
                </button>
              </div>
            </div>
            
            <div v-if="recentVideos.length === 0 && !loading" class="text-center py-12">
              <div class="w-20 h-20 mx-auto mb-4 bg-gradient-to-br from-slate-100 to-slate-200 dark:from-dark-600 dark:to-dark-700 rounded-full flex items-center justify-center">
                <span class="text-3xl">🎬</span>
              </div>
              <p class="text-slate-500 dark:text-slate-400 mb-4">{{ translateUi('uiMessages.md936df4dffc9') }}</p>
              <button @click="$router.push('/video')" class="btn-primary px-6 py-2">
                {{ translateUi('landing.startCreating') }}
              </button>
            </div>
            
            <!-- 视频网格 + 无限滚动 -->
            <div 
              v-else
              class="max-h-[800px] overflow-y-auto pr-2 scrollbar-thin scrollbar-thumb-slate-300 dark:scrollbar-thumb-dark-600 scrollbar-track-transparent"
              @scroll="handleVideoScroll"
            >
              <div class="history-masonry history-masonry-videos">
                <div
                  v-for="video in recentVideos"
                  :key="video.id"
                  :class="[
                    'history-masonry-item group relative rounded-xl overflow-hidden shadow-md hover:shadow-xl transition-all duration-300 bg-slate-50 dark:bg-dark-700',
                    videoSelectMode && selectedVideos.has(video.id) ? 'ring-4 ring-primary-500' : ''
                  ]"
                >
                  <!-- 视频预览 -->
                  <div class="bg-black relative cursor-pointer history-video-stage" :style="getVideoPreviewAspectStyle(video)" @click="videoSelectMode && video.video_url ? toggleVideoSelection(video.id) : viewVideo(video)">
                    <video
                      v-if="video.video_url"
                      :src="getMediaUrl(video.video_url)" v-stream-video="getMediaUrl(video.video_url)"
                      class="w-full h-full object-contain"
                      muted
                      playsinline
                    ></video>
                    <div v-else class="absolute inset-0 flex flex-col items-center justify-center text-slate-400">
                      <div class="text-4xl mb-2">⏳</div>
                      <div class="text-sm">{{ formatVideoStatus(video.status) }}</div>
                      <div v-if="displayVideoProgress(video)" class="text-xs mt-1 opacity-75">{{ displayVideoProgress(video) }}</div>
                    </div>
                    
                    <!-- 选择复选框 -->
                    <div v-if="videoSelectMode && video.video_url" class="absolute top-2 left-2 z-10">
                      <div :class="[
                        'w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all',
                        selectedVideos.has(video.id) 
                          ? 'bg-primary-500 border-primary-500 text-white' 
                          : 'bg-white/80 border-slate-300'
                      ]">
                        <span v-if="selectedVideos.has(video.id)" class="text-xs">✓</span>
                      </div>
                    </div>
                    
                    <!-- 星标和备注标识 -->
                    <div class="absolute top-2 right-2 flex items-center gap-1">
                      <!-- 星级显示/编辑 -->
                      <div v-if="!videoSelectMode" class="relative group/rating">
                        <button
                          :class="[
                            'px-2 py-1 rounded-lg flex items-center gap-0.5 transition-all text-xs',
                            video.rating > 0 
                              ? 'bg-amber-500 text-white' 
                              : 'bg-black/30 text-white/70 hover:bg-amber-500 hover:text-white'
                          ]"
                        >
                          <span v-if="video.rating > 0">{{ '⭐'.repeat(video.rating) }}</span>
                          <span v-else>☆</span>
                        </button>
                        <!-- 星级选择弹出 -->
                        <div class="absolute right-0 top-full mt-1 hidden group-hover/rating:flex flex-col bg-white dark:bg-dark-700 rounded-lg shadow-xl border border-slate-200 dark:border-dark-600 overflow-hidden z-20">
                          <button @click.stop="updateVideoRating(video.id, 5)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.m3746a4aa4d91') }}</button>
                          <button @click.stop="updateVideoRating(video.id, 4)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.m4c0a7c502ce6') }}</button>
                          <button @click.stop="updateVideoRating(video.id, 3)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.me1452b0f2927') }}</button>
                          <button @click.stop="updateVideoRating(video.id, 2)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.m0ea2cdf0e832') }}</button>
                          <button @click.stop="updateVideoRating(video.id, 1)" class="px-3 py-1.5 text-xs hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap">{{ translateUi('uiMessages.md93883019383') }}</button>
                          <button @click.stop="updateVideoRating(video.id, 0)" class="px-3 py-1.5 text-xs hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500 whitespace-nowrap">{{ translateUi('uiMessages.m21e4efe5fec4') }}</button>
                        </div>
                      </div>
                      <div v-if="video.note" class="w-7 h-7 rounded-full bg-blue-500 text-white flex items-center justify-center text-xs">
                        📝
                      </div>
                    </div>
                    
                    <!-- 悬停播放图标 -->
                    <div v-if="!videoSelectMode" class="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <div class="text-white text-5xl">▶️</div>
                    </div>
                    
                    <!-- 时长标签 -->
                    <div class="absolute bottom-2 right-2 px-2 py-1 rounded-md text-xs bg-black/70 text-white backdrop-blur-sm">
                      {{ video.duration }}s
                    </div>
                  </div>
                  
                  <!-- 视频信息 -->
                  <div class="p-4 space-y-2">
                    <!-- 备注显示 -->
                    <p v-if="video.note" class="text-xs text-amber-600 dark:text-amber-400 font-medium truncate">
                      📝 {{ video.note }}
                    </p>
                    
                    <p class="text-sm text-slate-900 dark:text-white line-clamp-2 font-medium">
                      {{ video.prompt }}
                    </p>
                    
                    <div class="flex items-center justify-between text-xs">
                      <span :class="videoStatusColor(video.status)" class="font-medium">
                        {{ formatVideoStatus(video.status) }}
                      </span>
                      <span class="text-slate-500 dark:text-slate-400">
                        {{ new Date(video.created_at).toLocaleDateString() }}
                      </span>
                    </div>
                    
                    <div class="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span class="px-2 py-0.5 bg-slate-200 dark:bg-slate-600 rounded">{{ getVideoModelName(video) }}</span>
                      <span class="px-2 py-0.5 bg-slate-200 dark:bg-slate-600 rounded">{{ video.aspect_ratio }}</span>
                    </div>
                    
                    <!-- 操作按钮 -->
                    <div class="flex items-center gap-2 pt-2">
                      <button
                        @click="viewVideo(video)"
                        class="flex-1 px-3 py-2 bg-primary-600 hover:bg-primary-700 text-white text-xs rounded-lg transition-colors"
                      >
                        {{ translateUi('uiMessages.m7bb2fd299841') }}
                      </button>
                      <button
                        @click="startEditNote('video', video.id, video.note)"
                        class="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs rounded-lg transition-colors"
                        :title="translateUi('uiMessages.m2d22af42a79f')"
                      >
                        📝
                      </button>
                      <a
                        v-if="video.video_url"
                        :href="getMediaUrl(video.video_url)"
                        :download="video.note ? `${sanitizeFilename(video.note)}.mp4` : `video-${video.id}.mp4`"
                        class="flex-1 px-3 py-2 bg-green-600 hover:bg-green-700 text-white text-xs rounded-lg transition-colors text-center"
                        @click.stop
                      >
                        {{ translateUi('uiMessages.m0e08e4498c63') }}
                      </a>
                      <button
                        v-else
                        disabled
                        class="flex-1 px-3 py-2 bg-slate-300 dark:bg-slate-600 text-slate-500 dark:text-slate-400 text-xs rounded-lg cursor-not-allowed"
                      >
                        {{ translateUi('uiMessages.m0e08e4498c63') }}
                      </button>
                      <button v-if="me && me.can_delete_history !== false"
                        @click="deleteVideo(video.id)"
                        class="px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-xs rounded-lg transition-colors"
                        :title="translateUi('uiMessages.me2877981fea6')"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              
              <!-- 加载更多状态 -->
              <div v-if="videosLoading" class="text-center py-8">
                <div class="inline-flex items-center space-x-2 text-primary-600 dark:text-primary-400">
                  <svg class="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  <span class="text-sm font-medium">{{ translateUi('common.loading') }}</span>
                </div>
              </div>
              
              <!-- 没有更多数据 -->
              <div v-else-if="!videosHasMore && recentVideos.length > 0" class="text-center py-8">
                <p class="text-sm text-slate-500 dark:text-slate-400">
                  {{ translateUi('uiMessages.mdd2de39ecfc6') }}
                </p>
              </div>
              
              <!-- 滚动提示 -->
              <div v-else-if="videosHasMore" class="text-center py-4">
                <p class="text-xs text-slate-400 dark:text-slate-500">
                  {{ translateUi('uiMessages.m3cb3220f39ee') }}
                </p>
              </div>
            </div>
          </div>
        </div>
        </div>

        <!-- 积分详情 Tab -->
        <div v-show="activeTab === 'points'">
          <!-- 积分统计概览 -->
          <div class="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
            <!-- 永久积分 -->
            <div class="card p-6 bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20 border-2 border-blue-200 dark:border-blue-700">
              <div class="flex items-center justify-between mb-4">
                <h4 class="text-lg font-bold text-blue-900 dark:text-blue-100">{{ translateUi('uiMessages.macd46c627535') }}</h4>
              </div>
              <div class="space-y-3 min-w-0">
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-blue-700 dark:text-blue-300 flex-shrink-0">{{ translateUi('uiMessages.m32cdac4f29d7') }}</span>
                  <span class="text-2xl font-bold text-blue-900 dark:text-blue-100 truncate min-w-0 text-right" :title="formatPoints(getPermanentUserPoints(me))">{{ formatPoints(getPermanentUserPoints(me)) }}</span>
                </div>
                <p v-if="me.is_subuser" class="text-xs text-blue-700 dark:text-blue-300">{{ translateUi('uiMessages.m737109751ae2', { value1: (formatPoints(getAllocatedPermanentPoints(me))) }) }}</p>
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-blue-700 dark:text-blue-300 flex-shrink-0">{{ translateUi('uiMessages.m3a1841c28ae2') }}</span>
                  <span class="text-lg font-semibold text-green-600 dark:text-green-400 truncate min-w-0 text-right" :title="'+' + formatPoints(toPointsNumber(pointsStats.permanent.earned))">+{{ formatPoints(toPointsNumber(pointsStats.permanent.earned)) }}</span>
                </div>
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-blue-700 dark:text-blue-300 flex-shrink-0">{{ translateUi('uiMessages.m597ee20cfe3c') }}</span>
                  <span class="text-lg font-semibold text-red-600 dark:text-red-400 truncate min-w-0 text-right" :title="'-' + formatPoints(toPointsNumber(pointsStats.permanent.spent))">-{{ formatPoints(toPointsNumber(pointsStats.permanent.spent)) }}</span>
                </div>
              </div>
            </div>

            <!-- 套餐积分 -->
            <div class="card p-6 bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/20 dark:to-purple-800/20 border-2 border-purple-200 dark:border-purple-700">
              <div class="flex items-center justify-between mb-4">
                <h4 class="text-lg font-bold text-purple-900 dark:text-purple-100">{{ translateUi('uiMessages.m16d206ccab6e') }}</h4>
              </div>
              <div class="space-y-3 min-w-0">
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-purple-700 dark:text-purple-300 flex-shrink-0">{{ translateUi('uiMessages.m25f61f0a8d4c') }}</span>
                  <span class="text-2xl font-bold text-purple-900 dark:text-purple-100 truncate min-w-0 text-right" :title="formatPoints(getDisplayedPackagePoints(me))">{{ formatPoints(getDisplayedPackagePoints(me)) }}</span>
                </div>
                <p v-if="me.checkin_packages?.length" class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('user.checkinExpiry', { points: formatPoints(me.checkin_packages[0].points), date: new Date(me.checkin_packages[0].expiresAt).toLocaleString(uiLanguage) }) }}</p>
                <p v-if="me.subuser_package_points > 0" class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m11df74d8a241', { value1: formatPoints(me.subuser_package_points) }) }}<span v-if="me.subuser_package_expires_at"> · {{ translateUi('subuserList.nextExpiry', { date: new Date(me.subuser_package_expires_at).toLocaleString(uiLanguage) }) }}</span></p>
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-purple-700 dark:text-purple-300 flex-shrink-0">{{ translateUi('uiMessages.m3a1841c28ae2') }}</span>
                  <span class="text-lg font-semibold text-green-600 dark:text-green-400 truncate min-w-0 text-right" :title="'+' + formatPoints(toPointsNumber(pointsStats.package.earned))">+{{ formatPoints(toPointsNumber(pointsStats.package.earned)) }}</span>
                </div>
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-purple-700 dark:text-purple-300 flex-shrink-0">{{ translateUi('uiMessages.m597ee20cfe3c') }}</span>
                  <span class="text-lg font-semibold text-red-600 dark:text-red-400 truncate min-w-0 text-right" :title="'-' + formatPoints(toPointsNumber(pointsStats.package.spent))">-{{ formatPoints(toPointsNumber(pointsStats.package.spent)) }}</span>
                </div>
                <div v-if="(me.paid_package_points ?? me.package_points) > 0 && me.package_points_expires_at > Date.now()" class="pt-2 border-t border-purple-200 dark:border-purple-700">
                  <span class="text-xs text-purple-600 dark:text-purple-400">
                    <span v-if="me.checkin_packages?.length">{{ formatPoints(me.paid_package_points) }} {{ translateUi('user.points') }} · </span>{{ translateUi('uiMessages.m36f7e21b06bb', { value1: (new Date(me.package_points_expires_at).toLocaleString(uiLanguage)) }) }}
                  </span>
                </div>
              </div>
            </div>

            <!-- 总计 -->
            <div class="card p-6 bg-gradient-to-br from-amber-50 to-amber-100 dark:from-amber-900/20 dark:to-amber-800/20 border-2 border-amber-200 dark:border-amber-700">
              <div class="flex items-center justify-between mb-4">
                <h4 class="text-lg font-bold text-amber-900 dark:text-amber-100">{{ translateUi('uiMessages.mc92b8a561364') }}</h4>
              </div>
              <div class="space-y-3 min-w-0">
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-amber-700 dark:text-amber-300 flex-shrink-0">{{ translateUi('uiMessages.ma5c27505762f') }}</span>
                  <span class="text-2xl font-bold text-amber-900 dark:text-amber-100 truncate min-w-0 text-right" :title="formatPoints(getTotalUserPoints(me))">{{ formatPoints(getTotalUserPoints(me)) }}</span>
                </div>
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-amber-700 dark:text-amber-300 flex-shrink-0">{{ translateUi('uiMessages.m3a1841c28ae2') }}</span>
                  <span class="text-lg font-semibold text-green-600 dark:text-green-400 truncate min-w-0 text-right" :title="'+' + formatPoints(toPointsNumber(pointsStats.permanent.earned) + toPointsNumber(pointsStats.package.earned))">+{{ formatPoints(toPointsNumber(pointsStats.permanent.earned) + toPointsNumber(pointsStats.package.earned)) }}</span>
                </div>
                <div class="flex justify-between items-center gap-2 min-w-0">
                  <span class="text-sm text-amber-700 dark:text-amber-300 flex-shrink-0">{{ translateUi('uiMessages.m597ee20cfe3c') }}</span>
                  <span class="text-lg font-semibold text-red-600 dark:text-red-400 truncate min-w-0 text-right" :title="'-' + formatPoints(toPointsNumber(pointsStats.permanent.spent) + toPointsNumber(pointsStats.package.spent))">-{{ formatPoints(toPointsNumber(pointsStats.permanent.spent) + toPointsNumber(pointsStats.package.spent)) }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- 积分转让卡片 -->
          <div v-if="!me?.is_subuser" class="card p-6 mb-6 bg-gradient-to-br from-emerald-50 to-emerald-100 dark:from-emerald-900/20 dark:to-emerald-800/20 border-2 border-emerald-200 dark:border-emerald-700">
            <div class="flex items-center justify-between mb-6">
              <h3 class="text-xl font-bold text-emerald-900 dark:text-emerald-100 flex items-center">
                <span class="mr-2">💸</span>
                {{ translateUi('uiMessages.m64bc2ecd40cc') }}
              </h3>
              <span class="text-sm text-emerald-700 dark:text-emerald-300">
                {{ translateUi('uiMessages.m5a588116bd7e') }}
              </span>
            </div>

            <div class="space-y-4">
              <!-- 收款人选择 -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  {{ translateUi('uiMessages.m207f3c8a23b4') }}
                </label>
                <div class="relative">
                  <input
                    v-model="pointsTransferForm.recipientQuery"
                    @input="handleRecipientSearch"
                    type="text"
                    :placeholder="translateUi('uiMessages.m96018b29b4cf')"
                    class="w-full px-4 py-3 bg-white dark:bg-dark-700 border-2 border-slate-300 dark:border-dark-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors"
                    :class="{ 'border-red-500': pointsTransferForm.recipientError }"
                  />

                  <!-- 用户搜索下拉列表 -->
                  <div
                    v-if="recipientSuggestions.length > 0"
                    class="absolute z-10 w-full mt-2 bg-white dark:bg-dark-700 border-2 border-slate-300 dark:border-dark-600 rounded-lg shadow-lg max-h-64 overflow-y-auto"
                  >
                    <button
                      v-for="user in recipientSuggestions"
                      :key="user.id"
                      @click="selectRecipient(user)"
                      type="button"
                      class="w-full px-4 py-3 text-left hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors flex items-center justify-between"
                    >
                      <div>
                        <p class="font-medium text-slate-900 dark:text-slate-100">{{ user.username }}</p>
                        <p class="text-sm text-slate-500 dark:text-slate-400">{{ user.email }}</p>
                      </div>
                      <span class="text-emerald-600 dark:text-emerald-400">{{ translateUi('uiMessages.mc11330b85234') }}</span>
                    </button>
                  </div>

                  <!-- 已选择的收款人 -->
                  <div v-if="pointsTransferForm.selectedRecipient" class="mt-2 p-3 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg flex items-center justify-between">
                    <div class="flex items-center">
                      <span class="text-2xl mr-2">👤</span>
                      <div>
                        <p class="font-medium text-emerald-900 dark:text-emerald-100">{{ pointsTransferForm.selectedRecipient.username }}</p>
                        <p class="text-sm text-emerald-700 dark:text-emerald-300">{{ pointsTransferForm.selectedRecipient.email }}</p>
                      </div>
                    </div>
                    <button
                      @click="clearRecipient"
                      type="button"
                      class="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <p v-if="pointsTransferForm.recipientError" class="mt-1 text-sm text-red-600 dark:text-red-400">
                  {{ pointsTransferForm.recipientError }}
                </p>
              </div>

              <!-- 转让金额 -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  {{ translateUi('uiMessages.m90f7255eaf66') }}
                </label>
                <input
                  v-model.number="pointsTransferForm.amount"
                  type="number"
                  min="1"
                  :max="me?.points || 0"
                  :placeholder="translateUi('uiMessages.mcf6650bf4071')"
                  class="w-full px-4 py-3 bg-white dark:bg-dark-700 border-2 border-slate-300 dark:border-dark-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors"
                  :class="{ 'border-red-500': pointsTransferForm.amountError }"
                />
                <div class="flex justify-between mt-1">
                  <p v-if="pointsTransferForm.amountError" class="text-sm text-red-600 dark:text-red-400">
                    {{ pointsTransferForm.amountError }}
                  </p>
                  <p class="text-sm text-slate-500 dark:text-slate-400 ml-auto">
                    {{ translateUi('uiMessages.m187f55bbbe5a', { value1: (me?.points || 0) }) }}
                  </p>
                </div>
              </div>

              <!-- 备注（可选） -->
              <div>
                <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                  {{ translateUi('uiMessages.mb405227c7e3f') }}
                </label>
                <input
                  v-model="pointsTransferForm.memo"
                  type="text"
                  maxlength="50"
                  :placeholder="translateUi('uiMessages.m966f297126c5')"
                  class="w-full px-4 py-3 bg-white dark:bg-dark-700 border-2 border-slate-300 dark:border-dark-600 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-colors"
                />
                <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {{ pointsTransferForm.memo.length }}/50
                </p>
              </div>

              <!-- 确认转让按钮 -->
              <button
                @click="confirmTransfer"
                :disabled="!canTransfer || transferring"
                type="button"
                class="w-full px-6 py-3 bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-bold rounded-lg hover:from-emerald-600 hover:to-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all transform hover:scale-105 active:scale-95"
              >
                <span v-if="!transferring">{{ translateUi('uiMessages.m88711a901135') }}</span>
                <span v-else>{{ translateUi('uiMessages.mbac2af979848') }}</span>
              </button>
            </div>
          </div>

          <!-- 积分流水和来源分析 -->
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <!-- 积分流水 -->
            <div class="card p-6">
              <div class="flex items-center justify-between mb-6">
                <h3 class="text-xl font-bold gradient-text flex items-center">
                  <span class="mr-2">📊</span>
                  {{ translateUi('user.pointsHistory') }}
                </h3>
                <!-- 筛选按钮 -->
                <div class="flex space-x-2">
                  <button
                    @click="pointsStatsTab = 'all'"
                    :class="pointsStatsTab === 'all' ? 'bg-primary-500 text-white' : 'bg-slate-200 dark:bg-dark-600 text-slate-700 dark:text-slate-300'"
                    class="px-3 py-1 rounded-lg text-sm font-medium transition-colors"
                  >
                    {{ translateUi('common.all') }}
                  </button>
                  <button
                    @click="pointsStatsTab = 'permanent'"
                    :class="pointsStatsTab === 'permanent' ? 'bg-blue-500 text-white' : 'bg-slate-200 dark:bg-dark-600 text-slate-700 dark:text-slate-300'"
                    class="px-3 py-1 rounded-lg text-sm font-medium transition-colors"
                  >
                    {{ translateUi('canvas.contextMenu.permanent') }}
                  </button>
                  <button
                    @click="pointsStatsTab = 'package'"
                    :class="pointsStatsTab === 'package' ? 'bg-purple-500 text-white' : 'bg-slate-200 dark:bg-dark-600 text-slate-700 dark:text-slate-300'"
                    class="px-3 py-1 rounded-lg text-sm font-medium transition-colors"
                  >
                    {{ translateUi('uiMessages.mc1cfa1340c62') }}
                  </button>
                </div>
              </div>
              
              <div v-if="filteredLedger.length === 0" class="text-center py-12">
                <div class="w-16 h-16 mx-auto mb-4 bg-gradient-to-br from-slate-100 to-slate-200 dark:from-dark-600 dark:to-dark-700 rounded-full flex items-center justify-center">
                  <span class="text-2xl">📈</span>
                </div>
                <p class="text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.meec0c715f8b0') }}</p>
              </div>
              
              <div v-else class="space-y-3 max-h-[600px] overflow-y-auto">
                <div
                  v-for="(item, index) in filteredLedger"
                  :key="index"
                  class="flex items-start justify-between p-4 bg-slate-50 dark:bg-dark-600/30 rounded-lg hover:bg-slate-100 dark:hover:bg-dark-600/50 transition-colors"
                >
                  <div class="flex items-center space-x-4 min-w-0 flex-1">
                    <div class="w-10 h-10 rounded-full flex items-center justify-center mt-0.5" :class="getTransactionIcon(item.type).bg">
                      <span class="text-lg">{{ getTransactionIcon(item.type).icon }}</span>
                    </div>
                    <div class="min-w-0">
                      <div class="flex items-center space-x-2">
                        <p class="font-medium text-slate-900 dark:text-slate-100">
                          {{ getTransactionTypeText(item.type) }}
                        </p>
                        <span 
                          :class="(item.points_type === 'package') ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300' : 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300'"
                          class="px-2 py-0.5 rounded text-xs font-medium"
                        >
                          {{ item.points_type === 'subuser' ? translateUi('uiMessages.mfc135337a267') : item.points_type === 'team' ? translateUi('uiMessages.macdf17f4e9c4') : item.points_type === 'package' ? translateUi('uiMessages.mc1cfa1340c62') : translateUi('canvas.contextMenu.permanent') }}
                        </span>
                      </div>
                      <p class="text-sm text-slate-500 dark:text-slate-400">
                        {{ new Date(item.ts).toLocaleString() }}
                      </p>
                      <p v-if="item.task_id" class="text-xs text-slate-400 dark:text-slate-500 mt-1 font-mono break-all">
                        {{ translateUi('uiMessages.m637263718da0', { value1: (item.task_id) }) }}
                      </p>
                      <p v-if="item.memo" class="text-xs text-slate-400 dark:text-slate-500 mt-1">
                        {{ item.memo }}
                      </p>
                    </div>
                  </div>
                  <div class="text-right flex-shrink-0 pt-0.5">
                    <p
                      class="font-bold text-lg"
                      :class="item.value > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'"
                    >
                      {{ item.value > 0 ? '+' : '' }}{{ formatPoints(item.value) }}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <!-- 积分来源统计 -->
            <div class="card p-6">
              <h3 class="text-xl font-bold gradient-text mb-6 flex items-center">
                <span class="mr-2">📈</span>
                {{ translateUi('uiMessages.md46170721315') }}
              </h3>
              
              <div v-if="normalizedPointsSources.length === 0" class="text-center py-12">
                <p class="text-slate-500 dark:text-slate-400">{{ translateUi('common.noData') }}</p>
              </div>
              
              <div v-else class="space-y-4">
                <div
                  v-for="source in normalizedPointsSources"
                  :key="source.type"
                  class="space-y-2"
                >
                  <div class="flex items-center justify-between text-sm">
                    <span class="font-medium text-slate-700 dark:text-slate-300">
                      {{ getTransactionTypeText(source.type) }}
                    </span>
                    <span class="font-bold text-primary-600 dark:text-primary-400">
                      {{ translateUi('uiMessages.mcd759af5fd52', { value1: (formatPoints(source.total)) }) }}
                    </span>
                  </div>
                  <div class="w-full bg-slate-200 dark:bg-dark-600 rounded-full h-2 overflow-hidden">
                    <div
                      class="h-full bg-gradient-to-r from-primary-500 to-primary-600 rounded-full transition-all duration-500"
                      :style="{ width: `${pointsSourcesMaxTotal > 0 ? (source.total / pointsSourcesMaxTotal) * 100 : 0}%` }"
                    ></div>
                  </div>
                  <p class="text-xs text-slate-500 dark:text-slate-400">
                    {{ translateUi('uiMessages.m129332b5f72e', { value1: (source.count) }) }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 账单中心 Tab -->
        <div v-show="activeTab === 'bills'">
          <CheckoutOrders v-if="activeTab === 'bills'" @refreshed="refreshAccount" />
          <div class="card p-6">
            <div class="flex items-center justify-between mb-6">
              <h3 class="text-xl font-bold gradient-text flex items-center">
                <span class="mr-2">📋</span>
                {{ translateUi('uiMessages.maec47c219e59') }}
              </h3>
              <button
                @click="openRechargeModal"
                class="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-medium rounded-lg hover:from-amber-600 hover:to-orange-600 transition-all duration-300 shadow-md hover:shadow-lg"
              >
                {{ translateUi('uiMessages.mcdc129558175') }}
              </button>
            </div>
            
            <!-- 加载状态 -->
            <div v-if="billLoading" class="text-center py-12">
              <div class="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600"></div>
              <p class="mt-4 text-slate-500 dark:text-slate-400">{{ translateUi('common.loading') }}</p>
            </div>
            
            <!-- 空状态 -->
            <div v-else-if="billOrders.length === 0" class="text-center py-12">
              <div class="w-20 h-20 mx-auto mb-4 bg-slate-100 dark:bg-dark-600 rounded-full flex items-center justify-center">
                <span class="text-3xl">📋</span>
              </div>
              <p class="text-slate-500 dark:text-slate-400 mb-4">{{ translateUi('uiMessages.m836b1c0bbed9') }}</p>
              <button @click="openRechargeModal" class="btn-primary px-6 py-2">
                {{ translateUi('uiMessages.mcdc129558175') }}
              </button>
            </div>
            
            <!-- 订单列表 -->
            <div v-else class="space-y-4">
              <div
                v-for="order in billOrders"
                :key="order.order_no"
                class="bg-slate-50 dark:bg-dark-600/30 rounded-xl p-4 hover:bg-slate-100 dark:hover:bg-dark-600/50 transition-colors"
              >
                <div class="flex items-center justify-between mb-3">
                  <div class="flex items-center space-x-3">
                    <div class="w-10 h-10 rounded-lg flex items-center justify-center" :class="order.status === 'paid' ? 'bg-green-100 dark:bg-green-900/30' : 'bg-amber-100 dark:bg-amber-900/30'">
                      <span class="text-lg">{{ order.status === 'paid' ? '✅' : '⏳' }}</span>
                    </div>
                    <div>
                      <p class="font-medium text-slate-900 dark:text-slate-100">{{ order.product_name }}</p>
                      <p class="text-xs text-slate-500 dark:text-slate-400">{{ order.order_no }}</p>
                    </div>
                  </div>
                  <div class="text-right">
                    <p class="text-lg font-bold" :class="order.status === 'paid' ? 'text-green-600 dark:text-green-400' : 'text-amber-600 dark:text-amber-400'">
                      {{ formatMoney(order.amount) }}
                    </p>
                    <span class="text-xs px-2 py-1 rounded-full" :class="getOrderStatusColor(order.status)">
                      {{ formatOrderStatus(order.status) }}
                    </span>
                  </div>
                </div>
                <div class="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>{{ translateUi('uiMessages.md25d82386696', { value1: (new Date(order.created_at).toLocaleString()) }) }}</span>
                  <span v-if="order.paid_at">{{ translateUi('uiMessages.m3578471aa2ee', { value1: (new Date(order.paid_at).toLocaleString()) }) }}</span>
                </div>
                <a v-if="order.crypto_checkout_url" :href="order.crypto_checkout_url" class="inline-block mt-3 text-sm text-primary-600 dark:text-primary-400 underline">{{ translateUi('uiMessages.md72249b5a219') }}</a>
              </div>
            </div>
            
            <!-- 分页提示 -->
            <div v-if="billOrders.length > 0" class="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
              {{ translateUi('uiMessages.m461359dad186', { value1: (billTotal) }) }}
            </div>
          </div>
        </div>

        <!-- 邀请中心 Tab -->
        <div v-show="activeTab === 'invite'">
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <!-- 邀请码管理 -->
            <div class="card p-6">
              <h3 class="text-xl font-bold gradient-text mb-6 flex items-center">
                <span class="mr-2">🎁</span>
                {{ translateUi('user.myInviteCode') }}
              </h3>
              
              <div class="space-y-4">
                <div>
                  <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                    {{ translateUi('user.inviteCode') }}
                  </label>
                  <div class="flex space-x-2">
                    <input
                      :value="invite.invite_code"
                      readonly
                      class="input flex-1 font-mono text-lg font-bold text-center"
                    />
                    <button
                      @click="copyInvite"
                      class="btn-primary px-6"
                    >
                      {{ translateUi('uiMessages.m9847eea3bb49') }}
                    </button>
                  </div>
                </div>

                <div class="p-4 bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/20 dark:to-purple-900/20 border border-blue-200 dark:border-blue-800 rounded-xl">
                  <h4 class="font-semibold text-slate-900 dark:text-slate-100 mb-2">{{ translateUi('uiMessages.m73e5614d0935') }}</h4>
                  <ul class="text-sm text-slate-700 dark:text-slate-300 space-y-1">
                    <li>{{ translateUi('uiMessages.m6909239d1e84') }}</li>
                    <li>• {{ inviteRewardAfterFirstPayment ? translateUi('uiMessages.md4c017617dfa') : translateUi('uiMessages.m2de849bde06a') }}</li>
                    <li>{{ translateUi('uiMessages.md807c20e7223') }}</li>
                  </ul>
                </div>

                <!-- 邀请统计 -->
                <div class="pt-4 border-t border-slate-200 dark:border-dark-600">
                  <div class="flex items-center justify-between p-4 bg-gradient-to-r from-green-500 to-green-600 rounded-xl text-white">
                    <div>
                      <p class="text-sm opacity-90">{{ translateUi('uiMessages.m69c97096847a') }}</p>
                      <p class="text-3xl font-bold">{{ translateUi('uiMessages.m23e263289f05', { value1: (inviteProgress.invite_count || 0) }) }}</p>
                    </div>
                    <div class="text-4xl">🎉</div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 邀请排行榜或快速分享 -->
            <div class="card p-6">
              <h3 class="text-xl font-bold gradient-text mb-6 flex items-center">
                <span class="mr-2">🚀</span>
                {{ translateUi('uiMessages.m73328fb084be') }}
              </h3>
              
              <div class="space-y-4">
                <p class="text-sm text-slate-600 dark:text-slate-400">
                  {{ translateUi('uiMessages.m97765779e62b') }}
                </p>
                
                <div class="grid grid-cols-2 gap-3">
                  <button class="p-4 border-2 border-slate-200 dark:border-dark-600 rounded-xl hover:border-primary-500 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all duration-200">
                    <div class="text-3xl mb-2">💬</div>
                    <div class="text-sm font-medium text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m81b430b69643') }}</div>
                  </button>
                  <button class="p-4 border-2 border-slate-200 dark:border-dark-600 rounded-xl hover:border-primary-500 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all duration-200">
                    <div class="text-3xl mb-2">📱</div>
                    <div class="text-sm font-medium text-slate-700 dark:text-slate-300">QQ</div>
                  </button>
                  <button class="p-4 border-2 border-slate-200 dark:border-dark-600 rounded-xl hover:border-primary-500 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all duration-200">
                    <div class="text-3xl mb-2">🐦</div>
                    <div class="text-sm font-medium text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m0fc69798d832') }}</div>
                  </button>
                  <button @click="copyInvite" class="p-4 border-2 border-slate-200 dark:border-dark-600 rounded-xl hover:border-primary-500 hover:bg-primary-50 dark:hover:bg-primary-900/20 transition-all duration-200">
                    <div class="text-3xl mb-2">🔗</div>
                    <div class="text-sm font-medium text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m8e86f9b1d54f') }}</div>
                  </button>
                </div>
                
                <!-- 邀请进度奖励 -->
                <div class="mt-6 p-4 bg-gradient-to-br from-purple-50 via-pink-50 to-amber-50 dark:from-purple-900/20 dark:via-pink-900/20 dark:to-amber-900/20 rounded-xl border border-purple-200/50 dark:border-purple-700/30">
                  <div class="flex items-center justify-between mb-3">
                    <span class="text-sm font-semibold text-slate-800 dark:text-slate-200 flex items-center">
                      <span class="mr-1.5">🎁</span>
                      {{ translateUi('uiMessages.m697ed7ab5195') }}
                    </span>
                    <span class="text-xs text-purple-600 dark:text-purple-400 font-semibold">
                      {{ translateUi('uiMessages.m141e73c50e4d', { value1: (inviteProgress.milestones?.filter(m => m.claimed).length || 0), value2: (inviteProgress.milestones?.length || 0) }) }}
                    </span>
                  </div>
                  <div class="flex items-center gap-2 mb-3">
                    <div 
                      v-for="milestone in inviteProgress.milestones?.slice(0, 3)" 
                      :key="milestone.milestone"
                      class="flex-1 text-center p-2.5 rounded-lg transition-all shadow-sm"
                      :class="[
                        milestone.claimed 
                          ? 'bg-green-500 text-white' 
                          : milestone.reachable 
                            ? 'bg-amber-500 text-white animate-pulse' 
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                      ]"
                    >
                      <div class="text-xs font-bold">{{ translateUi('uiMessages.m48a8e95b1394', { value1: (milestone.milestone) }) }}</div>
                      <div class="text-[10px] opacity-80 mt-0.5">{{ translateUi('uiMessages.m17e344078e34', { value1: (formatPoints(milestone.points)) }) }}</div>
                    </div>
                  </div>
                  <p class="text-[10px] text-center text-slate-600 dark:text-slate-400 bg-white/50 dark:bg-slate-800/50 rounded-md py-1.5 px-2">
                    💡 {{ inviteProgress.invite_count < (inviteProgress.milestones?.[0]?.milestone || 3) 
                      ? translateUi('uiMessages.m717112932a21', { value1: ((inviteProgress.milestones?.[0]?.milestone || 3) - inviteProgress.invite_count), value2: (formatPoints(inviteProgress.milestones?.[0]?.points || 30)) })
                      : translateUi('uiMessages.m5388e7eb0435') }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 返利中心 Tab -->
        <div v-show="activeTab === 'referral'" v-if="me?.referral_enabled">
          <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div class="card p-4 text-center">
              <p class="text-sm text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m2bee6ad281b4') }}</p>
              <p class="text-2xl font-bold text-emerald-500 mt-1">{{ currencySymbol }}{{ formatRebateAmount(referralStats.available) }}</p>
            </div>
            <div class="card p-4 text-center">
              <p class="text-sm text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m2acc6d552b0e') }}</p>
              <p class="text-2xl font-bold text-amber-500 mt-1">{{ currencySymbol }}{{ formatRebateAmount(referralStats.total_earned) }}</p>
            </div>
            <div class="card p-4 text-center">
              <p class="text-sm text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m5e97661cd612') }}</p>
              <p class="text-2xl font-bold text-yellow-500 mt-1">{{ currencySymbol }}{{ formatRebateAmount(referralStats.pending) }}</p>
            </div>
            <div class="card p-4 text-center">
              <p class="text-sm text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.mda4766c793d9') }}</p>
              <p class="text-2xl font-bold text-blue-500 mt-1">{{ referralStats.invitee_count || 0 }}</p>
            </div>
          </div>
          <div class="card p-6 mb-6">
            <h3 class="text-base font-bold text-slate-900 dark:text-slate-100 mb-4">{{ translateUi('uiMessages.mdbe6bae7f00d') }}</h3>
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div class="p-4 border border-slate-200 dark:border-slate-700 rounded-lg">
                <h4 class="text-sm font-semibold text-amber-500 mb-3">{{ translateUi('uiMessages.m01c7e6569a15') }}</h4>
                <div class="space-y-3">
                  <div>
                    <label class="block text-xs text-slate-500 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.mb58691d60350', { value1: (currencyUnitLabel) }) }}</label>
                    <input v-model.number="referralActionAmount" type="number" step="0.01" min="0.01" class="input w-full" :placeholder="translateUi('uiMessages.m41dc91c7102b')" />
                  </div>
                  <div>
                    <label class="block text-xs text-slate-500 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.md04ea08e0634') }}</label>
                    <input v-model="referralAlipayName" type="text" class="input w-full" :placeholder="translateUi('uiMessages.m84fe40f096ae')" maxlength="50" />
                  </div>
                  <div>
                    <label class="block text-xs text-slate-500 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.m4e7d073b32f6') }}</label>
                    <input v-model="referralAlipayAccount" type="text" class="input w-full" :placeholder="translateUi('uiMessages.mae3a6b9f14ae')" maxlength="200" />
                  </div>
                  <button @click="doReferralWithdraw" class="btn-primary w-full py-2" :disabled="referralSubmitting">
                    {{ referralSubmitting ? translateUi('common.processing') : translateUi('uiMessages.mfaf08c5bb453') }}
                  </button>
                  <p class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m887c56c0954c') }}</p>
                </div>
              </div>
              <div class="p-4 border border-slate-200 dark:border-slate-700 rounded-lg">
                <h4 class="text-sm font-semibold text-emerald-500 mb-3">{{ translateUi('uiMessages.mc4c5afc4d969') }}</h4>
                <div class="space-y-3">
                  <div>
                    <label class="block text-xs text-slate-500 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.m3f1fed5cf9e7', { value1: (currencyUnitLabel) }) }}</label>
                    <input v-model.number="referralActionAmount" type="number" step="0.01" min="0.01" class="input w-full" :placeholder="translateUi('uiMessages.mb2270e77b4bd')" />
                  </div>
                  <button @click="doReferralTransfer" class="w-full py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg transition-colors" :disabled="referralSubmitting">
                    {{ referralSubmitting ? translateUi('common.processing') : translateUi('uiMessages.ma6dfe6e354e6') }}
                  </button>
                  <p class="text-xs text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.m43e9996fe604') }}</p>
                </div>
              </div>
            </div>
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div class="card p-6">
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 mb-4">{{ translateUi('uiMessages.m3267f9df018a') }}</h3>
              <div v-if="referralRecords.length === 0" class="text-center text-slate-500 py-8">{{ translateUi('uiMessages.m9cad99ca6d6a') }}</div>
              <div v-else class="space-y-3 max-h-96 overflow-y-auto">
                <div v-for="r in referralRecords" :key="r.id" class="p-3 bg-slate-50 dark:bg-dark-600 rounded-lg">
                  <div class="flex items-center justify-between">
                    <div>
                      <p class="text-sm font-medium text-slate-800 dark:text-slate-200">{{ translateUi('uiMessages.mb192f4411836', { value1: (r.invitee_username || translateUi('common.user')) }) }}</p>
                      <p class="text-xs text-slate-500 mt-1">{{ formatRebateTime(r.created_at) }}</p>
                    </div>
                    <div class="text-right">
                      <p class="text-emerald-500 font-bold">{{ currencySymbol }}{{ formatRebateAmount(r.rebate_amount) }}</p>
                      <p class="text-xs text-slate-400">{{ (r.rebate_rate * 100).toFixed(1) }}%</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="card p-6">
              <h3 class="text-lg font-bold text-slate-900 dark:text-slate-100 mb-4">{{ translateUi('uiMessages.mb09fb09b6f7c') }}</h3>
              <div v-if="referralWithdrawals.length === 0" class="text-center text-slate-500 py-8">{{ translateUi('uiMessages.m852966eb1107') }}</div>
              <div v-else class="space-y-3 max-h-96 overflow-y-auto">
                <div v-for="w in referralWithdrawals" :key="w.id" class="p-3 bg-slate-50 dark:bg-dark-600 rounded-lg">
                  <div class="flex items-center justify-between">
                    <div>
                      <span :class="w.type === 'withdraw' ? 'text-amber-500' : 'text-blue-500'" class="text-xs font-medium">{{ w.type === 'withdraw' ? translateUi('uiMessages.mdf9d5cbb40da') : translateUi('uiMessages.ma6dfe6e354e6') }}</span>
                      <span :class="{ 'text-yellow-500': w.status === 'pending', 'text-emerald-500': w.status === 'approved', 'text-red-500': w.status === 'rejected' }" class="text-xs ml-2">{{ { pending: '待审核', approved: '已通过', rejected: '已拒绝' }[w.status] }}</span>
                      <p v-if="w.alipay_name" class="text-xs text-slate-400 mt-0.5">{{ w.alipay_name }} · {{ w.alipay_account }}</p>
                      <p class="text-xs text-slate-500 mt-1">{{ formatRebateTime(w.created_at) }}</p>
                      <p v-if="w.admin_note" class="text-xs text-slate-400 mt-0.5">{{ translateUi('uiMessages.mf142eb1f0ffa', { value1: (w.admin_note) }) }}</p>
                    </div>
                    <p class="font-bold text-slate-800 dark:text-slate-200">{{ currencySymbol }}{{ formatRebateAmount(w.amount) }}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- 社区作品集 Tab -->
        <div v-show="activeTab === 'community'">
          <!-- 子标签导航 -->
          <div class="flex space-x-2 mb-6">
            <button
              @click="switchCommunitySubTab('works')"
              :class="['px-4 py-2 rounded-lg text-sm font-medium transition-colors', communitySubTab === 'works' ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-dark-600']"
            >
              {{ translateUi('uiMessages.m073937182fa7') }}
            </button>
            <button
              @click="switchCommunitySubTab('purchases')"
              :class="['px-4 py-2 rounded-lg text-sm font-medium transition-colors', communitySubTab === 'purchases' ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-dark-600']"
            >
              {{ translateUi('uiMessages.m10d29ffc8e1d') }}
            </button>
            <button
              @click="switchCommunitySubTab('income')"
              :class="['px-4 py-2 rounded-lg text-sm font-medium transition-colors', communitySubTab === 'income' ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-dark-600']"
            >
              {{ translateUi('uiMessages.m97ab533d365b') }}
            </button>
          </div>

          <!-- 子内容：社区作品集 -->
          <div v-if="communitySubTab === 'works'">
            <!-- 状态筛选 -->
            <div class="flex flex-wrap gap-2 mb-4">
              <button v-for="f in [{val:'',label:'全部'},{val:'pending',label:'待审核'},{val:'approved',label:'已通过'},{val:'rejected',label:'已拒绝'}]" :key="f.val"
                @click="filterCommunityWorks(f.val)"
                :class="['px-3 py-1.5 rounded-md text-xs font-medium transition-colors', communityWorksFilter === f.val ? 'bg-primary-500 text-white' : 'bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-dark-500']"
              >{{ f.label }}</button>
            </div>
            <!-- 加载中 -->
            <div v-if="communityWorksLoading" class="text-center py-12">
              <div class="inline-block w-8 h-8 border-4 border-primary-200 border-t-primary-500 rounded-full animate-spin"></div>
              <p class="mt-3 text-sm text-slate-500 dark:text-slate-400">{{ translateUi('common.loading') }}</p>
            </div>
            <!-- 空状态 -->
            <div v-else-if="communityWorks.length === 0" class="text-center py-12">
              <div class="w-16 h-16 mx-auto mb-3 bg-slate-100 dark:bg-dark-600 rounded-full flex items-center justify-center">
                <span class="text-2xl">📝</span>
              </div>
              <p class="text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.mbab2ce66814d') }}</p>
            </div>
            <!-- 作品列表 -->
            <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div v-for="work in communityWorks" :key="work.id" class="card overflow-hidden group">
                <div class="relative aspect-video bg-slate-100 dark:bg-dark-600">
                  <img v-if="work.cover_url" :src="work.cover_url" :alt="work.title" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full flex items-center justify-center text-slate-400">
                    <span class="text-3xl">🖼️</span>
                  </div>
                  <span :class="['absolute top-2 right-2 px-2 py-0.5 rounded text-xs font-medium', workStatusConfig[work.status]?.class || 'bg-slate-100 text-slate-600']">
                    {{ workStatusConfig[work.status]?.label || work.status }}
                  </span>
                </div>
                <div class="p-3">
                  <h4 class="font-medium text-slate-900 dark:text-slate-100 truncate text-sm">{{ work.title }}</h4>
                  <div class="flex items-center gap-3 mt-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>👁 {{ work.view_count || 0 }}</span>
                    <span>❤ {{ work.like_count || 0 }}</span>
                    <span>🔀 {{ work.fork_count || 0 }}</span>
                  </div>
                  <div v-if="work.status === 'rejected' && work.reject_reason" class="mt-2 p-2 bg-red-50 dark:bg-red-900/20 rounded text-xs text-red-600 dark:text-red-400">
                    {{ translateUi('uiMessages.m3ad3e8901507', { value1: (work.reject_reason) }) }}
                  </div>
                  <div class="mt-3 flex flex-wrap gap-2">
                    <span :class="['inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', getVisibilityBadgeClass(work)]">
                      {{ getVisibilityBadgeLabel(work) }}
                    </span>
                    <button
                      type="button"
                      class="px-3 py-1.5 rounded-md text-xs font-medium bg-slate-100 dark:bg-dark-600 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-dark-500 transition-colors"
                      @click="handleToggleCommunityWorkVisibility(work)"
                    >
                      {{ getVisibilityButtonLabel(work) }}
                    </button>
                    <button
                      v-if="work.status === 'rejected' && work.workflow_id"
                      type="button"
                      class="px-3 py-1.5 rounded-md text-xs font-medium bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400 hover:bg-primary-100 dark:hover:bg-primary-900/40 transition-colors"
                      @click="$router.push({ name: 'canvas', query: { id: work.workflow_id } })"
                    >
                      {{ translateUi('uiMessages.m1532ca4d4634') }}
                    </button>
                    <button
                      type="button"
                      class="px-3 py-1.5 rounded-md text-xs font-medium bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                      @click="handleDeleteCommunityWork(work)"
                    >
                      {{ translateUi('uiMessages.m2c305fc46b46') }}
                    </button>
                  </div>
                  <p class="mt-2 text-xs text-slate-400 dark:text-slate-500">{{ formatCommunityDate(work.created_at) }}</p>
                </div>
              </div>
            </div>
            <!-- 分页 -->
            <div v-if="communityWorksTotal > 12" class="flex justify-center mt-6 gap-2">
              <button @click="communityWorksPage > 1 && (communityWorksPage--, loadCommunityWorks())" :disabled="communityWorksPage <= 1" class="px-3 py-1.5 rounded-md text-sm bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 disabled:opacity-40">{{ translateUi('uiMessages.mc9b9ae7a6144') }}</button>
              <span class="px-3 py-1.5 text-sm text-slate-500 dark:text-slate-400">{{ communityWorksPage }} / {{ Math.ceil(communityWorksTotal / 12) }}</span>
              <button @click="communityWorksPage < Math.ceil(communityWorksTotal / 12) && (communityWorksPage++, loadCommunityWorks())" :disabled="communityWorksPage >= Math.ceil(communityWorksTotal / 12)" class="px-3 py-1.5 rounded-md text-sm bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 disabled:opacity-40">{{ translateUi('uiMessages.m8a8542f69648') }}</button>
            </div>
          </div>

          <!-- 子内容：我购买的工作流 -->
          <div v-if="communitySubTab === 'purchases'">
            <div v-if="communityPurchasesLoading" class="text-center py-12">
              <div class="inline-block w-8 h-8 border-4 border-primary-200 border-t-primary-500 rounded-full animate-spin"></div>
              <p class="mt-3 text-sm text-slate-500 dark:text-slate-400">{{ translateUi('common.loading') }}</p>
            </div>
            <div v-else-if="communityPurchases.length === 0" class="text-center py-12">
              <div class="w-16 h-16 mx-auto mb-3 bg-slate-100 dark:bg-dark-600 rounded-full flex items-center justify-center">
                <span class="text-2xl">🛒</span>
              </div>
              <p class="text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.me7334f10478b') }}</p>
            </div>
            <div v-else class="space-y-3">
              <div v-for="p in communityPurchases" :key="p.id"
                @click="$router.push({ name: 'communityDetail', params: { id: p.work_id } })"
                class="card p-4 flex items-center gap-4 cursor-pointer hover:shadow-md transition-shadow"
              >
                <div class="w-16 h-16 rounded-lg overflow-hidden bg-slate-100 dark:bg-dark-600 flex-shrink-0">
                  <img v-if="p.work_cover_url" :src="p.work_cover_url" class="w-full h-full object-cover" />
                  <div v-else class="w-full h-full flex items-center justify-center text-slate-400"><span class="text-xl">🖼️</span></div>
                </div>
                <div class="flex-1 min-w-0">
                  <h4 class="font-medium text-slate-900 dark:text-slate-100 truncate text-sm">{{ p.work_title || translateUi('uiMessages.m468a2963e152') }}</h4>
                  <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m0b1dae3173ab', { value1: (p.seller_username || translateUi('uiMessages.m4d8c1c5b4283')) }) }}</p>
                </div>
                <div class="text-right flex-shrink-0">
                  <p class="text-sm font-bold text-amber-500">{{ translateUi('uiMessages.md901f70479c8', { value1: (p.price || 0) }) }}</p>
                  <p class="text-xs text-slate-400 mt-1">{{ formatCommunityDate(p.created_at) }}</p>
                </div>
              </div>
            </div>
            <div v-if="communityPurchasesTotal > 12" class="flex justify-center mt-6 gap-2">
              <button @click="communityPurchasesPage > 1 && (communityPurchasesPage--, loadCommunityPurchases())" :disabled="communityPurchasesPage <= 1" class="px-3 py-1.5 rounded-md text-sm bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 disabled:opacity-40">{{ translateUi('uiMessages.mc9b9ae7a6144') }}</button>
              <span class="px-3 py-1.5 text-sm text-slate-500 dark:text-slate-400">{{ communityPurchasesPage }} / {{ Math.ceil(communityPurchasesTotal / 12) }}</span>
              <button @click="communityPurchasesPage < Math.ceil(communityPurchasesTotal / 12) && (communityPurchasesPage++, loadCommunityPurchases())" :disabled="communityPurchasesPage >= Math.ceil(communityPurchasesTotal / 12)" class="px-3 py-1.5 rounded-md text-sm bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 disabled:opacity-40">{{ translateUi('uiMessages.m8a8542f69648') }}</button>
            </div>
          </div>

          <!-- 子内容：我的社区收入 -->
          <div v-if="communitySubTab === 'income'">
            <div v-if="communityIncomeLoading" class="text-center py-12">
              <div class="inline-block w-8 h-8 border-4 border-primary-200 border-t-primary-500 rounded-full animate-spin"></div>
              <p class="mt-3 text-sm text-slate-500 dark:text-slate-400">{{ translateUi('common.loading') }}</p>
            </div>
            <template v-else>
              <!-- 总收入展示 -->
              <div class="card p-6 mb-6 text-center">
                <p class="text-sm text-slate-500 dark:text-slate-400 mb-1">{{ translateUi('uiMessages.me68dc5b59163') }}</p>
                <p class="text-4xl font-bold text-emerald-500">{{ communityIncome.total_income || 0 }}</p>
                <p class="text-sm text-slate-400 dark:text-slate-500 mt-1">{{ translateUi('imageGen.points') }}</p>
              </div>
              <!-- 收入明细 -->
              <div v-if="!communityIncome.records || communityIncome.records.length === 0" class="text-center py-8">
                <p class="text-slate-500 dark:text-slate-400">{{ translateUi('uiMessages.mbf9af0e7858d') }}</p>
              </div>
              <div v-else class="space-y-3">
                <div v-for="r in communityIncome.records" :key="r.id" class="card p-4 flex items-center justify-between">
                  <div class="min-w-0 flex-1">
                    <h4 class="font-medium text-slate-900 dark:text-slate-100 truncate text-sm">{{ r.work_title || translateUi('uiMessages.m468a2963e152') }}</h4>
                    <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m5846575443bf', { value1: (r.buyer_username || translateUi('uiMessages.m4d8c1c5b4283')) }) }}</p>
                    <p class="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{{ formatCommunityDate(r.created_at) }}</p>
                  </div>
                  <div class="text-right flex-shrink-0 ml-4">
                    <p class="text-sm font-bold text-emerald-500">+{{ r.seller_income || 0 }}</p>
                    <p class="text-xs text-slate-400">{{ translateUi('imageGen.points') }}</p>
                  </div>
                </div>
              </div>
              <div v-if="(communityIncome.total || 0) > 12" class="flex justify-center mt-6 gap-2">
                <button @click="communityIncomePage > 1 && (communityIncomePage--, loadCommunityIncome())" :disabled="communityIncomePage <= 1" class="px-3 py-1.5 rounded-md text-sm bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 disabled:opacity-40">{{ translateUi('uiMessages.mc9b9ae7a6144') }}</button>
                <span class="px-3 py-1.5 text-sm text-slate-500 dark:text-slate-400">{{ communityIncomePage }} / {{ Math.ceil((communityIncome.total || 0) / 12) }}</span>
                <button @click="communityIncomePage < Math.ceil((communityIncome.total || 0) / 12) && (communityIncomePage++, loadCommunityIncome())" :disabled="communityIncomePage >= Math.ceil((communityIncome.total || 0) / 12)" class="px-3 py-1.5 rounded-md text-sm bg-slate-100 dark:bg-dark-600 text-slate-600 dark:text-slate-400 disabled:opacity-40">{{ translateUi('uiMessages.m8a8542f69648') }}</button>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
    <div v-else class="text-center py-16">
      <div class="w-24 h-24 mx-auto mb-6 bg-gradient-to-br from-slate-100 to-slate-200 dark:from-dark-600 dark:to-dark-700 rounded-full flex items-center justify-center">
        <span class="text-4xl">🔒</span>
      </div>
      <h3 class="text-2xl font-semibold text-slate-700 dark:text-slate-300 mb-4">
        {{ translateUi('uiMessages.m48144f96c150') }}
      </h3>
      <p class="text-slate-500 dark:text-slate-400 mb-8 max-w-md mx-auto">
        {{ translateUi('uiMessages.mef37f020aa41') }}
      </p>
      <button
        @click="$router.push('/')"
        class="btn-primary px-8 py-3 text-lg"
      >
        {{ translateUi('uiMessages.m83fcdfb7856f') }}
      </button>
    </div>

    <!-- 设置模态框 -->
    <div v-if="showSettingsModal" class="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" @click.self="showSettingsModal = false">
      <div class="bg-white dark:bg-dark-700 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        <!-- 模态框头部 -->
        <div class="sticky top-0 bg-white dark:bg-dark-700 border-b border-slate-200 dark:border-dark-600 px-6 py-4 flex items-center justify-between">
          <h2 class="text-2xl font-bold text-slate-900 dark:text-slate-100">{{ translateUi('uiMessages.m0adbb1722654') }}</h2>
          <button @click="showSettingsModal = false" class="p-2 hover:bg-slate-100 dark:hover:bg-dark-600 rounded-lg transition-colors">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
            </svg>
          </button>
        </div>

        <!-- 设置标签页 -->
        <div class="border-b border-slate-200 dark:border-dark-600 px-6">
          <div class="flex space-x-4">
            <button
              @click="settingsTab = 'profile'"
              :class="['py-3 px-4 font-medium transition-colors', settingsTab === 'profile' ? 'text-primary-600 border-b-2 border-primary-600' : 'text-slate-600 dark:text-slate-400']"
            >
              {{ translateUi('uiMessages.mdd4954fce192') }}
            </button>
            <button
              @click="settingsTab = 'password'"
              :class="['py-3 px-4 font-medium transition-colors', settingsTab === 'password' ? 'text-primary-600 border-b-2 border-primary-600' : 'text-slate-600 dark:text-slate-400']"
            >
              {{ translateUi('uiMessages.m2cb31c73ae3b') }}
            </button>
            <button
              @click="settingsTab = 'theme'"
              :class="['py-3 px-4 font-medium transition-colors', settingsTab === 'theme' ? 'text-primary-600 border-b-2 border-primary-600' : 'text-slate-600 dark:text-slate-400']"
            >
              {{ translateUi('uiMessages.m352421156cbb') }}
            </button>
          </div>
        </div>

        <!-- 设置内容 -->
        <div class="p-6">
          <!-- 个人资料 -->
          <div v-if="settingsTab === 'profile'" class="space-y-4">
            <RouterLink v-if="me && !me.is_subuser && me.has_subusers" to="/subuser" class="block text-primary-600 hover:text-primary-700">{{ translateUi('uiMessages.ma84fdcb1634a') }}</RouterLink>
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {{ translateUi('auth.username') }}
              </label>
              <input
                v-model="profileForm.username"
                type="text"
                class="input w-full"
                :placeholder="translateUi('user.enterUsername')"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {{ translateUi('auth.email') }}
              </label>
              <input
                v-model="profileForm.email"
                type="email"
                class="input w-full"
                :placeholder="translateUi('uiMessages.mae167aa89de3')"
              />
            </div>
            <button
              @click="saveProfile"
              :disabled="saveLoading"
              class="btn-primary w-full py-3"
            >
              {{ saveLoading ? translateUi('common.saving') : translateUi('uiMessages.m1dfee1befd34') }}
            </button>
          </div>

          <!-- 修改密码 -->
          <div v-if="settingsTab === 'password'" class="space-y-4">
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {{ translateUi('user.oldPassword') }}
              </label>
              <input
                v-model="passwordForm.oldPassword"
                type="password"
                class="input w-full"
                :placeholder="translateUi('user.enterOldPassword')"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {{ translateUi('user.newPassword') }}
              </label>
              <input
                v-model="passwordForm.newPassword"
                type="password"
                class="input w-full"
                :placeholder="translateUi('uiMessages.medef5df61d32')"
              />
            </div>
            <div>
              <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
                {{ translateUi('uiMessages.m6fde05a916c6') }}
              </label>
              <input
                v-model="passwordForm.confirmPassword"
                type="password"
                class="input w-full"
                :placeholder="translateUi('user.enterConfirmPassword')"
              />
            </div>
            <button
              @click="changePassword"
              :disabled="saveLoading"
              class="btn-primary w-full py-3"
            >
              {{ saveLoading ? translateUi('uiMessages.me91c0876ead6') : translateUi('uiMessages.m7205ed5ab01b') }}
            </button>
          </div>

          <!-- 主题设置 -->
          <div v-if="settingsTab === 'theme'" class="space-y-4">
            <p class="text-sm text-slate-600 dark:text-slate-400 mb-4">
              {{ translateUi('uiMessages.m6571a67ad97b') }}
            </p>
            
            <div class="grid grid-cols-2 gap-4">
              <!-- 浅色主题 -->
              <button
                @click="setThemeDirect('light')"
                :class="['p-6 border-2 rounded-xl transition-all duration-200 hover:scale-105', currentTheme === 'light' ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20 ring-2 ring-blue-300' : 'border-slate-200 dark:border-dark-600 hover:border-blue-300 dark:hover:border-blue-700']"
              >
                <div class="w-16 h-16 mx-auto mb-3 bg-white rounded-lg shadow-md flex items-center justify-center">
                  <span class="text-3xl">☀️</span>
                </div>
                <p class="font-medium text-slate-900 dark:text-slate-100">{{ translateUi('nav.lightMode') }}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m9ddcfd221a0b') }}</p>
                <div v-if="currentTheme === 'light'" class="mt-2 text-blue-600 dark:text-blue-400 text-xs font-semibold">
                  {{ translateUi('uiMessages.ma803e626639b') }}
                </div>
              </button>

              <!-- 深色主题 -->
              <button
                @click="setThemeDirect('dark')"
                :class="['p-6 border-2 rounded-xl transition-all duration-200 hover:scale-105', currentTheme === 'dark' ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20 ring-2 ring-indigo-300' : 'border-slate-200 dark:border-dark-600 hover:border-indigo-300 dark:hover:border-indigo-700']"
              >
                <div class="w-16 h-16 mx-auto mb-3 bg-slate-800 rounded-lg shadow-md flex items-center justify-center">
                  <span class="text-3xl">🌙</span>
                </div>
                <p class="font-medium text-slate-900 dark:text-slate-100">{{ translateUi('nav.darkMode') }}</p>
                <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m5ca6a840ce83') }}</p>
                <div v-if="currentTheme === 'dark'" class="mt-2 text-indigo-600 dark:text-indigo-400 text-xs font-semibold">
                  {{ translateUi('uiMessages.ma803e626639b') }}
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 兑换券模态框 -->
    <div v-if="showVoucherModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" @click.self="closeVoucherModal">
      <div class="bg-white dark:bg-dark-700 rounded-xl shadow-2xl max-w-md w-full mx-4">
        <div class="p-6 border-b border-slate-200 dark:border-dark-600">
          <div class="flex items-center justify-between">
            <h3 class="text-xl font-bold gradient-text">{{ translateUi('uiMessages.m793022b01b53') }}</h3>
            <button @click="closeVoucherModal" class="text-slate-400 hover:text-slate-600 transition-colors">
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        
        <div class="p-6 space-y-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.mabbb6156a43e') }}
            </label>
            <input 
              v-model="voucherCode"
              type="text"
              class="input w-full uppercase"
              :placeholder="translateUi('uiMessages.m2727a128acfb')"
              maxlength="13"
              :disabled="voucherLoading"
            />
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {{ translateUi('uiMessages.m442a5bf68f8c') }}
            </p>
          </div>
          
          <div v-if="voucherError" class="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
            <p class="text-sm text-red-600 dark:text-red-400">{{ voucherError }}</p>
          </div>
          
          <div v-if="voucherSuccess" class="p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
            <p class="text-sm text-green-600 dark:text-green-400">{{ voucherSuccess }}</p>
          </div>
        </div>
        
        <div v-if="me" class="p-3 bg-slate-50 dark:bg-dark-600 rounded-lg mx-6 mb-6">
          <p class="text-sm text-slate-600 dark:text-slate-400">
            {{ translateUi('uiMessages.m253461880031') }}<span class="font-semibold text-amber-600 dark:text-amber-400">{{ me.points }}</span>
          </p>
        </div>
        
        <div class="p-6 border-t border-slate-200 dark:border-dark-600 flex justify-between items-center">
          <!-- 外部链接按钮 - 左下角 -->
          <div v-if="externalLinkConfig.enabled && externalLinkConfig.url">
            <a 
              :href="externalLinkConfig.url"
              :target="externalLinkConfig.open_in_new_tab ? '_blank' : '_self'"
              :rel="externalLinkConfig.open_in_new_tab ? 'noopener noreferrer' : ''"
              class="inline-flex items-center px-3 py-2 text-sm bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-lg font-medium shadow-md hover:shadow-lg transition-all duration-200"
            >
              <span class="mr-1.5">🔗</span>
              <span>{{ externalLinkConfig.button_text || translateUi('voucher.getVoucher') }}</span>
              <svg v-if="externalLinkConfig.open_in_new_tab" class="w-3.5 h-3.5 ml-1.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"></path>
              </svg>
            </a>
          </div>
          
          <!-- 操作按钮 - 右侧 -->
          <div class="flex space-x-3">
            <button 
              @click="closeVoucherModal"
              class="btn-secondary"
              :disabled="voucherLoading"
            >
              {{ translateUi('common.cancel') }}
            </button>
            <button 
              @click="submitVoucher"
              class="btn-primary"
              :disabled="voucherLoading || !voucherCode.trim()"
            >
              <span v-if="voucherLoading">{{ translateUi('user.redeeming') }}</span>
              <span v-else>{{ translateUi('user.redeemNow') }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 余额划转模态框 -->
    <div v-if="showTransferModal" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" @click.self="closeTransferModal">
      <div class="bg-white dark:bg-dark-700 rounded-xl shadow-2xl max-w-md w-full mx-4">
        <div class="p-6 border-b border-slate-200 dark:border-dark-600">
          <div class="flex items-center justify-between">
            <h3 class="text-xl font-bold gradient-text flex items-center">
              <span class="mr-2">💰</span>
              {{ translateUi('uiMessages.m508a85cb6cdd') }}
            </h3>
            <button @click="closeTransferModal" class="text-slate-400 hover:text-slate-600 transition-colors">
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        
        <div class="p-6 space-y-4">
          <!-- 余额显示 -->
          <div class="bg-gradient-to-br from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m32cdac4f29d7') }}</span>
              <span class="text-2xl font-bold text-green-600 dark:text-green-400">{{ formatMoney(me.balance) }}</span>
            </div>
          </div>
          
          <!-- 汇率提示 -->
          <div class="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
            <div class="flex items-center">
              <span class="text-2xl mr-2">💎</span>
              <div>
                <p class="text-sm font-semibold text-blue-900 dark:text-blue-300">{{ translateUi('uiMessages.m61ad7a3448de') }}</p>
                <p class="text-xs text-blue-700 dark:text-blue-400">{{ translateUi('uiMessages.m776b7339ce9f', { value1: (currencyUnitLabel), value2: (exchangeRate) }) }}</p>
              </div>
            </div>
          </div>
          
          <!-- 输入金额 -->
          <div>
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m3f1fed5cf9e7', { value1: (currencyUnitLabel) }) }}
            </label>
            <input 
              v-model="transferForm.amount"
              type="number"
              min="1"
              step="0.01"
              class="input w-full text-lg"
              :placeholder="translateUi('user.enterTransferAmount')"
              :disabled="transferLoading"
            />
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {{ translateUi('uiMessages.ma05f75ffcb36', { value1: (currencyUnitLabel) }) }}
            </p>
          </div>
          
          <!-- 预计获得积分 -->
          <div v-if="calculatedPoints > 0" class="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 rounded-lg p-4">
            <div class="flex items-center justify-between">
              <span class="text-sm text-purple-700 dark:text-purple-300">{{ translateUi('uiMessages.m9d97db483907') }}</span>
              <div class="flex items-center space-x-2">
                <span class="text-2xl font-bold text-purple-600 dark:text-purple-400">{{ calculatedPoints }}</span>
                <span class="text-sm text-purple-700 dark:text-purple-300">{{ translateUi('imageGen.points') }}</span>
              </div>
            </div>
          </div>
          
          <!-- 错误提示 -->
          <div v-if="transferError" class="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
            <p class="text-sm text-red-600 dark:text-red-400">{{ transferError }}</p>
          </div>
          
          <!-- 成功提示 -->
          <div v-if="transferSuccess" class="p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
            <p class="text-sm text-green-600 dark:text-green-400">{{ transferSuccess }}</p>
          </div>
          
          <!-- 说明 -->
          <div class="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg p-3">
            <div class="flex items-start">
              <span class="text-lg mr-2">💡</span>
              <div class="text-xs text-amber-800 dark:text-amber-400">
                <p class="font-semibold mb-1">{{ translateUi('uiMessages.m2278a772a240') }}</p>
                <ul class="space-y-1 list-disc list-inside">
                  <li>{{ translateUi('uiMessages.m3dc9b49c6cf2') }}</li>
                  <li>{{ translateUi('uiMessages.m9679c7df06fd') }}</li>
                  <li>{{ translateUi('uiMessages.m487d68a935b9') }}</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
        
        <!-- 操作按钮 -->
        <div class="p-6 border-t border-slate-200 dark:border-dark-600 flex space-x-3">
          <button 
            @click="closeTransferModal"
            class="flex-1 btn-secondary"
            :disabled="transferLoading"
          >
            {{ translateUi('common.cancel') }}
          </button>
          <button 
            @click="submitTransfer"
            class="flex-1 btn-primary"
            :disabled="transferLoading || !transferForm.amount || parseFloat(transferForm.amount) <= 0"
          >
            <span v-if="transferLoading">{{ translateUi('user.transferring') }}</span>
            <span v-else>{{ translateUi('uiMessages.maa06c45c2687') }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 充值模态框 -->
    <div v-if="showRechargeModal" class="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" @click.self="closeRechargeModal">
      <div class="bg-white dark:bg-dark-700 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
        <!-- 头部 -->
        <div class="p-6 border-b border-slate-200 dark:border-dark-600 bg-gradient-to-r from-amber-500 to-orange-500">
          <div class="flex items-center justify-between">
            <div class="flex items-center space-x-3">
              <span class="text-3xl">💳</span>
              <div>
                <h3 class="text-xl font-bold text-white">{{ translateUi('user.accountRecharge') }}</h3>
                <p class="text-sm text-white/80">{{ translateUi('uiMessages.mc3bce5c18868') }}</p>
              </div>
            </div>
            <button @click="closeRechargeModal" class="text-white/80 hover:text-white transition-colors">
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        
        <div class="p-6 space-y-6">
          <!-- 充值卡片选项 -->
          <div v-if="rechargeCards.length > 0">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-3">
              {{ translateUi('user.selectRechargeCard') }}
            </label>
            <div class="grid grid-cols-3 gap-3">
              <button
                v-for="card in rechargeCards"
                :key="card.id"
                @click="selectRechargeCard(card)"
                :class="[
                  'relative py-3 px-4 rounded-xl font-medium text-center transition-all duration-200 border-2',
                  selectedRechargeCard?.id === card.id
                    ? 'bg-amber-500 text-white border-amber-500 shadow-lg scale-105'
                    : 'bg-white dark:bg-dark-600 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-dark-500 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                ]"
              >
                <!-- 奖励标识 -->
                <div v-if="card.bonus_enabled" class="absolute -top-1 -right-1">
                  <svg class="w-5 h-5 text-yellow-400" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/>
                  </svg>
                </div>
                <div class="font-bold text-lg">{{ currencySymbol }}{{ (card.amount / 100).toFixed(0) }}</div>
                <!-- 奖励说明 -->
                <div v-if="card.bonus_enabled" class="text-xs mt-1" :class="selectedRechargeCard?.id === card.id ? 'text-white/90' : 'text-amber-600 dark:text-amber-400'">
                  <span v-if="card.bonus_type === 'random'">{{ translateUi('uiMessages.m8b4b5c38f268', { value1: (card.bonus_min), value2: (card.bonus_max) }) }}</span>
                  <span v-else>{{ translateUi('uiMessages.mad0cf298ee0b', { value1: (card.bonus_fixed) }) }}</span>
                </div>
              </button>
            </div>
          </div>

          <!-- 快捷金额选项（如果没有卡片时显示） -->
          <div v-else>
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-3">
              {{ translateUi('uiMessages.maf82a2e314b1') }}
            </label>
            <div class="grid grid-cols-3 gap-3">
              <button
                v-for="amount in quickAmounts"
                :key="amount"
                @click="selectQuickAmount(amount)"
                :class="[
                  'py-3 px-4 rounded-xl font-medium text-center transition-all duration-200 border-2',
                  rechargeAmount === amount
                    ? 'bg-amber-500 text-white border-amber-500 shadow-lg scale-105'
                    : 'bg-white dark:bg-dark-600 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-dark-500 hover:border-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20'
                ]"
              >
                {{ currencySymbol }}{{ amount / 100 }}
              </button>
            </div>
          </div>
          
          <!-- 自定义金额 -->
          <div>
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m8db41ccc790d', { value1: (rechargeLimits.minAmount), value2: (rechargeLimits.maxAmount), value3: (currencyUnitLabel) }) }}
            </label>
            <div class="relative">
              <span class="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-lg">{{ currencySymbol }}</span>
              <input
                v-model="rechargeCustomAmount"
                type="number"
                :min="rechargeLimits.minAmount"
                :max="rechargeLimits.maxAmount"
                step="0.01"
                class="input w-full pl-10 text-lg"
                :placeholder="translateUi('uiMessages.mad727176fc37')"
                @input="rechargeAmount = ''; selectedRechargeCard = null"
              />
            </div>
          </div>
          
          
          <!-- 充值金额预览 -->
          <div v-if="getFinalRechargeAmount() > 0" class="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl p-4">
            <div class="flex items-center justify-between">
              <span class="text-sm text-green-700 dark:text-green-300">{{ translateUi('user.rechargeAmount') }}</span>
              <span class="text-2xl font-bold text-green-600 dark:text-green-400">
                {{ formatMoney(getFinalRechargeAmount()) }}
              </span>
            </div>
          </div>
          
          <!-- 错误提示 -->
          <div v-if="rechargeError" class="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
            <p class="text-sm text-red-600 dark:text-red-400">{{ rechargeError }}</p>
          </div>
          
          <!-- 提示说明 -->
          <div class="bg-slate-50 dark:bg-dark-600/50 rounded-xl p-4">
            <div class="flex items-start space-x-2">
              <span class="text-lg">💡</span>
              <div class="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                <p>{{ translateUi('uiMessages.me7d555f383d4') }}</p>
                <p>{{ translateUi('uiMessages.mc79f4ab52fca') }}</p>
                <p>{{ translateUi('uiMessages.m717b29d7fba4', { value1: (rechargeLimits.minAmount), value2: (currencyUnitLabel), value3: (rechargeLimits.maxAmount), value4: (currencyUnitLabel) }) }}</p>
              </div>
            </div>
          </div>
        </div>
        
        <!-- 操作按钮 -->
        <div class="p-6 border-t border-slate-200 dark:border-dark-600 flex space-x-3">
          <button 
            @click="closeRechargeModal"
            class="flex-1 btn-secondary"
            :disabled="rechargeLoading"
          >
            {{ translateUi('common.cancel') }}
          </button>
          <button 
            @click="submitRecharge"
            class="flex-1 py-3 bg-gradient-to-r from-amber-500 to-orange-500 text-white font-medium rounded-xl hover:from-amber-600 hover:to-orange-600 transition-all duration-300 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="rechargeLoading || getFinalRechargeAmount() < 100"
          >
            <span v-if="rechargeLoading">{{ translateUi('common.processing') }}</span>
            <span v-else>{{ translateUi('uiMessages.m6fa46cf1759d') }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 图片查看模态框 -->
    <div v-if="showImageModal && selectedImage" class="fixed inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4" @click.self="showImageModal = false">
      <div class="w-full max-w-[96vw] max-h-[96vh] flex flex-col">
        <div class="relative min-h-0 flex-1 flex items-center justify-center">
          <CachedImage
            :src="getImageDisplayUrl(selectedImage)"
            :placeholder="makeHistoryImagePlaceholder(selectedImage)"
            :alt="selectedImage.prompt || translateUi('uiMessages.mde078ce976ce')"
            wrapper-class="max-w-full max-h-[calc(96vh-190px)] flex items-center justify-center"
            img-class="max-w-full max-h-[calc(96vh-190px)] w-auto h-auto object-contain rounded-xl shadow-2xl"
            loading="eager"
          />
          <div class="absolute top-4 right-4 flex space-x-2">
            <!-- 星级选择器 -->
            <div class="relative group/modalrating">
              <button
                :class="[
                  'p-3 backdrop-blur rounded-lg transition-colors flex items-center gap-1',
                  selectedImage.rating > 0 
                    ? 'bg-amber-500 text-white' 
                    : 'bg-white/20 hover:bg-amber-500'
                ]"
                :title="translateUi('imageGen.rating')"
              >
                <span v-if="selectedImage.rating > 0" class="text-sm">{{ '⭐'.repeat(selectedImage.rating) }}</span>
                <span v-else class="text-xl">☆</span>
              </button>
              <!-- 星级选择弹出 -->
              <div class="absolute right-0 top-full mt-1 hidden group-hover/modalrating:flex flex-col bg-white dark:bg-dark-700 rounded-lg shadow-xl border border-slate-200 dark:border-dark-600 overflow-hidden z-20">
                <button @click.stop="updateImageRating(selectedImage.id, 5)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m3746a4aa4d91') }}</button>
                <button @click.stop="updateImageRating(selectedImage.id, 4)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m4c0a7c502ce6') }}</button>
                <button @click.stop="updateImageRating(selectedImage.id, 3)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.me1452b0f2927') }}</button>
                <button @click.stop="updateImageRating(selectedImage.id, 2)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m0ea2cdf0e832') }}</button>
                <button @click.stop="updateImageRating(selectedImage.id, 1)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.md93883019383') }}</button>
                <button @click.stop="updateImageRating(selectedImage.id, 0)" class="px-3 py-2 text-sm hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500 whitespace-nowrap">{{ translateUi('uiMessages.m7b896f0ab2f6') }}</button>
              </div>
            </div>
            <button
              @click.stop="startEditNote('image', selectedImage.id, selectedImage.note)"
              class="p-3 bg-blue-500/80 backdrop-blur rounded-lg hover:bg-blue-600 transition-colors"
              :title="translateUi('uiMessages.m2d22af42a79f')"
            >
              <span class="text-xl">📝</span>
            </button>
            <button
              @click.stop="downloadSelectedImageFromPreview(false)"
              :disabled="historyImageSaving"
              class="p-3 bg-green-500/80 backdrop-blur rounded-lg hover:bg-green-600 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              :title="translateUi('imageGen.downloadImage')"
            >
              <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
              </svg>
            </button>
            <button
              @click="showImageModal = false"
              class="p-3 bg-white/10 backdrop-blur rounded-lg hover:bg-white/20 transition-colors"
            >
              <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        <div class="mt-3 bg-white/10 backdrop-blur rounded-xl p-4 shrink-0 max-h-[180px] overflow-y-auto">
          <!-- 备注显示 -->
          <div v-if="selectedImage.note" class="mb-3 p-2 bg-amber-500/20 rounded-lg">
            <p class="text-amber-300 text-sm font-medium flex items-center">
              <span class="mr-2">📝</span>
              {{ selectedImage.note }}
            </p>
          </div>
          
          <p class="text-white font-medium mb-2 whitespace-pre-wrap break-words leading-relaxed">{{ selectedImage.prompt || translateUi('uiMessages.m827d156d9b4f') }}</p>
          <div class="flex flex-wrap items-start gap-x-4 gap-y-1.5 text-sm text-white/75 select-text">
            <div
              v-for="detail in getImagePreviewDetails(selectedImage)"
              :key="detail.label"
              class="min-w-0 max-w-full sm:max-w-xs flex items-baseline gap-1.5"
            >
              <span class="shrink-0 text-xs text-white/45">{{ detail.label }}</span>
              <span class="min-w-0 break-all font-medium text-white" :title="detail.value">{{ detail.value }}</span>
            </div>
          </div>
          <div class="flex items-center space-x-2 mt-2">
            <span v-if="selectedImage.rating > 0" class="text-sm font-medium px-2 py-1 bg-amber-500/20 text-amber-300 rounded">
              {{ translateUi('uiMessages.ma49603414d36', { value1: ('⭐'.repeat(selectedImage.rating)), value2: (selectedImage.rating) }) }}
            </span>
          </div>
          <div class="mt-3 pt-3 border-t border-white/20">
            <p class="text-xs text-amber-300 flex items-center">
              <svg class="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"></path>
              </svg>
              {{ translateUi('uiMessages.m9a24d07c7ade') }}
            </p>
          </div>
        </div>
      </div>
    </div>

    <!-- 视频查看模态框 -->
    <div v-if="showVideoModal && selectedVideo" class="fixed inset-0 bg-black/90 backdrop-blur-sm z-50 flex items-center justify-center p-4" @click.self="closeVideoModal">
      <div class="max-w-5xl w-full">
        <div class="relative">
          <div class="aspect-video bg-black rounded-xl overflow-hidden shadow-2xl">
            <video
              ref="videoPlayerRef"
              v-if="selectedVideo.video_url"
              :src="getMediaUrl(selectedVideo.video_url)" v-stream-video="getMediaUrl(selectedVideo.video_url)"
              controls
              playsinline
              class="w-full h-full object-contain"
              @loadeddata="onUserVideoLoaded"
            ></video>
            <div v-else class="w-full h-full flex flex-col items-center justify-center text-white">
              <div class="text-6xl mb-4">⏳</div>
              <div class="text-xl">{{ formatVideoStatus(selectedVideo.status) }}</div>
              <div v-if="displayVideoProgress(selectedVideo)" class="text-sm mt-2 opacity-75">{{ displayVideoProgress(selectedVideo) }}</div>
            </div>
          </div>
          <div class="absolute top-4 right-4 flex space-x-2">
            <!-- 星级选择器 -->
            <div class="relative group/modalrating">
              <button
                :class="[
                  'p-3 backdrop-blur rounded-lg transition-colors flex items-center gap-1',
                  selectedVideo.rating > 0 
                    ? 'bg-amber-500 text-white' 
                    : 'bg-white/20 hover:bg-amber-500'
                ]"
                :title="translateUi('imageGen.rating')"
              >
                <span v-if="selectedVideo.rating > 0" class="text-sm">{{ '⭐'.repeat(selectedVideo.rating) }}</span>
                <span v-else class="text-xl">☆</span>
              </button>
              <!-- 星级选择弹出 -->
              <div class="absolute right-0 top-full mt-1 hidden group-hover/modalrating:flex flex-col bg-white dark:bg-dark-700 rounded-lg shadow-xl border border-slate-200 dark:border-dark-600 overflow-hidden z-20">
                <button @click.stop="updateVideoRating(selectedVideo.id, 5)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m3746a4aa4d91') }}</button>
                <button @click.stop="updateVideoRating(selectedVideo.id, 4)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m4c0a7c502ce6') }}</button>
                <button @click.stop="updateVideoRating(selectedVideo.id, 3)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.me1452b0f2927') }}</button>
                <button @click.stop="updateVideoRating(selectedVideo.id, 2)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.m0ea2cdf0e832') }}</button>
                <button @click.stop="updateVideoRating(selectedVideo.id, 1)" class="px-3 py-2 text-sm hover:bg-amber-50 dark:hover:bg-amber-900/20 whitespace-nowrap text-slate-700 dark:text-slate-300">{{ translateUi('uiMessages.md93883019383') }}</button>
                <button @click.stop="updateVideoRating(selectedVideo.id, 0)" class="px-3 py-2 text-sm hover:bg-red-50 dark:hover:bg-red-900/20 text-red-500 whitespace-nowrap">{{ translateUi('uiMessages.m7b896f0ab2f6') }}</button>
              </div>
            </div>
            <button
              @click.stop="startEditNote('video', selectedVideo.id, selectedVideo.note)"
              class="p-3 bg-blue-500/80 backdrop-blur rounded-lg hover:bg-blue-600 transition-colors"
              :title="translateUi('uiMessages.m2d22af42a79f')"
            >
              <span class="text-xl">📝</span>
            </button>
            <a
              v-if="selectedVideo.video_url"
              :href="getMediaUrl(selectedVideo.video_url)"
              :download="selectedVideo.note ? `${sanitizeFilename(selectedVideo.note)}.mp4` : `${selectedVideo.model}-${selectedVideo.id}.mp4`"
              class="p-3 bg-green-500/80 backdrop-blur rounded-lg hover:bg-green-600 transition-colors"
              :title="translateUi('videoGen.downloadVideo')"
              @click.stop
            >
              <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path>
              </svg>
            </a>
            <button
              @click="closeVideoModal"
              class="p-3 bg-white/10 backdrop-blur rounded-lg hover:bg-white/20 transition-colors"
            >
              <svg class="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        <div class="mt-4 bg-white/10 backdrop-blur rounded-xl p-4">
          <!-- 备注显示 -->
          <div v-if="selectedVideo.note" class="mb-3 p-2 bg-amber-500/20 rounded-lg">
            <p class="text-amber-300 text-sm font-medium flex items-center">
              <span class="mr-2">📝</span>
              {{ selectedVideo.note }}
            </p>
          </div>
          
          <p class="text-white font-medium mb-2">{{ selectedVideo.prompt }}</p>
          <div class="flex flex-wrap items-start gap-x-4 gap-y-1.5 text-sm text-white/75 select-text">
            <div
              v-for="detail in getVideoPreviewDetails(selectedVideo)"
              :key="detail.label"
              class="min-w-0 max-w-full sm:max-w-xs flex items-baseline gap-1.5"
            >
              <span class="shrink-0 text-xs text-white/45">{{ detail.label }}</span>
              <span class="min-w-0 break-all font-medium text-white" :title="detail.value">{{ detail.value }}</span>
            </div>
          </div>
          <div class="flex items-center space-x-2 mt-2">
            <span :class="videoStatusColor(selectedVideo.status)" class="text-sm font-medium px-2 py-1 bg-white/10 rounded">
              {{ formatVideoStatus(selectedVideo.status) }}
            </span>
            <span v-if="selectedVideo.rating > 0" class="text-sm font-medium px-2 py-1 bg-amber-500/20 text-amber-300 rounded">
              {{ translateUi('uiMessages.ma49603414d36', { value1: ('⭐'.repeat(selectedVideo.rating)), value2: (selectedVideo.rating) }) }}
            </span>
            <span v-if="selectedVideo.points_cost" class="text-sm text-white/70">
              {{ translateUi('uiMessages.mfe189bda5260', { value1: (selectedVideo.points_cost) }) }}
            </span>
          </div>
          <div v-if="selectedVideo.fail_reason" class="mt-2 p-2 rounded text-sm" :class="isContentSafetyMsg(selectedVideo.fail_reason) ? 'bg-amber-500/20 text-amber-300' : 'bg-red-500/20 text-red-300'">
            {{ selectedVideo.fail_reason }}
            <p v-if="isContentSafetyMsg(selectedVideo.fail_reason)" class="text-xs mt-1 text-amber-200/70">{{ translateUi('uiMessages.mb8705a65f9cb') }}</p>
          </div>
          <div class="mt-3 pt-3 border-t border-white/20">
            <p class="text-xs text-amber-300 flex items-center">
              <svg class="w-4 h-4 mr-1" fill="currentColor" viewBox="0 0 20 20">
                <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"></path>
              </svg>
              {{ translateUi('uiMessages.m0420353ba9b0') }}
            </p>
          </div>
        </div>
      </div>
    </div>
    
    <!-- 备注编辑模态框 -->
    <div v-if="editingNote" class="fixed inset-0 bg-black/50 backdrop-blur-sm z-[60] flex items-center justify-center p-4" @click.self="cancelEditNote">
      <div class="bg-white dark:bg-dark-700 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
        <div class="p-4 border-b border-slate-200 dark:border-dark-600 bg-gradient-to-r from-blue-500 to-indigo-500">
          <div class="flex items-center justify-between">
            <h3 class="text-lg font-bold text-white flex items-center">
              <span class="mr-2">📝</span>
              {{ translateUi('uiMessages.m2d22af42a79f') }}
            </h3>
            <button @click="cancelEditNote" class="text-white/80 hover:text-white transition-colors">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
              </svg>
            </button>
          </div>
        </div>
        
        <div class="p-4 space-y-4">
          <div>
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m78f97f0a22ac') }}
            </label>
            <input
              v-model="noteInput"
              type="text"
              class="w-full px-3 py-2 border border-slate-300 dark:border-dark-500 rounded-lg bg-white dark:bg-dark-600 text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              :placeholder="translateUi('uiMessages.mbc03a92388eb')"
              maxlength="100"
              @keyup.enter="saveNote"
            />
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {{ translateUi('uiMessages.m9511f8c2449e') }}
            </p>
          </div>
        </div>
        
        <div class="p-4 border-t border-slate-200 dark:border-dark-600 flex space-x-3">
          <button 
            @click="cancelEditNote"
            class="flex-1 px-4 py-2 bg-slate-200 dark:bg-dark-600 text-slate-700 dark:text-slate-300 rounded-lg hover:bg-slate-300 dark:hover:bg-dark-500 transition-colors"
          >
            {{ translateUi('common.cancel') }}
          </button>
          <button 
            @click="saveNote"
            class="flex-1 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
          >
            {{ translateUi('common.save') }}
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- 积分转让确认弹窗 -->
  <div v-if="showTransferConfirmModal" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" @click.self="showTransferConfirmModal = false">
    <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden transform transition-all animate-scale-in">
      <!-- 顶部装饰条 -->
      <div class="h-1.5 bg-gradient-to-r from-slate-400 via-slate-500 to-slate-600"></div>

      <!-- 标题区域 -->
      <div class="px-6 pt-6 pb-4">
        <div class="flex items-center justify-between">
          <div class="flex items-center space-x-3">
            <div class="w-12 h-12 rounded-full bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-700 dark:to-slate-600 flex items-center justify-center shadow-inner">
              <svg class="w-6 h-6 text-slate-600 dark:text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/>
              </svg>
            </div>
            <div>
              <h3 class="text-xl font-bold text-slate-900 dark:text-white">{{ translateUi('uiMessages.me7a4b20fbac2') }}</h3>
              <p class="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{{ translateUi('uiMessages.mca61a33b3185') }}</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 内容区域 -->
      <div class="px-6 pb-6">
        <div class="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-5 space-y-4">
          <!-- 收款人信息 -->
          <div class="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700">
            <span class="text-sm font-medium text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m207f3c8a23b4') }}</span>
            <div class="text-right">
              <p class="font-semibold text-slate-900 dark:text-white">{{ pointsTransferForm.selectedRecipient?.username }}</p>
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ pointsTransferForm.selectedRecipient?.email }}</p>
            </div>
          </div>

          <!-- 转让金额 -->
          <div class="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700">
            <span class="text-sm font-medium text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m573e119fa968') }}</span>
            <span class="text-2xl font-bold text-slate-900 dark:text-white">{{ pointsTransferForm.amount }}</span>
          </div>

          <!-- 备注 -->
          <div v-if="pointsTransferForm.memo" class="flex items-start justify-between pb-3 border-b border-slate-200 dark:border-slate-700">
            <span class="text-sm font-medium text-slate-600 dark:text-slate-400">{{ translateUi('directorStudio.inspector.note') }}</span>
            <span class="text-sm text-slate-700 dark:text-slate-300 text-right max-w-[200px]">{{ pointsTransferForm.memo }}</span>
          </div>

          <!-- 余额变化 -->
          <div class="bg-white dark:bg-slate-800 rounded-lg p-4 space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m32cdac4f29d7') }}</span>
              <span class="font-semibold text-slate-900 dark:text-white">{{ translateUi('uiMessages.md901f70479c8', { value1: (me?.points || 0) }) }}</span>
            </div>
            <div class="flex items-center justify-center">
              <svg class="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 14l-7 7m0 0l-7-7m7 7V3"/>
              </svg>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-sm text-slate-600 dark:text-slate-400">{{ translateUi('uiMessages.m82ce3f3a55b3') }}</span>
              <span class="font-bold text-lg text-slate-900 dark:text-white">{{ translateUi('uiMessages.md901f70479c8', { value1: ((me?.points || 0) - (pointsTransferForm.amount || 0)) }) }}</span>
            </div>
          </div>

          <!-- 提示信息 -->
          <div class="flex items-start space-x-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-lg p-3">
            <svg class="w-4 h-4 mt-0.5 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"/>
            </svg>
            <p>{{ translateUi('uiMessages.m3a1f5ac208bd') }}</p>
          </div>
        </div>
      </div>

      <!-- 按钮区域 -->
      <div class="px-6 pb-6 flex space-x-3">
        <button
          @click="showTransferConfirmModal = false"
          class="flex-1 px-6 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-semibold rounded-xl transition-all duration-200 hover:shadow-md"
        >
          {{ translateUi('common.cancel') }}
        </button>
        <button
          @click="executeTransfer"
          class="flex-1 px-6 py-3 bg-gradient-to-r from-slate-700 to-slate-800 hover:from-slate-800 hover:to-slate-900 dark:from-slate-600 dark:to-slate-700 dark:hover:from-slate-500 dark:hover:to-slate-600 text-white font-bold rounded-xl transition-all duration-200 hover:shadow-lg transform hover:scale-[1.02] active:scale-[0.98]"
        >
          {{ translateUi('uiMessages.me7a4b20fbac2') }}
        </button>
      </div>
    </div>
  </div>

  <!-- Toast 通知组件 -->
  <Teleport to="body">
    <Transition name="toast-slide">
      <div
        v-if="transferToast.show"
        class="fixed top-6 right-6 z-[9999] max-w-sm animate-slide-in"
      >
        <div
          :class="[
            'flex items-start gap-4 p-5 rounded-2xl shadow-2xl backdrop-blur-xl border',
            transferToast.type === 'success'
              ? 'bg-gradient-to-br from-green-500/95 to-emerald-600/95 border-green-400/30 text-white'
              : 'bg-gradient-to-br from-red-500/95 to-rose-600/95 border-red-400/30 text-white'
          ]"
        >
          <!-- 图标 -->
          <div
            :class="[
              'flex-shrink-0 w-12 h-12 rounded-xl flex items-center justify-center text-2xl',
              transferToast.type === 'success' ? 'bg-white/20' : 'bg-white/20'
            ]"
          >
            {{ transferToast.icon }}
          </div>
          
          <!-- 内容 -->
          <div class="flex-1 min-w-0">
            <h4 class="font-bold text-lg leading-tight">{{ transferToast.title }}</h4>
            <p class="mt-1 text-sm opacity-90 leading-relaxed">{{ transferToast.message }}</p>
          </div>
          
          <!-- 关闭按钮 -->
          <button
            @click="closeTransferToast"
            class="flex-shrink-0 w-8 h-8 rounded-lg bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors"
          >
            <span class="text-lg">×</span>
          </button>
        </div>
        
        <!-- 进度条 -->
        <div class="mt-2 h-1 rounded-full bg-white/20 overflow-hidden">
          <div
            :class="[
              'h-full rounded-full animate-progress',
              transferToast.type === 'success' ? 'bg-green-200' : 'bg-red-200'
            ]"
          ></div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script>
// 辅助函数：获取交易图标和背景样式
const getTransactionIcon = (type) => {
  const icons = {
    'register_bonus': { icon: '🎁', bg: 'bg-green-100 dark:bg-green-900/20' },
    'inviter_bonus': { icon: '🤝', bg: 'bg-blue-100 dark:bg-blue-900/20' },
    'invitee_bonus': { icon: '⭐', bg: 'bg-purple-100 dark:bg-purple-900/20' },
    'generate_deduction': { icon: '🎨', bg: 'bg-orange-100 dark:bg-orange-900/20' },
    'generate_cost': { icon: '🎨', bg: 'bg-orange-100 dark:bg-orange-900/20' },
    'generate_cost_package': { icon: '🎨', bg: 'bg-orange-100 dark:bg-orange-900/20' },
    'admin_recharge': { icon: '💰', bg: 'bg-amber-100 dark:bg-amber-900/20' },
    'purchase_points': { icon: '💳', bg: 'bg-indigo-100 dark:bg-indigo-900/20' },
    'invite_reward': { icon: '🎉', bg: 'bg-pink-100 dark:bg-pink-900/20' },
    'daily_checkin': { icon: '📅', bg: 'bg-orange-100 dark:bg-orange-900/20' },
    'voucher_redeem': { icon: '🎫', bg: 'bg-pink-100 dark:bg-pink-900/20' },
    'balance_to_points': { icon: '💎', bg: 'bg-blue-100 dark:bg-blue-900/20' },
    'package_grant': { icon: '📦', bg: 'bg-emerald-100 dark:bg-emerald-900/20' },
    'package_renewal': { icon: '🔄', bg: 'bg-emerald-100 dark:bg-emerald-900/20' },
    'video_refund': { icon: '🎬', bg: 'bg-cyan-100 dark:bg-cyan-900/20' },
    'video_cost': { icon: '🎬', bg: 'bg-rose-100 dark:bg-rose-900/20' },
    'video_generation': { icon: '🎬', bg: 'bg-rose-100 dark:bg-rose-900/20' },
    'points_to_balance': { icon: '💎', bg: 'bg-blue-100 dark:bg-blue-900/20' },
    'refund': { icon: '↩️', bg: 'bg-green-100 dark:bg-green-900/20' },
    'system_grant': { icon: '⚙️', bg: 'bg-slate-100 dark:bg-slate-900/20' },
    'compensation': { icon: '🎁', bg: 'bg-green-100 dark:bg-green-900/20' },
    'manual_adjust': { icon: '✏️', bg: 'bg-slate-100 dark:bg-slate-900/20' },
    'invitee_bonus': { icon: '⭐', bg: 'bg-purple-100 dark:bg-purple-900/20' },
    'package_expired': { icon: '⏰', bg: 'bg-red-100 dark:bg-red-900/20' }
  }
  return icons[type] || { icon: '💎', bg: 'bg-slate-100 dark:bg-dark-600' }
}

export default {
  methods: {
    getTransactionIcon
  }
}
</script>

<style scoped>
.tab-button {
  @apply px-4 py-2 rounded-lg font-medium transition-all duration-200;
  @apply text-slate-600 dark:text-slate-400 hover:text-primary-600 dark:hover:text-primary-400;
  @apply hover:bg-primary-50 dark:hover:bg-primary-900/20;
}

.tab-button.active {
  @apply bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-400;
}

@keyframes gradient-x {
  0%, 100% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
}

.animate-gradient-x {
  background-size: 200% 200%;
  animation: gradient-x 15s ease infinite;
}

.animate-slide-down {
  animation: slideDown 0.3s ease-out;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* 自定义滚动条样式 */
.scrollbar-thin::-webkit-scrollbar {
  width: 6px;
}

.scrollbar-thin::-webkit-scrollbar-track {
  background: transparent;
}

.scrollbar-thin::-webkit-scrollbar-thumb {
  background: rgb(203 213 225);
  border-radius: 3px;
}

.scrollbar-thin::-webkit-scrollbar-thumb:hover {
  background: rgb(148 163 184);
}

.dark .scrollbar-thin::-webkit-scrollbar-thumb {
  background: rgb(51 65 85);
}

.dark .scrollbar-thin::-webkit-scrollbar-thumb:hover {
  background: rgb(71 85 105);
}

.history-masonry {
  column-gap: 1rem;
}

.history-masonry-images {
  column-width: 260px;
}

.history-masonry-videos {
  column-width: 300px;
}

.history-masonry-item {
  display: inline-block;
  width: 100%;
  margin: 0 0 1rem;
  break-inside: avoid;
}

.history-image-stage,
.history-video-stage {
  width: 100%;
  overflow: hidden;
}

.history-image-stage :deep(.cached-image-wrapper),
.history-video-stage :deep(video),
.history-image-stage :deep(img) {
  width: 100%;
  height: 100%;
}

/* Toast 通知动画 */
.animate-slide-in {
  animation: slideIn 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes slideIn {
  from {
    opacity: 0;
    transform: translateX(100px) scale(0.9);
  }
  to {
    opacity: 1;
    transform: translateX(0) scale(1);
  }
}

.animate-progress {
  animation: progress 4s linear forwards;
}

@keyframes progress {
  from {
    width: 100%;
  }
  to {
    width: 0%;
  }
}

.toast-slide-enter-active {
  animation: slideIn 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.toast-slide-leave-active {
  animation: slideOut 0.3s ease-in forwards;
}

@keyframes slideOut {
  from {
    opacity: 1;
    transform: translateX(0) scale(1);
  }
  to {
    opacity: 0;
    transform: translateX(100px) scale(0.9);
  }
}
</style>
 
