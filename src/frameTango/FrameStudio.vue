<script setup>
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, ArrowUpRight, ArrowUp, Menu, X, Plus, LogOut, Aperture, PanelsTopLeft, Film, Pause, Play } from '@lucide/vue'
import { clearAuthSession } from '@/api/client'
import { getApiUrl, getTenantHeaders } from '@/config/tenant'
import { language, choose } from './language.js'
import { guides } from './guides.js'
import { publicPrices } from './landing.js'
import copy from './copy.json'
import ScenePreview from './ScenePreview.vue'
import './studio.css'

const CreationEntry = defineAsyncComponent(() => import('@/components/community/CreationEntry.vue'))
const route = useRoute()
const router = useRouter()
const zh = computed(() => language.value === 'zh-CN')
const lang = computed(() => zh.value ? 'zh' : 'en')
const c = computed(() => copy[lang.value])
const templates = computed(() => Object.values(c.value.templates))
const signedIn = ref(Boolean(localStorage.getItem('token')))
const studio = computed(() => ['landing', 'community', 'communityTemplates', 'communityTvShow'].includes(route.name))
const listTemplates = computed(() => route.name === 'communityTemplates')
const listWorks = computed(() => route.name === 'communityTvShow')
const guide = computed(() => route.meta.guide)
const pricing = computed(() => zh.value ? '价格' : 'Pricing')
const docs = computed(() => zh.value ? '创作指南' : 'Guides')
const createLink = computed(() => signedIn.value ? '/canvas' : '/auth?redirect=/canvas')
const menu = ref(false)
const registrationClosed = ref(false)
const preview = ref(null)
const prices = ref(null)
const loading = ref(false)
const assets = import.meta.glob('./media/*.{webp,mp4}', { eager: true, import: 'default' })
const asset = name => assets['./media/' + name]
const cover = id => asset('template-' + id + '.webp')
const clips = { amber: 'hero-amber', paper: 'paper-valley', orbital: 'orbital-station' }
const scenes = computed(() => ({ ...c.value.templates, coast: c.value.gallery.train }))
const shots = computed(() => ['amber', 'coast', 'paper', 'orbital'].map(id => scenes.value[id]))
const still = id => asset('hero-' + (id === 'coast' ? 'train' : id) + '-still.webp')
// Native lazy loading can start an entire row well below the fold on mobile.
const vNear = {
  mounted(el, { value }) {
    if (!window.IntersectionObserver) { el.src = value; return }
    el.observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      el.src = value
      el.observer.disconnect()
    }, { rootMargin: '80px' })
    el.observer.observe(el)
  },
  unmounted(el) { el.observer?.disconnect() }
}
const hero = ref(null)
const posterReady = ref(false)
const paused = ref(true)
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const mobile = matchMedia('(max-width: 700px)')
const motion = ref(!reduced.matches && !navigator.connection?.saveData)
const heroName = ref(heroAsset())
function heroAsset() {
  return mobile.matches && asset('hero-amber-mobile.webp') ? 'hero-amber-mobile' : 'hero-amber'
}
function changeMotion() {
  motion.value = !reduced.matches && !navigator.connection?.saveData
  if (!motion.value) hero.value?.pause()
}
function changeSize() {
  if (heroName.value === heroAsset()) return
  posterReady.value = false
  heroName.value = heroAsset()
}
async function toggleHero() {
  if (hero.value && !paused.value) return hero.value.pause()
  motion.value = true
  posterReady.value = true
  await nextTick()
  hero.value?.play().catch(() => { paused.value = true })
}
function refreshSession() { signedIn.value = Boolean(localStorage.getItem('token')) }
function logout() {
  clearAuthSession()
  localStorage.removeItem('userMode')
  menu.value = false
  router.push('/')
}
async function readPublic(path) {
  const response = await fetch(getApiUrl(path), { headers: getTenantHeaders(), cache: 'no-store', signal: AbortSignal.timeout(10000) })
  if (!response.ok) throw new Error('Unavailable')
  return response.json()
}
async function loadPrices() {
  loading.value = true
  try {
    const [config, offers] = await Promise.all([readPublic('/api/points-config'), readPublic('/api/packages')])
    prices.value = publicPrices(config, offers.packages)
  } catch { prices.value = null }
  finally { loading.value = false }
}
function openScene(id, edits = {}) {
  if (!Object.hasOwn(scenes.value, id)) return
  preview.value = { id, edits, still: id === 'train' ? null : still(id), cover: cover(id), clip: asset(clips[id] + '.mp4'), poster: asset(clips[id] + '.webp') }
}
function closeScene() {
  preview.value = null
  if (history.state?.ftScene) router.options.history.replace(route.fullPath, { ftScene: null })
  if (route.query.scene) router.replace({ query: { ...route.query, scene: undefined }, hash: route.hash })
}
function followRoute() {
  menu.value = false
  preview.value = null
  if (route.name === 'pricing') loadPrices()
  if (studio.value && !signedIn.value && (route.query.redirect || route.query.invite)) {
    router.replace({ path: '/auth', query: route.query })
    return
  }
  const previous = history.state?.ftScene
  if (previous && (!signedIn.value || previous.id === route.query.scene)) {
    openScene(previous.id, previous.edits)
  } else if (studio.value && typeof route.query.scene === 'string') {
    let edits = {}
    try {
      const pending = JSON.parse(sessionStorage.getItem('ft-scene'))
      if (pending?.id === route.query.scene) {
        edits = pending.edits
        router.options.history.replace(route.fullPath, { ftScene: pending })
      }
      sessionStorage.removeItem('ft-scene')
    } catch { /* Restoring a selection is optional. */ }
    openScene(route.query.scene, edits)
  }
  const target = route.hash.slice(1)
  const section = target && document.getElementById(target)
  if (section) section.scrollIntoView()
  else window.scrollTo(0, 0)
}
watch(() => route.fullPath, followRoute, { flush: 'post' })
onMounted(() => {
  if (!signedIn.value) readPublic('/api/auth/public-config').then(p => { registrationClosed.value = p.registration_enabled === false }).catch(() => {})
  reduced.addEventListener('change', changeMotion)
  mobile.addEventListener('change', changeSize)
  window.addEventListener('auth-session-cleared', refreshSession)
  window.addEventListener('storage', refreshSession)
  followRoute()
})
onUnmounted(() => {
  reduced.removeEventListener('change', changeMotion)
  mobile.removeEventListener('change', changeSize)
  window.removeEventListener('auth-session-cleared', refreshSession)
  window.removeEventListener('storage', refreshSession)
})
</script>

<template>
  <div class="ft-studio" id="top" @keydown.esc="menu = false">
    <header>
      <div class="wrap bar">
        <RouterLink to="/" class="wordmark" @click="menu = false">
          <svg width="32" height="32" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path d="M12 2 22 16 12 30 2 16Z M20 2 30 16 20 30 10 16Z" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"/>
          </svg>FrameTango
        </RouterLink>
        <nav id="ft-links" :class="{ expanded: menu }" @click="menu = false">
          <RouterLink to="/#templates">{{ c.nav.templates }}</RouterLink>
          <RouterLink to="/#showcase">{{ c.nav.work }}</RouterLink>
          <RouterLink to="/#steps">{{ c.nav.steps }}</RouterLink>
          <RouterLink to="/docs">{{ docs }}</RouterLink>
          <RouterLink to="/pricing">{{ pricing }}</RouterLink>
          <RouterLink v-if="signedIn" to="/user">{{ zh ? '我的账户' : 'Account' }}</RouterLink>
        </nav>
        <div class="actions">
          <button class="locale" @click="choose(zh ? 'en' : 'zh-CN')">{{ zh ? 'EN' : '中文' }}</button>
          <button v-if="signedIn" class="round" :aria-label="zh ? '退出登录' : 'Sign out'" @click="logout"><LogOut /></button>
          <RouterLink v-else to="/auth" class="pill">{{ c.nav.signIn }}</RouterLink>
          <button class="burger" aria-controls="ft-links" :aria-expanded="menu" :aria-label="zh ? '菜单' : 'Menu'" @click="menu = !menu"><X v-if="menu"/><Menu v-else/></button>
        </div>
      </div>
    </header>
    <template v-if="studio">
      <template v-if="!listTemplates && !listWorks">
        <section v-if="signedIn" class="wrap recent">
          <h1 class="eyebrow">{{ zh ? '我的工作室' : 'My studio' }}</h1>
          <CreationEntry :is-logged-in="true" />
        </section>
        <section v-else class="hero">
          <div class="film">
            <img :key="heroName + '-poster'" @load="posterReady = true" @error="posterReady = true" :src="asset(heroName + '.webp')" fetchpriority="high" :alt="zh ? '金色光线中的琥珀色香水瓶' : 'An amber perfume bottle edged in gold light'">
            <video v-if="posterReady && motion && asset(heroName + '.mp4')" :key="heroName" ref="hero" :src="asset(heroName + '.mp4')" :poster="asset(heroName + '.webp')" autoplay loop muted playsinline aria-hidden="true" @playing="paused = false" @pause="paused = true" @error="motion = false"/>
            <div class="credit">{{ zh ? '三维渲染' : '3D render' }}
              <button v-if="asset(heroName + '.mp4')" class="round" :aria-label="paused ? (zh ? '播放' : 'Play') : (zh ? '暂停' : 'Pause')" @click="toggleHero"><Play v-if="paused"/><Pause v-else/></button>
            </div>
          </div>
          <div class="wrap intro">
            <p class="eyebrow"><span></span>{{ zh ? 'AI 图像与视频工作室' : 'AI image & video studio' }}</p>
            <h1 v-if="zh">把一个想法拍成<br><em>一组镜头。</em></h1>
            <h1 v-else>From an idea<br>to a <em>moving shot.</em></h1>
            <p class="lead">{{ zh ? '在同一张无限画布上生成图像、编排分镜，设计每个镜头的运动。' : 'Create AI images, plan storyboards and direct video on one infinite canvas.' }}</p>
            <div class="buttons">
              <RouterLink class="pill gold" to="/#templates">{{ c.hero.primaryCta }}<ArrowRight/></RouterLink>
              <RouterLink class="pill" :to="createLink">{{ c.hero.canvasCta }}<ArrowUpRight/></RouterLink>
            </div>
            <p class="access">{{ registrationClosed ? (zh ? '注册暂未开放。访客可预览模板，已有账号可登录创作。' : 'Registration is closed. Preview as a guest or sign in to create.') : c.guide.access }}</p>
          </div>
        </section>
      </template>
      <section v-if="!listWorks" class="wrap studio-section" id="templates">
        <p class="eyebrow">{{ c.nav.templates }}</p>
        <component :is="listTemplates ? 'h1' : 'h2'">{{ c.templatesTitle }}</component>
        <p class="sub">{{ c.templatesIntro }}</p>
        <div class="cards">
          <button v-for="scene in templates" :key="scene.id" :data-scene="scene.id" @click="openScene(scene.id)">
            <span v-if="cover(scene.id)" class="photo"><img v-near="cover(scene.id)" width="1024" height="1280" :alt="scene.alt"></span>
            <span class="category">{{ scene.category }}</span>
            <strong>{{ scene.title }}<ArrowUpRight/></strong>
          </button>
        </div>
        <p class="fine">{{ zh ? '封面为 AI 生成的概念图，空间站为虚构场景。实际生成效果取决于模型与设置。' : 'AI-generated concept art, including a fictional space station. Your results depend on the model and settings.' }}</p>
        <RouterLink v-if="!listTemplates" class="inline-link" to="/community/templates">{{ zh ? '模板库' : 'Template library' }}<ArrowRight/></RouterLink>
      </section>

      <section v-if="!listTemplates && !listWorks" class="strip" id="steps">
        <div class="wrap studio-section">
          <p class="eyebrow">{{ c.nav.steps }}</p><h2>{{ c.stepsTitle }}</h2>
          <div class="flow">
            <article v-for="(step, i) in c.steps" :key="step.title">
              <div><component :is="[Aperture, PanelsTopLeft, Film][i]"/><span>0{{ i + 1 }}</span></div>
              <h3>{{ step.title }}</h3><p>{{ step.body }}</p>
            </article>
          </div>
          <RouterLink class="inline-link" to="/docs">{{ docs }}<ArrowRight/></RouterLink>
        </div>
      </section>

      <section v-if="!listTemplates && shots.length" class="wrap studio-section" id="showcase">
        <p class="eyebrow">{{ c.nav.work }}</p>
        <component :is="listWorks ? 'h1' : 'h2'">{{ zh ? '光影习作' : 'Studies in light' }}</component>
        <p class="sub">{{ zh ? '探索 AI 概念图和独立制作的三维短片。示例用于展示创意方向。' : 'Explore AI concept stills and independently rendered 3D clips for visual inspiration.' }}</p>
        <div class="gallery">
          <button v-for="shot in shots" :key="shot.id" @click="openScene(shot.id)">
            <span class="photo">
              <img v-near="asset(clips[shot.id] + '.webp') || still(shot.id)" width="1920" height="1080" :alt="shot.id === 'coast' ? shot.alt : shot.caption">
              <span v-if="asset(clips[shot.id] + '.mp4')" class="play"><Play/>{{ zh ? '三维短片' : '3D clip' }}</span>
              <span v-else class="play">{{ c.gallery.aiLabel }}</span>
            </span>
            <strong>{{ shot.title }}<ArrowUpRight/></strong>
            <p>{{ shot.caption }}</p>
          </button>
        </div>
        <RouterLink v-if="!listWorks" class="inline-link" to="/community/tvshow">{{ zh ? '作品库' : 'Full showcase' }}<ArrowRight/></RouterLink>
      </section>
      <section v-if="!listWorks && !listTemplates" class="wrap studio-section faq" id="faq">
        <div><p class="eyebrow">{{ c.nav.faq }}</p><h2>{{ c.faqTitle }}</h2></div>
        <div>
          <details v-for="item in c.faq" :key="item.q"><summary>{{ item.q }}<Plus/></summary><p>{{ item.a }}</p></details>
        </div>
      </section>
    </template>
    <section v-else-if="route.name === 'pricing'" class="wrap studio-section reading">
      <p class="eyebrow">FrameTango · USD</p><h1>{{ pricing }}</h1>
      <p v-if="loading" role="status">{{ zh ? '正在获取价格…' : 'Loading prices…' }}</p>
      <template v-else-if="prices">
        <p class="lead">{{ zh ? '1 美元对应 ' + prices.rate + ' 积分。' : 'US$1 equals ' + prices.rate + ' credits.' }}</p>
        <table v-if="prices.plans.length"><thead><tr><th>{{ zh ? '有效天数' : 'Days' }}</th><th>{{ zh ? '积分' : 'Credits' }}</th><th>USD</th></tr></thead>
          <tbody><tr v-for="plan in prices.plans" :key="plan.amount + plan.days"><td>{{ plan.days }}</td><td>{{ plan.credits }}</td><td>{{ plan.amount }}</td></tr></tbody>
        </table>
        <p>{{ zh ? '以上为公开套餐。可购买的套餐以账号内显示为准。生成费用随模型与设置变化，请在画布中确认。' : 'These are public plans. Availability depends on your account. Check the canvas for generation costs by model and settings.' }}</p>
      </template>
      <p v-else role="alert">{{ zh ? '美元价格暂不可用。' : 'USD pricing is temporarily unavailable.' }} <button class="inline-link" @click="loadPrices">{{ zh ? '重试' : 'Retry' }}</button></p>
    </section>
    <section v-else class="wrap studio-section reading">
      <p class="eyebrow">FrameTango · {{ docs }}</p><h1>{{ guide ? guide[lang][0] : docs }}</h1>
      <template v-if="guide">
        <ol><li v-for="line in guide[lang].slice(1)" :key="line">{{ line }}</li></ol>
        <button class="pill gold" @click="openScene(guide.scene)">{{ c.templates[guide.scene].title }}<ArrowUpRight/></button>
      </template>
      <template v-else>
        <p class="lead">{{ c.guide.body }}</p>
        <button class="inline-link" @click="openScene('amber')">{{ c.guide.cta }}<ArrowRight/></button>
        <p>{{ c.guide.beforeRun }}</p>
      </template>
      <RouterLink v-for="g in guides" :key="g.slug" :to="'/guide/' + g.slug" class="guide-link">{{ g[lang][0] }}<ArrowRight/></RouterLink>
    </section>

    <footer><div class="wrap">
      <div class="buttons"><strong>{{ c.footer.line }}</strong><RouterLink class="pill gold" :to="createLink">{{ c.hero.canvasCta }}<ArrowUpRight/></RouterLink></div>
      <div class="links">
        <RouterLink to="/#templates">{{ c.nav.templates }}</RouterLink>
        <RouterLink to="/docs">{{ docs }}</RouterLink>
        <RouterLink to="/pricing">{{ pricing }}</RouterLink>
        <RouterLink to="/#faq">{{ c.nav.faq }}</RouterLink>
        <a :href="zh ? '/privacy#zh' : '/privacy'">{{ zh ? '隐私政策' : 'Privacy Policy' }}</a>
        <a :href="zh ? '/terms#zh' : '/terms'">{{ zh ? '服务条款' : 'Terms of Service' }}</a>
        <a href="#top">{{ c.footer.top }}<ArrowUp/></a>
      </div>
      <div class="links"><RouterLink v-for="g in guides" :key="g.slug" :to="'/guide/' + g.slug">{{ g[lang][0] }}</RouterLink></div>
    </div></footer>
    <ScenePreview v-if="preview" :key="preview.id" :scene="scenes[preview.id]" :media="preview" :copy="c" :signed-in="signedIn" :zh="zh" @close="closeScene"/>
  </div>
</template>
