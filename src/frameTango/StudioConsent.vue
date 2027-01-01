<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import * as metrics from './metrics.js'

defineProps({ zh: Boolean })
const allowed = ref(false)
const status = ref('')
const blocked = ref(false)
const preferenceFailed = ref(false)
const inherited = ref(false)
const restricted = ref(false)
const cleanupFailed = ref(false)
const queueFailed = ref(false)
function consent(value) {
  metrics.setMetricsConsent(value)
  refreshConsent()
  if (value && metrics.metricsAllowed()) metrics.trackPublic('landing')
}
function refreshConsent() {
  const state = metrics.consentState()
  allowed.value = state.chosen
  status.value = state.status
  blocked.value = state.blocked
  preferenceFailed.value = state.preferenceFailed
  inherited.value = state.inherited
  restricted.value = state.restricted
  cleanupFailed.value = state.cleanupFailed
  queueFailed.value = state.queueFailed
}
onMounted(() => {
  refreshConsent()
  window.addEventListener('ft-consent-change', refreshConsent)
})
onUnmounted(() => window.removeEventListener('ft-consent-change', refreshConsent))
</script>

<template>
  <div class="links consent">
    <p>{{ zh
      ? '允许后最多统计 30 分钟。站内切换页面或语言时，如未整页加载，仍可能关联来源、入口页、模板预览与实际复用、符合条件的新注册及部分图像或视频结果在画布上的首次可用显示。刷新、整页跳转或新开标签后需重新允许。'
      : 'For up to 30 minutes, analytics can link your referral source and landing page to template previews and saved copies, eligible new registrations and the first usable display of supported image or video results on the canvas. This can continue as you switch views or languages. Reloads, full-page navigation and new tabs require a new choice.' }}</p>
    <p v-if="metrics.paidEnabled">{{ zh
      ? '允许后，本次访问内的新订单实付成功时，我们会立即请服务器核对是否为首次付款。核对使用仅限本次访问的订单与支付尝试摘要，不发送原始订单号或金额，不影响支付。'
      : 'If you allow analytics, when a new checkout settles during this visit we ask the server to verify whether it was your first payment. We send a visit-specific digest of the checkout and payment attempt, without raw order numbers or amounts. Payments are unaffected.' }}</p>
    <p v-else>{{ zh ? '首次付款统计关闭（NA），不影响支付。' : 'First-payment analytics are off (NA). Payments are unaffected.' }}</p>
    <p>{{ zh
      ? '预计保留访问和操作记录约 30 天，批量清理可能延迟。拒绝或撤回会立即停止本页采集，并尝试通知同源标签。其他域名、未响应的标签、既有导出、匿名汇总和订单不在删除范围内。'
      : 'Visit and action records are expected to last about 30 days. Batch cleanup may take longer. Declining or withdrawing stops collection here immediately. We try to notify tabs on the same origin. Other domains, unresponsive tabs, previous exports, anonymous totals and orders are outside this request.' }}</p>
    <p>{{ zh
      ? '访问开始未满 24 小时且编号可用时，可请求删除。待删队列只记录访问编号和到期时间，从撤回起最多重试 24 小时。刷新后仅能继续已保存的待删请求，无法查询历史回执。'
      : 'We can request deletion if the visit ID is available and the visit is under 24 hours old. The retry queue holds just the visit ID and expiry for retries up to 24 hours after withdrawal. Reloading can resume saved requests only. Past receipts are unavailable.' }}</p>
    <a :href="zh ? '/privacy#zh' : '/privacy'">{{ zh ? '隐私政策与必要安全日志' : 'Privacy policy and required security logs' }}</a>
    <p v-if="status" role="status" aria-live="polite">
      <template v-if="status === 'confirmed'">{{ zh ? '服务器已确认处理本次访问的删除请求。' : 'The server acknowledged the deletion request for this visit.' }}</template>
      <template v-else-if="status === 'queueConfirmed'">{{ zh ? '服务器已确认处理队列中的删除请求。' : 'The server acknowledged the deletion requests in the queue.' }}</template>
      <template v-else-if="status === 'queued'">{{ zh ? '删除请求在本地排队，等待在普通页面联网发送。' : 'Deletion is queued locally. It can be sent from a regular page when online.' }}</template>
      <template v-else-if="status === 'pending'">{{ zh ? '删除请求已发出，尚未确认。' : 'Deletion request sent. Confirmation is pending.' }}</template>
      <template v-else-if="status === 'failed'">{{ zh ? '未收到删除确认。可在重试期限内再次请求。' : 'Deletion is unconfirmed. You can retry within the retry window.' }}</template>
      <template v-else>{{ zh ? '未收到删除确认，已无可重试的请求。' : 'Deletion is unconfirmed. No request remains to retry.' }}</template>
    </p>
    <p v-if="cleanupFailed" role="alert">{{ zh ? '无法确认浏览器本地记录已清理，旧数据可能仍在。' : 'Could not verify local cleanup. Old data may remain in this browser.' }}</p>
    <p v-if="queueFailed" role="alert">{{ zh ? '无法确认已保存最新的删除队列，刷新后可能无法继续重试或重复请求。' : 'Could not verify that the latest queue was saved. Reloading may lose or repeat a request.' }}</p>
    <p v-if="blocked" role="alert">{{ zh ? '无法确认允许状态，统计已关闭。' : 'Could not verify permission. Analytics are off.' }}</p>
    <p v-if="preferenceFailed" role="alert">{{ zh ? '未能保存拒绝或撤回选择。本标签已停采，其他标签可能仍在采集，请关闭它们或逐一撤回。' : 'Could not save this choice. This tab has stopped. Other tabs may still collect. Close them or withdraw there too.' }}</p>
    <p v-if="inherited">{{ zh ? '此弹出窗口已停采。请在原标签管理选择。' : 'Analytics are off in this popup. Manage your choice in the original tab.' }}</p>
    <span aria-live="polite">{{ zh ? '可选使用统计' : 'Optional usage analytics' }} · {{ allowed ? (zh ? '已允许' : 'Allowed') : (zh ? '关闭，本页不采集' : 'Off. Collection is stopped on this page.') }}</span>
    <button v-if="!allowed && !inherited && !restricted" @click="consent(true)">{{ zh ? '允许' : 'Allow' }}</button>
    <button v-if="!inherited" @click="consent(false)">{{ allowed ? (zh ? '撤回' : 'Withdraw') : (zh ? '拒绝' : 'Decline') }}</button>
    <button v-if="!restricted && (status === 'failed' || status === 'queued')" @click="metrics.retryWithdrawals()">{{ zh ? '重试删除' : 'Retry deletion' }}</button>
  </div>
</template>
