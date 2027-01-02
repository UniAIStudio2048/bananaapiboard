// The public / and /zh routes used to write 'language' even without a user action.
export const preferenceKey = 'frametango.manualLanguage'
export function manualLanguage(storage, supported) {
  try {
    const explicit = storage.getItem(preferenceKey)
    if (supported.includes(explicit)) return explicit
    const legacy = storage.getItem('language')
    if (legacy !== 'en' && legacy !== 'zh-CN' && supported.includes(legacy)) return legacy
  } catch { /* Private browsing may block storage. */ }
}

// First language is the regional default. Browser preferences only break local ties.
export const countries = Object.create(null)
for (const [language, codes] of Object.entries({
  ja: 'JP', ko: 'KR KP', 'zh-TW': 'TW HK MO', ru: 'RU BY KZ KG',
  es: 'ES MX AR BO CL CO CR CU DO EC GT HN NI PA PE PY SV UY VE',
  pt: 'PT BR AO CV GW MZ ST TL', de: 'DE AT LI',
  fr: 'FR MC BF BJ CD CF CG CI GA GN ML NE SN TG NC GF GP MQ RE YT PF PM BL MF WF',
  ar: 'AE BH EG IQ JO KW LY OM PS QA SA SD SY YE MR SO EH'
})) {
  for (const code of codes.split(' ')) countries[code] = [language]
}
Object.assign(countries, {
  GQ: ['es', 'fr', 'pt'], PR: ['es', 'en'], BI: ['fr', 'en'], RW: ['en', 'fr'],
  SC: ['en', 'fr'], VU: ['en', 'fr'], MU: ['en', 'fr'], ER: ['ar', 'en'],
  CN: ['zh-CN', 'ug'], SG: ['en', 'zh-CN'], CA: ['en', 'fr'], CH: ['de', 'fr'],
  BE: ['fr', 'de'], LU: ['fr', 'de'], CM: ['fr', 'en'], DJ: ['fr', 'ar'],
  TD: ['fr', 'ar'], KM: ['ar', 'fr'], MA: ['ar', 'fr'], DZ: ['ar', 'fr'],
  TN: ['ar', 'fr'], LB: ['ar', 'fr', 'en']
})

export function countryLanguage(country, preferences = []) {
  const local = countries[country]
  if (!local) return 'en'
  if (local.length > 1) {
    for (const tag of preferences) {
      const lang = tag.toLowerCase().split('-')[0]
      const code = lang !== 'zh' ? lang : /^zh-(hant|hk|mo|tw)\b/i.test(tag) ? 'zh-TW' : 'zh-CN'
      if (local.includes(code)) return code
    }
  }
  return local[0]
}

export async function detectLanguage(read = fetch, preferences = navigator.languages) {
  try {
    // Same-origin Cloudflare edge. Never persist, log or forward the trace.
    const response = await read('/cdn-cgi/trace', {
      cache: 'no-store', credentials: 'omit', redirect: 'error', mode: 'same-origin',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(1500)
    })
    if (!response.ok || !/^text\/plain\b/i.test(response.headers.get('content-type'))) return 'en'
    const codes = (await response.text()).match(/^loc=[A-Z]{2}$/gm)
    if (codes?.length === 1) return countryLanguage(codes[0].slice(4), preferences)
  } catch { /* Offline, direct origin, timeout or unavailable edge. */ }
  return 'en'
}
