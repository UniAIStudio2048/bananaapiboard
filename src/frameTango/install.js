import { registerFrameTangoMessages } from '../i18n/index.js'
import en from '../i18n/locales/en.js'
import enLabels from './en.json' with { type: 'json' }
import zhLabels from './zh-CN.json' with { type: 'json' }
import { setPageTitle } from '../utils/pageTitle.js'
import { defineAsyncComponent, watchEffect } from 'vue'
import FrameLanguage from './FrameLanguage.vue'
import { language, choose } from './language.js'
import { ui, formatLabel } from './ui.js'
import './layout.css'
import { pages, headTags, studioRoutes } from './publicPages.js'

export function installFrameTango(app, router) {
  registerFrameTangoMessages(en, enLabels, zhLabels)
  // Replace named public routes before the first navigation, only in the independent brand build.
  const component = () => import('./FrameStudio.vue')
  for (const entry of studioRoutes(component)) router.addRoute(entry)
  router.addRoute({ name: 'community', path: '/community', redirect: '/' })
  router.beforeResolve(to => {
    if (!to.meta.frameStudio) return
    // The authentication form only accepts /?scene=<id> as its preview return.
    if (to.path === '/' && to.query.scene) {
      try {
        const saved = JSON.parse(sessionStorage.getItem('ft-scene'))
        if (saved?.id === to.query.scene && saved.path !== '/' &&
          pages.some(p => p.path === saved.path && (p.scene?.id === saved.id || p.name === 'landing' || p.guide || p.base.startsWith('/community/')))) {
          return { path: saved.path, query: to.query, replace: true }
        }
      } catch { /* Use the original scene return. */ }
    }
    const locale = to.path.startsWith('/zh') ? 'zh-CN' : 'en'
    if (language.value !== locale) return choose(locale)
  })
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
    const route = router.currentRoute.value
    if (!route.matched.length) return
    document.documentElement.lang = language.value
    const page = pages.find(p => p.path === (route.path.replace(/\/$/, '') || '/'))
    document.head.querySelectorAll('[data-ft],meta[name="description"],meta[property^="og:"],link[rel="canonical"],link[hreflang],script[type="application/ld+json"]').forEach(el => el.remove())
    if (page) {
      setPageTitle('', 'FrameTango', page.title)
      document.head.insertAdjacentHTML('beforeend', headTags(page))
    } else {
      document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex" data-ft>')
      setPageTitle(ui(route.matched.at(-1)?.meta?.title), 'FrameTango')
    }
  }, { flush: 'post' })
}
