<script setup>
import { currentLanguage, t as translateUi } from '@/i18n'

import { watch, ref, onMounted, computed } from 'vue'
import PhoneAuthForm from '@/components/auth/PhoneAuthForm.vue'
import WechatLoginButton from '@/components/auth/WechatLoginButton.vue'
import PhoneCountrySelect from '@/components/auth/PhoneCountrySelect.vue'
import { useSmsAuth } from '@/composables/useSmsAuth'
import { useRouter } from 'vue-router'
import { getTenantHeaders, getApiUrl, useTenantConfigVersion, isInviteRewardAfterFirstPayment } from '@/config/tenant'
import { persistAuthSession } from '@/api/client'
import { clearWorkflowSession } from '@/stores/canvas/workflowAutoSave'
import { normalizeEmailWhitelist } from '@/utils/emailWhitelist'
import { useSignupCode } from '@/composables/useSignupCode'
import { trackSignup } from '@/utils/siteAnalytics'
import { submitSignup } from '@/utils/signupJourney'
import { getSignupAttribution } from '@/utils/signupSource'
import { completeSignupSurvey } from '@/utils/signupSurvey'

const router = useRouter()
const params = new URLSearchParams(location.search)
const inviteCodeFromUrl = params.get('invite') || params.get('code') || ''
// 如果 URL 中有邀请码，默认显示注册页面
const frameSite = import.meta.env?.VITE_FRAMETANGO === '1'
const fromPreview = frameSite && history.state?.ftPreview === true
const guestReturn = /^\/\?scene=[a-z]+$/.test(params.get('redirect')) ? params.get('redirect') : '/#templates'
const frameMode = ref('login')
const mode = ref(!frameSite && inviteCodeFromUrl ? 'register' : 'login')
const inviteCode = ref(inviteCodeFromUrl) // 改为响应式，可以手动输入
const tenantConfigVersion = useTenantConfigVersion()
const inviteRewardAfterFirstPayment = computed(() => { void tenantConfigVersion.value; return isInviteRewardAfterFirstPayment() })
const account = ref('')
const password = ref('')
const loading = ref(false)
const error = ref('')
const message = ref('')

// 邀请奖励配置
const inviteRewards = ref({
  inviter_bonus: 0,
  invitee_bonus: 0
})

// 注册与邀请设置
const requireInviteCode = ref(false)

// 邮箱验证相关
const emailConfig = ref({
  require_email_verification: false,
  has_whitelist: false,
  email_whitelist: []
})
const emailCode = ref('')
const resetMode = ref(false) // 密码重置模式
const newPassword = ref('')
const confirmPassword = ref('')
const emailPrefix = ref('') // 邮箱前缀
const emailSuffix = ref('') // 邮箱后缀
const emailAddress = ref('') // 完整邮箱地址（无白名单时使用）

// 计算属性：是否有白名单
const hasWhitelist = computed(() => {
  return Array.isArray(emailConfig.value.email_whitelist) && emailConfig.value.email_whitelist.length > 0
})

// 验证码或白名单任一启用时，注册需单独填写用户名和邮箱。
const needSeparateEmailInput = computed(() => {
  return mode.value === 'register' && (emailConfig.value.require_email_verification || hasWhitelist.value)
})

// 加载邀请奖励配置和注册设置
async function loadInviteRewards() {
  try {
    const r = await fetch(getApiUrl('/api/points-config'))
    if (r.ok) {
      const data = await r.json()
      if (data.inviter_bonus !== undefined) inviteRewards.value.inviter_bonus = data.inviter_bonus
      if (data.invitee_bonus !== undefined) inviteRewards.value.invitee_bonus = data.invitee_bonus
    }

    // 加载注册与邀请设置
    const settingsRes = await fetch(getApiUrl('/api/settings/app'), {
      headers: getTenantHeaders()
    })
    if (settingsRes.ok) {
      const settingsData = await settingsRes.json()
      if (settingsData.settings?.require_invite_code !== undefined) {
        requireInviteCode.value = settingsData.settings.require_invite_code
        console.log('[Auth] 邀请码强制注册:', requireInviteCode.value)
      }
    }
  } catch (e) {
    console.warn('加载邀请配置失败', e)
  }
}

// 加载邮箱配置
async function loadEmailConfig() {
  try {
    const r = await fetch(getApiUrl('/api/email/public-config'), {
      headers: getTenantHeaders()
    })
    if (r.ok) {
      const data = await r.json()
      const emailWhitelist = normalizeEmailWhitelist(data.email_whitelist)
      emailConfig.value = { ...data, require_email_verification: policy.value.registration_mode === 'email', has_whitelist: emailWhitelist.length > 0, email_whitelist: emailWhitelist }
      emailSuffix.value = emailWhitelist[0] || ''
      console.log('[Auth] 邮箱配置已加载:', data)
      
      if (data.require_email_verification) {
        console.log('[Auth] ✅ 已开启邮箱强制验证')
      } else {
        console.log('[Auth] ⚠️ 未开启邮箱强制验证')
      }
    }
  } catch (e) {
    console.warn('加载邮箱配置失败', e)
  }
}

// 邀请奖励提示文本
const inviteRewardText = computed(() => {
  const inviter = inviteRewards.value.inviter_bonus
  const invitee = inviteRewards.value.invitee_bonus
  if (inviter === 0 && invitee === 0) return ''
  return inviteRewardAfterFirstPayment.value
    ? translateUi('uiMessages.m9a0583335488', { value1: (inviter), value2: (invitee) })
    : translateUi('uiMessages.m11a2b13ba658', { value1: (inviter), value2: (invitee) })
})

// 构建完整邮箱地址
const fullEmail = computed(() => {
  // 注册模式且需要邮箱验证
  if (needSeparateEmailInput.value) {
    if (hasWhitelist.value) {
      // 有白名单，使用前缀+后缀
      if (emailPrefix.value && emailSuffix.value) {
        return `${emailPrefix.value}@${emailSuffix.value}`
      }
      return ''
    } else {
      // 无白名单，使用完整邮箱地址
      return emailAddress.value
    }
  }
  // 其他情况使用原来的account字段
  return account.value
})

// 发送验证码
const { sendVerificationCode, sendingCode, codeSent, countdown, sent, sentHint, showCodeError } = useSignupCode(
  fullEmail, emailCode, error, mode, resetMode
)

// 重置密码
async function resetPassword() {
  error.value = ''
  
  if (!account.value || !emailCode.value || !newPassword.value) {
    error.value = translateUi('uiMessages.m25872b05ede5')
    return
  }
  
  if (newPassword.value !== confirmPassword.value) {
    error.value = translateUi('uiMessages.m58807745708e')
    return
  }
  
  if (newPassword.value.length < 6) {
    error.value = translateUi('uiMessages.m8eee17404155')
    return
  }
  
  loading.value = true
  
  try {
    const r = await fetch(getApiUrl('/api/auth/reset-password'), {
      method: 'POST',
      headers: { ...getTenantHeaders({ includeLanguage: true }), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: account.value,
        code: emailCode.value,
        new_password: newPassword.value
      })
    })
    
    if (!r.ok) {
      const data = await r.json()
      throw new Error(data.message || translateUi('uiMessages.m4230b353344a'))
    }
    
    message.value = translateUi('uiMessages.m84e22a633bf5')
    setTimeout(() => {
      resetMode.value = false
      mode.value = 'login'
      emailCode.value = ''
      newPassword.value = ''
      confirmPassword.value = ''
    }, 2000)
  } catch (e) {
    error.value = e.message || translateUi('uiMessages.mb0703ade4f60')
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  if (frameSite) return
  loadInviteRewards()
  loadEmailConfig()
})

async function submit() {
  error.value = ''
  message.value = ''
  
  // 获取实际使用的邮箱地址
  const email = fullEmail.value

  // 注册邮箱始终必填；验证码仅在开启强制验证时必填。
  if (mode.value === 'register') {
    if (password.value.length < 6) {
      error.value = translateUi('uiMessages.m8eee17404155')
      return
    }
    if (!email) {
      error.value = hasWhitelist.value ? translateUi('uiMessages.m26fbd001ac3c') : translateUi('uiMessages.m74db7d9f074a')
      return
    }
    // 验证邮箱格式
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      error.value = translateUi('auth.invalidEmail')
      return
    }
    if (emailConfig.value.require_email_verification && !emailCode.value) {
      error.value = translateUi('auth.emailCodeRequired')
      return
    }
  }

  // 注册时检查邀请码要求
  if (mode.value === 'register' && requireInviteCode.value) {
    const trimmedCode = inviteCode.value?.trim() || ''
    if (!trimmedCode) {
      error.value = translateUi('uiMessages.m4941915e32a2')
      return
    }
    // 验证邀请码格式（6-12位字母或数字，大小写均可）
    if (!/^[a-z0-9]{6,12}$/i.test(trimmedCode)) {
      error.value = translateUi('uiMessages.m4ad4e7ead45a')
      return
    }
  }

  loading.value = true
  try {
    const url = getApiUrl(mode.value === 'register' ? '/api/auth/register' : '/api/auth/login')
    const payload = mode.value === 'register'
      ? { 
          username: account.value, 
          email: email, 
          password: password.value, 
          ...(inviteCode.value ? { invite_code: inviteCode.value } : {}),
          ...(emailCode.value ? { email_code: emailCode.value } : {}),
          signup_attribution: getSignupAttribution()
        }
      : { username: account.value, email: account.value, password: password.value, country: loginCountry.value }
    const registering = mode.value === 'register'
    const request = () => fetch(url, { method: 'POST', headers: { ...getTenantHeaders({ includeLanguage: true }), 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
    const r = registering ? await submitSignup(request, emailConfig.value.require_email_verification) : await request()
    if (!r.ok) {
      const data = await r.json()
      if (registering && emailConfig.value.require_email_verification && showCodeError(data)) return
      // 根据错误类型显示不同的提示
      if (data.error === 'disabled') {
        error.value = translateUi('auth.accountDisabled')
      } else if (data.error === 'invalid_credentials') {
        error.value = translateUi('uiMessages.mc91161fb30c0')
      } else if (data.error === 'not_found') {
        error.value = translateUi('auth.userNotFound')
      } else if (data.error === 'too_many_requests') {
        error.value = data.message || translateUi('uiMessages.mdc52a1075134')
      } else if (data.error === 'username_exists') {
        error.value = translateUi('uiMessages.me1b636cbf060')
      } else if (data.error === 'email_exists') {
        error.value = translateUi('uiMessages.mca59e824b463')
      } else {
        error.value = data.message || translateUi('uiMessages.m1440c7e23865')
      }
      throw new Error(data.error || 'failed')
    }
    const j = await r.json()
    await completeSignupSurvey(j)
    persistAuthSession(j.token, j.user || { username: account.value })

    // 🔧 修复：登录成功后清除上一个用户的工作流历史和后台任务
    // 避免切换用户时看到上一个用户的数据，导致任务提交失败
    try {
      // 清除工作流历史
      localStorage.removeItem('workflow_auto_saves')
      clearWorkflowSession()
      // 清除后台任务
      localStorage.removeItem('canvas_background_tasks')
      console.log('[Auth] 已清除上一个用户的工作流历史和后台任务')
    } catch (e) {
      console.warn('[Auth] 清除用户数据失败:', e)
    }
    
    message.value = mode.value === 'register' ? translateUi('uiMessages.mf2a38ddf1a00') : translateUi('uiMessages.m645b934deb86')
    setTimeout(handleSmsAuthenticated, 600)
  } catch (e) {
    if (!error.value) error.value = translateUi('uiMessages.m1440c7e23865')
  } finally {
    loading.value = false
  }
}
const { options: authOptions, policy, policyError, policyLoading, smsLogin, showSmsMethod, phoneFormMode, copy, loadAuthPolicy, backToPassword, loginCountry, loginCountries } = useSmsAuth(mode, resetMode)
watch(policy, current => { emailConfig.value.require_email_verification = current.registration_mode === 'email' })
function handleSmsAuthenticated() {
  const redirect = new URLSearchParams(location.search).get('redirect') || (mode.value === 'register' || frameMode.value === 'register' ? '/canvas' : '/')
  if (fromPreview) return location.replace(guestReturn)
  location.href = /^\/(?![\/\\])/.test(redirect) && !/[\r\n\t]/.test(redirect) ? redirect : '/'
}
</script>

<template>
  <div :class="{ 'ft-entry': $frameTango }" class="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
    <div class="max-w-md w-full ft-login">
      <div v-if="$frameTango" class="mb-6 flex items-center justify-between">
        <RouterLink to="/" class="font-semibold">← FrameTango</RouterLink>
        <FrameLanguage />
      </div>
      <!-- Logo -->
      <div class="text-center mb-8">
        <div v-if="!$frameTango" class="w-16 h-16 mx-auto mb-4 bg-gradient-to-br from-primary-500 to-primary-600 rounded-2xl flex items-center justify-center shadow-lg">
          <span class="text-slate-900 font-bold text-xl">AI</span>
        </div>
        <h2 class="text-3xl font-bold text-slate-900 dark:text-white">
          {{ frameMode === 'reset_password' ? translateUi('uiMessages.mdd02b6d5deaa') : (mode === 'register' || frameMode === 'register') ? translateUi('uiMessages.m733dee6d8897') : translateUi('auth.welcomeBack') }}
        </h2>
        <p v-if="!$frameTango" class="mt-2 text-slate-600 dark:text-slate-400">
          {{ mode === 'register' ? translateUi('uiMessages.m912fa286e189') : translateUi('uiMessages.mb15b668261dd') }}
        </p>
      </div>

      <!-- 登录/注册卡片 -->
      <div v-if="$frameTango" class="card p-8">
        <component :is="'FrameAuthForm'" :access="authOptions" :policy="policy" :loading="policyLoading" :failed="policyError" :invite-code="inviteCode"
          @mode="frameMode = $event" @reload="loadAuthPolicy" @authenticated="handleSmsAuthenticated" />
      </div>
      <div v-else class="card p-8">
        <!-- 模式切换 -->
        <div v-if="!resetMode && (!$frameTango || authOptions.register)" class="flex space-x-2 mb-8 bg-slate-100 dark:bg-dark-600 rounded-lg p-1">
          <button 
            @click="mode = 'login'"
            class="flex-1 py-2 px-4 rounded-md font-medium transition-all duration-200"
            :class="mode === 'login' 
              ? 'bg-white dark:bg-dark-700 text-primary-600 dark:text-primary-400 shadow-sm' 
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'"
          >
            {{ translateUi('nav.login') }}
          </button>
          <button 
            v-if="authOptions.register" @click="trackSignup('register_click'); mode = 'register'"
            class="flex-1 py-2 px-4 rounded-md font-medium transition-all duration-200"
            :class="mode === 'register' 
              ? 'bg-white dark:bg-dark-700 text-primary-600 dark:text-primary-400 shadow-sm' 
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'"
          >
            {{ translateUi('nav.register') }}
          </button>
        </div>
        
        <!-- 重置密码标题 -->
        <div v-if="resetMode && !phoneFormMode" class="mb-6">
          <h3 class="text-lg font-semibold text-slate-800 dark:text-white">{{ translateUi('uiMessages.mdd02b6d5deaa') }}</h3>
          <p class="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {{ translateUi('uiMessages.m02df660fb01c') }}
          </p>
        </div>

        <WechatLoginButton v-if="!$frameTango && mode === 'login' && !resetMode" />
        <div v-if="showSmsMethod && (!$frameTango || !resetMode)" class="text-sm text-blue-500 mb-4"><button type="button" @click="smsLogin = !smsLogin">{{ smsLogin ? (resetMode ? copy.emailRetrieve : copy.passwordLogin) : (resetMode ? copy.retrieve : copy.login) }}</button></div>
        <p v-if="policyError" role="alert" :class="{ 'mb-5': $frameTango }">{{ copy.loadError }} <button type="button" @click="loadAuthPolicy">{{ copy.retry }}</button></p>
        <p v-if="policyLoading && mode === 'register'" role="status">{{ copy.loading }}</p>
        <template v-else-if="policyError && mode === 'register'"></template>
        <p v-else-if="mode === 'register' && !policy.registration_enabled" role="status">{{ copy.closed }}</p>
        <PhoneAuthForm v-else-if="phoneFormMode" :mode="phoneFormMode" :policy="policy" :invite-code="inviteCode" :require-invite-code="requireInviteCode" @authenticated="handleSmsAuthenticated" @back="backToPassword" @retrieve="resetMode = true; smsLogin = true" />
        <!-- 表单 -->
        <form v-else @submit.prevent="resetMode ? resetPassword() : submit()" class="space-y-6">
          <PhoneCountrySelect v-if="mode === 'login' && !resetMode" v-model="loginCountry" :countries="loginCountries" :account="account" />
          <!-- 注册模式且需要邮箱验证：显示用户名和邮箱分开的输入 -->
          <div v-if="needSeparateEmailInput">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.mc474bcdeb47d') }}
            </label>
            <input 
              v-model="account" 
              type="text" 
              class="input"
              :placeholder="translateUi('user.enterUsername')"
              required
            />
          </div>

          <!-- 有白名单：邮箱前缀+下拉选择后缀 -->
          <div v-if="needSeparateEmailInput && hasWhitelist">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m03a7ed034706') }}
            </label>
            <div class="flex items-center gap-2">
              <input 
                v-model="emailPrefix" 
                type="text" 
                class="input" 
                style="flex: 2; min-width: 0;"
                :placeholder="translateUi('auth.emailPrefix')"
                required
              />
              <span class="flex items-center text-slate-700 dark:text-slate-300 font-medium">@</span>
              <select 
                v-model="emailSuffix" 
                class="input bg-white dark:bg-dark-700 text-slate-900 dark:text-slate-100 font-medium" 
                style="flex: 1; min-width: 120px;"
                required
              >
                <option value="" disabled>{{ translateUi('auth.selectSuffix') }}</option>
                <option v-for="domain in emailConfig.email_whitelist" :key="domain" :value="domain">
                  {{ domain }}
                </option>
              </select>
            </div>
            <p class="text-xs text-amber-600 dark:text-amber-400 mt-1">
              {{ translateUi('auth.whitelistOnly') }}
            </p>
          </div>

          <!-- 无白名单但需要验证：完整邮箱输入框 -->
          <div v-if="needSeparateEmailInput && !hasWhitelist">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m03a7ed034706') }}
            </label>
            <input 
              v-model="emailAddress" 
              type="email" 
              class="input"
              :placeholder="translateUi('uiMessages.m20adb0e5c4b0')"
              required
            />
          </div>

          <!-- 其他模式（登录/不需要邮箱验证的注册）：显示原来的邮箱/登录名输入框 -->
          <div v-if="!needSeparateEmailInput">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ mode === 'login' && !resetMode ? copy.loginAccount : translateUi('uiMessages.ma548549beb7e') }}
            </label>
            <input 
              v-model="account" 
              type="text" 
              class="input"
              :placeholder="mode === 'login' && !resetMode ? ($frameTango ? translateUi('auth.emailOrUsername') : copy.loginAccountPlaceholder) : translateUi('uiMessages.m28f9afcc275a')"
              required
            />
          </div>

          <div v-if="!resetMode">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ $frameTango ? copy.password : translateUi('uiMessages.mdcb0e6666186') }}
            </label>
            <input 
              v-model="password" 
              type="password" 
              class="input"
              :placeholder="translateUi('uiMessages.m728a7b601c56')"
              required
            />
          </div>

          <!-- 邮箱验证码（注册时且需要验证时显示，或密码重置时） -->
          <div v-if="(mode === 'register' && emailConfig.require_email_verification) || resetMode">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m0096358dcbfa') }}
            </label>
            <div class="flex space-x-2">
              <input 
                v-model.trim="emailCode" inputmode="numeric" autocomplete="one-time-code"
                type="text" 
                class="input flex-1"
                :placeholder="translateUi('uiMessages.m6bc8d6f5786b')"
                maxlength="6"
                required
              />
              <button
                type="button"
                @click="sendVerificationCode"
                :disabled="sendingCode || codeSent || !fullEmail"
                class="btn-secondary whitespace-nowrap"
              >
                {{ sendingCode ? translateUi('auth.sending') : codeSent ? translateUi('uiMessages.med3a91ed4429', { value1: (countdown) }) : translateUi('auth.sendCode') }}
              </button>
            </div>
              <p v-if="sent && !error" class="mt-1 text-xs opacity-80" role="status">{{ sentHint }}</p>
          </div>

          <!-- 新密码（密码重置时显示） -->
          <div v-if="resetMode">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m121ade4d580a') }}
            </label>
            <input 
              v-model="newPassword" 
              type="password" 
              class="input"
              :placeholder="translateUi('uiMessages.medef5df61d32')"
              required
            />
          </div>

          <!-- 确认新密码（密码重置时显示） -->
          <div v-if="resetMode">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.m30a2e8e4e716') }}
            </label>
            <input 
              v-model="confirmPassword" 
              type="password" 
              class="input"
              :placeholder="translateUi('user.enterConfirmPassword')"
              required
            />
          </div>

          <!-- 邀请码输入（仅注册时显示） -->
          <div v-if="mode === 'register' && !resetMode">
            <label class="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              {{ translateUi('uiMessages.maa8359e65c1d', { value1: (requireInviteCode ? ' *' : translateUi('uiMessages.m3d5c3c3dbaca')) }) }}
            </label>
            <input
              v-model="inviteCode"
              type="text"
              class="input"
              :placeholder="requireInviteCode ? translateUi('uiMessages.medfbb29710fa') : translateUi('uiMessages.m884fcf3305da')"
              :required="requireInviteCode"
            />
            <p v-if="requireInviteCode" class="mt-2 text-xs text-orange-500 dark:text-orange-400">
              {{ translateUi('uiMessages.m237d848d0c3f') }}
            </p>
            <p v-else-if="inviteRewardText" class="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {{ translateUi('uiMessages.m19dd8f378946', { value1: (inviteRewardAfterFirstPayment ? translateUi('uiMessages.m8b9cefa38e83') : translateUi('uiMessages.mdb9c132f9b81')), value2: (inviteRewardText) }) }}
            </p>
          </div>

          <!-- 提交按钮 -->
          <button 
            type="submit"
            :disabled="loading"
            class="w-full btn-primary text-lg py-3 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <span v-if="loading" class="inline-flex items-center">
              <svg class="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {{ translateUi('common.processing') }}
            </span>
            <span v-else>
              {{ resetMode ? translateUi('uiMessages.md70928debc2e') : (mode === 'register' ? translateUi('uiMessages.m223713a2813d') : translateUi('nav.login')) }}
            </span>
          </button>

          <!-- 忘记密码/返回登录 -->
          <div class="text-center">
            <button
              v-if="authOptions.recover && !resetMode && mode === 'login'"
              type="button"
              @click="resetMode = true; smsLogin = $frameTango"
              class="text-sm text-primary-600 dark:text-primary-400 hover:underline"
            >
              {{ translateUi('uiMessages.m1d02d7f1c5c4') }}
            </button>
            <button
              v-if="resetMode"
              type="button"
              @click="resetMode = false; mode = 'login'"
              class="text-sm text-slate-600 dark:text-slate-400 hover:underline"
            >
              {{ translateUi('uiMessages.m747b0f9082e6') }}
            </button>
          </div>
        </form>

        <!-- 错误提示 -->
        <div v-if="error" role="alert" class="mt-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
          <div class="flex items-center">
            <svg class="w-5 h-5 text-red-500 mr-2" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clip-rule="evenodd"></path>
            </svg>
            <p class="text-sm text-red-700 dark:text-red-400">{{ error }}</p>
          </div>
        </div>

        <!-- 成功提示 -->
        <div v-if="message" class="mt-6 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
          <div class="flex items-center">
            <svg class="w-5 h-5 text-green-500 mr-2" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"></path>
            </svg>
            <p class="text-sm text-green-700 dark:text-green-400">{{ message }}</p>
          </div>
        </div>

        <!-- 邀请码提示 -->
        <div v-if="mode === 'register' && inviteCode && inviteRewardText" class="mt-6 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
          <div class="flex items-center">
            <svg class="w-5 h-5 text-blue-500 mr-2" fill="currentColor" viewBox="0 0 20 20">
              <path fill-rule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clip-rule="evenodd"></path>
            </svg>
            <div class="text-sm text-blue-700 dark:text-blue-400">
              <p class="font-medium">{{ translateUi('uiMessages.m39e2af69bace') }}</p>
              <p class="mt-1">{{ inviteRewardText }}</p>
            </div>
          </div>
        </div>
      </div>

      <!-- 功能介绍 -->
      <div v-if="$frameTango" class="text-center mt-6">
        <p v-if="!policyLoading && !policyError && !policy.registration_enabled">{{ copy.closed }}</p>
        <a :href="guestReturn" class="underline" @click.prevent="fromPreview ? router.back() : router.replace(guestReturn)">{{ currentLanguage === 'zh-CN' ? '访客预览模板' : 'Preview templates as a guest' }}</a>
      </div>
      <div v-else class="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div class="text-center">
          <div class="w-12 h-12 mx-auto mb-3 bg-gradient-to-br from-purple-400 to-purple-600 rounded-full flex items-center justify-center">
            <span class="text-white text-xl">🎨</span>
          </div>
          <h4 class="font-medium text-slate-900 dark:text-slate-100">{{ translateUi('uiMessages.m7be8a66f6f3f') }}</h4>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m69aa6f22eca4') }}</p>
        </div>
        <div class="text-center">
          <div class="w-12 h-12 mx-auto mb-3 bg-gradient-to-br from-blue-400 to-blue-600 rounded-full flex items-center justify-center">
            <span class="text-white text-xl">⚡</span>
          </div>
          <h4 class="font-medium text-slate-900 dark:text-slate-100">{{ translateUi('uiMessages.m4b76b9be6cf2') }}</h4>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m923c9f73c1fe') }}</p>
        </div>
        <div class="text-center">
          <div class="w-12 h-12 mx-auto mb-3 bg-gradient-to-br from-green-400 to-green-600 rounded-full flex items-center justify-center">
            <span class="text-white text-xl">📱</span>
          </div>
          <h4 class="font-medium text-slate-900 dark:text-slate-100">{{ translateUi('uiMessages.m8801a7a65da5') }}</h4>
          <p class="text-sm text-slate-500 dark:text-slate-400 mt-1">{{ translateUi('uiMessages.m4d829d8c6c33') }}</p>
        </div>
      </div>
    </div>
  </div>
</template>
