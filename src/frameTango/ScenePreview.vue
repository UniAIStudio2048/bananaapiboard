<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpRight, Copy, X } from '@lucide/vue'
import { metrics } from './studioMetrics.js'
import { scenePrompts, sceneWorkflow } from './landing.js'

const props = defineProps({ scene: Object, media: Object, copy: Object, signedIn: Boolean, zh: Boolean })
const emit = defineEmits(['close'])
const router = useRouter()
const dialog = ref(null)
const edits = ref({})
const copied = ref(null)
const saving = ref(false)
const failed = ref(false)
const prompts = computed(() => scenePrompts(props.scene, edits.value))
function reset() {
  edits.value = Object.fromEntries(props.scene.variables.map(v => [v.key, v.value]))
}
reset()
Object.assign(edits.value, props.media.edits)
watch(prompts, () => { copied.value = null })
onMounted(() => dialog.value.showModal())
async function copyText(i) {
  try {
    await navigator.clipboard.writeText(prompts.value[i])
    copied.value = i
  } catch { copied.value = -1 }
}
async function create() {
  if (saving.value) return
  if (!props.signedIn) {
    // Keep edits on the source history entry for Back, and across the hard reload after login.
    // Only overrides cross the language boundary. Untouched defaults follow the new locale.
    const changes = props.scene.variables.filter(v => edits.value[v.key] !== v.value)
    const selection = { path: router.currentRoute.value.path, id: props.scene.id, edits: Object.fromEntries(changes.map(v => [v.key, edits.value[v.key]])) }
    router.options.history.replace(router.currentRoute.value.fullPath, { ftScene: selection })
    try {
      sessionStorage.setItem('ft-scene', JSON.stringify(selection))
    } catch { /* The selected template still survives in the redirect. */ }
    return router.push({ path: '/auth', state: { ftPreview: true }, query: { redirect: '/?scene=' + props.scene.id } })
  }
  saving.value = true
  failed.value = false
  try {
    const { saveWorkflow } = await import('@/api/canvas/workflow')
    const { workflow } = await saveWorkflow(sceneWorkflow(props.scene, prompts.value))
    if (!workflow?.id) throw new Error('Missing workflow ID')
    if (props.scene.id !== 'coast') metrics?.trackPublic('reuse', props.scene.id)
    await router.push({ path: '/canvas', query: { load: workflow.id } })
  } catch { failed.value = true }
  finally { saving.value = false }
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="scene-title" @close="emit('close')" @click.self="dialog.close()">
    <div class="dialog-inner">
      <div class="dialog-bar">
        <strong id="scene-title">{{ scene.title }}</strong>
        <button class="round" :aria-label="copy.ui.close" @click="dialog.close()"><X/></button>
      </div>
      <div class="editor">
        <aside>
          <video v-if="media.clip" controls playsinline muted loop preload="none" :poster="media.poster" :src="media.clip" :aria-label="scene.title"/>
          <img v-else :src="media.still || media.cover" :alt="scene.alt">
          <p class="category">{{ media.clip ? (zh ? '三维渲染' : '3D render') : copy.gallery.aiLabel }} · {{ scene.category }}</p>
          <p>{{ scene.caption }}</p>
          <h3>{{ copy.ui.steps }}</h3>
          <ol><li v-for="step in scene.steps" :key="step">{{ step }}</li></ol>
          <p>{{ scene.check }}</p>
          <figure v-if="media.still && media.clip">
            <img :src="media.still" loading="lazy" :alt="scene.alt">
            <figcaption class="category">{{ copy.gallery.aiLabel }} · {{ copy.gallery.label }}</figcaption>
          </figure>
        </aside>
        <div>
          <div class="buttons"><h3>{{ copy.ui.variables }}</h3><button class="inline-link" @click="reset">{{ copy.ui.reset }}</button></div>
          <label v-for="v in scene.variables" :key="v.key">{{ v.label }}
            <input v-model="edits[v.key]" maxlength="100" :placeholder="v.example">
          </label>
          <article v-for="(prompt, i) in prompts" :key="i">
            <h3>{{ i ? copy.ui.motionPrompt : copy.ui.prompt }}</h3>
            <p class="prompt">{{ prompt }}</p>
            <button class="inline-link" @click="copyText(i)"><Copy/>{{ copied === i ? copy.ui.copied : i ? copy.ui.copyMotion : copy.ui.copyPrompt }}</button>
          </article>
          <p v-if="copied === -1" role="alert">{{ copy.ui.copyError }}</p>
          <p class="fine">{{ zh ? '提示词为创作建议，并非原图生成记录。' : 'Suggested prompts for a new take, separate from the original artwork.' }} {{ copy.guide.beforeRun }}</p>
          <p v-if="failed" role="alert">{{ zh ? '创建失败，请检查登录状态并重试。' : 'Could not create a copy. Check your session and try again.' }}</p>
          <button class="pill gold" :disabled="saving" @click="create">
            {{ saving ? (zh ? '创建中…' : 'Creating…') : signedIn ? (zh ? '创建画布副本' : 'Create a canvas copy') : (zh ? '登录后创建画布副本' : 'Sign in to create a canvas copy') }}<ArrowUpRight/>
          </button>
        </div>
      </div>
    </div>
  </dialog>
</template>
