import labels from './labels.json' with { type: 'json' }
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

// Authentication errors stay visible when the user changes language.
const loginMessages = {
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
  if (language.value === 'en') return english(text)
  if (typeof text === 'string' && /^(?:Seedream 5\.0 Pro|Seedance 2\.[05]) · NSFW Support$/.test(text)) {
    return text.replace('NSFW Support', modelSupport[language.value] ?? 'NSFW Support')
  }
  if (typeof text !== 'string') return text
  const source = Object.hasOwn(loginMessages, text) ? loginMessages[text] : text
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
