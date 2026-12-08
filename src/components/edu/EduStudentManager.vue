<script setup>
import { computed, onMounted, ref } from 'vue'
import { UserMinus } from '@lucide/vue'
import { currentLanguage, t as translateUi } from '@/i18n'
import { eduApi } from '@/api/edu'
import EduModal from './EduModal.vue'

const emit = defineEmits(['changed'])
const students = ref([])
const query = ref('')
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const removeError = ref('')
const confirming = ref(null)

const filtered = computed(() => {
  const text = query.value.trim().toLowerCase()
  return students.value.filter(student => student.username.toLowerCase().includes(text) || (student.email || '').toLowerCase().includes(text))
})
const points = value => Number(value).toLocaleString(currentLanguage.value, { maximumFractionDigits: 2 })

async function load() {
  try {
    students.value = (await eduApi.managedStudents()).students
  } catch (e) {
    error.value = e.message || translateUi('edu.genericError')
  } finally {
    loading.value = false
  }
}

function openRemoval(student) {
  removeError.value = ''
  confirming.value = student
}

function closeRemoval() {
  if (!busy.value) confirming.value = null
}

async function remove() {
  if (busy.value || !confirming.value) return
  busy.value = true
  removeError.value = ''
  try {
    await eduApi.removeOrgStudent(confirming.value.id)
    confirming.value = null
    await load()
    emit('changed')
  } catch (e) {
    removeError.value = e.message || translateUi('edu.genericError')
  } finally {
    busy.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="edu-section">
    <div class="edu-card">
      <div class="edu-card-head"><h2>{{ translateUi('edu.studentsTab') }}</h2></div>
      <div v-if="error" class="edu-alert error" role="alert">{{ error }}</div>
      <p v-else-if="loading" class="edu-empty" role="status">{{ translateUi('edu.loading') }}</p>
      <p v-else-if="!students.length" class="edu-empty">{{ translateUi('edu.noOrgStudents') }}</p>
      <template v-else>
        <div class="edu-toolbar">
          <input v-model="query" type="search" class="edu-input" :aria-label="translateUi('edu.searchStudents')" :placeholder="translateUi('edu.searchStudents')" />
        </div>
        <p v-if="!filtered.length" class="edu-empty">{{ translateUi('edu.noCandidates') }}</p>
        <div v-for="student in filtered" :key="student.id" class="edu-list-row edu-teacher-row">
          <span class="edu-name">{{ student.username }}</span>
          <span v-if="student.email" class="edu-muted">{{ student.email }}</span>
          <span class="edu-spacer" />
          <span class="edu-muted">{{ translateUi('edu.classCount', { count: student.class_count }) }}</span>
          <span class="edu-muted">{{ translateUi('edu.allocatedPointsLeft', { points: points(student.allocated_points) }) }}</span>
          <button type="button" class="edu-btn danger" :disabled="busy" @click="openRemoval(student)"><UserMinus :size="15" aria-hidden="true" />{{ translateUi('edu.removeFromOrg') }}</button>
        </div>
      </template>
    </div>
    <EduModal v-if="confirming" :title="translateUi('edu.removeFromOrg')" @close="closeRemoval">
      <p>{{ translateUi('edu.confirmRemoveOrgStudent', { name: confirming.username }) }}</p>
      <div v-if="removeError" class="edu-alert error" role="alert">{{ removeError }}</div>
      <template #footer>
        <button type="button" class="edu-btn" :disabled="busy" @click="closeRemoval">{{ translateUi('edu.cancel') }}</button>
        <button type="button" class="edu-btn primary" :disabled="busy" @click="remove">{{ translateUi('edu.confirm') }}</button>
      </template>
    </EduModal>
  </section>
</template>
