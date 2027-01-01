export const isFrameCheckout = import.meta.env?.VITE_FRAMETANGO === '1'

export function paymentGroups(methods, branded) {
  const crypto = branded ? methods.filter(m => m.module === 'Bitcart' && /^(USDT|USDC|TRX|LTC) · /.test(m.name)) : []
  // The old all-in-one Bitcart store has no fixed destinations.
  const regular = crypto.length ? methods.filter(m => m.module !== 'Bitcart') : methods
  return { regular, crypto }
}

export function statusPath(url) {
  const path = /^https:\/\/frametango\.com(\/pay\/crypto\/[a-f0-9]{32})$/.exec(url)?.[1]
  return path ? path + '/status' : null
}

export function paymentDetails(data, attempt, methodName) {
  if (data.attempt !== attempt) throw Error('attempt')
  if (['paid', 'expired', 'confirming'].includes(data.state)) return { state: data.state }
  const label = data.symbol + ' · ' + data.network
  const amount = /^(USDT|USDC)$/.test(data.symbol) ? /^\d+\.\d{2}$/ : /^\d+\.\d{2,6}$/
  if (data.state !== 'pending' || !(data.remaining > 0 && data.remaining <= 900000) ||
      (methodName && label !== methodName) || !/^[a-zA-Z0-9]{26,90}$/.test(data.address) ||
      !amount.test(data.amount) || Number(data.amount) <= 0) throw Error('invalid quote')
  return data
}
