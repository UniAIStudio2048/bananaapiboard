import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { guides, image, video } from './pages.mjs'

const host = 'nsfw.frametango.com'
const origin = 'https://' + host
const out = process.argv[2]
if (!out || process.env.VITE_FRAMETANGO !== '1' || process.env.FRAMETANGO_ADULT_HOST !== host) {
  throw Error('Set VITE_FRAMETANGO=1 and FRAMETANGO_ADULT_HOST=nsfw.frametango.com and supply a new output directory')
}

// Only emit the standalone site into a fresh directory. Never touch the Vite output.
await mkdir(out)
await mkdir(join(out, 'tools'))
const emit = (name, data) => writeFile(join(out, name), data)
const brand = '../../src/frameTango/'
for (const [from, to] of [['gate.js', 'gate.js'], ['guide.css', 'guide.css'],
  [brand + 'ft-mark-v1.svg', 'mark.svg'],
  ['media/FrameTango-hero.webp', 'FrameTango-hero.webp'],
  ['media/FrameTango-share.jpg', 'FrameTango-share.jpg']]) {
  await copyFile(new URL(from, import.meta.url), join(out, to))
}

for (const format of ['wide', 'tall']) {
  for (const ext of ['mp4', 'webp']) {
    const name = `FrameTango-loop-${format}.${ext}`
    await copyFile(new URL('media/' + name, import.meta.url), join(out, name))
  }
}

const escape = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
const alt = 'FrameTango, 18+. Same account. Same canvas. A red satin ribbon flows out of a gold frame on the left.'
function metadata(page, lang) {
  const url = origin + page.path
  const schema = {
    '@context': 'https://schema.org', '@type': 'FAQPage', url, inLanguage: lang,
    name: page.title, description: page.description, isFamilyFriendly: false,
    mainEntity: page.faq.map(([name, text]) => ({
      '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text }
    }))
  }
  return `<title>${escape(page.title)}</title>
<meta name="description" content="${escape(page.description)}">
<meta property="og:title" content="${escape(page.social[0])}">
<meta property="og:description" content="${escape(page.social[1])}">
<meta name="twitter:title" content="${escape(page.social[0])}">
<meta name="twitter:description" content="${escape(page.social[1])}">
<script type="application/ld+json">${JSON.stringify(schema).replaceAll('<', '\\u003c')}</script>`
}

function content(page, zh) {
  const t = (en, cn) => zh ? cn : en
  const links = [['/', t('Overview', '首页')], [image, t('AI image', 'AI 图片')], [video, t('AI video', 'AI 视频')]]
  const guide = page.path === '/' ? `<section class="cards">
    <a href="${image}"><small>01 / ${t('Still', '静帧')}</small><h2>Seedream 5.0 Pro</h2>
      <p>${t('Choose the crop, lighting and one detail you want viewers to notice first.', '安排构图、灯光和观众第一眼会注意到的细节。')}</p>
      <b>${t('Explore AI images', '查看图片指南')}</b></a>
    <a href="${video}"><small>02 / ${t('Motion', '动态')}</small><h2>Seedance 2.5</h2>
      <p>${t('Describe the first frame, then give the camera one move to make.', '先描述第一帧，再为镜头设计一个动作。')}</p>
      <b>${t('Explore AI video', '查看视频指南')}</b></a>
  </section>` : `<section class="lesson">
    <div><h2>${page.lesson}</h2><ol>${page.steps.map(step => `<li>${step}</li>`).join('')}</ol></div>
    <aside><small>${t('Example prompt · untested', '提示词示例 · 未实跑')}</small>
      <p>${page.prompt}</p>${page.next ? `<p>${page.next}</p>` : ''}
      ${page.path === image
        ? `<a href="${video}#image-to-video">${t('Plan a video shot', '设计视频镜头')}</a>`
        : `<a href="${image}">${t('Compare two lighting setups', '比较两种光位')}</a>`}
    </aside>
  </section>`
  return `<header>
    <a class="brand" href="/"><img src="/mark.svg" alt="" width="34" height="34">FrameTango</a>
    <nav>${links.map(([path, label]) => `<a href="${path}"${path === page.path ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    <button id="language" lang="${zh ? 'en' : 'zh-CN'}">${t('中文', 'English')}</button>
  </header>
  <main>
    <section class="hero"><div>
      <small>FrameTango · NSFW · 18+</small><h1>${page.heading}</h1><p>${page.lead}</p>
      <a class="jump" href="#access">${t('Continue to FrameTango', '前往 FrameTango')} ↓</a>
    </div><figure>
      <img src="/FrameTango-hero.webp" fetchpriority="high" alt="${t('A black cherry satin ribbon sweeps through a gold frame on the right, lit by a warm beam against deep burgundy.', '暖光下，樱桃红缎带穿过右侧的金框，背景是深酒红色。')}">
      <figcaption>${t('Original 3D concept art for FrameTango', 'FrameTango 原创 3D 概念图')}</figcaption>
    </figure></section>
    ${guide}
    <section id="access">
      <div><small>18+ / FrameTango</small>
        <h2>${t('Use your existing FrameTango account and canvas', '使用同一 FrameTango 账号和画布')}</h2>
        <p>${t('Sign in with the same account to access the same canvas and projects from either site.', '从主站或 18+ 专区登录同一账号，都能进入同一画布，查看原有项目。')}</p>
        <p>${t('You may need to sign in. Sign-in, uploads and generation take place on frametango.com. Choose the model manually in an image or video node.', '登录、上传和生成均在 frametango.com 主站进行。可能需要重新登录。请在图片或视频节点手动选择模型。')}</p>
      </div>
      <div><p>${t('This area is for adults aged 18 or older. By continuing, you confirm that you are at least 18. Use only material you have permission to use.', '仅限年满 18 岁的成年人。继续即表示你已年满 18 岁。请只使用有权使用的素材。')}</p>
        <p class="note">${t('This page keeps your confirmation in memory only. Reload, leave or clear it below to reset. The page sets no cookies and writes no browser storage.', '确认仅保存在当前页面内存中。刷新、离开或点击下方清除按钮即可重置。本页不设置 Cookie，也不写入浏览器存储。')}</p>
        <div class="actions">
          <button class="gold" id="confirm" disabled>${t('I’m 18 or older', '我已年满 18 岁')}</button>
          <a class="gold" id="canvas" hidden>${t('Open FrameTango canvas', '打开 FrameTango 画布')}</a>
          <a href="https://frametango.com/" id="leave">${t('Leave this area', '退出专区')}</a>
          <button id="clear" hidden>${t('Clear confirmation', '清除确认')}</button>
        </div>
        <noscript>${t('Enable JavaScript to confirm your age.', '请启用 JavaScript 以确认年龄。')}</noscript>
        <div class="policies"><a href="https://frametango.com/terms">${t('Main canvas terms', '主站画布服务条款')}</a>
        <a href="https://frametango.com/privacy">${t('Main canvas privacy policy', '主站画布隐私政策')}</a></div>
      </div>
    </section>
    ${page.path === '/' ? `<section class="hero film">
      <div><small>${t('Concept animation · 6 seconds', '概念演示 · 6 秒')}</small>
        <h2>${t('One frame.', '从一帧开始。')}</h2>
        <p>${t('A black cherry ribbon slips through a gold frame. This original 3D concept animation illustrates the move from still image to motion and contains no model-generated samples.', '樱桃红缎带滑过金框。这段原创 3D 动画演示从静帧到动态镜头的变化，未使用模型生成的样片。')}</p>
      </div>
      <figure><picture><source media="(max-width: 700px)" srcset="/FrameTango-loop-tall.webp">
        <img src="/FrameTango-loop-wide.webp" alt="${t('A black cherry satin ribbon arcs through a rounded gold frame against a deep burgundy background.', '深酒红色背景下，樱桃红缎带穿过圆角金框。')}"></picture>
        <video muted loop playsinline hidden aria-hidden="true"></video>
        <button id="motion" hidden data-pause="${t('Pause', '暂停')}" data-play="${t('Resume', '继续')}"></button>
      </figure>
    </section>` : ''}
    <section class="faq"><h2>${t('Frequently asked questions', '常见问题')}</h2>
    ${page.faq.map(([q, a, id]) => `<article${id ? ` id="${id}"` : ''}><h3>${q}</h3><p>${a}</p></article>`).join('')}
    </section>
  </main>
  <footer><p>${t('For adults 18+ only. Never use sexual content involving minors or intimate material shared without consent. Follow the rules for the model you choose.', '仅限 18 岁及以上成年人。禁止涉及未成年人的性内容或未经同意分享的私密素材。请遵守所选模型的规则。')}</p>
    <p>${t('Report a content issue to', '举报内容问题请联系')} <a href="mailto:support@frametango.com">support@frametango.com</a>${t(' with the page URL or task ID. Keep passwords and verification codes private.', '，请附页面链接或任务编号，切勿发送密码或验证码。')}</p>
  </footer>`
}

const pages = guides(false)
const chinese = guides(true)
for (const [i, page] of pages.entries()) {
  const url = origin + page.path
  await emit(i ? page.path.slice(1) + '.html' : 'index.html', `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="rating" content="adult">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
<link rel="canonical" href="${url}">
<meta property="og:url" content="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="FrameTango">
<meta property="og:image" content="${origin}/FrameTango-share.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${origin}/FrameTango-share.jpg">
<meta name="twitter:image:alt" content="${alt}">
<link rel="icon" href="/mark.svg">
<link rel="stylesheet" href="/guide.css">
<script src="/gate.js" defer></script>
${metadata(page, 'en')}
</head><body>
<div id="page">${content(page, false)}</div>
<template id="translation">${metadata(chinese[i], 'zh-CN')}<div id="page">${content(chinese[i], true)}</div></template>
</body></html>`)
}
await emit('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(p => `  <url><loc>${origin}${p.path}</loc></url>`).join('\n')}
</urlset>
`)
await emit('robots.txt', `User-agent: GPTBot
Disallow: /

User-agent: *
Allow: /
Disallow: /api/
Disallow: /auth
Disallow: /canvas
Disallow: /uploads/
Disallow: /tasks/
Disallow: /payment

Sitemap: ${origin}/sitemap.xml
`)
