import { createStreamVideoPlayback } from '../utils/streamVideoPlayback.js'

// Do not persist signed playback URLs or share them across logins.
export function createPrivateStream(resolve) {
  const pending = new Map()
  return (video, source, owner, posterOnly, current, fallback) => {
    let entry = pending.get(source)
    if (!entry || entry.owner !== owner) {
      entry = { owner, request: resolve(source, owner).finally(() => {
        if (pending.get(source) === entry) pending.delete(source)
      }) }
      pending.set(source, entry)
    }
    let stopped = false
    let playback
    let poster
    let probe
    const clearStream = () => {
      if (video.dataset?.streamWidth !== undefined) {
        delete video.dataset.streamWidth
        delete video.dataset.streamHeight
        video.removeAttribute('crossorigin')
      }
      if (poster && video.poster === poster) video.removeAttribute('poster')
    }
    const recover = () => {
      if (stopped || !current()) return
      clearStream()
      fallback()
    }
    entry.request.then(result => {
      if (stopped || !current()) return
      if (result?.status !== 'ready' || !result.playbackUrl || !result.posterUrl) return recover()
      if (posterOnly) {
        poster = result.posterUrl
        if (typeof Image !== 'undefined') {
          probe = new Image()
          probe.onerror = recover
          probe.src = poster
        }
        video.poster = poster
        return
      }
      video.crossOrigin = 'anonymous'
      video.dataset.streamWidth = String(result.width || '')
      video.dataset.streamHeight = String(result.height || '')
      playback = createStreamVideoPlayback(video, source, { resolve: async () => result, onFallback: recover })
      return playback.start()
    }).catch(recover)
    return () => {
      stopped = true
      if (probe) probe.onerror = null
      clearStream()
      playback?.destroy()
    }
  }
}
