// Load only the enabled provider, and let the user retry a failed script load.
const pending = new Map()
export function loadProvider(url, read) {
  if (read()) return Promise.resolve(read())
  if (!pending.has(url)) {
    const script = document.createElement('script')
    pending.set(url, new Promise((resolve, reject) => {
      const timeout = setTimeout(fail, 15000)
      function fail() {
        clearTimeout(timeout)
        script.remove()
        reject(new Error('unavailable'))
      }
      script.src = url
      script.async = true
      script.referrerPolicy = 'origin'
      script.onerror = fail
      script.onload = () => {
        clearTimeout(timeout)
        if (read()) resolve(read())
        else fail()
      }
      document.head.append(script)
    }).finally(() => pending.delete(url)))
  }
  return pending.get(url)
}

export async function verifyHuman(container, action, sitekey, language, signal) {
  const turnstile = await loadProvider('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', () => window.turnstile)
  signal.throwIfAborted()
  let widget
  let timer
  let fail
  try {
    return await new Promise((resolve, reject) => {
      fail = () => reject(new Error('turnstile_failed'))
      signal.addEventListener('abort', fail, { once: true })
      timer = setTimeout(fail, 120000)
      widget = turnstile.render(container, {
        sitekey, action, language, size: container.clientWidth < 300 ? 'compact' : 'flexible',
        retry: 'never', 'response-field': false,
        callback: value => value ? resolve(value) : fail(),
        'error-callback': fail, 'expired-callback': fail, 'timeout-callback': fail, 'unsupported-callback': fail
      })
      if (widget == null) fail()
    })
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', fail)
    if (widget != null) turnstile.remove(widget)
  }
}
