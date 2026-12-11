<script setup>
import { computed } from 'vue'
import LayerTextContent from './LayerTextContent.vue'
import { isEditableTextLayer, layerContentStyle, layerPercentStyle } from '@/utils/layerComposition.js'

// 图层分离节点的实时排版预览：按百分比定位，随节点尺寸缩放，与 object-fit: contain 的原图对齐
const props = defineProps({
  composition: { type: Object, required: true }
})

const width = computed(() => Number(props.composition.width) || 1)
const height = computed(() => Number(props.composition.height) || 1)
const visibleLayers = computed(() => (props.composition.layers || []).filter(layer => layer.visible !== false && (layer.url || isEditableTextLayer(layer))))
</script>

<template>
  <div class="lcp-root" aria-hidden="true">
    <div class="lcp-frame" :style="{ aspectRatio: `${width} / ${height}`, width: `min(100cqw, calc(100cqh * ${width / height}))` }">
      <img
        v-if="composition.background?.url && composition.background.visible !== false"
        class="lcp-background"
        :src="composition.background.url"
        alt=""
        draggable="false"
      />
      <div
        v-for="(layer, index) in visibleLayers"
        :key="layer.id"
        class="lcp-layer"
        :style="layerPercentStyle(layer, index, width, height)"
      >
        <LayerTextContent v-if="isEditableTextLayer(layer)" :layer="layer" :style="layerContentStyle(layer)" />
        <img v-else :src="layer.url" :style="layerContentStyle(layer)" alt="" draggable="false" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.lcp-root { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center; pointer-events: none; overflow: hidden; border-radius: inherit; container-type: size; }
.lcp-frame { position: relative; flex: none; overflow: hidden;
  background: repeating-conic-gradient(rgba(128, 128, 128, 0.18) 0% 25%, transparent 0% 50%) 50% / 12px 12px; }
.lcp-background { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; }
.lcp-layer { position: absolute; transform-origin: center center; }
.lcp-layer img { display: block; width: 100%; height: 100%; object-fit: fill; }
</style>
