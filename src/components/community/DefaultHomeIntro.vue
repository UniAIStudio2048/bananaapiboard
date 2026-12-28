<template>
  <section aria-labelledby="default-home-heading" class="max-w-[1400px] mx-auto px-6 pt-4">
    <h1 id="default-home-heading" class="sr-only">{{ content.heading }}</h1>
    <nav aria-label="创作指南" class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-neutral-300">
      <a href="/guide/ai-4k-image">4K 高清生图</a>
      <a href="/guide/image-layer-separation">{{ layerFree ? '图像分层限时免费' : '图像分层' }}</a>
      <a href="/guide/ai-product-image">商品图制作</a>
      <a href="/guide/ai-comic">漫剧制作</a>
      <a href="/guide/nano-banana-pro-4k-price">4K 图片价格</a>
      <a href="/pricing">模型价格与积分</a>
    </nav>
    <details class="mt-2 text-sm">
      <summary class="cursor-pointer text-neutral-400 hover:text-white focus-visible:outline focus-visible:outline-offset-4">更多创作指南与常见问题</summary>
      <div class="mt-3 rounded-xl border border-neutral-800 bg-neutral-950 px-4 py-4 leading-7 text-neutral-400">
        <nav aria-label="更多指南" class="flex flex-wrap gap-x-5 text-neutral-300">
          <a href="/guide/nano-banana-china">国内使用指南</a>
          <a href="/guide/ai-infinite-canvas">无限画布入门</a>
          <a href="/guide/ai-storyboard">AI 分镜</a>
          <a href="/guide/character-consistency">角色一致性</a>
          <a href="/guide/ai-video-analysis">视频拉片</a>
          <a href="/guide/lovart-alternative">Lovart 平替</a>
          <a href="/guide/runninghub-alternative">RunningHub 平替</a>
          <a href="/guide/libtv-alternative">LibTV 平替</a>
          <a href="/guide/seedance-2-price">Seedance 2.0 价格</a>
          <a href="/docs">画布使用文档</a>
          <a href="/community/templates">探索工作流模板</a>
        </nav>
        <p class="mt-3 max-w-4xl">{{ content.description }}</p>
        <h2 class="mt-2 font-medium text-white">如何使用无限画布</h2>
        <ol class="mt-2 list-decimal space-y-1 pl-5">
          <li v-for="step in content.steps" :key="step">{{ step }}</li>
        </ol>
        <h2 class="mt-5 font-medium text-white">无限画布常见问题</h2>
        <div v-for="[question, answer] in content.faq" :key="question" class="mt-4">
          <h3 class="font-medium text-neutral-200">{{ question }}</h3>
          <p class="mt-1">{{ answer }}</p>
        </div>
      </div>
    </details>
  </section>
</template>

<script setup>
import { defaultHomeContent as content } from '@/utils/defaultHomeContent'

const layerFree = document.querySelector('meta[name="keywords"]')?.content.split(',').includes('图像分层限时免费')
</script>

<style scoped>
a:hover, a:focus-visible { color: white; text-decoration: underline; text-underline-offset: 4px; }
</style>
