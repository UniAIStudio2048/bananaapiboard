<script setup>
import { computed, onMounted, ref } from 'vue'
import { ArrowLeft, GraduationCap, Plus, Users } from '@lucide/vue'
import { t as translateUi, currentLanguage } from '@/i18n'
import { getMe } from '@/api/client'
import { eduApi } from '@/api/edu'
import { canOpenEduConsole } from '@/utils/eduEntry'
import EduClassDetail from '@/components/edu/EduClassDetail.vue'
import EduTeacherManager from '@/components/edu/EduTeacherManager.vue'
import EduStudentManager from '@/components/edu/EduStudentManager.vue'
import EduModal from '@/components/edu/EduModal.vue'
import '@/styles/canvas.css'
import '@/styles/canvas-chrome.css'
import '@/styles/edu-console.css'

const me = ref(null)
const loading = ref(true)
const error = ref('')
const classes = ref([])
const ownerPermanentPoints = ref(null)
const activeId = ref('')
const view = ref('class')
const creating = ref(false)
const form = ref({ name: '', budget: '' })
const createError = ref('')
const busy = ref(false)

const isOwner = computed(() => me.value?.edu?.role === 'owner')
const activeClass = computed(() => classes.value.find(item => item.id === activeId.value) || null)

async function loadClasses() {
  const result = await eduApi.classes()
  classes.value = result.classes || []
  ownerPermanentPoints.value = result.owner_permanent_points ?? null
  if (!classes.value.some(item => item.id === activeId.value)) activeId.value = classes.value[0]?.id || ''
}

function selectClass(id) { activeId.value = id; view.value = 'class' }

async function createClass() {
  busy.value = true
  createError.value = ''
  try {
    const created = await eduApi.createClass({ name: form.value.name, ...(isOwner.value && form.value.budget !== '' ? { budget_points: form.value.budget } : {}) })
    creating.value = false
    form.value = { name: '', budget: '' }
    await loadClasses()
    selectClass(created.id)
  } catch (e) { createError.value = e.message || translateUi('edu.genericError') } finally { busy.value = false }
}

async function onDeleted() { await loadClasses() }

onMounted(async () => {
  try {
    me.value = await getMe(true)
    // 与画布保持同一主题偏好
    document.documentElement.classList.toggle('canvas-theme-light', me.value?.preferences?.canvas?.theme === 'light')
    if (!canOpenEduConsole(me.value)) { error.value = translateUi('edu.forbidden'); return }
    await loadClasses()
  } catch (e) { error.value = e.message || translateUi('edu.genericError') } finally { loading.value = false }
})
</script>

<template>
  <div class="edu-page">
    <header class="edu-topbar">
      <RouterLink to="/canvas" class="edu-btn ghost"><ArrowLeft :size="15" aria-hidden="true" />{{ translateUi('edu.backToCanvas') }}</RouterLink>
      <div class="edu-title"><GraduationCap :size="17" aria-hidden="true" /><span>{{ translateUi('edu.title') }}<template v-if="me?.edu?.org_name"> · {{ me.edu.org_name }}</template></span></div>
      <span v-if="me?.edu" class="edu-role">
        {{ isOwner ? translateUi('edu.roleOwner') : translateUi('edu.roleTeacher') }}
        <span v-if="isOwner && ownerPermanentPoints !== null" class="edu-role-balance" aria-live="polite">
          {{ translateUi('edu.ownerPermanentPoints', { points: ownerPermanentPoints.toLocaleString(currentLanguage, { maximumFractionDigits: 2 }) }) }}
        </span>
      </span>
    </header>
    <p v-if="loading" class="edu-empty" role="status">{{ translateUi('edu.loading') }}</p>
    <div v-else-if="error" class="edu-join"><div class="edu-alert error" role="alert">{{ error }}</div></div>
    <div v-else class="edu-layout">
      <nav class="edu-aside" :aria-label="translateUi('edu.classes')">
        <div class="edu-aside-head">
          <span>{{ translateUi('edu.classes') }}</span>
          <button type="button" class="edu-icon-btn" :title="translateUi('edu.newClass')" :aria-label="translateUi('edu.newClass')" @click="creating = true; createError = ''"><Plus :size="15" aria-hidden="true" /></button>
        </div>
        <button v-for="item in classes" :key="item.id" type="button" class="edu-nav-item" :class="{ active: view === 'class' && item.id === activeId }" @click="selectClass(item.id)">
          <span>{{ item.name }}</span><small>{{ item.student_count }}</small>
        </button>
        <p v-if="!classes.length" class="edu-muted" style="padding: 4px 10px">{{ translateUi('edu.noClasses') }}</p>
        <div v-if="isOwner" class="edu-aside-foot">
          <button type="button" class="edu-nav-item" :class="{ active: view === 'teachers' }" @click="view = 'teachers'"><Users :size="15" aria-hidden="true" /><span>{{ translateUi('edu.teachersTab') }}</span></button>
          <button type="button" class="edu-nav-item" :class="{ active: view === 'students' }" @click="view = 'students'"><GraduationCap :size="15" aria-hidden="true" /><span>{{ translateUi('edu.studentsTab') }}</span></button>
        </div>
      </nav>
      <main class="edu-main">
        <EduTeacherManager v-if="isOwner && view === 'teachers'" @changed="loadClasses" />
        <EduStudentManager v-else-if="isOwner && view === 'students'" @changed="loadClasses" />
        <EduClassDetail v-else-if="activeClass" :class-info="activeClass" :is-owner="isOwner" @changed="loadClasses" @deleted="onDeleted" />
        <div v-else class="edu-empty">
          <p>{{ translateUi('edu.noClasses') }}</p>
          <button type="button" class="edu-btn primary" @click="creating = true"><Plus :size="15" aria-hidden="true" />{{ translateUi('edu.newClass') }}</button>
        </div>
      </main>
    </div>
    <EduModal v-if="creating" :title="translateUi('edu.newClass')" @close="creating = false">
      <div v-if="createError" class="edu-alert error" role="alert" style="margin-bottom: 12px">{{ createError }}</div>
      <div class="edu-field"><label for="edu-new-class">{{ translateUi('edu.className') }}</label><input id="edu-new-class" v-model="form.name" class="edu-input" maxlength="100" @keydown.enter="form.name.trim() && createClass()" /></div>
      <div v-if="isOwner" class="edu-field"><label for="edu-new-budget">{{ translateUi('edu.budget') }}</label><input id="edu-new-budget" v-model="form.budget" class="edu-input" type="number" min="0" step="0.01" /></div>
      <p v-if="isOwner" class="edu-muted">{{ translateUi('edu.budgetHint') }}</p>
      <template #footer>
        <button type="button" class="edu-btn" @click="creating = false">{{ translateUi('edu.cancel') }}</button>
        <button type="button" class="edu-btn primary" :disabled="busy || !form.name.trim()" @click="createClass">{{ translateUi('edu.confirm') }}</button>
      </template>
    </EduModal>
  </div>
</template>
