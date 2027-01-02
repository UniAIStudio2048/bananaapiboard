import labels from './labels.json' with { type: 'json' }
import { computed } from 'vue'
import { t } from '../i18n/index.js'
import { language } from './language.js'

const overlays = new Map()
export async function loadOverlay(lang) {
  const { default: pack } = await import(`./locales/${lang}.js`)
  overlays.set(lang, pack.labels)
  return pack.messages
}

export function english(text) {
  if (typeof text !== 'string') return text
  const key = text.trim()
  if (!Object.hasOwn(labels, key)) return text
  return text.replace(key, () => labels[key])
}

// Capture interpolation values at the time of the action, but resolve the language at render time.
export function dialogMessage(key, params) {
  return computed(() => t(key, params))
}

const errorMessages = {
  network_error: '网络错误',
  'Failed to fetch': '网络错误',
  'Network Error': '网络错误',
  'Request failed.': '请求失败',
  'Network error.': '网络错误',
  'Insufficient credits': '积分不足',
  insufficient_points: '积分不足',
  unauthorized: '请重新登录',
  session_expired: '请重新登录',
  'Generation failed': '生成失败',
  'Request timed out': '已超时',
  timeout: '已超时',
  'Incorrect username or password.': '用户名或密码错误',
  'This account is disabled.': '账号已被禁用',
  'Enter your username and password.': '请输入用户名和密码',
  'Please sign in again.': '请重新登录',
  'The verification code is invalid or has expired.': '验证码无效或已过期',
  invalid_credentials: '用户名或密码错误'
}

// The tenant stores the English display name. An unmarked model stays unmarked.
const modelSupport = {
  'zh-CN': 'NSFW 支持',
  'zh-TW': 'NSFW 支援',
  ja: 'NSFW 対応',
  ko: 'NSFW 지원',
  es: 'Soporte NSFW',
  fr: 'Prise en charge NSFW',
  de: 'NSFW-Unterstützung',
  ru: 'Поддержка NSFW',
  ar: 'دعم NSFW',
  pt: 'Suporte NSFW',
  ug: 'NSFW نى قوللايدۇ'
}

export function ui(text) {
  if (typeof text !== 'string') return text
  if (text.startsWith('操作未完成 · ')) {
    const detail = text.slice('操作未完成 · '.length)
    return ui('操作未完成 ·') + ' ' + (Object.hasOwn(errorMessages, detail) || Object.hasOwn(labels, detail) ? ui(detail) : detail)
  }
  const source = Object.hasOwn(errorMessages, text) ? errorMessages[text] : text
  if (language.value === 'en') return english(source)
  if (/^(?:Seedream 5\.0 Pro|Seedance 2\.[05]) · NSFW Support$/.test(text)) {
    return text.replace('NSFW Support', modelSupport[language.value] ?? 'NSFW Support')
  }
  if (language.value === 'zh-CN') return source
  const key = source.trim()
  const catalog = overlays.get(language.value)
  if (!catalog) return source
  if (Object.hasOwn(catalog, key)) return source.replace(key, () => catalog[key])
  return english(source)
}

export function formatLabel(template, ...values) {
  const translation = ui(template)
  let i = 0
  return translation.replace(/@@/g, () => String(values[i++]))
}

// Seedance checks exact prompt keywords. Keep a literal example that passes the validator.
export function validationMessage(message) {
  return computed(() => {
    const count = message.match(/^参考(图片|视频|音频)数量不能超过(\d+)(张|个)，当前(\d+)\3$/)
    if (count) {
      const [, media, maximum, unit, actual] = count
      return formatLabel(`参考${media}数量不能超过@@${unit}，当前@@${unit}`, maximum, actual)
    }
    const example = message.match(/^Seedance 2\.5 视频(?:编辑|延长)提示词需包含“(编辑视频|向前延长)/)
    const translated = ui(message)
    return example && !translated.includes(example[1]) ? translated + ' 「' + example[1] + '」' : translated
  })
}
