const byId = id => document.getElementById(id)
const narrow = matchMedia('(max-width: 700px)')
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
let paused = false

function preview() {
  const film = document.querySelector('video')
  if (!film) return
  const toggle = byId('motion')
  const cover = () => {
    film.hidden = true
    toggle.hidden = true
  }
  cover()
  film.pause()
  film.removeAttribute('src')
  film.load()
  if (reduce.matches) return

  film.muted = true
  film.src = '/FrameTango-loop-' + (narrow.matches ? 'tall' : 'wide') + '.mp4'
  film.onerror = cover
  film.onplaying = () => {
    film.hidden = false
    toggle.hidden = false
    toggle.textContent = toggle.dataset.pause
  }
  const play = () => film.play().catch(error => {
    if (error.name !== 'AbortError') cover()
  })
  toggle.onclick = () => {
    paused = !film.paused
    if (!paused) return play()
    film.pause()
    toggle.textContent = toggle.dataset.play
  }
  if (!paused) play()
  else {
    toggle.hidden = false
    toggle.textContent = toggle.dataset.play
  }
}

function confirmAge(confirmed) {
  const canvas = byId('canvas')
  const button = byId('confirm')
  button.disabled = false
  button.hidden = confirmed
  byId('clear').hidden = canvas.hidden = !confirmed
  if (confirmed) canvas.href = 'https://frametango.com/canvas'
  else canvas.removeAttribute('href')
}

function bindPage() {
  byId('confirm').onclick = () => {
    confirmAge(true)
    byId('canvas').focus()
  }
  byId('clear').onclick = () => {
    confirmAge(false)
    byId('confirm').focus()
  }
  byId('language').onclick = () => {
    const confirmed = !byId('canvas').hidden
    const other = byId('translation').content
    const current = [...document.head.querySelectorAll('title,meta[name=description],meta[property="og:title"],meta[property="og:description"],meta[name="twitter:title"],meta[name="twitter:description"],script[type="application/ld+json"]')]
    const page = byId('page')
    document.querySelector('video')?.pause()
    page.replaceWith(other.querySelector('#page'))
    document.head.append(other)
    other.append(...current, page)
    document.documentElement.lang = document.documentElement.lang === 'en' ? 'zh-CN' : 'en'
    bindPage()
    confirmAge(confirmed)
    byId('language').focus()
  }
  preview()
}

if (location.origin === 'https://nsfw.frametango.com') {
  bindPage()
  confirmAge(false)
  window.addEventListener('pagehide', () => confirmAge(false))
  window.addEventListener('pageshow', event => {
    if (event.persisted) confirmAge(false)
  })
  narrow.addEventListener('change', preview)
  reduce.addEventListener('change', preview)
}
