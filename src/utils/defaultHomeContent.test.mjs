import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultHomeContent, isDefaultHomepage, defaultHomepageTitle } from './defaultHomeContent.js'
import { setPageTitle, refreshDocumentTitle } from './pageTitle.js'

test('homepage content and title are restricted to the default tenant root route', () => {
  assert.equal(isDefaultHomepage('/', 'default-tenant-001'), true)
  for (const [path, tenant] of [['/', 'tenant-other'], ['/community', 'default-tenant-001'], ['/canvas', 'default-tenant-001'], ['/', undefined]]) {
    assert.equal(isDefaultHomepage(path, tenant), false)
    assert.equal(defaultHomepageTitle(path, tenant), '')
  }
})

test('homepage search title survives asynchronous brand refresh and clears on navigation', () => {
  globalThis.document = { title: '' }
  try {
    setPageTitle(defaultHomepageTitle('/', 'default-tenant-001'), '旧的品牌长标题', 'Nano Banana')
    assert.match(document.title, /^无限画布.*AI绘画.*AI视频生成/)
    refreshDocumentTitle('Nano Banana - AI视频/漫剧创作画布')
    assert.equal(document.title, `${defaultHomeContent.pageTitle} - Nano Banana`)
    setPageTitle('创作社区', 'Nano Banana')
    assert.equal(document.title, '创作社区 - Nano Banana')
  } finally {
    delete globalThis.document
  }
})

test('默认首页突出 4K 生图，提供真实可点击的指南入口', async () => {
  const { readFileSync } = await import('node:fs')
  const intro = readFileSync(new URL('../components/community/DefaultHomeIntro.vue', import.meta.url), 'utf8')
  assert.match(defaultHomeContent.pageTitle, /4K 高清生图/)
  assert.doesNotMatch(intro, /<section hidden/)
  assert.match(intro, /\/guide\/ai-4k-image/)
})

test('首页图像分层入口跟随服务端活动标记', async () => {
  const { readFileSync } = await import('node:fs')
  const intro = readFileSync(new URL('../components/community/DefaultHomeIntro.vue', import.meta.url), 'utf8')
  assert.match(intro, /href="\/guide\/image-layer-separation"/)
  assert.match(intro, /图像分层限时免费/)
})
