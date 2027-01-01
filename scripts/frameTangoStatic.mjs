import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { pages, headTags, studioRoutes } from '../src/frameTango/publicPages.js'

// Render the actual visitor component. The client build owns the hashed media and CSS.
export async function renderStudio({ dir }, bundle, metrics) {
  const { createServer } = await import('vite')
  const { default: vue } = await import('@vitejs/plugin-vue')
  const server = await createServer({
    configFile: false, plugins: [metrics, vue()],
    optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': resolve('src') } },
    server: { middlewareMode: true, hmr: false, watch: null }
  })
  try {
    const { default: Studio } = await server.ssrLoadModule('/src/frameTango/FrameStudio.vue')
    const router = createRouter({ history: createMemoryHistory(), routes: [
      ...studioRoutes(Studio), { path: '/:pathMatch(.*)*', component: Studio }
    ] })
    const shell = (await readFile(resolve(dir, 'index.html'), 'utf8'))
      .replace(/<noscript>[\s\S]*?<\/noscript>|<meta (?:property="og:[^"]+"|name="description")[^>]*>/g, '')
    await writeFile(resolve(dir, 'app.html'), shell.replace('</head>', '<meta name="robots" content="noindex" data-ft></head>'))
    const files = Object.values(bundle).filter(f => f.type === 'asset')
    const media = Object.fromEntries(files.filter(f => /\.(webp|mp4)$/.test(f.fileName)).map(f => [f.name, '/' + f.fileName]))
    const css = files.find(f => /\/FrameStudio-.*\.css$/.test(f.fileName))
    if (!css || !media['hero-amber.webp']) throw Error('Missing studio CSS or poster')
    await writeFile(resolve(dir, 'ft-social.webp'), files.find(f => f.name === 'hero-amber.webp').source)
    for (const page of pages) {
      await router.push(page.path)
      const app = createSSRApp(Studio, { media })
      app.use(router)
      const body = await renderToString(app)
      const html = shell.replace('<html lang="en">', '<html lang="' + (page.zh ? 'zh-CN' : 'en') + '">')
        .replace(/<title>.*?<\/title>/, '<title>' + page.title.replaceAll('&', '&amp;') + '</title>')
        .replace('</head>', '<link rel="stylesheet" href="/' + css.fileName + '">\n' + headTags(page) + '</head>')
        .replace('<div id="app"></div>', () => '<div id="app">' + body + '</div>')
      const file = resolve(dir, page.path === '/' ? 'index.html' : page.path.slice(1) + '.html')
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, html)
    }
  } finally { await server.close() }
}
