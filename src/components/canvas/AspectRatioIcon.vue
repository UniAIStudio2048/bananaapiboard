<script setup>
import { computed } from 'vue'

const props = defineProps({ ratio: String })

const frame = computed(() => {
  const [w, h] = (props.ratio || '').split(':').map(Number)
  if (!(w > 0 && h > 0)) return null

  // 等面积呈现常用比例，极窄画幅留出可见的内框。
  const scale = Math.min(16 / Math.sqrt(w * h), 21 / Math.max(w, h))
  return { width: Math.max(4, w * scale), height: Math.max(4, h * scale) }
})
</script>

<template>
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect v-if="frame" :x="12 - frame.width / 2" :y="12 - frame.height / 2"
      :width="frame.width" :height="frame.height" rx="2" fill="currentColor" fill-opacity=".08" />
    <g v-else>
      <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3" />
      <path d="M12 6.5Q12.8 11.2 17.5 12Q12.8 12.8 12 17.5Q11.2 12.8 6.5 12Q11.2 11.2 12 6.5Z" fill="currentColor" stroke-width="1" />
    </g>
  </svg>
</template>
