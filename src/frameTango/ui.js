import labels from './labels.json' with { type: 'json' }
import { language } from './language.js'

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

export function ui(text) {
  if (language.value === 'en') return english(text)
  return language.value === 'zh-CN' && typeof text === 'string' && Object.hasOwn(loginMessages, text)
    ? loginMessages[text] : text
}

export function formatLabel(template, ...values) {
  const translation = ui(template)
  let i = 0
  return translation.replace(/@@/g, () => String(values[i++]))
}
