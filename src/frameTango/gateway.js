// Only the brand's HTTPS gateway may receive cross-origin realtime and consent requests.
const base = import.meta.env?.VITE_API_BASE?.replace(/\/+$/, '')
export const frameApiOrigin = import.meta.env?.VITE_FRAMETANGO === '1' && base === 'https://api.frametango.com' ? base : ''
