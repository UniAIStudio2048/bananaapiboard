<script setup>
import { t as translateUi } from '@/i18n'

import SignupSurveyDialog from '@/components/auth/SignupSurveyDialog.vue'
import CheckoutDialog from '@/components/payment/CheckoutDialog.vue'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router'
import { clearAuthSession, getMe } from '@/api/client'
import { getTheme, toggleTheme as toggleThemeUtil } from '@/utils/theme'
import { getTenantHeaders, getBrand, loadBrandConfig, getApiUrl, loadModelEntitlements } from '@/config/tenant'
import { useCurrencyDisplay } from '@/utils/currencyDisplay'
import NotificationBar from '@/components/NotificationBar.vue'
import EduImpersonationBanner from '@/components/edu/EduImpersonationBanner.vue'
import {
  Check, ChevronDown, CircleUserRound, Copy, Ellipsis, Film, Gem, Globe, Image as ImageIcon,
  LayoutDashboard, LogIn, LogOut, Moon, PanelsTopLeft, PenLine, Settings, Sparkles, Sun, Ticket, Users
} from '@lucide/vue'
import { formatPoints } from '@/utils/format'
import { getPermanentUserPoints, getAllocatedPermanentPoints, getDisplayedPackagePoints } from '@/utils/points'
import { useI18n } from '@/i18n'
import { useCanvasStore } from '@/stores/canvas'
import { clearWorkflowSession } from '@/stores/canvas/workflowAutoSave'
import { bindCanvasAuthSession } from '@/stores/canvas/canvasAuthSession'

const { t, currentLanguage, setLanguage, LANGUAGES, LANGUAGE_CODES } = useI18n()

const me = ref(null)
const { formatMoney } = useCurrencyDisplay()
const route = useRoute()
const router = useRouter()
const canvasStore = useCanvasStore()
onUnmounted(bindCanvasAuthSession(canvasStore))
const navRow = ref(null)
const menu = ref('')
const currentTheme = ref(getTheme())
const inviteCode = computed(() => me.value?.invite_code || '')
const copySuccess = ref(false)

// 品牌配置（动态加载）
const brandConfig = ref(null)

// 备案号配置
const icpConfig = ref({
  enabled: false,
  icp_number: '',
  icp_link: 'https://beian.miit.gov.cn/',
  icp_license_number: '',
  icp_license_link: 'https://dxzhgl.miit.gov.cn/',
  network_culture_license: '',
  broadcast_license: ''
})

// 切换主题
function toggleTheme() {
  const newTheme = toggleThemeUtil()
  currentTheme.value = newTheme
}

// 刷新用户信息
async function refreshUserInfo() {
  // 强制刷新，禁用缓存，确保获取最新数据
  const token = localStorage.getItem('token')
  const user = await getMe(true)
  if (localStorage.getItem('token') !== token) return
  me.value = user
  await loadModelEntitlements()
  console.log('[App] 用户信息已刷新:', { 
    points: me.value?.points, 
    package_points: me.value?.package_points,
    balance: me.value?.balance 
  })
}

// 加载备案号配置
async function loadSiteConfig() {
  try {
    const r = await fetch(getApiUrl('/api/site-config'), {
      headers: getTenantHeaders()
    })
    if (r.ok) {
      const data = await r.json()
      if (data.icp_config) {
        icpConfig.value = {
          ...icpConfig.value,
          ...data.icp_config
        }
      }
    }
  } catch (e) {
    console.error('加载网站配置失败', e)
  }
}

onMounted(async () => { 
  // 兑换新身份前不刷新旧账号，避免旧请求回写并覆盖新会话。
  if (['/admin/canvas-login', '/wechat/callback'].includes(window.location.pathname)) return
  if (route.name === 'workflowShare') return

  // 首屏配置可能很慢，先接收登录完成事件，避免漏掉新会话。
  window.addEventListener('user-info-updated', refreshUserInfo)
  window.addEventListener('auth-session-updated', refreshUserInfo)

  // 用户信息、站点配置、品牌配置互不依赖，并行加载
  const initialToken = localStorage.getItem('token')
  const meTask = getMe().then((user) => {
    if (initialToken === localStorage.getItem('token')) me.value = user
  })
  await Promise.all([
    meTask,
    loadSiteConfig(),
    (async () => {
      // 加载并更新品牌配置
      try {
        const initialBrand = getBrand()
        const brand = await loadBrandConfig(true)  // 强制重新加载
        // 独立品牌首次加载失败时，避免展示共享配置中的国内默认名称。
        const unconfigured = import.meta.env.VITE_FRAMETANGO === '1' && brand === initialBrand && !localStorage.getItem('brand_config_last_update')
        brandConfig.value = unconfigured ? {} : brand
        console.log('[App] 品牌配置已更新:', brand.name, brand.logo)
      } catch (e) {
        brandConfig.value = import.meta.env.VITE_FRAMETANGO === '1' ? {} : getBrand()
        console.error('[App] 品牌配置加载失败:', e)
      }
    })()
  ])
  
  // 监听主题变化（从其他页面切换时同步）
  const handleThemeChange = () => {
    currentTheme.value = getTheme()
  }
  window.addEventListener('storage', handleThemeChange)
  // 自定义事件监听（同页面切换）
  window.addEventListener('theme-changed', handleThemeChange)
})

onUnmounted(() => {
  window.removeEventListener('user-info-updated', refreshUserInfo)
  window.removeEventListener('auth-session-updated', refreshUserInfo)
})

// 生成下拉菜单项
const generateMenuItems = computed(() => [
  { path: '/text', label: t('nav.textGenerate'), icon: PenLine },
  { path: '/generate', label: t('nav.imageGenerate'), icon: ImageIcon },
  { path: '/video', label: t('nav.videoGenerate'), icon: Film },
  { path: '/canvas', label: t('nav.canvasBeta'), icon: PanelsTopLeft },
])
const currentGenerate = computed(() => generateMenuItems.value.find(item => item.path === route.path))
const themeLabel = computed(() => t(currentTheme.value === 'dark' ? 'nav.switchToLightMode' : 'nav.switchToDarkMode'))

function toggleMenu(name) {
  menu.value = menu.value === name ? '' : name
}

function dismissMenu() {
  if (!menu.value) return
  navRow.value?.querySelector('[aria-expanded="true"]')?.focus()
  menu.value = ''
}

// 用实际文本宽度选取能容纳的最完整布局。浮层不参与行宽计算。
function fitNavigation() {
  const row = navRow.value
  if (!row) return
  const available = row.parentElement.getBoundingClientRect().width
  const previous = row.dataset.layout
  row.dataset.layout = 'full'
  row.classList.remove('symbol-only')
  // 过长的名称在账户菜单中完整显示，顶栏只保留标识。
  if (row.querySelector('.brand-name')?.offsetWidth > available * 0.3) row.classList.add('symbol-only')
  for (const layout of ['full', 'more', 'compact', 'slim', 'mobile', 'phone']) {
    if (layout === 'more' && !me.value) continue
    row.dataset.layout = layout
    if (row.getBoundingClientRect().width <= available) break
  }
  if (previous !== row.dataset.layout) menu.value = ''
}

watch(navRow, (row, _, onCleanup) => {
  if (!row) return
  const observer = new ResizeObserver(fitNavigation)
  observer.observe(row.parentElement)
  const closeOutside = event => {
    if (!menu.value) return
    const active = row.querySelector('[aria-expanded="true"]')?.closest('.dropdown')
    if (!active?.contains(event.target)) menu.value = ''
  }
  document.addEventListener('pointerdown', closeOutside, true)
  document.addEventListener('focusin', closeOutside)
  document.fonts.addEventListener('loadingdone', fitNavigation)
  onCleanup(() => {
    observer.disconnect()
    document.removeEventListener('pointerdown', closeOutside, true)
    document.removeEventListener('focusin', closeOutside)
    document.fonts.removeEventListener('loadingdone', fitNavigation)
    menu.value = ''
  })
}, { flush: 'post' })

watch([navRow, brandConfig, me, currentGenerate, currentLanguage], fitNavigation, { flush: 'post' })

function logout() {
  clearAuthSession()
  clearWorkflowSession()
  localStorage.removeItem('workflow_auto_saves')
  localStorage.removeItem('canvas_background_tasks')
  localStorage.removeItem('userMode')
  sessionStorage.removeItem('canvas_last_user_id')
  canvasStore.closeAllTabs()
  me.value = null
  menu.value = ''
  router.push('/')
}

function openVoucherModal() {
  // 触发自定义事件，通知Home组件打开兑换券模态框
  window.dispatchEvent(new CustomEvent('open-voucher-modal'))
}

// 获取邀请链接
function getInviteLink() {
  if (!inviteCode.value) return ''
  return `${window.location.origin}/?invite=${inviteCode.value}`
}

// 复制邀请链接
async function copyInviteLink() {
  const link = getInviteLink()
  if (!link) {
    return
  }
  try {
    await navigator.clipboard.writeText(link)
    copySuccess.value = true
    setTimeout(() => { copySuccess.value = false }, 2000)
  } catch (err) {
    console.error('复制失败', err)
  }
}
const isCommunityLandingPage = computed(() => route.path === '/' && import.meta.env.VITE_LANDING_MODE === '1')
const isCommunityPage = computed(() => route.path.startsWith('/community') || isCommunityLandingPage.value)
const isHomeNoticeVisible = computed(() => route.path === '/' || route.path === '/community')
const hasIcpFooterLinks = computed(() => Boolean(icpConfig.value.icp_number || icpConfig.value.icp_license_number || icpConfig.value.network_culture_license || icpConfig.value.broadcast_license))
const isStandaloneSurface = computed(() => (import.meta.env?.VITE_FRAMETANGO === '1' && (route.meta.frameStudio || route.path === '/auth' || route.path === '/wechat/callback')) || route.path === '/canvas' || route.path === '/admin/canvas-login' || route.path === '/edu' || route.path === '/edu/join' || route.path === '/workflows' || route.path === '/docs' || route.name === 'communityWorkflow' || route.name === 'workflowShare')
const isGlobalNavVisible = computed(() => route.path !== '/' && !isStandaloneSurface.value && !route.path.startsWith('/community'))
const isIcpFooterVisible = computed(() => {
  const isThreeDLandingPage = route.path === '/' && !isCommunityLandingPage.value

  return !isStandaloneSurface.value && !isThreeDLandingPage && icpConfig.value.enabled && hasIcpFooterLinks.value
})

</script>

<template>
  <div class="min-h-screen flex flex-col">
    <EduImpersonationBanner />
    <!-- 导航栏 - 落地页、画布页、工作流页和社区页面不显示 -->
    <nav v-if="isGlobalNavVisible" class="app-nav" @keydown.esc="dismissMenu">
      <div class="nav-space">
        <div ref="navRow" class="nav-row" data-layout="phone">
          <div class="brand" :title="brandConfig?.name">
            <template v-if="brandConfig">
              <img v-if="brandConfig.logo && brandConfig.logo !== '/logo.png'" :src="brandConfig.logo" :alt="brandConfig.name" />
              <span v-else-if="$frameTango" class="brand-mark">FT</span>
              <img v-else src="/logo.svg" :alt="brandConfig.name" />
              <span class="brand-name">{{ brandConfig.name }}</span>
            </template>
          </div>

          <div class="creation dropdown">
            <button class="nav-action" :aria-expanded="menu === 'create'" aria-controls="creation-links"
              :class="{ selected: currentGenerate }" @click="toggleMenu('create')">
              <component :is="currentGenerate?.icon || ImageIcon" />
              <span>{{ currentGenerate?.label || t('nav.generate') }}</span>
              <ChevronDown class="caret" />
            </button>
            <div v-if="menu === 'create'" id="creation-links" class="popup">
              <RouterLink v-for="item in generateMenuItems" :key="item.path" :to="item.path" @click="menu = ''">
                <component :is="item.icon" />{{ item.label }}
              </RouterLink>
            </div>
          </div>

          <RouterLink class="nav-action inspiration" to="/inspiration" @click="menu = ''">
            <Sparkles />{{ translateUi('uiMessages.m9ab5493d9a33') }}
          </RouterLink>
          <div class="secondary dropdown">
            <button class="nav-action more-trigger" :aria-expanded="menu === 'more'" :aria-label="t('common.more')"
              aria-controls="more-links" @click="toggleMenu('more')">
              <Ellipsis /><span>{{ t('common.more') }}</span>
            </button>
            <div id="more-links" class="more-links" :class="{ open: menu === 'more' }">
              <RouterLink class="nav-action extra-inspiration" to="/inspiration" @click="menu = ''">
                <Sparkles />{{ translateUi('uiMessages.m9ab5493d9a33') }}
              </RouterLink>
              <RouterLink v-if="me && !me.is_subuser && me.has_subusers" to="/subuser" class="nav-action" @click="menu = ''">
                <Users />{{ translateUi('uiMessages.md19c97e3879d') }}
              </RouterLink>
              <RouterLink v-if="me" to="/packages" class="nav-action" @click="menu = ''">
                <Gem />{{ t('nav.packages') }}
              </RouterLink>
              <button v-if="me" class="nav-action" @click="menu = ''; openVoucherModal()">
                <Ticket />{{ t('nav.voucher') }}
              </button>
              <div class="mobile-settings">
                <label class="nav-action">
                  <Globe />{{ LANGUAGES[currentLanguage].nativeName }}
                  <select :aria-label="t('common.language')" :value="currentLanguage" @change="setLanguage($event.target.value)">
                    <option v-for="code in LANGUAGE_CODES" :key="code" :value="code">{{ LANGUAGES[code].nativeName }}</option>
                  </select>
                  <ChevronDown class="caret" />
                </label>
                <button class="nav-action" @click="toggleTheme">
                  <component :is="currentTheme === 'dark' ? Sun : Moon" />{{ themeLabel }}
                </button>
              </div>
            </div>
          </div>

          <div class="account">
            <div v-if="me" class="balances">
              <div :title="t('user.packagePointsDesc')">
                <span>{{ t('user.packagePoints') }}</span>
                <strong>{{ formatPoints(getDisplayedPackagePoints(me)) }}</strong>
              </div>
              <div :title="me.is_subuser ? translateUi('uiMessages.m9229b2cc669b') + formatPoints(getAllocatedPermanentPoints(me)) + translateUi('uiMessages.m2e2c4536620a') : t('user.permanentPointsDesc')">
                <span>{{ t('user.permanentPoints') }}</span>
                <strong>{{ formatPoints(getPermanentUserPoints(me)) }}</strong>
              </div>
              <div>
                <span>{{ t('user.balance') }}</span>
                <strong>{{ formatMoney(me.balance || 0) }}</strong>
              </div>
            </div>
            <label class="nav-action language" @click="menu = ''">
              <Globe /><span>{{ LANGUAGES[currentLanguage].nativeName }}</span>
              <select :aria-label="t('common.language')" :value="currentLanguage" @change="setLanguage($event.target.value)">
                <option v-for="code in LANGUAGE_CODES" :key="code" :value="code">{{ LANGUAGES[code].nativeName }}</option>
              </select>
            </label>
            <button class="nav-action theme" @click="menu = ''; toggleTheme()" :title="themeLabel" :aria-label="themeLabel">
              <component :is="currentTheme === 'dark' ? Sun : Moon" />
            </button>
            <div class="profile dropdown">
              <button class="nav-action" :class="{ selected: ['/user', '/adminboard'].includes(route.path) }"
                :aria-expanded="menu === 'user'" aria-controls="profile-links"
                :aria-label="t('nav.my')" @click="toggleMenu('user')">
                <CircleUserRound /><span>{{ t('nav.my') }}</span><ChevronDown class="caret" />
              </button>
              <div v-if="menu === 'user'" id="profile-links" class="popup">
                <div class="profile-info">
                  <strong>{{ brandConfig?.name }}</strong>
                  <template v-if="me">
                    <div>{{ me.username }}</div>
                    <div>{{ me.email }}</div>
                  </template>
                </div>
                <template v-if="me">
                  <div class="balances account-details">
                    <div>
                      <span>{{ t('user.packagePoints') }}</span>
                      <strong>{{ formatPoints(getDisplayedPackagePoints(me)) }}</strong>
                      <small>{{ t('user.packagePointsDesc') }}</small>
                    </div>
                    <div>
                      <span>{{ t('user.permanentPoints') }}</span>
                      <strong>{{ formatPoints(getPermanentUserPoints(me)) }}</strong>
                      <small>{{ me.is_subuser ? translateUi('uiMessages.m9229b2cc669b') + formatPoints(getAllocatedPermanentPoints(me)) + translateUi('uiMessages.m2e2c4536620a') : t('user.permanentPointsDesc') }}</small>
                    </div>
                    <div>
                      <span>{{ t('user.balance') }}</span>
                      <strong>{{ formatMoney(me.balance || 0) }}</strong>
                    </div>
                  </div>
                  <RouterLink to="/user" @click="menu = ''"><Settings />{{ t('nav.user') }}</RouterLink>
                  <RouterLink v-if="me.id" :to="`/community/users/${me.id}`" @click="menu = ''">
                    <ImageIcon />{{ translateUi('uiMessages.md00c2ec8124f') }}
                  </RouterLink>
                  <button @click="copyInviteLink">
                    <component :is="copySuccess ? Check : Copy" />
                    {{ copySuccess ? t('nav.copySuccess') : t('nav.copyInviteLink') }}
                  </button>
                  <RouterLink v-if="me.role === 'admin'" to="/adminboard" @click="menu = ''">
                    <LayoutDashboard />{{ t('nav.admin') }}
                  </RouterLink>
                  <button @click="logout"><LogOut />{{ t('nav.logout') }}</button>
                </template>
                <RouterLink v-else to="/" @click="menu = ''"><LogIn />{{ t('nav.loginOrRegister') }}</RouterLink>
              </div>
            </div>
          </div>
        </div>
      </div>
    </nav>

    <!-- 首页顶部通知栏 -->
    <NotificationBar v-if="isHomeNoticeVisible" />

    <!-- 主内容区 -->
    <main class="flex-1">
      <RouterView />
    </main>
    
    <!-- 底部备案号 - 固定在页面最底部，3D落地页、画布页、工作流页和社区工作流预览不显示 -->
    <footer v-if="isIcpFooterVisible" 
      class="py-3 text-center mt-auto"
      :class="isCommunityPage ? 'bg-black' : 'bg-slate-200 dark:bg-dark-800'"
    >
      <a
        v-if="icpConfig.icp_number"
        :href="icpConfig.icp_link || 'https://beian.miit.gov.cn/'" 
        target="_blank" 
        rel="noopener noreferrer"
        class="text-xs transition-colors"
        :class="isCommunityPage ? 'text-white/70 hover:text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
      >
        {{ icpConfig.icp_number }}
      </a>
      <span
        v-if="icpConfig.icp_number && icpConfig.icp_license_number"
        class="mx-2 text-xs"
        :class="isCommunityPage ? 'text-white/30' : 'text-slate-400 dark:text-slate-600'"
      >/</span>
      <a
        v-if="icpConfig.icp_license_number"
        :href="icpConfig.icp_license_link || 'https://dxzhgl.miit.gov.cn/'"
        target="_blank"
        rel="noopener noreferrer"
        class="text-xs transition-colors"
        :class="isCommunityPage ? 'text-white/70 hover:text-white' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'"
      >
        {{ icpConfig.icp_license_number }}
      </a>
      <span
        v-if="(icpConfig.icp_number || icpConfig.icp_license_number) && icpConfig.network_culture_license"
        class="mx-2 text-xs"
        :class="isCommunityPage ? 'text-white/30' : 'text-slate-400 dark:text-slate-600'"
      >/</span>
      <span
        v-if="icpConfig.network_culture_license"
        class="text-xs"
        :class="isCommunityPage ? 'text-white/70' : 'text-slate-500 dark:text-slate-400'"
      >
        {{ icpConfig.network_culture_license }}
      </span>
      <span
        v-if="(icpConfig.icp_number || icpConfig.icp_license_number || icpConfig.network_culture_license) && icpConfig.broadcast_license"
        class="mx-2 text-xs"
        :class="isCommunityPage ? 'text-white/30' : 'text-slate-400 dark:text-slate-600'"
      >/</span>
      <span
        v-if="icpConfig.broadcast_license"
        class="text-xs"
        :class="isCommunityPage ? 'text-white/70' : 'text-slate-500 dark:text-slate-400'"
      >
        {{ icpConfig.broadcast_license }}
      </span>
    </footer>
  </div>
  <CheckoutDialog />
  <SignupSurveyDialog />
</template>

<style scoped>
.app-nav {
  position: sticky;
  top: 0;
  z-index: 50;
  padding-inline: clamp(8px, 2vw, 32px);
  background: var(--theme-surface-1);
  box-shadow: 0 1px var(--theme-hairline);
  color: var(--theme-text-secondary);
  font: 500 13px/1.4 system-ui, sans-serif;
}

.nav-space { max-width: 1600px; margin-inline: auto; }
.nav-row, .brand, .account, .balances, .more-links {
  display: flex;
  align-items: center;
  gap: 4px;
}
.nav-row { height: 64px; width: max-content; min-width: 100%; white-space: nowrap; }
.brand {
  gap: 9px;
  padding-inline-end: 20px;
  margin-inline-end: 12px;
  border-inline-end: 1px solid var(--theme-hairline);
  color: var(--theme-text-primary);
  font-size: 16px;
  font-weight: 700;
}
.brand img, .brand-mark { width: 32px; height: 32px; object-fit: contain; }
.brand-mark { display: grid; place-items: center; border-radius: 9px; color: var(--theme-surface-1); background: var(--theme-text-primary); }
.symbol-only .brand-name { display: none; }
.account { margin-inline-start: auto; padding-inline-start: 20px; }
.nav-action, .popup > :is(a, button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 11px;
  min-width: 40px;
  min-height: 40px;
  border-radius: 9px;
  cursor: pointer;
}
.app-nav :deep(svg) { width: 17px; height: 17px; flex: none; stroke-width: 1.8; }
.app-nav .caret { width: 14px; height: 14px; }
.app-nav [aria-expanded="true"] .caret { transform: rotate(180deg); }
.app-nav :is(a, button, label):hover,
.app-nav :is([aria-current="page"], [aria-expanded="true"]) {
  background: var(--theme-surface-3);
  color: var(--theme-text-primary);
}
.nav-action.selected {
  color: var(--theme-text-primary);
  background: var(--theme-surface-3);
  font-weight: 600;
}
.creation .selected:is(:hover, [aria-expanded="true"]) { box-shadow: inset 0 0 0 1px var(--theme-hairline-strong); }
.app-nav :is(button, a):focus-visible, label:focus-within {
  outline: 2px solid var(--theme-text-primary);
  outline-offset: -2px;
}
label { position: relative; }
select { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; border: 0; opacity: 0; cursor: pointer; }

.balances { gap: 0; font-size: 12px; font-variant-numeric: tabular-nums; }
.balances > div { padding-inline: 16px; border-inline-end: 1px solid var(--theme-hairline); }
.balances strong { display: block; font-size: 14px; font-weight: 600; color: var(--theme-text-primary); white-space: nowrap; }
.dropdown { position: relative; }
.popup, [data-layout]:not([data-layout="full"]) .more-links {
  position: absolute;
  inset-block-start: calc(100% + 8px);
  inset-inline-start: 0;
  width: min(260px, 100vw - 24px);
  max-height: calc(100vh - 76px);
  max-height: calc(100dvh - 76px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 6px;
  background: var(--theme-surface-1);
  border: 1px solid var(--theme-hairline);
  border-radius: 12px;
  box-shadow: 0 8px 26px rgb(0 0 0 / 12%);
  white-space: normal;
  overflow-wrap: anywhere;
}
.nav-row[data-layout="slim"] .more-links { inset-inline-start: auto; inset-inline-end: 0; }
.profile .popup { inset-inline-start: auto; inset-inline-end: 0; width: min(316px, 100vw - 20px); }
.popup > :is(a, button), [data-layout]:not([data-layout="full"]) .more-links .nav-action {
  justify-content: flex-start;
  width: 100%;
  text-align: start;
  padding-block: 8px;
  gap: 10px;
}
.profile-info, .account-details { padding: 10px; border-bottom: 1px solid var(--theme-hairline); }
.profile-info strong { color: var(--theme-text-primary); }
.account-details { display: grid; gap: 8px; }
.account-details > div { display: flex; flex-wrap: wrap; align-items: center; padding: 0; border: 0; column-gap: 8px; }
.account-details strong { margin-inline-start: auto; }
.account-details small { flex-basis: 100%; font-size: 12px; }

/* 从完整导航逐级收纳。仅浮层脱离文档流。 */
[data-layout="full"] .more-trigger,
:is([data-layout="full"], [data-layout="more"]) .extra-inspiration,
.mobile-settings { display: none; }
[data-layout]:not([data-layout="full"]) .more-links { display: none; }
[data-layout]:not([data-layout="full"]) .more-links.open { display: block; }

.nav-row:not([data-layout="full"], [data-layout="more"]) :is(.inspiration, .language span, .profile > button span, .profile > button .caret) {
  display: none;
}
:is([data-layout="slim"], [data-layout="mobile"], [data-layout="phone"]) .account > .balances { display: none; }
:is([data-layout="mobile"], [data-layout="phone"]) :is(.language, .theme, .more-trigger span) { display: none; }
:is([data-layout="mobile"], [data-layout="phone"]) .mobile-settings { display: block; border-top: 1px solid var(--theme-hairline); }
:is([data-layout="mobile"], [data-layout="phone"]) .secondary { margin-inline-start: auto; }
:is([data-layout="mobile"], [data-layout="phone"]) .account { margin: 0; padding: 0; }
:is([data-layout="mobile"], [data-layout="phone"]) .brand { font-size: 14px; padding: 0; margin-inline-end: 6px; border: 0; gap: 6px; }
:is([data-layout="mobile"], [data-layout="phone"]) .nav-action { padding-inline: 7px; gap: 5px; }
[data-layout="phone"] { width: 100%; }
[data-layout="phone"] .brand-name { display: none; }
[data-layout="phone"] .creation { min-width: 0; }
[data-layout="phone"] .creation button { max-width: 100%; white-space: normal; line-height: 1.2; }
@media (max-width: 740px) {
  .dropdown { position: static; }
  .app-nav .nav-row .dropdown :is(.popup, .more-links.open) {
    inset-inline: 8px;
    inset-block-start: calc(100% + 4px);
    width: auto;
  }
}
</style>
