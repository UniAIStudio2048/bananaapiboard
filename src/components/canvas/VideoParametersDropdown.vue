<script setup>
import { t as translateUi } from '@/i18n'

import { computed, onMounted, onUnmounted, ref } from 'vue'

const props = defineProps({
  aspectRatios: {
    type: Array,
    default: () => []
  },
  aspectRatio: {
    type: String,
    default: ''
  },
  resolutionOptions: {
    type: Array,
    default: () => []
  },
  resolution: {
    type: String,
    default: ''
  },
  qualityOptions: {
    type: Array,
    default: () => []
  },
  quality: {
    type: String,
    default: ''
  },
  outputFormatOptions: {
    type: Array,
    default: () => []
  },
  outputFormat: {
    type: String,
    default: ''
  },
  resolutionFirst: Boolean,
  durationOptions: {
    type: Array,
    default: () => []
  },
  duration: {
    type: [String, Number],
    default: ''
  },
  showDuration: Boolean
})

const emit = defineEmits([
  'update:aspectRatio',
  'update:resolution',
  'update:quality',
  'update:outputFormat',
  'update:duration'
])

const rootRef = ref(null)
const isOpen = ref(false)
const openUpward = ref(false)

const currentAspectRatio = computed(() => {
  return props.aspectRatios.find(option => option.value === props.aspectRatio)
})

const currentResolution = computed(() => {
  return props.resolutionOptions.find(option => option.value === props.resolution)
})

const currentQuality = computed(() => {
  return props.qualityOptions.find(option => option.value === props.quality)
})

const currentOutputFormat = computed(() => {
  return props.outputFormatOptions.find(option => option.value === props.outputFormat)
})

const currentDuration = computed(() => {
  return props.durationOptions.find(option => String(option.value) === String(props.duration))
})

const triggerLabel = computed(() => {
  const values = []
  if (currentAspectRatio.value?.value) values.push(currentAspectRatio.value?.displayLabel || currentAspectRatio.value?.value)
  if (currentQuality.value?.label || currentQuality.value?.value) {
    values.push(currentQuality.value.label || currentQuality.value.value)
  }
  if (currentResolution.value?.label || currentResolution.value?.value) {
    values.push(currentResolution.value.label || currentResolution.value.value)
  }
  if (currentOutputFormat.value?.label || currentOutputFormat.value?.value) {
    values.push(currentOutputFormat.value.label || currentOutputFormat.value.value)
  }
  if (props.showDuration && (currentDuration.value?.label || currentDuration.value?.value)) {
    values.push(currentDuration.value.label || `${currentDuration.value.value}s`)
  }
  return values.join(' · ') || translateUi('uiMessages.m6abcd1436548')
})

const durationIndex = computed(() => {
  return Math.max(0, props.durationOptions.findIndex(option => String(option.value) === String(props.duration)))
})

function getAspectRatioClass(value) {
  return `ratio-${String(value || '').replace(':', '-')}`
}

function togglePanel(event) {
  event.stopPropagation()
  if (isOpen.value) {
    isOpen.value = false
    return
  }

  const trigger = event.currentTarget
  const rect = trigger?.getBoundingClientRect()
  openUpward.value = Boolean(rect && rect.bottom + 430 > window.innerHeight && rect.top > 430)
  isOpen.value = true
}

function selectAspectRatio(value) {
  emit('update:aspectRatio', value)
}

function selectResolution(value) {
  emit('update:resolution', value)
}

function selectQuality(value) {
  emit('update:quality', value)
}

function selectOutputFormat(value) {
  emit('update:outputFormat', value)
}

function selectDuration(value) {
  emit('update:duration', value)
}

function handleDurationSlider(event) {
  const index = Number(event.target.value)
  const option = props.durationOptions[index]
  if (option) selectDuration(option.value)
}

function handleDocumentMouseDown(event) {
  if (!rootRef.value?.contains(event.target)) {
    isOpen.value = false
  }
}

// 捕获阶段监听：节点配置面板会 stopPropagation mousedown，冒泡阶段收不到提示词等面板内点击；
// 捕获阶段在事件到达面板前触发，点击提示词/面板其他区域即可自动关闭参数弹层（视频/图片节点通用）
onMounted(() => document.addEventListener('mousedown', handleDocumentMouseDown, true))
onUnmounted(() => document.removeEventListener('mousedown', handleDocumentMouseDown, true))
</script>

<template>
  <div ref="rootRef" class="video-parameters-dropdown" @mousedown.stop @click.stop>
    <button
      type="button"
      class="video-parameters-trigger"
      :aria-expanded="isOpen"
      @click="togglePanel"
    >
      <span class="video-parameters-trigger-icon" aria-hidden="true"></span>
      <span class="video-parameters-trigger-label">{{ triggerLabel }}</span>
      <span class="video-parameters-trigger-arrow" :class="{ open: isOpen }" aria-hidden="true">⌃</span>
    </button>

    <Transition name="video-parameters-fade">
      <div
        v-if="isOpen"
        class="video-parameters-panel"
        :class="{ 'opens-upward': openUpward }"
      >
        <section v-if="qualityOptions.length > 0" class="video-parameters-section">
          <h3>{{ translateUi('uiMessages.m77ccdb7ba817') }}</h3>
          <div class="video-quality-grid">
            <button
              v-for="option in qualityOptions"
              :key="option.value"
              type="button"
              class="video-quality-option"
              :class="{ active: option.value === quality }"
              @click="selectQuality(option.value)"
            >
              {{ option.label || option.value }}
            </button>
          </div>
        </section>

        <section v-if="resolutionFirst && resolutionOptions.length > 0" class="video-parameters-section">
          <h3>{{ translateUi('uiMessages.m0e22652107f5') }}</h3>
          <div class="video-resolution-grid">
            <button
              v-for="option in resolutionOptions"
              :key="option.value"
              type="button"
              class="video-resolution-option"
              :class="{ active: option.value === resolution }"
              @click="selectResolution(option.value)"
            >
              {{ option.label || option.value }}
            </button>
          </div>
        </section>

        <section v-if="aspectRatios.length > 0" class="video-parameters-section">
          <h3>{{ translateUi('directorStudio.inspector.aspect') }}</h3>
          <div class="video-aspect-ratio-grid">
            <button
              v-for="option in aspectRatios"
              :key="option.value"
              type="button"
              class="video-aspect-ratio-option"
              :class="{ active: option.value === aspectRatio }"
              @click="selectAspectRatio(option.value)"
            >
              <span class="video-aspect-ratio-icon" :class="getAspectRatioClass(option.value)" aria-hidden="true"></span>
              <span>{{ option.displayLabel || option.value }}</span>
            </button>
          </div>
        </section>

        <section v-if="!resolutionFirst && resolutionOptions.length > 0" class="video-parameters-section">
          <h3>{{ translateUi('uiMessages.m0e22652107f5') }}</h3>
          <div class="video-resolution-grid">
            <button
              v-for="option in resolutionOptions"
              :key="option.value"
              type="button"
              class="video-resolution-option"
              :class="{ active: option.value === resolution }"
              @click="selectResolution(option.value)"
            >
              {{ option.label || option.value }}
            </button>
          </div>
        </section>

        <section v-if="outputFormatOptions.length > 0" class="video-parameters-section">
          <h3>{{ translateUi('uiMessages.m96ce1c39458a') }}</h3>
          <div class="video-quality-grid">
            <button
              v-for="option in outputFormatOptions"
              :key="option.value"
              type="button"
              class="video-quality-option"
              :class="{ active: option.value === outputFormat }"
              @click="selectOutputFormat(option.value)"
            >
              {{ option.label || option.value }}
            </button>
          </div>
        </section>

        <slot name="before-duration" />

        <section v-if="showDuration && durationOptions.length > 0" class="video-parameters-section">
          <h3>{{ translateUi('uiMessages.m4e0221b19771') }}</h3>
          <div v-if="durationOptions.length <= 6" class="video-duration-option-grid">
            <button
              v-for="option in durationOptions"
              :key="option.value"
              type="button"
              class="video-duration-option"
              :class="{ active: String(option.value) === String(duration) }"
              @click="selectDuration(option.value)"
            >
              {{ option.label || `${option.value}s` }}
            </button>
          </div>
          <div v-else class="video-duration-slider-row">
            <input
              type="range"
              :min="0"
              :max="durationOptions.length - 1"
              :value="durationIndex"
              step="1"
              :aria-label="translateUi('uiMessages.m4e0221b19771')"
              @input="handleDurationSlider"
            >
            <output>{{ currentDuration?.label || `${currentDuration?.value || ''}s` }}</output>
          </div>
        </section>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.video-parameters-dropdown {
  position: relative;
  z-index: 112;
}

.video-parameters-trigger {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 220px;
  min-height: 34px;
  gap: 8px;
  padding: 5px 10px;
  color: rgba(255, 255, 255, 0.94);
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  cursor: pointer;
}

.video-parameters-trigger:hover {
  background: rgba(255, 255, 255, 0.15);
  border-color: rgba(255, 255, 255, 0.18);
}

.video-parameters-trigger-icon {
  position: relative;
  width: 17px;
  height: 12px;
  flex: 0 0 auto;
  border: 1.5px solid currentColor;
  border-radius: 3px;
}

.video-parameters-trigger-label {
  overflow: hidden;
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video-parameters-trigger-arrow {
  flex: 0 0 auto;
  margin-left: 1px;
  color: rgba(255, 255, 255, 0.54);
  font-size: 11px;
  line-height: 1;
  transform: rotate(180deg);
  transition: transform 0.16s ease;
}

.video-parameters-trigger-arrow.open {
  transform: rotate(0deg);
}

.video-parameters-panel {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  width: min(360px, calc(100vw - 32px));
  padding: 18px 20px;
  background: #252525;
  border: 1px solid rgba(255, 255, 255, 0.11);
  border-radius: 18px;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.video-parameters-panel.opens-upward {
  top: auto;
  bottom: calc(100% + 8px);
}

.video-parameters-section + .video-parameters-section {
  margin-top: 16px;
}

.video-parameters-section h3 {
  margin: 0 0 9px;
  color: rgba(255, 255, 255, 0.57);
  font-size: 15px;
  font-weight: 700;
}

.video-aspect-ratio-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}

.video-aspect-ratio-option,
.video-resolution-option,
.video-quality-option,
.video-duration-option {
  color: rgba(255, 255, 255, 0.58);
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.2);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease;
}

.video-aspect-ratio-option:hover,
.video-resolution-option:hover,
.video-quality-option:hover,
.video-duration-option:hover {
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.42);
}

.video-aspect-ratio-option.active,
.video-resolution-option.active,
.video-quality-option.active,
.video-duration-option.active {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.09);
  border-color: rgba(255, 255, 255, 0.92);
}

.video-aspect-ratio-option {
  display: flex;
  min-height: 74px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 8px 3px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
}

.video-aspect-ratio-icon {
  display: block;
  border: 1.5px solid currentColor;
  border-radius: 3px;
}

.video-aspect-ratio-icon.ratio-16-9 { width: 22px; height: 13px; }
.video-aspect-ratio-icon.ratio-40-21 { width: 22px; aspect-ratio: 40 / 21; }
.video-aspect-ratio-icon.ratio-9-16 { width: 12px; height: 22px; }
.video-aspect-ratio-icon.ratio-1-1 { width: 17px; height: 17px; }
.video-aspect-ratio-icon.ratio-1-2 { width: 12px; height: 22px; }
.video-aspect-ratio-icon.ratio-2-1 { width: 22px; height: 12px; }
.video-aspect-ratio-icon.ratio-2-3 { width: 14px; height: 20px; }
.video-aspect-ratio-icon.ratio-3-2 { width: 20px; height: 14px; }
.video-aspect-ratio-icon.ratio-3-4 { width: 14px; height: 19px; }
.video-aspect-ratio-icon.ratio-4-3 { width: 19px; height: 14px; }
.video-aspect-ratio-icon.ratio-4-5 { width: 14px; height: 17px; }
.video-aspect-ratio-icon.ratio-5-4 { width: 17px; height: 14px; }
.video-aspect-ratio-icon.ratio-9-21 { width: 10px; height: 22px; }
.video-aspect-ratio-icon.ratio-1-4 { width: 6px; height: 24px; }
.video-aspect-ratio-icon.ratio-4-1 { width: 24px; height: 6px; }
.video-aspect-ratio-icon.ratio-1-8 { width: 3px; height: 24px; }
.video-aspect-ratio-icon.ratio-8-1 { width: 24px; height: 3px; }
.video-aspect-ratio-icon.ratio-21-9 { width: 22px; height: 10px; }

.video-resolution-grid,
.video-duration-option-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(74px, 1fr));
  gap: 8px;
}

.video-resolution-option,
.video-quality-option,
.video-duration-option {
  min-height: 42px;
  padding: 6px 10px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
}

.video-quality-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(74px, 1fr));
  gap: 8px;
}

.video-quality-option {
  min-height: 42px;
  padding: 6px 10px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
}

.video-duration-slider-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
}

.video-duration-slider-row input {
  width: 100%;
  height: 4px;
  accent-color: #2587d9;
  cursor: pointer;
}

.video-duration-slider-row output {
  min-width: 64px;
  padding: 7px 10px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 14px;
  font-weight: 700;
  text-align: center;
  background: rgba(255, 255, 255, 0.08);
  border-radius: 9px;
}

.video-parameters-fade-enter-active,
.video-parameters-fade-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.video-parameters-fade-enter-from,
.video-parameters-fade-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}

.opens-upward.video-parameters-fade-enter-from,
.opens-upward.video-parameters-fade-leave-to {
  transform: translateY(6px);
}
</style>

<!-- 白昼模式（画布浅色）适配：html 挂 canvas-theme-light 类时切换到浅色配色 -->
<style>
html.canvas-theme-light .video-parameters-trigger {
  color: rgba(0, 0, 0, 0.76);
  background: rgba(0, 0, 0, 0.05);
  border-color: rgba(0, 0, 0, 0.12);
}

html.canvas-theme-light .video-parameters-trigger:hover {
  background: rgba(0, 0, 0, 0.08);
  border-color: rgba(0, 0, 0, 0.18);
}

html.canvas-theme-light .video-parameters-trigger-arrow {
  color: rgba(0, 0, 0, 0.5);
}

html.canvas-theme-light .video-parameters-panel {
  background: #ffffff;
  border-color: rgba(0, 0, 0, 0.12);
}

html.canvas-theme-light .video-parameters-section h3,
html.canvas-theme-light .video-aspect-ratio-option,
html.canvas-theme-light .video-resolution-option,
html.canvas-theme-light .video-quality-option,
html.canvas-theme-light .video-duration-option {
  color: rgba(0, 0, 0, 0.56);
  border-color: rgba(0, 0, 0, 0.2);
}

html.canvas-theme-light .video-aspect-ratio-option:hover,
html.canvas-theme-light .video-resolution-option:hover,
html.canvas-theme-light .video-quality-option:hover,
html.canvas-theme-light .video-duration-option:hover {
  color: rgba(0, 0, 0, 0.85);
  background: rgba(0, 0, 0, 0.06);
  border-color: rgba(0, 0, 0, 0.35);
}

html.canvas-theme-light .video-aspect-ratio-option.active,
html.canvas-theme-light .video-resolution-option.active,
html.canvas-theme-light .video-quality-option.active,
html.canvas-theme-light .video-duration-option.active {
  color: rgba(0, 0, 0, 0.92);
  background: rgba(0, 0, 0, 0.04);
  border-color: rgba(0, 0, 0, 0.78);
}

html.canvas-theme-light .video-duration-slider-row input {
  accent-color: #1d4ed8;
}

html.canvas-theme-light .video-duration-slider-row output {
  color: rgba(0, 0, 0, 0.8);
  background: rgba(0, 0, 0, 0.06);
}
</style>
