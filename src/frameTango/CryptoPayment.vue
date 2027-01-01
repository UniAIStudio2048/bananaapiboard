<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { Check, Clock3, Copy } from '@lucide/vue'
import QRCode from 'qrcode'
import { currentLanguage, t } from '@/i18n'
import { paymentDetails, statusPath } from './cryptoCheckout'
import { cryptoLabels } from './cryptoLabels'

const props = defineProps({ attempt: { type: Object, required: true }, methodName: String, orderAmount: String })
defineEmits(['refresh'])
const words = computed(() => cryptoLabels(currentLanguage.value))
const quote = ref(null), qr = ref(''), copied = ref(''), copyError = ref(false)
const deadline = ref(0), now = ref(Date.now()), unavailable = ref(false)
const seconds = computed(() => Math.max(0, Math.ceil((deadline.value - now.value) / 1000)))
const timer = computed(() => [Math.floor(seconds.value / 60), seconds.value % 60].map(n => String(n).padStart(2, '0')).join(':'))
const received = computed(() => ['confirming', 'paid'].includes(quote.value?.state))
const active = computed(() => quote.value?.state === 'pending' && seconds.value > 0)
const abort = new AbortController()
let clock, refresh, reset

async function load() {
  const path = statusPath(props.attempt.pay_url)
  if (!path) { unavailable.value = true; return }
  try {
    const started = Date.now()
    const res = await fetch(path, { cache: 'no-store', signal: abort.signal, redirect: 'error' })
    if (!res.ok) throw Error('quote')
    const data = paymentDetails(await res.json(), props.attempt.id, props.methodName)
    if (abort.signal.aborted) return
    unavailable.value = false
    now.value = Date.now()
    deadline.value = started + (data.remaining || 0)
    const changed = quote.value?.address !== data.address
    quote.value = data
    if (active.value && changed) {
      qr.value = ''
      // The QR contains only the mainnet address. No link, invoice or amount.
      qr.value = await QRCode.toDataURL(data.address, { width: 440, margin: 4, errorCorrectionLevel: 'M' })
    }
  } catch {
    if (!quote.value) unavailable.value = true
  }
  if (!abort.signal.aborted && !received.value && quote.value?.state !== 'expired') {
    refresh = setTimeout(load, 5000)
  }
}

async function copy(field) {
  if (!active.value || Date.now() >= deadline.value) return
  clearTimeout(reset)
  copyError.value = false
  try {
    await navigator.clipboard.writeText(quote.value[field])
    copied.value = field
    reset = setTimeout(() => { copied.value = '' }, 1800)
  } catch { copyError.value = true }
}
onMounted(() => {
  clock = setInterval(() => { now.value = Date.now() }, 500)
  load()
})
onBeforeUnmount(() => {
  abort.abort()
  clearInterval(clock)
  clearTimeout(refresh)
  clearTimeout(reset)
})
</script>

<template>
  <section class="crypto-panel">
    <template v-if="active">
      <div class="payment">
        <div class="details">
          <div class="line">
            <span>{{ words.amount }}</span>
            <span class="time" :class="{ urgent: seconds <= 120 }" role="timer">
              <Clock3 :size="16" aria-hidden="true" />{{ words.timer }} <b dir="ltr">{{ timer }}</b>
            </span>
          </div>
          <div class="amount-row">
            <strong dir="ltr">{{ quote.amount }} <small>{{ quote.symbol }}</small></strong>
            <button type="button" @click="copy('amount')" :aria-label="t('common.copy') + ' · ' + words.amount">
              <component :is="copied === 'amount' ? Check : Copy" :size="15" />
              {{ t(copied === 'amount' ? 'common.copied' : 'common.copy') }}
            </button>
          </div>
          <div class="meta">{{ orderAmount }}<template v-if="Number(quote.adjustment) > 0"> · {{ words.adjustment }} <bdi>{{ quote.adjustment }} {{ quote.symbol }}</bdi></template></div>
          <div class="line address-label"><span>{{ words.address }}</span><bdi>{{ quote.network }}</bdi></div>
          <div class="address-row">
            <code dir="ltr">{{ quote.address }}</code>
            <button type="button" @click="copy('address')" :aria-label="t('common.copy') + ' · ' + words.address">
              <component :is="copied === 'address' ? Check : Copy" :size="15" />
              {{ t(copied === 'address' ? 'common.copied' : 'common.copy') }}
            </button>
          </div>
          <p v-if="copyError" role="alert">{{ t('uiMessages.m34de68853c1f') }}</p>
        </div>
        <img v-if="qr" :src="qr" :alt="words.address + ' · ' + quote.network" width="202" height="202">
      </div>
      <p class="hint">{{ words.hint }}</p>
    </template>
    <div v-else class="status" role="status">
      <span v-if="received">{{ words.confirming }}</span>
      <template v-else-if="unavailable || quote">
        <span>{{ unavailable ? words.unavailable : words.expired }}</span>
        <button type="button" @click="$emit('refresh')">{{ t('common.refresh') }}</button>
      </template>
      <span v-else>{{ t('uiMessages.m89f69d79d640') }}</span>
    </div>
  </section>
</template>

<style scoped>
.crypto-panel{margin-top:22px;font-size:14px;line-height:1.55}
.payment{display:grid;grid-template-columns:202px minmax(0,1fr);align-items:center;gap:26px}
.details{grid-column:2;min-width:0}
img{grid-area:1/1;border-radius:12px;width:100%;height:auto;background:white}
.line,.amount-row,.address-row,.status{display:flex;align-items:center;justify-content:space-between;gap:10px}
.line,.amount-row,.status{flex-wrap:wrap}
.line,.meta,.hint{font-size:13px}
.line>span:first-child,.meta{opacity:.72}
.time,button{display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
.time{padding:4px 10px;background:#f59e0b20;color:#ffbf56;border-radius:7px}
.time b{font-size:17px;font-variant-numeric:tabular-nums}
.time.urgent{background:#ef444420;color:#ff8585}
:global(html:not(.dark) .checkout-overlay:not(.checkout-canvas) .crypto-panel .time),:global(html.canvas-theme-light .checkout-canvas .crypto-panel .time){color:#914900}
:global(html:not(.dark) .checkout-overlay:not(.checkout-canvas) .crypto-panel .time.urgent),:global(html.canvas-theme-light .checkout-canvas .crypto-panel .time.urgent){color:#b91c1c}
.amount-row{margin:7px 0 3px}
strong{font-size:clamp(26px,4vw,34px);letter-spacing:-.025em;line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;user-select:all}
small{font-size:17px;letter-spacing:0}
.address-label{margin:18px 0 7px}
.address-label bdi{font-weight:600}
.address-row{padding:10px 12px;border:1px solid var(--border-color);background:var(--bg-primary);border-radius:10px}
code{font:14px/1.6 ui-monospace,monospace;word-break:break-all;user-select:all}
button{border:1px solid var(--border-color);border-radius:8px;padding:7px 10px;background:var(--bg-tertiary);color:inherit;font-size:13px;cursor:pointer;flex:none}
button:hover{background:var(--bg-hover)}
button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.hint{margin:18px 0 0;padding:12px 14px;background:var(--bg-tertiary);border-radius:10px}
.status{padding:18px 0}
@media(max-width:660px){
  .payment{grid-template-columns:1fr;gap:16px}
  .details{grid-column:1}
  img{grid-area:auto;width:164px;justify-self:center}
  .time{padding:4px 7px}
  .address-row{padding:8px}
  code{font-size:13px}
}
</style>
