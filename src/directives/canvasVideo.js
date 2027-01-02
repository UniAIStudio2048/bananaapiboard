// Only use the private download API for this site's stored videos.
export function privateVideoUrl(value, base = import.meta.env?.VITE_CANVAS_PRIVATE_MEDIA_BASE) {
  if (!base || typeof value !== 'string') return ''
  const source = value.split(/[?#]/, 1)[0]
  const path = source.startsWith(base + '/') ? source.slice(base.length)
    : source.startsWith('/media/') ? source.slice('/media'.length) : ''
  return /^\/(?:[\w-]+\/videos|canvas\/[\w-]+)\/[\w/-]+\.(mp4|webm|mov)$/i.test(path) ? base + path : ''
}

export function createCanvasVideo({ base, session, stream, fetchVideo, privateStream }) {
  const active = new Map()
  const cleanup = new WeakMap()

  function detach(el) {
    cleanup.get(el)?.()
    cleanup.delete(el)
  }

  function attach(el, binding) {
    detach(el)
    const source = privateVideoUrl(binding.value, base)
    if (!source) {
      if (!binding.value) return el.removeAttribute('src')
      if (!binding.modifiers.direct && /^https?:\/\//i.test(binding.value)) {
        stream.mounted(el, binding)
        cleanup.set(el, () => stream.beforeUnmount(el))
      } else {
        el.src = binding.value
      }
      return
    }

    // Never initialize a native player with a protected URL, even for metadata.
    el.removeAttribute('src')
    el.load()
    const owner = session()
    if (!owner) return
    let disposed = false
    let release
    function load() {
      if (!privateStream) return loadOriginal()
      let cancelled = false
      let releaseOriginal
      const current = () => !cancelled && session() === owner
      const stop = privateStream(el, source, owner, binding.modifiers.lazy, current, () => {
        if (current() && !releaseOriginal) releaseOriginal = loadOriginal()
      })
      return () => {
        cancelled = true
        stop()
        releaseOriginal?.()
      }
    }
    function loadOriginal() {
      let entry = active.get(source)
      if (!entry || entry.owner !== owner) {
        const controller = new AbortController()
        entry = { owner, controller, players: new Set() }
        active.set(source, entry)
        fetchVideo(source, controller.signal).then(blob => {
          if (!entry.players.size || session() !== owner) return
          entry.url = URL.createObjectURL(blob)
          for (const player of entry.players) player.src = entry.url
        }).catch(() => {
          if (active.get(source) === entry) active.delete(source)
          // Denial must not fall back to a public URL or rewrite the task.
          if (entry.players.size) console.warn('[CanvasVideo] Private video unavailable')
        })
      }
      entry.players.add(el)
      if (entry.url) el.src = entry.url
      return () => {
        entry.players.delete(el)
        if (entry.players.size) return
        if (active.get(source) === entry) active.delete(source)
        entry.controller.abort()
        if (entry.url) URL.revokeObjectURL(entry.url)
      }
    }

    let observer
    if (binding.modifiers.lazy && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([item]) => {
        if (disposed) return
        if (item.isIntersecting && !release) release = load()
        if (!item.isIntersecting && release) {
          release()
          release = null
          el.removeAttribute('src')
          el.load()
        }
      })
      observer.observe(el)
    } else release = load()
    cleanup.set(el, () => {
      disposed = true
      observer?.disconnect()
      release?.()
    })
  }

  return {
    mounted: attach,
    updated(el, binding) { if (binding.value !== binding.oldValue) attach(el, binding) },
    beforeUnmount: detach
  }
}
