<script setup>
import { t as translateUi } from '@/i18n'

import { apiRequest } from '@/api/client'
import { openCheckout } from '@/utils/openCheckout'
import { ref, computed, onMounted, watch } from 'vue'
import { ArrowRight, ArrowRightLeft, ArrowUpRight, Check, CheckCircle2, CircleAlert, Clock3, Coins, Info, Layers, LoaderCircle, PackageOpen, Plus, ShoppingCart, Wallet, X } from '@lucide/vue'
import { getTenantHeaders, getApiUrl, getRechargeLimits } from '@/config/tenant'
import { formatPoints } from '@/utils/format'
import { getPackageDiscounts } from '@/utils/packageDiscounts'
import { useCurrencyDisplay } from '@/utils/currencyDisplay'
import { useI18n } from '@/i18n'

const { t } = useI18n()
const { formatMoney, symbol: currencySymbol, unitLabel: currencyUnitLabel } = useCurrencyDisplay()

const props = defineProps({
  visible: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['close', 'purchase-success'])

// 数据状态
const loading = ref(true)
const packages = ref([])
const user = ref(null)
const activePackage = ref(null)
const error = ref(null)

// 购买确认弹窗状态
const showPurchaseModal = ref(false)
const selectedPackage = ref(null)
const purchaseLoading = ref(false)
const purchaseError = ref('')

// 优惠券状态
const purchaseCouponCode = ref('')
const appliedCoupon = ref(null)
const couponDiscount = ref(0)
const couponError = ref('')
const couponLoading = ref(false)

// 充值弹窗状态
const showRechargeModal = ref(false)
const rechargeAmount = ref(null)
const customAmount = ref('')
const rechargeLoading = ref(false)
const rechargeError = ref('')
const rechargeCards = ref([])
const selectedRechargeCard = ref(null)
const rechargeLimits = computed(() => getRechargeLimits())
const rechargeAmountPlaceholder = computed(() => `${rechargeLimits.value.minAmount}-${rechargeLimits.value.maxAmount}`)

// 余额划转永久积分状态
const showConvertModal = ref(false)
const convertAmount = ref('')
const convertLoading = ref(false)
const convertError = ref('')
const convertSuccess = ref('')
const convertExchangeRate = ref(10) // 1货币单位 = 10积分

// 永久积分转让状态
const showTransferPointsModal = ref(false)
const transferPointsForm = ref({
  recipientQuery: '',
  selectedRecipient: null,
  amount: null,
  memo: '',
  recipientError: '',
  amountError: ''
})
const recipientSuggestions = ref([])
const transferringPoints = ref(false)
const transferPointsError = ref('')
const transferPointsSuccess = ref('')
let recipientSearchTimeout = null

// 转让确认弹窗
const showTransferConfirm = ref(false)

// Toast 通知
const toastInfo = ref({ show: false, type: 'success', title: '', message: '' })
let toastTimer = null

// 快捷充值金额（单位：分，label 按租户货币符号动态生成）
const quickAmounts = computed(() => [
  { value: 300 },
  { value: 2000 },
  { value: 5000 },
  { value: 10000 },
  { value: 20000 },
  { value: 50000 },
  { value: 88800 }
].map(item => ({ ...item, label: `${currencySymbol.value}${item.value / 100}` })))

// 套餐等级映射
const packageLevels = {
  daily: 1,
  weekly: 2,
  monthly: 3,
  supmonthly: 4,
  quarterly: 5,
  quarter: 5,
  year: 6,
  yearly: 6
}

async function loadConvertExchangeRate() {
  try {
    const configRes = await fetch(getApiUrl('/api/points-config'), {
      headers: getTenantHeaders()
    })
    if (!configRes.ok) return

    const configData = await configRes.json()
    const rate = Number(configData.exchange_rate_points_per_currency)
    if (Number.isFinite(rate) && rate > 0) {
      convertExchangeRate.value = Number(rate)
    }
  } catch (e) {
    console.warn('[PackageModal] 加载余额兑换汇率失败:', e)
  }
}

// 加载套餐列表
async function loadPackages() {
  loading.value = true
  error.value = null

  try {
    const token = localStorage.getItem('token')
    if (!token) {
      error.value = translateUi('uiMessages.m48144f96c150')
      loading.value = false
      return
    }

    void loadConvertExchangeRate()

    // 获取用户信息
    const userRes = await fetch(getApiUrl(`/api/user/me?_t=${Date.now()}`), {
      headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` },
      cache: 'no-store'
    })
    if (userRes.ok) {
      user.value = await userRes.json()
    }

    // 获取套餐列表
    const pkgRes = await fetch(getApiUrl('/api/packages'), {
      headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    })
    if (pkgRes.ok) {
      const data = await pkgRes.json()
      packages.value = data.packages || []
    } else {
      error.value = translateUi('uiMessages.m3eb439c8e6bb')
    }

    // 获取当前套餐
    const activeRes = await fetch(getApiUrl('/api/user/package'), {
      headers: { ...getTenantHeaders(), 'Authorization': `Bearer ${token}` }
    })
    if (activeRes.ok) {
      const data = await activeRes.json()
      activePackage.value = data.package
    }
  } catch (e) {
    console.error('[PackageModal] 加载套餐失败:', e)
    error.value = translateUi('uiMessages.m2b90977bb582')
  } finally {
    loading.value = false
  }
}

// 判断是否是当前套餐
function isCurrentPackage(pkgType) {
  if (!activePackage.value) return false
  return activePackage.value.package_type === pkgType
}

// 判断是否可以升级
function canUpgrade(pkgType) {
  if (!activePackage.value) return true
  const currentLevel = packageLevels[activePackage.value.package_type] || 0
  const targetLevel = packageLevels[pkgType] || 0
  return targetLevel > currentLevel
}

// 判断是否是降级
function isDowngrade(pkgType) {
  if (!activePackage.value) return false
  const currentLevel = packageLevels[activePackage.value.package_type] || 0
  const targetLevel = packageLevels[pkgType] || 0
  return targetLevel < currentLevel
}

// 打开购买确认弹窗
async function purchasePackage(pkg) {
  if (isDowngrade(pkg.type)) {
    error.value = translateUi('uiMessages.me5ee1cf41124')
    return
  }

  // 打开支付确认模态框
  selectedPackage.value = pkg
  showPurchaseModal.value = true
  purchaseError.value = ''
  purchaseCouponCode.value = ''
  appliedCoupon.value = null
  couponDiscount.value = 0
  couponError.value = ''


}

// 关闭购买确认弹窗
function closePurchaseModal() {
  showPurchaseModal.value = false
  selectedPackage.value = null
  purchaseError.value = ''
  purchaseCouponCode.value = ''
  appliedCoupon.value = null
  couponDiscount.value = 0
  couponError.value = ''
}

// 打开充值弹窗
async function openRechargeModal() {
  if (!props.visible) await loadPackages()
  showRechargeModal.value = true
  rechargeAmount.value = null
  customAmount.value = ''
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

// 关闭充值弹窗
function closeRechargeModal() {
  showRechargeModal.value = false
  rechargeAmount.value = null
  customAmount.value = ''
  rechargeError.value = ''
  selectedRechargeCard.value = null
}

// 选择快捷金额
function selectQuickAmount(amount) {
  rechargeAmount.value = amount
  customAmount.value = ''
  selectedRechargeCard.value = null
}

function selectRechargeCard(card) {
  selectedRechargeCard.value = card
  rechargeAmount.value = card.amount
  customAmount.value = ''
}

// 获取实际充值金额（分）
function getRechargeAmountInCents() {
  if (rechargeAmount.value) {
    return rechargeAmount.value
  }
  if (customAmount.value) {
    const amount = parseFloat(customAmount.value)
    if (!isNaN(amount)) {
      return Math.round(amount * 100)
    }
  }
  return 0
}

// 确认充值
async function confirmRecharge() {
  const amountInCents = getRechargeAmountInCents()
  if (amountInCents < rechargeLimits.value.minAmount * 100 || amountInCents > rechargeLimits.value.maxAmount * 100) {
    rechargeError.value = translateUi('uiMessages.m726e1c06b4a0', { value1: (rechargeLimits.value.minAmount), value2: (rechargeLimits.value.maxAmount), value3: (currencyUnitLabel.value) })
    return
  }
  const input = { kind: 'recharge', amount: amountInCents, ...(selectedRechargeCard.value ? { recharge_card_id: selectedRechargeCard.value.id } : {}) }
  closeRechargeModal()
  const result = await openCheckout(input, '账户充值')
  if (result) { await loadPackages(); emit('purchase-success', result) }
}

// 计算支付信息
const purchaseInfo = computed(() => {
  if (!selectedPackage.value || !user.value) return null

  const pkg = selectedPackage.value
  const balance = user.value.balance || 0

  const isCurrent = isCurrentPackage(pkg.type)
  const isUpgrade = canUpgrade(pkg.type)
  const action = isCurrent ? translateUi('packages.renew') : (isUpgrade ? translateUi('packages.upgrade') : translateUi('pointsType.purchase'))

  // 1. 原始套餐价格
  let finalPrice = pkg.price
  let upgradeDiscount = 0

  // 2. 如果是升级，计算折抵（这里简化处理，实际折抵在后端计算）
  if (isUpgrade && activePackage.value) {
    upgradeDiscount = 0 // 暂时不在前端计算，等后端返回
  }

  // 3. 应用优惠券
  const priceAfterUpgrade = finalPrice - upgradeDiscount
  const priceAfterCoupon = priceAfterUpgrade - couponDiscount.value

  // 4. 计算余额使用
  const balanceUsed = Math.min(balance, priceAfterCoupon)

  // 5. 计算需要在线支付的金额
  const needPay = priceAfterCoupon - balanceUsed

  return {
    action,
    isCurrent,
    isUpgrade,
    totalAmount: finalPrice,
    upgradeDiscount,
    couponDiscount: couponDiscount.value,
    priceAfterCoupon,
    balance,
    balanceUsed,
    needPay: Math.max(0, needPay),
    canPayWithBalance: balance >= priceAfterCoupon,
    needOnlinePayment: needPay > 0
  }
})

// 应用优惠券
async function applyCoupon() {
  if (!purchaseCouponCode.value) return

  couponError.value = ''
  couponLoading.value = true

  try {
    const token = localStorage.getItem('token')
    const priceToValidate = selectedPackage.value.price

    const res = await fetch(getApiUrl('/api/user/coupons/validate'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        code: purchaseCouponCode.value,
        amount: priceToValidate
      })
    })

    const data = await res.json()

    if (!res.ok) {
      couponError.value = data.message || translateUi('uiMessages.mc691d9d4b78b')
      appliedCoupon.value = null
      couponDiscount.value = 0
      return
    }
    
    appliedCoupon.value = data.coupon
    couponDiscount.value = data.discount_amount || 0
  } catch (e) {
    console.error('[applyCoupon] error:', e)
    couponError.value = translateUi('uiMessages.me02ac107185b')
  } finally {
    couponLoading.value = false
  }
}

// 确认购买
async function confirmPurchase() {
  if (!selectedPackage.value || purchaseLoading.value) return
  const input = { kind: 'package', package_id: selectedPackage.value.id,
    ...(appliedCoupon.value ? { coupon_code: purchaseCouponCode.value.trim() } : {}) }
  const title = selectedPackage.value.name || translateUi('pointsType.package_purchase')
  closePurchaseModal()
  const result = await openCheckout(input, title)
  if (result) { await loadPackages(); emit('purchase-success', result) }
}

// ========== 余额划转永久积分 ==========
const convertCalculatedPoints = computed(() => {
  const yuan = parseFloat(convertAmount.value) || 0
  return Math.floor(yuan * convertExchangeRate.value)
})

async function openConvertModal() {
  if (!props.visible) await loadPackages()
  convertAmount.value = ''
  convertError.value = ''
  convertSuccess.value = ''
  showConvertModal.value = true
}

function closeConvertModal() {
  showConvertModal.value = false
  convertAmount.value = ''
  convertError.value = ''
  convertSuccess.value = ''
}

async function submitConvert() {
  const yuan = parseFloat(convertAmount.value)
  if (!yuan || yuan <= 0) {
    convertError.value = translateUi('uiMessages.m66f60bc8a056')
    return
  }
  if (yuan < 1) {
    convertError.value = translateUi('uiMessages.ma05f75ffcb36', { value1: (currencyUnitLabel.value) })
    return
  }
  const amountInCents = Math.floor(yuan * 100)
  if ((user.value?.balance || 0) < amountInCents) {
    convertError.value = translateUi('uiMessages.m0da544c506a5', { value1: (((user.value?.balance || 0) / 100).toFixed(2)), value2: (currencyUnitLabel.value) })
    return
  }

  convertLoading.value = true
  convertError.value = ''
  convertSuccess.value = ''

  try {
    const token = localStorage.getItem('token')
    const res = await fetch(getApiUrl('/api/user/balance-to-points'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ amount: amountInCents })
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.message || translateUi('uiMessages.m035abb665e84'))

    convertSuccess.value = data.message || translateUi('uiMessages.md02a94474b72', { value1: (yuan.toFixed(2)), value2: (currencyUnitLabel.value), value3: (formatPoints(data.points)) })

    if (data.newBalance !== undefined && data.newPoints !== undefined) {
      user.value = {
        ...user.value,
        balance: data.newBalance,
        points: data.newPoints,
        package_points: data.newPackagePoints !== undefined ? data.newPackagePoints : user.value.package_points
      }
    }

    window.dispatchEvent(new CustomEvent('user-info-updated'))
    emit('purchase-success')

    setTimeout(() => closeConvertModal(), 2000)
  } catch (e) {
    convertError.value = e.message || translateUi('user.transferFailed')
  } finally {
    convertLoading.value = false
  }
}

// ========== 永久积分转让 ==========
function openTransferPointsModal() {
  transferPointsForm.value = {
    recipientQuery: '',
    selectedRecipient: null,
    amount: null,
    memo: '',
    recipientError: '',
    amountError: ''
  }
  recipientSuggestions.value = []
  transferPointsError.value = ''
  transferPointsSuccess.value = ''
  showTransferPointsModal.value = true
}

function closeTransferPointsModal() {
  showTransferPointsModal.value = false
  transferPointsForm.value = {
    recipientQuery: '',
    selectedRecipient: null,
    amount: null,
    memo: '',
    recipientError: '',
    amountError: ''
  }
  recipientSuggestions.value = []
}

const canTransferPoints = computed(() => {
  return transferPointsForm.value.selectedRecipient
    && transferPointsForm.value.amount > 0
    && transferPointsForm.value.amount <= (user.value?.points || 0)
    && !transferPointsForm.value.recipientError
    && !transferPointsForm.value.amountError
})

function handleRecipientSearch() {
  const query = transferPointsForm.value.recipientQuery.trim()
  if (transferPointsForm.value.selectedRecipient) {
    transferPointsForm.value.selectedRecipient = null
  }
  transferPointsForm.value.recipientError = ''

  if (query.length < 3) {
    recipientSuggestions.value = []
    if (query.length > 0 && query.length < 3) {
      transferPointsForm.value.recipientError = translateUi('uiMessages.m4587b57f554b')
    }
    return
  }

  clearTimeout(recipientSearchTimeout)
  recipientSearchTimeout = setTimeout(async () => {
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(getApiUrl(`/api/user/search-users?q=${encodeURIComponent(query)}`), {
        headers: { ...getTenantHeaders(), Authorization: `Bearer ${token}` }
      })
      if (!res.ok) throw new Error(translateUi('uiMessages.m6b5dde6e3a59'))
      const data = await res.json()
      recipientSuggestions.value = data.users || []
      if (data.users.length === 0) {
        transferPointsForm.value.recipientError = translateUi('uiMessages.me939c7818e0d')
      }
    } catch (e) {
      transferPointsForm.value.recipientError = translateUi('uiMessages.md7b6b97f66b2')
      recipientSuggestions.value = []
    }
  }, 300)
}

function selectRecipient(u) {
  transferPointsForm.value.selectedRecipient = u
  transferPointsForm.value.recipientQuery = u.username || u.email
  recipientSuggestions.value = []
}

function clearRecipient() {
  transferPointsForm.value.selectedRecipient = null
  transferPointsForm.value.recipientQuery = ''
  recipientSuggestions.value = []
}

function confirmTransferPoints() {
  if (!canTransferPoints.value) return
  const amount = transferPointsForm.value.amount
  if (!amount || amount <= 0) {
    transferPointsForm.value.amountError = translateUi('uiMessages.m4f0f7eb286c2')
    return
  }
  if (amount > (user.value?.points || 0)) {
    transferPointsForm.value.amountError = translateUi('uiMessages.m3d961040ea5d')
    return
  }
  showTransferConfirm.value = true
}

async function executeTransferPoints() {
  showTransferConfirm.value = false
  transferringPoints.value = true
  transferPointsError.value = ''

  try {
    const token = localStorage.getItem('token')
    const res = await fetch(getApiUrl('/api/user/transfer-points'), {
      method: 'POST',
      headers: {
        ...getTenantHeaders(),
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        to_user_id: transferPointsForm.value.selectedRecipient.id,
        amount: transferPointsForm.value.amount,
        memo: transferPointsForm.value.memo || ''
      })
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.message || data.error || translateUi('uiMessages.m078a1a9b0281'))

    showToastNotification('success', translateUi('uiMessages.mc5c09175e3b6'),
      data.message || translateUi('uiMessages.md9503edda07f', { value1: (formatPoints(transferPointsForm.value.amount)), value2: (transferPointsForm.value.selectedRecipient.username) }))

    closeTransferPointsModal()
    await loadPackages()
    window.dispatchEvent(new CustomEvent('user-info-updated'))
  } catch (e) {
    showToastNotification('error', translateUi('uiMessages.m078a1a9b0281'), e.message)
  } finally {
    transferringPoints.value = false
  }
}

function showToastNotification(type, title, message, duration = 4000) {
  if (toastTimer) clearTimeout(toastTimer)
  toastInfo.value = { show: true, type, title, message }
  toastTimer = setTimeout(() => { toastInfo.value.show = false }, duration)
}

function closeToast() {
  toastInfo.value.show = false
  if (toastTimer) clearTimeout(toastTimer)
}

// 关闭弹窗
function close() {
  emit('close')
}

// 格式化剩余时间
function formatRemainingTime(expiresAt) {
  if (!expiresAt) return translateUi('canvas.contextMenu.permanent')

  const now = Date.now()
  const remaining = expiresAt - now

  if (remaining <= 0) return translateUi('user.expired')

  const days = Math.floor(remaining / (1000 * 60 * 60 * 24))
  const hours = Math.floor((remaining % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))

  if (days > 0) {
    return translateUi('uiMessages.mef74f79d690a', { value1: (days), value2: (hours) })
  } else {
    return translateUi('uiMessages.mf512482fac29', { value1: (hours) })
  }
}

// 获取套餐类型标签
function getPackageTypeLabel(type) {
  const labels = {
    daily: translateUi('uiMessages.m47f4f505a362'),
    weekly: translateUi('uiMessages.m3b9423711672'),
    monthly: translateUi('uiMessages.mccd53d571c2c'),
    supmonthly: translateUi('uiMessages.me69b5f1ca82f'),
    quarterly: translateUi('uiMessages.m6ef1b9169d83'),
    quarter: translateUi('uiMessages.m6ef1b9169d83'),
    yearly: translateUi('uiMessages.md3ec0aad1b96')
  }
  return labels[type] || type
}

// 监听弹窗显示
onMounted(() => {
  if (props.visible) {
    loadPackages()
  }
})

// 监听 visible 变化
watch(() => props.visible, (newVal) => {
  if (newVal) {
    loadPackages()
  }
})

defineExpose({ openConvertModal, openRechargeModal })
</script>

<template>
  <Transition name="modal-fade">
    <div v-if="visible || showConvertModal || showRechargeModal" class="package-modal-overlay" :class="{ 'account-action-overlay': !visible }" @click.self="close">
      <div v-if="visible" class="package-modal-container" role="dialog" aria-modal="true" aria-labelledby="package-modal-title">
        <div class="package-modal-header">
          <div class="header-left">
            <span class="header-icon-wrap"><ShoppingCart class="header-icon" aria-hidden="true" /></span>
            <div>
              <h2 id="package-modal-title" class="header-title">{{ t('packages.purchaseTitle') }}</h2>
              <p class="header-subtitle">{{ t('packages.purchaseSubtitle') }}</p>
            </div>
          </div>
          <button type="button" class="close-btn" :aria-label="t('common.close')" @click="close"><X aria-hidden="true" /></button>
        </div>

        <div class="package-modal-body">
          <div v-if="activePackage" class="active-package-banner">
            <CheckCircle2 class="banner-icon" aria-hidden="true" />
            <div class="banner-info">
              <span class="banner-label">{{ t('packages.currentPlan') }}</span>
              <strong class="banner-name">{{ activePackage.package_name }}</strong>
            </div>
            <div class="banner-stats">
              <span>{{ translateUi('uiMessages.m2b66a2b53a76') }} <strong>{{ activePackage.concurrent_limit }}</strong></span>
              <span>{{ translateUi('uiMessages.md6822b04178d') }} <strong>{{ formatRemainingTime(activePackage.expires_at) }}</strong></span>
            </div>
          </div>

          <section class="assets-section" :aria-label="t('packages.pointsOverview')">
            <div class="assets-row">
              <div class="asset-card">
                <div class="asset-heading">
                  <span class="asset-icon"><Layers aria-hidden="true" /></span>
                  <span class="asset-label">{{ t('user.packagePoints') }}</span>
                </div>
                <div class="asset-value">{{ formatPoints(user?.package_points || 0) }}</div>
                <div class="asset-footer"><span class="asset-hint">{{ t('packages.expiresWithPackage') }}</span></div>
              </div>
              <div class="asset-card">
                <div class="asset-heading">
                  <span class="asset-icon"><Coins aria-hidden="true" /></span>
                  <span class="asset-label">{{ t('user.permanentPoints') }}</span>
                </div>
                <div class="asset-value">{{ formatPoints(user?.points || 0) }}</div>
                <div class="asset-footer">
                  <span class="asset-hint">{{ t('packages.neverExpires') }}</span>
                  <button type="button" class="asset-action-btn" @click.stop="openTransferPointsModal"><ArrowUpRight aria-hidden="true" />{{ t('packages.transfer') }}</button>
                </div>
              </div>
              <div class="asset-card">
                <div class="asset-heading">
                  <span class="asset-icon"><Wallet aria-hidden="true" /></span>
                  <span class="asset-label">{{ t('packages.accountBalance') }}</span>
                </div>
                <div class="asset-value">{{ formatMoney(user?.balance || 0) }}</div>
                <div class="asset-footer balance-actions">
                  <button type="button" class="asset-action-btn" @click.stop="openConvertModal"><ArrowRightLeft aria-hidden="true" />{{ t('packages.convertToPoints') }}</button>
                  <button type="button" class="recharge-entry-btn" @click.stop.prevent="openRechargeModal"><Plus aria-hidden="true" />{{ t('packages.rechargeBtn') }}</button>
                </div>
              </div>
            </div>
            <p class="convert-hint"><Info aria-hidden="true" /><span>{{ t('packages.convertHint') }}</span></p>
          </section>

          <div v-if="error" class="error-banner" role="alert"><CircleAlert class="error-icon" aria-hidden="true" /><span>{{ error }}</span></div>

          <div class="plans-heading">
            <h3>{{ t('packages.choosePlan') }}</h3>
            <span>{{ t('packages.choosePlanHint') }}</span>
          </div>
          <div v-if="loading" class="loading-state" role="status">
            <LoaderCircle class="loading-spinner" aria-hidden="true" />
            <p>{{ t('packages.loadingPackages') }}</p>
          </div>
          <div v-else-if="packages.length === 0" class="empty-state">
            <PackageOpen class="empty-icon" aria-hidden="true" />
            <p>{{ t('packages.noPackages') }}</p>
          </div>
          <div v-else class="packages-grid">
            <div v-for="pkg in packages" :key="pkg.id" class="package-card" :class="{ 'is-active': activePackage && activePackage.package_id === pkg.id }">
              <div class="package-card-heading">
                <span class="package-type">{{ getPackageTypeLabel(pkg.type) }}</span>
                <span v-if="pkg.type === 'monthly'" class="package-badge">{{ t('packages.recommended') }}</span>
              </div>
              <h4 class="package-name">{{ pkg.name }}</h4>
              <p class="package-description">{{ pkg.description }}</p>
              <div class="package-price">
                <span class="price-symbol">{{ currencySymbol }}</span>
                <span class="price-value">{{ (pkg.price / 100).toFixed(0) }}</span>
              </div>
              <div class="package-features">
                <div class="feature-item"><Coins class="feature-icon" aria-hidden="true" /><span>{{ translateUi('uiMessages.m1156bed8216a') }}<strong>{{ formatPoints(pkg.points) }}</strong> <span class="feature-note">{{ translateUi('uiMessages.me4bafdb7ccc3') }}</span></span></div>
                <div class="feature-item"><Layers class="feature-icon" aria-hidden="true" /><span>{{ translateUi('uiMessages.m2f721f6acd6b') }}<strong>{{ pkg.concurrent_limit }}</strong></span></div>
                <div class="feature-item"><Clock3 class="feature-icon" aria-hidden="true" /><span>{{ translateUi('uiMessages.me3eb8a016259') }}<strong>{{ pkg.duration_days }}</strong> {{ translateUi('time.days') }}</span></div>
                <div v-for="discount in getPackageDiscounts(pkg)" :key="discount.type" class="feature-item"><Check class="feature-icon" aria-hidden="true" /><span>{{ discount.text }}</span></div>
              </div>
              <button type="button" class="purchase-btn" :class="{ 'is-current': isCurrentPackage(pkg.type) }" :disabled="isDowngrade(pkg.type) && !isCurrentPackage(pkg.type)" @click="purchasePackage(pkg)">
                <span v-if="isCurrentPackage(pkg.type)">{{ t('packages.renewNow') }}</span>
                <span v-else-if="isDowngrade(pkg.type)">{{ t('packages.cannotDowngrade') }}</span>
                <span v-else-if="canUpgrade(pkg.type)">{{ t('packages.upgradePackage') }}</span>
                <span v-else>{{ t('packages.buyNow') }}</span>
                <ArrowRight v-if="!isDowngrade(pkg.type)" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 购买确认弹窗 - 居中模态框 -->
      <Transition name="modal-scale">
        <div v-if="showPurchaseModal" class="purchase-modal-overlay" @click.self="closePurchaseModal">
          <div class="purchase-modal">
            <!-- 头部 -->
            <div class="modal-header">
              <div class="modal-header-content">
                <div class="modal-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M9 12l2 2 4-4"/>
                    <circle cx="12" cy="12" r="10"/>
                  </svg>
                </div>
                <div class="modal-title-group">
                  <h3 class="modal-title">{{ translateUi('uiMessages.mc447e931aca1', { value1: (selectedPackage ? purchaseInfo?.action : translateUi('packages.rechargeBtn')) }) }}</h3>
                  <p class="modal-subtitle">{{ selectedPackage ? selectedPackage.name : translateUi('user.accountRecharge') }}</p>
                </div>
              </div>
              <button class="modal-close" @click="closePurchaseModal">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12"/>
                </svg>
              </button>
            </div>

            <!-- 内容 -->
            <div v-if="selectedPackage && purchaseInfo" class="modal-body">

              <!-- 购买确认视图 -->

              <!-- 套餐权益 -->
              <div class="benefits-section">
                <div class="benefits-grid">
                  <div class="benefit-item">
                    <div class="benefit-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
                      </svg>
                    </div>
                    <div class="benefit-info">
                      <div class="benefit-value">{{ translateUi('uiMessages.m0b5bba8d3d7b', { value1: (formatPoints(selectedPackage.points)) }) }}</div>
                      <div class="benefit-label">{{ translateUi('uiMessages.mbf15f7dbfcd3') }}</div>
                    </div>
                  </div>
                  <div class="benefit-item">
                    <div class="benefit-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/>
                      </svg>
                    </div>
                    <div class="benefit-info">
                      <div class="benefit-value">{{ selectedPackage.concurrent_limit }}</div>
                      <div class="benefit-label">{{ translateUi('uiMessages.m44c5959863d8') }}</div>
                    </div>
                  </div>
                  <div class="benefit-item">
                    <div class="benefit-icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="12" cy="12" r="10"/>
                        <polyline points="12 6 12 12 16 14"/>
                      </svg>
                    </div>
                    <div class="benefit-info">
                      <div class="benefit-value">{{ translateUi('uiMessages.mb4baa30d48ff', { value1: (selectedPackage.duration_days) }) }}</div>
                      <div class="benefit-label">{{ translateUi('uiMessages.m9c2a28e8f98f') }}</div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- 价格计算区 -->
              <div class="pricing-section">
                <!-- 优惠券 -->
                <div class="coupon-row">
                  <div class="coupon-input-wrapper">
                    <input
                      v-model="purchaseCouponCode"
                      type="text"
                      :placeholder="translateUi('user.couponCode')"
                      class="coupon-input"
                      :disabled="couponLoading || appliedCoupon"
                    />
                    <button
                      v-if="!appliedCoupon"
                      @click="applyCoupon"
                      class="coupon-btn"
                      :disabled="!purchaseCouponCode || couponLoading"
                    >
                      {{ couponLoading ? '...' : translateUi('uiMessages.mcdfd0b34e491') }}
                    </button>
                    <button
                      v-else
                      @click="() => { appliedCoupon = null; couponDiscount = 0; purchaseCouponCode = '' }"
                      class="coupon-btn remove"
                    >
                      {{ translateUi('user.removeCoupon') }}
                    </button>
                  </div>
                  <div v-if="couponError" class="coupon-error">{{ couponError }}</div>
                  <div v-if="appliedCoupon" class="coupon-success">{{ translateUi('uiMessages.m7dcb7a1eef68', { value1: (formatMoney(couponDiscount)) }) }}</div>
                </div>

                <!-- 价格明细 -->
                <div class="price-breakdown">
                  <div class="price-row">
                    <span class="price-label">{{ translateUi('uiMessages.m91886a0922ef') }}</span>
                    <span class="price-value">{{ formatMoney(purchaseInfo.totalAmount) }}</span>
                  </div>
                  <div v-if="purchaseInfo.upgradeDiscount > 0" class="price-row discount">
                    <span class="price-label">{{ translateUi('uiMessages.m288f601c81ac') }}</span>
                    <span class="price-value">-{{ formatMoney(purchaseInfo.upgradeDiscount) }}</span>
                  </div>
                  <div v-if="purchaseInfo.couponDiscount > 0" class="price-row discount">
                    <span class="price-label">{{ translateUi('uiMessages.m3e2581c8de38') }}</span>
                    <span class="price-value">-{{ formatMoney(purchaseInfo.couponDiscount) }}</span>
                  </div>
                  <div class="price-row">
                    <span class="price-label">
                      {{ translateUi('packages.accountBalance') }}
                      <span class="balance-hint">{{ formatMoney(purchaseInfo.balance) }}</span>
                    </span>
                    <span class="price-value">-{{ formatMoney(purchaseInfo.balanceUsed) }}</span>
                  </div>
                </div>

                <!-- 应付金额 -->
                <div class="total-row">
                  <span class="total-label">{{ purchaseInfo.needOnlinePayment ? translateUi('uiMessages.m05c45fac7201') : translateUi('uiMessages.m55c5630730c0') }}</span>
                  <span class="total-value">{{ formatMoney(purchaseInfo.needPay) }}</span>
                </div>
              </div>


              <!-- 余额充足提示 -->
              <div v-if="!purchaseInfo.needOnlinePayment" class="balance-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                  <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
                <span>{{ translateUi('uiMessages.mc639d9ed2b45') }}</span>
              </div>

              <!-- 错误提示 -->
              <div v-if="purchaseError" class="error-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                <span>{{ purchaseError }}</span>
              </div>

            </div>

            <!-- 底部按钮（等待支付时隐藏） -->
            <div class="modal-footer">
              <button class="btn-cancel" @click="closePurchaseModal">{{ translateUi('common.cancel') }}</button>
              <button
                class="btn-confirm"
                @click="confirmPurchase"
                :disabled="purchaseLoading"
              >
                <span v-if="purchaseLoading" class="loading-dot"></span>
                {{ purchaseLoading ? translateUi('common.processing') : (purchaseInfo?.needOnlinePayment ? translateUi('uiMessages.mfe824971dad7') : translateUi('packages.purchaseConfirm')) }}
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <!-- 余额划转永久积分弹窗 -->
      <Transition name="modal-scale">
        <div v-if="showConvertModal" class="convert-modal-overlay" @click.self="closeConvertModal">
          <div class="convert-modal">
            <div class="modal-header">
              <div class="modal-header-content">
                <div class="modal-icon convert-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="17 1 21 5 17 9"/>
                    <path d="M3 11V9a4 4 0 0 1 4-4h14"/>
                    <polyline points="7 23 3 19 7 15"/>
                    <path d="M21 13v2a4 4 0 0 1-4 4H3"/>
                  </svg>
                </div>
                <div class="modal-title-group">
                  <h3 class="modal-title">{{ translateUi('uiMessages.m3e7955452005') }}</h3>
                  <p class="modal-subtitle">{{ translateUi('uiMessages.m7df91ec0ffad') }}</p>
                </div>
              </div>
              <button class="modal-close" @click="closeConvertModal">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12"/>
                </svg>
              </button>
            </div>
            <div class="modal-body">
              <!-- 当前资产信息 -->
              <div class="convert-assets-info">
                <div class="convert-asset-item">
                  <span class="convert-asset-label">{{ translateUi('uiMessages.m32cdac4f29d7') }}</span>
                  <span class="convert-asset-value">{{ formatMoney(user?.balance || 0) }}</span>
                </div>
                <div class="convert-asset-divider">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <line x1="5" y1="12" x2="19" y2="12"/>
                    <polyline points="12 5 19 12 12 19"/>
                  </svg>
                </div>
                <div class="convert-asset-item">
                  <span class="convert-asset-label">{{ translateUi('imageGen.permanentPoints') }}</span>
                  <span class="convert-asset-value permanent">{{ formatPoints(user?.points || 0) }}</span>
                </div>
              </div>

              <!-- 汇率提示 -->
              <div class="convert-rate-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="16" x2="12" y2="12"/>
                  <line x1="12" y1="8" x2="12.01" y2="8"/>
                </svg>
                <span>{{ translateUi('uiMessages.mf075f934ac3b', { value1: (currencyUnitLabel), value2: (convertExchangeRate) }) }}</span>
              </div>

              <!-- 输入金额 -->
              <div class="convert-input-section">
                <label class="convert-input-label">{{ translateUi('uiMessages.m3f1fed5cf9e7', { value1: (currencyUnitLabel) }) }}</label>
                <div class="convert-input-wrapper">
                  <span class="convert-currency">{{ currencySymbol }}</span>
                  <input
                    v-model="convertAmount"
                    type="number"
                    :placeholder="translateUi('uiMessages.m5a32113da9bb', { value1: (currencyUnitLabel) })"
                    min="1"
                    step="1"
                    class="convert-input"
                  />
                </div>
              </div>

              <!-- 预计获得积分 -->
              <div v-if="convertCalculatedPoints > 0" class="convert-preview">
                <span class="convert-preview-label">{{ translateUi('uiMessages.m9d97db483907') }}</span>
                <span class="convert-preview-value">{{ translateUi('uiMessages.mb7df782407ba', { value1: (formatPoints(convertCalculatedPoints)) }) }}</span>
              </div>

              <!-- 成功提示 -->
              <div v-if="convertSuccess" class="convert-success-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                  <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
                <span>{{ convertSuccess }}</span>
              </div>

              <!-- 错误提示 -->
              <div v-if="convertError" class="convert-error-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                <span>{{ convertError }}</span>
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn-cancel" @click="closeConvertModal">{{ translateUi('common.cancel') }}</button>
              <button
                class="btn-confirm"
                @click="submitConvert"
                :disabled="convertLoading || !convertAmount || convertCalculatedPoints <= 0"
              >
                <span v-if="convertLoading" class="loading-dot"></span>
                {{ convertLoading ? translateUi('common.processing') : translateUi('user.confirmTransfer') }}
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <!-- 永久积分转让弹窗 -->
      <Transition name="modal-scale">
        <div v-if="showTransferPointsModal" class="transfer-modal-overlay" @click.self="closeTransferPointsModal">
          <div class="transfer-modal">
            <div class="modal-header">
              <div class="modal-header-content">
                <div class="modal-icon transfer-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                    <circle cx="8.5" cy="7" r="4"/>
                    <polyline points="17 11 19 13 23 9"/>
                  </svg>
                </div>
                <div class="modal-title-group">
                  <h3 class="modal-title">{{ translateUi('uiMessages.mdb639af1deee') }}</h3>
                  <p class="modal-subtitle">{{ translateUi('uiMessages.m3379eddf1647', { value1: (formatPoints(user?.points || 0)) }) }}</p>
                </div>
              </div>
              <button class="modal-close" @click="closeTransferPointsModal">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M18 6L6 18M6 6l12 12"/>
                </svg>
              </button>
            </div>
            <div class="modal-body">
              <!-- 搜索接收用户 -->
              <div class="transfer-field">
                <label class="transfer-field-label">{{ translateUi('uiMessages.m64931b069744') }}</label>
                <div class="transfer-search-wrapper">
                  <input
                    v-model="transferPointsForm.recipientQuery"
                    type="text"
                    :placeholder="translateUi('uiMessages.md5a01dff5d3b')"
                    class="transfer-search-input"
                    @input="handleRecipientSearch"
                    :disabled="!!transferPointsForm.selectedRecipient"
                  />
                  <button
                    v-if="transferPointsForm.selectedRecipient"
                    class="transfer-clear-btn"
                    @click="clearRecipient"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                      <line x1="18" y1="6" x2="6" y2="18"/>
                      <line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                  </button>
                </div>
                <!-- 搜索结果下拉 -->
                <div v-if="recipientSuggestions.length > 0 && !transferPointsForm.selectedRecipient" class="transfer-suggestions">
                  <div
                    v-for="u in recipientSuggestions"
                    :key="u.id"
                    class="transfer-suggestion-item"
                    @click="selectRecipient(u)"
                  >
                    <div class="suggestion-avatar">{{ (u.username || u.email || '?')[0].toUpperCase() }}</div>
                    <div class="suggestion-info">
                      <span class="suggestion-name">{{ u.username || translateUi('uiMessages.mc4ba6cb05c0c') }}</span>
                      <span class="suggestion-email">{{ u.email }}</span>
                    </div>
                  </div>
                </div>
                <div v-if="transferPointsForm.recipientError" class="transfer-field-error">{{ transferPointsForm.recipientError }}</div>
              </div>

              <!-- 已选中用户 -->
              <div v-if="transferPointsForm.selectedRecipient" class="transfer-selected-user">
                <div class="selected-user-avatar">{{ (transferPointsForm.selectedRecipient.username || transferPointsForm.selectedRecipient.email || '?')[0].toUpperCase() }}</div>
                <div class="selected-user-info">
                  <span class="selected-user-name">{{ transferPointsForm.selectedRecipient.username || translateUi('uiMessages.mc4ba6cb05c0c') }}</span>
                  <span class="selected-user-email">{{ transferPointsForm.selectedRecipient.email }}</span>
                </div>
                <svg class="selected-user-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                  <polyline points="22 4 12 14.01 9 11.01"/>
                </svg>
              </div>

              <!-- 转让数量 -->
              <div class="transfer-field">
                <label class="transfer-field-label">{{ translateUi('uiMessages.m32f04dd740f5') }}</label>
                <input
                  v-model.number="transferPointsForm.amount"
                  type="number"
                  :placeholder="translateUi('uiMessages.mcf6650bf4071')"
                  min="1"
                  :max="user?.points || 0"
                  class="transfer-amount-input"
                />
                <div v-if="transferPointsForm.amountError" class="transfer-field-error">{{ transferPointsForm.amountError }}</div>
              </div>

              <!-- 备注 -->
              <div class="transfer-field">
                <label class="transfer-field-label">{{ translateUi('uiMessages.mb405227c7e3f') }}</label>
                <input
                  v-model="transferPointsForm.memo"
                  type="text"
                  :placeholder="translateUi('uiMessages.m23f26727df07')"
                  class="transfer-memo-input"
                />
              </div>

              <!-- 错误提示 -->
              <div v-if="transferPointsError" class="convert-error-tip">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                <span>{{ transferPointsError }}</span>
              </div>
            </div>
            <div class="modal-footer">
              <button class="btn-cancel" @click="closeTransferPointsModal">{{ translateUi('common.cancel') }}</button>
              <button
                class="btn-confirm"
                @click="confirmTransferPoints"
                :disabled="!canTransferPoints || transferringPoints"
              >
                <span v-if="transferringPoints" class="loading-dot"></span>
                {{ transferringPoints ? translateUi('common.processing') : translateUi('uiMessages.me7a4b20fbac2') }}
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <!-- 转让二次确认弹窗 -->
      <Transition name="modal-scale">
        <div v-if="showTransferConfirm" class="transfer-confirm-overlay" @click.self="showTransferConfirm = false">
          <div class="transfer-confirm-modal">
            <div class="confirm-icon-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="32" height="32">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                <line x1="12" y1="9" x2="12" y2="13"/>
                <line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
            </div>
            <h3 class="confirm-title">{{ translateUi('uiMessages.m43a80bd77945') }}</h3>
            <p class="confirm-desc">
              {{ translateUi('uiMessages.m2c396b7a8c6d') }} <span class="confirm-highlight">{{ transferPointsForm.selectedRecipient?.username || transferPointsForm.selectedRecipient?.email }}</span>
              {{ translateUi('packages.transfer') }} <span class="confirm-highlight">{{ formatPoints(transferPointsForm.amount) }}</span> {{ translateUi('uiMessages.mf0d90de3376b') }}
            </p>
            <div class="confirm-btn-group">
              <button class="btn-cancel" @click="showTransferConfirm = false">{{ translateUi('common.cancel') }}</button>
              <button class="btn-confirm btn-danger" @click="executeTransferPoints" :disabled="transferringPoints">
                <span v-if="transferringPoints" class="loading-dot"></span>
                {{ transferringPoints ? translateUi('common.processing') : translateUi('uiMessages.me7a4b20fbac2') }}
              </button>
            </div>
          </div>
        </div>
      </Transition>

      <!-- Toast 通知 -->
      <Transition name="toast-slide">
        <div v-if="toastInfo.show" class="toast-notification" :class="toastInfo.type" @click="closeToast">
          <div class="toast-icon">
            <svg v-if="toastInfo.type === 'success'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
              <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <div class="toast-content">
            <div class="toast-title">{{ toastInfo.title }}</div>
            <div class="toast-message">{{ toastInfo.message }}</div>
          </div>
        </div>
      </Transition>

      <!-- 充值弹窗 -->
      <div v-if="showRechargeModal" class="recharge-modal-overlay" @click.self="closeRechargeModal">
        <div class="recharge-modal-container">
          <!-- 头部 -->
          <div class="recharge-modal-header">
            <h3>{{ translateUi('user.accountRecharge') }}</h3>
            <button class="close-btn" @click="closeRechargeModal">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>

          <!-- 内容 -->
          <div class="recharge-modal-body">
            <!-- 充值卡片选择（有配置时显示） -->
            <div v-if="rechargeCards.length > 0" class="recharge-section">
              <label class="section-label">{{ translateUi('uiMessages.maf82a2e314b1') }}</label>
              <div class="quick-amounts">
                <button
                  v-for="card in rechargeCards"
                  :key="card.id"
                  class="amount-btn card-btn-v2"
                  :class="{ active: selectedRechargeCard?.id === card.id }"
                  @click="selectRechargeCard(card)"
                >
                  <span v-if="card.bonus_enabled" class="bonus-star">★</span>
                  <div class="card-amount-v2">{{ currencySymbol }}{{ (card.amount / 100).toFixed(0) }}</div>
                  <div v-if="card.bonus_enabled" class="card-bonus-hover">
                    <span v-if="card.bonus_type === 'random'">{{ translateUi('uiMessages.m36c92eefe1c4', { value1: (card.bonus_min), value2: (card.bonus_max) }) }}</span>
                    <span v-else>{{ translateUi('uiMessages.mff467e49bb29', { value1: (card.bonus_fixed) }) }}</span>
                  </div>
                </button>
              </div>
            </div>

            <!-- 快捷金额选择（无充值卡片配置时回退显示） -->
            <div v-else class="recharge-section">
              <label class="section-label">{{ translateUi('uiMessages.maf82a2e314b1') }}</label>
              <div class="quick-amounts">
                <button
                  v-for="item in quickAmounts"
                  :key="item.value"
                  class="amount-btn"
                  :class="{ active: rechargeAmount === item.value }"
                  @click="selectQuickAmount(item.value)"
                >
                  {{ item.label }}
                </button>
              </div>
            </div>

            <!-- 自定义金额 -->
            <div class="recharge-section">
              <label class="section-label">{{ translateUi('uiMessages.m532ab77c2437', { value1: (currencyUnitLabel) }) }}</label>
              <div class="custom-amount-wrapper">
                <span class="currency-prefix">{{ currencySymbol }}</span>
                <input
                  type="number"
                  v-model="customAmount"
                  :placeholder="rechargeAmountPlaceholder"
                  :min="rechargeLimits.minAmount"
                  :max="rechargeLimits.maxAmount"
                  class="custom-amount-input"
                  @input="rechargeAmount = null; selectedRechargeCard = null"
                />
              </div>
            </div>

            <!-- 错误提示 -->
            <div v-if="rechargeError" class="recharge-error">
              {{ rechargeError }}
            </div>
          </div>

          <!-- 底部按钮 -->
          <div class="recharge-modal-footer">
            <button
              class="confirm-recharge-btn"
              @click="confirmRecharge"
              :disabled="rechargeLoading || (getRechargeAmountInCents() <= 0)"
            >
              <span v-if="rechargeLoading" class="loading-dot"></span>
              {{ rechargeLoading ? translateUi('common.processing') : translateUi('user.confirmRecharge') }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.close-btn {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: transparent;
  border: 1px solid #2a2a2a;
  color: #888888;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s ease;
}

.close-btn:hover {
  background: #2a2a2a;
  border-color: #3a3a3a;
  color: #ffffff;
}

.close-btn svg {
  width: 18px;
  height: 18px;
}

/* 弹窗动画 */
.modal-fade-enter-active,
.modal-fade-leave-active {
  transition: all 0.3s ease;
}

.modal-fade-enter-from,
.modal-fade-leave-to {
  opacity: 0;
}

.modal-fade-enter-from .package-modal-container,
.modal-fade-leave-to .package-modal-container {
  transform: scale(0.95) translateY(20px);
}

/* 响应式 */

/* ========== 购买确认模态框样式 ========== */
.purchase-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10001;
  padding: 20px;
}

.purchase-modal {
  width: 100%;
  max-width: 420px;
  background: linear-gradient(180deg, #1c1c1e 0%, #141416 100%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 20px;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

/* 头部 */
.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.modal-header-content {
  display: flex;
  align-items: center;
  gap: 14px;
}

.modal-icon {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.modal-icon svg {
  width: 22px;
  height: 22px;
  color: rgba(255, 255, 255, 0.8);
}

.modal-title-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.modal-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  color: #fff;
}

.modal-subtitle {
  margin: 0;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
}

.modal-close {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all 0.2s;
}

.modal-close:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}

.modal-close svg {
  width: 16px;
  height: 16px;
}

/* 内容区 */
.modal-body {
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 套餐权益 */
.benefits-section {
  background: rgba(255, 255, 255, 0.04);
  border-radius: 14px;
  padding: 16px;
}

.benefits-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.benefit-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}

.benefit-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
}

.benefit-icon svg {
  width: 18px;
  height: 18px;
  color: rgba(255, 255, 255, 0.7);
}

.benefit-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.benefit-value {
  font-size: 16px;
  font-weight: 700;
  color: #fff;
}

.benefit-label {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.45);
}

/* 价格计算区 */
.pricing-section {
  background: rgba(255, 255, 255, 0.04);
  border-radius: 14px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 优惠券行 */
.coupon-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.coupon-input-wrapper {
  display: flex;
  gap: 8px;
}

.coupon-input {
  flex: 1;
  padding: 10px 14px;
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  color: #fff;
  font-size: 13px;
  outline: none;
  transition: all 0.2s;
}

.coupon-input:focus {
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(0, 0, 0, 0.4);
}

.coupon-input::placeholder {
  color: rgba(255, 255, 255, 0.3);
}

.coupon-input:disabled {
  opacity: 0.6;
}

.coupon-btn {
  padding: 10px 16px;
  background: rgba(255, 255, 255, 0.1);
  border: none;
  border-radius: 10px;
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.coupon-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.15);
}

.coupon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.coupon-btn.remove {
  color: #ef4444;
}

.coupon-error {
  font-size: 12px;
  color: #ef4444;
  padding-left: 2px;
}

.coupon-success {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.7);
  padding-left: 2px;
}

/* 价格明细 */
.price-breakdown {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.price-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.65);
}

.price-row.discount {
  color: rgba(255, 255, 255, 0.7);
}

.price-label {
  display: flex;
  align-items: center;
  gap: 6px;
}

.balance-hint {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.35);
}

/* 应付金额 */
.total-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.total-label {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.7);
}

.total-value {
  font-size: 28px;
  font-weight: 700;
  color: #fff;
  letter-spacing: -0.5px;
}

/* 支付方式 */
.payment-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.payment-label {
  font-size: 12px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.5);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.payment-grid {
  display: flex;
  gap: 10px;
}

.payment-item {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.04);
  border: 2px solid transparent;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.payment-item:hover {
  background: rgba(255, 255, 255, 0.06);
}

.payment-item.active {
  border-color: #fff;
  background: rgba(255, 255, 255, 0.08);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  border: 0;
}

.payment-radio-dot {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.3);
  position: relative;
  transition: all 0.2s;
  flex-shrink: 0;
}

.payment-item.active .payment-radio-dot {
  border-color: #fff;
}

.payment-item.active .payment-radio-dot::after {
  content: '';
  position: absolute;
  inset: 3px;
  background: #fff;
  border-radius: 50%;
}

.payment-text {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.8);
}

.payment-item.active .payment-text {
  color: #fff;
  font-weight: 500;
}

/* 提示信息 */
.balance-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 10px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
}

.balance-tip svg {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.error-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  background: rgba(239, 68, 68, 0.1);
  border-radius: 10px;
  font-size: 13px;
  color: #ef4444;
}

.error-tip svg {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

/* 底部按钮 */
.modal-footer {
  display: flex;
  gap: 10px;
  padding: 16px 24px 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.btn-cancel {
  flex: 1;
  padding: 14px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 12px;
  color: rgba(255, 255, 255, 0.7);
  font-size: 15px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-cancel:hover {
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.25);
  color: #fff;
}

.btn-confirm {
  flex: 1.5;
  padding: 14px;
  background: linear-gradient(135deg, #fff 0%, #e8e8e8 100%);
  border: none;
  border-radius: 12px;
  color: #111;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.btn-confirm:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px rgba(255, 255, 255, 0.15);
}

.btn-confirm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.loading-dot {
  width: 16px;
  height: 16px;
  border: 2px solid transparent;
  border-top-color: #111;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

/* ========== 等待支付样式 ========== */
.payment-waiting {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 顶部状态 */
.waiting-header {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 14px;
}

.waiting-icon-wrap {
  width: 48px;
  height: 48px;
  position: relative;
  flex-shrink: 0;
}

.waiting-icon-inner {
  width: 100%;
  height: 100%;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
}

.waiting-icon-inner svg {
  width: 22px;
  height: 22px;
  color: rgba(255, 255, 255, 0.7);
}

.waiting-spinner {
  position: absolute;
  inset: -3px;
  border-radius: 14px;
  border: 2px solid transparent;
  border-top-color: rgba(255, 255, 255, 0.4);
  animation: spin 1s linear infinite;
}

.waiting-text {
  flex: 1;
}

.waiting-title {
  font-size: 15px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 2px;
}

.waiting-subtitle {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
}

/* 订单信息卡片 */
.waiting-order-card {
  background: rgba(255, 255, 255, 0.04);
  border-radius: 12px;
  padding: 14px 16px;
}

.order-info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.order-info-label {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
}

.order-info-value {
  font-size: 14px;
  font-weight: 500;
  color: #fff;
}

.order-info-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.08);
  margin: 10px 0;
}

.order-info-amount {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
  letter-spacing: -0.5px;
}

/* 步骤指示器 */
.waiting-steps-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  padding: 16px 0 8px;
}

.step-dot {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.15);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.5);
}

.step-dot.active {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.3);
  color: #fff;
}

.step-line {
  width: 48px;
  height: 1px;
  background: rgba(255, 255, 255, 0.15);
}

.waiting-steps-labels {
  display: flex;
  justify-content: space-between;
  padding: 0 8px;
  font-size: 11px;
  color: rgba(255, 255, 255, 0.4);
}

/* 错误提示 */
.waiting-error {
  padding: 10px 14px;
  background: rgba(239, 68, 68, 0.12);
  border-radius: 8px;
  font-size: 13px;
  color: #f87171;
  text-align: center;
}

/* 操作按钮组 */
.waiting-btn-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 4px;
}

.waiting-btn-primary {
  width: 100%;
  padding: 14px;
  background: #fff;
  border: none;
  border-radius: 12px;
  color: #111;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}

.waiting-btn-primary:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(255, 255, 255, 0.15);
}

.waiting-btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.waiting-btn-row {
  display: flex;
  gap: 10px;
}

.waiting-btn-secondary {
  flex: 1;
  padding: 12px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.8);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.waiting-btn-secondary:hover {
  background: rgba(255, 255, 255, 0.12);
  border-color: rgba(255, 255, 255, 0.2);
}

.waiting-btn-ghost {
  flex: 1;
  padding: 12px;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  color: rgba(255, 255, 255, 0.5);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
}

.waiting-btn-ghost:hover {
  border-color: rgba(255, 255, 255, 0.15);
  color: rgba(255, 255, 255, 0.7);
}

/* 模态框动画 */
.modal-scale-enter-active {
  transition: all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.modal-scale-leave-active {
  transition: all 0.2s ease-in;
}

.modal-scale-enter-from,
.modal-scale-leave-to {
  opacity: 0;
}

.modal-scale-enter-from .purchase-modal,
.modal-scale-leave-to .purchase-modal {
  transform: scale(0.92);
  opacity: 0;
}

/* 响应式 */
@media (max-width: 480px) {
  .purchase-modal {
    max-width: 100%;
    border-radius: 16px;
  }

  .benefits-grid {
    gap: 8px;
  }

  .benefit-value {
    font-size: 14px;
  }

  .total-value {
    font-size: 24px;
  }

  .payment-grid {
    flex-direction: column;
  }
}

/* 矮屏幕适配 - 确保支付按钮可见 */
@media (max-height: 700px) {
  
  .package-price-display {
    font-size: 22px;
    margin: 10px 0;
  }
  
  .features-list {
    gap: 6px;
    margin-bottom: 14px;
  }
  
  .purchase-button {
    padding: 10px 16px;
    font-size: 13px;
  }
}

@media (max-height: 550px) {
  
  .package-price-display {
    font-size: 20px;
    margin: 8px 0;
  }
  
  /* 购买确认弹窗紧凑化 */
  .purchase-modal {
    padding: 20px;
  }
  
  .purchase-modal-body {
    padding: 16px;
    gap: 14px;
  }

  .benefits-grid {
    gap: 10px;
  }

  .benefit-item {
    padding: 10px;
  }

  .price-summary {
    padding: 14px;
  }

  .purchase-modal-footer {
    padding: 16px;
    gap: 10px;
  }

  .btn-cancel,
  .btn-confirm {
    padding: 10px 20px;
    font-size: 14px;
  }
}

/* ========== 划转弹窗样式 ========== */
.convert-modal-overlay,
.transfer-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10002;
  padding: 20px;
}

.convert-modal,
.transfer-modal {
  width: 100%;
  max-width: 420px;
  background: linear-gradient(180deg, #1c1c1e 0%, #141416 100%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 20px;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

.convert-icon {
  background: rgba(255, 255, 255, 0.08) !important;
  border-color: rgba(255, 255, 255, 0.12) !important;
}

.convert-icon svg {
  color: rgba(255, 255, 255, 0.8) !important;
}

.transfer-icon {
  background: rgba(255, 255, 255, 0.08) !important;
  border-color: rgba(255, 255, 255, 0.12) !important;
}

.transfer-icon svg {
  color: rgba(255, 255, 255, 0.8) !important;
}

/* 划转资产信息 */
.convert-assets-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 14px;
}

.convert-asset-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  flex: 1;
}

.convert-asset-label {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
}

.convert-asset-value {
  font-size: 20px;
  font-weight: 700;
  color: #fff;
}

.convert-asset-value.permanent {
  color: #fff;
}

.convert-asset-divider {
  color: rgba(255, 255, 255, 0.3);
  flex-shrink: 0;
  display: flex;
  align-items: center;
}

/* 汇率提示 */
.convert-rate-tip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 10px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.6);
}

/* 输入区 */
.convert-input-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.convert-input-label {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
  font-weight: 500;
}

.convert-input-wrapper {
  display: flex;
  align-items: center;
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 0 16px;
  transition: border-color 0.2s;
}

.convert-input-wrapper:focus-within {
  border-color: rgba(255, 255, 255, 0.3);
}

.convert-currency {
  font-size: 18px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.5);
  margin-right: 8px;
}

.convert-input {
  flex: 1;
  background: transparent;
  border: none;
  outline: none;
  padding: 14px 0;
  color: #fff;
  font-size: 18px;
  font-weight: 500;
}

.convert-input::placeholder {
  color: rgba(255, 255, 255, 0.25);
  font-size: 14px;
  font-weight: 400;
}

.convert-input::-webkit-outer-spin-button,
.convert-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

/* 预计获得 */
.convert-preview {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
}

.convert-preview-label {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
}

.convert-preview-value {
  font-size: 16px;
  font-weight: 700;
  color: #ffffff;
}

/* 成功/错误提示 */
.convert-success-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 10px;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.7);
}

.convert-error-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  background: rgba(239, 68, 68, 0.1);
  border-radius: 10px;
  font-size: 13px;
  color: #ef4444;
}

/* ========== 转让弹窗字段样式 ========== */
.transfer-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  position: relative;
}

.transfer-field-label {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
  font-weight: 500;
}

.transfer-search-wrapper {
  position: relative;
  display: flex;
  align-items: center;
}

.transfer-search-input,
.transfer-amount-input,
.transfer-memo-input {
  width: 100%;
  padding: 12px 16px;
  background: rgba(0, 0, 0, 0.3);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  color: #fff;
  font-size: 14px;
  outline: none;
  transition: border-color 0.2s;
}

.transfer-search-input:focus,
.transfer-amount-input:focus,
.transfer-memo-input:focus {
  border-color: rgba(255, 255, 255, 0.3);
}

.transfer-search-input::placeholder,
.transfer-amount-input::placeholder,
.transfer-memo-input::placeholder {
  color: rgba(255, 255, 255, 0.25);
}

.transfer-search-input:disabled {
  opacity: 0.7;
}

.transfer-amount-input::-webkit-outer-spin-button,
.transfer-amount-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.transfer-clear-btn {
  position: absolute;
  right: 12px;
  background: rgba(255, 255, 255, 0.1);
  border: none;
  border-radius: 50%;
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: rgba(255, 255, 255, 0.6);
  transition: all 0.2s;
}

.transfer-clear-btn:hover {
  background: rgba(255, 255, 255, 0.2);
  color: #fff;
}

/* 搜索建议下拉 */
.transfer-suggestions {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  margin-top: 4px;
  background: #1c1c1e;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  overflow: hidden;
  z-index: 10;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
}

.transfer-suggestion-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  cursor: pointer;
  transition: background 0.15s;
}

.transfer-suggestion-item:hover {
  background: rgba(255, 255, 255, 0.06);
}

.suggestion-avatar,
.selected-user-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, #3a3a3a 0%, #555555 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  color: #fff;
  flex-shrink: 0;
}

.suggestion-info,
.selected-user-info {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1;
  min-width: 0;
}

.suggestion-name,
.selected-user-name {
  font-size: 14px;
  font-weight: 500;
  color: #fff;
}

.suggestion-email,
.selected-user-email {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.45);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.transfer-field-error {
  font-size: 12px;
  color: #ef4444;
  padding-left: 2px;
}

/* 已选中用户 */
.transfer-selected-user {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
}

.selected-user-check {
  color: rgba(255, 255, 255, 0.7);
  flex-shrink: 0;
}

/* ========== 转让确认弹窗 ========== */
.transfer-confirm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.85);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10003;
  padding: 20px;
}

.transfer-confirm-modal {
  width: 100%;
  max-width: 360px;
  background: linear-gradient(180deg, #1c1c1e 0%, #141416 100%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 20px;
  padding: 32px 24px 24px;
  text-align: center;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.5);
}

.confirm-icon-wrap {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 16px;
  color: rgba(255, 255, 255, 0.7);
}

.confirm-title {
  font-size: 18px;
  font-weight: 600;
  color: #fff;
  margin: 0 0 8px;
}

.confirm-desc {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.6);
  line-height: 1.5;
  margin: 0 0 24px;
}

.confirm-highlight {
  color: #ffffff;
  font-weight: 600;
}

.confirm-btn-group {
  display: flex;
  gap: 10px;
}

.btn-danger {
  background: linear-gradient(135deg, #555555 0%, #3a3a3a 100%) !important;
  color: #fff !important;
}

.btn-danger:hover:not(:disabled) {
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.3) !important;
}

/* ========== Toast 通知 ========== */
.toast-notification {
  position: fixed;
  top: 24px;
  right: 24px;
  z-index: 10100;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 20px;
  border-radius: 14px;
  min-width: 280px;
  max-width: 400px;
  cursor: pointer;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
}

.toast-notification.success {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.04) 100%);
  border: 1px solid rgba(255, 255, 255, 0.15);
}

.toast-notification.error {
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.08) 0%, rgba(255, 255, 255, 0.04) 100%);
  border: 1px solid rgba(255, 255, 255, 0.15);
}

.toast-icon {
  flex-shrink: 0;
  margin-top: 1px;
}

.toast-notification.success .toast-icon {
  color: rgba(255, 255, 255, 0.7);
}

.toast-notification.error .toast-icon {
  color: rgba(255, 255, 255, 0.7);
}

.toast-content {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toast-title {
  font-size: 14px;
  font-weight: 600;
  color: #fff;
}

.toast-message {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.6);
  line-height: 1.4;
}

/* Toast 动画 */
.toast-slide-enter-active {
  transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.toast-slide-leave-active {
  transition: all 0.2s ease-in;
}

.toast-slide-enter-from {
  opacity: 0;
  transform: translateX(40px);
}

.toast-slide-leave-to {
  opacity: 0;
  transform: translateX(40px);
}

/* 等待支付视图响应式 */
@media (max-height: 600px) {
  .waiting-view {
    padding: 24px 20px;
  }
  
  .waiting-icon-container {
    margin-bottom: 16px;
  }
  
  .waiting-icon-bg {
    width: 56px;
    height: 56px;
  }
  
  .waiting-title {
    font-size: 18px;
  }
  
  .waiting-subtitle {
    font-size: 13px;
  }
  
  .order-info-card {
    padding: 12px 16px;
    margin: 12px 0;
  }
  
  .waiting-steps {
    margin: 12px 0;
    gap: 6px;
  }
  
  .step-number {
    width: 22px;
    height: 22px;
    font-size: 11px;
  }
  
  .step-text {
    font-size: 12px;
  }
  
  .waiting-actions {
    gap: 8px;
    margin-top: 16px;
  }
  
  .btn-confirm-payment {
    padding: 10px 24px;
    font-size: 14px;
  }
}

/* 套餐购买：使用画布主题变量统一昼夜模式。 */
.package-modal-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10000;
  padding: 24px;
  background: rgba(0, 0, 0, .55);
  backdrop-filter: blur(6px);
}
.package-modal-overlay.account-action-overlay { background: transparent; backdrop-filter: none; }
.package-modal-container {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 1040px;
  max-height: calc(100dvh - 48px);
  overflow: hidden;
  border: 1px solid var(--canvas-border-default);
  border-radius: 16px;
  background: var(--canvas-bg-tertiary);
  color: var(--canvas-text-primary);
  box-shadow: var(--canvas-shadow-lg);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 13px;
  line-height: 1.5;
}
.package-modal-header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 20px 24px;
  border-bottom: 1px solid var(--canvas-border-subtle);
}
.header-left { display: flex; flex: 1; align-items: center; gap: 12px; min-width: 0; }
.header-left > div { min-width: 0; }
.header-icon-wrap {
  display: grid;
  flex: 0 0 36px;
  place-items: center;
  height: 36px;
  border: 1px solid var(--canvas-border-subtle);
  border-radius: 10px;
  background: var(--canvas-bg-secondary);
}
.header-icon { width: 18px; height: 18px; stroke-width: 1.75; }
.header-title { margin: 0; color: var(--canvas-text-primary); font-size: 18px; font-weight: 600; line-height: 1.4; }
.header-subtitle { margin: 3px 0 0; color: var(--canvas-text-secondary); font-size: 12px; }
.package-modal-container .close-btn {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-color: var(--canvas-border-subtle);
  background: transparent;
  color: var(--canvas-text-secondary);
}
.package-modal-container .close-btn:hover { background: var(--canvas-bg-secondary); border-color: var(--canvas-border-active); color: var(--canvas-text-primary); }
.package-modal-container .close-btn svg { width: 16px; height: 16px; stroke-width: 1.75; }
.package-modal-body { flex: 1; min-height: 0; padding: 20px 24px 24px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--canvas-scrollbar-thumb) transparent; }
.package-modal-body::-webkit-scrollbar { width: 6px; }
.package-modal-body::-webkit-scrollbar-thumb { border-radius: 3px; background: var(--canvas-scrollbar-thumb); }
.package-modal-body::-webkit-scrollbar-thumb:hover { background: var(--canvas-scrollbar-thumb-hover); }
.active-package-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 0 16px;
  padding: 12px 16px;
  border: 1px solid var(--canvas-border-subtle);
  border-radius: 10px;
  background: var(--canvas-bg-secondary);
}
.banner-icon { width: 20px; height: 20px; flex-shrink: 0; color: var(--canvas-text-secondary); stroke-width: 1.75; }
.banner-info { display: flex; flex: 1; align-items: baseline; flex-wrap: wrap; gap: 8px; min-width: 0; }
.banner-label, .banner-stats { color: var(--canvas-text-secondary); font-size: 12px; }
.banner-name { color: var(--canvas-text-primary); font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
.banner-stats { display: flex; flex-wrap: wrap; gap: 16px; }
.banner-stats strong { margin-left: 4px; color: var(--canvas-text-primary); font-weight: 500; }
.assets-section { margin: 0 0 24px; }
.assets-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.asset-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 16px; border: 1px solid var(--canvas-border-subtle); border-radius: 12px; background: var(--canvas-bg-secondary); }
.asset-heading { display: flex; align-items: center; gap: 8px; }
.asset-icon { display: grid; place-items: center; width: 28px; height: 28px; flex-shrink: 0; border: 1px solid var(--canvas-border-subtle); border-radius: 8px; background: var(--canvas-bg-tertiary); color: var(--canvas-text-secondary); }
.asset-icon svg { width: 16px; height: 16px; stroke-width: 1.75; }
.asset-label { color: var(--canvas-text-secondary); font-size: 12px; }
.asset-value { color: var(--canvas-text-primary); font-size: 24px; font-weight: 600; line-height: 1.25; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.asset-footer { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; min-height: 30px; margin-top: auto; }
.asset-hint { color: var(--canvas-text-secondary); font-size: 12px; }
.balance-actions { justify-content: flex-start; }
.asset-action-btn, .recharge-entry-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 30px;
  padding: 5px 9px;
  border: 1px solid var(--canvas-border-default);
  border-radius: 6px;
  background: var(--canvas-bg-tertiary);
  color: var(--canvas-text-primary);
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
  cursor: pointer;
}
.asset-action-btn svg, .recharge-entry-btn svg { width: 13px; height: 13px; stroke-width: 1.75; flex-shrink: 0; }
.asset-action-btn:hover { background: var(--canvas-bg-secondary); border-color: var(--canvas-border-active); }
.recharge-entry-btn { background: var(--canvas-text-primary); border-color: var(--canvas-text-primary); color: var(--canvas-bg-primary); }
.recharge-entry-btn:hover { opacity: .85; }
.convert-hint { display: flex; align-items: flex-start; gap: 7px; margin: 10px 0 0; color: var(--canvas-text-secondary); font-size: 12px; line-height: 1.6; }
.convert-hint svg { width: 14px; height: 14px; margin-top: 2px; flex-shrink: 0; stroke-width: 1.75; }
.plans-heading { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.plans-heading h3 { margin: 0; color: var(--canvas-text-primary); font-size: 14px; font-weight: 600; }
.plans-heading > span { color: var(--canvas-text-secondary); font-size: 12px; }
.packages-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.package-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 18px;
  border: 1px solid var(--canvas-border-subtle);
  border-radius: 12px;
  background: var(--canvas-bg-tertiary);
  transition: border-color .15s ease, box-shadow .15s ease;
}
.package-card:hover { border-color: var(--canvas-border-active); box-shadow: var(--canvas-shadow-sm); }
.package-card.is-active { border-color: var(--canvas-text-secondary); }
.package-card-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 22px; margin-bottom: 8px; }
.package-type { color: var(--canvas-text-secondary); font-size: 12px; }
.package-badge { padding: 2px 7px; border: 1px solid var(--canvas-border-default); border-radius: 5px; background: var(--canvas-bg-secondary); color: var(--canvas-text-primary); font-size: 11px; font-weight: 500; }
.package-name { margin: 0 0 6px; color: var(--canvas-text-primary); font-size: 16px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.package-description { min-height: 36px; margin: 0; color: var(--canvas-text-secondary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.package-price { display: flex; align-items: baseline; gap: 3px; margin: 16px 0; color: var(--canvas-text-primary); font-variant-numeric: tabular-nums; }
.price-symbol { font-size: 16px; font-weight: 500; }
.price-value { font-size: 32px; font-weight: 600; line-height: 1.2; }
.package-features { display: flex; flex-direction: column; gap: 9px; margin-bottom: 20px; padding-top: 14px; border-top: 1px solid var(--canvas-border-subtle); }
.feature-item { display: flex; align-items: flex-start; gap: 8px; color: var(--canvas-text-secondary); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.feature-icon { width: 15px; height: 15px; flex-shrink: 0; margin-top: 2px; color: var(--canvas-text-secondary); stroke-width: 1.75; }
.feature-item strong { color: var(--canvas-text-primary); font-weight: 500; }
.feature-note { font-size: 12px; }
.purchase-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 36px;
  margin-top: auto;
  padding: 8px 12px;
  border: 1px solid var(--canvas-text-primary);
  border-radius: 8px;
  background: var(--canvas-text-primary);
  color: var(--canvas-bg-primary);
  font-size: 12px;
  font-weight: 500;
  line-height: 18px;
  cursor: pointer;
}
.purchase-btn svg { width: 14px; height: 14px; stroke-width: 1.75; }
.purchase-btn:hover:not(:disabled) { opacity: .85; }
.purchase-btn.is-current { border-color: var(--canvas-border-default); background: var(--canvas-bg-secondary); color: var(--canvas-text-primary); }
.purchase-btn:disabled { border-color: var(--canvas-border-subtle); background: var(--canvas-bg-secondary); color: var(--canvas-text-secondary); opacity: .55; cursor: not-allowed; }
.package-modal-container button:focus-visible { outline: 2px solid var(--canvas-text-secondary); outline-offset: 3px; }
.error-banner { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 16px; padding: 10px 12px; border: 1px solid var(--canvas-accent-error); border-radius: 8px; color: var(--canvas-accent-error); font-size: 12px; overflow-wrap: anywhere; }
.error-icon { width: 16px; height: 16px; flex-shrink: 0; margin-top: 1px; }
.loading-state, .empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 200px; padding: 40px 20px; color: var(--canvas-text-secondary); }
.loading-state p, .empty-state p { margin: 0; font-size: 13px; }
.loading-spinner { width: 24px; height: 24px; stroke-width: 1.75; animation: spin .8s linear infinite; }
.empty-icon { width: 32px; height: 32px; stroke-width: 1.5; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 900px) {
  .packages-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .asset-card { padding: 12px; }
  .asset-footer { align-items: flex-start; }
}
@media (max-width: 600px) {
  .package-modal-overlay { padding: 12px; }
  .package-modal-container { max-height: calc(100dvh - 24px); border-radius: 12px; }
  .package-modal-header { padding: 16px; }
  .package-modal-body { padding: 16px; }
  .header-title { font-size: 16px; }
  .header-subtitle { font-size: 12px; }
  .assets-row, .packages-grid { grid-template-columns: 1fr; }
  .asset-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 12px; }
  .asset-value { text-align: right; font-size: 22px; }
  .asset-footer { grid-column: 1 / -1; min-height: 0; }
  .balance-actions { justify-content: flex-end; }
  .active-package-banner { flex-wrap: wrap; padding: 12px; }
  .banner-stats { width: 100%; padding-left: 32px; }
  .plans-heading { align-items: flex-start; flex-direction: column; }
}
@media (max-height: 600px) {
  .package-modal-overlay { padding: 12px; }
  .package-modal-container { max-height: calc(100dvh - 24px); }
  .package-modal-header { padding-top: 12px; padding-bottom: 12px; }
}
@media (prefers-reduced-motion: reduce) { .loading-spinner { animation: none; } .package-card { transition: none; } }

</style>

<!-- 白昼模式样式（非 scoped） -->
<style>
/* ========================================
   充值弹窗样式（必须在全局样式中）
   ======================================== */
.recharge-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10100;
  padding: 20px;
}

.recharge-modal-container {
  background: linear-gradient(180deg, #1a1a1a 0%, #0f0f0f 100%);
  border: 1px solid #2a2a2a;
  border-radius: 16px;
  width: 100%;
  max-width: 380px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8);
  overflow: hidden;
}

.recharge-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  border-bottom: 1px solid #2a2a2a;
}

.recharge-modal-header h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: #ffffff;
}

.recharge-modal-header .close-btn {
  background: transparent;
  border: none;
  padding: 6px;
  cursor: pointer;
  color: #666666;
  transition: color 0.2s ease;
  border-radius: 6px;
}

.recharge-modal-header .close-btn:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.1);
}

.recharge-modal-header .close-btn svg {
  width: 18px;
  height: 18px;
}

.recharge-modal-body {
  padding: 24px;
}

.recharge-section {
  margin-bottom: 20px;
}

.recharge-section:last-child {
  margin-bottom: 0;
}

.section-label {
  display: block;
  font-size: 13px;
  color: #888888;
  margin-bottom: 12px;
}

.quick-amounts {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.amount-btn {
  padding: 14px 8px;
  background: #1f1f1f;
  border: 1px solid #333333;
  border-radius: 10px;
  color: #ffffff;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
}

.amount-btn:hover {
  background: #2a2a2a;
  border-color: #444444;
}

.amount-btn.active {
  background: linear-gradient(135deg, #ffffff 0%, #e0e0e0 100%);
  border-color: #ffffff;
  color: #1a1a1a;
}

.custom-amount-wrapper {
  display: flex;
  align-items: center;
  background: #1f1f1f;
  border: 1px solid #333333;
  border-radius: 10px;
  padding: 0 16px;
  transition: border-color 0.2s ease;
}

.custom-amount-wrapper:focus-within {
  border-color: #ffffff;
}

.currency-prefix {
  color: #888888;
  font-size: 16px;
  font-weight: 500;
}

.custom-amount-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  background: transparent;
  border: none;
  outline: none;
  box-shadow: none;
  padding: 14px 12px;
  color: #ffffff;
  font-size: 16px;
}

.custom-amount-input:focus {
  border: none;
  outline: none;
  box-shadow: none;
}

.custom-amount-input::placeholder {
  color: #555555;
}

.custom-amount-input::-webkit-outer-spin-button,
.custom-amount-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.payment-methods {
  background: #1f1f1f;
  border: 1px solid #333333;
  border-radius: 10px;
  overflow: hidden;
}

.payment-method-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  cursor: pointer;
  transition: background 0.2s ease;
  border-bottom: 1px solid #2a2a2a;
}

.payment-method-item:last-child {
  border-bottom: none;
}

.payment-method-item:hover {
  background: #252525;
}

.payment-method-item.active {
  background: rgba(255, 255, 255, 0.08);
}

.hidden-radio {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
  pointer-events: none;
}

.method-icon {
  font-size: 20px;
}

.method-name {
  color: #ffffff;
  font-size: 14px;
}

.payment-methods-empty {
  padding: 20px;
  text-align: center;
  color: #666666;
  font-size: 14px;
  background: #1f1f1f;
  border: 1px solid #333333;
  border-radius: 10px;
}

.coupon-input-wrapper {
  display: flex;
  gap: 10px;
}

.coupon-input {
  flex: 1;
  background: #1f1f1f;
  border: 1px solid #333333;
  border-radius: 10px;
  padding: 12px 16px;
  color: #ffffff;
  font-size: 14px;
  outline: none;
  transition: border-color 0.2s ease;
}

.coupon-input:focus {
  border-color: #ffffff;
}

.coupon-input::placeholder {
  color: #555555;
}

.apply-coupon-btn {
  padding: 12px 20px;
  background: linear-gradient(135deg, #ffffff 0%, #e0e0e0 100%);
  border: none;
  border-radius: 10px;
  color: #1a1a1a;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
}

.apply-coupon-btn:hover {
  background: linear-gradient(135deg, #e0e0e0 0%, #c0c0c0 100%);
}

.recharge-error {
  margin-top: 16px;
  padding: 12px 16px;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.3);
  border-radius: 8px;
  color: #f87171;
  font-size: 13px;
}

/* 充值卡片样式 */
.recharge-modal-container .card-btn-v2 {
  position: relative;
  padding: 12px 10px;
  background: linear-gradient(145deg, #2a2a2a, #1a1a1a);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.25s ease;
  min-height: 50px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.recharge-modal-container .card-btn-v2:hover {
  background: linear-gradient(145deg, #3a3a3a, #2a2a2a);
  border-color: rgba(255, 255, 255, 0.2);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
}

.recharge-modal-container .card-btn-v2.active {
  background: linear-gradient(145deg, #404040, #303030);
  border-color: rgba(255, 255, 255, 0.4);
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.15);
}

.recharge-modal-container .bonus-star {
  position: absolute;
  top: 4px;
  right: 6px;
  font-size: 10px;
  color: #ffffff;
  opacity: 0.8;
  z-index: 2;
}

.recharge-modal-container .card-btn-v2:hover .bonus-star {
  opacity: 0;
  transform: scale(0);
}

.recharge-modal-container .card-amount-v2 {
  font-size: 16px;
  font-weight: 600;
  color: #ffffff;
  transition: all 0.25s ease;
}

.recharge-modal-container .card-bonus-hover {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  padding: 4px 6px;
  background: rgba(26, 26, 26, 0.95);
  font-size: 10px;
  color: rgba(255, 255, 255, 0.7);
  text-align: center;
  opacity: 0;
  transform: translateY(100%);
  transition: all 0.25s ease;
  white-space: nowrap;
}

.recharge-modal-container .card-btn-v2:hover .card-bonus-hover {
  opacity: 1;
  transform: translateY(0);
}

.recharge-modal-footer {
  padding: 20px 24px;
  border-top: 1px solid #2a2a2a;
}

.confirm-recharge-btn {
  width: 100%;
  padding: 14px 24px;
  background: linear-gradient(135deg, #ffffff 0%, #e0e0e0 100%);
  border: none;
  border-radius: 10px;
  color: #1a1a1a;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.confirm-recharge-btn:hover:not(:disabled) {
  background: linear-gradient(135deg, #e0e0e0 0%, #c0c0c0 100%);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(255, 255, 255, 0.15);
}

.confirm-recharge-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

html.canvas-theme-light.canvas-theme-light .close-btn {
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .close-btn:hover {
  background: rgba(0, 0, 0, 0.05) !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
  color: #1c1917 !important;
}

/* ========== 购买确认弹窗 ========== */
html.canvas-theme-light.canvas-theme-light .purchase-modal-overlay {
  background: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .purchase-modal {
  background: linear-gradient(180deg, #ffffff 0%, #fafafa 100%) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.15) !important;
}

/* 弹窗头部 */
html.canvas-theme-light.canvas-theme-light .modal-header {
  border-bottom-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .modal-icon {
  background: rgba(0, 0, 0, 0.06) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .modal-icon svg {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .modal-title {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .modal-subtitle {
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .modal-close {
  background: rgba(0, 0, 0, 0.05) !important;
  color: rgba(0, 0, 0, 0.45) !important;
}

html.canvas-theme-light.canvas-theme-light .modal-close:hover {
  background: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

/* 套餐权益 */
html.canvas-theme-light.canvas-theme-light .benefits-section {
  background: rgba(0, 0, 0, 0.02) !important;
}

html.canvas-theme-light.canvas-theme-light .benefit-icon {
  background: rgba(0, 0, 0, 0.05) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .benefit-icon svg {
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .benefit-value {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .benefit-label {
  color: rgba(0, 0, 0, 0.45) !important;
}

/* 价格计算区 */
html.canvas-theme-light.canvas-theme-light .pricing-section {
  background: rgba(0, 0, 0, 0.02) !important;
}

/* 优惠券 */
html.canvas-theme-light.canvas-theme-light .coupon-input {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-input:focus {
  border-color: rgba(0, 0, 0, 0.3) !important;
  background: #fff !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-btn {
  background: rgba(0, 0, 0, 0.06) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-btn:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-btn.remove {
  color: #dc2626 !important;
  background: rgba(220, 38, 38, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-error {
  color: #dc2626 !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-success {
  color: #57534e !important;
}

/* 价格明细 */
html.canvas-theme-light.canvas-theme-light .price-breakdown {
  border-bottom-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .price-row {
  color: rgba(0, 0, 0, 0.65) !important;
}

html.canvas-theme-light.canvas-theme-light .price-row.discount {
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .balance-hint {
  color: rgba(0, 0, 0, 0.4) !important;
}

/* 应付金额 */
html.canvas-theme-light.canvas-theme-light .total-label {
  color: rgba(0, 0, 0, 0.7) !important;
}

html.canvas-theme-light.canvas-theme-light .total-value {
  color: #1c1917 !important;
}

/* 支付方式 */
html.canvas-theme-light.canvas-theme-light .payment-label {
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-item {
  background: rgba(0, 0, 0, 0.02) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-item:hover {
  background: rgba(0, 0, 0, 0.04) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-item.active {
  border-color: #1c1917 !important;
  background: rgba(0, 0, 0, 0.04) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-radio-dot {
  border-color: rgba(0, 0, 0, 0.2) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-item.active .payment-radio-dot {
  border-color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .payment-item.active .payment-radio-dot::after {
  background: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .payment-text {
  color: rgba(0, 0, 0, 0.7) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-item.active .payment-text {
  color: #1c1917 !important;
}

/* 提示信息 */
html.canvas-theme-light.canvas-theme-light .balance-tip {
  background: rgba(0, 0, 0, 0.04) !important;
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .error-tip {
  background: rgba(220, 38, 38, 0.08) !important;
  color: #dc2626 !important;
}

/* 底部按钮 */
html.canvas-theme-light.canvas-theme-light .modal-footer {
  border-top-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .btn-cancel {
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.65) !important;
}

html.canvas-theme-light.canvas-theme-light .btn-cancel:hover {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .btn-confirm {
  background: linear-gradient(135deg, #1c1917 0%, #44403c 100%) !important;
  color: #fff !important;
}

html.canvas-theme-light.canvas-theme-light .btn-confirm:hover:not(:disabled) {
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.2) !important;
}

html.canvas-theme-light.canvas-theme-light .loading-dot {
  border-top-color: #fff !important;
}

/* ========== 等待支付状态 ========== */
html.canvas-theme-light.canvas-theme-light .waiting-header {
  background: rgba(0, 0, 0, 0.02) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-icon-inner {
  background: rgba(0, 0, 0, 0.06) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-icon-inner svg {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-spinner {
  border-top-color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-title {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-subtitle {
  color: rgba(0, 0, 0, 0.5) !important;
}

/* 订单信息卡片 */
html.canvas-theme-light.canvas-theme-light .waiting-order-card {
  background: rgba(0, 0, 0, 0.02) !important;
}

html.canvas-theme-light.canvas-theme-light .order-info-label {
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .order-info-value {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .order-info-divider {
  background: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .order-info-amount {
  color: #1c1917 !important;
}

/* 步骤指示器 */
html.canvas-theme-light.canvas-theme-light .step-dot {
  background: rgba(0, 0, 0, 0.05) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.4) !important;
}

html.canvas-theme-light.canvas-theme-light .step-dot.active {
  background: rgba(0, 0, 0, 0.08) !important;
  border-color: rgba(0, 0, 0, 0.2) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .step-line {
  background: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-steps-labels {
  color: rgba(0, 0, 0, 0.4) !important;
}

/* 等待支付错误 */
html.canvas-theme-light.canvas-theme-light .waiting-error {
  background: rgba(220, 38, 38, 0.08) !important;
  color: #dc2626 !important;
}

/* 等待支付按钮 */
html.canvas-theme-light.canvas-theme-light .waiting-btn-primary {
  background: linear-gradient(135deg, #1c1917 0%, #44403c 100%) !important;
  color: #fff !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-btn-primary:hover:not(:disabled) {
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.2) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-btn-secondary {
  background: rgba(0, 0, 0, 0.04) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.7) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-btn-secondary:hover {
  background: rgba(0, 0, 0, 0.08) !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-btn-ghost {
  border-color: rgba(0, 0, 0, 0.08) !important;
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .waiting-btn-ghost:hover {
  border-color: rgba(0, 0, 0, 0.12) !important;
  color: rgba(0, 0, 0, 0.7) !important;
}

/* ========== 充值弹窗白昼模式 ========== */
html.canvas-theme-light.canvas-theme-light .recharge-modal-overlay {
  background: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-container {
  background: linear-gradient(180deg, #ffffff 0%, #fafafa 100%) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.15) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-header {
  border-bottom-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-header h3 {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-header .close-btn {
  color: rgba(0, 0, 0, 0.45) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-header .close-btn:hover {
  color: #1c1917 !important;
  background: rgba(0, 0, 0, 0.05) !important;
}

html.canvas-theme-light.canvas-theme-light .section-label {
  color: rgba(0, 0, 0, 0.55) !important;
}

html.canvas-theme-light.canvas-theme-light .amount-btn {
  background: #f5f5f5 !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .amount-btn:hover {
  background: #eeeeee !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
}

html.canvas-theme-light.canvas-theme-light .amount-btn.active {
  background: linear-gradient(135deg, #1c1917 0%, #44403c 100%) !important;
  border-color: #1c1917 !important;
  color: #ffffff !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-container .card-btn-v2 {
  background: linear-gradient(145deg, #ffffff, #f5f5f4) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-container .card-btn-v2:hover {
  background: linear-gradient(145deg, #fafafa, #f0f0ef) !important;
  border-color: rgba(0, 0, 0, 0.15) !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-container .card-btn-v2.active {
  background: linear-gradient(145deg, #f5f5f4, #e7e5e4) !important;
  border-color: rgba(99, 102, 241, 0.5) !important;
  box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.15) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-container .card-amount-v2 {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-container .card-bonus-hover {
  background: rgba(245, 245, 244, 0.98) !important;
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .custom-amount-wrapper {
  background: #f5f5f5 !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .custom-amount-wrapper:focus-within {
  border-color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .currency-prefix {
  color: rgba(0, 0, 0, 0.45) !important;
}

html.canvas-theme-light.canvas-theme-light .custom-amount-input {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .custom-amount-input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-methods {
  background: #f5f5f5 !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-method-item {
  border-bottom-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .payment-method-item:hover {
  background: #eeeeee !important;
}

html.canvas-theme-light.canvas-theme-light .payment-method-item.active {
  background: rgba(0, 0, 0, 0.06) !important;
}

html.canvas-theme-light.canvas-theme-light .method-name {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .payment-methods-empty {
  background: #f5f5f5 !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: rgba(0, 0, 0, 0.45) !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-input {
  background: #f5f5f5 !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-input:focus {
  border-color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .coupon-input::placeholder {
  color: rgba(0, 0, 0, 0.35) !important;
}

html.canvas-theme-light.canvas-theme-light .apply-coupon-btn {
  background: linear-gradient(135deg, #1c1917 0%, #44403c 100%) !important;
}

html.canvas-theme-light.canvas-theme-light .apply-coupon-btn:hover {
  background: linear-gradient(135deg, #292524 0%, #57534e 100%) !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-error {
  background: rgba(220, 38, 38, 0.08) !important;
  border-color: rgba(220, 38, 38, 0.2) !important;
  color: #dc2626 !important;
}

html.canvas-theme-light.canvas-theme-light .recharge-modal-footer {
  border-top-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .confirm-recharge-btn {
  background: linear-gradient(135deg, #1c1917 0%, #44403c 100%) !important;
  color: #ffffff !important;
}

html.canvas-theme-light.canvas-theme-light .confirm-recharge-btn:hover:not(:disabled) {
  background: linear-gradient(135deg, #292524 0%, #57534e 100%) !important;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2) !important;
}

/* ========== 划转/转让弹窗白昼模式 ========== */
html.canvas-theme-light.canvas-theme-light .convert-modal-overlay,
html.canvas-theme-light.canvas-theme-light .transfer-modal-overlay,
html.canvas-theme-light.canvas-theme-light .transfer-confirm-overlay {
  background: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-modal,
html.canvas-theme-light.canvas-theme-light .transfer-modal,
html.canvas-theme-light.canvas-theme-light .transfer-confirm-modal {
  background: linear-gradient(180deg, #ffffff 0%, #fafafa 100%) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.15) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-assets-info {
  background: rgba(0, 0, 0, 0.02) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-asset-label {
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-asset-value {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .convert-asset-value.permanent {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .convert-asset-divider {
  color: rgba(0, 0, 0, 0.3) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-rate-tip {
  background: rgba(0, 0, 0, 0.04) !important;
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .convert-input-label,
html.canvas-theme-light.canvas-theme-light .transfer-field-label {
  color: rgba(0, 0, 0, 0.6) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-input-wrapper {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-input-wrapper:focus-within {
  border-color: rgba(0, 0, 0, 0.3) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-currency {
  color: rgba(0, 0, 0, 0.4) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-input {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .convert-input::placeholder {
  color: rgba(0, 0, 0, 0.3) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-preview {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-preview-label {
  color: rgba(0, 0, 0, 0.6) !important;
}

html.canvas-theme-light.canvas-theme-light .convert-preview-value {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .convert-success-tip {
  background: rgba(0, 0, 0, 0.04) !important;
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .convert-error-tip {
  background: rgba(220, 38, 38, 0.08) !important;
  color: #dc2626 !important;
}

/* 转让弹窗输入框白昼 */
html.canvas-theme-light.canvas-theme-light .transfer-search-input,
html.canvas-theme-light.canvas-theme-light .transfer-amount-input,
html.canvas-theme-light.canvas-theme-light .transfer-memo-input {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-search-input:focus,
html.canvas-theme-light.canvas-theme-light .transfer-amount-input:focus,
html.canvas-theme-light.canvas-theme-light .transfer-memo-input:focus {
  border-color: rgba(0, 0, 0, 0.3) !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-search-input::placeholder,
html.canvas-theme-light.canvas-theme-light .transfer-amount-input::placeholder,
html.canvas-theme-light.canvas-theme-light .transfer-memo-input::placeholder {
  color: rgba(0, 0, 0, 0.3) !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-clear-btn {
  background: rgba(0, 0, 0, 0.06) !important;
  color: rgba(0, 0, 0, 0.5) !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-clear-btn:hover {
  background: rgba(0, 0, 0, 0.1) !important;
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-suggestions {
  background: #fff !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12) !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-suggestion-item:hover {
  background: rgba(0, 0, 0, 0.04) !important;
}

html.canvas-theme-light.canvas-theme-light .suggestion-name,
html.canvas-theme-light.canvas-theme-light .selected-user-name {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .suggestion-email,
html.canvas-theme-light.canvas-theme-light .selected-user-email {
  color: rgba(0, 0, 0, 0.45) !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-field-error {
  color: #dc2626 !important;
}

html.canvas-theme-light.canvas-theme-light .transfer-selected-user {
  background: rgba(0, 0, 0, 0.03) !important;
  border-color: rgba(0, 0, 0, 0.08) !important;
}

html.canvas-theme-light.canvas-theme-light .selected-user-check {
  color: #57534e !important;
}

/* 确认弹窗白昼 */
html.canvas-theme-light.canvas-theme-light .confirm-icon-wrap {
  background: rgba(0, 0, 0, 0.06) !important;
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .confirm-title {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .confirm-desc {
  color: rgba(0, 0, 0, 0.6) !important;
}

html.canvas-theme-light.canvas-theme-light .confirm-highlight {
  color: #1c1917 !important;
}

/* Toast 白昼模式 */
html.canvas-theme-light.canvas-theme-light .toast-notification.success {
  background: linear-gradient(135deg, rgba(0, 0, 0, 0.05) 0%, rgba(0, 0, 0, 0.03) 100%) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .toast-notification.error {
  background: linear-gradient(135deg, rgba(0, 0, 0, 0.05) 0%, rgba(0, 0, 0, 0.03) 100%) !important;
  border-color: rgba(0, 0, 0, 0.1) !important;
}

html.canvas-theme-light.canvas-theme-light .toast-notification.success .toast-icon {
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .toast-notification.error .toast-icon {
  color: #57534e !important;
}

html.canvas-theme-light.canvas-theme-light .toast-title {
  color: #1c1917 !important;
}

html.canvas-theme-light.canvas-theme-light .toast-message {
  color: rgba(0, 0, 0, 0.6) !important;
}
</style>
