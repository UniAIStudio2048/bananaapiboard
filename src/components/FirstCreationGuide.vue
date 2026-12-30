<script setup>
import { computed, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { getFeatures, getTenantId } from '@/config/tenant'
import { currentLanguage } from '@/i18n'
import { getActivationState } from '@/api/activation'
import { trackSignup } from '@/utils/siteAnalytics'
import { eligibleForGuide } from '@/utils/signupJourney'

const props = defineProps({
  user: Object, canvas: Boolean, hasDraft: Boolean, paused: Boolean, completed: Number
})
const emit = defineEmits(['draft', 'plans'])
const sample = '清晨的海边小屋，窗台上放着一杯咖啡，柔和逆光，水彩插画'
const packagesEnabled = getFeatures().enablePackages
const stage = ref('')
const dismissed = ref('')
const id = computed(() => getTenantId() === 'default-tenant-001' && currentLanguage.value === 'zh-CN'
  && eligibleForGuide(props.user) && !props.user.is_subuser ? props.user.id : null)
let version = 0
async function refresh() {
  const request = ++version
  if (!id.value) return
  // 已加载的模板、上传素材、其他账号的任务都不能单独触发首成提示。
  const result = await getActivationState().catch(() => null)
  if (version === request && result?.eligible) stage.value = result.activated ? 'success' : 'start'
}
watch(id, () => {
  stage.value = dismissed.value = ''
  refresh()
}, { immediate: true })
watch(() => props.completed, (count, previous) => {
  if (id.value && stage.value !== 'success' && count > previous) refresh()
})
const visible = computed(() => !props.paused && stage.value && stage.value !== dismissed.value)
watch(visible, value => { if (value) trackSignup('guide_open') })
function act() {
  const continuing = stage.value === 'success'
  if (continuing || !props.hasDraft) trackSignup(continuing ? 'continue' : 'example')
  dismissed.value = stage.value
  emit('draft', continuing || props.hasDraft ? '' : sample)
}
</script>

<template>
  <aside v-if="visible" class="first-guide" :class="{ floating: canvas }" aria-live="polite">
    <button type="button" aria-label="关闭创作提示" class="dismiss" @click="dismissed = stage"><X :size="15" /></button>
    <strong>{{ stage === 'success' ? '作品已生成' : '试着生成第一张图' }}</strong>
    <p v-if="stage === 'success'">可以换个光线或构图再试一次。<span v-if="packagesEnabled">需要更多积分时，可查看套餐。</span></p>
    <p v-else>{{ hasDraft ? '编辑提示词' : '先填入示例，再改成你的想法' }}，确认模型和所需积分后，手动点击生成。</p>
    <div class="actions">
      <button type="button" @click="act">{{ stage === 'success' ? '继续创作' : hasDraft ? '编辑提示词' : canvas ? '添加示例图片节点' : '填入示例' }}</button>
      <button v-if="stage === 'success' && packagesEnabled" type="button" @click="trackSignup('plans'); emit('plans')">查看套餐与价格</button>
    </div>
  </aside>
</template>

<style scoped>
.first-guide{position:relative;padding:12px 32px 12px 14px;margin-bottom:10px;border:1px solid var(--canvas-border-default,#8885);border-radius:12px;color:var(--canvas-text-primary,inherit);background:var(--canvas-bg-secondary,transparent);font:13px/1.55 system-ui,sans-serif}
.floating{position:absolute;top:72px;left:50%;transform:translateX(-50%);width:min(355px,calc(100% - 32px));z-index:30;box-shadow:var(--canvas-shadow-lg);background:var(--canvas-bg-elevated,var(--canvas-bg-secondary))}
p{margin:4px 0 10px;color:var(--canvas-text-secondary,inherit)}
.actions{display:flex;gap:8px;flex-wrap:wrap}
button{color:inherit;padding:5px 9px;border-radius:7px;border:1px solid var(--canvas-border-default,#8886);font-weight:500}
button:hover{background:var(--canvas-bg-hover,#8882)}
button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.dismiss{position:absolute;right:6px;top:6px;padding:6px;border:none}
</style>
