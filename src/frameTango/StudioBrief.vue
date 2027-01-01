<script setup>
import { computed, ref } from 'vue'
import { ArrowUpRight, Copy, Plus } from '@lucide/vue'

const props = defineProps({ page: Object, cover: String, clip: String, poster: String })
defineEmits(['preview'])
const { zh, workflow: exercise, scene, imageToVideo: i2v } = props.page
const copied = ref('')
async function copyExample() {
  try {
    await navigator.clipboard.writeText(i2v.example)
    copied.value = zh ? '已复制' : 'Copied'
  } catch { copied.value = zh ? '请手动复制上方文字' : 'Select the text above to copy it' }
}
const edits = ref({})
const fill = template => template.replace(/{{(\w+)}}/g, (_, key) =>
  edits.value[key]?.trim() || exercise.variables.find(v => v.key === key).value)
const prompts = computed(() => [exercise.promptTemplate, exercise.motionPromptTemplate].filter(Boolean).map(fill))
</script>

<template>
  <main class="wrap studio-section brief">
    <section class="brief-intro">
      <div>
        <p class="eyebrow">{{ scene ? scene.category : (zh ? '商品广告' : 'Product film') }}</p>
        <h1>{{ page.h1 }}</h1>
        <p class="sub">{{ page.answer }}</p>
        <p class="fine">{{ page.notice }}</p>
        <div v-if="scene" class="buttons">
          <button class="pill gold" @click="$emit('preview', scene.id)">{{ zh ? '预览模板' : 'Preview template' }}<ArrowUpRight/></button>
          <RouterLink class="pill" :to="page.cta.href">{{ page.cta.label }}</RouterLink>
        </div>
        <p v-if="scene" class="fine">{{ zh ? '预览时可编辑变量、复制提示词，登录后可创建画布副本。' : 'Edit variables and copy prompts in the preview. Sign in to create a canvas copy.' }}</p>
        <a v-else class="pill gold" :href="page.cta.href">{{ page.cta.label }}<ArrowUpRight/></a>
      </div>
      <figure v-if="scene">
        <img :src="cover" :alt="scene.alt" width="1024" height="1280">
        <figcaption>{{ zh ? 'AI 概念图' : 'AI concept art' }}</figcaption>
      </figure>
      <figure v-else-if="clip">
        <video controls playsinline muted preload="none" :poster="poster" :src="clip"/>
        <figcaption>{{ zh ? '独立 Blender 渲染 · 仅供布光参考' : 'Independent Blender render · Lighting reference' }}</figcaption>
      </figure>
    </section>
    <article class="reading">
      <h2 id="steps">{{ zh ? '创作步骤' : 'Plan the shot' }}</h2>
      <ol><li v-for="step in page.steps" :key="step">{{ step }}</li></ol>
      <p>{{ page.modelConditions }}</p>
      <template v-if="i2v">
        <h2 id="image-to-video">{{ i2v.heading }}</h2>
        <p>{{ i2v.answer }}</p>
        <ol><li v-for="step in i2v.steps" :key="step">{{ step }}</li></ol>
        <blockquote>{{ i2v.example }}</blockquote>
        <button v-if="page.id === 'product'" class="inline-link" @click="copyExample"><Copy/>{{ copied || (zh ? '复制单镜指令' : 'Copy shot direction') }}</button>
      </template>
      <p v-if="page.example">{{ page.example }}</p>
      <section class="practice">
        <h2>{{ zh ? '提示词练习' : 'Prompt exercise' }}</h2>
        <p>{{ exercise.inputs.join(' ') }} {{ exercise.connection }}</p>
        <div v-if="!scene" class="fields">
          <label v-for="v in exercise.variables" :key="v.key">{{ v.label }}
            <input maxlength="100" :value="edits[v.key] ?? v.value" @input="edits[v.key] = $event.target.value">
          </label>
          <button class="inline-link" @click="edits = {}">{{ zh ? '重置' : 'Reset' }}</button>
          <span>{{ zh ? '只改写文字，不会提交生成。' : 'Edits change the text only. No request is submitted.' }}</span>
        </div>
        <template v-for="(prompt,i) in prompts" :key="i">
          <h3>{{ i ? (zh ? '动态提示词' : 'Motion prompt') : (zh ? '画面提示词' : 'Scene prompt') }}</h3>
          <blockquote>{{ prompt }}</blockquote>
        </template>
        <template v-if="page.shots">
          <h3>{{ zh ? '8 秒剪辑计划 · 时间为剪辑目标' : 'Eight-second edit · Target timings' }}</h3>
          <section v-for="shot in page.shots" :key="shot.startSeconds">
            <strong>{{ shot.startSeconds }}–{{ shot.endSeconds }}s · {{ shot.framing }}</strong>
            <p>{{ fill(shot.motionPromptTemplate) }} {{ shot.check }}</p>
          </section>
        </template>
        <p>{{ exercise.expected }}</p>
        <ul><li v-for="line in exercise.mistakes" :key="line">{{ line }}</li></ul>
      </section>
      <p>{{ page.privacy }}</p>
      <h2>{{ zh ? '常见问题' : 'Questions' }}</h2>
      <details v-for="item in page.faq" :key="item.q"><summary>{{ item.q }}<Plus/></summary><p>{{ item.a }}</p></details>
      <div class="links">
        <RouterLink v-for="link in page.links" :key="link.href" :to="link.href">{{ link.label }}<ArrowUpRight/></RouterLink>
      </div>
    </article>
  </main>
</template>
