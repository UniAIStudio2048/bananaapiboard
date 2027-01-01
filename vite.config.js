import { metricsBoundary } from './scripts/frameTangoMetrics.mjs'
import { frameTango } from './scripts/frameTango.mjs'
import { fileURLToPath, URL } from 'node:url'
import { statSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  // 获取 API 地址，优先使用环境变量
  const apiTarget = env.VITE_API_BASE || 'http://localhost:5000'

  const portMap = { vip: 3000, brainjuice: 3100, moyunzong: 3200, sgbl: 3300, qingyuan: 3400 }
  const serverPort = portMap[mode] || 3000

  return {
    plugins: [
      metricsBoundary(env),
      env.VITE_FRAMETANGO === '1' && frameTango('bananaapiboard'),
      vue(),
      env.VITE_LOCAL_SEED_GENERATION === '1' && {
        name: 'local-seed-generation',
        apply: 'serve',
        async configureServer(server) {
          const entry = new URL('../bananaapiserver/scripts/local-seed-generation.mjs', import.meta.url)
          // Vite 热重启时按文件版本加载本机语音路由，避免沿用旧的模型白名单。
          entry.searchParams.set('v', String(statSync(entry).mtimeMs))
          const { mountLocalSeedGeneration } = await import(entry.href)
          await mountLocalSeedGeneration(server, env)
        }
      },
      env.VITE_LOCAL_SEED_PREVIEWS === '1' && {
        name: 'local-seed-previews',
        apply: 'serve',
        async configureServer(server) {
          const entry = new URL('../bananaapiserver/scripts/local-seed-previews.mjs', import.meta.url)
          const { mountLocalSeedPreviews } = await import(entry.href)
          mountLocalSeedPreviews(server, env)
        }
      },
      {
        // /@fs/ 请求指向项目根之外时直接 403：恶意探测（如 /@fs/root/.bash_history?vue&src）
        // 会绕过 Vite 只检查 ?raw/?url/?inline/.svg 的补丁，深入 plugin-vue load 触发
        // readFileSync 抛 ENOENT/EACCES → 500 经 HMR websocket 广播成页面错误 overlay
        name: 'fs-guard',
        configureServer(server) {
          const projectRoot = fileURLToPath(new URL('.', import.meta.url))
          server.middlewares.use((req, res, next) => {
            const url = (req.url || '').replace(/^\/{2,}/, '/')
            const fsIndex = url.indexOf('/@fs/')
            if (fsIndex === -1) return next()
            let filePath
            try {
              filePath = path.resolve(decodeURIComponent(url.slice(fsIndex + 4).split('?')[0]))
            } catch {
              res.statusCode = 400
              res.end('Bad Request')
              return
            }
            if (filePath === projectRoot || filePath.startsWith(projectRoot)) return next()
            server.config.logger.warn(`[fs-guard] blocked ${req.socket?.remoteAddress} ${url}`)
            res.statusCode = 403
            res.end('Forbidden')
          })
        }
      }
    ],

    server: {
      host: '0.0.0.0',
      port: serverPort,
      // 仅在开发服务器预编译，浏览器仍按路由懒加载画布。
      warmup: { clientFiles: ['./src/views/Canvas.vue'] },
      allowedHosts: true,  // 允许所有域名（Vite 5.x 正确写法）
      
      // 🔧 HMR 配置：防止开发模式下意外刷新页面
      hmr: {
        // 禁用 overlay 错误弹窗（可能导致页面交互问题）
        overlay: false,
        // HMR 连接超时时间（毫秒），防止网络抖动导致重连刷新
        timeout: 60000,
        // 🔧 关键：禁止 HMR 失败时自动全页刷新，必须手动刷新
        // 这可以防止创作过程中页面被意外重新加载
      },
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
          // 如果 VITE_API_BASE 不为空，则重写路径
          ...(env.VITE_API_BASE ? {} : {})
        },
        '/storage': {
          target: apiTarget,
          changeOrigin: true,
          secure: false
        },
        // 画布工作流实时同步与编辑租约推送（WebSocket）
        '/ws': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
          ws: true
        },
        // 租户管理后台代理 - 不重写路径，因为 tenant-manager 使用 base: '/tenant-manager/'
        '/tenant-manager': {
          target: 'http://localhost:9000',
          changeOrigin: true,
          secure: false
        }
      }
    },
    
    preview: {
      host: '0.0.0.0',
      port: serverPort,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: false
        },
        '/storage': {
          target: apiTarget,
          changeOrigin: true,
          secure: false
        }
      }
    },
    
    resolve: {
      alias: {
        '@brand-language': fileURLToPath(new URL(env.VITE_FRAMETANGO === '1' ? './src/frameTango/install.js' : './src/frameTango/disabled.js', import.meta.url)),
        '@': fileURLToPath(new URL('./src', import.meta.url))
      }
    },
    
    build: {
      // 生产构建配置
      target: 'esnext',
      outDir: portMap[mode] ? `dist-${mode}` : 'dist',
      assetsDir: 'assets',
      sourcemap: false,
      minify: 'terser',
      terserOptions: {
        compress: {
          drop_console: true,
          drop_debugger: true
        }
      },
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/@vue-flow/')) return 'ui-vendor'
            if (
              id.includes('/node_modules/vue/') ||
              id.includes('/node_modules/vue-router/') ||
              id.includes('/node_modules/@vue/')
            ) return 'vue-vendor'
          }
        }
      }
    }
  }
})
