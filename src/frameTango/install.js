import { registerFrameTangoMessages, initI18n, LANGUAGE_CODES } from '../i18n/index.js'
import en from '../i18n/locales/en.js'
import enLabels from './en.json' with { type: 'json' }
import zhLabels from './zh-CN.json' with { type: 'json' }
import { setPageTitle } from '../utils/pageTitle.js'
import { defineAsyncComponent, watchEffect } from 'vue'
import FrameLanguage from './FrameLanguage.vue'
import { language, choose } from './language.js'
import { detectLanguage, manualLanguage } from './locale.js'
import { ui, formatLabel, loadOverlay } from './ui.js'
import { creditUnit } from './counts.js'
import './layout.css'
import { pages, headTags, studioRoutes } from './publicPages.js'

export function installFrameTango(app, router) {
  registerFrameTangoMessages(en, enLabels, zhLabels, loadOverlay)
  let initialized
  async function initialize() {
    let saved
    try { saved = manualLanguage(localStorage, LANGUAGE_CODES) } catch { /* Storage may be disabled. */ }
    if (saved) return initI18n()
    await choose(await detectLanguage(), { automatic: true })
  }
  // Replace named public routes before the first navigation, only in the independent brand build.
  const component = () => import('./FrameStudio.vue')
  for (const entry of studioRoutes(component)) router.addRoute(entry)
  router.addRoute({ name: 'community', path: '/community', redirect: '/' })
  router.beforeResolve(to => {
    if (!to.meta.frameStudio) {
      // One selection per app lifetime, including the sign-in → canvas navigation.
      return initialized ??= initialize()
    }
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
  })
  router.addRoute({ path: '/guide/nano-banana-pro-4k-price', redirect: '/pricing' })
  router.addRoute({ name: 'inspiration', path: '/inspiration', redirect: { name: 'communityTvShow', hash: '#showcase' } })
  router.addRoute({ path: '/register', redirect: '/auth' })
  app.config.globalProperties.$frameTango = true
  app.component('FrameLanguage', FrameLanguage)
  app.component('FrameAuthForm', defineAsyncComponent(() => import('./FrameAuthForm.vue')))
  app.config.globalProperties.$ftIcon = (icon, displayName) =>
    !language.value.startsWith('zh') && /^\p{Script=Han}$/u.test(icon) && displayName?.startsWith(icon)
      ? ui(displayName).charAt(0) : icon
  app.config.globalProperties.$ftCredits = (amount, unit) =>
    creditUnit(language.value, amount, unit)
  Object.assign(app.config.globalProperties, { $ft: ui, $ftFormat: formatLabel, $ftLanguage: language })
  watchEffect(() => {
    const route = router.currentRoute.value
    if (!route.matched.length) return
    const page = pages.find(p => p.path === (route.path.replace(/\/$/, '') || '/'))
    const locale = page ? (page.zh ? 'zh-CN' : 'en') : language.value
    document.documentElement.lang = locale
    document.documentElement.dir = ['ar', 'ug'].includes(locale) ? 'rtl' : 'ltr'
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
