import { t as translateUi } from '../i18n/index.js'
import { shallowRef } from 'vue'
import { normalizeRechargeLimits } from '@/utils/rechargeLimits'
import { normalizeAudioModels, VOICE_DESIGN_STYLES } from './audioModels.js'
export { VOICE_DESIGN_STYLES } from './audioModels.js'

/**
 * 租户配置模块
 * 
 * 配置优先级：
 * 1. 远程品牌配置（从后端 API /api/tenant-portal/brand-config 加载）- 最高优先级
 * 2. 本地存储配置（localStorage）
 * 3. 环境变量配置（仅用于租户ID和密钥）
 * 4. 默认配置
 * 
 * 环境变量：
 * - VITE_TENANT_ID: 租户 ID
 * - VITE_TENANT_KEY: 授权密钥
 * 
 * API 路径策略：统一使用相对路径（/api/*），由 Vite 代理（开发）或 Nginx 代理（生产）转发
 * 
 * 注意：品牌配置（名称、Logo、主题色）从9000端口租户控制台配置，
 * 不再使用 VITE_BRAND_* 环境变量
 */

/**
 * 从模型名称/标签中提取首字母或首字作为图标
 * - 英文：取首字母大写
 * - 中文：取首字
 * @param {string} label - 模型显示名称
 * @returns {string} 单个字符用于图标显示
 */
export function getModelIconChar(label) {
  if (!label) return '▶'
  
  // 去除空格后取第一个字符
  const firstChar = label.trim()[0]
  if (!firstChar) return '▶'
  
  // 判断是否是中文字符
  const isChinese = /[\u4e00-\u9fa5]/.test(firstChar)
  
  if (isChinese) {
    // 中文直接返回首字
    return firstChar
  } else {
    // 英文返回大写首字母
    return firstChar.toUpperCase()
  }
}

export function resolveModelIcon(icon, label, key = '') {
  const configuredIcon = String(icon || '').trim()
  if (configuredIcon) return configuredIcon
  return getModelIconChar(label || key)
}

// 默认配置
const defaultConfig = {
  
  // 租户标识
  tenantId: 'default-tenant-001',
  tenantKey: 'DEFAULT-LICENSE-KEY-001',
  
  // 品牌配置（默认值，会被远程配置覆盖）
  brand: {
    name: '香蕉AI',
    logo: '/logo.png',
    favicon: '/favicon.ico',
    primaryColor: '#FBBF24',  // 黄色（香蕉色）
    get description() { return translateUi('uiMessages.m3ea8ce5e7b9c') }
  },
  
  // 模型名称配置（默认为空，使用原始名称）
  modelNames: {
    image: {
      'nano-banana': '',
      'nano-banana-hd': '',
      'nano-banana-2': ''
    },
    video: {
      'sora-2': '',
      'sora-2-pro': '',
      'veo3.1-components': '',
      'veo3.1': '',
      'veo3.1-pro': ''
    }
  },
  
  // 模型启用/禁用配置
  modelEnabled: {
    image: {
      'nano-banana': true,
      'nano-banana-hd': true,
      'nano-banana-2': true
    },
    video: {
      'sora-2': true,
      'sora-2-pro': true,
      'veo3.1-components': true,
      'veo3.1': true,
      'veo3.1-pro': true
    }
  },
  
  // 模型描述信息（用于画布模式下拉显示）
  modelDescriptions: {
    image: {},
    video: {}
  },
  
  // 模型积分配置
  modelPricing: {
    image: {},
    video: {}
  },
  
  // 功能开关
  features: {
    enableVideo: true,      // 是否启用视频生成
    enableVoucher: true,    // 是否启用兑换券
    enableInvite: true,     // 是否启用邀请系统
    enablePackages: true    // 是否启用套餐系统
  },
  
  // 音乐模型配置
  music_config: {
    models: []  // 从租户端配置获取
  },
  rechargeLimits: normalizeRechargeLimits()
}

// 从环境变量读取配置（品牌配置不再从环境变量读取）
// apiBase 为空时使用相对路径（本地 Nginx/Vite 代理），设置时使用绝对路径（远程 API）
const viteEnv = import.meta.env || {}
const envConfig = {
  apiBase: (viteEnv.VITE_API_BASE || '').replace(/\/+$/, ''),
  tenantId: viteEnv.VITE_TENANT_ID || defaultConfig.tenantId,
  // 本地 FrameTango 的公开配置使用空租户密钥，不能回退到其他站点的默认密钥。
  tenantKey: viteEnv.VITE_TENANT_KEY || (viteEnv.DEV && viteEnv.VITE_FRAMETANGO_LOCAL === '1' ? '' : defaultConfig.tenantKey),
  brand: {
    // 品牌配置使用默认值，启动时会从API加载
    name: defaultConfig.brand.name,
    logo: defaultConfig.brand.logo,
    favicon: defaultConfig.brand.favicon,
    primaryColor: defaultConfig.brand.primaryColor,
    description: defaultConfig.brand.description
  },
  features: {
    enableVideo: viteEnv.VITE_ENABLE_VIDEO !== 'false',
    enableVoucher: viteEnv.VITE_ENABLE_VOUCHER !== 'false',
    enableInvite: viteEnv.VITE_ENABLE_INVITE !== 'false',
    enablePackages: viteEnv.VITE_ENABLE_PACKAGES !== 'false'
  }
}

// 当前运行时配置（可动态更新）
let runtimeConfig = { ...envConfig }
runtimeConfig.enableDigitalHumanLibrary = false
runtimeConfig.seedanceCharacterLibraryName = 'Seedance'
const tenantConfigVersion = shallowRef(0)

function bumpTenantConfigVersion() {
  tenantConfigVersion.value += 1
}

export function useTenantConfigVersion() {
  return tenantConfigVersion
}

export function getTenantConfigVersion() {
  return tenantConfigVersion.value
}

function isByteforVideoConfig(modelConfig = {}) {
  return modelConfig.apiType === 'bytefor' ||
    String(modelConfig.provider || '').toLowerCase().includes('bytefor') ||
    String(modelConfig.apiBase || '').toLowerCase().includes('bytefor')
}

function filterByteforDurations(modelConfig, durations) {
  if (!isByteforVideoConfig(modelConfig)) return durations
  return durations.filter(duration => Number.parseInt(duration, 10) >= 4)
}

function filterByteforPointsCost(modelConfig, pointsCost) {
  if (!isByteforVideoConfig(modelConfig) || !pointsCost || typeof pointsCost !== 'object' || Array.isArray(pointsCost)) {
    return pointsCost
  }
  return Object.fromEntries(
    Object.entries(pointsCost).filter(([duration]) => Number.parseInt(duration, 10) >= 4)
  )
}

function mergeWan3Config(modelConfig = {}) {
  const channel = Array.isArray(modelConfig.channels)
    ? modelConfig.channels.find(item => item && item.enabled !== false && item.wan3Config)
    : null

  return {
    ...(modelConfig.wan3Config || {}),
    ...(channel?.wan3Config || {})
  }
}

function normalizeImageSupportedModes(supportedModes) {
  if (!supportedModes) return { t2i: true, i2i: true, label: 'both' }

  const normalizeToken = value => String(value || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')

  const applyToken = (state, token) => {
    const normalized = normalizeToken(token)
    if (!normalized) return state

    if (['both', 'all', 'text-image', 'txt2img-img2img'].includes(normalized)) {
      state.t2i = true
      state.i2i = true
    } else if (['t2i', 'txt2img', 'text-to-image', 'text2image', 'text-image', 'generation'].includes(normalized)) {
      state.t2i = true
    } else if (['i2i', 'img2img', 'image-to-image', 'image2image', 'image-image', 'edit'].includes(normalized)) {
      state.i2i = true
    }

    return state
  }

  let state = { t2i: false, i2i: false }

  if (Array.isArray(supportedModes)) {
    for (const mode of supportedModes) {
      applyToken(state, mode)
    }
  } else if (typeof supportedModes === 'object') {
    const readFlag = (...keys) => keys.some(key => supportedModes[key] === true)
    state = {
      t2i: readFlag('t2i', 'txt2img', 'textToImage', 'text_to_image', 'text-to-image'),
      i2i: readFlag('i2i', 'img2img', 'imageToImage', 'image_to_image', 'image-to-image')
    }
  } else {
    const tokens = String(supportedModes).split(/[,/|+\s]+/)
    for (const token of tokens) {
      applyToken(state, token)
    }
  }

  if (!state.t2i && !state.i2i) {
    state = { t2i: true, i2i: true }
  }

  return {
    ...state,
    label: state.t2i && state.i2i ? 'both' : (state.t2i ? 't2i' : 'i2i')
  }
}

function isImageModeSupported(model, mode) {
  if (!mode) return true
  const supportedModes = normalizeImageSupportedModes(model?.supportedModes)
  return mode === 't2i' ? supportedModes.t2i : supportedModes.i2i
}

function isVectorEngineVeoModel(modelConfig = {}) {
  const vectorengineFormat = modelConfig.vectorengineConfig?.format || modelConfig.vectorengineFormat || ''
  if (vectorengineFormat === 'openai-json') return false
  const text = [
    modelConfig.name,
    modelConfig.displayName,
    modelConfig.actualModel,
    modelConfig.vectorengineConfig?.model
  ].map(value => String(value || '').toLowerCase()).join(' ')
  return text.includes('veo3') || text.includes('veo_3') || text.includes('veo')
}

function getVideoResolutionOptions(modelConfig = {}) {
  return modelConfig.resolutionOptions || modelConfig.vectorengineConfig?.resolutions || undefined
}

const klingOfficialDurations = Array.from({ length: 13 }, (_, index) => String(index + 3))

function getModelEntitlement(type, modelKey) {
  return config.modelEntitlements?.[type]?.[modelKey] || null
}

function normalizePackageAccessMode(value, model = {}) {
  const hasPackageRequirement = Boolean(model.requiredPackageType) || Number(model.requiredPackageLevel || 0) > 0
  if (!hasPackageRequirement) return 'none'
  const mode = String(value || '').trim()
  if (mode === 'public_locked' || mode === 'private_hidden' || mode === 'private_assigned') return mode
  return 'public_locked'
}

function buildRequiredPackageFromModel(model = {}) {
  return {
    type: model.requiredPackageType || '',
    level: Number(model.requiredPackageLevel || 0),
    name: ''
  }
}

function getFallbackModelEntitlement(model = {}) {
  const accessMode = normalizePackageAccessMode(model.packageAccessMode, model)
  if (accessMode === 'none') return null

  const requiredPackage = buildRequiredPackageFromModel(model)
  if (accessMode === 'private_hidden' || accessMode === 'private_assigned') {
    return {
      visible: false,
      usable: false,
      reason: accessMode === 'private_assigned' ? 'private_assigned_required' : 'private_package_required',
      get message() { return translateUi('uiMessages.m861a77c9f9fb') },
      requiredPackage
    }
  }

  return {
    visible: true,
    usable: false,
    reason: 'package_required',
    get message() { return translateUi('uiMessages.m861a77c9f9fb') },
    requiredPackage
  }
}

function getModelPackageGateFields(modelConfig = {}) {
  return {
    packageAccessMode: normalizePackageAccessMode(modelConfig.packageAccessMode, modelConfig),
    requiredPackageType: modelConfig.requiredPackageType || '',
    requiredPackageLevel: Number(modelConfig.requiredPackageLevel || 0)
  }
}

function applyModelEntitlement(model, type, fallbackKeys = []) {
  const keys = [model?.value, model?.actualModel, ...fallbackKeys].filter(Boolean)
  const entitlement = keys.map(key => getModelEntitlement(type, key)).find(Boolean) || getFallbackModelEntitlement(model)
  if (!entitlement) {
    return {
      ...model,
      usable: model?.usable !== false,
      disabled: model?.disabled === true
    }
  }
  if (entitlement.visible === false) return null
  const usable = entitlement.usable !== false
  return {
    ...model,
    usable,
    disabled: !usable,
    accessReason: entitlement.reason || '',
    accessMessage: entitlement.message || '',
    requiredPackage: entitlement.requiredPackage || null,
    entitlement
  }
}

function applyModelEntitlements(models, type) {
  return (models || [])
    .map(model => {
      const fallbackKeys = []
      if (Array.isArray(model?.veoModes)) {
        fallbackKeys.push(...model.veoModes.map(mode => mode.actualModel).filter(Boolean))
      }
      if (Array.isArray(model?.klingO1Modes)) {
        fallbackKeys.push(...model.klingO1Modes.map(mode => mode.actualModel).filter(Boolean))
      }
      if (Array.isArray(model?.klingV3OmniModes)) {
        fallbackKeys.push(...model.klingV3OmniModes.map(mode => mode.actualModel).filter(Boolean))
      }
      return applyModelEntitlement(model, type, fallbackKeys)
    })
    .filter(Boolean)
}

// 进行中的模型权益请求（按 token 复用，避免并发重复拉取）
let modelEntitlementsRequest = null
let modelEntitlementsRequestToken = null

export async function loadModelEntitlements() {
  const token = localStorage.getItem('token')
  if (!token) {
    runtimeConfig.modelEntitlements = { image: {}, video: {} }
    bumpTenantConfigVersion()
    return runtimeConfig.modelEntitlements
  }

  if (modelEntitlementsRequest && modelEntitlementsRequestToken === token) {
    return modelEntitlementsRequest
  }
  const request = fetchModelEntitlements(token).finally(() => {
    if (modelEntitlementsRequest === request) {
      modelEntitlementsRequest = null
      modelEntitlementsRequestToken = null
    }
  })
  modelEntitlementsRequest = request
  modelEntitlementsRequestToken = token
  return request
}

async function fetchModelEntitlements(token) {
  try {
    const response = await fetch(getApiUrl('/api/user/model-entitlements'), {
      headers: {
        ...getTenantHeaders(),
        Authorization: `Bearer ${token}`
      }
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    runtimeConfig.modelEntitlements = data.entitlements || { image: {}, video: {} }
    bumpTenantConfigVersion()
    return runtimeConfig.modelEntitlements
  } catch (e) {
    console.warn('[tenant] 模型权益加载失败:', e.message)
    runtimeConfig.modelEntitlements = runtimeConfig.modelEntitlements || { image: {}, video: {} }
    return runtimeConfig.modelEntitlements
  }
}

// 从 localStorage 加载配置
function loadFromStorage() {
  try {
    const stored = localStorage.getItem('tenant_config')
    if (stored) {
      const parsed = JSON.parse(stored)
      console.log('[tenant] 从本地存储加载配置')
      return parsed
    }
  } catch (e) {
    console.error('[tenant] 加载本地配置失败:', e)
  }
  return null
}

// 保存配置到 localStorage
function saveToStorage(config) {
  try {
    localStorage.setItem('tenant_config', JSON.stringify(config))
    console.log('[tenant] 配置已保存到本地存储')
  } catch (e) {
    console.error('[tenant] 保存本地配置失败:', e)
  }
}

// 更新运行时配置（供外部调用）
export function updateRuntimeConfig(newConfig) {
  runtimeConfig = {
    ...runtimeConfig,
    ...newConfig
  }
  bumpTenantConfigVersion()
  console.log('[tenant] 运行时配置已更新:', runtimeConfig)
}

// 进行中的品牌配置网络请求（并发调用复用，forceReload 时同样复用）
let brandConfigRequest = null
// 最近一次品牌配置网络拉取成功的时间；forceReload 在该时间 5 秒内直接复用刚拉取的结果
let brandConfigLastFetchedAt = 0
const BRAND_CONFIG_FORCE_FRESH_MS = 5000

// 从后端 API 加载品牌配置（公开接口，无需认证）
export async function loadBrandConfig(forceReload = false) {
  try {
    // 检查是否需要强制重新加载
    if (!forceReload) {
      const lastUpdate = localStorage.getItem('brand_config_last_update')
      if (lastUpdate) {
        const timeSinceUpdate = Date.now() - parseInt(lastUpdate)
        // 如果距离上次更新不到1分钟，使用缓存（减少缓存时间以便更快同步配置变更）
        if (timeSinceUpdate < 1 * 60 * 1000) {
          console.log('[tenant] 使用缓存的品牌配置')
          // 缓存期内沿用上次拉取的计价货币单位
          try {
            runtimeConfig.currencyUnit = localStorage.getItem('brand_config_currency') === 'USD' ? 'USD' : 'CNY'
          } catch (e) { /* localStorage 不可用时保持默认 CNY */ }
          applyThemeColor(runtimeConfig.brand.primaryColor)
          applyFavicon(runtimeConfig.brand.favicon)
          await loadModelEntitlements()
          return runtimeConfig.brand
        }
      }
    }
  } catch (e) {
    console.error('[tenant] 加载品牌配置失败:', e)
    return runtimeConfig.brand
  }

  if (
    forceReload &&
    !brandConfigRequest &&
    brandConfigLastFetchedAt &&
    Date.now() - brandConfigLastFetchedAt < BRAND_CONFIG_FORCE_FRESH_MS
  ) {
    console.log('[tenant] 品牌配置刚刚拉取过，复用最新结果')
    return runtimeConfig.brand
  }

  if (!brandConfigRequest) {
    brandConfigRequest = fetchBrandConfig().finally(() => {
      brandConfigRequest = null
    })
  }
  return brandConfigRequest
}

async function fetchBrandConfig() {
  try {
    console.log('[tenant] 从后端加载品牌配置...')
    
    // 先尝试从 localStorage 获取租户信息
    let tenantId = runtimeConfig.tenantId
    let tenantKey = runtimeConfig.tenantKey
    
    try {
      const systemConfig = localStorage.getItem('system_config')
      if (systemConfig) {
        const parsed = JSON.parse(systemConfig)
        if (parsed.tenantId) tenantId = parsed.tenantId
        if (parsed.tenantKey) tenantKey = parsed.tenantKey
      }
    } catch (e) {
      console.warn('[tenant] 读取system_config失败:', e)
    }
    
    // 调用公开的品牌配置API
    const response = await fetch(getApiUrl('/api/tenant-portal/brand-config'), {
      headers: {
        'X-Tenant-ID': tenantId,
        'X-Tenant-Key': tenantKey
      }
    })
    
    if (response.ok) {
      const data = await response.json()
      console.log('[tenant] 品牌配置加载成功:', data)
      
      // 更新品牌配置
      runtimeConfig.brand = {
        name: data.brandName || runtimeConfig.brand.name,
        logo: data.brandLogo || runtimeConfig.brand.logo,
        favicon: data.favicon || data.brandLogo || runtimeConfig.brand.favicon,
        primaryColor: data.primaryColor || runtimeConfig.brand.primaryColor,
        description: data.brandDescription || runtimeConfig.brand.description,
        siteTitle: data.siteTitle || ''
      }

      // 更新计价货币单位（CNY=¥/元，USD=$/美元）
      runtimeConfig.currencyUnit = data.currency_unit === 'USD' ? 'USD' : 'CNY'
      try {
        localStorage.setItem('brand_config_currency', runtimeConfig.currencyUnit)
      } catch (e) {
        console.warn('[tenant] 缓存货币单位失败:', e)
      }
      
      // 更新模型名称配置
      if (data.modelNames) {
        runtimeConfig.modelNames = data.modelNames
        console.log('[tenant] 模型名称配置已更新:', data.modelNames)
      }
      
      // 更新模型启用/禁用配置
      if (data.modelEnabled) {
        runtimeConfig.modelEnabled = data.modelEnabled
        console.log('[tenant] 模型启用配置已更新:', data.modelEnabled)
      }
      
      // 更新模型描述配置
      if (data.modelDescriptions) {
        runtimeConfig.modelDescriptions = data.modelDescriptions
        console.log('[tenant] 模型描述配置已更新:', data.modelDescriptions)
      }
      
      // 更新模型积分配置
      if (data.modelPricing) {
        runtimeConfig.modelPricing = data.modelPricing
        console.log('[tenant] 模型积分配置已更新:', data.modelPricing)
      }
      
      // 更新完整模型配置（包含 supportedModes，用于前端模式过滤）
      if (data.image_models) {
        runtimeConfig.image_models = data.image_models
        console.log('[tenant] 图片模型完整配置已更新:', data.image_models)
      }
      if (data.video_models) {
        runtimeConfig.video_models = data.video_models
        console.log('[tenant] 视频模型完整配置已更新:', data.video_models)
      }
      if (data.audio_models) {
        runtimeConfig.audio_models = data.audio_models
        console.log('[tenant] 音频模型完整配置已更新:', data.audio_models)
      }
      if (data.audio_model_groups) {
        runtimeConfig.audio_model_groups = data.audio_model_groups
        console.log('[tenant] 音频模型分组配置已更新:', data.audio_model_groups)
      }
      if (data.video_model_groups) {
        runtimeConfig.video_model_groups = data.video_model_groups
        console.log('[tenant] 视频模型分组配置已更新:', data.video_model_groups)
      }
      await loadModelEntitlements()
      
      // 更新 Sora 角色创建配置
      if (data.soraCharacterConfig) {
        runtimeConfig.soraCharacterConfig = data.soraCharacterConfig
        console.log('[tenant] Sora 角色创建配置已更新:', data.soraCharacterConfig)
      }
      
      // 更新 LLM/文本模型配置
      if (data.llm_models) {
        runtimeConfig.llm_models = data.llm_models
        console.log('[tenant] LLM 模型配置已更新:', data.llm_models)
      }
      
      // 更新音乐模型配置
      if (data.music_config) {
        runtimeConfig.music_config = data.music_config
        console.log('[tenant] 音乐模型配置已更新:', data.music_config)
      }

      runtimeConfig.rechargeLimits = normalizeRechargeLimits(data.rechargeLimits)
      
      // 更新 Seedance 功能开关
      if (data.enableSeedanceFeatures !== undefined) {
        runtimeConfig.enableSeedanceFeatures = data.enableSeedanceFeatures
      } else {
        runtimeConfig.enableSeedanceFeatures = true
      }
      console.log('[tenant] Seedance 功能开关:', runtimeConfig.enableSeedanceFeatures)

      runtimeConfig.seedanceCharacterLibraryName = String(data.seedanceCharacterLibraryName || 'Seedance').trim() || 'Seedance'
      console.log('[tenant] Seedance 角色库名称:', runtimeConfig.seedanceCharacterLibraryName)

      // 更新 Sora 角色库开关
      if (data.enableSoraCharacterLibrary !== undefined) {
        runtimeConfig.enableSoraCharacterLibrary = data.enableSoraCharacterLibrary
      } else {
        runtimeConfig.enableSoraCharacterLibrary = true
      }
      console.log('[tenant] Sora 角色库开关:', runtimeConfig.enableSoraCharacterLibrary)

      // 更新 Bytefor 角色库开关
      if (data.enableByteforCharacterLibrary !== undefined) {
        runtimeConfig.enableByteforCharacterLibrary = data.enableByteforCharacterLibrary
      } else {
        runtimeConfig.enableByteforCharacterLibrary = false
      }
      console.log('[tenant] Bytefor 角色库开关:', runtimeConfig.enableByteforCharacterLibrary)

      // 更新 HeyGen 数字人资产库开关
      if (data.enableDigitalHumanLibrary !== undefined) {
        runtimeConfig.enableDigitalHumanLibrary = data.enableDigitalHumanLibrary
      } else {
        runtimeConfig.enableDigitalHumanLibrary = false
      }
      console.log('[tenant] HeyGen 数字人资产库开关:', runtimeConfig.enableDigitalHumanLibrary)

      // 更新画布底部 Logo 开关
      if (data.enableCanvasLogo !== undefined) {
        runtimeConfig.enableCanvasLogo = data.enableCanvasLogo
      } else {
        runtimeConfig.enableCanvasLogo = true
      }
      console.log('[tenant] 画布底部Logo开关:', runtimeConfig.enableCanvasLogo)

      // 更新注册来源采集与邀请奖励首充后发放开关
      runtimeConfig.signupSourceEnabled = data.signupSourceEnabled === true
      runtimeConfig.inviteRewardAfterFirstPayment = data.inviteRewardAfterFirstPayment === true
      bumpTenantConfigVersion()
      
      // 保存到本地存储
      saveToStorage(runtimeConfig)
      
      // 记录更新时间
      localStorage.setItem('brand_config_last_update', Date.now().toString())
      
      // 应用主题色到CSS变量
      applyThemeColor(runtimeConfig.brand.primaryColor)
      
      // 应用favicon
      applyFavicon(runtimeConfig.brand.favicon)
      
      brandConfigLastFetchedAt = Date.now()
      return runtimeConfig.brand
    } else {
      console.warn('[tenant] 品牌配置加载失败，使用默认配置')
    }
  } catch (e) {
    console.error('[tenant] 加载品牌配置失败:', e)
  }
  
  return runtimeConfig.brand
}

// 将十六进制颜色转换为 RGB 空格分隔格式（用于 Tailwind）
function hexToRgbSpace(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!result) return null
  return `${parseInt(result[1], 16)} ${parseInt(result[2], 16)} ${parseInt(result[3], 16)}`
}

// 应用主题色到CSS变量
function applyThemeColor(color) {
  if (!color || typeof document === 'undefined') return
  
  try {
    document.documentElement.style.setProperty('--primary-color', color)
    // 计算hover颜色（稍微深一点）
    const hoverColor = adjustColor(color, -20)
    document.documentElement.style.setProperty('--primary-color-hover', hoverColor)
    
    // 生成主题色的各种变体并设置 RGB 格式的 CSS 变量
    const variants = [
      { name: '50', amount: 90 },
      { name: '100', amount: 70 },
      { name: '200', amount: 50 },
      { name: '300', amount: 30 },
      { name: '400', amount: 10 },
      { name: '500', amount: 0 },
      { name: '600', amount: -10 },
      { name: '700', amount: -25 },
      { name: '800', amount: -40 },
      { name: '900', amount: -55 },
    ]
    
    for (const v of variants) {
      const adjustedColor = v.amount === 0 ? color : adjustColor(color, v.amount)
      const rgbValue = hexToRgbSpace(adjustedColor)
      if (rgbValue) {
        document.documentElement.style.setProperty(`--primary-${v.name}-rgb`, rgbValue)
      }
    }
    
    console.log('[tenant] 主题色已应用:', color)
  } catch (e) {
    console.error('[tenant] 应用主题色失败:', e)
  }
}

// 应用favicon
function applyFavicon(faviconUrl) {
  if (!faviconUrl || typeof document === 'undefined') return
  
  try {
    // 更新现有的favicon link标签
    let favicon = document.querySelector('link[rel="icon"]')
    if (favicon) {
      favicon.href = faviconUrl
    } else {
      // 如果不存在则创建
      favicon = document.createElement('link')
      favicon.rel = 'icon'
      favicon.href = faviconUrl
      document.head.appendChild(favicon)
    }
    
    // 同时更新 shortcut icon（兼容旧浏览器）
    let shortcutIcon = document.querySelector('link[rel="shortcut icon"]')
    if (shortcutIcon) {
      shortcutIcon.href = faviconUrl
    }
    
    // 更新 apple-touch-icon（移动端）
    let appleIcon = document.querySelector('link[rel="apple-touch-icon"]')
    if (!appleIcon) {
      appleIcon = document.createElement('link')
      appleIcon.rel = 'apple-touch-icon'
      document.head.appendChild(appleIcon)
    }
    appleIcon.href = faviconUrl
    
    console.log('[tenant] Favicon已应用:', faviconUrl)
  } catch (e) {
    console.error('[tenant] 应用Favicon失败:', e)
  }
}

// 调整颜色亮度
function adjustColor(color, amount) {
  const hex = color.replace('#', '')
  const r = Math.max(0, Math.min(255, parseInt(hex.substr(0, 2), 16) + amount))
  const g = Math.max(0, Math.min(255, parseInt(hex.substr(2, 2), 16) + amount))
  const b = Math.max(0, Math.min(255, parseInt(hex.substr(4, 2), 16) + amount))
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`
}

// 从后端 API 加载配置（旧接口，保留兼容性）
export async function loadRemoteConfig() {
  try {
    // 如果没有配置 tenantId，使用默认配置
    if (!runtimeConfig.tenantId || runtimeConfig.tenantId === 'default-tenant-001') {
      console.log('[tenant] 使用默认租户配置')
      return runtimeConfig
    }
    
    console.log('[tenant] 从后端加载租户配置...')
    const response = await fetch(getApiUrl(`/api/super-admin/tenants/${runtimeConfig.tenantId}/settings`), {
      headers: {
        'X-Tenant-ID': runtimeConfig.tenantId,
        'X-Tenant-Key': runtimeConfig.tenantKey
      }
    })
    
    if (response.ok) {
      const data = await response.json()
      console.log('[tenant] 远程配置加载成功')
      
      // 更新运行时配置，保留构建时配置的 API 域名，避免租户站回落到当前域名 /api。
      runtimeConfig = {
        apiBase: envConfig.apiBase,
        tenantId: data.tenantId || runtimeConfig.tenantId,
        tenantKey: data.tenantKey || runtimeConfig.tenantKey,
        brand: {
          name: data.brandName || runtimeConfig.brand.name,
          logo: data.brandLogo || runtimeConfig.brand.logo,
          favicon: runtimeConfig.brand.favicon,
          primaryColor: data.primaryColor || runtimeConfig.brand.primaryColor,
          description: runtimeConfig.brand.description
        },
        features: runtimeConfig.features,
        enableDigitalHumanLibrary: data.enableDigitalHumanLibrary === true,
        seedanceCharacterLibraryName: String(data.seedanceCharacterLibraryName || 'Seedance').trim() || 'Seedance',
        rechargeLimits: runtimeConfig.rechargeLimits || normalizeRechargeLimits()
      }
      bumpTenantConfigVersion()
      
      // 保存到本地存储
      saveToStorage(runtimeConfig)
      
      // 应用主题色
      applyThemeColor(runtimeConfig.brand.primaryColor)
      
      return runtimeConfig
    } else {
      console.warn('[tenant] 远程配置加载失败，使用本地配置')
    }
  } catch (e) {
    console.error('[tenant] 加载远程配置失败:', e)
  }
  
  return runtimeConfig
}

// 初始化：环境变量的租户ID和密钥优先，其他配置从 localStorage 读取
// 重要：确保前端始终使用 .env 中配置的租户ID
try {
  // 同时读取 tenant_config 获取已保存的模型配置（品牌、模型等）
  const savedTenantConfig = loadFromStorage()
  
  // 环境变量中的租户ID和密钥始终优先
  // 这是多租户隔离的关键：每个租户前端必须使用自己的租户ID
  runtimeConfig = {
    apiBase: envConfig.apiBase,
    tenantId: envConfig.tenantId,  // 始终使用环境变量的租户ID
    tenantKey: envConfig.tenantKey,  // 始终使用环境变量的租户密钥
    brand: {
      name: savedTenantConfig?.brand?.name || envConfig.brand.name,
      logo: savedTenantConfig?.brand?.logo || envConfig.brand.logo,
      favicon: savedTenantConfig?.brand?.favicon || envConfig.brand.favicon,
      primaryColor: savedTenantConfig?.brand?.primaryColor || envConfig.brand.primaryColor,
      description: savedTenantConfig?.brand?.description || envConfig.brand.description
    },
    features: envConfig.features,
    // 模型配置从缓存读取，否则使用默认值
    modelNames: savedTenantConfig?.modelNames || envConfig.modelNames,
    modelEnabled: savedTenantConfig?.modelEnabled || envConfig.modelEnabled,
    modelDescriptions: savedTenantConfig?.modelDescriptions || envConfig.modelDescriptions,
    modelPricing: savedTenantConfig?.modelPricing || defaultConfig.modelPricing,
    image_models: savedTenantConfig?.image_models || [],
    video_models: savedTenantConfig?.video_models || [],
    audio_models: savedTenantConfig?.audio_models || [],
    video_model_groups: savedTenantConfig?.video_model_groups || [],
    audio_model_groups: savedTenantConfig?.audio_model_groups || [],
    modelEntitlements: savedTenantConfig?.modelEntitlements || { image: {}, video: {} },
    enableDigitalHumanLibrary: savedTenantConfig?.enableDigitalHumanLibrary === true,
    seedanceCharacterLibraryName: String(savedTenantConfig?.seedanceCharacterLibraryName || 'Seedance').trim() || 'Seedance',
    rechargeLimits: normalizeRechargeLimits(savedTenantConfig?.rechargeLimits)
  }
  
  console.log('[tenant] 初始化完成，租户ID:', envConfig.tenantId)
} catch (e) {
  console.error('[tenant] 配置加载失败:', e)
}

// 导出配置（动态引用）
export const config = new Proxy({}, {
  get(target, prop) {
    return runtimeConfig[prop]
  },
  set(target, prop, value) {
    runtimeConfig[prop] = value
    return true
  }
})

// 导出便捷方法
export const getApiBase = () => config.apiBase
export const getTenantId = () => config.tenantId
export const getTenantKey = () => config.tenantKey
export const getBrand = () => config.brand
export const getFeatures = () => config.features
export const getModelNames = () => config.modelNames || defaultConfig.modelNames
export const getModelEnabled = () => config.modelEnabled || defaultConfig.modelEnabled
export const getModelDescriptions = () => config.modelDescriptions || defaultConfig.modelDescriptions
export const getModelPricing = () => config.modelPricing || defaultConfig.modelPricing
export const getRechargeLimits = () => normalizeRechargeLimits(config.rechargeLimits)

// 获取租户计价货币单位与展示符号/单位词（CNY=¥/元，USD=$/美元）
export const getCurrencyUnit = () => config.currencyUnit === 'USD' ? 'USD' : 'CNY'
export const getCurrencySymbol = () => config.currencyUnit === 'USD' ? '$' : '¥'
export const getCurrencyUnitLabel = () => config.currencyUnit === 'USD' ? translateUi('uiMessages.mdcdd3b5c450b') : translateUi('uiMessages.m7f77f23af7b0')

// 获取 Sora 角色创建配置（积分消耗等）
export const getSoraCharacterConfig = () => config.soraCharacterConfig || { points_cost: 0 }

// 检查 Seedance 角色功能是否启用
export const isSeedanceFeaturesEnabled = () => config.enableSeedanceFeatures !== false

// 获取租户自定义的 Seedance 角色库名称前缀
export const getSeedanceCharacterLibraryName = () => {
  const name = String(config.seedanceCharacterLibraryName || '').trim()
  return name || 'Seedance'
}

// 检查 Sora 角色库是否启用
export const isSoraCharacterLibraryEnabled = () => config.enableSoraCharacterLibrary !== false

// 检查 Bytefor 角色库是否启用
export const isByteforCharacterLibraryEnabled = () => config.enableByteforCharacterLibrary === true

// 检查 HeyGen 数字人资产库是否启用
export const isDigitalHumanLibraryEnabled = () => config.enableDigitalHumanLibrary === true

// 检查画布底部 Logo 是否启用
export const isCanvasLogoEnabled = () => config.enableCanvasLogo !== false

// 检查注册页是否显示「你从哪里知道我们」来源选填项
export const isSignupSourceEnabled = () => config.signupSourceEnabled === true

// 检查邀请奖励是否在被邀请人首次付款后才发放
export const isInviteRewardAfterFirstPayment = () => config.inviteRewardAfterFirstPayment === true

// 获取模型显示名称（如果自定义了则返回自定义名称，否则返回默认名称）
export const getModelDisplayName = (modelKey, type = 'image') => {
  const modelNames = getModelNames()
  const customName = modelNames?.[type]?.[modelKey]
  return customName || null // 返回null表示使用默认名称
}

// 检查模型是否启用
export const isModelEnabled = (modelKey, type = 'image') => {
  const modelEnabled = getModelEnabled()
  return modelEnabled?.[type]?.[modelKey] ?? true // 默认启用
}

// 获取模型描述（如果有则返回描述，否则返回空字符串）
export const getModelDescription = (modelKey, type = 'image') => {
  const modelDescriptions = getModelDescriptions()
  return modelDescriptions?.[type]?.[modelKey] || ''
}

/**
 * 计算需要去重隐藏的 gptimage2 / gpt-image-2 渠道索引集合
 *
 * 去重规则：同一租户的 image_models 列表里，若存在多条已启用
 * （enabled !== false）的 gptimage2 / gpt-image-2 渠道（真正的 GR 渠道），
 * 只保留第一条，其余视为重复应隐藏；仅有一条时正常显示。
 *
 * @param {Array<Object>} imageModelsConfig 完整的 image_models 配置数组
 * @returns {Set<number>} 应被去重隐藏的条目索引集合
 */
export const getDuplicateGptImage2Indexes = (imageModelsConfig) => {
  const duplicateIndexes = new Set()
  let firstEnabledIndex = -1
  imageModelsConfig.forEach((modelConfig, index) => {
    if (modelConfig.apiType !== 'gptimage2' || modelConfig.actualModel !== 'gpt-image-2') return
    if (modelConfig.enabled === false) return
    if (firstEnabledIndex === -1) {
      firstEnabledIndex = index
    } else {
      duplicateIndexes.add(index)
    }
  })
  return duplicateIndexes
}

// 获取所有可用的图片模型列表（从配置中动态获取）
// mode: 可选参数，'t2i' = 文生图，'i2i' = 图生图，不传则返回所有
export const getAvailableImageModels = (mode = null) => {
  const modelNames = getModelNames()
  const modelEnabled = getModelEnabled()
  const modelDescriptions = getModelDescriptions()
  const modelPricing = getModelPricing()
  const imageModels = modelNames?.image || {}
  const enabledModels = modelEnabled?.image || {}
  const descriptions = modelDescriptions?.image || {}
  const pricing = modelPricing?.image || {}
  
  // 获取新格式的模型配置（包含 supportedModes 和 channels）
  const imageModelsConfig = config.image_models || []
  
  // 默认模型配置（当没有任何配置时使用）
  // 注意：description 应从租户管理后台(9000端口)配置，这里默认为空
  const defaultModels = [
    { value: 'nano-banana', label: 'Nano Banana', icon: '🍌', points: 1, get description() { return translateUi('uiMessages.m02d12cdb2b9e') }, hasResolutionPricing: false, pointsCost: 1, supportedModes: 'both' },
    { value: 'nano-banana-hd', label: 'Nano Banana HD', icon: '🍌', points: 3, get description() { return translateUi('uiMessages.mbe45b994ce7a') }, hasResolutionPricing: false, pointsCost: 3, supportedModes: 'both' },
    { value: 'nano-banana-2', label: 'Nano Banana 2', icon: '🍌', points: null, get description() { return translateUi('uiMessages.m6d78d4d85628') }, hasResolutionPricing: true, pointsCost: { '1k': 3, '2k': 4, '4k': 5 }, supportedModes: 'both' },
    { value: 'flux-pro', label: 'Flux Pro', icon: 'F', points: 5, get description() { return translateUi('uiMessages.m0ca1e3f20983') }, hasResolutionPricing: false, pointsCost: 5, supportedModes: 'both' },
    { value: 'flux-dev', label: 'Flux Dev', icon: 'F', points: 3, get description() { return translateUi('uiMessages.m54ba83779730') }, hasResolutionPricing: false, pointsCost: 3, supportedModes: 'both' },
    { value: 'flux-schnell', label: 'Flux Schnell', icon: 'F', points: 2, get description() { return translateUi('uiMessages.ma8b4be330ad3') }, hasResolutionPricing: false, pointsCost: 2, supportedModes: 'both' },
    { value: 'stable-diffusion-xl', label: 'Stable Diffusion XL', icon: 'S', points: 2, get description() { return translateUi('uiMessages.m49c0249de351') }, hasResolutionPricing: false, pointsCost: 2, supportedModes: 'both' }
  ]
  
  // 根据模式过滤默认模型
  const filterByMode = (models) => {
    if (!mode) return models
    const filtered = models.filter(m => isImageModeSupported(m, mode))
    if (filtered.length > 0 || models.length === 0) return filtered
    return models.map(m => ({ ...m, modeFallback: true }))
  }
  
  // 优先使用 image_models 数组的顺序（保持后端配置的排序）
  if (imageModelsConfig && Array.isArray(imageModelsConfig) && imageModelsConfig.length > 0) {
    const models = []

    // 预计算重复的 gptimage2 / gpt-image-2 渠道索引（多条已启用渠道仅保留第一条，其余去重隐藏）
    const duplicateGptImage2Indexes = getDuplicateGptImage2Indexes(imageModelsConfig)

    for (const [index, modelConfig] of imageModelsConfig.entries()) {
      const key = modelConfig.name
      if (!key) continue

      // 跳过禁用的模型
      if (modelConfig.enabled === false || enabledModels[key] === false) continue
      // 多条 gptimage2 / gpt-image-2 渠道仅保留第一条，其余去重隐藏
      if (duplicateGptImage2Indexes.has(index)) continue
      if ((modelConfig.apiType === 'openai' || !modelConfig.apiType) && modelConfig.actualModel === 'gpt-image-2' && key !== 'gpt-image-2') continue
      
      const modelPricingConfig = pricing[key] || {}
      const supportedModes = normalizeImageSupportedModes(modelConfig.supportedModes).label
      
      models.push({
        value: key,
        label: modelConfig.displayName || imageModels[key] || key,
        icon: resolveModelIcon(modelConfig.icon, modelConfig.displayName || imageModels[key] || key, key),
        description: modelConfig.description || descriptions[key] || '',
        // 积分配置
        hasResolutionPricing: modelConfig.hasResolutionPricing || modelPricingConfig.hasResolutionPricing || false,
        pointsCost: modelConfig.pointsCost || modelPricingConfig.pointsCost || 1,
        referenceImagePointsCost: modelConfig.referenceImagePointsCost,
        seedream55: modelConfig.seedream55,
        resolutionEnabled: modelConfig.resolutionEnabled || modelPricingConfig.resolutionEnabled,
        aspectRatios: modelConfig.aspectRatios,
        qualityOptions: modelConfig.qualityOptions || modelConfig.qualities,
        qualities: modelConfig.qualities,
        supportedModes,
        // API 类型（用于判断是否是 MJ 模型）
        apiType: modelConfig.apiType || null,
        actualModel: modelConfig.actualModel || null,
        pixmaxModel: modelConfig.pixmaxModel || null,
        defaultQuality: modelConfig.defaultQuality || undefined,
        ...getModelPackageGateFields(modelConfig)
      })
    }
    
    if (models.length > 0) {
      const filteredModels = applyModelEntitlements(filterByMode(models), 'image')
      console.log('[tenant] 图片模型列表已按后端配置排序:', filteredModels.map(m => m.value))
      return filteredModels
    }
  }
  
  // 降级：如果配置为空，返回默认模型
  if (Object.keys(imageModels).length === 0) {
    return applyModelEntitlements(filterByMode(defaultModels), 'image')
  }
  
  // 从旧格式配置中构建模型列表（不保证顺序）
  const models = []
  for (const [key, name] of Object.entries(imageModels)) {
    // 只添加启用的模型
    if (enabledModels[key] !== false) {
      const modelPricingConfig = pricing[key] || {}
      // 查找新格式配置中的 supportedModes
      const modelFullConfig = imageModelsConfig.find(m => m.name === key || m.id === key)
      const supportedModes = normalizeImageSupportedModes(modelFullConfig?.supportedModes).label
      
      models.push({
        value: key,
        label: name || key,
        icon: resolveModelIcon(modelFullConfig?.icon, name || key, key),
        description: descriptions[key] || '',
        // 积分配置
        hasResolutionPricing: modelPricingConfig.hasResolutionPricing || false,
        pointsCost: modelPricingConfig.pointsCost || 1,
        resolutionEnabled: modelPricingConfig.resolutionEnabled,
        aspectRatios: modelFullConfig?.aspectRatios,
        qualityOptions: modelFullConfig?.qualityOptions || modelFullConfig?.qualities,
        qualities: modelFullConfig?.qualities,
        defaultQuality: modelFullConfig?.defaultQuality || undefined,
        supportedModes,
        ...getModelPackageGateFields(modelFullConfig || {})
      })
    }
  }
  
  return applyModelEntitlements(models.length > 0 ? filterByMode(models) : filterByMode(defaultModels), 'image')
}

// 获取所有可用的视频模型列表（从配置中动态获取）
// @param {Object} options - 配置选项
// @param {boolean} options.disableVeoMerge - 是否禁用 VEO 模型整合（新手模式需要禁用）
export const getAvailableVideoModels = (options = {}) => {
  const { disableVeoMerge = false } = options
  const modelNames = getModelNames()
  const modelEnabled = getModelEnabled()
  const modelDescriptions = getModelDescriptions()
  const modelPricing = getModelPricing()
  const videoModels = modelNames?.video || {}
  const enabledModels = modelEnabled?.video || {}
  const descriptions = modelDescriptions?.video || {}
  const pricing = modelPricing?.video || {}
  
  // 获取新格式的模型配置（包含 durations、supportedModes 等完整配置）
  const videoModelsConfig = config.video_models || []
  
  // 默认模型配置（包含积分配置和描述）- 图标使用首字母/首字，黑白灰风格
  // 新版 Sora2 整合模型：前端只显示 sora2/sora2-pro，后端自动调度渠道
  const defaultModelConfig = {
    // ==================== 新版 Sora2 整合模型 ====================
    'sora2': { 
      label: 'Sora 2', 
      // 图标使用首字母，样式在组件中定义为黑白灰
      icon: 'S', 
      get description() { return translateUi('uiMessages.m99ac06b53a95') },
      hasDurationPricing: true, 
      pointsCost: { '10': 20, '15': 30 },
      // 支持的时长选项
      durations: ['10', '15'],
      // 支持的方向选项
      aspectRatios: [
        { value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } },
        { value: '9:16', get label() { return translateUi('uiMessages.m1f7a6c75ad56') } }
      ],
      // 支持的模式：t2v=文生视频, i2v=图生视频
      supportedModes: { t2v: true, i2v: true, a2v: false }
    },
    'sora2-pro': { 
      label: 'Sora 2 Pro', 
      icon: 'S', 
      get description() { return translateUi('uiMessages.md8668269bff3') },
      hasDurationPricing: true, 
      pointsCost: { '10': 300, '15': 450, '25': 750 },
      // Pro 支持 25s
      durations: ['10', '15', '25'],
      aspectRatios: [
        { value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } },
        { value: '9:16', get label() { return translateUi('uiMessages.m1f7a6c75ad56') } }
      ],
      supportedModes: { t2v: true, i2v: true, a2v: false }
    },
    // ==================== 旧版 Sora 模型（保持兼容）====================
    'sora-2': { 
      get label() { return translateUi('uiMessages.m14bde3fbcdda') },
      icon: 'S', 
      get description() { return translateUi('uiMessages.md00d411f9ea5') },
      hasDurationPricing: true, 
      pointsCost: { '10': 20, '15': 30 },
      durations: ['10', '15'],
      aspectRatios: [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }],
      supportedModes: { t2v: true, i2v: true, a2v: false }
    },
    'sora-2-pro': { 
      get label() { return translateUi('uiMessages.me6de05bdb3ad') },
      icon: 'S', 
      get description() { return translateUi('uiMessages.ma50e24e0a7b3') },
      hasDurationPricing: true, 
      pointsCost: { '10': 300, '15': 450, '25': 750 },
      durations: ['10', '15', '25'],
      aspectRatios: [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }],
      supportedModes: { t2v: true, i2v: true, a2v: false }
    },
    // ==================== VEO3 系列（整合入口）====================
    'veo3': { 
      label: 'VEO 3.1', 
      icon: 'V', 
      get description() { return translateUi('uiMessages.m893cf54667d5') },
      hasDurationPricing: false, 
      pointsCost: 100,
      supportedModes: { t2v: true, i2v: true, a2v: false },
      vendor: 'Google',
      isVeoModel: true,
      // VEO 模式选项
      veoModes: [
        { value: 'fast', get label() { return translateUi('uiMessages.me73a6863512c') }, get description() { return translateUi('uiMessages.m893819bb34b0') }, actualModel: 'veo3.1-fast', maxImages: 2, pointsCost: 80 },
        { value: 'standard', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, get description() { return translateUi('uiMessages.md5aea2920992') }, actualModel: 'veo3.1', maxImages: 2, pointsCost: 100 },
        { value: 'components', get label() { return translateUi('uiMessages.m0d99795be0dd') }, get description() { return translateUi('uiMessages.mfe8ba45f9518') }, actualModel: 'veo3.1-components', maxImages: 3, pointsCost: 120 },
        { value: 'pro', get label() { return translateUi('uiMessages.me57de3ba874e') }, get description() { return translateUi('uiMessages.m80a084036462') }, actualModel: 'veo3.1-pro', maxImages: 2, pointsCost: 150 }
      ],
      // VEO 清晰度选项
      veoResolutions: [
        { value: '1080p', label: '1080P', extraCost: 0 },
        { value: '4k', label: '4K', extraCost: 1 }
      ],
      defaultVeoMode: 'standard',
      defaultVeoResolution: '1080p'
    },
    // 保留独立模型配置用于后端兼容
    'veo3.1-fast': { label: 'VEO 3.1 Fast', icon: 'V', get description() { return translateUi('uiMessages.mef7b5d56c79f') }, hasDurationPricing: false, pointsCost: 80, supportedModes: { t2v: true, i2v: true, a2v: false }, hidden: true },
    'veo3.1-components': { get label() { return translateUi('uiMessages.m09171ccc564a') }, icon: 'V', get description() { return translateUi('uiMessages.m4d861c907c8e') }, hasDurationPricing: false, pointsCost: 120, supportedModes: { t2v: true, i2v: true, a2v: false }, hidden: true },
    'veo3.1': { get label() { return translateUi('uiMessages.md16c42eba9bb') }, icon: 'V', get description() { return translateUi('uiMessages.ma976232f932d') }, hasDurationPricing: false, pointsCost: 100, supportedModes: { t2v: true, i2v: true, a2v: false }, hidden: true },
    'veo3.1-pro': { label: 'VEO 3.1 Pro', icon: 'V', get description() { return translateUi('uiMessages.m5585cfdb37fd') }, hasDurationPricing: false, pointsCost: 150, supportedModes: { t2v: true, i2v: true, a2v: false }, hidden: true },
    // ==================== Kling（可灵）图生视频模型 ====================
    'kling-v2-6-pro': { 
      get label() { return translateUi('uiMessages.mbc6c4e2f8c5d') },
      icon: 'K', 
      get description() { return translateUi('uiMessages.mdc5cebb7ca7f') },
      hasDurationPricing: true, 
      pointsCost: { '5': 24, '10': 48 }, 
      durations: ['5', '10'],
      isImageToVideo: true,
      supportedModes: { t2v: false, i2v: true, a2v: false }
    },
    // ==================== Kling O1 文/图生视频（画布支持首尾帧/多图参考/视频编辑三模式切换） ====================
    'kling-video-o1-pro': { 
      get label() { return translateUi('uiMessages.ma7dadf4c412e') },
      icon: 'K', 
      get description() { return translateUi('uiMessages.m92cb83302b3c') },
      hasDurationPricing: true, 
      pointsCost: { '5': 60, '10': 120 }, 
      durations: ['5', '10'],
      aspectRatios: [
        { value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } },
        { value: '9:16', get label() { return translateUi('uiMessages.m1f7a6c75ad56') } },
        { value: '1:1', get label() { return translateUi('uiMessages.m2c2c18d9f020') } }
      ],
      isImageToVideo: false,
      isKlingOmni: true,
      maxRefImages: 7,
      supportedModes: { t2v: true, i2v: true, a2v: false }
    },
    // ==================== Kling O1 视频编辑（画布默认视频编辑子模式） ====================
    'kling-video-o1-edit-pro': { 
      get label() { return translateUi('uiMessages.mdfd531de4b02') },
      icon: 'K', 
      get description() { return translateUi('uiMessages.m590148b825a4') },
      hasDurationPricing: true, 
      pointsCost: { '5': 60, '10': 120, '15': 180 }, 
      durations: ['5', '10'],
      aspectRatios: [
        { value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } },
        { value: '9:16', get label() { return translateUi('uiMessages.m1f7a6c75ad56') } },
        { value: '1:1', get label() { return translateUi('uiMessages.m2c2c18d9f020') } }
      ],
      isImageToVideo: false,
      isKlingOmni: true,
      isKlingOmniEdit: true,
      maxRefImages: 4,
      supportedModes: { t2v: true, i2v: true, a2v: false }
    }
  }
  
  // 转换为数组格式的默认模型列表（过滤掉 hidden 为 true 的模型）
  const defaultModels = Object.entries(defaultModelConfig)
    .filter(([key, config]) => !config.hidden)
    .map(([key, config]) => ({
      value: key,
      ...config
    }))
  
  // 优先使用 video_models 数组的顺序（保持后端配置的排序）
  // 如果有新格式配置数组，按照数组顺序构建模型列表
  if (videoModelsConfig && Array.isArray(videoModelsConfig) && videoModelsConfig.length > 0) {
    const models = []
    
    // 预检测：配置中是否存在 VEO 模型（不论启用状态），用于判断全部禁用时不显示默认 VEO 入口
    const hasVeoInConfig = videoModelsConfig.some(m => {
      const n = (m.name || '').toLowerCase()
      const d = (m.displayName || '').toLowerCase()
      const isVeo = isVectorEngineVeoModel(m)
      return isVeo && !n.includes('4k') && !d.includes('4k')
    })
    
    // 🔧 VEO 模型整合逻辑：收集所有 VEO 子模型，用于生成模式选项
    // 🆕 区分普通 VEO 和 VEO 4K 组
    const veoSubModels = []      // 普通 VEO 模型（不含 4k）
    const veo4kSubModels = []    // VEO 4K 组（名字包含 4k）
    
    // 🆕 Kling O1 整合逻辑：收集所有 kling-omni / kling-omni-edit 子模型
    const klingO1SubModels = []

    for (const modelConfig of videoModelsConfig) {
      const key = modelConfig.name
      if (!key) continue
      if (modelConfig.enabled === false || enabledModels[key] === false) continue
      
      // 检测 VEO 模型（通过 apiType 或模型名称）
      const keyLower = key.toLowerCase()
      const displayLower = (modelConfig.displayName || '').toLowerCase()
      const isVeoSubModel = isVectorEngineVeoModel(modelConfig)
      
      if (isVeoSubModel) {
        if (key.toLowerCase().includes('4k') || (modelConfig.displayName || '').toLowerCase().includes('4k')) {
          veo4kSubModels.push(modelConfig)
        } else {
          veoSubModels.push(modelConfig)
        }
      }
      
      // 检测 Kling O1 模型（通过 apiType）
      if (modelConfig.apiType === 'kling-omni' || modelConfig.apiType === 'kling-omni-edit') {
        klingO1SubModels.push(modelConfig)
      }
    }
    
    // VEO 模型处理：如果租户后台配置了子模型则整合，否则使用默认配置
    // 默认 VEO 模式配置（当租户后台未配置时使用）
    // 注意：普通 VEO 模型只支持 1080p，4K 选项已单独作为 VEO 4K 组
    const defaultVeoModes = [
      { value: 'fast', get label() { return translateUi('uiMessages.me73a6863512c') }, get description() { return translateUi('uiMessages.m893819bb34b0') }, actualModel: 'veo3.1-fast', maxImages: 2, pointsCost: 80, supportedResolutions: ['1080p'] },
      { value: 'standard', get label() { return translateUi('uiMessages.ma44f24ac18b3') }, get description() { return translateUi('uiMessages.md5aea2920992') }, actualModel: 'veo3.1', maxImages: 2, pointsCost: 100, supportedResolutions: ['1080p'] },
      { value: 'components', get label() { return translateUi('uiMessages.m0d99795be0dd') }, get description() { return translateUi('uiMessages.mfe8ba45f9518') }, actualModel: 'veo3.1-components', maxImages: 3, pointsCost: 120, supportedResolutions: ['1080p'] },
      { value: 'pro', get label() { return translateUi('uiMessages.me57de3ba874e') }, get description() { return translateUi('uiMessages.m80a084036462') }, actualModel: 'veo3.1-pro', maxImages: 2, pointsCost: 150, supportedResolutions: ['1080p'] }
    ]
    
    let finalVeoModes = defaultVeoModes
    let veoPointsCost = 100
    let veoAspectRatios = [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }]
    
    // 🔧 记录第一个 VEO 子模型在原始配置中的位置，用于排序
    let veoInsertIndex = -1
    for (let i = 0; i < videoModelsConfig.length; i++) {
      const m = videoModelsConfig[i]
      if (m.enabled === false) continue
      const mNameLower = (m.name || '').toLowerCase()
      const mDisplayLower = (m.displayName || '').toLowerCase()
      const isVeo = isVectorEngineVeoModel(m)
      if (isVeo) {
        veoInsertIndex = i
        break
      }
    }
    
    // 如果有 VEO 子模型配置，使用配置的模型覆盖默认
    if (veoSubModels.length > 0) {
      // 动态生成 VEO 模式选项
      const veoModes = veoSubModels.map(m => {
        const name = m.name || ''
        const displayName = m.displayName || m.name || ''
        const pointsCost = typeof m.pointsCost === 'number' ? m.pointsCost : 100
        
        // 根据名称推断模式类型和支持的清晰度
        // 注意：普通 VEO 模型只支持 1080p，4K 选项已单独作为 VEO 4K 组
        let modeValue = 'standard'
        let modeLabel = displayName
        let maxImages = 2
        let supportedResolutions = ['1080p']  // 普通 VEO 只支持 1080p
        
        if (name.includes('fast') || displayName.includes('fast')) {
          modeValue = 'fast'
          modeLabel = 'fast首尾帧'
        } else if (name.includes('components') || displayName.includes('多图') || displayName.includes('参考')) {
          modeValue = 'components'
          modeLabel = '多图参考'
          maxImages = 3
        } else if (name.includes('pro') || displayName.includes('pro') || displayName.includes('Pro')) {
          modeValue = 'pro'
          modeLabel = 'Pro首尾帧'
        } else {
          modeValue = 'standard'
          modeLabel = '首尾帧'
        }
        
        return {
          value: modeValue,
          label: modeLabel,
          description: m.description || '',
          actualModel: name,
          maxImages,
          pointsCost,
          supportedResolutions
        }
      })
      
      // 按模式类型排序：fast -> standard -> components -> pro
      const modeOrder = { fast: 0, standard: 1, components: 2, pro: 3 }
      veoModes.sort((a, b) => (modeOrder[a.value] ?? 99) - (modeOrder[b.value] ?? 99))
      
      // 去重（如果有多个同类型模式，保留第一个）
      const uniqueVeoModes = []
      const seenModes = new Set()
      for (const mode of veoModes) {
        if (!seenModes.has(mode.value)) {
          seenModes.add(mode.value)
          uniqueVeoModes.push(mode)
        }
      }
      
      finalVeoModes = uniqueVeoModes
      veoPointsCost = uniqueVeoModes[0]?.pointsCost || 100
      veoAspectRatios = veoSubModels[0].aspectRatios || veoAspectRatios
      
      console.log('[tenant] VEO 模型已整合（从租户配置），子模型数量:', veoSubModels.length, '模式:', uniqueVeoModes.map(m => m.label))
    } else {
      console.log('[tenant] VEO 模型使用默认配置（租户未配置子模型）')
    }
    
    // 构建 VEO 整合入口（普通 VEO，不含 4K）
    // 注意：4K 选项已移至单独的 VEO 4K 组
    const veoEntry = {
      value: 'veo3',
      label: 'VEO 3.1',
      icon: 'V',
      get description() { return translateUi('uiMessages.mb29e2067cf91') },
      hasDurationPricing: false,
      pointsCost: veoPointsCost,
      durations: [],
      aspectRatios: veoAspectRatios,
      supportedModes: { t2v: true, i2v: true, a2v: false },
      apiType: 'vectorengine',
      isVeoModel: true,
      veoModes: finalVeoModes,
      veoResolutions: [
        { value: '1080p', label: '1080P', extraCost: 0 }
      ],
      displayResolutions: veoSubModels[0]?.displayResolutions,
      resolutionPricing: veoSubModels[0]?.resolutionPricing,
      defaultVeoMode: finalVeoModes[0]?.value || 'standard',
      defaultVeoResolution: '1080p',
      vendor: veoSubModels[0]?.vendor || 'Google',
      vendorLogo: veoSubModels[0]?.vendorLogo || ''
    }
    
    // 🆕 构建 VEO 4K 组整合入口
    let veo4kEntry = null
    if (veo4kSubModels.length > 0) {
      // 从 4K 子模型生成模式选项
      const veo4kModes = veo4kSubModels.map(m => {
        const name = m.name || ''
        const nameLower = name.toLowerCase()
        const displayName = m.displayName || m.name || ''
        const displayLower = displayName.toLowerCase()
        const pointsCost = typeof m.pointsCost === 'number' ? m.pointsCost : 8
        
        // 根据名称推断模式类型
        let modeValue = 'standard'
        let modeLabel = translateUi('uiMessages.ma44f24ac18b3')
        let maxImages = 2
        
        // 🆕 先检测 fast-components 组合（fast多图参考）
        const isFast = nameLower.includes('fast') || displayLower.includes('fast')
        const isComponents = nameLower.includes('components') || displayName.includes('多图') || displayName.includes('参考')
        const isPro = nameLower.includes('pro')
        
        if (isFast && isComponents) {
          // fast多图参考
          modeValue = 'fast-components'
          modeLabel = 'fast多图参考'
          maxImages = 3
        } else if (isFast) {
          // fast首尾帧
          modeValue = 'fast'
          modeLabel = 'fast首尾帧'
          maxImages = 2
        } else if (isComponents) {
          modeValue = 'components'
          modeLabel = '多图参考'
          maxImages = 3
        } else if (isPro) {
          modeValue = 'pro'
          modeLabel = 'Pro首尾帧'
        } else {
          modeValue = 'standard'
          modeLabel = '首尾帧'
        }
        
        return {
          value: modeValue,
          label: modeLabel,
          description: m.description || '',
          actualModel: name,
          maxImages,
          pointsCost,
          supportedResolutions: ['4k']  // 4K 组只有 4K 清晰度
        }
      })
      
      // 按模式类型排序：fast -> fast-components -> standard -> components -> pro
      const modeOrder = { fast: 0, 'fast-components': 1, standard: 2, components: 3, pro: 4 }
      veo4kModes.sort((a, b) => (modeOrder[a.value] ?? 99) - (modeOrder[b.value] ?? 99))
      
      // 去重
      const uniqueVeo4kModes = []
      const seenModes4k = new Set()
      for (const mode of veo4kModes) {
        if (!seenModes4k.has(mode.value)) {
          seenModes4k.add(mode.value)
          uniqueVeo4kModes.push(mode)
        }
      }
      
      const veo4kPointsCost = uniqueVeo4kModes[0]?.pointsCost || 8
      const veo4kAspectRatios = veo4kSubModels[0].aspectRatios || [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }]
      
      veo4kEntry = {
        value: 'veo4k',
        label: 'VEO 4K',
        icon: 'V',
        get description() { return translateUi('uiMessages.me5ce5c0134bf') },
        hasDurationPricing: false,
        pointsCost: veo4kPointsCost,
        durations: [],
        aspectRatios: veo4kAspectRatios,
        supportedModes: { t2v: true, i2v: true, a2v: false },
        apiType: 'vectorengine',
        isVeoModel: true,
        isVeo4k: true,
        veoModes: uniqueVeo4kModes,
        veoResolutions: [
          { value: '4k', label: '4K', extraCost: 0 }
      ],
      displayResolutions: veo4kSubModels[0]?.displayResolutions,
      resolutionPricing: veo4kSubModels[0]?.resolutionPricing,
      defaultVeoMode: uniqueVeo4kModes[0]?.value || 'standard',
        defaultVeoResolution: '4k',
        vendor: veo4kSubModels[0]?.vendor || 'Google',
        vendorLogo: veo4kSubModels[0]?.vendorLogo || ''
      }
      
      console.log('[tenant] VEO 4K 组已整合，子模型数量:', veo4kSubModels.length, '模式:', uniqueVeo4kModes.map(m => m.label))
    }
    
    // 🆕 Kling O1 整合入口构建
    let klingO1Entry = null
    if (klingO1SubModels.length > 0) {
      // 从子模型生成模式选项
      const klingO1Modes = []
      
      // 取基础模型信息（用于所有模式的 actualModel 和 pointsCost 兜底）
      // 优先用 kling-omni 类型，其次用任意 O1 子模型
      const omniModel = klingO1SubModels.find(m => m.apiType === 'kling-omni') || klingO1SubModels[0]
      const editModel = klingO1SubModels.find(m => m.apiType === 'kling-omni-edit') || omniModel
      const baseActualModel = omniModel.name
      const basePointsCost = omniModel.pointsCost || { '5': 60, '10': 120 }
      
      // 文生视频模式（不需要图片/视频输入）
      klingO1Modes.push({
        value: 'text2video',
        get label() { return translateUi('canvas.textNode.textToVideo') },
        get description() { return translateUi('uiMessages.m4d1ceb16d7f7') },
        subMode: null,
        actualModel: baseActualModel,
        maxImages: 0,
        needsVideo: false,
        pointsCost: basePointsCost
      })
      
      // 首尾帧模式（所有 O1 子模型都支持，走同一个 omni-video 端点）
      klingO1Modes.push({
        value: 'first_last_frame',
        get label() { return translateUi('uiMessages.ma44f24ac18b3') },
        get description() { return translateUi('uiMessages.m93e2f72e7e4f') },
        subMode: 'first_last_frame',
        actualModel: baseActualModel,
        maxImages: 2,
        needsVideo: false,
        pointsCost: basePointsCost
      })
      
      // 多图参考模式
      klingO1Modes.push({
        value: 'multi_ref',
        get label() { return translateUi('uiMessages.m0d99795be0dd') },
        get description() { return translateUi('uiMessages.m40b34c8a972e') },
        subMode: 'multi_ref',
        actualModel: baseActualModel,
        maxImages: 7,
        needsVideo: false,
        pointsCost: basePointsCost
      })
      
      // 视频编辑模式
      klingO1Modes.push({
        value: 'video_edit',
        get label() { return translateUi('canvas.nodeConfig.videoEdit.label') },
        get description() { return translateUi('uiMessages.mdee131324f11') },
        subMode: 'video_edit',
        actualModel: editModel.name,
        maxImages: 4,
        needsVideo: true,
        pointsCost: editModel.pointsCost || basePointsCost
      })
      
      klingO1Entry = {
        value: 'klingO1',
        label: 'Kling O1',
        icon: 'K',
        get description() { return translateUi('uiMessages.mc8bf51cf017e') },
        hasDurationPricing: true,
        pointsCost: basePointsCost,
        durations: ['5', '10'],
        aspectRatios: omniModel.aspectRatios || [
          { value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } },
          { value: '9:16', get label() { return translateUi('uiMessages.m1f7a6c75ad56') } },
          { value: '1:1', get label() { return translateUi('uiMessages.m2c2c18d9f020') } }
        ],
        supportedModes: { t2v: true, i2v: true, a2v: false },
        apiType: omniModel.apiType,
        isKlingO1Model: true,
        isKlingOmni: true,
        klingO1Modes,
        defaultKlingO1Mode: omniModel.defaultKlingO1Mode || omniModel.defaultVideoSubMode || omniModel.seedanceConfig?.defaultMode || 'text2video',
        maxRefImages: 7,
        vendor: omniModel.vendor || 'Kling',
        vendorLogo: omniModel.vendorLogo || ''
      }
      
      console.log('[tenant] Kling O1 模型已整合，子模型数量:', klingO1SubModels.length, '模式:', klingO1Modes.map(m => m.label))
    }

    // 🔧 按原始配置顺序处理所有模型，在 VEO/KlingO1 位置插入整合入口
    // 遍历原始配置，保持顺序
    let veoInserted = false
    let veo4kInserted = false
    let klingO1Inserted = false
    
    for (let i = 0; i < videoModelsConfig.length; i++) {
      const modelConfig = videoModelsConfig[i]
      const key = modelConfig.name
      if (!key) continue
      
      // 跳过禁用的模型
      if (modelConfig.enabled === false || enabledModels[key] === false) continue

      // 后台配置的模型独立展示，仅聚合当前模型自身渠道的生成能力。
      if (String(modelConfig.apiType || '').startsWith('atlascloud-video')) {
        const atlasChannels = Array.isArray(modelConfig.channels) && modelConfig.channels.length > 0
          ? modelConfig.channels
          : [{ id: key, ...modelConfig }]
        // 渠道用 t2v/i2v 标注能力（未标注视为全支持，与后端 selectAvailableVideoChannels 一致）；
        // i2v 渠道同时点亮首帧与多模态参考（后端把这两种模式都路由到 i2v 渠道）。
        const channelSupports = (channel, modes) => {
          const sm = channel.supportedModes
          if (!sm) return true
          if (Array.isArray(sm)) return modes.some(mode => sm.includes(mode))
          return modes.some(mode => sm[mode] === true)
        }
        const supportedModes = { text2video: false, image2video_first: false, multimodal_ref: false }
        for (const channel of atlasChannels) {
          if (channelSupports(channel, ['t2v', 'text2video'])) supportedModes.text2video = true
          if (channelSupports(channel, ['i2v', 'image2video_first', 'image2video_first_last', 'multimodal_ref', 'r2v'])) {
            supportedModes.image2video_first = true
            supportedModes.multimodal_ref = true
          }
        }
        // 入口顶层能力必须聚合渠道的 t2v/i2v：画布在图生（i2v）状态下按顶层
        // supportedModes 过滤模型，沿用子模型原配置会把入口整个滤掉。
        let entryModes = [
          ...(supportedModes.text2video ? ['t2v'] : []),
          ...((supportedModes.image2video_first || supportedModes.multimodal_ref) ? ['i2v'] : [])
        ]
        if (entryModes.length === 0) entryModes = ['t2v', 'i2v']
        models.push({ ...modelConfig, value: key, label: modelConfig.displayName || videoModels[key] || key, channels: atlasChannels, supportedModes: entryModes, minimaxConfig: { ...(modelConfig.minimaxConfig || {}), supportedModes } })
        continue
      }
      
      // 检测是否是 VEO 子模型
      // 🔧 支持多种命名格式：veo3, veo_3, veo3.1, veo_3_1 等
      const keyLower2 = key.toLowerCase()
      const displayLower2 = (modelConfig.displayName || '').toLowerCase()
      const isVeoSubModel = isVectorEngineVeoModel(modelConfig)
      
      // 🆕 检测是否是 VEO 4K 子模型
      const isVeo4kSubModel = isVeoSubModel && (
        key.toLowerCase().includes('4k') || 
        (modelConfig.displayName || '').toLowerCase().includes('4k')
      )
      
      // 🔧 VEO 整合逻辑（仅在未禁用时执行）
      if (!disableVeoMerge) {
        // 🆕 遇到第一个 VEO 4K 子模型时，插入 VEO 4K 整合入口
        if (isVeo4kSubModel && !veo4kInserted && veo4kEntry) {
          models.push(veo4kEntry)
          veo4kInserted = true
          continue  // 跳过 VEO 4K 子模型，不单独显示
        }

        // 跳过其他 VEO 4K 子模型
        if (isVeo4kSubModel) continue

        // 🔧 遇到第一个普通 VEO 子模型时，插入 VEO 整合入口
        if (isVeoSubModel && !veoInserted && veoSubModels.length > 0) {
          models.push(veoEntry)
          veoInserted = true
          continue  // 跳过 VEO 子模型，不单独显示
        }

        // 跳过其他普通 VEO 子模型
        if (isVeoSubModel) continue
      } else if (isVeoSubModel) {
        // 🆕 禁用整合时，将每个 VEO 子模型作为独立条目添加
        const subDisplayLabel = modelConfig.displayName || key
        models.push({
          value: key,
          label: subDisplayLabel,
          icon: modelConfig.icon || 'V',
          description: modelConfig.description || '',
          hasDurationPricing: false,
          pointsCost: typeof modelConfig.pointsCost === 'number' ? modelConfig.pointsCost : 100,
          durations: [],
          aspectRatios: modelConfig.aspectRatios || [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }],
          supportedModes: { t2v: true, i2v: true, a2v: false },
          apiType: 'vectorengine',
          vectorengineConfig: modelConfig.vectorengineConfig,
          resolutionOptions: getVideoResolutionOptions(modelConfig),
          displayResolutions: modelConfig.displayResolutions,
          resolutionPricing: modelConfig.resolutionPricing,
          actualModel: modelConfig.actualModel || modelConfig.seedanceOpenConfig?.model || modelConfig.seedanceConfig?.model || key,
          isVeoModel: false,
          vendor: modelConfig.vendor || '',
          vendorLogo: modelConfig.vendorLogo || '',
          ...getModelPackageGateFields(modelConfig)
        })
        continue
      }
      // 🆕 禁用整合时，VEO 子模型已在上面单独处理
      
      // 🆕 Kling O1 整合逻辑：遇到第一个 kling-omni 子模型时插入整合入口，跳过所有子模型
      const isKlingO1SubModel = modelConfig.apiType === 'kling-omni' || modelConfig.apiType === 'kling-omni-edit'
      if (isKlingO1SubModel && klingO1Entry) {
        if (!klingO1Inserted) {
          models.push(klingO1Entry)
          klingO1Inserted = true
        }
        continue  // 跳过 Kling O1 子模型，不单独显示
      }
      
      const modelPricingConfig = pricing[key] || {}
      const defaultConfig = defaultModelConfig[key] || {}
      
      // 计算时长选项（优先级：新格式配置 durations > 默认配置）
      // 🔧 修复：不再从 pointsCost 提取时长，始终以 durations 配置为准
      const hasDurPricing = modelConfig.hasDurationPricing ?? modelPricingConfig.hasDurationPricing ?? defaultConfig.hasDurationPricing ?? false
      const pCost = filterByteforPointsCost(modelConfig, modelConfig.pointsCost || modelPricingConfig.pointsCost || defaultConfig.pointsCost || 1)
      
      // 优先使用后端配置的 durations，然后是默认配置
      let modelDurations = ['10', '15'] // 最终兜底
      if (Array.isArray(modelConfig.durations)) {
        // 显式空数组表示该模型不提供时长选择，不回退到默认时长。
        modelDurations = modelConfig.durations.map(d => String(d))
      } else if (modelConfig.apiType === 'kling-3-turbo' || modelConfig.apiType === 'kling-v3-omni') {
        modelDurations = [...klingOfficialDurations]
      } else if (Array.isArray(defaultConfig.durations) && defaultConfig.durations.length > 0) {
        // 使用默认配置的 durations
        modelDurations = defaultConfig.durations.map(d => String(d))
      }
      modelDurations = filterByteforDurations(modelConfig, modelDurations)
      // 注意：不再从 pointsCost 提取时长，因为 pointsCost 可能包含历史遗留的计费键
      
      // 获取新格式配置中的 aspectRatios 和 supportedModes
      // 兼容两种格式：字符串数组或对象数组
      let aspectRatios = modelConfig.aspectRatios || defaultConfig.aspectRatios || [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }]
      if (Array.isArray(aspectRatios) && aspectRatios.length > 0) {
        aspectRatios = aspectRatios.map(ar => {
          if (typeof ar === 'string') {
            // 字符串转对象格式
            const labelMap = {
              '16:9': '横屏 (16:9)',
              '9:16': '竖屏 (9:16)',
              '1:1': '方形 (1:1)',
              '4:3': '4:3',
              '3:4': '3:4'
            }
            return { value: ar, label: labelMap[ar] || ar }
          }
          return ar
        })
      }
      const supportedModes = modelConfig.supportedModes || defaultConfig.supportedModes || { t2v: true, i2v: true, a2v: false }
      
      // 计算显示名称
      const displayLabel = modelConfig.displayName || videoModels[key] || defaultConfig.label || key
      
      // 跳过隐藏的模型（如 VEO 子模型）
      // 🔧 当禁用 VEO 整合时，不跳过 VEO 子模型
      if (defaultConfig.hidden && !disableVeoMerge) continue
      
      models.push({
        value: key,
        // 优先使用租户配置的名称,否则使用默认名称
        label: displayLabel,
        // 图标使用首字母/首字（黑白灰风格）
        icon: defaultConfig.icon || getModelIconChar(displayLabel),
        // 只使用租户配置的描述，为空时不显示
        description: modelConfig.description || descriptions[key] || '',
        // 积分配置
        hasDurationPricing: hasDurPricing,
        pointsCost: pCost,
        pricingMode: modelConfig.pricingMode || modelPricingConfig.pricingMode || defaultConfig.pricingMode,
        // 时长选项
        durations: modelDurations,
        aspectRatios,
        supportedModes,
        isImageToVideo: modelConfig.isImageToVideo ?? defaultConfig.isImageToVideo ?? false,
        // Vidu 错峰模式折扣（从后端配置读取）
        offPeakDiscount: modelConfig.offPeakDiscount,
        // Vidu 720P清晰度折扣（从后端配置读取）
        resolution720Discount: modelConfig.resolution720Discount,
        // API 类型（用于判断是否是 Vidu 模型）
        apiType: modelConfig.apiType,
        actualModel: modelConfig.actualModel || modelConfig.seedanceOpenConfig?.model || modelConfig.seedanceConfig?.model || key,
        klingConfig: modelConfig.klingConfig,
        quality: modelConfig.quality,
        resolution: modelConfig.resolution,
        seedanceConfig: modelConfig.seedanceConfig,
        seedanceOpenConfig: modelConfig.seedanceOpenConfig,
        happyHorseConfig: modelConfig.happyHorseConfig,
        huayingConfig: modelConfig.huayingConfig,
        vectorengineConfig: modelConfig.vectorengineConfig,
        wan3Config: mergeWan3Config(modelConfig),
        resolutionOptions: getVideoResolutionOptions(modelConfig),
        displayResolutions: modelConfig.displayResolutions,
        resolutionPricing: modelConfig.resolutionPricing,
        resolutionMultipliers: modelConfig.resolutionMultipliers,
        resolutionFixedCosts: modelConfig.resolutionFixedCosts,
        // 视频输入个数分档倍率：固定长度 10 数组，下标 = 输入视频个数 - 1（与后端结算一致）
        videoInputMultipliers: modelConfig.videoInputMultipliers,
        // MiniMax 海螺官方直连：分辨率计费与默认配置（来自 9000 租户后台）
        minimaxConfig: modelConfig.minimaxConfig,
        resolutionCosts: modelConfig.resolutionCosts,
        hasResolutionPricing: modelConfig.hasResolutionPricing === true,
        defaultVideoMode: modelConfig.defaultVideoMode || undefined,
        defaultSeedance2Mode: modelConfig.defaultSeedance2Mode || modelConfig.seedanceConfig?.defaultMode || undefined,
        defaultKlingO1Mode: modelConfig.defaultKlingO1Mode || undefined,
        defaultKlingV3OmniMode: modelConfig.defaultKlingV3OmniMode || undefined,
        // 可灵动作迁移按秒计费配置（用于前端显示积分消耗）
        costPerSecond: modelConfig.costPerSecond,
        prePaidDuration: modelConfig.prePaidDuration,
        isMotionControl: modelConfig.isMotionControl,
        isPerSecondBilling: modelConfig.isPerSecondBilling === true || modelConfig.pricingMode === 'per_second',
        cozeConfig: modelConfig.cozeConfig,
        // VEO 模型特有属性
        isVeoModel: defaultConfig.isVeoModel,
        veoModes: defaultConfig.veoModes,
        veoResolutions: defaultConfig.veoResolutions,
        defaultVeoMode: defaultConfig.defaultVeoMode,
        defaultVeoResolution: defaultConfig.defaultVeoResolution,
        // Kling Omni-Video O1 特有属性
        isKlingOmni: modelConfig.apiType === 'kling-omni' || modelConfig.apiType === 'kling-omni-edit' || defaultConfig.isKlingOmni || false,
        isKlingOmniEdit: modelConfig.apiType === 'kling-omni-edit' || modelConfig.isKlingOmniEdit || defaultConfig.isKlingOmniEdit || false,
        // Kling v3 Omni 特有属性
        isKlingV3OmniModel: modelConfig.apiType === 'kling-v3-omni' || defaultConfig.isKlingV3OmniModel || false,
        maxRefImages: modelConfig.maxRefImages || defaultConfig.maxRefImages || undefined,
        // 厂商信息
        vendor: modelConfig.vendor || '',
        vendorLogo: modelConfig.vendorLogo || '',
        ...getModelPackageGateFields(modelConfig)
      })
    }
    
    // 如果没有 VEO 子模型配置，但需要显示默认 VEO，添加到末尾
    // 🔧 仅在未禁用整合时添加；如果配置中存在 VEO 模型但全部禁用，则不显示默认入口
    if (!veoInserted && !disableVeoMerge && !hasVeoInConfig && videoModelsConfig.length === 0) {
      models.push(veoEntry)
    }
    
    if (models.length > 0) {
      const customGroups = config.video_model_groups || []
      if (customGroups.length > 0) {
        const modelToGroup = {}
        const modelToGroupOrder = {}
        for (let gi = 0; gi < customGroups.length; gi++) {
          const group = customGroups[gi]
          for (let mi = 0; mi < (group.models || []).length; mi++) {
            const modelName = group.models[mi]
            modelToGroup[modelName] = { name: group.name, logo: group.logo || '' }
            modelToGroupOrder[modelName] = { groupIdx: gi, modelIdx: mi }
          }
        }
        for (const model of models) {
          if (modelToGroup[model.value]) {
            model.groupName = modelToGroup[model.value].name
            model.groupLogo = modelToGroup[model.value].logo
            continue
          }
          if (model.veoModes) {
            for (const mode of model.veoModes) {
              if (modelToGroup[mode.actualModel]) {
                model.groupName = modelToGroup[mode.actualModel].name
                model.groupLogo = modelToGroup[mode.actualModel].logo
                break
              }
            }
          }
          if (model.klingO1Modes) {
            for (const mode of model.klingO1Modes) {
              if (modelToGroup[mode.actualModel]) {
                model.groupName = modelToGroup[mode.actualModel].name
                model.groupLogo = modelToGroup[mode.actualModel].logo
                break
              }
            }
          }
        }

        const getOrder = (model) => {
          const direct = modelToGroupOrder[model.value]
          if (direct) return direct
          if (model.veoModes) {
            for (const mode of model.veoModes) {
              if (modelToGroupOrder[mode.actualModel]) return modelToGroupOrder[mode.actualModel]
            }
          }
          if (model.klingO1Modes) {
            for (const mode of model.klingO1Modes) {
              if (modelToGroupOrder[mode.actualModel]) return modelToGroupOrder[mode.actualModel]
            }
          }
          return null
        }

        models.sort((a, b) => {
          const orderA = getOrder(a)
          const orderB = getOrder(b)
          if (orderA && orderB) {
            if (orderA.groupIdx !== orderB.groupIdx) return orderA.groupIdx - orderB.groupIdx
            return orderA.modelIdx - orderB.modelIdx
          }
          if (orderA) return -1
          if (orderB) return 1
          return 0
        })
      }
      const entitledModels = applyModelEntitlements(models, 'video')
      console.log('[tenant] 视频模型列表已按分组配置排序:', entitledModels.map(m => `${m.groupName || '未分组'}/${m.value}`))
      return entitledModels
    }
  }
  
  // 降级：如果没有新格式配置，使用旧格式 modelNames 对象
  if (Object.keys(videoModels).length === 0) {
    return applyModelEntitlements(defaultModels, 'video')
  }
  
  // 从旧格式配置中构建模型列表（不保证顺序）
  const models = []
  for (const [key, name] of Object.entries(videoModels)) {
    // 只添加启用的模型
    if (enabledModels[key] !== false) {
      const modelPricingConfig = pricing[key] || {}
      const defaultConfig = defaultModelConfig[key] || {}
      
      // 查找新格式配置
      const modelFullConfig = videoModelsConfig.find(m => m.name === key || m.id === key) || {}
      
      // 计算时长选项（优先级：后端配置 > 默认配置）
      // 🔧 修复：不再从 pointsCost 提取时长
      const hasDurPricing = modelPricingConfig.hasDurationPricing ?? defaultConfig.hasDurationPricing ?? false
      const pCost = filterByteforPointsCost(modelFullConfig, modelPricingConfig.pointsCost || defaultConfig.pointsCost || 1)
      
      let modelDurations = ['10', '15'] // 最终兜底
      if (Array.isArray(modelFullConfig.durations)) {
        // 显式空数组表示该模型不提供时长选择，不回退到默认时长。
        modelDurations = modelFullConfig.durations.map(d => String(d))
      } else if (modelFullConfig.apiType === 'kling-3-turbo' || modelFullConfig.apiType === 'kling-v3-omni') {
        modelDurations = [...klingOfficialDurations]
      } else if (Array.isArray(defaultConfig.durations) && defaultConfig.durations.length > 0) {
        modelDurations = defaultConfig.durations.map(d => String(d))
      }
      modelDurations = filterByteforDurations(modelFullConfig, modelDurations)
      
      // 兼容两种格式：字符串数组或对象数组
      let aspectRatios = modelFullConfig.aspectRatios || defaultConfig.aspectRatios || [{ value: '16:9', get label() { return translateUi('uiMessages.m848cb51e297f') } }]
      if (Array.isArray(aspectRatios) && aspectRatios.length > 0) {
        aspectRatios = aspectRatios.map(ar => {
          if (typeof ar === 'string') {
            const labelMap = {
              '16:9': '横屏 (16:9)',
              '9:16': '竖屏 (9:16)',
              '1:1': '方形 (1:1)',
              '4:3': '4:3',
              '3:4': '3:4'
            }
            return { value: ar, label: labelMap[ar] || ar }
          }
          return ar
        })
      }
      const supportedModes = modelFullConfig.supportedModes || defaultConfig.supportedModes || { t2v: true, i2v: true, a2v: false }
      
      models.push({
        value: key,
        label: name || defaultConfig.label || key,
        icon: defaultConfig.icon || (key.includes('veo') ? '🎥' : '✨'),
        description: descriptions[key] || '',
        hasDurationPricing: hasDurPricing,
        pointsCost: pCost,
        pricingMode: modelFullConfig.pricingMode || modelPricingConfig.pricingMode || defaultConfig.pricingMode,
        durations: modelDurations,
        aspectRatios,
        supportedModes,
        isImageToVideo: modelFullConfig.isImageToVideo ?? defaultConfig.isImageToVideo ?? false,
        // Vidu 错峰模式折扣（从后端配置读取）
        offPeakDiscount: modelFullConfig.offPeakDiscount,
        // Vidu 720P清晰度折扣（从后端配置读取）
        resolution720Discount: modelFullConfig.resolution720Discount,
        // API 类型（用于判断是否是 Vidu 模型）
        apiType: modelFullConfig.apiType,
        actualModel: modelFullConfig.actualModel || modelFullConfig.seedanceOpenConfig?.model || modelFullConfig.seedanceConfig?.model || key,
        klingConfig: modelFullConfig.klingConfig,
        quality: modelFullConfig.quality,
        resolution: modelFullConfig.resolution,
        seedanceConfig: modelFullConfig.seedanceConfig,
        seedanceOpenConfig: modelFullConfig.seedanceOpenConfig,
        happyHorseConfig: modelFullConfig.happyHorseConfig,
        huayingConfig: modelFullConfig.huayingConfig,
        vectorengineConfig: modelFullConfig.vectorengineConfig,
        wan3Config: mergeWan3Config(modelFullConfig),
        resolutionOptions: getVideoResolutionOptions(modelFullConfig),
        displayResolutions: modelFullConfig.displayResolutions,
        resolutionPricing: modelFullConfig.resolutionPricing,
        resolutionMultipliers: modelFullConfig.resolutionMultipliers,
        resolutionFixedCosts: modelFullConfig.resolutionFixedCosts,
        // MiniMax 海螺官方直连：分辨率计费与默认配置（来自 9000 租户后台）
        minimaxConfig: modelFullConfig.minimaxConfig,
        resolutionCosts: modelFullConfig.resolutionCosts,
        hasResolutionPricing: modelFullConfig.hasResolutionPricing === true,
        defaultVideoMode: modelFullConfig.defaultVideoMode || undefined,
        defaultSeedance2Mode: modelFullConfig.defaultSeedance2Mode || modelFullConfig.seedanceConfig?.defaultMode || undefined,
        defaultKlingO1Mode: modelFullConfig.defaultKlingO1Mode || undefined,
        defaultKlingV3OmniMode: modelFullConfig.defaultKlingV3OmniMode || undefined,
        // 可灵动作迁移按秒计费配置（用于前端显示积分消耗）
        costPerSecond: modelFullConfig.costPerSecond,
        prePaidDuration: modelFullConfig.prePaidDuration,
        isMotionControl: modelFullConfig.isMotionControl,
        isPerSecondBilling: modelFullConfig.isPerSecondBilling === true || modelFullConfig.pricingMode === 'per_second',
        cozeConfig: modelFullConfig.cozeConfig,
        ...getModelPackageGateFields(modelFullConfig)
      })
    }
  }
  
  const customGroups = config.video_model_groups || []
  if (customGroups.length > 0 && models.length > 0) {
    const modelToGroup = {}
    const modelToGroupOrder = {}
    for (let gi = 0; gi < customGroups.length; gi++) {
      const group = customGroups[gi]
      for (let mi = 0; mi < (group.models || []).length; mi++) {
        const modelName = group.models[mi]
        modelToGroup[modelName] = { name: group.name, logo: group.logo || '' }
        modelToGroupOrder[modelName] = { groupIdx: gi, modelIdx: mi }
      }
    }
    for (const model of models) {
      if (modelToGroup[model.value]) {
        model.groupName = modelToGroup[model.value].name
        model.groupLogo = modelToGroup[model.value].logo
        continue
      }
      if (model.veoModes) {
        for (const mode of model.veoModes) {
          if (modelToGroup[mode.actualModel]) {
            model.groupName = modelToGroup[mode.actualModel].name
            model.groupLogo = modelToGroup[mode.actualModel].logo
            break
          }
        }
      }
      if (model.klingO1Modes) {
        for (const mode of model.klingO1Modes) {
          if (modelToGroup[mode.actualModel]) {
            model.groupName = modelToGroup[mode.actualModel].name
            model.groupLogo = modelToGroup[mode.actualModel].logo
            break
          }
        }
      }
    }

    models.sort((a, b) => {
      const orderA = modelToGroupOrder[a.value]
      const orderB = modelToGroupOrder[b.value]
      if (orderA && orderB) {
        if (orderA.groupIdx !== orderB.groupIdx) return orderA.groupIdx - orderB.groupIdx
        return orderA.modelIdx - orderB.modelIdx
      }
      if (orderA) return -1
      if (orderB) return 1
      return 0
    })
  }

  return applyModelEntitlements(models.length > 0 ? models : defaultModels, 'video')
}

// 获取所有可用的 LLM/文本模型列表（从配置中动态获取）
export const getAvailableLLMModels = () => {
  // 获取租户配置的 LLM 模型列表
  const llmModelsConfig = config.llm_models || []
  
  // 默认模型配置（当没有任何配置时使用）
  const defaultModels = [
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5', icon: 'G', provider: 'google', pointsCost: 1 },
    { id: 'gemini-3-pro-preview', name: 'Gemini 3 Pro', icon: 'G', provider: 'google', pointsCost: 2 },
    { id: 'gpt-4o', name: 'GPT-4o', icon: 'O', provider: 'openai', pointsCost: 3 },
    { id: 'claude-3', name: 'Claude 3', icon: 'C', provider: 'anthropic', pointsCost: 2 }
  ]
  
  // 如果有租户配置，使用租户配置的模型
  if (llmModelsConfig && Array.isArray(llmModelsConfig) && llmModelsConfig.length > 0) {
    const models = []
    
    for (const modelConfig of llmModelsConfig) {
      // 跳过禁用的模型
      if (modelConfig.enabled === false) continue
      
      models.push({
        id: modelConfig.id,
        value: modelConfig.id, // 兼容前端选择器
        name: modelConfig.name,
        label: modelConfig.name, // 兼容前端选择器
        icon: resolveModelIcon(modelConfig.icon, modelConfig.name, modelConfig.id),
        provider: modelConfig.provider || 'google',
        pointsCost: modelConfig.pointsCost || 1,
        description: modelConfig.description || '',
        capabilities: modelConfig.capabilities || {}
      })
    }
    
    if (models.length > 0) {
      console.log('[tenant] LLM 模型列表已加载:', models.map(m => m.id))
      return models
    }
  }
  
  // 降级：返回默认模型
  return defaultModels.map(m => ({
    ...m,
    value: m.id,
    label: m.name
  }))
}

// 强制刷新品牌配置（用于管理后台保存后立即刷新）
export const refreshBrandConfig = async () => {
  console.log('[tenant] 强制刷新品牌配置...')
  return await loadBrandConfig(true)
}

// 生成带租户标识的请求头
export const getTenantHeaders = (options) => {
  // 构建时 .env 中的租户凭证优先，避免 localStorage 残留导致远程租户请求错租户配置
  let tenantId = envConfig.tenantId || config.tenantId
  let tenantKey = envConfig.tenantKey || config.tenantKey

  try {
    const systemConfig = localStorage.getItem('system_config')
    if (systemConfig) {
      const parsed = JSON.parse(systemConfig)
      if (!envConfig.tenantId && parsed.tenantId) tenantId = parsed.tenantId
      if (!envConfig.tenantKey && parsed.tenantKey) tenantKey = parsed.tenantKey
    }
  } catch {
    // ignore parse errors
  }

  return {
    ...(import.meta.env?.VITE_FRAMETANGO === '1' && options?.includeLanguage
      ? { 'Accept-Language': document.documentElement.lang } : {}),
    'X-Tenant-ID': tenantId,
    'X-Tenant-Key': tenantKey
  }
}

// 生成完整的 API URL
// apiBase 为空：使用相对路径（本地 Nginx/Vite 代理，无跨域）
// apiBase 非空：使用绝对路径（远程 API，需后端 CORS 支持）
export const getApiUrl = (path) => {
  if (viteEnv.DEV && viteEnv.VITE_LOCAL_SEED_PREVIEWS === '1' &&
    /^\/api\/audio\/seed\/system-voice-previews(?:[/?]|$)/.test(path)) return path
  if (config.apiBase) {
    return `${config.apiBase}${path}`
  }
  return path
}

/**
 * 获取媒体资源 URL（图片、视频、音频）
 * 处理相对路径转绝对路径，支持跨域访问
 * @param {string} url - 原始 URL（可能是相对路径或完整 URL）
 * @returns {string} 可访问的完整 URL
 */
export const getMediaUrl = (url) => {
  if (!url) return url

  // 已经是完整 URL，直接返回
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url
  }

  // 相对路径，需要拼接 apiBase
  // /api/cos-proxy/... 或 /storage/... 等
  if (url.startsWith('/')) {
    return getApiUrl(url)
  }

  return url
}

// 获取所有可用的音乐模型列表（从配置中动态获取）
export const getAvailableMusicModels = () => {
  // 获取音乐配置
  const musicConfig = config.music_config || {}
  const models = musicConfig.models || []

  // 默认模型配置（当没有配置时使用）
  const defaultModels = [
    {
      id: 'chirp-v4',
      name: 'Chirp V4',
      get description() { return translateUi('uiMessages.m6687add903fd') },
      pointsCost: 20,
      icon: '♫'
    },
    {
      id: 'chirp-v3-5',
      name: 'Chirp V3.5',
      get description() { return translateUi('uiMessages.m34f59508e30d') },
      pointsCost: 15,
      icon: '♪'
    }
  ]

  // 如果有租户配置的模型，使用租户配置
  if (models.length > 0) {
    return models.map(model => ({
      value: model.id,
      label: model.name,
      icon: model.icon || '♫',
      description: model.description || '',
      pointsCost: model.pointsCost || 20
    }))
  }

  // 否则返回默认模型
  return defaultModels.map(model => ({
    value: model.id,
    label: model.name,
    icon: model.icon,
    description: model.description,
    pointsCost: model.pointsCost
  }))
}

export const getAvailableAudioModels = () => normalizeAudioModels(config.audio_models || [], config.audio_model_groups || [])

export default config
