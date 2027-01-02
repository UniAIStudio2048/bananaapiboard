import { readFileSync } from 'node:fs'
import { legalPage } from './frameTangoLegal.mjs'
import { pages as studioPages } from '../src/frameTango/publicPages.js'
import { metricsBoundary } from './frameTangoMetrics.mjs'
import { renderStudio } from './frameTangoStatic.mjs'
import copy from '../src/frameTango/copy.json' with { type: 'json' }
import { parse } from '@vue/compiler-sfc'
import { parse as javascript, parseExpression } from '@babel/parser'

const han = /\p{Script=Han}/u
const attr =
  /^(?:data-tooltip|data-title|data-placeholder|empty|a-label|b-label|title|aria-label|aria-description|aria-placeholder|alt|label|placeholder|hint|help|empty-text|loading-text|confirm-text|cancel-text|description|tooltip|text|subtitle|message|error|button-text)$/
const label =
  /^(?:\w+\??\.(?:label|labelText|displayName|statusText|hint|placeholder|tooltip|unit)|(?:m|option|opt|plan|pkg|model|selectedModel|selectedPackage|hoveredPackage|memberLevel|activePackage|currentPackage|presetModel|videoModel|audioModel|modelGroup|category|tab|nav|menu|section|mod|tool|groupOption|provider)\??\.(?:name|title|description|package_name|desc)|(?:\w+[Mm]odel(?:Label|DisplayName|Description|Name)|modelLabel|modelDescription|error|errorMsg|errorMessage|loadError|submitError|saveError|loginError|successMessage|statusText|loadingText|titleText|buttonText|messageText|placeholderText|errors\.\w+|toast\.(?:message|text)|\w+\.package_name))$/
const data =
  /^(?:user|me|team|work|asset|project|file|workflow|msg|post|comment|song|record|session|conversation|invite|attachment|node|author|student|teacher|ticket|prompt|reply|history|role|chapter|shot)\b/i
const fn =
  /^(?:alert|confirm|window\.alert|window\.confirm|showToast|showMessage|showSuccess|showError|toast\.(?:error|info|success))$/
const helperNames = { Ui: 'ui', Format: 'formatLabel', Message: 'dialogMessage', Validation: 'validationMessage' }
const quote = (s) =>
  "'" +
  s
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('"', '\\x22')
    .replaceAll('<', '\\x3c')
    .replaceAll('&', '\\x26') +
  "'"
// The compiler runs only in the three standalone FrameTango builds.
// Only render expressions and explicit notification arguments are transformed.
// Never rewrite v-model, option values, condition tests, event handlers or request objects.
export function localizeComponent(src, file) {
  const { descriptor: v } = parse(src, { filename: file }),
    edits = []
  const edit = (start, end, value) => edits.push({ start, end, value })
  const put = (loc, value) => edit(loc.start.offset, loc.end.offset, value)
  const board = file.startsWith('bananaapiboard')
  let helpers = new Set()
  function localize(x, code, base, js = false) {
    if (!x) return
    const raw = code.slice(x.start, x.end)
    const replace = (value) => edit(base + x.start, base + x.end, value)
    const call = (kind, ...args) => {
      if (js) helpers.add(kind)
      return (js ? 'ft' + kind : kind === 'Ui' ? '$ft' : '$ftFormat') + '(' + args.join(', ') + ')'
    }
    if (
      (file.endsWith('/WorkflowTabs.vue') && raw === 'tab.name') ||
      (file.endsWith('Node.vue') && raw === 'data.label') ||
      (/SpaceSwitcher|TeamSwitcher/.test(file) && raw.endsWith('.label'))
    )
      return
    if (!js && board && raw === 'rechargeError' && /\/(UserProfilePanel|PackageModal)\.vue$/.test(file))
      return replace('rechargeError()')
    if (!js && board && file.endsWith('/UserProfilePanel.vue') && /^dialog\.(confirm|cancel)Text$/.test(raw))
      return replace(raw === 'dialog.confirmText' ? "$t('common.confirm')" : "$t('common.cancel')")
    if (!js && file.endsWith('/InplaceImageEditor.vue') && raw === 'pointsLabel')
      return replace("$t('user.points')")
    if (!js && file.endsWith('/DirectorStudioModelLibrary.vue') && raw === 'model.displayName')
      return replace("model.categoryId === 'mine' ? model.displayName : $ft(model.displayName)")
    if (!js && board && raw === 'localLabel') {
      const kind = file.match(/\/(Text|Image|Video|Audio)Node\.vue$/)?.[1]
      if (kind) return replace("data.label ? localLabel : $t('canvas.nodes." + kind.toLowerCase() + "')")
    }
    if (!js && file.endsWith('/VideoNode.vue')) {
      if (/^(?:current\w+ModeConfig\.(?:desc|description)|seedanceDraftQuoteError|selectedModelInputError|getModelInputError\(m\))$/.test(raw))
        return replace(call('Ui', raw))
      if (raw === 'getStyleLabel(style)') return replace("style.labels[$ftLanguage.value] || $ft(style.labels['zh-CN'])")
      if (raw === 'selectedModelIcon')
        return replace('$ftIcon(selectedModelIcon, models.find(m => m.value === selectedModel)?.label)')
      if (raw === 'm.icon') return replace('$ftIcon(m.icon, m.label)')
      if (raw === 'group.name.charAt(0)') return replace('$ft(group.name).charAt(0)')
      if (raw === 'selectedVendor?.charAt(0)') return replace('$ft(selectedVendor)?.charAt(0)')
    }
    if (!js && raw === "t('imageGen.points')") {
      const amount = {
        ImageNode: 'formatPoints(currentPointsCost)',
        VideoNode: 'formatVideoNodePoints(pointsCost * selectedCount)',
        TextNode: 'formattedModelCost',
        LLMNode: 'formattedPointsCost',
      }[file.split('/').pop().split('.')[0]]
      if (amount) return replace('$ftCredits(' + amount + ', ' + raw + ')')
    }
    if (!js && file.endsWith('/AudioNode.vue') && raw === "translateUi('user.points')")
      return replace("($ftLanguage.value === 'en' ? ' ' : '') + $ftCredits(musicPointsCost, " + raw + ')')
    if (!js && /(?:ScriptNode|ScriptEditor)\.vue$/.test(file) && raw === 'name') replace(call('Ui', raw))
    else if (
      !js &&
      /^(?:models|activeVideoModeSelector\.options|activeVideoSubmodeSelector\.options)\.find\(.+\)\?\.label$/.test(
        raw,
      )
    )
      replace(call('Ui', raw))
    else if (!js && /^(?:new Date\(.+\)|[\w.]+)\.toLocale(?:Date|Time)?String\(['"]zh-CN['"]/.test(raw)) {
      replace(raw.replace(/['"]zh-CN['"]/, () => '$ftLanguage.value'))
    } else if (
      !js &&
      ((file.endsWith('/SpeechControls.vue') && raw === 'label') ||
        (file.endsWith('/AudioNode.vue') && raw === 'audioPromptPlaceholder') ||
        (/BingSeoPanel.vue$/.test(file) && ['name', 'label', 'submission'].includes(raw)) ||
        (/SearchAttributionPanel.vue$/.test(file) && ['label', 'name'].includes(raw)) ||
        (/SiteAnalytics.vue$/.test(file) && raw === 'group.title') ||
        /^communityStore\.sectionNames\.\w+$/.test(raw) ||
        /^(?:connectionStatusText|connectionStatusDesc|pageTitle|cycle\.discount|subscription\.plan_name|getRemainingDays\(\)|getOperationType\(\)|card\.rate|activeProviderLabel|block\.title|block\.shortLabel|block\.hint|block\.placeholder|templateTabs\.find.*desc)$/.test(
          raw,
        ) ||
        (/AgentRuntimePanel.vue$/.test(file) && /^(?:runNotice\(run, slots\)|labels\[run.status\]|labels\[slot.status\]|mediaLabels\[slot.type\]|warning|run.error)$/.test(raw)) ||
        (/AgentComposerTools.vue$/.test(file) && raw === 'label') ||
        (/AgentToolTimeline.vue$/.test(file) && raw === 'tool.display_name') ||
        (/AgentCenter.vue/.test(file) && /^(?:name|status|riskLabels\[.+\]|toolLabels\[.+\])$/.test(raw)) ||
        (/BankTransferSettings.vue/.test(file) && raw === 'title') ||
        (/(SmsSettings|StorageGovernance).vue/.test(file) && raw === 'label') ||
        (/BankTransferReviews.vue/.test(file) && raw === 'labels[row.status]'))
    )
      replace(call('Ui', raw))
    else if (x.type === 'StringLiteral' && han.test(x.value)) replace(call('Ui', quote(x.value)))
    else if (x.type === 'TemplateLiteral' && x.quasis.some((q) => han.test(q.value.cooked))) {
      const key = x.quasis.map((q) => q.value.cooked).join('@@')
      replace(
        call(
          'Format',
          quote(key),
          ...x.expressions.map((e) => {
            const value = code.slice(e.start, e.end)
            return !js && (value === 'block.shortLabel' || value === "edgesHidden ? '显示' : '隐藏'")
              ? call('Ui', value)
              : value
          }),
        ),
      )
    } else if (x.type === 'ConditionalExpression') {
      localize(x.consequent, code, base, js)
      localize(x.alternate, code, base, js)
    } else if (x.type === 'LogicalExpression' || (x.type === 'BinaryExpression' && x.operator === '+')) {
      localize(x.left, code, base, js)
      localize(x.right, code, base, js)
    } else if (
      !data.test(raw) &&
      (label.test(raw) ||
        /^(?:get|format|resolve)\w*(?:Label|StatusText|TypeName|Status|TypeText|ModelName|DisplayName|ModeText|TimeAgo|TimeLeft)\(/.test(
          raw,
        ) ||
        (file.endsWith('/DefaultHomeIntro.vue') &&
          /^(content\.(heading|description)|step|question|answer)$/.test(raw)) ||
        (/\/(Auth|Login|LoginModal|Register|PhoneAuthForm|UserCanvasLogin)\.vue$/.test(file) &&
          /^(?:message|error|success|errorText)$/.test(raw)) ||
        (!board &&
          /^(?:\w+\.(?:error|errorMessage|statusLabel)|message|\w+(?:Error|Message)|\w+\.message|alertText|noticeText)$/.test(
            raw,
          )) ||
        (js && /^(e|err|error)\.message$/.test(raw)))
    )
      replace(call('Ui', raw))
  }
  function expression(exp) {
    try {
      localize(parseExpression(exp.content, { plugins: ['typescript'] }), exp.content, exp.loc.start.offset)
    } catch (err) {
      throw Error(file + ':' + exp.loc.start.line + ' ' + err.message)
    }
  }
  function visit(n) {
    if (n.type === 2 && (han.test(n.content) || (board && n.content.trim() === 'Skills'))) {
      const s = n.content.trim()
      if (s)
        put(
          n.loc,
          n.loc.source.replace(n.loc.source.trim(), () => '{{ $ft(' + quote(s === 'Skills' ? '技能' : s) + ') }}'),
        )
    }
    if (n.type === 5) expression(n.content)
    if (n.type === 1 && ['pre', 'script', 'style'].includes(n.tag)) return
    if (n.tag === 'ModelIcon' && file.endsWith('/ImageNode.vue')) {
      const bind = (name) => n.props.find((a) => a.name === 'bind' && a.arg?.content === name)?.exp
      const icon = bind('icon'),
        label = bind('label')
      if (icon && label) put(icon.loc, '$ftIcon(' + icon.content + ', ' + label.content + ')')
    }
    for (let a of n.props || []) {
      if (a.type === 6 && a.value && attr.test(a.name) && (han.test(a.value.content) || (board && a.value.content === 'Skills')))
        put(a.loc, ':' + a.name + '="$ft(' + quote(a.value.content === 'Skills' ? '技能' : a.value.content) + ')"')
      if (a.type === 7 && a.exp && ((a.name === 'bind' && attr.test(a.arg?.content)) || a.name === 'text'))
        expression(a.exp)
    }
    for (let c of n.children || []) visit(c)
  }
  if (v.template?.ast) visit(v.template.ast)
  if (!board || /\/(?:components\/(?:canvas|payment)|views\/(?:Canvas|User)\.vue)/.test(file))
    for (const block of [v.script, v.scriptSetup].filter(Boolean)) {
      const s = block.content,
        b = block.loc.start.offset
      function inspect(x) {
        if (!x || typeof x !== 'object') return
        // Keep open dialogs reactive. Only defer literal catalog keys, never evaluate
        // application callbacks again or re-read a form amount after confirmation.
        if (board && /\/(UserProfilePanel|PackageModal)\.vue$/.test(file) &&
          x.type === 'AssignmentExpression' && s.slice(x.left.start, x.left.end) === 'rechargeError.value' &&
          x.right.type !== 'StringLiteral') {
          edit(b + x.right.start, b + x.right.start, '() => ')
        }
        if (x.type === 'CallExpression') {
          const c = s.slice(x.callee.start, x.callee.end)
          const a = x.arguments[0]
          if (c === 'th' && /SiteAnalytics.vue$/.test(file) && a) localize(a, s, b, true)
          if (c === 'h' && /SiteAnalytics.vue$/.test(file) && x.arguments[2])
            localize(x.arguments[2], s, b, true)
          if (board && /^(showAlert|showConfirm)$/.test(c) &&
            (s.includes('composables/useCanvasDialog') || file.endsWith('/UserProfilePanel.vue'))) {
            if (a?.type === 'Identifier' && /^(?:seedanceReferenceCountMessage|seedanceValidationMessage|seedance25PromptValidationMessage)$/.test(a.name)) {
              helpers.add('Validation')
              edit(b + a.start, b + a.end, 'ftValidation(' + a.name + ')')
            }
            for (const arg of x.arguments) {
              if (arg.type !== 'CallExpression' || !['t', 'translateUi'].includes(arg.callee.name) ||
                arg.arguments[0]?.type !== 'StringLiteral') continue
              helpers.add('Message')
              edit(b + arg.callee.start, b + arg.callee.end, 'ftMessage')
            }
          }
          if (fn.test(c) && a) {
            localize(a, s, b, true)
            return
          }
          if (/\.toLocale(?:Date|Time)?String$/.test(c) && a?.value === 'zh-CN') {
            helpers.add('Language')
            edit(b + a.start, b + a.end, 'ftLanguage.value')
          }
        }
        for (let [k, n] of Object.entries(x)) if (!['loc', 'comments', 'extra'].includes(k)) inspect(n)
      }
      inspect(javascript(s, { sourceType: 'module', plugins: ['typescript'] }))
      if (helpers.size) {
        const imports = [...helpers]
          .filter((k) => k !== 'Language')
          .map((k) => helperNames[k] + ' as ft' + k)
        edit(
          b,
          b,
          '\n' +
            (imports.length ? 'import { ' + imports.join(', ') + " } from '@/frameTango/ui.js'\n" : '') +
            (helpers.has('Language')
              ? "import { language as ftLanguage } from '@/frameTango/language.js'\n"
              : ''),
        )
        helpers.clear()
      }
    }
  let result = src,
    last = src.length
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    if (end > last) throw Error('overlapping edits ' + file)
    last = start
    result = result.slice(0, start) + value + result.slice(end)
  }
  return { code: result, count: edits.length }
}

// Reproduce the site's pre-existing source customizations in the brand build only.
// Accept an already branded checkout, but stop on drift instead of silently changing prices.
function boardSource(source, file) {
  function replaceOnce(plain, branded) {
    const count = text => source.split(text).length - 1
    if (count(plain) + count(branded) !== 1)
      throw new Error('Unexpected FrameTango source in ' + file + ': ' + plain)
    source = source.replace(plain, branded)
  }
  if (file === 'config/tenant.js') {
    replaceOnce("name: '香蕉AI'", "name: 'FrameTango'")
  } else if (file === 'router/index.js') {
    replaceOnce("isDefaultHomepage(to.path, getTenantId()) ? 'Nano Banana'", "isDefaultHomepage(to.path, getTenantId()) ? 'FrameTango'")
  } else if (file === 'utils/defaultHomeContent.js') {
    source = source.replaceAll('Nano Banana', 'FrameTango')
  } else if (file === 'components/canvas/nodes/AudioNode.vue') {
    // Only the finite USD branch of the RunningHub Suno 6 client estimate.
    // The API computes the charge independently. Keep fallback points and Max/group rates intact.
    replaceOnce('Math.ceil(usd * rate * 15) : Number(cost)', 'Math.ceil(usd * rate * 15) * 10 : Number(cost)')
  } else {
    const fields = {
      'components/canvas/PackageModal.vue': ['pkg.price', 'card.amount'],
      'components/canvas/UserProfilePanel.vue': ['pkg.price', 'card.amount', 'amount', 'selectedPackage.price'],
      'views/Packages.vue': ['pkg.price', 'card.amount'],
      'views/User.vue': ['card.amount'],
    }[file]
    for (const field of fields || []) {
      const cents = '(' + field + ' / 100).toFixed'
      replaceOnce(cents + '(0)', cents + '(2)')
    }
  }
  return source
}

export function frameTango(app) {
  // The tenant loader updates the first icon. Keep its ICO fallback and the versioned SVG separate.
  const icons = '<link rel="icon" href="/favicon.ico">\n    <link rel="icon" type="image/svg+xml" sizes="any" href="/assets/ft-mark-v1.svg">'
  let metrics = metricsBoundary({})
  return {
    configResolved(config) { metrics = metricsBoundary(config.env) },
    name: 'frametango-localized-views',
    enforce: 'pre',
    configureServer(server) {
      if (app !== 'bananaapiboard') return
      server.middlewares.use((req, res, next) => {
        const match = /^\/(privacy|terms)\/?$/.exec(req.url.split('?')[0])
        if (!match) return next()
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(legalPage(match[1]))
      })
    },
    writeBundle(options, bundle) {
      if (app === 'bananaapiboard') return renderStudio(options, bundle, metrics)
    },
    generateBundle() {
      if (app !== 'bananaapiboard') return
      for (const fileName of ['favicon.ico', 'assets/ft-mark-v1.svg']) {
        const source = readFileSync(new URL('../src/frameTango/' + fileName.split('/').at(-1), import.meta.url))
        this.emitFile({ type: 'asset', fileName, source })
      }
      for (const page of ['privacy', 'terms']) {
        const source = legalPage(page).replace('</head>', icons + '\n</head>')
        // Vite preview resolves /name.html, nginx resolves /name/index.html.
        for (const fileName of [page + '.html', page + '/index.html']) {
          this.emitFile({ type: 'asset', fileName, source })
        }
      }
      const origin = 'https://frametango.com'
      const pages = [...studioPages.map(p => p.path), '/privacy', '/terms']
      this.emitFile({
        type: 'asset', fileName: 'robots.txt',
        source: 'User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /auth\nDisallow: /canvas\nDisallow: /user\nSitemap: ' + origin + '/sitemap.xml\n'
      })
      this.emitFile({
        type: 'asset', fileName: 'sitemap.xml',
        source: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
          pages.map(path => '  <url><loc>' + origin + path + '</loc></url>').join('\n') + '\n</urlset>\n'
      })
    },
    transformIndexHtml(html) {
      if (app === 'bananaapiboard') {
        html = html.replace('<link rel="icon" href="/favicon.ico">', icons)
        const { seo } = copy.en
        html = html.replace('</body>', `<noscript>
    <main style="max-width:44rem;margin:auto;padding:3rem 6vw;line-height:1.7">
      <h1 style="font-size:2rem;font-weight:650">FrameTango</h1>
      <p style="margin:1rem 0">${seo.description}</p>
      <nav style="text-decoration:underline"><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a></nav>
      <p lang="zh-CN" style="margin:2rem 0 1rem">${copy.zh.seo.description}</p>
      <nav lang="zh-CN" style="text-decoration:underline"><a href="/privacy#zh">隐私政策</a> · <a href="/terms#zh">服务条款</a></nav>
    </main>
  </noscript></body>`)
        html = html.replace('</head>', `<meta property="og:title" content="${seo.ogTitle}">
    <meta property="og:description" content="${seo.ogDescription}">
    <meta name="theme-color" content="#0c0c0b">
  </head>`)
      }
      const title = {
        bananaapiboard: copy.en.seo.title,
        bananatenantadmin: 'Platform administration - FrameTango',
        bananatenantmanager: 'Tenant console - FrameTango',
      }[app]
      return html
        .replace('<html lang="zh-CN">', '<html lang="en">')
        .replace(/<title>[^<]*<\/title>/, '<title>' + title + '</title>')
        .replace('AI 图片/视频生成平台', copy.en.seo.description)
        .replace("content: '加载中...'", "content: 'Loading…'")
    },
    transform(src, id) {
      if (!/\.(vue|js)$/.test(id) || !id.includes('/src/') || id.includes('/node_modules/') || id.includes('/frameTango/')) return
      const file = id.split('/src/').at(-1)
      const source = app === 'bananaapiboard' ? boardSource(src, file) : src
      const code = id.endsWith('.vue') ? localizeComponent(source, app + '/src/' + file).code : source
      if (code !== src) return { code, map: null }
    },
  }
}
