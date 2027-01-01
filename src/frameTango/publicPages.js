import copy from './copy.json' with { type: 'json' }
import briefs from './publicCopy.json' with { type: 'json' }
import { guides } from './guides.js'

const origin = 'https://frametango.com'
export const localPath = (path, zh) => zh ? '/zh' + (path === '/' ? '' : path) : path
const routes = [
  ['landing', '/'], ['pricing', '/pricing'], ['docs', '/docs'],
  ['communityTemplates', '/community/templates'], ['communityTvShow', '/community/tvshow'],
  ...guides.map(g => [g.slug, '/guide/' + g.slug]),
  ...briefs.filter(p => p.path !== '/' && !p.path.startsWith('/zh')).map(p => ['ft-' + p.id, p.path])
]

export function studioRoutes(component) {
  return pages.map(({ name, path, zh }) => ({
    name: zh ? 'zh-' + name : name, path, component, meta: { frameStudio: true, requiresAuth: false }
  }))
}

export const pages = routes.flatMap(([name, base]) => [false, true].map(zh => {
  const path = localPath(base, zh)
  const lang = zh ? 'zh' : 'en'
  const c = copy[lang]
  const guide = guides.find(g => g.slug === name)
  const brief = briefs.find(p => p.path === path)
  const scene = base.startsWith('/templates/') && { ...c.templates[brief.id], ...brief.workflow }
  const [h1, description] = guide?.[lang] || {
    pricing: zh ? ['价格与积分', '查看美元套餐的积分和有效期。生成消耗取决于模型、输入和设置，请在画布中确认预估积分。']
      : ['Pricing and credits', 'Compare USD plans by credits and validity. Generation costs vary by model, inputs and settings. Check the estimate on the canvas.'],
    docs: [zh ? '创作指南' : 'Canvas guides', c.guide.body],
    communityTemplates: [zh ? '画布模板库' : 'Canvas template library', c.templatesIntro],
    communityTvShow: zh ? ['光影习作', '探索 AI 概念图和独立制作的三维短片。示例用于展示创意方向。']
      : ['Studies in light', 'Explore AI concept stills and independently rendered 3D clips for visual inspiration.']
  }[name] || [brief.h1, brief.description]
  return { ...brief, name, path, zh, base, peer: localPath(base, !zh), guide, scene,
    h1, description,
    title: brief?.title || h1 + ' | FrameTango' }
}))

const escape = s => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
export function headTags(page) {
  const { base, path, zh, title, description, scene, guide } = page
  const url = origin + path
  const type = scene ? 'CreativeWork' : guide || base.startsWith('/tools/') ? 'Article'
    : base.startsWith('/community/') || base === '/docs' ? 'CollectionPage' : 'WebPage'
  const schema = { '@context': 'https://schema.org', '@type': type, name: page.h1,
    description, url, inLanguage: zh ? 'zh-Hans' : 'en', isFamilyFriendly: true }
  const og = { title, description, url, type: type === 'Article' ? 'article' : 'website',
    site_name: 'FrameTango', locale: zh ? 'zh_CN' : 'en_US', image: origin + '/ft-social.webp' }
  return [
    '<meta name="description" content="' + escape(description) + '">',
    '<link rel="canonical" href="' + url + '">',
    ...['en', 'zh-Hans', 'x-default'].map(lang =>
      '<link rel="alternate" hreflang="' + lang + '" href="' + origin + localPath(base, lang === 'zh-Hans') + '">'),
    ...Object.entries(og).map(([key, value]) => '<meta property="og:' + key + '" content="' + escape(value) + '">'),
    '<script type="application/ld+json">' + JSON.stringify(schema).replaceAll('<', '\\u003c') + '</script>'
  ].join('\n')
}
