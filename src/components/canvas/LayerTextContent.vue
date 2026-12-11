<script setup>
import { ref, watchEffect } from 'vue'
import { LAYER_TEXT_FONTS, loadLayerTextFont, paintLayerText } from '@/utils/layerText.js'

const props = defineProps({ layer: { type: Object, required: true } })
const canvasRef = ref(null)

watchEffect(onCleanup => {
  const canvas = canvasRef.value
  const { width, height, text, fontFamily, color } = props.layer
  if (!canvas) return
  const scale = Math.min(1, 1024 / Math.max(width, height))
  const pixelWidth = Math.max(1, Math.round(width * scale))
  const pixelHeight = Math.max(1, Math.round(height * scale))
  if (canvas.width !== pixelWidth) canvas.width = pixelWidth
  if (canvas.height !== pixelHeight) canvas.height = pixelHeight
  const context = canvas.getContext('2d')
  if (!context) return
  const layer = { text, fontFamily, color }
  paintLayerText(context, layer, fontFamily || LAYER_TEXT_FONTS[0].family)
  let current = true
  onCleanup(() => { current = false })
  loadLayerTextFont(layer).then(family => {
    if (current) paintLayerText(context, layer, family)
  }).catch(() => {})
})
</script>

<template>
  <canvas ref="canvasRef" class="layer-text-content" aria-hidden="true" />
</template>

<style scoped>
.layer-text-content { display: block; width: 100%; height: 100%; pointer-events: none; }
</style>
