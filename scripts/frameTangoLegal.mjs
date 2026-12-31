import { readFileSync } from 'node:fs'
import { marked } from 'marked'

export function legalPage(page) {
  const file = new URL('../docs/frametango/' + page + '.md', import.meta.url)
  const parts = readFileSync(file, 'utf8').split(/\r?\n---\r?\n/)
  if (parts.length !== 2 || !parts.every(part => part.trim().startsWith('# '))) {
    throw new Error('Expected English and Chinese policy text in ' + file)
  }
  const [en, zh] = parts.map(part => marked.parse(part))
  const privacy = page === 'privacy'
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="canonical" href="https://frametango.com/${page}">
  <title>FrameTango · ${privacy ? 'Privacy Policy / 隐私政策' : 'Terms of Service / 服务条款'}</title>
  <style>
    body { margin: auto; max-width: 44rem; padding: 0 5vw 4rem; background: #0c0c0b; color: #dedbd6; font: 1rem/1.75 system-ui, sans-serif; overflow-wrap: anywhere; }
    nav { display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; align-items: center; border-bottom: 1px solid #45433e; padding: 1rem 0; }
    a { color: #f9c272; text-underline-offset: .25em; padding-block: .4rem; }
    a:hover, a:focus-visible { color: white; }
    nav a:first-child { margin-right: auto; font-weight: 650; color: white; text-decoration: none; }
    h1, h2 { line-height: 1.25; color: white; text-wrap: balance; }
    h1 { font-size: clamp(2rem, 6vw, 3rem); margin-top: 3rem; }
    h2 { margin-top: 2.25rem; font-size: 1.35rem; }
    strong { color: #f9c272; }
    #zh:not(:target), #zh:target ~ #en { display: none; }
  </style>
</head>
<body>
  <main>
    <article lang="zh-CN" id="zh">
      <nav><a href="/">FrameTango</a><a href="${privacy ? '/terms#zh' : '/privacy#zh'}">${privacy ? '服务条款' : '隐私政策'}</a><a lang="en" href="#en">English</a></nav>
      ${zh}
    </article>
    <article lang="en" id="en">
      <nav><a href="/">FrameTango</a><a href="${privacy ? '/terms' : '/privacy'}">${privacy ? 'Terms of Service' : 'Privacy Policy'}</a><a lang="zh-CN" href="#zh">中文</a></nav>
      ${en}
    </article>
  </main>
</body>
</html>`
}
