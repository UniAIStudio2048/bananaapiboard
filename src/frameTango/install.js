import { registerFrameTangoMessages } from '../i18n/index.js'
import en from '../i18n/locales/en.js'
import enLabels from './en.json' with { type: 'json' }
import zhLabels from './zh-CN.json' with { type: 'json' }
import { setPageTitle } from '../utils/pageTitle.js'
import { defineAsyncComponent, watchEffect } from 'vue'
import FrameLanguage from './FrameLanguage.vue'
import { language } from './language.js'
import { ui, formatLabel } from './ui.js'
import './layout.css'
import { guides } from './guides.js'

export function installFrameTango(app, router) {
  registerFrameTangoMessages(en, enLabels, zhLabels)
  // Replace named public routes before the first navigation, only in the independent brand build.
  const component = () => import('./FrameStudio.vue')
  const meta = { frameStudio: true, requiresAuth: false }
  for (const [name, path] of Object.entries({
    landing: '/', community: '/community', communityTemplates: '/community/templates', communityTvShow: '/community/tvshow',
    docs: '/docs', pricing: '/pricing'
  })) router.addRoute({ name, path, component, meta })
  for (const guide of guides) {
    router.addRoute({ name: guide.slug, path: '/guide/' + guide.slug, component, meta: { ...meta, guide } })
  }
  router.addRoute({ path: '/guide/nano-banana-pro-4k-price', redirect: '/pricing' })
  router.addRoute({ name: 'inspiration', path: '/inspiration', redirect: { name: 'communityTvShow', hash: '#showcase' } })
  router.addRoute({ path: '/register', redirect: '/auth' })
  app.config.globalProperties.$frameTango = true
  app.component('FrameLanguage', FrameLanguage)
  app.component('FrameAuthForm', defineAsyncComponent(() => import('./FrameAuthForm.vue')))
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
    const title = route.meta.frameStudio
      ? route.meta.guide?.[en ? 'en' : 'zh'][0] || ({
          communityTemplates: en ? 'Template library' : '模板库',
          communityTvShow: en ? 'Showcase' : '作品库',
          pricing: en ? 'Pricing' : '价格', docs: en ? 'Canvas guides' : '画布指南'
        })[route.name] || (en ? 'AI image and video canvas' : 'AI 图像与视频画布')
      : route.matched.at(-1)?.meta?.title
    setPageTitle(ui(title), 'FrameTango')
  }, { flush: 'post' })
}
