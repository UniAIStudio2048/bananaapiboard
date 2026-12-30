import { registerFrameTangoMessages } from '../i18n/index.js'
import en from '../i18n/locales/en.js'
import enLabels from './en.json' with { type: 'json' }
import zhLabels from './zh-CN.json' with { type: 'json' }
import { setPageTitle } from '../utils/pageTitle.js'
import { watchEffect } from 'vue'
import FrameLanguage from './FrameLanguage.vue'
import { language } from './language.js'
import { ui, formatLabel } from './ui.js'
import './layout.css'

export function installFrameTango(app, router) {
  registerFrameTangoMessages(en, enLabels, zhLabels)
  app.config.globalProperties.$frameTango = true
  app.component('FrameLanguage', FrameLanguage)
  app.config.globalProperties.$ftIcon = (icon, displayName) =>
    language.value === 'en' && /^\p{Script=Han}$/u.test(icon) && displayName?.startsWith(icon)
      ? ui(displayName).charAt(0) : icon
  app.config.globalProperties.$ftCredits = (amount, unit) =>
    language.value === 'en' ? (Number(amount) === 1 ? 'credit' : 'credits') : unit
  Object.assign(app.config.globalProperties, { $ft: ui, $ftFormat: formatLabel, $ftLanguage: language })
  watchEffect(() => {
    const en = language.value === 'en'
    document.documentElement.lang = language.value
    const route = router.currentRoute.value
    const title = route.name === 'landing'
      ? (en ? 'Infinite canvas for AI images and video' : '无限画布 - AI 4K 高清生图、AI绘画与AI视频生成')
      : route.matched.at(-1)?.meta?.title
    setPageTitle(ui(title), 'FrameTango')
  }, { flush: 'post' })
}
