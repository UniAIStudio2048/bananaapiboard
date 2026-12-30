import { getApiUrl, getTenantHeaders } from '@/config/tenant'

export async function getActivationState() {
  const token = localStorage.getItem('token')
  if (!token) return null
  const res = await fetch(getApiUrl('/api/user/activation'), {
    headers: { ...getTenantHeaders(), Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(8000)
  })
  if (!res.ok || token !== localStorage.getItem('token')) return null
  return res.json()
}
