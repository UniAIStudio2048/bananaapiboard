<script setup>
import { t as translateUi, currentLanguage as uiLanguage } from '@/i18n'

import { openCheckout } from '@/utils/openCheckout'
/**
 * UserProfilePanel.vue - 画布模式个人中心浮动面板
 * 点击左侧工具栏的P按钮时弹出
 */
import { ref, computed, watch, onMounted, inject, nextTick } from 'vue'
import { ChevronLeft, GraduationCap, LockKeyhole, Mail, Maximize2, Minimize2, Plus, UserRound, UsersRound } from '@lucide/vue'
import { canOpenEduConsole } from '@/utils/eduEntry'
import PhoneBinding from '@/components/auth/PhoneBinding.vue'
import { useRouter } from 'vue-router'
import { apiRequest, redeemVoucher as redeemVoucherApi, updateUserPreferences, clearAuthSession, invalidateMeCache } from '@/api/client'
import { getTenantHeaders, getApiUrl, getRechargeLimits, useTenantConfigVersion, isInviteRewardAfterFirstPayment } from '@/config/tenant'
import { formatPoints, formatBalance } from '@/utils/format'
import { getPermanentUserPoints, getAllocatedPermanentPoints, getDisplayedPackagePoints } from '@/utils/points'
import { getPointsLedgerTypeText, getPointsLedgerGenerationDetailsText } from '@/utils/pointsLedger'
import { useCurrencyDisplay } from '@/utils/currencyDisplay'
import { useI18n } from '@/i18n'
import { useTeamStore } from '@/stores/team'
import { useCanvasStore } from '@/stores/canvas'
import {
  PROMPT_INPUT_FIXED_SCALE_KEY,
  resolvePromptInputFixedScalePreference
} from '@/utils/canvasPromptInputScale'

const { t } = useI18n()
const { formatMoney, symbol: currencySymbol, unitLabel: currencyUnitLabel } = useCurrencyDisplay()
const teamStore = useTeamStore()
const canvasStore = useCanvasStore()
const openAccountAction = inject('openAccountAction')

const props = defineProps({
  visible: {
    type: Boolean,
    default: false
  },
  userInfo: {
    type: Object,
    default: null
  },
  position: {
    type: Object,
    default: () => ({ x: 80, y: 100 })
  }
})

const emit = defineEmits(['close', 'update'])

const router = useRouter()
const token = localStorage.getItem('token')

// 当前激活的菜单
const activeMenu = ref('home')
const isProfileExpanded = ref(false)

watch(() => props.visible, visible => {
  if (!visible) isProfileExpanded.value = false
})

// 团队空间余额总计 = 团队积分 + 套餐积分 + 永久积分
const totalTeamBalance = computed(() => {
  const team = parseFloat(props.userInfo?.team_points) || 0
  const pkg = parseFloat(props.userInfo?.package_points) || 0
  const perm = parseFloat(props.userInfo?.points) || 0
  return team + pkg + perm + (Number(props.userInfo?.subuser_points) || 0)
})

// 数据
const ledger = ref([])
const ledgerPage = ref(1)
const ledgerPageSize = ref(20)
const ledgerTotal = ref(0)
const ledgerTotalPages = ref(1)
const ledgerLoading = ref(false)
const ledgerError = ref('')
let ledgerRequestId = 0
const ledgerPageSizeOptions = [20, 50, 100]
const showLedgerDetails = ref(false)
const ledgerDialog = ref(null)
let ledgerOpener = null

watch(showLedgerDetails, async visible => {
  if (visible) {
    ledgerOpener = document.activeElement
    await nextTick()
    ledgerDialog.value?.focus()
  } else {
    await nextTick()
    if (ledgerOpener?.isConnected) ledgerOpener.focus()
  }
})

watch(() => props.visible, visible => {
  if (!visible) showLedgerDetails.value = false
})

function handleLedgerDialogKeydown(event) {
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    showLedgerDetails.value = false
  } else if (event.key === 'Tab') {
    const controls = ledgerDialog.value?.querySelectorAll('button:not(:disabled), select:not(:disabled)')
    if (!controls?.length) return
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.shiftKey && (document.activeElement === first || document.activeElement === ledgerDialog.value)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ledgerDialog.value)) {
      event.preventDefault()
      first.focus()
    }
  }
}
const packages = ref([])
const activePackage = ref(null) // 用户当前活跃套餐
const invite = ref({ invite_code: '', uses: [] })
const checkinStatus = ref({ enabled: true, reward: 1, hasCheckedInToday: false, consecutiveDays: 0 })
const loading = ref(false)
const appSettings = ref({}) // 租户配置（包含邀请奖励积分等）
const tenantConfigVersion = useTenantConfigVersion()
const inviteRewardAfterFirstPayment = computed(() => { void tenantConfigVersion.value; return isInviteRewardAfterFirstPayment() })
const isCheckinEnabled = computed(() => appSettings.value.checkin_enabled !== false && checkinStatus.value.enabled !== false)

// 套餐悬浮提示状态
const hoveredPackage = ref(null)
const packageTooltipPosition = ref({ x: 0, y: 0 })

// 表单
const profileForm = ref({ username: '', email: '', bio: '' })
const passwordForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })
const saveLoading = ref(false)

// 兑换券
const voucherCode = ref('')
const voucherLoading = ref(false)
const voucherError = ref('')
const voucherSuccess = ref('')

// 充值
const showRechargePanel = ref(false)
const rechargeAmount = ref(0)
const rechargeCustomAmount = ref('')
const rechargeLoading = ref(false)
const rechargeError = ref('')
const quickAmounts = [300, 500, 1000, 5000, 10000]


const rechargeCards = ref([]) // 充值卡片列表
const selectedRechargeCard = ref(null) // 选中的充值卡片
const rechargeLimits = computed(() => getRechargeLimits())
const rechargeAmountPlaceholder = computed(() => `${rechargeLimits.value.minAmount}-${rechargeLimits.value.maxAmount}`)


 // 记录当前充值金额

// 套餐购买面板
const showPurchasePanel = ref(false)
const selectedPackage = ref(null)

const purchaseLoading = ref(false)
const purchaseError = ref('')
const purchaseCouponCode = ref('')
const appliedPurchaseCoupon = ref(null)
const purchaseCouponDiscount = ref(0)
const purchaseCouponError = ref('')
// 内嵌支付状态

// 余额划转
const transferAmount = ref('')
const transferLoading = ref(false)
const exchangeRate = ref(10) // 1货币单位 = 10积分

// 返利中心
const referralStats = ref({ available: 0, total_earned: 0, pending: 0, withdrawn: 0, transferred: 0, invitee_count: 0 })
const referralRecords = ref([])
const referralWithdrawals = ref([])
const referralActionAmount = ref('')
const referralAlipayName = ref('')
const referralAlipayAccount = ref('')
const referralSubmitting = ref(false)

// 新手引导设置
const onboardingEnabled = ref(localStorage.getItem('canvasOnboardingEnabled') === 'true')

// 客服二维码弹窗
const showSupportQrModal = ref(false)
const supportQrImage = ref('')

// 空间切换相关
const showSpaceDropdown = ref(false)
const showCreateTeamModal = ref(false)
const createTeamForm = ref({ name: '', description: '' })
const createTeamLoading = ref(false)
const createTeamError = ref('')

// 团队管理相关
const showInviteMemberModal = ref(false)
const inviteMemberForm = ref({ query: '', selectedUser: null, role: 'member', message: '' })
const inviteSearchResults = ref([])
const inviteSearchLoading = ref(false)
const inviteLoading = ref(false)
const showTeamSettingsModal = ref(false)
const editingTeam = ref(null)
const showTransferOwnershipModal = ref(false)
const transferTargetUser = ref(null)
// 成员管理弹窗
const showMemberManageModal = ref(false)
const memberManageTeam = ref(null)
const memberManageLoading = ref(false)

// 重命名团队弹窗
const showRenameTeamModal = ref(false)
const renameTeamForm = ref({ name: '' })
const renameTeamLoading = ref(false)
const renameTeamError = ref('')
const renamingTeam = ref(null)

// 连线样式设置
const edgeStyleOptions = [
  { value: 'smoothstep', labelKey: 'onboarding.settings.edgeStyleSmoothstep' },
  { value: 'bezier', labelKey: 'onboarding.settings.edgeStyleBezier' },
  { value: 'straight', labelKey: 'onboarding.settings.edgeStyleStraight' },
  { value: 'hidden', labelKey: 'onboarding.settings.edgeStyleHidden' }
]

// 初始化连线样式 - 优先从用户偏好加载，其次从localStorage，最后使用默认值
const selectedEdgeStyle = ref(
  props.userInfo?.preferences?.canvas?.edgeStyle ||
  localStorage.getItem('canvasEdgeStyle') ||
  'bezier'
)
const promptInputFixedScaleEnabled = ref(
  resolvePromptInputFixedScalePreference(props.userInfo?.preferences, false)
)

// 监听用户信息变化，更新连线样式
watch(() => props.userInfo?.preferences?.canvas?.edgeStyle, (newStyle) => {
  if (newStyle && newStyle !== selectedEdgeStyle.value) {
    selectedEdgeStyle.value = newStyle
    localStorage.setItem('canvasEdgeStyle', newStyle)
    window.dispatchEvent(new CustomEvent('canvas-edge-style-change', { detail: { style: newStyle } }))
  }
})

watch(() => props.userInfo?.preferences?.canvas?.[PROMPT_INPUT_FIXED_SCALE_KEY], (enabled) => {
  if (typeof enabled === 'boolean') {
    promptInputFixedScaleEnabled.value = enabled
  }
})

// 切换新手引导
function toggleOnboarding(event) {
  const enabled = event.target.checked
  onboardingEnabled.value = enabled
  localStorage.setItem('canvasOnboardingEnabled', enabled ? 'true' : 'false')

  // 如果打开了引导，同时重置完成状态，这样下次进入画布会显示
  if (enabled) {
    localStorage.removeItem('canvasOnboardingCompleted')
  }
}

// 切换连线样式
async function changeEdgeStyle(style) {
  selectedEdgeStyle.value = style
  localStorage.setItem('canvasEdgeStyle', style)

  // 通知画布更新连线样式
  window.dispatchEvent(new CustomEvent('canvas-edge-style-change', { detail: { style } }))

  // 保存到后端用户偏好
  try {
    const currentPreferences = props.userInfo?.preferences || {}
    const updatedPreferences = {
      ...currentPreferences,
      canvas: {
        ...(currentPreferences.canvas || {}),
        edgeStyle: style
      }
    }

    const result = await updateUserPreferences(updatedPreferences)
    if (result) {
      console.log('[UserProfilePanel] 连线样式偏好已保存到后端:', style)
      // 通知父组件更新用户信息
      emit('update')
    } else {
      console.warn('[UserProfilePanel] 保存连线样式偏好失败')
    }
  } catch (error) {
    console.error('[UserProfilePanel] 保存连线样式偏好时出错:', error)
  }
}

async function togglePromptInputFixedScale(event) {
  const enabled = event.target.checked
  promptInputFixedScaleEnabled.value = enabled

  try {
    const currentPreferences = props.userInfo?.preferences || {}
    const updatedPreferences = {
      ...currentPreferences,
      canvas: {
        ...(currentPreferences.canvas || {}),
        promptInputFixedScale: enabled
      }
    }

    const result = await updateUserPreferences(updatedPreferences)
    if (result) {
      console.log('[UserProfilePanel] 提示词输入框缩放偏好已保存到后端:', enabled)
      emit('update')
    } else {
      console.warn('[UserProfilePanel] 保存提示词输入框缩放偏好失败')
    }
  } catch (error) {
    console.error('[UserProfilePanel] 保存提示词输入框缩放偏好时出错:', error)
  }
}

// 自定义对话框
const dialog = ref({
  visible: false,
  type: 'alert', // 'alert' | 'confirm'
  title: '',
  message: '',
  confirmText: '',
  cancelText: '',
  onConfirm: null,
  onCancel: null
})

// 显示提示对话框
function showAlert(message, title) {
  const displayTitle = title || t('common.tip')
  return new Promise((resolve) => {
    dialog.value = {
      visible: true,
      type: 'alert',
      title: displayTitle,
      message,
      confirmText: t('common.confirm'),
      onConfirm: () => {
        dialog.value.visible = false
        resolve(true)
      }
    }
  })
}

// 显示确认对话框
function showConfirm(message, title) {
  const displayTitle = title || t('common.confirm')
  return new Promise((resolve) => {
    dialog.value = {
      visible: true,
      type: 'confirm',
      title: displayTitle,
      message,
      confirmText: t('common.confirm'),
      cancelText: t('common.cancel'),
      onConfirm: () => {
        dialog.value.visible = false
        resolve(true)
      },
      onCancel: () => {
        dialog.value.visible = false
        resolve(false)
      }
    }
  })
}

// 菜单列表（使用简洁的符号图标）
const menuItems = computed(() => [
  { id: 'home', icon: 'home', label: t('user.home') },
  { id: 'profile', icon: 'settings', label: t('user.accountSettings') },
  { id: 'teams', icon: 'users', get label() { return translateUi('team.teamSpace') }, badge: teamStore.pendingInvitationsCount.value > 0 ? teamStore.pendingInvitationsCount.value : null },
  { id: 'packages', icon: 'package', label: t('user.packages') },
  { id: 'points', icon: 'diamond', label: t('user.pointsManage') },
  { id: 'voucher', icon: 'ticket', label: t('user.redeemCenter') },
  ...(props.userInfo?.referral_enabled ? [{ id: 'referral', icon: 'dollar-sign', get label() { return translateUi('uiMessages.m61d68da6ae40') } }] : []),
  { id: 'invite', icon: 'gift', label: t('user.invite') },
  { id: 'help', icon: 'help', label: t('user.tutorial') }
])

// SVG 图标组件
const icons = {
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/></svg>`,
  package: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,
  diamond: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h12l4 6-10 13L2 9z"/><path d="M2 9h20"/><path d="M12 22L6 9"/><path d="M12 22l6-13"/></svg>`,
  ticket: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 9a3 3 0 013-3h14a3 3 0 013 3v0a3 3 0 01-3 3v0a3 3 0 00-3 3v0a3 3 0 01-3 3H5a3 3 0 01-3-3v-6z"/><path d="M13 6v2"/><path d="M13 12v2"/><path d="M13 16v2"/></svg>`,
  gift: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 010-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 000-5C13 2 12 7 12 7z"/></svg>`,
  help: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  credit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>`,
  link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/></svg>`,
  book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 016.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z"/></svg>`,
  brush: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9.06 11.9l8.07-8.06a2.85 2.85 0 114.03 4.03l-8.06 8.08"/><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 00-3-3.02z"/></svg>`,
  message: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>`,
  star: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  coin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v12"/><path d="M15 9.5a3 3 0 00-3-2.5c-1.7 0-3 1.1-3 2.5s1.3 2.5 3 2.5 3 1.1 3 2.5-1.3 2.5-3 2.5a3 3 0 01-3-2.5"/></svg>`,
  'dollar-sign': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>`,
  team: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>`,
  total: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>`
}

// 初始化数据
watch(() => props.visible, async (val) => {
  if (val) {
    await loadData()
    if (props.userInfo) {
      profileForm.value = {
        username: props.userInfo.username || '',
        email: props.userInfo.email || '',
        bio: props.userInfo.bio || ''
      }
      // 设置当前用户ID到 teamStore
      teamStore.setCurrentUserId(props.userInfo.id)
    }
    // 加载团队数据
    await teamStore.loadMyTeams()
    await teamStore.loadPendingInvitations()
  }
}, { immediate: true })

// 点击外部关闭空间下拉
watch(() => showSpaceDropdown.value, (val) => {
  if (val) {
    const closeDropdown = (e) => {
      if (!e.target.closest('.space-switcher-section')) {
        showSpaceDropdown.value = false
        document.removeEventListener('click', closeDropdown)
      }
    }
    setTimeout(() => document.addEventListener('click', closeDropdown), 0)
  }
})

// 切换到返利中心时加载数据
watch(activeMenu, (val) => {
  if (val === 'referral') loadReferralData()
})

async function loadLedger() {
  if (!token) return
  const requestId = ++ledgerRequestId
  ledgerLoading.value = true
  ledgerError.value = ''
  ledger.value = []
  try {
    const headers = { ...getTenantHeaders(), Authorization: `Bearer ${token}` }
    const ledgerRes = await fetch(getApiUrl(`/api/user/points?page=${ledgerPage.value}&pageSize=${ledgerPageSize.value}`), { headers })
    if (!ledgerRes.ok) throw new Error('ledger_load_failed')
    if (requestId === ledgerRequestId) {
      const data = await ledgerRes.json()
      if (requestId !== ledgerRequestId) return
      ledger.value = Array.isArray(data) ? data : (data.records || data.ledger || [])
      ledgerTotal.value = Number(data.total || ledger.value.length || 0)
      ledgerPage.value = Number(data.page || ledgerPage.value || 1)
      ledgerPageSize.value = Number(data.pageSize || ledgerPageSize.value || 20)
      ledgerTotalPages.value = Math.max(1, Number(data.totalPages || Math.ceil(ledgerTotal.value / ledgerPageSize.value) || 1))
    }
  } catch {
    if (requestId === ledgerRequestId) ledgerError.value = translateUi('uiMessages.m71dbdc119edd')
  } finally {
    if (requestId === ledgerRequestId) ledgerLoading.value = false
  }
}

function changeLedgerPageSize(event) {
  if (ledgerLoading.value) return
  const size = Number(event.target.value)
  ledgerPageSize.value = ledgerPageSizeOptions.includes(size) ? size : 20
  ledgerPage.value = 1
  loadLedger()
}

function goLedgerPage(page) {
  if (ledgerLoading.value || !Number.isFinite(page)) return
  const nextPage = Math.min(Math.max(1, page), ledgerTotalPages.value)
  if (nextPage === ledgerPage.value) return
  ledgerPage.value = nextPage
  loadLedger()
}

// 加载数据
async function loadData() {
  if (!token) return
  loading.value = true

  try {
    const headers = { ...getTenantHeaders(), Authorization: `Bearer ${token}` }

    const [packagesRes, inviteRes, checkinRes, activePackageRes, settingsRes, pointsConfigRes] = await Promise.all([
      fetch(getApiUrl('/api/packages'), { headers }),
      fetch(getApiUrl('/api/user/invite-code'), { headers }),
      fetch(getApiUrl('/api/user/checkin-status'), { headers }),
      fetch(getApiUrl('/api/user/package'), { headers }),
      fetch(getApiUrl('/api/settings/app'), { headers }), // 🔧 加载租户配置
      fetch(getApiUrl('/api/points-config'), { headers: getTenantHeaders() }) // 🔧 加载积分配置（包含汇率）
    ])

    await loadLedger()
    if (packagesRes.ok) {
      const data = await packagesRes.json()
      packages.value = data.packages || []
    }
    if (inviteRes.ok) {
      const data = await inviteRes.json()
      invite.value = data
      console.log('[UserProfilePanel] 邀请数据:', data)
    }
    if (checkinRes.ok) {
      const data = await checkinRes.json()
      checkinStatus.value = { ...checkinStatus.value, ...data }
    }
    if (activePackageRes.ok) {
      const data = await activePackageRes.json()
      activePackage.value = data.package || null
    }
    if (settingsRes.ok) {
      const data = await settingsRes.json()
      appSettings.value = data.settings || data || {}
      console.log('[UserProfilePanel] 租户配置:', appSettings.value)
    }
    // 🔧 加载积分配置（包含余额兑换汇率）
    if (pointsConfigRes.ok) {
      const configData = await pointsConfigRes.json()
      if (configData.exchange_rate_points_per_currency) {
        exchangeRate.value = Number(configData.exchange_rate_points_per_currency)
        console.log('[UserProfilePanel] 余额兑换汇率:', exchangeRate.value)
      }
    }
  } catch (e) {
    console.error('加载数据失败:', e)
  } finally {
    loading.value = false
  }
}

// 关闭面板
function closePanel() {
  emit('close')
}

// ==================== 空间切换相关方法 ====================

// 选择空间
async function selectSpace(type, teamId = null) {
  showSpaceDropdown.value = false
  const currentSpaceType = teamStore.globalSpaceType.value
  const currentTeamId = teamStore.globalTeamId.value
  const isSameSpace = type === 'personal'
    ? currentSpaceType === 'personal'
    : currentSpaceType === 'team' && String(currentTeamId) === String(teamId)
  if (isSameSpace) return

  canvasStore.closeAllTabs()

  if (type === 'personal') {
    teamStore.switchToPersonalSpace()
  } else if (type === 'team' && teamId) {
    await teamStore.switchToTeam(teamId)
  }
}

// 获取角色标签
function getRoleLabel(role) {
  const labels = {
    owner: translateUi('uiMessages.m43a7f4b4c5c8'),
    admin: translateUi('user.roleAdmin'),
    member: translateUi('uiMessages.m6e6d6ddbb7c1')
  }
  return labels[role] || role
}

// 打开创建团队弹窗
function openCreateTeamModal() {
  showSpaceDropdown.value = false
  createTeamForm.value = { name: '', description: '' }
  createTeamError.value = ''
  showCreateTeamModal.value = true
}

// 创建团队
async function handleCreateTeam() {
  if (!createTeamForm.value.name.trim()) {
    createTeamError.value = translateUi('uiMessages.maf483fe71075')
    return
  }
  
  createTeamLoading.value = true
  createTeamError.value = ''
  
  try {
    const result = await teamStore.createTeam(
      createTeamForm.value.name.trim(),
      createTeamForm.value.description.trim()
    )
    
    if (result.success) {
      showCreateTeamModal.value = false
      // 自动切换到新创建的团队
      await teamStore.switchToTeam(result.team.id)
    } else {
      createTeamError.value = result.message || translateUi('uiMessages.m7e6a71efbf63')
    }
  } catch (error) {
    console.error('[Team] 创建团队失败:', error)
    createTeamError.value = translateUi('uiMessages.m2bd59cb742b0')
  } finally {
    createTeamLoading.value = false
  }
}

// 打开重命名团队弹窗
function openRenameTeamModal(team) {
  renamingTeam.value = team
  renameTeamForm.value.name = team.name
  renameTeamError.value = ''
  showRenameTeamModal.value = true
}

// 重命名团队
async function handleRenameTeam() {
  const newName = renameTeamForm.value.name.trim()
  if (!newName) {
    renameTeamError.value = translateUi('uiMessages.maf483fe71075')
    return
  }
  if (newName === renamingTeam.value.name) {
    showRenameTeamModal.value = false
    return
  }

  renameTeamLoading.value = true
  renameTeamError.value = ''

  try {
    const result = await teamStore.updateTeam(renamingTeam.value.id, { name: newName })
    if (result.success) {
      showRenameTeamModal.value = false
      showAlert(translateUi('uiMessages.m0daa9632d689'), translateUi('common.success'))
    } else {
      renameTeamError.value = result.message || translateUi('uiMessages.me367f53aeadf')
    }
  } catch (error) {
    console.error('[Team] 重命名团队失败:', error)
    renameTeamError.value = translateUi('uiMessages.m007628b7091c')
  } finally {
    renameTeamLoading.value = false
  }
}

// 接受邀请
async function handleAcceptInvitation(inviteId) {
  const result = await teamStore.acceptInvitation(inviteId)
  if (result.success) {
    showAlert(translateUi('uiMessages.mad5d41a026f8'), translateUi('common.success'))
  } else {
    showAlert(result.message || translateUi('uiMessages.m58dffd23e0fa'), translateUi('common.error'))
  }
}

// 拒绝邀请
async function handleRejectInvitation(inviteId) {
  const result = await teamStore.rejectInvitation(inviteId)
  if (!result.success) {
    showAlert(result.message || translateUi('auth.operationFailed'), translateUi('common.error'))
  }
}

// 打开邀请成员弹窗
function openInviteMemberModal(team) {
  editingTeam.value = team
  inviteMemberForm.value = { query: '', selectedUser: null, role: 'member', message: '' }
  inviteSearchResults.value = []
  showInviteMemberModal.value = true
}

// 搜索用户
let searchTimeout = null
async function handleSearchUsers(query) {
  if (searchTimeout) clearTimeout(searchTimeout)
  
  // 输入5个字符以上才触发搜索推荐
  if (!query || query.trim().length < 5) {
    inviteSearchResults.value = []
    return
  }
  
  // 防抖300ms后触发搜索
  searchTimeout = setTimeout(async () => {
    inviteSearchLoading.value = true
    const result = await teamStore.searchUsers(query.trim(), editingTeam.value?.id)
    inviteSearchResults.value = result.users || []
    inviteSearchLoading.value = false
  }, 300)
}

// 选择要邀请的用户
function selectUserToInvite(user) {
  inviteMemberForm.value.selectedUser = user
  inviteMemberForm.value.query = user.username
  inviteSearchResults.value = []
}

// 验证邮箱格式
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

// 检查是否可以发送邀请（选中了用户 或 输入了有效邮箱）
function canSendInvite() {
  if (inviteMemberForm.value.selectedUser) return true
  const query = inviteMemberForm.value.query?.trim()
  return query && isValidEmail(query)
}

// 发送邀请
async function handleInviteMember() {
  const selectedUser = inviteMemberForm.value.selectedUser
  const inputEmail = inviteMemberForm.value.query?.trim()
  
  // 如果选中了用户，使用用户ID邀请
  // 否则检查是否输入了有效邮箱
  if (!selectedUser && !isValidEmail(inputEmail)) {
    showAlert(translateUi('uiMessages.m273391ac5d5c'), translateUi('common.info'))
    return
  }
  
  inviteLoading.value = true
  try {
    const result = await teamStore.inviteMember(
      editingTeam.value.id,
      selectedUser?.id || null,  // 用户ID（可选）
      inviteMemberForm.value.role,
      inviteMemberForm.value.message,
      selectedUser ? null : inputEmail  // 邮箱（当没有选中用户时使用）
    )
    
    if (result.success) {
      if (result.autoAccepted) {
        showAlert(translateUi('uiMessages.mdc2449c379fd'), translateUi('common.success'))
      } else {
        showAlert(translateUi('uiMessages.ma28e27c440ef'), translateUi('common.success'))
      }
      showInviteMemberModal.value = false
    } else {
      showAlert(result.message || translateUi('uiMessages.m2135c2ace997'), translateUi('common.error'))
    }
  } finally {
    inviteLoading.value = false
  }
}

// 打开成员管理弹窗
async function openMemberManageModal(team) {
  memberManageTeam.value = team
  memberManageLoading.value = true
  showMemberManageModal.value = true
  await teamStore.loadTeamMembers(team.id)
  memberManageLoading.value = false
}

// 移除成员
async function handleRemoveMember(team, userId) {
  const confirmed = await showConfirm(translateUi('uiMessages.mfdb4049b7afe'))
  if (!confirmed) return
  
  const result = await teamStore.removeMember(team.id, userId)
  if (result.success) {
    showAlert(translateUi('uiMessages.mf05a0776b50c'), translateUi('common.success'))
  } else {
    showAlert(result.message || translateUi('uiMessages.m4757fc1d4709'), translateUi('common.error'))
  }
}

// 修改成员角色
async function handleChangeMemberRole(team, userId, newRole) {
  const result = await teamStore.changeMemberRole(team.id, userId, newRole)
  if (result.success) {
    showAlert(translateUi('uiMessages.m4a7f6eefb5ad'), translateUi('common.success'))
  } else {
    showAlert(result.message || translateUi('uiMessages.m11252da5caa9'), translateUi('common.error'))
  }
}

// 退出团队
async function handleLeaveTeam(team) {
  const confirmed = await showConfirm(translateUi('uiMessages.m39a537f7b999', { value1: (team.name) }))
  if (!confirmed) return
  
  const result = await teamStore.leaveTeam(team.id)
  if (result.success) {
    showAlert(translateUi('uiMessages.m267c3433284e'), translateUi('common.success'))
  } else {
    showAlert(result.message || translateUi('uiMessages.m817762ad1f41'), translateUi('common.error'))
  }
}

// 解散团队
async function handleDissolveTeam(team) {
  const confirmed = await showConfirm(translateUi('uiMessages.mce134ae0ed4a', { value1: (team.name) }))
  if (!confirmed) return
  
  const result = await teamStore.dissolveTeam(team.id)
  if (result.success) {
    showAlert(translateUi('uiMessages.m9078f6d17628'), translateUi('common.success'))
  } else {
    showAlert(result.message || translateUi('uiMessages.mfad5442a4a5a'), translateUi('common.error'))
  }
}

// 转让所有权
async function handleTransferOwnership(team, newOwnerId) {
  const confirmed = await showConfirm(translateUi('uiMessages.m93c06d15be57'))
  if (!confirmed) return
  
  const result = await teamStore.transferOwnership(team.id, newOwnerId)
  if (result.success) {
    showAlert(translateUi('uiMessages.mc543de74b002'), translateUi('common.success'))
    showTransferOwnershipModal.value = false
  } else {
    showAlert(result.message || translateUi('uiMessages.m078a1a9b0281'), translateUi('common.error'))
  }
}

// 签到
async function performCheckin() {
  if (!isCheckinEnabled.value) return
  if (checkinStatus.value.hasCheckedInToday) return
  
  try {
    const headers = { ...getTenantHeaders(), Authorization: `Bearer ${token}` }
    const res = await fetch(getApiUrl('/api/user/checkin'), { method: 'POST', headers })
    if (res.ok) {
      const data = await res.json()
      checkinStatus.value.hasCheckedInToday = true
      invalidateMeCache()
      emit('update')
      if (data.already_checked_in) return
      checkinStatus.value.consecutiveDays = data.consecutiveDays
      showAlert(data.reward > 0 ? t('user.checkinSuccessMsg', { points: data.reward }) : t('user.checkedIn'), `🎉 ${t('user.checkinSuccess')}`)
    }
  } catch (e) {
    showAlert(t('user.checkinFailed'))
  }
}

// 兑换券
async function redeemVoucher() {
  if (!voucherCode.value.trim()) {
    voucherError.value = t('voucher.enterCode')
    return
  }
  
  voucherLoading.value = true
  voucherError.value = ''
  voucherSuccess.value = ''
  
  try {
    const result = await redeemVoucherApi(voucherCode.value.trim())
    
    // 获取兑换券的面值余额
    const voucherBalance = result.balance || 0
    
    console.log('[Canvas/redeemVoucher] 兑换成功，兑换券面值余额:', voucherBalance, '分 (' + formatMoney(voucherBalance) + ')')
    
    // 如果兑换券有余额，尝试自动购买套餐
    if (voucherBalance > 0) {
      console.log('[Canvas/redeemVoucher] 开始自动购买套餐流程...')
      const autoPurchaseResult = await tryAutoPurchasePackage(voucherBalance)
      
      if (autoPurchaseResult.success) {
        // 自动购买成功
        let actionText = translateUi('uiMessages.m70c8e4b8b88f')
        let detailText = ''
        if (autoPurchaseResult.isRenewal) {
          actionText = translateUi('uiMessages.m49b07b6addbb')
          detailText = translateUi('uiMessages.m8a589c13aebe', { value1: (autoPurchaseResult.durationDays), value2: (formatPoints(autoPurchaseResult.points)) })
        } else if (autoPurchaseResult.isUpgrade) {
          actionText = translateUi('uiMessages.maf38b7044aa6')
          detailText = translateUi('uiMessages.m9cf21a388339', { value1: (formatPoints(autoPurchaseResult.points)), value2: (autoPurchaseResult.concurrentLimit), value3: (autoPurchaseResult.durationDays) })
        } else {
          detailText = translateUi('uiMessages.m9cf21a388339', { value1: (formatPoints(autoPurchaseResult.points)), value2: (autoPurchaseResult.concurrentLimit), value3: (autoPurchaseResult.durationDays) })
        }
        voucherSuccess.value = translateUi('uiMessages.m79f806059512', { value1: (formatMoney(voucherBalance)), value2: (actionText), value3: (autoPurchaseResult.packageName), value4: (detailText), value5: (formatMoney(autoPurchaseResult.remainingBalance)) })
      } else if (autoPurchaseResult.reason === 'no_package') {
        voucherSuccess.value = translateUi('uiMessages.mfe5a41b441af', { value1: (formatMoney(voucherBalance)), value2: (autoPurchaseResult.message) })
      } else if (autoPurchaseResult.reason === 'purchase_failed') {
        voucherSuccess.value = translateUi('uiMessages.m3bb4e9dbd126', { value1: (formatMoney(voucherBalance)), value2: (autoPurchaseResult.message) })
      } else {
        voucherSuccess.value = result.message || t('voucher.redeemSuccess')
      }
    } else if (result.points > 0) {
      voucherSuccess.value = translateUi('uiMessages.m9af7b466b352', { value1: (formatPoints(result.points)) })
    } else {
      voucherSuccess.value = result.message || t('voucher.redeemSuccess')
    }
    
    voucherCode.value = ''
    emit('update')
    // 延长显示时间让用户看到详情
    setTimeout(() => { voucherSuccess.value = '' }, 8000)
  } catch (e) {
    voucherError.value = e.message || t('voucher.redeemFailed')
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
    
    console.log('[Canvas/tryAutoPurchasePackage] 兑换券面值:', voucherBalance, '分')
    
    // 获取套餐列表
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    const pkgRes = await fetch(getApiUrl('/api/packages'), { headers })
    if (!pkgRes.ok) {
      return { success: false, reason: 'fetch_failed', message: translateUi('uiMessages.m570ee0e20eed') }
    }
    const pkgData = await pkgRes.json()
    const pkgList = pkgData.packages || []
    
    if (pkgList.length === 0) {
      return { success: false, reason: 'no_package', message: translateUi('packages.noPackages') }
    }
    
    // 获取当前用户套餐
    const activeRes = await fetch(getApiUrl('/api/user/package'), { headers })
    let currentPackage = null
    if (activeRes.ok) {
      const activeData = await activeRes.json()
      currentPackage = activeData.package
    }
    
    // 套餐等级定义
    const packageOrder = { daily: 1, weekly: 2, monthly: 3, quarterly: 4, yearly: 5 }
    const currentOrder = currentPackage ? (packageOrder[currentPackage.package_type] || 0) : 0
    
    // 找到兑换券面值范围内可以购买的套餐（同级续费或升级，不能降级）
    const affordablePackages = pkgList.filter(pkg => {
      if (pkg.price > voucherBalance) return false
      const newOrder = packageOrder[pkg.type] || 0
      if (currentPackage && newOrder < currentOrder) return false
      return true
    })
    
    if (affordablePackages.length === 0) {
      const minPrice = pkgList.reduce((min, p) => (!min || p.price < min.price) ? p : min, null)?.price || 0
      let hint = translateUi('uiMessages.mf61291b2b2f3')
      if (minPrice > 0 && voucherBalance < minPrice) {
        hint = translateUi('uiMessages.ma10a7f33c2f1', { value1: (formatMoney(minPrice)), value2: (formatMoney(voucherBalance)) })
      }
      return { success: false, reason: 'no_package', message: hint }
    }
    
    // 按套餐等级排序，选择最大的
    affordablePackages.sort((a, b) => (packageOrder[b.type] || 0) - (packageOrder[a.type] || 0))
    
    const selectedPackage = affordablePackages[0]
    const selectedOrder = packageOrder[selectedPackage.type] || 0
    const isRenewal = currentPackage && selectedOrder === currentOrder
    const isUpgrade = currentPackage && selectedOrder > currentOrder
    
    console.log(`[Canvas/tryAutoPurchasePackage] 选择套餐: "${selectedPackage.name}" (${isRenewal ? '续费' : isUpgrade ? '升级' : '新购'})`)
    
    // 购买套餐
    const purchaseRes = await fetch(getApiUrl('/api/packages/purchase'), {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ package_id: selectedPackage.id })
    })
    
    const purchaseData = await purchaseRes.json()
    
    if (purchaseRes.ok && !purchaseData.pay_url) {
      // 购买成功，获取最新余额
      const userRes = await fetch(getApiUrl('/api/user/me'), { headers })
      let remainingBalance = 0
      if (userRes.ok) {
        const userData = await userRes.json()
        remainingBalance = userData.balance || 0
      }
      
      return {
        success: true,
        packageName: selectedPackage.name,
        points: selectedPackage.points,
        isRenewal,
        isUpgrade,
        concurrentLimit: selectedPackage.concurrent_limit,
        durationDays: selectedPackage.duration_days,
        remainingBalance
      }
    } else {
      return { success: false, reason: 'purchase_failed', message: purchaseData.message || translateUi('uiMessages.m0f18b9ba38bf') }
    }
  } catch (e) {
    console.error('[Canvas/tryAutoPurchasePackage] 异常:', e)
    return { success: false, reason: 'error', message: e.message || translateUi('uiMessages.m88c035ff99b6') }
  }
}

// 保存资料
async function saveProfile() {
  saveLoading.value = true
  try {
    const headers = { 
      ...getTenantHeaders(), 
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl('/api/user/profile'), {
      method: 'PUT',
      headers,
      body: JSON.stringify(profileForm.value)
    })
    if (res.ok) {
      invalidateMeCache()
      emit('update')
      showAlert(t('user.profileSaved'), `✓ ${t('common.success')}`)
    } else {
      showAlert(t('user.saveFailed'))
    }
  } catch (e) {
    showAlert(t('user.saveFailed'))
  } finally {
    saveLoading.value = false
  }
}

// 修改密码
async function changePassword() {
  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    showAlert(t('user.passwordMismatch'))
    return
  }
  if (passwordForm.value.newPassword.length < 6) {
    showAlert(t('user.passwordMinLength'))
    return
  }
  
  saveLoading.value = true
  try {
    const headers = { 
      ...getTenantHeaders(), 
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl('/api/user/change-password'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        oldPassword: passwordForm.value.oldPassword,
        newPassword: passwordForm.value.newPassword
      })
    })
    if (res.ok) {
      showAlert(t('user.passwordChanged'), `✓ ${t('common.success')}`)
      passwordForm.value = { oldPassword: '', newPassword: '', confirmPassword: '' }
    } else {
      const data = await res.json()
      showAlert(data.error || t('user.passwordChangeFailed'))
    }
  } catch (e) {
    showAlert(t('user.passwordChangeFailed'))
  } finally {
    saveLoading.value = false
  }
}

// 套餐等级映射（用于没有level字段时的回退）
const packageOrder = { daily: 1, weekly: 2, monthly: 3, quarterly: 4, yearly: 5, supmonthly: 4, quarter: 5, year: 6 }

// 根据套餐类型获取等级（优先使用 packages 中的 level 字段）
function getPackageLevel(type) {
  const pkg = packages.value.find(p => p.type === type)
  if (pkg && typeof pkg.level === 'number') {
    return pkg.level
  }
  return packageOrder[type] || 0
}

// 获取当前用户套餐的等级
function getCurrentPackageLevel() {
  if (!activePackage.value) return 0
  // 优先使用 user_packages 中存储的 package_level
  if (typeof activePackage.value.package_level === 'number' && activePackage.value.package_level > 0) {
    return activePackage.value.package_level
  }
  // 回退到根据类型查找
  return getPackageLevel(activePackage.value.package_type)
}

// 判断是否为降级（降级不允许购买）
function isDowngrade(type) {
  if (!activePackage.value) {
    return false
  }
  const currentLevel = getCurrentPackageLevel()
  const newLevel = getPackageLevel(type)
  return newLevel < currentLevel
}

// 判断是否为当前套餐（续费）
function isCurrentPackage(type) {
  return activePackage.value && activePackage.value.package_type === type
}

// 套餐悬浮处理
function handlePackageMouseEnter(pkg, event) {
  hoveredPackage.value = pkg
  // 计算提示框位置（相对于套餐卡片）
  const rect = event.currentTarget.getBoundingClientRect()
  packageTooltipPosition.value = {
    x: rect.right + 10,
    y: rect.top
  }
}

function handlePackageMouseLeave() {
  hoveredPackage.value = null
}

// 计算购买信息
const purchaseInfo = computed(() => {
  if (!selectedPackage.value || !props.userInfo) return null
  
  const pkg = selectedPackage.value
  const balance = props.userInfo.balance || 0
  
  const isCurrent = isCurrentPackage(pkg.type)
  const action = isCurrent ? translateUi('packages.renew') : translateUi('pointsType.purchase')
  
  // 套餐价格
  let finalPrice = pkg.price
  
  // 应用优惠券
  const priceAfterCoupon = finalPrice - purchaseCouponDiscount.value
  
  // 计算余额使用
  const balanceUsed = Math.min(balance, priceAfterCoupon)
  
  // 计算需要在线支付的金额
  const needPay = priceAfterCoupon - balanceUsed
  
  return {
    action,
    isCurrent,
    totalAmount: finalPrice,
    couponDiscount: purchaseCouponDiscount.value,
    priceAfterCoupon,
    balance,
    balanceUsed,
    needPay: Math.max(0, needPay),
    canPayWithBalance: balance >= priceAfterCoupon,
    needOnlinePayment: needPay > 0
  }
})

// 打开套餐购买面板
async function purchasePackage(pkg) {
  // 检查是否为降级购买
  if (isDowngrade(pkg.type)) {
    showAlert(translateUi('uiMessages.mda1212901d07'))
    return
  }
  
  // 打开购买面板
  selectedPackage.value = pkg
  showPurchasePanel.value = true
  purchaseError.value = ''
  purchaseCouponCode.value = ''
  appliedPurchaseCoupon.value = null
  purchaseCouponDiscount.value = 0
  purchaseCouponError.value = ''
  

}

// 关闭购买面板
function closePurchasePanel() {
  showPurchasePanel.value = false
  selectedPackage.value = null
}

// 应用优惠券
async function applyPurchaseCoupon() {
  if (!purchaseCouponCode.value || !purchaseCouponCode.value.trim()) {
    purchaseCouponError.value = translateUi('user.enterCouponCode')
    return
  }
  
  try {
    const headers = {
      ...getTenantHeaders(),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    
    const res = await fetch(getApiUrl('/api/user/coupons/validate'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        code: purchaseCouponCode.value.trim().toUpperCase(),
        amount: selectedPackage.value?.price
      })
    })
    
    const data = await res.json()
    
    if (!res.ok) {
      purchaseCouponError.value = data.message || translateUi('user.couponValidateFailed')
      return
    }
    
    appliedPurchaseCoupon.value = data.coupon
    purchaseCouponDiscount.value = data.discount_amount
    purchaseCouponError.value = ''
    
  } catch (e) {
    console.error('[applyPurchaseCoupon] error:', e)
    purchaseCouponError.value = translateUi('user.couponValidateFailed')
  }
}

// 移除优惠券
function removePurchaseCoupon() {
  purchaseCouponCode.value = ''
  appliedPurchaseCoupon.value = null
  purchaseCouponDiscount.value = 0
  purchaseCouponError.value = ''
}

// 确认购买
async function confirmPurchase() {
  if (!selectedPackage.value || purchaseLoading.value) return
  const input = { kind: 'package', package_id: selectedPackage.value.id,
    ...(appliedPurchaseCoupon.value ? { coupon_code: purchaseCouponCode.value.trim() } : {}) }
  const title = selectedPackage.value.name || translateUi('pointsType.package_purchase')
  closePurchasePanel()
  const result = await openCheckout(input, title)
  if (result) { await loadData(); emit('update') }
}

// 打开充值面板
async function openRechargePanel() {
  showRechargePanel.value = true
  rechargeAmount.value = 0
  rechargeCustomAmount.value = ''
  rechargeError.value = ''
  selectedRechargeCard.value = null
  rechargeCards.value = []
  try {
    const data = await apiRequest('/api/recharge-cards')
    if (!Array.isArray(data?.recharge_cards)) throw new Error('invalid_recharge_cards')
    rechargeCards.value = data.recharge_cards
  } catch (e) {
    rechargeError.value = translateUi('uiMessages.mc54d2d8aaf79') + (e.status ? ` (${e.status})` : '')
  }
}

// 选择充值卡片
function selectRechargeCard(card) {
  selectedRechargeCard.value = card
  rechargeAmount.value = card.amount
  rechargeCustomAmount.value = ''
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

// 充值
async function submitRecharge() {
  const amount = getFinalRechargeAmount()
  if (amount < rechargeLimits.value.minAmount * 100 || amount > rechargeLimits.value.maxAmount * 100) {
    rechargeError.value = translateUi('uiMessages.m726e1c06b4a0', { value1: (rechargeLimits.value.minAmount), value2: (rechargeLimits.value.maxAmount), value3: (currencyUnitLabel.value) })
    return
  }
  const input = { kind: 'recharge', amount, ...(selectedRechargeCard.value ? { recharge_card_id: selectedRechargeCard.value.id } : {}) }
  showRechargePanel.value = false
  const result = await openCheckout(input, '账户充值')
  if (result) { await loadData(); emit('update') }
}

// 余额划转
async function submitTransfer() {
  const yuan = parseFloat(transferAmount.value)
  if (!yuan || yuan <= 0) {
    showAlert(t('user.enterTransferAmount', { unit: currencyUnitLabel.value, symbol: currencySymbol.value }))
    return
  }
  
  if (yuan < 1) {
    showAlert(t('user.minTransferAmount', { unit: currencyUnitLabel.value, symbol: currencySymbol.value }))
    return
  }
  
  const amountInCents = Math.floor(yuan * 100) // 转换为分
  const points = Math.floor(yuan * exchangeRate.value)
  
  // 检查余额是否足够
  if (props.userInfo?.balance < amountInCents) {
    showAlert(t('user.insufficientBalanceTransfer', { balance: ((props.userInfo?.balance || 0) / 100).toFixed(2), symbol: currencySymbol.value }))
    return
  }
  
  const confirmed = await showConfirm(
    t('user.transferConfirmMsg', { amount: yuan.toFixed(2), points: formatPoints(points), symbol: currencySymbol.value }), 
    t('user.transferConfirm')
  )
  if (!confirmed) return
  
  transferLoading.value = true
  try {
    const headers = { 
      ...getTenantHeaders(), 
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    }
    const res = await fetch(getApiUrl('/api/user/balance-to-points'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ amount: amountInCents })
    })
    const data = await res.json()
    if (res.ok) {
      showAlert(data.message || t('user.transferSuccessMsg', { points: formatPoints(data.points || points) }), `🎉 ${t('user.transferSuccess')}`)
      transferAmount.value = ''
      ledgerPage.value = 1
      await loadLedger()
      emit('update')
    } else {
      showAlert(data.message || data.error || t('user.transferFailed'))
    }
  } catch (e) {
    showAlert(t('user.transferFailed'))
  } finally {
    transferLoading.value = false
  }
}

// 复制邀请码
function copyInviteCode() {
  if (invite.value.invite_code) {
    navigator.clipboard.writeText(invite.value.invite_code)
    showAlert(t('user.inviteCodeCopied'), `✓ ${t('common.copySuccess')}`)
  }
}

// 复制邀请链接
function copyInviteLink() {
  const link = `${window.location.origin}/?invite=${invite.value.invite_code}`
  navigator.clipboard.writeText(link)
  showAlert(t('user.inviteLinkCopied'), `✓ ${t('common.copySuccess')}`)
}

// ===== 返利中心 =====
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
  if (!amt || amt <= 0) { showAlert(translateUi('uiMessages.maaf9196c9b53'), translateUi('common.info')); return }
  if (!referralAlipayName.value.trim()) { showAlert(translateUi('uiMessages.mf8c543d10668'), translateUi('common.info')); return }
  if (!referralAlipayAccount.value.trim()) { showAlert(translateUi('uiMessages.m9c42b89e096d'), translateUi('common.info')); return }
  const amtFen = Math.round(amt * 100)
  const confirmed = await showConfirm(translateUi('uiMessages.m118bed5879a9', { value1: (currencySymbol.value), value2: (amt.toFixed(2)), value3: (referralAlipayAccount.value) }), translateUi('uiMessages.mdf4bac5562fd'))
  if (!confirmed) return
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
    showAlert(translateUi('uiMessages.m331550be5683'), translateUi('common.success'))
    referralActionAmount.value = ''
    referralAlipayName.value = ''
    referralAlipayAccount.value = ''
    loadReferralData()
  } catch (e) {
    showAlert(e.message, translateUi('common.error'))
  } finally {
    referralSubmitting.value = false
  }
}

async function doReferralTransfer() {
  const amt = Number(referralActionAmount.value)
  if (!amt || amt <= 0) { showAlert(translateUi('uiMessages.maaf9196c9b53'), translateUi('common.info')); return }
  const amtFen = Math.round(amt * 100)
  const confirmed = await showConfirm(translateUi('uiMessages.m64f6ebdc6e36', { value1: (currencySymbol.value), value2: (amt.toFixed(2)) }), translateUi('user.confirmTransfer'))
  if (!confirmed) return
  referralSubmitting.value = true
  try {
    const headers = { ...getTenantHeaders(), 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' }
    const res = await fetch(getApiUrl('/api/user/referral/transfer'), { method: 'POST', headers, body: JSON.stringify({ amount: amtFen }) })
    const data = await res.json()
    if (!res.ok) throw new Error(data.message || translateUi('uiMessages.m035abb665e84'))
    showAlert(translateUi('uiMessages.m04b75ad2999a'), translateUi('common.success'))
    referralActionAmount.value = ''
    loadReferralData()
    emit('update')
  } catch (e) {
    showAlert(e.message, translateUi('common.error'))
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

// 退出登录
async function logout() {
  const confirmed = await showConfirm(t('user.logoutConfirmMsg'), t('user.logoutConfirm'))
  if (confirmed) {
    clearAuthSession()
    localStorage.removeItem('userMode')
    router.push('/')
  }
}

// 跳转到帮助
function goToHelp() {
  // 可以打开帮助弹窗或跳转
  window.open('/help', '_blank')
}

// 打开帮助链接
function openHelpLink(linkType) {
  const helpLinks = appSettings.value.help_links || {}
  
  // 特殊处理联系客服：如果有二维码图片，显示二维码弹窗
  if (linkType === 'contact_support') {
    const qrImage = helpLinks.contact_support_qr
    if (qrImage) {
      supportQrImage.value = qrImage
      showSupportQrModal.value = true
      return
    }
  }
  
  const url = helpLinks[linkType]
  if (url) {
    window.open(url, '_blank')
  } else {
    console.warn(`[UserProfilePanel] 帮助链接未配置: ${linkType}`)
  }
}

// 关闭客服二维码弹窗
function closeSupportQrModal() {
  showSupportQrModal.value = false
  supportQrImage.value = ''
}

// 格式化时间
function formatTime(ts) {
  return new Date(ts).toLocaleString(uiLanguage.value)
}

// 格式化过期时间
function formatExpireTime(ts) {
  if (!ts) return ''
  const days = Math.ceil((ts - Date.now()) / 86400000)
  return days > 0 ? t('user.expiresInDays', { days }) : t('user.expired')
}

// 获取积分图标类型
function getLedgerIconType(type) {
  const iconMap = { 
    register: 'gift', 
    checkin: 'calendar', 
    invite: 'gift', 
    generate: 'brush', 
    recharge: 'credit', 
    package: 'package' 
  }
  return iconMap[type] || 'coin'
}

// 获取积分类型文字
function getLedgerTypeText(type) {
  return getPointsLedgerTypeText(type, t)
}

const ledgerDisplayItems = computed(() => (Array.isArray(ledger.value) ? ledger.value : []))
</script>

<template>
  <Teleport to="body">
    <Transition name="panel">
      <div v-if="visible" class="profile-panel-overlay" :class="{ 'is-expanded': isProfileExpanded }" :inert="showLedgerDetails || undefined" @click.self="closePanel">
        <div 
          class="profile-panel"
          :class="{ 'is-expanded': isProfileExpanded }"
          :style="isProfileExpanded ? {} : { left: `${position.x}px`, top: `${position.y}px` }"
          :role="isProfileExpanded ? 'dialog' : undefined"
          :aria-label="isProfileExpanded ? translateUi('nav.user') : undefined"
          @keydown.esc.stop="isProfileExpanded ? isProfileExpanded = false : closePanel()"
        >
          <!-- 用户信息头部 -->
          <div class="panel-header">
            <div class="user-avatar">
              {{ userInfo?.username?.charAt(0)?.toUpperCase() || 'U' }}
            </div>
            <div class="user-info">
              <h3 class="user-name">{{ userInfo?.username || t('common.user') }}</h3>
              <p class="user-email">{{ userInfo?.email || t('user.noEmail') }}</p>
            </div>
            <button
              type="button"
              class="profile-expand-btn"
              :aria-label="isProfileExpanded ? translateUi('uiMessages.m0adfb5c2925d') : translateUi('uiMessages.mf1f121c3cf64')"
              :title="isProfileExpanded ? translateUi('uiMessages.m0adfb5c2925d') : translateUi('uiMessages.mf1f121c3cf64')"
              :aria-expanded="isProfileExpanded"
              @click="isProfileExpanded = !isProfileExpanded"
            >
              <Minimize2 v-if="isProfileExpanded" :size="16" aria-hidden="true" />
              <Maximize2 v-else :size="16" aria-hidden="true" />
            </button>
            <button type="button" class="close-btn" :aria-label="translateUi('uiMessages.m1314e315e4cc')" :title="translateUi('uiMessages.m1314e315e4cc')" @click="closePanel">
              <ChevronLeft :size="18" aria-hidden="true" />
            </button>
          </div>
          
          <!-- 空间切换器 -->
          <div class="space-switcher-section">
            <div class="current-space" @click="showSpaceDropdown = !showSpaceDropdown">
              <component :is="teamStore.globalSpaceType.value === 'personal' ? UserRound : UsersRound" class="space-icon" aria-hidden="true" />
              <span class="space-name">{{ teamStore.currentSpaceLabel.value }}</span>
              <span class="dropdown-arrow">▼</span>
            </div>
            <div v-if="showSpaceDropdown" class="space-dropdown" @click.stop>
              <div 
                class="space-option"
                :class="{ active: teamStore.globalSpaceType.value === 'personal' }"
                @click="selectSpace('personal')"
              >
                <UserRound class="space-icon" aria-hidden="true" />
                <span>{{ t('team.personalSpace') }}</span>
                <span v-if="teamStore.globalSpaceType.value === 'personal'" class="check-mark">✓</span>
              </div>
              <div class="space-divider" v-if="teamStore.myTeams.value.length > 0"></div>
              <div 
                v-for="team in teamStore.myTeams.value"
                :key="team.id"
                class="space-option"
                :class="{ active: teamStore.globalTeamId.value === team.id }"
                @click="selectSpace('team', team.id)"
              >
                <UsersRound class="space-icon" aria-hidden="true" />
                <span class="team-name">{{ team.name }}</span>
                <span class="team-meta">{{ translateUi('uiMessages.m9c95c6e0fc85', { value1: (team.member_count), value2: (getRoleLabel(team.my_role)) }) }}</span>
                <span v-if="teamStore.globalTeamId.value === team.id" class="check-mark">✓</span>
              </div>
              <div class="space-divider"></div>
              <div class="space-option create-team" @click="openCreateTeamModal">
                <Plus class="space-icon" aria-hidden="true" />
                <span>{{ t('team.createTeamSpace') }}</span>
              </div>
              <div 
                v-if="teamStore.pendingInvitationsCount.value > 0" 
                class="space-option invitations"
                @click="activeMenu = 'teams'; showSpaceDropdown = false"
              >
                <Mail class="space-icon" aria-hidden="true" />
                <span>{{ translateUi('uiMessages.m8dcf6f4bce6d') }}</span>
                <span class="invite-badge">{{ teamStore.pendingInvitationsCount.value }}</span>
              </div>
            </div>
          </div>

          <RouterLink v-if="userInfo && !userInfo.is_subuser && userInfo.has_subusers" to="/subuser" class="profile-subuser-link block p-3 text-emerald-500">{{ translateUi('uiMessages.md19c97e3879d') }}</RouterLink>
          <RouterLink v-if="canOpenEduConsole(userInfo)" to="/edu" class="profile-edu-link"><GraduationCap :size="15" aria-hidden="true" />{{ translateUi('edu.entry') }}</RouterLink>
          <!-- 快捷数据 -->
          <div class="quick-stats">
            <button type="button" class="stat-item stat-action" @click="openAccountAction('convert'); closePanel()">
              <span class="stat-icon" v-html="icons.diamond"></span>
              <span class="stat-value">{{ formatPoints(getPermanentUserPoints(userInfo)) }}</span>
              <span class="stat-label">{{ t('user.permanentPoints') }}</span>
              <span v-if="userInfo?.is_subuser" class="col-span-2 text-xs text-gray-500" :title="translateUi('uiMessages.m19c5b9ec2a1c')">{{ translateUi('uiMessages.m11df74d8a241', { value1: (formatPoints(getAllocatedPermanentPoints(userInfo))) }) }}</span>
              <span v-else-if="userInfo?.edu?.role === 'teacher' && userInfo.subuser_points > 0" class="col-span-2 text-xs text-gray-500">{{ translateUi('edu.allocatedPointsLeft', { points: formatPoints(userInfo.subuser_points) }) }}</span>
            </button>
            <button type="button" class="stat-item stat-action" @click="openAccountAction('packages'); closePanel()">
              <span class="stat-icon" v-html="icons.star"></span>
              <span class="stat-value">{{ formatPoints(getDisplayedPackagePoints(userInfo)) }}</span>
              <span class="stat-label">{{ t('user.packagePoints') }}</span>
              <span v-if="userInfo?.subuser_package_points > 0" class="col-span-2 text-xs text-gray-500">{{ translateUi('uiMessages.m11df74d8a241', { value1: formatPoints(userInfo.subuser_package_points) }) }}</span>
            </button>
            <div class="stat-item balance-stat" :class="{ 'full-width': teamStore.globalSpaceType.value !== 'team' }">
              <span class="stat-icon" v-html="icons.coin"></span>
              <div class="stat-value balance-actions">
                <button type="button" class="recharge-entry-btn" @click="openAccountAction('recharge'); closePanel()">{{ t('user.recharge') }}</button>
                <span>{{ currencySymbol }}{{ formatBalance(userInfo?.balance || 0) }}</span>
              </div>
              <span class="stat-label">{{ t('user.balance') }}</span>
            </div>
            <!-- 团队积分（仅团队空间显示，只读） -->
            <div v-if="teamStore.globalSpaceType.value === 'team'" class="stat-item">
              <span class="stat-icon" v-html="icons.team"></span>
              <span class="stat-value">{{ formatPoints(userInfo?.team_points || 0) }}</span>
              <span class="stat-label">{{ t('user.teamPoints') }}</span>
            </div>
            <!-- 余额总计（仅团队空间显示） -->
            <div v-if="teamStore.globalSpaceType.value === 'team'" class="stat-item total-balance">
              <span class="stat-icon" v-html="icons.total"></span>
              <span class="stat-value">{{ formatPoints(totalTeamBalance) }}</span>
              <span class="stat-label">{{ t('user.totalBalance') }}</span>
            </div>
          </div>

          <!-- 导航菜单 -->
          <nav class="panel-nav">
            <button 
              v-for="item in menuItems" 
              :key="item.id"
              :class="['nav-item', { active: activeMenu === item.id }]"
              :title="item.label"
              @click="activeMenu = item.id"
            >
              <span class="nav-icon" v-html="icons[item.icon]"></span>
              <span class="nav-label">{{ item.label }}</span>
              <span v-if="item.badge" class="nav-badge">{{ item.badge }}</span>
            </button>
          </nav>

          <!-- 内容区域 -->
          <div class="panel-content">
            <!-- 个人主页 -->
            <div v-if="activeMenu === 'home'" class="content-section">
              <!-- 签到卡片 -->
              <div v-if="isCheckinEnabled" class="checkin-card">
                <div class="checkin-info">
                  <span class="checkin-days">{{ t('user.consecutiveCheckin', { days: checkinStatus.consecutiveDays }) }}</span>
                </div>
                <button 
                  class="checkin-btn"
                  :class="{ disabled: checkinStatus.hasCheckedInToday }"
                  :disabled="checkinStatus.hasCheckedInToday"
                  @click="performCheckin"
                >
                  {{ checkinStatus.hasCheckedInToday ? `✓ ${t('user.checkedIn')}` : t('user.checkinForPoints') }}
                </button>
              </div>

              <!-- 快捷操作 -->
              <div class="quick-actions">
                <button class="action-btn primary" @click="activeMenu = 'packages'">
                  <span class="action-icon" v-html="icons.package"></span>
                  <span>{{ t('user.buyPackage') }}</span>
                </button>
                <button class="action-btn" @click="activeMenu = 'voucher'">
                  <span class="action-icon" v-html="icons.ticket"></span>
                  <span>{{ t('user.redeem') }}</span>
                </button>
                <button class="action-btn" @click="openRechargePanel">
                  <span class="action-icon" v-html="icons.credit"></span>
                  <span>{{ t('user.recharge') }}</span>
                </button>
                <button class="action-btn" @click="activeMenu = 'invite'">
                  <span class="action-icon" v-html="icons.gift"></span>
                  <span>{{ t('user.inviteShort') }}</span>
                </button>
              </div>

              <!-- 套餐状态 -->
              <div v-if="userInfo?.package_points > 0" class="package-status">
                <div v-if="(userInfo.paid_package_points ?? userInfo.package_points) > 0" class="package-badge">VIP</div>
                <div class="package-info">
                  <span>{{ t('user.packagePoints') }} {{ formatPoints(userInfo.package_points) }}</span>
                  <span v-if="(userInfo.paid_package_points ?? userInfo.package_points) > 0 && userInfo.package_points_expires_at > Date.now()" class="expire-hint"><span v-if="userInfo.checkin_packages?.length">{{ formatPoints(userInfo.paid_package_points) }} {{ t('user.points') }} · </span>{{ formatExpireTime(userInfo.package_points_expires_at) }}</span>
                  <span v-if="userInfo.checkin_packages?.length" class="expire-hint">{{ t('user.checkinExpiry', { points: formatPoints(userInfo.checkin_packages[0].points), date: formatTime(userInfo.checkin_packages[0].expiresAt) }) }}</span>
                </div>
              </div>
            </div>

            <!-- 账户管理 -->
            <div v-else-if="activeMenu === 'profile'" class="content-section account-section">
              <RouterLink v-if="userInfo && !userInfo.is_subuser && userInfo.has_subusers" to="/subuser" class="account-subuser-link">
                <UsersRound :size="15" aria-hidden="true" /> {{ translateUi('uiMessages.ma84fdcb1634a') }}
              </RouterLink>
              <section class="account-card account-profile-card">
                <div class="account-card-heading">
                  <span class="account-heading-icon"><UserRound :size="16" aria-hidden="true" /></span>
                  <h4 class="section-title">{{ t('user.basicInfo') }}</h4>
                </div>
                <div class="account-fields">
                  <div class="form-group">
                    <label for="account-username">{{ t('user.username') }}</label>
                    <input id="account-username" v-model="profileForm.username" type="text" :placeholder="t('user.enterUsername')" maxlength="30" />
                  </div>
                  <div class="form-group">
                    <label for="account-email">{{ t('user.email') }}</label>
                    <input id="account-email" v-model="profileForm.email" type="email" :placeholder="t('user.enterEmail')" />
                  </div>
                  <div class="form-group account-field-wide">
                    <label for="account-bio">{{ t('user.bio') }}</label>
                    <textarea id="account-bio" v-model="profileForm.bio" :placeholder="t('user.enterBio')" maxlength="200" rows="2"></textarea>
                  </div>
                </div>
                <PhoneBinding @updated="emit('update')" />
                <div class="account-card-actions">
                  <button class="btn-primary" @click="saveProfile" :disabled="saveLoading">
                    {{ saveLoading ? t('common.saving') : t('user.saveProfile') }}
                  </button>
                </div>
              </section>

              <section class="account-card account-security-card">
                <div class="account-card-heading">
                  <span class="account-heading-icon"><LockKeyhole :size="16" aria-hidden="true" /></span>
                  <h4 class="section-title">{{ t('user.changePassword') }}</h4>
                </div>
                <div class="account-fields">
                  <div class="form-group account-field-wide">
                    <label for="account-old-password">{{ t('user.oldPassword') }}</label>
                    <input id="account-old-password" v-model="passwordForm.oldPassword" type="password" :placeholder="t('user.enterOldPassword')" />
                  </div>
                  <div class="form-group">
                    <label for="account-new-password">{{ t('user.newPassword') }}</label>
                    <input id="account-new-password" v-model="passwordForm.newPassword" type="password" :placeholder="t('user.enterNewPassword')" />
                  </div>
                  <div class="form-group">
                    <label for="account-confirm-password">{{ t('user.confirmPassword') }}</label>
                    <input id="account-confirm-password" v-model="passwordForm.confirmPassword" type="password" :placeholder="t('user.enterConfirmPassword')" />
                  </div>
                </div>
                <div class="account-card-actions">
                  <button class="btn-primary" @click="changePassword" :disabled="saveLoading">
                    {{ t('user.changePassword') }}
                  </button>
                </div>
              </section>
            </div>

            <!-- 团队空间管理 -->
            <div v-else-if="activeMenu === 'teams'" class="content-section teams-section">
              <!-- 待处理邀请 -->
              <div v-if="teamStore.pendingInvitations.value.length > 0" class="invitations-section">
                <h4 class="section-title">
                  <Mail :size="16" aria-hidden="true" /> {{ translateUi('uiMessages.m6264e3066377', { value1: (teamStore.pendingInvitations.value.length) }) }}
                </h4>
                <div class="invitation-list">
                  <div 
                    v-for="invite in teamStore.pendingInvitations.value" 
                    :key="invite.id"
                    class="invitation-card"
                  >
                    <div class="invitation-info">
                      <div class="team-avatar"><UsersRound :size="16" aria-hidden="true" /></div>
                      <div class="invitation-details">
                        <div class="team-name">{{ invite.team_name }}</div>
                        <div class="inviter-info">{{ translateUi('uiMessages.m7b7146511028', { value1: (invite.inviter_username) }) }}</div>
                        <div v-if="invite.message" class="invite-message">「{{ invite.message }}」</div>
                      </div>
                    </div>
                    <div class="invitation-actions">
                      <button class="btn-accept" @click="handleAcceptInvitation(invite.id)">{{ translateUi('uiMessages.m329fcec61856') }}</button>
                      <button class="btn-reject" @click="handleRejectInvitation(invite.id)">{{ translateUi('uiMessages.m136de7a8c46f') }}</button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 我的团队 -->
              <div class="my-teams-section">
                <div class="section-header">
                  <h4 class="section-title team-section-heading"><UsersRound :size="16" aria-hidden="true" /> {{ translateUi('uiMessages.mae24533b7d54') }} <span class="team-count">{{ teamStore.myTeams.value.length }}</span></h4>
                  <button class="btn-create-team" @click="openCreateTeamModal">
                    <Plus :size="15" aria-hidden="true" /> {{ translateUi('uiMessages.md2ec1c315266') }}
                  </button>
                </div>
                
                <div v-if="teamStore.myTeams.value.length === 0" class="empty-teams">
                  <span class="team-empty-icon"><UsersRound :size="20" aria-hidden="true" /></span>
                  <p>{{ translateUi('uiMessages.m29a6e07481c9') }}</p>
                  <p class="hint">{{ translateUi('uiMessages.m2a23b559a9eb') }}</p>
                </div>
                
                <div v-else class="team-list">
                  <div 
                    v-for="team in teamStore.myTeams.value" 
                    :key="team.id"
                    class="team-card"
                    :class="{ active: teamStore.globalTeamId.value === team.id }"
                  >
                    <!-- 第一行：头像 + 团队信息 + 角色 -->
                    <div class="team-card-header">
                      <div class="team-avatar-large">{{ team.name.charAt(0).toUpperCase() }}</div>
                      <div class="team-details">
                        <div class="team-name-row">
                          <span class="team-name">{{ team.name }}</span>
                          <span class="role-tag" :class="'role-' + team.my_role">{{ getRoleLabel(team.my_role) }}</span>
                        </div>
                        <div class="team-meta">{{ translateUi('uiMessages.mba2ce58b601f', { value1: (team.member_count) }) }}</div>
                      </div>
                    </div>
                    <!-- 第二行：操作按钮 -->
                    <div class="team-card-actions">
                      <button 
                        v-if="team.my_role === 'owner' || team.my_role === 'admin'"
                        class="btn-team-action"
                        @click="openInviteMemberModal(team)"
                        :title="translateUi('uiMessages.maddfc25ab35b')"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
                          <circle cx="9" cy="7" r="4"/>
                          <line x1="19" y1="8" x2="19" y2="14"/>
                          <line x1="22" y1="11" x2="16" y2="11"/>
                        </svg>
                        <span>{{ translateUi('uiMessages.m1955b265d568') }}</span>
                      </button>
                      <button
                        v-if="team.my_role === 'owner'"
                        class="btn-team-action"
                        @click="openRenameTeamModal(team)"
                        :title="translateUi('uiMessages.mf2bbfa46ef9d')"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
                          <path d="m15 5 4 4"/>
                        </svg>
                        <span>{{ translateUi('canvas.assetPanel.directory.rename') }}</span>
                      </button>
                      <button
                        v-if="team.my_role === 'owner'"
                        class="btn-team-action"
                        @click="openMemberManageModal(team)"
                        :title="translateUi('uiMessages.ma939322f0a44')"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                          <circle cx="9" cy="7" r="4"/>
                          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                          <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                        </svg>
                        <span>{{ translateUi('uiMessages.mbb6d995724f4') }}</span>
                      </button>
                      <button 
                        v-if="team.my_role === 'owner'"
                        class="btn-team-action danger"
                        @click="handleDissolveTeam(team)"
                        :title="translateUi('uiMessages.m4978783a269b')"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M3 6h18"/>
                          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/>
                          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
                        </svg>
                        <span>{{ translateUi('uiMessages.m5c551062c8a5') }}</span>
                      </button>
                      <button 
                        v-if="team.my_role !== 'owner'"
                        class="btn-team-action"
                        @click="handleLeaveTeam(team)"
                        :title="translateUi('uiMessages.mc86c82e35636')"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                          <polyline points="16 17 21 12 16 7"/>
                          <line x1="21" y1="12" x2="9" y2="12"/>
                        </svg>
                        <span>{{ translateUi('uiMessages.m498e1d59b4d7') }}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- 订阅套餐 -->
            <div v-else-if="activeMenu === 'packages'" class="content-section">
              <div v-if="packages.length === 0" class="empty-hint">{{ t('packages.noPackages') }}</div>
              <div v-else class="packages-list">
                <div 
                  v-for="pkg in packages" 
                  :key="pkg.id"
                  :class="['package-card', { popular: pkg.popular, hovered: hoveredPackage?.id === pkg.id, downgrade: isDowngrade(pkg.type) }]"
                  @mouseenter="handlePackageMouseEnter(pkg, $event)"
                  @mouseleave="handlePackageMouseLeave"
                >
                  <div class="package-header">
                    <span class="package-name">{{ pkg.name }}</span>
                    <span v-if="pkg.popular" class="popular-badge">{{ t('packages.recommended') }}</span>
                  </div>
                  <div class="package-price">
                    <span class="price">{{ currencySymbol }}{{ (pkg.price / 100).toFixed(0) }}</span>
                    <span class="unit">/{{ pkg.duration_days }}{{ t('time.days') }}</span>
                  </div>
                  <div class="package-points">{{ formatPoints(pkg.points) }} {{ t('user.points') }}</div>
                  <button 
                    :class="['btn-purchase', { disabled: isDowngrade(pkg.type), current: isCurrentPackage(pkg.type) }]" 
                    :disabled="isDowngrade(pkg.type)"
                    @click="purchasePackage(pkg)"
                  >
                    <template v-if="isCurrentPackage(pkg.type)">{{ translateUi('packages.renew') }}</template>
                    <template v-else-if="isDowngrade(pkg.type)">{{ translateUi('packages.cannotDowngrade') }}</template>
                    <template v-else>{{ t('packages.buy') }}</template>
                  </button>
                </div>
              </div>
              
              <!-- 套餐详情悬浮提示 -->
              <Teleport to="body">
                <Transition name="tooltip-fade">
                  <div 
                    v-if="hoveredPackage" 
                    class="package-tooltip"
                    :style="{
                      left: packageTooltipPosition.x + 'px',
                      top: packageTooltipPosition.y + 'px'
                    }"
                  >
                    <div class="tooltip-header">
                      <span class="tooltip-name">{{ hoveredPackage.name }}</span>
                      <span v-if="hoveredPackage.popular" class="tooltip-badge">{{ t('packages.recommended') }}</span>
                    </div>
                    <div class="tooltip-content">
                      <p v-if="hoveredPackage.description" class="tooltip-desc">{{ hoveredPackage.description }}</p>
                      <div class="tooltip-details">
                        <div class="detail-item">
                          <span class="detail-icon">💎</span>
                          <span class="detail-text">{{ t('packages.includePoints', { points: formatPoints(hoveredPackage.points) }) }}</span>
                        </div>
                        <div class="detail-item">
                          <span class="detail-icon">⏱️</span>
                          <span class="detail-text">{{ t('packages.validFor', { days: hoveredPackage.duration_days }) }}</span>
                        </div>
                        <div class="detail-item">
                          <span class="detail-icon">⚡</span>
                          <span class="detail-text">{{ t('packages.concurrent', { limit: hoveredPackage.concurrent_limit || 1 }) }}</span>
                        </div>
                        <div class="detail-item price-highlight">
                          <span class="detail-icon">💰</span>
                          <span class="detail-text">{{ t('packages.price') }} <strong>{{ formatMoney(hoveredPackage.price) }}</strong></span>
                        </div>
                      </div>
                    </div>
                    <div class="tooltip-arrow"></div>
                  </div>
                </Transition>
              </Teleport>
            </div>

            <!-- 积分管理 -->
            <div v-else-if="activeMenu === 'points'" class="content-section">
              <!-- 余额划转 -->
              <div class="transfer-section">
                <h4 class="section-title">{{ t('user.balanceToPoints') }}</h4>
                <p class="transfer-hint">{{ t('user.exchangeRateHint', { rate: exchangeRate, unit: currencyUnitLabel, symbol: currencySymbol }) }}</p>
                <div class="transfer-form">
                  <input 
                    v-model="transferAmount" 
                    type="number" 
                    :placeholder="t('user.enterTransferAmount', { unit: currencyUnitLabel, symbol: currencySymbol })"
                    min="1"
                  />
                  <button class="btn-primary" @click="submitTransfer" :disabled="transferLoading">
                    {{ transferLoading ? t('user.transferring') : t('user.confirmTransfer') }}
                  </button>
                </div>
              </div>

              <div class="ledger-header">
                <h4 class="section-title">{{ t('user.pointsRecord') }}</h4>
                <span class="ledger-total" :title="translateUi('uiMessages.m461359dad186', { value1: (ledgerTotal) })">{{ translateUi('uiMessages.m1328b5c23070', { value1: (ledgerTotal) }) }}</span>
                <select class="ledger-page-size" :aria-label="translateUi('uiMessages.md60ea9850c28')" :value="ledgerPageSize" :disabled="ledgerLoading" @change="changeLedgerPageSize">
                  <option v-for="size in ledgerPageSizeOptions" :key="size" :value="size">{{ translateUi('uiMessages.m64315e0a0215', { value1: (size) }) }}</option>
                </select>
                <button class="ledger-expand-btn" @click="showLedgerDetails = true">
                  {{ translateUi('uiMessages.ma748cc074f78') }}
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M15 3h6v6M21 3l-7 7M9 21H3v-6M3 21l7-7"/></svg>
                </button>
              </div>
              <div v-if="ledgerLoading" class="empty-hint">{{ translateUi('common.loading') }}</div>
              <div v-else-if="ledgerError" class="ledger-error" role="alert">
                {{ ledgerError }}
                <button class="ledger-page-btn" @click="loadLedger">{{ translateUi('uiMessages.m7bdd5ce1e298') }}</button>
              </div>
              <div v-else-if="!Array.isArray(ledger) || ledger.length === 0" class="empty-hint">{{ t('user.noRecord') }}</div>
              <div v-else class="ledger-list">
                <div v-for="item in ledgerDisplayItems" :key="item.id || `${item.ts}-${item.type}-${item.value}`" class="ledger-item">
                  <span class="ledger-icon" v-html="icons[getLedgerIconType(item.type)]"></span>
                  <div class="ledger-info">
                    <div class="ledger-header-row">
                      <span class="ledger-type">{{ getLedgerTypeText(item.type) }}</span>
                      <span class="ledger-points-type">{{ item.points_type === 'subuser' ? translateUi('uiMessages.mfc135337a267') : item.points_type === 'team' ? translateUi('uiMessages.macdf17f4e9c4') : item.points_type === 'package' ? translateUi('uiMessages.mc1cfa1340c62') : translateUi('canvas.contextMenu.permanent') }}</span>
                    </div>
                    <span class="ledger-time">{{ formatTime(item.ts) }}</span>
                    <span v-if="item.task_id" class="ledger-desc">{{ translateUi('uiMessages.m637263718da0', { value1: (item.task_id) }) }}</span>
                    <span v-if="item.memo" class="ledger-desc">{{ item.memo }}</span>
                    <span v-if="getPointsLedgerGenerationDetailsText(item)" class="ledger-desc">{{ getPointsLedgerGenerationDetailsText(item) }}</span>
                  </div>
                  <span :class="['ledger-amount', item.value > 0 ? 'positive' : 'negative']">
                    {{ item.value > 0 ? '+' : '' }}{{ formatPoints(item.value) }}
                  </span>
                </div>
              </div>
              <div v-if="ledgerTotalPages > 1" class="ledger-pagination">
                <button class="ledger-page-btn" :disabled="ledgerPage <= 1 || ledgerLoading" @click="goLedgerPage(ledgerPage - 1)">{{ translateUi('uiMessages.mc9b9ae7a6144') }}</button>
                <span class="ledger-page-info">{{ translateUi('uiMessages.m494b82c0e36c', { value1: (ledgerPage), value2: (ledgerTotalPages) }) }}</span>
                <button class="ledger-page-btn" :disabled="ledgerPage >= ledgerTotalPages || ledgerLoading" @click="goLedgerPage(ledgerPage + 1)">{{ translateUi('uiMessages.m8a8542f69648') }}</button>
              </div>
            </div>

            <!-- 兑换中心 -->
            <div v-else-if="activeMenu === 'voucher'" class="content-section">
              <h4 class="section-title">{{ t('user.voucherRedeem') }}</h4>
              <div class="voucher-form">
                <input 
                  v-model="voucherCode" 
                  type="text" 
                  :placeholder="t('user.enterVoucherCode')"
                  @keyup.enter="redeemVoucher"
                />
                <button class="btn-primary" @click="redeemVoucher" :disabled="voucherLoading">
                  {{ voucherLoading ? t('user.redeeming') : t('user.redeemNow') }}
                </button>
              </div>
              <div v-if="voucherError" class="msg-error">{{ voucherError }}</div>
              <div v-if="voucherSuccess" class="msg-success">{{ voucherSuccess }}</div>

              <div class="voucher-tips">
                <h5>{{ t('user.redeemTips') }}</h5>
                <ul>
                  <li>{{ t('user.redeemTip1') }}</li>
                  <li>{{ t('user.redeemTip2') }}</li>
                  <li>{{ t('user.redeemTip3') }}</li>
                </ul>
              </div>
            </div>

            <!-- 返利中心 -->
            <div v-else-if="activeMenu === 'referral'" class="content-section">
              <!-- 统计卡片 -->
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">
                <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;text-align:center;">
                  <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.m2bee6ad281b4') }}</div>
                  <div style="font-size:18px;font-weight:bold;color:#e5e7eb;">{{ currencySymbol }}{{ formatRebateAmount(referralStats.available) }}</div>
                </div>
                <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;text-align:center;">
                  <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.m2acc6d552b0e') }}</div>
                  <div style="font-size:18px;font-weight:bold;color:#e5e7eb;">{{ currencySymbol }}{{ formatRebateAmount(referralStats.total_earned) }}</div>
                </div>
                <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;text-align:center;">
                  <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.m5e97661cd612') }}</div>
                  <div style="font-size:18px;font-weight:bold;color:#e5e7eb;">{{ currencySymbol }}{{ formatRebateAmount(referralStats.pending) }}</div>
                </div>
                <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;text-align:center;">
                  <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.mda4766c793d9') }}</div>
                  <div style="font-size:18px;font-weight:bold;color:#e5e7eb;">{{ referralStats.invitee_count }}</div>
                </div>
              </div>
              <!-- 操作区 -->
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">
                <!-- 申请提现 -->
                <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;">
                  <div style="font-size:12px;font-weight:600;color:#f59e0b;margin-bottom:10px;">{{ translateUi('uiMessages.m01c7e6569a15') }}</div>
                  <div style="margin-bottom:8px;">
                    <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.mb58691d60350', { value1: (currencyUnitLabel) }) }}</div>
                    <input v-model.number="referralActionAmount" type="number" step="0.01" min="0.01" :placeholder="translateUi('uiMessages.m41dc91c7102b')"
                      style="width:100%;padding:6px 10px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);border-radius:6px;color:#e5e7eb;font-size:13px;outline:none;box-sizing:border-box;" />
                  </div>
                  <div style="margin-bottom:8px;">
                    <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.md04ea08e0634') }}</div>
                    <input v-model="referralAlipayName" type="text" :placeholder="translateUi('uiMessages.m5429005d4ef2')" maxlength="50"
                      style="width:100%;padding:6px 10px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);border-radius:6px;color:#e5e7eb;font-size:13px;outline:none;box-sizing:border-box;" />
                  </div>
                  <div style="margin-bottom:8px;">
                    <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.m4e7d073b32f6') }}</div>
                    <input v-model="referralAlipayAccount" type="text" :placeholder="translateUi('uiMessages.mae3a6b9f14ae')" maxlength="200"
                      style="width:100%;padding:6px 10px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);border-radius:6px;color:#e5e7eb;font-size:13px;outline:none;box-sizing:border-box;" />
                  </div>
                  <button @click="doReferralWithdraw" :disabled="referralSubmitting"
                    style="width:100%;background:rgba(255,255,255,0.15);color:#e5e7eb;border:1px solid rgba(255,255,255,0.2);border-radius:6px;padding:8px;font-size:12px;cursor:pointer;">
                    {{ referralSubmitting ? translateUi('common.processing') : translateUi('uiMessages.mfaf08c5bb453') }}
                  </button>
                  <div style="font-size:11px;color:#888;margin-top:6px;">{{ translateUi('uiMessages.mb8f6451dcd2f') }}</div>
                </div>
                <!-- 划转余额 -->
                <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;">
                  <div style="font-size:12px;font-weight:600;color:#10b981;margin-bottom:10px;">{{ translateUi('uiMessages.mc4c5afc4d969') }}</div>
                  <div style="margin-bottom:8px;">
                    <div style="font-size:11px;color:#aaa;margin-bottom:4px;">{{ translateUi('uiMessages.m3f1fed5cf9e7', { value1: (currencyUnitLabel) }) }}</div>
                    <input v-model.number="referralActionAmount" type="number" step="0.01" min="0.01" :placeholder="translateUi('uiMessages.mb2270e77b4bd')"
                      style="width:100%;padding:6px 10px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);border-radius:6px;color:#e5e7eb;font-size:13px;outline:none;box-sizing:border-box;" />
                  </div>
                  <button @click="doReferralTransfer" :disabled="referralSubmitting"
                    style="width:100%;background:rgba(255,255,255,0.25);color:#fff;border:1px solid rgba(255,255,255,0.3);border-radius:6px;padding:8px;font-size:12px;cursor:pointer;">
                    {{ referralSubmitting ? translateUi('common.processing') : translateUi('uiMessages.ma6dfe6e354e6') }}
                  </button>
                  <div style="font-size:11px;color:#888;margin-top:6px;">{{ translateUi('uiMessages.mda04287740e5') }}</div>
                </div>
              </div>
              <!-- 返利记录 -->
              <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;margin-bottom:12px;">
                <div style="font-size:13px;font-weight:600;margin-bottom:10px;">{{ translateUi('uiMessages.m3267f9df018a') }}</div>
                <div v-if="referralRecords.length === 0" style="text-align:center;color:#888;font-size:12px;padding:16px 0;">{{ translateUi('uiMessages.m9cad99ca6d6a') }}</div>
                <div v-for="r in referralRecords" :key="r.id" style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-size:12px;">
                  <div>
                    <div style="color:#ddd;">{{ r.invitee_name || r.invitee_email || translateUi('common.user') }}</div>
                    <div style="color:#888;font-size:11px;">{{ formatRebateTime(r.created_at) }}</div>
                  </div>
                  <div style="text-align:right;">
                    <div style="color:#e5e7eb;">{{ currencySymbol }}{{ formatRebateAmount(r.rebate_amount) }}</div>
                    <div style="color:#888;font-size:11px;">{{ ((r.rebate_rate || 0) * 100).toFixed(0) }}%</div>
                  </div>
                </div>
              </div>
              <!-- 提现记录 -->
              <div style="background:rgba(255,255,255,0.05);border-radius:8px;padding:12px;">
                <div style="font-size:13px;font-weight:600;margin-bottom:10px;">{{ translateUi('uiMessages.mb09fb09b6f7c') }}</div>
                <div v-if="referralWithdrawals.length === 0" style="text-align:center;color:#888;font-size:12px;padding:16px 0;">{{ translateUi('uiMessages.m852966eb1107') }}</div>
                <div v-for="w in referralWithdrawals" :key="w.id" style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,0.06);font-size:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <div>
                      <span :style="{ color: w.type === 'withdraw' ? '#f59e0b' : '#3b82f6', fontWeight: 500 }">{{ w.type === 'withdraw' ? translateUi('uiMessages.mdf9d5cbb40da') : translateUi('uiMessages.ma6dfe6e354e6') }}</span>
                      <span :style="{ color: w.status === 'approved' ? '#10b981' : w.status === 'rejected' ? '#ef4444' : '#eab308', marginLeft: '6px' }">
                        {{ w.status === 'approved' ? translateUi('uiMessages.m3fa9b684903a') : w.status === 'rejected' ? translateUi('uiMessages.mf098218a3032') : translateUi('uiMessages.m7bf25421c6df') }}
                      </span>
                    </div>
                    <div style="color:#ddd;font-weight:600;">{{ currencySymbol }}{{ formatRebateAmount(w.amount) }}</div>
                  </div>
                  <div v-if="w.alipay_name" style="color:#888;font-size:11px;margin-top:2px;">{{ w.alipay_name }} · {{ w.alipay_account }}</div>
                  <div style="color:#888;font-size:11px;margin-top:2px;">{{ formatRebateTime(w.created_at) }}</div>
                  <div v-if="w.admin_note" style="color:#888;font-size:11px;margin-top:2px;">{{ translateUi('uiMessages.mf142eb1f0ffa', { value1: (w.admin_note) }) }}</div>
                </div>
              </div>
            </div>

            <!-- 邀请奖励 -->
            <div v-else-if="activeMenu === 'invite'" class="content-section">
              <div class="invite-card">
                <h4>{{ t('user.myInviteCode') }}</h4>
                <div class="invite-code">{{ invite.invite_code || t('common.loading') }}</div>
                <div class="invite-actions">
                  <button class="btn-copy" @click="copyInviteCode">
                    <span class="btn-icon" v-html="icons.copy"></span>
                    <span>{{ t('user.copyInviteCode') }}</span>
                  </button>
                  <button class="btn-copy" @click="copyInviteLink">
                    <span class="btn-icon" v-html="icons.link"></span>
                    <span>{{ t('user.copyInviteLink') }}</span>
                  </button>
                </div>
              </div>

              <div class="invite-stats">
                <div class="stat">
                  <span class="stat-num">{{ invite.uses?.length || 0 }}</span>
                  <span class="stat-label">{{ t('user.invited') }}</span>
                </div>
              </div>

              <div class="invite-tips">
                <h5>{{ t('user.inviteRules') }}</h5>
                <ul>
                  <template v-if="inviteRewardAfterFirstPayment">
                    <li>{{ translateUi('uiMessages.m50b0202a7e6e', { value1: (formatPoints(appSettings.inviter_bonus || 10)) }) }}</li>
                    <li>{{ translateUi('uiMessages.md284b2efe584', { value1: (formatPoints(appSettings.invitee_bonus || 5)) }) }}</li>
                  </template>
                  <template v-else>
                    <li>{{ translateUi('uiMessages.m9c45d3d7f0ca', { value1: (formatPoints(appSettings.inviter_bonus || 10)) }) }}</li>
                    <li>{{ translateUi('uiMessages.m66ae73e92a99', { value1: (formatPoints(appSettings.invitee_bonus || 5)) }) }}</li>
                  </template>
                  <li>{{ t('user.inviteRule3') }}</li>
                </ul>
              </div>
            </div>

            <!-- 使用教程 -->
            <div v-else-if="activeMenu === 'help'" class="content-section">
              <div class="help-list">
                <div class="help-item" @click="openHelpLink('quick_start')">
                  <span class="help-icon" v-html="icons.book"></span>
                  <span class="help-text">{{ t('user.quickStart') }}</span>
                  <span class="help-arrow">→</span>
                </div>
                <div class="help-item" @click="openHelpLink('canvas_tutorial')">
                  <span class="help-icon" v-html="icons.brush"></span>
                  <span class="help-text">{{ t('user.canvasTutorial') }}</span>
                  <span class="help-arrow">→</span>
                </div>
                <div class="help-item" @click="openHelpLink('ai_generate_tips')">
                  <span class="help-icon" v-html="icons.diamond"></span>
                  <span class="help-text">{{ t('user.aiGenerateTips') }}</span>
                  <span class="help-arrow">→</span>
                </div>
                <div class="help-item" @click="openHelpLink('contact_support')">
                  <span class="help-icon" v-html="icons.message"></span>
                  <span class="help-text">{{ t('user.contactSupport') }}</span>
                  <span class="help-arrow">→</span>
                </div>
              </div>
              
              <!-- 新手引导设置 -->
              <div class="settings-section">
                <div class="setting-item">
                  <div class="setting-info">
                    <span class="setting-label">{{ t('onboarding.settings.showOnboarding') }}</span>
                    <span class="setting-desc">{{ t('onboarding.settings.showOnboardingDesc') }}</span>
                  </div>
                  <label class="toggle-switch">
                    <input
                      type="checkbox"
                      :checked="onboardingEnabled"
                      @change="toggleOnboarding"
                    />
                    <span class="toggle-slider"></span>
                  </label>
                </div>

                <div class="setting-item prompt-fixed-scale-setting">
                  <div class="setting-info">
                    <span class="setting-label">{{ t('onboarding.settings.promptInputFixedScale') }}</span>
                    <span class="setting-desc">{{ t('onboarding.settings.promptInputFixedScaleDesc') }}</span>
                  </div>
                  <label class="toggle-switch">
                    <input
                      type="checkbox"
                      :checked="promptInputFixedScaleEnabled"
                      @change="togglePromptInputFixedScale"
                    />
                    <span class="toggle-slider"></span>
                  </label>
                </div>
                
                <!-- 连线样式设置 -->
                <div class="setting-item edge-style-setting">
                  <div class="setting-info">
                    <span class="setting-label">{{ t('onboarding.settings.edgeStyle') }}</span>
                    <span class="setting-desc">{{ t('onboarding.settings.edgeStyleDesc') }}</span>
                  </div>
                </div>
                <div class="edge-style-options">
                  <button 
                    v-for="option in edgeStyleOptions"
                    :key="option.value"
                    :class="['edge-style-btn', { active: selectedEdgeStyle === option.value }]"
                    @click="changeEdgeStyle(option.value)"
                  >
                    <span class="edge-style-icon">
                      <svg v-if="option.value === 'smoothstep'" viewBox="0 0 40 20" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M2 16 H12 Q14 16 14 14 V6 Q14 4 16 4 H38" stroke-linecap="round" fill="none"/>
                      </svg>
                      <svg v-else-if="option.value === 'bezier'" viewBox="0 0 40 20" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M2 16 C14 16, 26 4, 38 4" stroke-linecap="round" fill="none"/>
                      </svg>
                      <svg v-else-if="option.value === 'straight'" viewBox="0 0 40 20" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M2 16 L38 4" stroke-linecap="round" fill="none"/>
                      </svg>
                      <svg v-else viewBox="0 0 40 20" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M2 10 H38" stroke-linecap="round" stroke-dasharray="4 3" opacity="0.4" fill="none"/>
                      </svg>
                    </span>
                    <span class="edge-style-label">{{ t(option.labelKey) }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 底部操作 -->
          <div class="panel-footer">
            <button class="logout-btn" @click="logout">
              <span class="logout-icon" v-html="icons.logout"></span>
              <span>{{ t('user.logout') }}</span>
            </button>
          </div>

          <!-- 充值面板 -->
          <div v-if="showRechargePanel" class="recharge-panel">
            <div class="recharge-header">
              <h4>{{ t('user.accountRecharge') }}</h4>
              <button class="close-btn" @click="showRechargePanel = false">×</button>
            </div>
            
            
            <!-- 充值表单视图 -->

            <!-- 充值卡片选择 -->
            <div v-if="rechargeCards.length > 0" class="form-section">
              <label class="form-label">{{ t('user.selectRechargeCard') || translateUi('user.selectRechargeCard') }}</label>
              <div class="recharge-amounts">
                <button
                  v-for="card in rechargeCards"
                  :key="card.id"
                  :class="['amount-btn', 'card-btn-v2', { active: selectedRechargeCard?.id === card.id }]"
                  @click="selectRechargeCard(card)"
                >
                  <!-- 奖励标识：白色小星星 -->
                  <span v-if="card.bonus_enabled" class="bonus-star">★</span>
                  <div class="card-amount-v2">{{ currencySymbol }}{{ (card.amount / 100).toFixed(0) }}</div>
                  <!-- 奖励说明：悬停时显示 -->
                  <div v-if="card.bonus_enabled" class="card-bonus-hover">
                    <span v-if="card.bonus_type === 'random'">{{ translateUi('uiMessages.m36c92eefe1c4', { value1: (formatPoints(card.bonus_min)), value2: (formatPoints(card.bonus_max)) }) }}</span>
                    <span v-else>{{ translateUi('uiMessages.mff467e49bb29', { value1: (formatPoints(card.bonus_fixed)) }) }}</span>
                  </div>
                </button>
              </div>
            </div>

            <!-- 快捷金额（如果没有充值卡片时显示） -->
            <div v-else class="form-section">
              <label class="form-label">{{ t('user.selectAmount') }}</label>
              <div class="recharge-amounts">
                <button
                  v-for="amount in quickAmounts"
                  :key="amount"
                  :class="['amount-btn', { active: rechargeAmount === amount }]"
                  @click="rechargeAmount = amount; rechargeCustomAmount = ''; selectedRechargeCard = null"
                >
                  {{ currencySymbol }}{{ (amount / 100).toFixed(0) }}
                </button>
              </div>
            </div>
            
            <!-- 自定义金额 -->
            <div class="form-section">
              <label class="form-label">{{ t('user.customAmountHint', { unit: currencyUnitLabel, symbol: currencySymbol }) }}</label>
              <input 
                v-model="rechargeCustomAmount" 
                type="number" 
                class="form-input"
                :placeholder="rechargeAmountPlaceholder"
                :min="rechargeLimits.minAmount"
                :max="rechargeLimits.maxAmount"
                step="1"
                @input="rechargeAmount = 0; selectedRechargeCard = null"
              />
            </div>
            
            
            <!-- 价格信息 -->
            <div v-if="getFinalRechargeAmount() > 0" class="price-info">
              <div class="price-row">
                <span>{{ t('user.rechargeAmount') }}</span>
                <span>{{ formatMoney(getFinalRechargeAmount()) }}</span>
              </div>
              <div class="price-row total">
                <span>{{ t('user.actualPayment') }}</span>
                <span class="total-price">
                  {{ formatMoney(getFinalRechargeAmount()) }}
                </span>
              </div>
            </div>
            
            <!-- 错误提示 -->
            <div v-if="rechargeError" class="msg-error">{{ rechargeError }}</div>
            
            <!-- 提交按钮 -->
            <button 
              class="btn-primary full-width" 
              @click="submitRecharge" 
              :disabled="rechargeLoading || getFinalRechargeAmount() < 100"
            >
              {{ rechargeLoading ? t('user.processing') : t('user.confirmRecharge') }}
            </button>

          </div>


          <!-- 自定义对话框 -->
          <Transition name="dialog">
            <div v-if="dialog.visible" class="custom-dialog-overlay" @click.stop @click.self="dialog.type === 'confirm' && dialog.onCancel?.()">
              <div class="custom-dialog">
                <div class="dialog-header">
                  <h4 class="dialog-title">{{ dialog.title }}</h4>
                </div>
                <div class="dialog-body">
                  <p class="dialog-message">{{ dialog.message }}</p>
                </div>
                <div class="dialog-footer">
                  <button 
                    v-if="dialog.type === 'confirm'" 
                    class="dialog-btn cancel" 
                    @click="dialog.onCancel?.()"
                  >
                    {{ dialog.cancelText }}
                  </button>
                  <button 
                    class="dialog-btn confirm" 
                    @click="dialog.onConfirm?.()"
                  >
                    {{ dialog.confirmText }}
                  </button>
                </div>
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </Transition>
  </Teleport>
  
  <Teleport to="body">
    <Transition name="purchase-modal">
      <div v-if="visible && showLedgerDetails" class="ledger-details-overlay" @click.self="showLedgerDetails = false" @wheel.stop>
        <div
          ref="ledgerDialog"
          class="ledger-details-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ledger-details-title"
          tabindex="-1"
          @keydown="handleLedgerDialogKeydown"
        >
          <header class="ledger-details-header">
            <div>
              <h3 id="ledger-details-title">{{ translateUi('uiMessages.mb5b97d732249') }}</h3>
              <p>{{ translateUi('uiMessages.meb9284329ae3') }}</p>
            </div>
            <button class="ledger-details-close" :aria-label="translateUi('uiMessages.m30d3224b8bc4')" @click="showLedgerDetails = false">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          </header>
          <div class="ledger-details-toolbar">
            <span>{{ translateUi('canvas.historyPanel.total') }} <strong>{{ ledgerTotal }}</strong> {{ translateUi('uiMessages.m6016bf63b0ff') }}<span class="ledger-details-sort"> {{ translateUi('uiMessages.m0c2152a7a289') }}</span></span>
            <label class="ledger-controls">
              {{ translateUi('uiMessages.m3be014d77813') }}
              <select class="ledger-page-size" :value="ledgerPageSize" :disabled="ledgerLoading" @change="changeLedgerPageSize">
                <option v-for="size in ledgerPageSizeOptions" :key="size" :value="size">{{ translateUi('uiMessages.me8b42616df91', { value1: (size) }) }}</option>
              </select>
            </label>
          </div>
          <div class="ledger-details-body" :aria-busy="ledgerLoading">
            <div v-if="ledgerLoading" class="ledger-details-state" role="status">{{ translateUi('uiMessages.m35adea71b66e') }}</div>
            <div v-else-if="ledgerError" class="ledger-details-state ledger-error" role="alert">
              <span>{{ ledgerError }}</span>
              <button class="ledger-page-btn" @click="loadLedger">{{ translateUi('uiMessages.m7bdd5ce1e298') }}</button>
            </div>
            <div v-else-if="!ledgerDisplayItems.length" class="ledger-details-state">{{ t('user.noRecord') }}</div>
            <table v-else class="ledger-details-table">
              <thead><tr><th scope="col">{{ translateUi('user.transactionTime') }}</th><th scope="col">{{ translateUi('canvas.assetPanel.type') }}</th><th scope="col">{{ translateUi('uiMessages.mee5010991d05') }}</th><th scope="col">{{ translateUi('user.ledgerType.other') }}</th><th scope="col">{{ translateUi('uiMessages.mb110d4b5ef2f') }}</th></tr></thead>
              <tbody>
                <tr v-for="item in ledgerDisplayItems" :key="item.id || `${item.ts}-${item.type}-${item.value}`">
                  <td data-label="时间" class="ledger-details-time">{{ formatTime(item.ts) }}</td>
                  <td data-label="类型" class="ledger-details-type">{{ getLedgerTypeText(item.type) }}</td>
                  <td data-label="积分来源"><span class="ledger-points-type">{{ item.points_type === 'subuser' ? translateUi('uiMessages.mfc135337a267') : item.points_type === 'team' ? translateUi('uiMessages.macdf17f4e9c4') : item.points_type === 'package' ? translateUi('uiMessages.mc1cfa1340c62') : translateUi('canvas.contextMenu.permanent') }}</span></td>
                  <td data-label="积分变动" :class="['ledger-amount', item.value > 0 ? 'positive' : 'negative']">{{ item.value > 0 ? '+' : '' }}{{ formatPoints(item.value) }}</td>
                  <td data-label="详细说明" class="ledger-details-description">
                    <div>{{ item.memo || '—' }}</div>
                    <div v-if="getPointsLedgerGenerationDetailsText(item)" class="ledger-details-params">{{ getPointsLedgerGenerationDetailsText(item) }}</div>
                    <div v-if="item.task_id" class="ledger-details-task">{{ translateUi('uiMessages.mb2a8c0c3ae63', { value1: (item.task_id) }) }}</div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <footer class="ledger-details-footer">
            <span class="ledger-page-info">{{ translateUi('uiMessages.m494b82c0e36c', { value1: (ledgerPage), value2: (ledgerTotalPages) }) }}</span>
            <div class="ledger-pagination">
              <button class="ledger-page-btn" :disabled="ledgerPage <= 1 || ledgerLoading" @click="goLedgerPage(1)">{{ translateUi('nav.home') }}</button>
              <button class="ledger-page-btn" :disabled="ledgerPage <= 1 || ledgerLoading" @click="goLedgerPage(ledgerPage - 1)">{{ translateUi('uiMessages.mc9b9ae7a6144') }}</button>
              <button class="ledger-page-btn" :disabled="ledgerPage >= ledgerTotalPages || ledgerLoading" @click="goLedgerPage(ledgerPage + 1)">{{ translateUi('uiMessages.m8a8542f69648') }}</button>
              <button class="ledger-page-btn" :disabled="ledgerPage >= ledgerTotalPages || ledgerLoading" @click="goLedgerPage(ledgerTotalPages)">{{ translateUi('uiMessages.m4aa79629b562') }}</button>
            </div>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- 套餐购买大弹窗（独立Teleport确保最高层级） -->
  <Teleport to="body">
    <Transition name="purchase-modal">
      <div v-if="showPurchasePanel" class="purchase-modal-overlay" @click.self="closePurchasePanel">
        <div class="purchase-modal">
          <!-- 弹窗头部 -->
          <div class="purchase-modal-header">
            <h3>{{ translateUi('uiMessages.m13d30a975aae', { value1: (purchaseInfo?.action || translateUi('pointsType.purchase')) }) }}</h3>
            <button class="modal-close-btn" @click="closePurchasePanel">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 6L6 18M6 6l12 12"/>
              </svg>
            </button>
          </div>
          
          <!-- 弹窗内容 -->
          <div class="purchase-modal-body">
            
            <!-- 购买确认视图 -->

              <div class="purchase-content-grid">
                <!-- 左侧：套餐信息 -->
                <div class="purchase-left">
                  <div class="package-detail-card" v-if="selectedPackage">
                    <div class="package-detail-header">
                      <span class="package-detail-name">{{ selectedPackage.name }}</span>
                      <span v-if="purchaseInfo?.isCurrent" class="package-current-tag">{{ translateUi('packages.currentPlan') }}</span>
                    </div>
                    <div class="package-detail-price">
                      <span class="price-amount">{{ currencySymbol }}{{ (selectedPackage.price / 100).toFixed(0) }}</span>
                      <span class="price-unit">{{ translateUi('uiMessages.mb3a61e562ec9', { value1: (selectedPackage.duration_days) }) }}</span>
                    </div>
                    <div class="package-detail-features">
                      <div class="feature-item">
                        <span class="feature-icon">💎</span>
                        <span class="feature-text">{{ translateUi('uiMessages.md901f70479c8', { value1: (selectedPackage.points) }) }}</span>
                      </div>
                      <div class="feature-item">
                        <span class="feature-icon">⏱️</span>
                        <span class="feature-text">{{ translateUi('uiMessages.mffd9fcd5e618', { value1: (selectedPackage.duration_days) }) }}</span>
                      </div>
                      <div class="feature-item">
                        <span class="feature-icon">⚡</span>
                        <span class="feature-text">{{ translateUi('uiMessages.mf1eb4eb32522', { value1: (selectedPackage.concurrent_limit || 1) }) }}</span>
                      </div>
                    </div>
                    <p v-if="selectedPackage.description" class="package-detail-desc">
                      {{ selectedPackage.description }}
                    </p>
                  </div>
                </div>
                
                <!-- 右侧：支付信息 -->
                <div class="purchase-right">
                  <!-- 优惠券 -->
                  <div class="purchase-section">
                    <label class="section-label">{{ translateUi('uiMessages.m3e2581c8de38') }}</label>
                    <div class="coupon-input-row">
                      <input 
                        v-model="purchaseCouponCode" 
                        type="text" 
                        class="coupon-input"
                        :placeholder="translateUi('uiMessages.m065c34e84bf3')"
                        :disabled="!!appliedPurchaseCoupon"
                        @input="purchaseCouponCode = purchaseCouponCode.toUpperCase()"
                      />
                      <button 
                        v-if="!appliedPurchaseCoupon"
                        class="btn-coupon-apply" 
                        @click="applyPurchaseCoupon"
                        :disabled="!purchaseCouponCode.trim()"
                      >
                        {{ translateUi('directorStudio.inspector.apply') }}
                      </button>
                      <button 
                        v-else
                        class="btn-coupon-remove" 
                        @click="removePurchaseCoupon"
                      >
                        {{ translateUi('user.removeCoupon') }}
                      </button>
                    </div>
                    <div v-if="purchaseCouponError" class="coupon-error">{{ purchaseCouponError }}</div>
                    <div v-if="appliedPurchaseCoupon" class="coupon-success">
                      {{ translateUi('uiMessages.m7dcb7a1eef68', { value1: (formatMoney(purchaseCouponDiscount)) }) }}
                    </div>
                  </div>
                  
                  
                  <!-- 价格明细 -->
                  <div class="purchase-section">
                    <label class="section-label">{{ translateUi('uiMessages.me98fe367cec2') }}</label>
                    <div class="price-breakdown" v-if="purchaseInfo">
                      <div class="price-line">
                        <span>{{ translateUi('uiMessages.m91886a0922ef') }}</span>
                        <span>{{ formatMoney(purchaseInfo.totalAmount) }}</span>
                      </div>
                      <div v-if="purchaseInfo.couponDiscount > 0" class="price-line discount">
                        <span>{{ translateUi('uiMessages.m3e2581c8de38') }}</span>
                        <span>-{{ formatMoney(purchaseInfo.couponDiscount) }}</span>
                      </div>
                      <div class="price-line">
                        <span>{{ translateUi('packages.accountBalance') }}</span>
                        <span>{{ formatMoney(purchaseInfo.balance) }}</span>
                      </div>
                      <div v-if="purchaseInfo.balanceUsed > 0" class="price-line used">
                        <span>{{ translateUi('uiMessages.mf79076a7fdba') }}</span>
                        <span>-{{ formatMoney(purchaseInfo.balanceUsed) }}</span>
                      </div>
                      <div class="price-line final">
                        <span>{{ purchaseInfo.needOnlinePayment ? translateUi('uiMessages.mcb89a0f8aefb') : translateUi('uiMessages.m55c5630730c0') }}</span>
                        <span class="final-amount">
                          {{ purchaseInfo.needOnlinePayment 
                            ? formatMoney(purchaseInfo.needPay) 
                            : formatMoney(purchaseInfo.balanceUsed) }}
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  <!-- 错误提示 -->
                  <div v-if="purchaseError" class="purchase-error">{{ purchaseError }}</div>
                  
                  <!-- 提示信息 -->
                  <div class="purchase-hint">
                    <span v-if="purchaseInfo?.canPayWithBalance">{{ translateUi('uiMessages.m3fc55369baf2') }}</span>
                    <span v-else>{{ translateUi('uiMessages.me3531d4ba8a3', { value1: (formatMoney(purchaseInfo?.needPay || 0)) }) }}</span>
                  </div>
                </div>
              </div>

          </div>
          
          <!-- 弹窗底部 -->
          <div class="purchase-modal-footer">
            <button class="btn-modal-cancel" @click="closePurchasePanel">
              {{ translateUi('common.cancel') }}
            </button>
            <button 
              class="btn-modal-confirm"
              @click="confirmPurchase" 
              :disabled="purchaseLoading"
            >
              {{ purchaseLoading ? translateUi('common.processing') : (purchaseInfo?.needOnlinePayment ? translateUi('uiMessages.m8c76a0831445') : translateUi('packages.purchaseConfirm')) }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- 客服二维码弹窗 -->
  <Teleport to="body">
    <Transition name="modal-fade">
      <div 
        v-if="showSupportQrModal" 
        class="support-qr-modal-overlay"
        @click.self="closeSupportQrModal"
      >
        <div class="support-qr-modal">
          <div class="support-qr-header">
            <span>{{ t('user.contactSupport') }}</span>
            <button class="support-qr-close" @click="closeSupportQrModal">×</button>
          </div>
          <div class="support-qr-body">
            <img :src="supportQrImage" :alt="translateUi('uiMessages.m32fddbbf37d9')" class="support-qr-image" />
            <p class="support-qr-tip">{{ translateUi('uiMessages.m30e727236108') }}</p>
            <!-- 如果有链接也显示 -->
            <button 
              v-if="appSettings?.help_links?.contact_support"
              class="support-qr-link-btn"
              @click="() => { window.open(appSettings.help_links.contact_support, '_blank'); closeSupportQrModal(); }"
            >
              <svg class="link-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
              <span>{{ appSettings?.help_links?.contact_support_name || translateUi('uiMessages.m1857aa1f2171') }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
  
  <!-- 创建团队弹窗 -->
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showCreateTeamModal" class="modal-overlay" @click.self="showCreateTeamModal = false">
        <div class="modal-content team-modal">
          <div class="modal-header">
            <h3>{{ t('team.createTeamSpace') }}</h3>
            <button class="modal-close" @click="showCreateTeamModal = false">×</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label>{{ translateUi('uiMessages.m492fd0457fc4') }} <span class="required">*</span></label>
              <input 
                v-model="createTeamForm.name" 
                type="text" 
                :placeholder="translateUi('uiMessages.m4127bfb0be18')"
                maxlength="50"
                @keyup.enter="handleCreateTeam"
              />
            </div>
            <div class="form-group">
              <label>{{ translateUi('uiMessages.m37a4d7363635') }}</label>
              <textarea 
                v-model="createTeamForm.description" 
                :placeholder="translateUi('uiMessages.m5bf2e3bba4c7')"
                rows="3"
                maxlength="200"
              ></textarea>
            </div>
            <div v-if="createTeamError" class="error-message">{{ createTeamError }}</div>
          </div>
          <div class="modal-footer">
            <button class="btn-cancel" @click="showCreateTeamModal = false">{{ translateUi('common.cancel') }}</button>
            <button class="btn-confirm" @click="handleCreateTeam" :disabled="createTeamLoading">
              {{ createTeamLoading ? translateUi('uiMessages.m687d8f3ba99e') : translateUi('uiMessages.md2ec1c315266') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- 重命名团队弹窗 -->
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showRenameTeamModal" class="modal-overlay" @click.self="showRenameTeamModal = false">
        <div class="modal-content team-modal">
          <div class="modal-header">
            <h3>{{ translateUi('uiMessages.mf2bbfa46ef9d') }}</h3>
            <button class="modal-close" @click="showRenameTeamModal = false">×</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label>{{ translateUi('uiMessages.m492fd0457fc4') }} <span class="required">*</span></label>
              <input
                v-model="renameTeamForm.name"
                type="text"
                :placeholder="translateUi('uiMessages.mfe28a29d241e')"
                maxlength="50"
                @keyup.enter="handleRenameTeam"
              />
            </div>
            <div v-if="renameTeamError" class="error-message">{{ renameTeamError }}</div>
          </div>
          <div class="modal-footer">
            <button class="btn-cancel" @click="showRenameTeamModal = false">{{ translateUi('common.cancel') }}</button>
            <button class="btn-confirm" @click="handleRenameTeam" :disabled="renameTeamLoading">
              {{ renameTeamLoading ? translateUi('common.saving') : translateUi('common.confirm') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- 邀请成员弹窗 -->
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showInviteMemberModal" class="modal-overlay" @click.self="showInviteMemberModal = false">
        <div class="modal-content team-modal">
          <div class="modal-header">
            <h3>{{ translateUi('uiMessages.m51caebfb87fa', { value1: (editingTeam?.name) }) }}</h3>
            <button class="modal-close" @click="showInviteMemberModal = false">×</button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label>{{ translateUi('uiMessages.mec3091142182') }}</label>
              <input 
                v-model="inviteMemberForm.query" 
                type="text" 
                :placeholder="translateUi('uiMessages.m0340e57d5f98')"
                @input="handleSearchUsers(inviteMemberForm.query)"
              />
              <div v-if="inviteSearchLoading" class="search-loading">{{ translateUi('uiMessages.md2f4a2fda307') }}</div>
              <div v-else-if="inviteSearchResults.length > 0" class="search-results">
                <div 
                  v-for="user in inviteSearchResults" 
                  :key="user.id"
                  class="search-result-item"
                  @click="selectUserToInvite(user)"
                >
                  <div class="user-avatar-small">{{ user.username.charAt(0).toUpperCase() }}</div>
                  <div class="user-info-small">
                    <div class="username">{{ user.username }}</div>
                    <div class="email">{{ user.email }}</div>
                  </div>
                </div>
              </div>
              <div v-else-if="inviteMemberForm.query && inviteMemberForm.query.length >= 5 && !inviteSearchLoading" class="search-hint">
                {{ translateUi('uiMessages.m99a293dd9bf1') }}
              </div>
            </div>
            <div v-if="inviteMemberForm.selectedUser" class="selected-user">
              {{ translateUi('uiMessages.m33a8e0818ade') }} <strong>{{ inviteMemberForm.selectedUser.username }}</strong>
            </div>
            <div v-else-if="isValidEmail(inviteMemberForm.query)" class="selected-user email-invite">
              {{ translateUi('uiMessages.ma42b4ee785a3') }} <strong>{{ inviteMemberForm.query }}</strong>
            </div>
            <div class="form-group">
              <label>{{ translateUi('uiMessages.m5ec073971764') }}</label>
              <select v-model="inviteMemberForm.role">
                <option value="member">{{ translateUi('uiMessages.m6e6d6ddbb7c1') }}</option>
                <option value="admin">{{ translateUi('user.roleAdmin') }}</option>
              </select>
            </div>
            <div class="form-group">
              <label>{{ translateUi('uiMessages.m8b5e40b96964') }}</label>
              <input 
                v-model="inviteMemberForm.message" 
                type="text" 
                :placeholder="translateUi('uiMessages.mbed00a5b8cb6')"
                maxlength="100"
              />
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn-cancel" @click="showInviteMemberModal = false">{{ translateUi('common.cancel') }}</button>
            <button class="btn-confirm" @click="handleInviteMember" :disabled="inviteLoading || !canSendInvite()">
              {{ inviteLoading ? translateUi('auth.sending') : translateUi('uiMessages.m3a3bcf41a1ab') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>

  <!-- 成员管理弹窗 -->
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showMemberManageModal" class="modal-overlay" @click.self="showMemberManageModal = false">
        <div class="modal-content team-modal member-manage-modal">
          <div class="modal-header">
            <h3>{{ translateUi('uiMessages.m2a19b70c6a7b', { value1: (memberManageTeam?.name) }) }}</h3>
            <button class="modal-close" @click="showMemberManageModal = false">×</button>
          </div>
          <div class="modal-body">
            <div v-if="memberManageLoading" class="loading-hint">{{ translateUi('common.loading') }}</div>
            <div v-else-if="teamStore.teamMembers.value.length === 0" class="empty-hint">{{ translateUi('uiMessages.m51c54a24eb22') }}</div>
            <div v-else class="member-list">
              <div 
                v-for="member in teamStore.teamMembers.value" 
                :key="member.user_id"
                class="member-item"
              >
                <div class="member-info">
                  <div class="member-avatar">{{ member.username?.charAt(0).toUpperCase() || '?' }}</div>
                  <div class="member-details">
                    <div class="member-name">{{ member.username || member.email }}</div>
                    <div class="member-email">{{ member.email }}</div>
                  </div>
                </div>
                <div class="member-controls">
                  <!-- 角色选择器（不能修改自己，owner不能被修改） -->
                  <select 
                    v-if="member.role !== 'owner'"
                    class="role-select"
                    :value="member.role"
                    @change="handleChangeMemberRole(memberManageTeam, member.user_id, $event.target.value)"
                    :disabled="member.user_id === props.userInfo?.id"
                  >
                    <option value="admin">{{ translateUi('user.roleAdmin') }}</option>
                    <option value="member">{{ translateUi('uiMessages.m6e6d6ddbb7c1') }}</option>
                  </select>
                  <span v-else class="role-label owner">{{ translateUi('uiMessages.m43a7f4b4c5c8') }}</span>
                  <!-- 移除按钮（不能移除owner和自己） -->
                  <button 
                    v-if="member.role !== 'owner' && member.user_id !== props.userInfo?.id"
                    class="btn-remove-member"
                    @click="handleRemoveMember(memberManageTeam, member.user_id)"
                    :title="translateUi('uiMessages.md7e57c297a69')"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"/>
                      <line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn-cancel" @click="showMemberManageModal = false">{{ translateUi('common.close') }}</button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* 遮罩层 */
.profile-panel-overlay {
  position: fixed;
  inset: 0;
  z-index: 9998;
}

/* 面板主体 */
.profile-panel {
  position: fixed;
  width: 380px;
  max-height: calc(100vh - 120px);
  background: rgba(26, 26, 26, 0.98);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 20px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 头部 */
.panel-header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.user-avatar {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.2);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
  flex-shrink: 0;
}

.user-info {
  flex: 1;
  min-width: 0;
}

.user-name {
  margin: 0 0 4px 0;
  font-size: 18px;
  font-weight: 600;
  color: #fff;
}

.user-email {
  margin: 0;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.close-btn {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.6);
  font-size: 20px;
  cursor: pointer;
  transition: all 0.2s;
  flex-shrink: 0;
}

.close-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}

/* 快捷数据 */
.quick-stats {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 16px 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.quick-stats .stat-item {
  min-width: 0;
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px;
}

.quick-stats .stat-action {
  border: none;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.2s;
}

.quick-stats .stat-action:hover {
  background: rgba(255, 255, 255, 0.1);
}

.quick-stats .stat-action:focus-visible,
.quick-stats .recharge-entry-btn:focus-visible {
  outline: 2px solid var(--canvas-text-primary);
  outline-offset: 2px;
}

.quick-stats .balance-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.quick-stats .balance-actions > span {
  min-width: 0;
}

.quick-stats .recharge-entry-btn {
  flex-shrink: 0;
  padding: 4px 8px;
  border: none;
  border-radius: 6px;
  background: var(--canvas-text-primary);
  color: var(--canvas-bg-primary);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
  white-space: nowrap;
  cursor: pointer;
}

.quick-stats .recharge-entry-btn:hover {
  opacity: 0.85;
}

.quick-stats .stat-icon {
  grid-column: 1;
  grid-row: 1;
  width: 18px;
  height: 18px;
  color: rgba(255, 255, 255, 0.6);
}

.quick-stats .stat-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.quick-stats .stat-value {
  grid-column: 1 / -1;
  grid-row: 2;
  min-width: 0;
  font-size: 20px;
  line-height: 1.2;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  color: #fff;
}

.quick-stats .stat-label {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
  font-size: 12px;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.55);
}

.quick-stats .full-width,
.quick-stats .total-balance {
  grid-column: 1 / -1;
  grid-template-columns: 18px minmax(0, 1fr) minmax(0, 1.25fr);
}

.quick-stats .full-width .stat-value,
.quick-stats .total-balance .stat-value {
  grid-column: 3;
  grid-row: 1;
  text-align: right;
}

.quick-stats .total-balance {
  background: rgba(255, 255, 255, 0.08);
}

.quick-stats .balance-stat.full-width {
  grid-template-columns: 18px auto minmax(0, 1fr);
}

/* 导航菜单 */
.panel-nav {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  padding: 12px 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.nav-item {
  min-width: 0;
  min-height: 40px;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  padding: 10px 6px;
  border: 1px solid transparent;
  background: transparent;
  color: rgba(255, 255, 255, 0.55);
  border-radius: 8px;
  cursor: pointer;
  transition: background-color 0.2s, color 0.2s, border-color 0.2s;
  font-size: 13px;
  font-weight: 450;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.85);
}

.nav-item.active {
  background: rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.95);
  border: 1px solid rgba(255, 255, 255, 0.2);
}

.nav-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.nav-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.nav-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

/* 内容区域 */
.panel-content {
  flex: 1;
  overflow-y: auto;
  padding: 20px 24px;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.15) transparent;
}

.panel-content::-webkit-scrollbar {
  width: 6px;
}

.panel-content::-webkit-scrollbar-track {
  background: transparent;
}

.panel-content::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.12);
  border-radius: 3px;
}

.panel-content::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.22);
}

.content-section {
  animation: fadeIn 0.2s ease;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}

.section-title {
  margin: 0 0 16px 0;
  font-size: 14px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.5);
}

/* 签到卡片 */
.checkin-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  margin-bottom: 20px;
}

.checkin-days {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.85);
}

.checkin-btn {
  padding: 8px 16px;
  background: rgba(255, 255, 255, 0.15);
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.checkin-btn:hover:not(.disabled) {
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.35);
}

.checkin-btn.disabled {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.4);
  cursor: not-allowed;
}

/* 快捷操作 */
.quick-actions {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-bottom: 20px;
}

.action-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 8px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  color: rgba(255, 255, 255, 0.8);
  cursor: pointer;
  transition: all 0.2s;
  font-size: 12px;
}

.action-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.2);
}

.action-btn.primary {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.25);
  color: rgba(255, 255, 255, 0.95);
}

.action-btn.primary:hover {
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.35);
}

.action-icon {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.action-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

/* 套餐状态 */
.package-status {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
}

.package-badge {
  padding: 4px 10px;
  background: rgba(255, 255, 255, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.9);
}

.package-info {
  display: flex;
  flex-direction: column;
  font-size: 13px;
  color: #fff;
}

.expire-hint {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
}

/* 表单 */
.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  margin-bottom: 8px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
}

.form-group input,
.form-group textarea {
  width: 100%;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  color: #fff;
  font-size: 14px;
  transition: all 0.2s;
}

.form-group input:focus,
.form-group textarea:focus {
  outline: none;
  border-color: #667eea;
  background: rgba(102, 126, 234, 0.1);
}

.form-group textarea {
  resize: none;
}

/* 按钮 */
.btn-primary {
  padding: 12px 24px;
  background: rgba(255, 255, 255, 0.15);
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.95);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-primary:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.22);
  border-color: rgba(255, 255, 255, 0.35);
}

.btn-primary:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.btn-primary.full-width {
  width: 100%;
}

/* 套餐列表 */
.packages-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.package-card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  transition: all 0.2s;
}

.package-card:hover {
  border-color: rgba(255, 255, 255, 0.2);
}

.package-card.popular {
  border-color: rgba(102, 126, 234, 0.5);
  background: rgba(102, 126, 234, 0.1);
}

.package-header {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
}

.package-name {
  font-size: 15px;
  font-weight: 600;
  color: #fff;
}

.popular-badge {
  padding: 2px 8px;
  background: #667eea;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 700;
  color: white;
}

.package-price {
  text-align: right;
}

.package-price .price {
  font-size: 18px;
  font-weight: 700;
  color: #fff;
}

.package-price .unit {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
}

.package-points {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
}

.btn-purchase {
  padding: 8px 16px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 8px;
  color: #fff;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-purchase:hover:not(:disabled) {
  background: #667eea;
  border-color: #667eea;
}

.btn-purchase.disabled,
.btn-purchase:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.1);
}

/* 降级套餐卡片样式 */
.package-card.downgrade {
  opacity: 0.6;
  border-color: rgba(255, 255, 255, 0.05);
}

/* 续费按钮样式（当前套餐） */
.btn-purchase.current {
  background: rgba(16, 185, 129, 0.2);
  border-color: rgba(16, 185, 129, 0.5);
  color: #10b981;
}

.btn-purchase.current:hover:not(:disabled) {
  background: rgba(16, 185, 129, 0.3);
  border-color: rgba(16, 185, 129, 0.7);
}

/* 套餐悬浮状态 */
.package-card.hovered {
  border-color: rgba(102, 126, 234, 0.6);
  background: rgba(102, 126, 234, 0.15);
  transform: translateX(2px);
}

/* 套餐详情悬浮提示框 */
.package-tooltip {
  position: fixed;
  z-index: 10000;
  width: 280px;
  background: linear-gradient(145deg, rgba(35, 35, 45, 0.98) 0%, rgba(25, 25, 35, 0.98) 100%);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 16px;
  padding: 16px;
  box-shadow: 
    0 20px 40px rgba(0, 0, 0, 0.4),
    0 0 0 1px rgba(255, 255, 255, 0.05) inset;
  pointer-events: none;
}

.tooltip-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.tooltip-name {
  font-size: 16px;
  font-weight: 600;
  color: #fff;
}

.tooltip-badge {
  padding: 3px 8px;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 6px;
  font-size: 10px;
  font-weight: 700;
  color: white;
}

.tooltip-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.tooltip-desc {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
  line-height: 1.5;
  margin: 0;
}

.tooltip-details {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-item {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.8);
}

.detail-icon {
  font-size: 14px;
  width: 20px;
  text-align: center;
}

.detail-text strong {
  color: #fff;
  font-weight: 600;
}

.detail-item.price-highlight {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.detail-item.price-highlight strong {
  color: #667eea;
  font-size: 15px;
}

.tooltip-arrow {
  position: absolute;
  left: -6px;
  top: 24px;
  width: 12px;
  height: 12px;
  background: rgba(35, 35, 45, 0.98);
  border-left: 1px solid rgba(255, 255, 255, 0.15);
  border-bottom: 1px solid rgba(255, 255, 255, 0.15);
  transform: rotate(45deg);
}

/* 悬浮提示动画 */
.tooltip-fade-enter-active,
.tooltip-fade-leave-active {
  transition: all 0.2s ease;
}

.tooltip-fade-enter-from,
.tooltip-fade-leave-to {
  opacity: 0;
  transform: translateX(-10px);
}

/* 余额划转 */
.transfer-section {
  margin-bottom: 24px;
  padding-bottom: 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.transfer-hint {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 12px;
}

.transfer-form {
  display: flex;
  gap: 12px;
}

.transfer-form input {
  flex: 1;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  color: #fff;
  font-size: 14px;
}

.transfer-form input:focus {
  outline: none;
  border-color: #667eea;
}

/* 积分记录 */
.ledger-header {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) 74px auto;
  align-items: center;
  gap: 6px;
  margin-bottom: 12px;
}

.ledger-header .section-title {
  margin-bottom: 0;
  font-size: 13px;
  white-space: nowrap;
}

.ledger-header .ledger-total {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
  color: rgba(255, 255, 255, 0.45);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.ledger-header .ledger-page-size {
  width: 100%;
  height: 30px;
  padding: 0 18px 0 6px;
  background-position: right 4px center;
  background-size: 12px 12px;
  font-size: 11px;
}

.ledger-expand-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.85);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}

.ledger-expand-btn svg {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
}

.ledger-error {
  display: flex;
  align-items: center;
  flex-direction: column;
  gap: 12px;
  padding: 20px 0;
  color: #ef4444;
  font-size: 13px;
}

.ledger-details-overlay {
  position: fixed;
  inset: 0;
  z-index: 100010;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(6px);
}

.ledger-details-modal {
  --ledger-surface: #1c1c1e;
  --ledger-text: #f4f4f5;
  --ledger-muted: #a1a1aa;
  --ledger-border: rgba(255, 255, 255, 0.1);
  --ledger-secondary: #27272a;
  --ledger-hover: rgba(255, 255, 255, 0.04);
  display: flex;
  flex-direction: column;
  width: min(1040px, 100%);
  height: min(780px, calc(100dvh - 48px));
  overflow: hidden;
  border: 1px solid var(--ledger-border);
  border-radius: 20px;
  background: var(--ledger-surface);
  color: var(--ledger-text);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.3);
  outline: none;
}

.ledger-details-header,
.ledger-details-toolbar,
.ledger-details-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 auto;
  gap: 16px;
  padding: 20px 24px;
}

.ledger-details-header h3 {
  margin: 0 0 6px;
  font-size: 20px;
  font-weight: 600;
}

.ledger-details-header p {
  margin: 0;
  color: var(--ledger-muted);
  font-size: 13px;
}

.ledger-details-close {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 36px;
  height: 36px;
  border: 1px solid var(--ledger-border);
  border-radius: 10px;
  background: var(--ledger-secondary);
  color: var(--ledger-muted);
  cursor: pointer;
}

.ledger-details-close svg {
  width: 18px;
  height: 18px;
}

.ledger-details-toolbar {
  padding-top: 14px;
  padding-bottom: 14px;
  border-top: 1px solid var(--ledger-border);
  border-bottom: 1px solid var(--ledger-border);
  color: var(--ledger-muted);
  font-size: 13px;
}

.ledger-details-toolbar strong {
  color: var(--ledger-text);
  font-variant-numeric: tabular-nums;
}

.ledger-details-modal .ledger-controls,
.ledger-details-modal .ledger-page-info {
  color: var(--ledger-muted);
}

.ledger-details-modal .ledger-page-size,
.ledger-details-modal .ledger-page-btn {
  border-color: var(--ledger-border);
  background: var(--ledger-secondary);
  color: var(--ledger-text);
  color-scheme: dark;
  font-size: 12px;
}

.ledger-details-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
}

.ledger-details-state {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  min-height: 240px;
  color: var(--ledger-muted);
  font-size: 14px;
}

.ledger-details-state.ledger-error {
  color: #ef4444;
}

.ledger-details-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 13px;
  line-height: 1.6;
}

.ledger-details-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--ledger-surface);
  color: var(--ledger-muted);
  font-size: 12px;
  font-weight: 500;
}

.ledger-details-table th,
.ledger-details-table td {
  padding: 14px 16px;
  border-bottom: 1px solid var(--ledger-border);
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}

.ledger-details-table th:first-child,
.ledger-details-table td:first-child {
  padding-left: 24px;
}

.ledger-details-table th:nth-child(1) { width: 20%; }
.ledger-details-table th:nth-child(2) { width: 17%; }
.ledger-details-table th:nth-child(3) { width: 11%; }
.ledger-details-table th:nth-child(4) { width: 13%; }
.ledger-details-table th:nth-child(5) { width: 39%; }
.ledger-details-table tbody tr:hover { background: var(--ledger-hover); }
.ledger-details-time { color: var(--ledger-muted); font-size: 12px; }
.ledger-details-type { font-weight: 500; }
.ledger-details-params { margin-top: 6px; color: var(--ledger-muted); font-size: 12px; }
.ledger-details-task { margin-top: 6px; color: var(--ledger-muted); font-size: 12px; }
.ledger-details-table .ledger-amount { font-size: 14px; font-variant-numeric: tabular-nums; }
.ledger-details-modal .ledger-points-type { background: var(--ledger-secondary); color: var(--ledger-muted); }
.ledger-details-footer { border-top: 1px solid var(--ledger-border); padding-top: 16px; padding-bottom: 16px; }
.ledger-details-footer .ledger-pagination { margin-top: 0; gap: 8px; }

.ledger-expand-btn:hover,
.ledger-details-modal button:not(:disabled):hover {
  filter: brightness(1.2);
}

.ledger-expand-btn:focus-visible,
.ledger-details-modal button:focus-visible,
.ledger-details-modal select:focus-visible {
  outline: 2px solid #a78bfa;
  outline-offset: 3px;
}

:root.canvas-theme-light .ledger-details-modal {
  --ledger-surface: #fff;
  --ledger-text: #27272a;
  --ledger-muted: #62626e;
  --ledger-border: #e4e4e7;
  --ledger-secondary: #f4f4f5;
  --ledger-hover: #fafafa;
}

:root.canvas-theme-light .ledger-details-modal .ledger-page-size {
  color-scheme: light;
}

:root.canvas-theme-light .ledger-details-modal .ledger-amount.positive { color: #059669; }
:root.canvas-theme-light .ledger-details-modal .ledger-amount.negative { color: #dc2626; }
:root.canvas-theme-light .profile-panel .ledger-expand-btn { border-color: #e4e4e7; background: #f4f4f5; color: #3f3f46; }

@media (max-width: 640px) {
  .ledger-details-overlay { padding: 12px; }
  .ledger-details-modal { height: calc(100dvh - 24px); border-radius: 16px; }
  .ledger-details-header, .ledger-details-toolbar, .ledger-details-footer { padding: 16px; gap: 10px; }
  .ledger-details-header h3 { font-size: 18px; }
  .ledger-details-sort { display: none; }
  .ledger-details-table thead { display: none; }
  .ledger-details-table tbody { display: block; padding: 0 16px; }
  .ledger-details-table tr { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding: 16px 0; border-bottom: 1px solid var(--ledger-border); }
  .ledger-details-table td, .ledger-details-table td:first-child { display: block; padding: 0; border: 0; min-width: 0; }
  .ledger-details-table td::before { display: block; margin-bottom: 4px; content: attr(data-label); color: var(--ledger-muted); font-size: 11px; font-weight: 400; }
  .ledger-details-time, .ledger-details-description { grid-column: 1 / -1; }
  .ledger-details-footer { flex-wrap: wrap; }
  .ledger-details-footer .ledger-pagination { width: 100%; }
  .ledger-details-footer .ledger-page-btn { flex: 1; min-width: 0; }
}

.ledger-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  color: rgba(255, 255, 255, 0.45);
  font-size: 12px;
}

.ledger-page-size {
  height: 32px;
  padding: 0 28px 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.82);
}

.ledger-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ledger-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 10px;
}

.ledger-icon {
  width: 20px;
  height: 20px;
  color: rgba(255, 255, 255, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 2px;
}

.ledger-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.ledger-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.ledger-header-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.ledger-type {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.8);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ledger-points-type {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 1.4;
  color: rgba(255, 255, 255, 0.72);
  background: rgba(255, 255, 255, 0.08);
}

.ledger-time {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.4);
}

.ledger-desc {
  font-size: 11px;
  line-height: 1.35;
  color: rgba(255, 255, 255, 0.58);
  word-break: break-all;
}

.ledger-amount {
  font-size: 15px;
  font-weight: 600;
  flex: 0 0 auto;
  padding-top: 2px;
}

.ledger-amount.positive {
  color: #10b981;
}

.ledger-amount.negative {
  color: #ef4444;
}

.ledger-pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-top: 14px;
}

.ledger-page-btn {
  min-width: 72px;
  height: 34px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.78);
  cursor: pointer;
}

.ledger-page-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}

.ledger-page-info {
  color: rgba(255, 255, 255, 0.5);
  font-size: 12px;
}

/* 兑换表单 */
.voucher-form {
  display: flex;
  gap: 12px;
  margin-bottom: 16px;
}

.voucher-form input {
  flex: 1;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  color: #fff;
  font-size: 14px;
}

.voucher-form input:focus {
  outline: none;
  border-color: #667eea;
}

.msg-error {
  padding: 10px 14px;
  background: rgba(239, 68, 68, 0.2);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 8px;
  color: #ef4444;
  font-size: 13px;
  margin-bottom: 16px;
}

.msg-success {
  padding: 10px 14px;
  background: rgba(16, 185, 129, 0.2);
  border: 1px solid rgba(16, 185, 129, 0.3);
  border-radius: 8px;
  color: #10b981;
  font-size: 13px;
  margin-bottom: 16px;
}

.voucher-tips, .invite-tips {
  padding: 16px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  margin-top: 16px;
}

.voucher-tips h5, .invite-tips h5 {
  margin: 0 0 12px 0;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
}

.voucher-tips ul, .invite-tips ul {
  margin: 0;
  padding: 0 0 0 16px;
}

.voucher-tips li, .invite-tips li {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
  line-height: 1.8;
}

/* 邀请卡片 */
.invite-card {
  padding: 20px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 16px;
  text-align: center;
  margin-bottom: 20px;
}

.invite-card h4 {
  margin: 0 0 12px 0;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.6);
}

.invite-code {
  padding: 12px 20px;
  background: rgba(0, 0, 0, 0.3);
  border-radius: 10px;
  font-family: monospace;
  font-size: 20px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 2px;
  margin-bottom: 16px;
}

.invite-actions {
  display: flex;
  gap: 12px;
  justify-content: center;
}

.btn-copy {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 8px;
  color: #fff;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-copy:hover {
  background: rgba(255, 255, 255, 0.15);
}

.btn-icon {
  width: 14px;
  height: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.invite-stats {
  display: flex;
  gap: 24px;
  justify-content: center;
  margin-bottom: 20px;
}

.invite-stats .stat {
  text-align: center;
}

.invite-stats .stat-num {
  display: block;
  font-size: 28px;
  font-weight: 700;
  color: #fff;
}

.invite-stats .stat-label {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
}

/* 帮助列表 */
.help-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.help-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.help-item:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.15);
}

.help-icon {
  width: 22px;
  height: 22px;
  color: rgba(255, 255, 255, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
}

.help-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.help-text {
  flex: 1;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.8);
}

.help-arrow {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.4);
}

/* 新手引导设置 */
.settings-section {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.setting-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 12px;
}

.setting-item + .setting-item {
  margin-top: 8px;
}

.setting-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.setting-label {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.85);
  font-weight: 500;
}

.setting-desc {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
}

/* Toggle Switch */
.toggle-switch {
  position: relative;
  display: inline-block;
  width: 44px;
  height: 24px;
  flex-shrink: 0;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(255, 255, 255, 0.15);
  transition: all 0.3s ease;
  border-radius: 24px;
}

.toggle-slider:before {
  position: absolute;
  content: "";
  height: 18px;
  width: 18px;
  left: 3px;
  bottom: 3px;
  background-color: #fff;
  transition: all 0.3s ease;
  border-radius: 50%;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
}

.toggle-switch input:checked + .toggle-slider {
  background: rgba(255, 255, 255, 0.9);
}

.toggle-switch input:checked + .toggle-slider:before {
  transform: translateX(20px);
  background-color: #1a1a1a;
}

.toggle-switch:hover .toggle-slider {
  background: rgba(255, 255, 255, 0.25);
}

.toggle-switch input:checked:hover + .toggle-slider {
  background: #fff;
}

/* 连线样式设置 */
.edge-style-setting {
  margin-bottom: 12px;
}

.edge-style-options {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  margin-top: 8px;
}

.edge-style-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 12px 8px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.6);
  cursor: pointer;
  transition: all 0.2s;
}

.edge-style-btn:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.85);
}

.edge-style-btn.active {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.3);
  color: rgba(255, 255, 255, 0.95);
}

.edge-style-icon {
  width: 40px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.edge-style-icon svg {
  width: 100%;
  height: 100%;
}

.edge-style-label {
  font-size: 11px;
  font-weight: 500;
  text-align: center;
}

/* 空提示 */
.empty-hint {
  text-align: center;
  padding: 40px 20px;
  color: rgba(255, 255, 255, 0.4);
  font-size: 14px;
}

/* 底部 */
.panel-footer {
  padding: 16px 24px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.logout-btn {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.6);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.logout-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.85);
  border-color: rgba(255, 255, 255, 0.2);
}

.logout-icon {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.logout-icon :deep(svg) {
  width: 100%;
  height: 100%;
}

/* 充值面板 */
.recharge-panel {
  position: absolute;
  inset: 0;
  background: rgba(26, 26, 26, 0.98);
  border-radius: 20px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  overflow-x: hidden;
  /* 优化滚动体验 */
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.2) transparent;
}

.recharge-panel::-webkit-scrollbar {
  width: 6px;
}

.recharge-panel::-webkit-scrollbar-track {
  background: transparent;
}

.recharge-panel::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
}

.recharge-panel::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
}

/* 充值面板底部按钮 - 确保不被压缩 */
.recharge-panel .btn-primary.full-width {
  flex-shrink: 0;
  margin-top: auto;
  min-height: 44px;
}

.recharge-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.recharge-header h4 {
  margin: 0;
  font-size: 18px;
  color: #fff;
}

.recharge-amounts {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.amount-btn {
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.amount-btn:hover {
  border-color: rgba(255, 255, 255, 0.2);
}

.amount-btn.active {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.4);
  color: rgba(255, 255, 255, 0.95);
}

/* 充值卡片 - 黑白灰风格 V2 */
.card-btn-v2 {
  position: relative;
  padding: 12px 10px;
  background: linear-gradient(145deg, #2a2a2a, #1a1a1a);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  color: #fff;
  cursor: pointer;
  transition: all 0.3s ease;
  text-align: center;
  min-height: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.card-btn-v2:hover {
  background: linear-gradient(145deg, #3a3a3a, #2a2a2a);
  border-color: rgba(255, 255, 255, 0.2);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}

.card-btn-v2.active {
  background: linear-gradient(145deg, #404040, #303030);
  border-color: rgba(255, 255, 255, 0.4);
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.15);
}

/* 白色小星星标识 - 右上角 */
.bonus-star {
  position: absolute;
  top: 4px;
  right: 4px;
  color: #ffffff;
  font-size: 10px;
  text-shadow: 0 0 6px rgba(255, 255, 255, 0.5);
  opacity: 0.85;
  transition: all 0.25s ease;
  z-index: 2;
}

.card-btn-v2:hover .bonus-star {
  opacity: 0;
  transform: scale(0);
}

/* 金额样式 - 更小尺寸 */
.card-amount-v2 {
  font-size: 16px;
  font-weight: 600;
  color: #ffffff;
  letter-spacing: 0.3px;
  transition: all 0.25s ease;
}

.card-btn-v2.active .card-amount-v2 {
  color: #ffffff;
}

/* 奖励说明 - 默认隐藏，悬停时显示 */
.card-bonus-hover {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  padding: 4px 6px;
  background: rgba(60, 60, 60, 0.95);
  border-radius: 0 0 9px 9px;
  font-size: 10px;
  color: #d0d0d0;
  font-weight: 500;
  opacity: 0;
  transform: translateY(100%);
  transition: all 0.25s ease;
  white-space: nowrap;
}

.card-btn-v2:hover .card-bonus-hover {
  opacity: 1;
  transform: translateY(0);
}

/* 保留旧版卡片样式以兼容 */
.card-btn {
  position: relative;
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  color: #fff;
  cursor: pointer;
  transition: all 0.2s;
  text-align: center;
}

.card-btn:hover {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.08);
}

.card-btn.active {
  background: rgba(251, 191, 36, 0.15);
  border-color: rgba(251, 191, 36, 0.5);
}

/* 保留旧版奖励样式以兼容 */
.bonus-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  background: rgba(251, 191, 36, 0.2);
  border: 1px solid rgba(251, 191, 36, 0.4);
  border-radius: 50%;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
}

/* 保留旧版金额样式 */
.card-amount {
  font-size: 18px;
  font-weight: 700;
  color: #fff;
  margin-bottom: 4px;
}

/* 保留旧版奖励文本 */
.card-bonus {
  font-size: 12px;
  color: rgba(251, 191, 36, 0.9);
  font-weight: 500;
  margin-top: 4px;
}

/* 充值表单 */
.form-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-label {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
  font-weight: 500;
}

.form-input,
.form-select {
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  color: #fff;
  font-size: 14px;
  transition: all 0.2s;
}

.form-input:focus,
.form-select:focus {
  outline: none;
  border-color: rgba(255, 255, 255, 0.3);
  background: rgba(255, 255, 255, 0.08);
}

.form-input::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.form-input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.form-select {
  cursor: pointer;
}

/* 优惠券输入组 */
.coupon-input-group {
  display: flex;
  gap: 8px;
}

.coupon-input-group .form-input {
  flex: 1;
}

.btn-apply-coupon,
.btn-remove-coupon {
  padding: 12px 20px;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-apply-coupon {
  background: rgba(59, 130, 246, 0.9);
  color: #fff;
}

.btn-apply-coupon:hover:not(:disabled) {
  background: rgba(59, 130, 246, 1);
}

.btn-apply-coupon:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-remove-coupon {
  background: rgba(239, 68, 68, 0.9);
  color: #fff;
}

.btn-remove-coupon:hover {
  background: rgba(239, 68, 68, 1);
}

/* 价格信息 */
.price-info {
  padding: 16px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.price-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
}

.price-row.discount {
  color: rgba(34, 197, 94, 0.9);
}

.price-row.total {
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  font-size: 16px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
}

.total-price {
  font-size: 18px;
  color: rgba(251, 191, 36, 0.95);
}

/* 套餐购买面板 */
.purchase-panel {
  position: absolute;
  inset: 0;
  background: rgba(26, 26, 26, 0.98);
  border-radius: 20px;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  overflow-y: auto;
}

.purchase-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.purchase-header h4 {
  margin: 0;
  font-size: 18px;
  color: #fff;
}

/* 套餐信息摘要 */
.package-summary {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
}

.summary-label {
  color: rgba(255, 255, 255, 0.6);
}

.summary-value {
  color: rgba(255, 255, 255, 0.95);
  font-weight: 500;
}

.summary-value.highlight {
  color: #fbbf24;
  font-weight: 600;
}

/* 支付方式选择 */
.payment-methods {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.payment-method-item {
  flex: 1;
  min-width: 100px;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
  text-align: center;
}

.payment-method-item:hover {
  border-color: rgba(255, 255, 255, 0.2);
}

.payment-method-item.active {
  background: rgba(102, 126, 234, 0.2);
  border-color: rgba(102, 126, 234, 0.5);
}

.payment-method-item .method-name {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.85);
}

.hidden {
  display: none;
}

/* 价格汇总 */
.price-summary {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.price-summary .price-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
}

.price-summary .price-row.discount,
.price-summary .price-row.used {
  color: rgba(34, 197, 94, 0.9);
}

.price-summary .price-row.total {
  padding-top: 10px;
  margin-top: 6px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  font-size: 16px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
}

.price-summary .total-price {
  font-size: 20px;
  color: #fbbf24;
}

/* 购买提示 */
.purchase-tips {
  margin-top: 8px;
  padding: 12px;
  background: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.2);
  border-radius: 8px;
}

.purchase-tips p {
  margin: 0;
  font-size: 12px;
  color: rgba(59, 130, 246, 0.9);
}

/* 次要按钮 */
.btn-secondary {
  padding: 12px 24px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
  margin-top: 8px;
}

.btn-secondary:hover {
  background: rgba(255, 255, 255, 0.12);
  color: rgba(255, 255, 255, 0.9);
}

/* 内嵌支付 */
.payment-embed-container {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
}

.payment-embed-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  background: rgba(16, 185, 129, 0.15);
  border: 1px solid rgba(16, 185, 129, 0.3);
  border-radius: 10px;
  color: rgba(16, 185, 129, 0.95);
  font-size: 14px;
  font-weight: 500;
}

.payment-icon {
  font-size: 20px;
}

.payment-embed-frame {
  flex: 1;
  min-height: 300px;
  background: #fff;
  border-radius: 12px;
  overflow: hidden;
}

.payment-iframe {
  width: 100%;
  height: 100%;
  min-height: 300px;
  border: none;
}

.payment-embed-footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.payment-tip {
  margin: 0;
  text-align: center;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
}

/* 消息提示 */
.msg-error {
  padding: 10px 12px;
  background: rgba(239, 68, 68, 0.15);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 6px;
  color: rgba(239, 68, 68, 0.95);
  font-size: 13px;
}

.msg-success {
  padding: 10px 12px;
  background: rgba(34, 197, 94, 0.15);
  border: 1px solid rgba(34, 197, 94, 0.3);
  border-radius: 6px;
  color: rgba(34, 197, 94, 0.95);
  font-size: 13px;
}

/* 动画 */
.panel-enter-active,
.panel-leave-active {
  transition: all 0.3s ease;
}

.panel-enter-from,
.panel-leave-to {
  opacity: 0;
}

.panel-enter-from .profile-panel,
.panel-leave-to .profile-panel {
  transform: translateX(-20px);
  opacity: 0;
}

/* 自定义对话框 */
.custom-dialog-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.custom-dialog {
  width: 320px;
  background: rgba(32, 32, 32, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 16px;
  overflow: hidden;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
}

.dialog-header {
  padding: 20px 24px 0;
}

.dialog-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
  text-align: center;
}

.dialog-body {
  padding: 16px 24px 24px;
}

.dialog-message {
  margin: 0;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
  text-align: center;
  line-height: 1.6;
  white-space: pre-line;
}

.dialog-footer {
  display: flex;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.dialog-btn {
  flex: 1;
  padding: 14px;
  border: none;
  background: transparent;
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.dialog-btn.cancel {
  color: rgba(255, 255, 255, 0.6);
  border-right: 1px solid rgba(255, 255, 255, 0.1);
}

.dialog-btn.cancel:hover {
  background: rgba(255, 255, 255, 0.05);
  color: rgba(255, 255, 255, 0.8);
}

.dialog-btn.confirm {
  color: rgba(255, 255, 255, 0.95);
}

.dialog-btn.confirm:hover {
  background: rgba(255, 255, 255, 0.1);
}

/* 对话框动画 */
.dialog-enter-active,
.dialog-leave-active {
  transition: all 0.2s ease;
}

.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;
}

.dialog-enter-from .custom-dialog,
.dialog-leave-to .custom-dialog {
  transform: scale(0.9);
  opacity: 0;
}

/* ==================== 套餐购买大弹窗 ==================== */
.purchase-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.75);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 99999;
  padding: 20px;
}

.purchase-modal {
  width: 100%;
  max-width: 900px;
  max-height: calc(100vh - 40px);
  background: linear-gradient(145deg, rgba(32, 32, 38, 0.98) 0%, rgba(24, 24, 28, 0.98) 100%);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 24px;
  box-shadow: 0 32px 64px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05) inset;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.purchase-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24px 28px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.purchase-modal-header h3 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: #fff;
}

.modal-close-btn {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.6);
  cursor: pointer;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-close-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}

.modal-close-btn svg {
  width: 18px;
  height: 18px;
}

.purchase-modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 20px 24px;
}

.purchase-modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 20px 28px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

/* 内容网格布局 */
.purchase-content-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 28px;
}

/* 左侧套餐卡片 */
.purchase-left {
  display: flex;
  flex-direction: column;
}

.package-detail-card {
  background: linear-gradient(135deg, rgba(102, 126, 234, 0.15) 0%, rgba(118, 75, 162, 0.15) 100%);
  border: 1px solid rgba(102, 126, 234, 0.3);
  border-radius: 16px;
  padding: 24px;
  height: 100%;
}

.package-detail-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}

.package-detail-name {
  font-size: 22px;
  font-weight: 700;
  color: #fff;
}

.package-current-tag {
  padding: 4px 10px;
  background: rgba(16, 185, 129, 0.8);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  color: white;
}

.package-detail-price {
  margin-bottom: 20px;
}

.price-amount {
  font-size: 36px;
  font-weight: 800;
  color: #fbbf24;
}

.price-unit {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.5);
  margin-left: 4px;
}

.package-detail-features {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.feature-item {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 15px;
  color: rgba(255, 255, 255, 0.85);
}

.feature-icon {
  font-size: 18px;
  width: 24px;
  text-align: center;
}

.package-detail-desc {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  font-size: 14px;
  color: rgba(255, 255, 255, 0.6);
  line-height: 1.6;
}

/* 右侧支付信息 */
.purchase-right {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.purchase-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.section-label {
  font-size: 13px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.5);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

/* 优惠券输入 */
.coupon-input-row {
  display: flex;
  gap: 8px;
}

.coupon-input {
  flex: 1;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  color: #fff;
  font-size: 14px;
  transition: all 0.2s;
}

.coupon-input:focus {
  outline: none;
  border-color: rgba(102, 126, 234, 0.5);
  background: rgba(102, 126, 234, 0.1);
}

.coupon-input::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.coupon-input:disabled {
  opacity: 0.6;
}

.btn-coupon-apply,
.btn-coupon-remove {
  padding: 12px 20px;
  border: none;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-coupon-apply {
  background: rgba(102, 126, 234, 0.9);
  color: #fff;
}

.btn-coupon-apply:hover:not(:disabled) {
  background: #667eea;
}

.btn-coupon-apply:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.btn-coupon-remove {
  background: rgba(239, 68, 68, 0.8);
  color: #fff;
}

.btn-coupon-remove:hover {
  background: #ef4444;
}

.coupon-error {
  font-size: 13px;
  color: #ef4444;
}

.coupon-success {
  font-size: 13px;
  color: #10b981;
  font-weight: 500;
}

/* 支付方式 */
.payment-method-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.payment-method-option {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
}

.payment-method-option:hover {
  border-color: rgba(255, 255, 255, 0.2);
}

.payment-method-option.active {
  background: rgba(102, 126, 234, 0.15);
  border-color: rgba(102, 126, 234, 0.5);
}

.method-radio {
  width: 18px;
  height: 18px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-radius: 50%;
  position: relative;
  transition: all 0.2s;
}

.payment-method-option.active .method-radio {
  border-color: #667eea;
}

.payment-method-option.active .method-radio::after {
  content: '';
  position: absolute;
  inset: 3px;
  background: #667eea;
  border-radius: 50%;
}

.method-label {
  font-size: 15px;
  color: rgba(255, 255, 255, 0.85);
}

/* 价格明细 */
.price-breakdown {
  background: rgba(255, 255, 255, 0.04);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.price-line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
}

.price-line.discount,
.price-line.used {
  color: #10b981;
}

.price-line.final {
  margin-top: 8px;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  font-size: 16px;
  font-weight: 600;
  color: #fff;
}

.final-amount {
  font-size: 22px;
  font-weight: 700;
  color: #fbbf24;
}

/* 提示和错误 */
.purchase-error {
  padding: 12px 16px;
  background: rgba(239, 68, 68, 0.15);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 10px;
  color: #ef4444;
  font-size: 14px;
}

.purchase-hint {
  padding: 12px 16px;
  background: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.2);
  border-radius: 10px;
  font-size: 13px;
  color: rgba(59, 130, 246, 0.9);
}

/* 底部按钮 */
.btn-modal-cancel {
  padding: 14px 28px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-modal-cancel:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.btn-modal-confirm {
  padding: 14px 36px;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border: none;
  border-radius: 12px;
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  box-shadow: 0 4px 16px rgba(102, 126, 234, 0.4);
}

.btn-modal-confirm:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 6px 24px rgba(102, 126, 234, 0.5);
}

.btn-modal-confirm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

/* 等待支付视图 */
.payment-waiting-view,
.recharge-waiting-view {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 20px;
  text-align: center;
}

/* 充值等待视图小尺寸优化 */
.recharge-waiting-view {
  padding: 24px 16px;
}

.recharge-waiting-view .waiting-icon-container {
  width: 72px;
  height: 72px;
  margin-bottom: 16px;
}

.recharge-waiting-view .waiting-icon {
  width: 36px;
  height: 36px;
}

.recharge-waiting-view .waiting-title {
  font-size: 18px;
  margin-bottom: 6px;
}

.recharge-waiting-view .waiting-desc {
  font-size: 13px;
  margin-bottom: 16px;
}

.recharge-waiting-view .waiting-order-info {
  padding: 12px 16px;
  margin-bottom: 16px;
  min-width: auto;
}

.recharge-waiting-view .waiting-tips {
  padding: 10px 14px;
  margin-bottom: 16px;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: center;
}

.recharge-waiting-view .tip-number {
  width: 20px;
  height: 20px;
  font-size: 11px;
}

.recharge-waiting-view .tip-text {
  font-size: 11px;
}

.recharge-waiting-view .tip-arrow {
  font-size: 12px;
}

.recharge-waiting-view .waiting-actions {
  gap: 8px;
  max-width: 100%;
}

.recharge-waiting-view .btn-waiting-primary {
  padding: 12px 16px;
  font-size: 14px;
}

.recharge-waiting-view .btn-waiting-link,
.recharge-waiting-view .btn-waiting-cancel {
  padding: 10px 12px;
  font-size: 12px;
}

.waiting-icon-container {
  position: relative;
  width: 100px;
  height: 100px;
  margin-bottom: 24px;
}

.waiting-icon-bg {
  position: absolute;
  inset: 0;
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.2) 0%, rgba(59, 130, 246, 0.2) 100%);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.waiting-icon {
  width: 48px;
  height: 48px;
  color: #10b981;
}

.waiting-pulse {
  position: absolute;
  inset: -10px;
  border: 2px solid rgba(16, 185, 129, 0.4);
  border-radius: 50%;
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.15); opacity: 0.5; }
}

.waiting-title {
  margin: 0 0 8px 0;
  font-size: 24px;
  font-weight: 700;
  color: #fff;
}

.waiting-desc {
  margin: 0 0 28px 0;
  font-size: 15px;
  color: rgba(255, 255, 255, 0.6);
}

.waiting-order-info {
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 16px 24px;
  margin-bottom: 28px;
  min-width: 280px;
}

.order-info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
}

.order-info-row:not(:last-child) {
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.order-label {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);
}

.order-value {
  font-size: 15px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
}

.order-value.highlight {
  color: #fbbf24;
  font-size: 18px;
}

.waiting-tips {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 32px;
  padding: 16px 24px;
  background: rgba(59, 130, 246, 0.1);
  border: 1px solid rgba(59, 130, 246, 0.2);
  border-radius: 12px;
}

.tip-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tip-number {
  width: 24px;
  height: 24px;
  background: rgba(59, 130, 246, 0.8);
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
}

.tip-text {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.8);
  white-space: nowrap;
}

.tip-arrow {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.3);
}

.waiting-actions {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-width: 360px;
}

.btn-waiting-primary {
  width: 100%;
  padding: 16px 24px;
  background: linear-gradient(135deg, #10b981 0%, #059669 100%);
  border: none;
  border-radius: 12px;
  color: #fff;
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.btn-waiting-primary:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(16, 185, 129, 0.4);
}

.btn-waiting-primary:disabled {
  opacity: 0.7;
  cursor: wait;
}

.btn-loading-icon {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.btn-waiting-link {
  width: 100%;
  padding: 14px 24px;
  background: rgba(59, 130, 246, 0.15);
  border: 1px solid rgba(59, 130, 246, 0.3);
  border-radius: 10px;
  color: rgba(59, 130, 246, 0.95);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-waiting-link:hover {
  background: rgba(59, 130, 246, 0.25);
  border-color: rgba(59, 130, 246, 0.5);
}

.btn-waiting-cancel {
  width: 100%;
  padding: 12px 24px;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.4);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-waiting-cancel:hover {
  color: rgba(255, 255, 255, 0.7);
}

/* 弹窗动画 */
.purchase-modal-enter-active,
.purchase-modal-leave-active {
  transition: all 0.3s ease;
}

.purchase-modal-enter-from,
.purchase-modal-leave-to {
  opacity: 0;
}

.purchase-modal-enter-from .purchase-modal,
.purchase-modal-leave-to .purchase-modal {
  transform: scale(0.9) translateY(20px);
  opacity: 0;
}

/* 响应式 */
@media (max-width: 400px) {
  .panel-nav .nav-item {
    gap: 4px;
    padding: 10px 4px;
    font-size: 12px;
  }
}

@media (max-width: 640px) {
  .purchase-modal-overlay {
    padding: 20px;
  }
  
  .purchase-content-grid {
    grid-template-columns: 1fr;
    gap: 20px;
  }
  
  .purchase-modal {
    max-height: calc(100vh - 40px);
  }
  
  .package-detail-card {
    padding: 20px;
  }
  
  .price-amount {
    font-size: 28px;
  }
}

/* 小屏幕高度适配 - 确保内容可滚动 */
@media (max-height: 700px) {
  .profile-panel {
    max-height: calc(100vh - 60px);
  }
  
  .recharge-panel {
    padding: 16px;
    gap: 10px;
  }
  
  .recharge-panel .form-section {
    gap: 6px;
  }
  
  .recharge-panel .form-label {
    font-size: 12px;
  }
  
  .recharge-panel .form-input,
  .recharge-panel .form-select {
    padding: 10px 12px;
    font-size: 13px;
  }
  
  .recharge-panel .amount-btn {
    padding: 12px;
    font-size: 14px;
  }
  
  .recharge-panel .price-info {
    padding: 12px;
  }
  
  .recharge-panel .btn-primary.full-width {
    padding: 12px 16px;
    font-size: 14px;
  }
  
  .purchase-modal {
    max-height: calc(100vh - 30px);
  }
  
  .purchase-modal-body {
    padding: 16px;
  }
  
  .purchase-modal-footer {
    padding: 16px;
  }
}

/* 超小屏幕高度适配 */
@media (max-height: 550px) {
  .profile-panel {
    max-height: calc(100vh - 40px);
  }
  
  .recharge-panel {
    padding: 12px;
    gap: 8px;
  }
  
  .recharge-panel .recharge-header h4 {
    font-size: 16px;
  }
  
  .recharge-panel .recharge-amounts {
    gap: 8px;
  }
  
  .recharge-panel .amount-btn {
    padding: 10px;
    font-size: 13px;
  }
  
  .recharge-panel .card-btn-v2 {
    min-height: 40px;
    padding: 8px;
  }
  
  .recharge-panel .card-amount-v2 {
    font-size: 14px;
  }
  
  .purchase-modal {
    max-height: calc(100vh - 20px);
  }
  
  .purchase-modal-header {
    padding: 16px 20px;
  }
  
  .purchase-modal-header h3 {
    font-size: 18px;
  }
}

/* 宽屏但矮屏幕适配（如超宽显示器） */
@media (min-width: 1200px) and (max-height: 800px) {
  .purchase-modal {
    max-width: 800px;
    max-height: calc(100vh - 60px);
  }
  
  .purchase-content-grid {
    gap: 16px;
  }
  
  .package-detail-features {
    gap: 8px;
  }
}

/* 套餐购买弹窗 - 矮屏幕适配 */
@media (max-height: 650px) {
  .purchase-modal {
    max-height: calc(100vh - 20px);
    border-radius: 16px;
  }
  
  .purchase-modal-header {
    padding: 14px 20px;
  }
  
  .purchase-modal-header h3 {
    font-size: 16px;
  }
  
  .purchase-modal-body {
    padding: 12px 16px;
  }
  
  .purchase-content-grid {
    gap: 16px;
  }
  
  .package-detail-card {
    padding: 14px;
  }
  
  .package-detail-name {
    font-size: 16px;
  }
  
  .price-amount {
    font-size: 24px;
  }
  
  .feature-item {
    font-size: 13px;
    gap: 6px;
  }
  
  .purchase-section {
    margin-bottom: 12px;
  }
  
  .section-label {
    font-size: 12px;
    margin-bottom: 6px;
  }
  
  .price-breakdown {
    padding: 10px;
  }
  
  .price-line {
    font-size: 13px;
    padding: 4px 0;
  }
  
  .purchase-modal-footer {
    padding: 12px 16px;
  }
  
  .btn-modal-cancel,
  .btn-modal-confirm {
    padding: 10px 20px;
    font-size: 14px;
  }
  
  /* 等待支付视图紧凑化 */
  .payment-waiting-view,
  .recharge-waiting-view {
    padding: 20px 16px;
  }
  
  .waiting-icon-bg {
    width: 50px;
    height: 50px;
  }
  
  .waiting-title {
    font-size: 18px;
    margin-top: 12px;
  }
  
  .waiting-desc {
    font-size: 13px;
  }
  
  .waiting-order-info {
    padding: 12px;
    margin: 12px 0;
  }
  
  .waiting-tips {
    margin: 12px 0;
    gap: 8px;
  }
  
  .tip-number {
    width: 20px;
    height: 20px;
    font-size: 11px;
  }
  
  .tip-text {
    font-size: 12px;
  }
  
  .waiting-actions {
    gap: 8px;
  }
  
  .btn-waiting-primary {
    padding: 10px 20px;
    font-size: 14px;
  }
}

/* 超矮屏幕 - 强制紧凑布局 */
@media (max-height: 500px) {
  .purchase-modal {
    max-height: 100vh;
    border-radius: 0;
  }
  
  .purchase-modal-overlay {
    padding: 0;
  }
  
  .purchase-content-grid {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  
  .purchase-modal-header {
    padding: 10px 16px;
  }
  
  .purchase-modal-body {
    padding: 10px 12px;
  }
  
  .purchase-modal-footer {
    padding: 10px 12px;
  }
}

/* 客服二维码弹窗 */
.support-qr-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
}

.support-qr-modal {
  background: rgba(30, 30, 30, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  min-width: 300px;
  max-width: 360px;
  overflow: hidden;
}

.support-qr-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.9);
  font-size: 16px;
  font-weight: 500;
}

.support-qr-close {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.6);
  cursor: pointer;
  border-radius: 6px;
  font-size: 20px;
  transition: all 0.2s;
}

.support-qr-close:hover {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.9);
}

.support-qr-body {
  padding: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}

.support-qr-image {
  width: 200px;
  height: 200px;
  object-fit: contain;
  border-radius: 8px;
  background: white;
  padding: 8px;
}

.support-qr-tip {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
  margin: 0;
}

.support-qr-link-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  background: rgba(59, 130, 246, 0.2);
  border: 1px solid rgba(59, 130, 246, 0.3);
  border-radius: 8px;
  color: rgba(59, 130, 246, 1);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
}

.support-qr-link-btn:hover {
  background: rgba(59, 130, 246, 0.3);
  border-color: rgba(59, 130, 246, 0.5);
}

.support-qr-link-btn .link-icon {
  width: 16px;
  height: 16px;
}

/* 弹窗淡入淡出动画 */
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: opacity 0.3s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}

/* ==================== 空间切换器样式 ==================== */
.space-switcher-section {
  padding: 12px 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  position: relative;
}

.current-space {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.06);
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.current-space:hover {
  background: rgba(255, 255, 255, 0.1);
}

.current-space .space-icon {
  font-size: 16px;
}

.current-space .space-name {
  flex: 1;
  font-size: 14px;
  font-weight: 500;
  color: var(--canvas-text-primary, #f8fafc);
}

.current-space .dropdown-arrow {
  font-size: 10px;
  color: rgba(255, 255, 255, 0.5);
  transition: transform 0.2s ease;
}

.space-dropdown {
  position: absolute;
  left: 24px;
  right: 24px;
  top: 100%;
  margin-top: 4px;
  background: rgba(30, 30, 30, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
  z-index: 100;
  overflow: hidden;
}

.space-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  cursor: pointer;
  color: rgba(255, 255, 255, 0.9);
  transition: background 0.15s ease;
}

.space-option:hover {
  background: rgba(255, 255, 255, 0.08);
}

.space-option.active {
  background: rgba(251, 191, 36, 0.15);
}

.space-option .space-icon {
  font-size: 14px;
}

.space-option .team-name {
  flex: 1;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.9);
}

.space-option .team-meta {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.4);
}

.space-option .check-mark {
  color: #FBBF24;
  font-weight: bold;
}

.space-option.create-team {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.8);
}

.space-option.create-team:hover {
  color: rgba(255, 255, 255, 0.95);
}

.space-option.invitations {
  color: #60A5FA;
}

.space-option .invite-badge {
  background: #EF4444;
  color: white;
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 10px;
  font-weight: 600;
}

.space-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.08);
  margin: 4px 0;
}

/* ==================== 导航菜单徽章 ==================== */
.nav-item {
  position: relative;
}

.nav-badge {
  position: absolute;
  top: -6px;
  right: -4px;
  background: #EF4444;
  color: white;
  font-size: 10px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
}

/* ==================== 团队管理页面样式 ==================== */
.teams-section {
  padding: 0 !important;
}

.invitations-section {
  padding: 16px 20px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(251, 191, 36, 0.05);
}

.invitation-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 12px;
}

.invitation-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.06);
}

.invitation-info {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}

.invitation-info .team-avatar {
  font-size: 24px;
}

.invitation-details {
  flex: 1;
  min-width: 0;
}

.invitation-details .team-name {
  font-weight: 600;
  color: rgba(255, 255, 255, 0.9);
  margin-bottom: 2px;
}

.invitation-details .inviter-info {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
}

.invitation-details .invite-message {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.6);
  font-style: italic;
  margin-top: 4px;
}

.invitation-actions {
  display: flex;
  gap: 8px;
}

.btn-accept {
  padding: 6px 12px;
  background: #FBBF24;
  color: #000;
  border: none;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-accept:hover {
  background: #F59E0B;
}

.btn-reject {
  padding: 6px 12px;
  background: transparent;
  color: rgba(255, 255, 255, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-reject:hover {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.9);
}

.my-teams-section {
  padding: 16px 20px;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.btn-create-team {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(8px);
  color: rgba(255, 255, 255, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-create-team:hover {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.25);
  color: rgba(255, 255, 255, 0.95);
}

.empty-teams {
  text-align: center;
  padding: 40px 20px;
  color: rgba(255, 255, 255, 0.5);
}

.empty-teams .hint {
  font-size: 12px;
  margin-top: 8px;
  color: rgba(255, 255, 255, 0.35);
}

.team-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.team-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  transition: all 0.2s ease;
}

.team-card:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.1);
}

.team-card.active {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.08);
}

.team-card-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.team-avatar-large {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.75);
  flex-shrink: 0;
}

.team-details {
  flex: 1;
  min-width: 0;
}

.team-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 2px;
}

.team-name-row .team-name {
  font-weight: 600;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.92);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.team-details .team-meta {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
}

/* 角色标签 - 简约风格 */
.role-tag {
  font-size: 10px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 4px;
  flex-shrink: 0;
}

.role-tag.role-owner {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.75);
}

.role-tag.role-admin {
  background: rgba(255, 255, 255, 0.06);
  color: rgba(255, 255, 255, 0.6);
}

.role-tag.role-member {
  background: rgba(255, 255, 255, 0.04);
  color: rgba(255, 255, 255, 0.5);
}

/* 团队操作按钮行 */
.team-card-actions {
  display: flex;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
}

.team-details .team-description {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.4);
  margin-top: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.btn-team-action {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s ease;
  color: rgba(255, 255, 255, 0.55);
}

.btn-team-action span {
  font-weight: 500;
}

.btn-team-action:hover {
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.8);
}

.btn-team-action.danger {
  color: rgba(255, 255, 255, 0.45);
}

.btn-team-action.danger:hover {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.2);
  color: rgba(239, 68, 68, 0.85);
}

/* ==================== 团队弹窗样式 ==================== */
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 99999;
}

.modal-content {
  background: rgba(26, 26, 26, 0.98);
  backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 16px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

/* 弹窗动画 */
.modal-enter-active,
.modal-leave-active {
  transition: all 0.25s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .modal-content,
.modal-leave-to .modal-content {
  transform: scale(0.95) translateY(-10px);
}

.modal-enter-active .modal-content,
.modal-leave-active .modal-content {
  transition: transform 0.25s ease;
}

.team-modal {
  width: 400px;
  max-width: 90vw;
}

.team-modal .modal-header {
  padding: 20px 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.team-modal .modal-header h3 {
  font-size: 16px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.95);
  margin: 0;
}

.team-modal .modal-close {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  color: rgba(255, 255, 255, 0.5);
  font-size: 20px;
  cursor: pointer;
  border-radius: 6px;
  transition: all 0.15s ease;
}

.team-modal .modal-close:hover {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.9);
}

.team-modal .modal-body {
  padding: 20px 24px;
}

.team-modal .form-group {
  margin-bottom: 16px;
}

.team-modal .form-group label {
  display: block;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
  margin-bottom: 8px;
}

.team-modal .form-group label .required {
  color: #EF4444;
}

.team-modal .form-group input,
.team-modal .form-group textarea,
.team-modal .form-group select {
  width: 100%;
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 14px;
  transition: all 0.15s ease;
}

.team-modal .form-group input:focus,
.team-modal .form-group textarea:focus,
.team-modal .form-group select:focus {
  outline: none;
  border-color: rgba(251, 191, 36, 0.5);
  background: rgba(255, 255, 255, 0.08);
}

.team-modal .form-group textarea {
  resize: vertical;
  min-height: 80px;
}

.team-modal .error-message {
  color: #EF4444;
  font-size: 13px;
  margin-top: 8px;
}

.team-modal .modal-footer {
  padding: 16px 24px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}

.team-modal .btn-cancel {
  padding: 10px 20px;
  background: transparent;
  color: rgba(255, 255, 255, 0.7);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 8px;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.team-modal .btn-cancel:hover {
  background: rgba(255, 255, 255, 0.1);
}

.team-modal .btn-confirm {
  padding: 10px 20px;
  background: #FBBF24;
  color: #000;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.team-modal .btn-confirm:hover:not(:disabled) {
  background: #F59E0B;
}

.team-modal .btn-confirm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* ==================== 成员管理弹窗样式 ==================== */
.member-manage-modal {
  max-width: 480px;
}

.member-manage-modal .modal-body {
  max-height: 400px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.15) transparent;
}

.member-manage-modal .modal-body::-webkit-scrollbar {
  width: 5px;
}

.member-manage-modal .modal-body::-webkit-scrollbar-track {
  background: transparent;
}

.member-manage-modal .modal-body::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.12);
  border-radius: 3px;
}

.member-manage-modal .modal-body::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.22);
}

.member-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.member-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  transition: all 0.15s ease;
}

.member-item:hover {
  background: rgba(255, 255, 255, 0.06);
  border-color: rgba(255, 255, 255, 0.12);
}

.member-info {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}

.member-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.15);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.8);
  flex-shrink: 0;
}

.member-details {
  flex: 1;
  min-width: 0;
}

.member-name {
  font-size: 14px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-email {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.role-select {
  padding: 6px 10px;
  font-size: 12px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.8);
  cursor: pointer;
  transition: all 0.15s ease;
}

.role-select:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.1);
  border-color: rgba(255, 255, 255, 0.2);
}

.role-select:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.role-label {
  padding: 6px 10px;
  font-size: 12px;
  border-radius: 6px;
  font-weight: 500;
}

.role-label.owner {
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.18);
}

.btn-remove-member {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-remove-member:hover {
  background: rgba(239, 68, 68, 0.15);
  border-color: rgba(239, 68, 68, 0.3);
  color: #EF4444;
}

.loading-hint {
  text-align: center;
  padding: 30px;
  color: rgba(255, 255, 255, 0.5);
  font-size: 14px;
}

/* 搜索结果 */
.search-results {
  position: absolute;
  left: 0;
  right: 0;
  top: 100%;
  margin-top: 4px;
  background: rgba(30, 30, 30, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
  max-height: 200px;
  overflow-y: auto;
  z-index: 10;
}

.search-result-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  cursor: pointer;
  transition: background 0.15s ease;
}

.search-result-item:hover {
  background: rgba(255, 255, 255, 0.08);
}

.user-avatar-small {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.8);
}

.user-info-small .username {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.9);
}

.user-info-small .email {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.5);
}

.search-loading {
  padding: 10px 12px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
}

.selected-user {
  padding: 10px 14px;
  background: rgba(251, 191, 36, 0.1);
  border: 1px solid rgba(251, 191, 36, 0.2);
  border-radius: 8px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.8);
  margin-bottom: 16px;
}

.selected-user strong {
  color: #FBBF24;
}

.selected-user.email-invite {
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.2);
}

.selected-user.email-invite strong {
  color: #3B82F6;
}

.search-hint {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
  padding: 8px 0;
}

:root.canvas-theme-light .search-hint {
  color: rgba(0, 0, 0, 0.5);
}

/* 亮色主题适配 */
:root.canvas-theme-light .space-switcher-section {
  border-bottom-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .current-space {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .current-space:hover {
  background: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .current-space .space-name {
  color: var(--canvas-text-primary, #1c1917);
}

:root.canvas-theme-light .space-dropdown {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .space-option {
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .space-option:hover {
  background: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .space-option .team-name {
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .space-option .team-meta {
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .btn-create-team {
  background: rgba(0, 0, 0, 0.05);
  color: rgba(0, 0, 0, 0.7);
  border-color: rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .btn-create-team:hover {
  background: rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.9);
  border-color: rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .space-option.create-team {
  color: rgba(0, 0, 0, 0.7);
}

:root.canvas-theme-light .space-option.create-team:hover {
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .team-card {
  background: rgba(0, 0, 0, 0.02);
  border-color: rgba(0, 0, 0, 0.05);
}

:root.canvas-theme-light .team-card:hover {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .team-card.active {
  border-color: rgba(0, 0, 0, 0.15);
  background: rgba(0, 0, 0, 0.05);
}

:root.canvas-theme-light .team-name-row .team-name {
  color: rgba(0, 0, 0, 0.85);
}

:root.canvas-theme-light .team-details .team-meta {
  color: rgba(0, 0, 0, 0.45);
}

:root.canvas-theme-light .role-tag.role-owner {
  background: rgba(0, 0, 0, 0.07);
  color: rgba(0, 0, 0, 0.7);
}

:root.canvas-theme-light .role-tag.role-admin {
  background: rgba(0, 0, 0, 0.05);
  color: rgba(0, 0, 0, 0.55);
}

:root.canvas-theme-light .role-tag.role-member {
  background: rgba(0, 0, 0, 0.03);
  color: rgba(0, 0, 0, 0.45);
}

:root.canvas-theme-light .team-avatar-large {
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.08);
  color: rgba(0, 0, 0, 0.65);
}

:root.canvas-theme-light .team-card-actions {
  border-top-color: rgba(0, 0, 0, 0.04);
}

:root.canvas-theme-light .btn-team-action {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .btn-team-action:hover {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.12);
  color: rgba(0, 0, 0, 0.75);
}

:root.canvas-theme-light .btn-team-action.danger:hover {
  background: rgba(220, 38, 38, 0.08);
  border-color: rgba(220, 38, 38, 0.18);
  color: rgba(220, 38, 38, 0.85);
}

:root.canvas-theme-light .modal-content {
  background: rgba(255, 255, 255, 0.98);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .team-modal .modal-header h3 {
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .team-modal .modal-header {
  border-bottom-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .team-modal .modal-close {
  color: rgba(0, 0, 0, 0.5);
}

:root.canvas-theme-light .team-modal .modal-close:hover {
  background: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .team-modal .form-group label {
  color: rgba(0, 0, 0, 0.7);
}

:root.canvas-theme-light .team-modal .form-group input,
:root.canvas-theme-light .team-modal .form-group textarea,
:root.canvas-theme-light .team-modal .form-group select {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.9);
}

:root.canvas-theme-light .team-modal .modal-footer {
  border-top-color: rgba(0, 0, 0, 0.08);
}

:root.canvas-theme-light .team-modal .btn-cancel {
  color: rgba(0, 0, 0, 0.7);
  border-color: rgba(0, 0, 0, 0.2);
}

:root.canvas-theme-light .team-modal .btn-cancel:hover {
  background: rgba(0, 0, 0, 0.06);
}

/* 成员管理弹窗浅色主题 */
:root.canvas-theme-light .member-item {
  background: rgba(0, 0, 0, 0.02);
  border-color: rgba(0, 0, 0, 0.06);
}

:root.canvas-theme-light .member-item:hover {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .member-avatar {
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.7);
}

:root.canvas-theme-light .member-name {
  color: rgba(0, 0, 0, 0.85);
}

:root.canvas-theme-light .member-email {
  color: rgba(0, 0, 0, 0.45);
}

:root.canvas-theme-light .role-select {
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.1);
  color: rgba(0, 0, 0, 0.75);
}

:root.canvas-theme-light .role-select:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.08);
  border-color: rgba(0, 0, 0, 0.15);
}

:root.canvas-theme-light .role-label.owner {
  background: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.8);
  border-color: rgba(0, 0, 0, 0.12);
}

:root.canvas-theme-light .btn-remove-member {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.06);
  color: rgba(0, 0, 0, 0.45);
}

:root.canvas-theme-light .btn-remove-member:hover {
  background: rgba(239, 68, 68, 0.1);
  border-color: rgba(239, 68, 68, 0.25);
  color: #DC2626;
}

/* 成员管理弹窗滚动条浅色主题 */
:root.canvas-theme-light .member-manage-modal .modal-body::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
}

:root.canvas-theme-light .member-manage-modal .modal-body::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.2);
}
</style>

<!-- 白昼模式样式（非 scoped） -->
<style>
/* ========================================
   UserProfilePanel 白昼模式样式适配
   ======================================== */

/* 面板背景 */
:root.canvas-theme-light .profile-panel {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 
    0 20px 60px rgba(0, 0, 0, 0.12),
    0 0 0 1px rgba(0, 0, 0, 0.03) inset !important;
}

/* 头部 */
:root.canvas-theme-light .profile-panel .panel-header {
  border-bottom-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .user-avatar {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
}

:root.canvas-theme-light .profile-panel .user-name {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .user-level {
  background: rgba(99, 102, 241, 0.1) !important;
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .close-btn {
  color: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .profile-panel .close-btn:hover {
  background: rgba(0, 0, 0, 0.06) !important;
  color: #1c1917 !important;
}

/* 积分信息 */
:root.canvas-theme-light .profile-panel .points-section {
  background: linear-gradient(135deg, rgba(99, 102, 241, 0.05) 0%, rgba(139, 92, 246, 0.03) 100%) !important;
  border-color: rgba(99, 102, 241, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .points-label {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .profile-panel .points-value {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .points-detail {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .points-icon {
  color: #f59e0b !important;
}

/* 余额信息 */
:root.canvas-theme-light .profile-panel .balance-section {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .balance-label {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .profile-panel .balance-value {
  color: #1c1917 !important;
}

/* 菜单项 */
:root.canvas-theme-light .profile-panel .menu-section {
  border-top-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .menu-item {
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .profile-panel .menu-item:hover {
  background: rgba(0, 0, 0, 0.04) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .menu-item.active {
  background: rgba(99, 102, 241, 0.08) !important;
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .menu-item svg {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .menu-item:hover svg,
:root.canvas-theme-light .profile-panel .menu-item.active svg {
  color: currentColor !important;
}

:root.canvas-theme-light .profile-panel .menu-divider {
  background: rgba(0, 0, 0, 0.06) !important;
}

/* 内容区 */
:root.canvas-theme-light .profile-panel .panel-content {
  background: transparent !important;
}

:root.canvas-theme-light .profile-panel .panel-content::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.02) !important;
}

:root.canvas-theme-light .profile-panel .panel-content::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .panel-content::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.2) !important;
}

/* 子面板标题 */
:root.canvas-theme-light .profile-panel .section-title {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .section-desc {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 余额划转区域 - 浅色模式 */
:root.canvas-theme-light .profile-panel .transfer-section {
  border-bottom-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .transfer-hint {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .transfer-form input {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .transfer-form input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

:root.canvas-theme-light .profile-panel .transfer-form input:focus {
  border-color: #6366f1 !important;
  background: rgba(99, 102, 241, 0.03) !important;
}

/* 卡片样式 */
:root.canvas-theme-light .profile-panel .card,
:root.canvas-theme-light .profile-panel .info-card,
:root.canvas-theme-light .profile-panel .stat-card {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .card:hover {
  background: rgba(0, 0, 0, 0.04) !important;
}

:root.canvas-theme-light .profile-panel .card-title,
:root.canvas-theme-light .profile-panel .stat-label {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .profile-panel .card-value,
:root.canvas-theme-light .profile-panel .stat-value {
  color: #1c1917 !important;
}

/* 输入框 */
:root.canvas-theme-light .profile-panel input,
:root.canvas-theme-light .profile-panel textarea,
:root.canvas-theme-light .profile-panel select {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel input:focus,
:root.canvas-theme-light .profile-panel textarea:focus,
:root.canvas-theme-light .profile-panel select:focus {
  border-color: rgba(99, 102, 241, 0.4) !important;
  background: rgba(0, 0, 0, 0.03) !important;
}

:root.canvas-theme-light .profile-panel input::placeholder,
:root.canvas-theme-light .profile-panel textarea::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

/* 按钮 */
:root.canvas-theme-light .profile-panel .primary-btn {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
  color: #fff !important;
}

:root.canvas-theme-light .profile-panel .primary-btn:hover {
  box-shadow: 0 4px 15px rgba(99, 102, 241, 0.35) !important;
}

:root.canvas-theme-light .profile-panel .secondary-btn {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.7) !important;
}

:root.canvas-theme-light .profile-panel .secondary-btn:hover {
  background: rgba(0, 0, 0, 0.08) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .danger-btn {
  background: rgba(239, 68, 68, 0.08) !important;
  color: #ef4444 !important;
}

:root.canvas-theme-light .profile-panel .danger-btn:hover {
  background: rgba(239, 68, 68, 0.15) !important;
}

/* 底部退出登录按钮 */
:root.canvas-theme-light .profile-panel .panel-footer {
  border-top-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .logout-btn {
  background: transparent !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .profile-panel .logout-btn:hover {
  background: rgba(239, 68, 68, 0.08) !important;
  border-color: rgba(239, 68, 68, 0.3) !important;
  color: #ef4444 !important;
}

:root.canvas-theme-light .profile-panel .logout-icon {
  color: inherit !important;
}

/* 套餐卡片 */
:root.canvas-theme-light .profile-panel .package-card {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .package-card:hover {
  border-color: rgba(99, 102, 241, 0.3) !important;
  background: rgba(99, 102, 241, 0.03) !important;
}

:root.canvas-theme-light .profile-panel .package-card.selected {
  border-color: #6366f1 !important;
  background: rgba(99, 102, 241, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .package-name {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .package-price {
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .package-price .price {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .package-price .unit {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .package-points {
  color: rgba(0, 0, 0, 0.6) !important;
}

:root.canvas-theme-light .profile-panel .package-desc {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .package-feature {
  color: rgba(0, 0, 0, 0.65) !important;
}

/* 邀请码 */
:root.canvas-theme-light .profile-panel .invite-code-box {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .invite-code {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .copy-btn {
  background: #6366f1 !important;
  color: #fff !important;
}

/* 积分记录列表 - 浅色模式 */
:root.canvas-theme-light .profile-panel .ledger-controls,
:root.canvas-theme-light .profile-panel .ledger-total,
:root.canvas-theme-light .profile-panel .ledger-page-info {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .ledger-page-size,
:root.canvas-theme-light .profile-panel .ledger-page-btn {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.12) !important;
  color: rgba(0, 0, 0, 0.72) !important;
}

:root.canvas-theme-light .profile-panel .ledger-page-btn:not(:disabled):hover {
  background: rgba(99, 102, 241, 0.08) !important;
  border-color: rgba(99, 102, 241, 0.22) !important;
}

:root.canvas-theme-light .profile-panel .ledger-list {
  gap: 6px !important;
}

:root.canvas-theme-light .profile-panel .ledger-item {
  background: rgba(0, 0, 0, 0.02) !important;
  border: 1px solid rgba(0, 0, 0, 0.06) !important;
  border-radius: 10px !important;
}

:root.canvas-theme-light .profile-panel .ledger-item:hover {
  background: rgba(99, 102, 241, 0.04) !important;
  border-color: rgba(99, 102, 241, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .ledger-icon {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .ledger-type {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .ledger-desc {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .ledger-points-type {
  color: rgba(0, 0, 0, 0.7) !important;
  background: rgba(0, 0, 0, 0.04) !important;
}

:root.canvas-theme-light .profile-panel .ledger-time {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .ledger-amount.positive {
  color: #059669 !important;
}

:root.canvas-theme-light .profile-panel .ledger-amount.negative {
  color: #dc2626 !important;
}

/* 标签页 */
:root.canvas-theme-light .profile-panel .tab-btn {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .tab-btn:hover {
  color: rgba(0, 0, 0, 0.8) !important;
}

:root.canvas-theme-light .profile-panel .tab-btn.active {
  color: #6366f1 !important;
  border-bottom-color: #6366f1 !important;
}

/* 快捷金额按钮 */
:root.canvas-theme-light .profile-panel .quick-amount-btn {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
  color: rgba(0, 0, 0, 0.7) !important;
}

:root.canvas-theme-light .profile-panel .quick-amount-btn:hover {
  border-color: rgba(99, 102, 241, 0.3) !important;
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .quick-amount-btn.selected {
  background: rgba(99, 102, 241, 0.08) !important;
  border-color: #6366f1 !important;
  color: #6366f1 !important;
}

/* 支付方式 */
:root.canvas-theme-light .profile-panel .payment-method {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .payment-method:hover {
  border-color: rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .payment-method.selected {
  border-color: #6366f1 !important;
  background: rgba(99, 102, 241, 0.04) !important;
}

:root.canvas-theme-light .profile-panel .payment-method-name {
  color: #1c1917 !important;
}

/* 设置项 */
:root.canvas-theme-light .profile-panel .setting-item {
  border-bottom-color: rgba(0, 0, 0, 0.04) !important;
}

:root.canvas-theme-light .profile-panel .setting-label {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .setting-desc {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 开关按钮 */
:root.canvas-theme-light .profile-panel .toggle-switch {
  background: rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .toggle-switch.active {
  background: #6366f1 !important;
}

/* 连线样式选择 */
:root.canvas-theme-light .profile-panel .edge-style-btn {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
  color: rgba(0, 0, 0, 0.6) !important;
}

:root.canvas-theme-light .profile-panel .edge-style-btn:hover {
  border-color: rgba(0, 0, 0, 0.15) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .edge-style-btn.active {
  background: rgba(99, 102, 241, 0.08) !important;
  border-color: #6366f1 !important;
  color: #6366f1 !important;
}

/* 对话框 */
:root.canvas-theme-light .profile-panel .dialog-overlay {
  background: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .profile-panel .dialog-content {
  background: #fff !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .dialog-title {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .dialog-message {
  color: rgba(0, 0, 0, 0.65) !important;
}

/* 自定义对话框 - 签到等弹窗白昼模式 */
:root.canvas-theme-light .profile-panel .custom-dialog-overlay {
  background: rgba(0, 0, 0, 0.35) !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog {
  background: rgba(255, 255, 255, 0.98) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-title {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-message {
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-footer {
  border-top-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-btn.cancel {
  color: rgba(0, 0, 0, 0.55) !important;
  border-right-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-btn.cancel:hover {
  background: rgba(0, 0, 0, 0.04) !important;
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-btn.confirm {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .custom-dialog .dialog-btn.confirm:hover {
  background: rgba(0, 0, 0, 0.06) !important;
}

/* ========================================
   充值面板 - 白昼模式
   ======================================== */
:root.canvas-theme-light .profile-panel .recharge-panel {
  background: rgba(255, 255, 255, 0.98) !important;
  scrollbar-color: rgba(0, 0, 0, 0.15) transparent !important;
}

:root.canvas-theme-light .profile-panel .recharge-panel::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .recharge-panel::-webkit-scrollbar-thumb:hover {
  background: rgba(0, 0, 0, 0.25) !important;
}

:root.canvas-theme-light .profile-panel .recharge-header h4 {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .recharge-header .close-btn {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .recharge-header .close-btn:hover {
  color: rgba(0, 0, 0, 0.8) !important;
  background: rgba(0, 0, 0, 0.05) !important;
}

/* 充值卡片按钮 - 白昼模式 */
:root.canvas-theme-light .profile-panel .card-btn-v2 {
  background: linear-gradient(145deg, #ffffff, #f5f5f4) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .card-btn-v2:hover {
  background: linear-gradient(145deg, #fafafa, #f0f0ef) !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .card-btn-v2.active {
  background: linear-gradient(145deg, #f5f5f4, #e7e5e4) !important;
  border-color: rgba(99, 102, 241, 0.5) !important;
  box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .card-amount-v2 {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .card-bonus-hover {
  background: rgba(245, 245, 244, 0.98) !important;
  color: #57534e !important;
}

:root.canvas-theme-light .profile-panel .bonus-star {
  color: #78716c !important;
  text-shadow: none !important;
}

/* 金额按钮 - 白昼模式 */
:root.canvas-theme-light .profile-panel .amount-btn {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .amount-btn:hover {
  border-color: rgba(0, 0, 0, 0.2) !important;
  background: rgba(0, 0, 0, 0.05) !important;
}

:root.canvas-theme-light .profile-panel .amount-btn.active {
  background: rgba(99, 102, 241, 0.08) !important;
  border-color: rgba(99, 102, 241, 0.5) !important;
  color: #1c1917 !important;
}

/* 表单元素 - 白昼模式 */
:root.canvas-theme-light .profile-panel .form-label {
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .profile-panel .form-input,
:root.canvas-theme-light .profile-panel .form-select {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .form-input:focus,
:root.canvas-theme-light .profile-panel .form-select:focus {
  border-color: rgba(99, 102, 241, 0.5) !important;
  background: rgba(0, 0, 0, 0.02) !important;
}

:root.canvas-theme-light .profile-panel .form-input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

/* 价格信息 - 白昼模式 */
:root.canvas-theme-light .profile-panel .price-info {
  background: rgba(0, 0, 0, 0.03) !important;
}

:root.canvas-theme-light .profile-panel .price-row {
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .profile-panel .price-row.discount {
  color: #10b981 !important;
}

:root.canvas-theme-light .profile-panel .price-row.total {
  border-top-color: rgba(0, 0, 0, 0.08) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .total-price {
  color: #6366f1 !important;
}

/* 支付方式选择 - 白昼模式 */
:root.canvas-theme-light .profile-panel .payment-method-btn {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #57534e !important;
}

:root.canvas-theme-light .profile-panel .payment-method-btn:hover {
  border-color: rgba(0, 0, 0, 0.2) !important;
  background: rgba(0, 0, 0, 0.05) !important;
}

:root.canvas-theme-light .profile-panel .payment-method-btn.active {
  background: rgba(99, 102, 241, 0.08) !important;
  border-color: rgba(99, 102, 241, 0.5) !important;
  color: #1c1917 !important;
}

/* 等待支付视图 - 白昼模式 */
:root.canvas-theme-light .profile-panel .recharge-waiting-view {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .waiting-icon-bg {
  background: rgba(0, 0, 0, 0.05) !important;
}

:root.canvas-theme-light .profile-panel .waiting-icon {
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .waiting-title {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .waiting-subtitle {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .profile-panel .waiting-amount {
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .waiting-tip {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .waiting-btn-secondary {
  background: rgba(0, 0, 0, 0.05) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #57534e !important;
}

:root.canvas-theme-light .profile-panel .waiting-btn-secondary:hover {
  background: rgba(0, 0, 0, 0.08) !important;
  color: #1c1917 !important;
}

/* 充值卡片 */
:root.canvas-theme-light .profile-panel .recharge-card {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .recharge-card:hover {
  border-color: rgba(99, 102, 241, 0.3) !important;
}

:root.canvas-theme-light .profile-panel .recharge-card.selected {
  border-color: #6366f1 !important;
  background: rgba(99, 102, 241, 0.04) !important;
}

:root.canvas-theme-light .profile-panel .recharge-amount {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .recharge-bonus {
  color: #10b981 !important;
}

/* 空状态 */
:root.canvas-theme-light .profile-panel .empty-state {
  color: rgba(0, 0, 0, 0.4) !important;
}

:root.canvas-theme-light .profile-panel .empty-state svg {
  color: rgba(0, 0, 0, 0.25) !important;
}

/* 提示信息 */
:root.canvas-theme-light .profile-panel .tip,
:root.canvas-theme-light .profile-panel .hint {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .success-text {
  color: #10b981 !important;
}

:root.canvas-theme-light .profile-panel .error-text {
  color: #ef4444 !important;
}

:root.canvas-theme-light .profile-panel .warning-text {
  color: #f59e0b !important;
}

/* 标签 */
:root.canvas-theme-light .profile-panel .tag {
  background: rgba(0, 0, 0, 0.05) !important;
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .profile-panel .tag.primary {
  background: rgba(99, 102, 241, 0.1) !important;
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .tag.success {
  background: rgba(16, 185, 129, 0.1) !important;
  color: #10b981 !important;
}

/* 内嵌支付弹窗 */
:root.canvas-theme-light .profile-panel .payment-embed-overlay {
  background: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .payment-embed-modal {
  background: #fff !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .payment-embed-header {
  border-bottom-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .payment-embed-title {
  color: #1c1917 !important;
}

/* 签到状态 */
:root.canvas-theme-light .profile-panel .checkin-btn {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
}

:root.canvas-theme-light .profile-panel .checkin-btn.checked {
  background: rgba(0, 0, 0, 0.06) !important;
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .checkin-info {
  color: rgba(0, 0, 0, 0.55) !important;
}

/* 客服二维码弹窗 */
:root.canvas-theme-light .profile-panel .support-qr-modal {
  background: #fff !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .support-qr-title {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .support-qr-hint {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 分隔线 */
:root.canvas-theme-light .profile-panel .divider {
  background: rgba(0, 0, 0, 0.06) !important;
}

/* 工具提示 */
:root.canvas-theme-light .profile-panel .tooltip {
  background: rgba(28, 25, 23, 0.95) !important;
  color: #fff !important;
}

/* 优惠券输入 */
:root.canvas-theme-light .profile-panel .coupon-input {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .coupon-apply-btn {
  background: #6366f1 !important;
  color: #fff !important;
}

:root.canvas-theme-light .profile-panel .coupon-success {
  background: rgba(16, 185, 129, 0.08) !important;
  border-color: rgba(16, 185, 129, 0.2) !important;
  color: #10b981 !important;
}

:root.canvas-theme-light .profile-panel .coupon-error {
  color: #ef4444 !important;
}

/* 用户邮箱 */
:root.canvas-theme-light .profile-panel .user-email {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 快捷数据区域 */
:root.canvas-theme-light .profile-panel .quick-stats {
  border-bottom-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .stat-item {
  background: rgba(0, 0, 0, 0.03) !important;
}

:root.canvas-theme-light .profile-panel .stat-action:hover {
  background: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .stat-icon {
  color: rgba(0, 0, 0, 0.5) !important;
}

:root.canvas-theme-light .profile-panel .stat-value {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .stat-label {
  color: rgba(0, 0, 0, 0.45) !important;
}

/* 导航菜单 */
:root.canvas-theme-light .profile-panel .panel-nav {
  border-bottom-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .nav-item {
  color: rgba(0, 0, 0, 0.6) !important;
}

:root.canvas-theme-light .profile-panel .nav-item:hover {
  background: rgba(0, 0, 0, 0.04) !important;
  color: rgba(0, 0, 0, 0.85) !important;
}

:root.canvas-theme-light .profile-panel .nav-item.active {
  background: rgba(99, 102, 241, 0.08) !important;
  color: #6366f1 !important;
  border-color: rgba(99, 102, 241, 0.2) !important;
}

:root.canvas-theme-light .profile-panel .nav-icon {
  color: inherit !important;
}

/* 签到卡片 */
:root.canvas-theme-light .profile-panel .checkin-card {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .checkin-days {
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .profile-panel .checkin-btn.disabled {
  background: rgba(0, 0, 0, 0.04) !important;
  color: rgba(0, 0, 0, 0.35) !important;
}

/* 快捷操作按钮 */
:root.canvas-theme-light .profile-panel .quick-actions {
  /* 无需额外样式 */
}

:root.canvas-theme-light .profile-panel .action-btn {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .profile-panel .action-btn:hover {
  background: rgba(0, 0, 0, 0.05) !important;
  border-color: rgba(0, 0, 0, 0.12) !important;
}

:root.canvas-theme-light .profile-panel .action-btn.primary {
  background: rgba(99, 102, 241, 0.08) !important;
  border-color: rgba(99, 102, 241, 0.2) !important;
  color: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .action-btn.primary:hover {
  background: rgba(99, 102, 241, 0.12) !important;
  border-color: rgba(99, 102, 241, 0.3) !important;
}

:root.canvas-theme-light .profile-panel .action-icon {
  color: inherit !important;
}

/* 内容区分隔线 */
:root.canvas-theme-light .profile-panel .content-section-title {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 表单样式 */
:root.canvas-theme-light .profile-panel .form-group label {
  color: rgba(0, 0, 0, 0.65) !important;
}

/* 按钮通用样式 */
:root.canvas-theme-light .profile-panel .btn-primary {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
  color: #fff !important;
}

:root.canvas-theme-light .profile-panel .btn-primary:hover {
  box-shadow: 0 4px 15px rgba(99, 102, 241, 0.35) !important;
}

/* 兑换表单 */
:root.canvas-theme-light .profile-panel .voucher-form input {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .voucher-form input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

/* 提示框 */
:root.canvas-theme-light .profile-panel .voucher-tips,
:root.canvas-theme-light .profile-panel .invite-tips {
  background: rgba(0, 0, 0, 0.02) !important;
}

:root.canvas-theme-light .profile-panel .voucher-tips h5,
:root.canvas-theme-light .profile-panel .invite-tips h5 {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .profile-panel .voucher-tips li,
:root.canvas-theme-light .profile-panel .invite-tips li {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 邀请卡片 */
:root.canvas-theme-light .profile-panel .invite-card {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .invite-card h4 {
  color: rgba(0, 0, 0, 0.55) !important;
}

:root.canvas-theme-light .profile-panel .invite-code {
  background: rgba(0, 0, 0, 0.04) !important;
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .btn-copy {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.7) !important;
}

:root.canvas-theme-light .profile-panel .btn-copy:hover {
  background: rgba(0, 0, 0, 0.08) !important;
}

:root.canvas-theme-light .profile-panel .invite-stats .stat-num {
  color: #1c1917 !important;
}

:root.canvas-theme-light .profile-panel .invite-stats .stat-label {
  color: rgba(0, 0, 0, 0.45) !important;
}

/* 帮助列表 */
:root.canvas-theme-light .profile-panel .help-item {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .help-item:hover {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .profile-panel .help-icon {
  color: rgba(0, 0, 0, 0.45) !important;
}

:root.canvas-theme-light .profile-panel .help-text {
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .profile-panel .help-arrow {
  color: rgba(0, 0, 0, 0.35) !important;
}

/* 设置区域 */
:root.canvas-theme-light .profile-panel .settings-section {
  border-top-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .setting-item {
  background: rgba(0, 0, 0, 0.02) !important;
  border-color: rgba(0, 0, 0, 0.06) !important;
}

:root.canvas-theme-light .profile-panel .setting-label {
  color: rgba(0, 0, 0, 0.85) !important;
}

:root.canvas-theme-light .profile-panel .setting-desc {
  color: rgba(0, 0, 0, 0.45) !important;
}

/* Toggle 开关 */
:root.canvas-theme-light .profile-panel .toggle-slider {
  background: rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .toggle-switch input:checked + .toggle-slider {
  background: #6366f1 !important;
}

:root.canvas-theme-light .profile-panel .toggle-switch input:checked + .toggle-slider:before {
  background-color: #fff !important;
}

/* 空状态提示 */
:root.canvas-theme-light .profile-panel .empty-hint {
  color: rgba(0, 0, 0, 0.4) !important;
}

/* 账单类型 */
:root.canvas-theme-light .profile-panel .ledger-type {
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .profile-panel .ledger-icon {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 套餐状态 */
:root.canvas-theme-light .profile-panel .package-status {
  background: rgba(99, 102, 241, 0.06) !important;
  border-color: rgba(99, 102, 241, 0.15) !important;
}

:root.canvas-theme-light .profile-panel .package-badge {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
  color: #fff !important;
}

:root.canvas-theme-light .profile-panel .package-info {
  color: rgba(0, 0, 0, 0.7) !important;
}

:root.canvas-theme-light .profile-panel .expire-hint {
  color: rgba(0, 0, 0, 0.45) !important;
}

/* 套餐购买按钮 */
:root.canvas-theme-light .profile-panel .btn-purchase {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%) !important;
  color: #fff !important;
}

:root.canvas-theme-light .profile-panel .btn-purchase:hover {
  box-shadow: 0 4px 15px rgba(99, 102, 241, 0.35) !important;
}

:root.canvas-theme-light .profile-panel .btn-purchase.disabled {
  background: rgba(0, 0, 0, 0.06) !important;
  color: rgba(0, 0, 0, 0.35) !important;
}

:root.canvas-theme-light .profile-panel .btn-purchase.current {
  background: rgba(16, 185, 129, 0.1) !important;
  color: #10b981 !important;
}

/* 消息样式 */
:root.canvas-theme-light .profile-panel .msg-error {
  background: rgba(239, 68, 68, 0.08) !important;
  border-color: rgba(239, 68, 68, 0.2) !important;
  color: #ef4444 !important;
}

:root.canvas-theme-light .profile-panel .msg-success {
  background: rgba(16, 185, 129, 0.08) !important;
  border-color: rgba(16, 185, 129, 0.2) !important;
  color: #10b981 !important;
}

/* 套餐详情提示 - 浅色模式适配（Teleport 到 body，需要直接选择器） */
:root.canvas-theme-light .package-tooltip {
  background: linear-gradient(145deg, rgba(255, 255, 255, 0.98) 0%, rgba(248, 250, 252, 0.98) 100%) !important;
  border-color: rgba(0, 0, 0, 0.12) !important;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.15) !important;
}

:root.canvas-theme-light .package-tooltip .tooltip-header {
  border-bottom-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .package-tooltip .tooltip-name {
  color: #1c1917 !important;
}

:root.canvas-theme-light .package-tooltip .tooltip-desc {
  color: rgba(0, 0, 0, 0.65) !important;
}

:root.canvas-theme-light .package-tooltip .detail-item {
  color: rgba(0, 0, 0, 0.75) !important;
}

:root.canvas-theme-light .package-tooltip .detail-text strong {
  color: #1c1917 !important;
}

:root.canvas-theme-light .package-tooltip .detail-item.price-highlight {
  border-top-color: rgba(0, 0, 0, 0.1) !important;
}

:root.canvas-theme-light .package-tooltip .detail-item.price-highlight strong {
  color: #5b6fe6 !important;
}

:root.canvas-theme-light .package-tooltip .tooltip-arrow {
  background: rgba(255, 255, 255, 0.98) !important;
  border-left-color: rgba(0, 0, 0, 0.12) !important;
  border-bottom-color: rgba(0, 0, 0, 0.12) !important;
}
</style>
