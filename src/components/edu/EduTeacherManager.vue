<script setup>
import { onMounted, ref } from 'vue'
import { Coins, UserPlus, UserMinus } from '@lucide/vue'
import { currentLanguage, t as translateUi } from '@/i18n'
import { eduApi, newRequestId } from '@/api/edu'
import EduAccountPicker from './EduAccountPicker.vue'
import EduModal from './EduModal.vue'

const emit = defineEmits(['changed'])
const teachers = ref([])
const accounts = ref([])
const pickerKey = ref(0)
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const confirming = ref(null)
const allocation = ref(null)
const allocationError = ref('')
const notice = ref('')

async function load() {
  loading.value = true
  try { teachers.value = (await eduApi.teachers()).teachers || [] }
  catch (e) { error.value = e.message || translateUi('edu.genericError') }
  finally { loading.value = false }
}

async function add() {
  if (busy.value || !accounts.value.length) return
  busy.value = true
  error.value = ''
  try {
    await eduApi.addTeacher(accounts.value[0].id)
    accounts.value = []
    pickerKey.value++
    await load()
    emit('changed')
  } catch (e) { error.value = e.message || translateUi('edu.genericError') } finally { busy.value = false }
}

async function remove() {
  const teacher = confirming.value
  busy.value = true
  error.value = ''
  try {
    await eduApi.removeTeacher(teacher.id)
    confirming.value = null
    await load()
    emit('changed')
  } catch (e) { error.value = e.message || translateUi('edu.genericError') } finally { busy.value = false }
}

function openAllocation(teacher) {
  notice.value = ''
  allocationError.value = ''
  allocation.value = { teacher, amount: '', request_id: newRequestId() }
}

function closeAllocation() {
  if (!busy.value) allocation.value = null
}

async function allocatePoints() {
  if (!allocation.value || busy.value) return
  const { teacher, amount, request_id } = allocation.value
  busy.value = true
  allocationError.value = ''
  try {
    const result = await eduApi.allocateTeacherPoints(teacher.id, { amount, request_id })
    allocation.value = null
    notice.value = translateUi('edu.teacherPointsAllocated', {
      name: teacher.username,
      points: result.amount.toLocaleString(currentLanguage.value, { maximumFractionDigits: 2 })
    })
    await load()
    emit('changed')
  } catch (e) { allocationError.value = e.message || translateUi('edu.genericError') } finally { busy.value = false }
}

onMounted(load)
</script>

<template>
  <section class="edu-section">
    <div class="edu-card">
      <div class="edu-card-head"><h2>{{ translateUi('edu.teachersTab') }}</h2></div>
      <form class="edu-teacher-search" @submit.prevent="add">
        <EduAccountPicker :key="pickerKey" v-model="accounts" role="teacher" :disabled="busy">
          <template #action>
            <button type="submit" class="edu-btn primary" :disabled="busy || !accounts.length"><UserPlus :size="15" aria-hidden="true" />{{ translateUi('edu.addTeacher') }}</button>
          </template>
        </EduAccountPicker>
      </form>
      <p class="edu-muted">{{ translateUi('edu.teacherHint') }}</p>
      <div v-if="error" class="edu-alert error" role="alert">{{ error }}</div>
      <div v-if="notice" class="edu-alert" role="status">{{ notice }}</div>
      <p v-if="loading" class="edu-empty" role="status">{{ translateUi('edu.loading') }}</p>
      <p v-else-if="!teachers.length" class="edu-empty">{{ translateUi('edu.noTeachers') }}</p>
      <div v-else>
        <div v-for="teacher in teachers" :key="teacher.id" class="edu-list-row edu-teacher-row">
          <span class="edu-name">{{ teacher.username }}</span>
          <span class="edu-muted">{{ teacher.email }}</span>
          <span class="edu-spacer" />
          <span class="edu-muted">{{ translateUi('edu.classCount', { count: teacher.class_count }) }}</span>
          <span class="edu-muted">{{ translateUi('edu.allocatedPointsLeft', { points: Number(teacher.allocated_points || 0).toLocaleString(currentLanguage, { maximumFractionDigits: 2 }) }) }}</span>
          <button type="button" class="edu-btn" :disabled="busy" @click="openAllocation(teacher)"><Coins :size="15" aria-hidden="true" />{{ translateUi('edu.allocate') }}</button>
          <button type="button" class="edu-icon-btn danger" :disabled="busy" :title="translateUi('edu.removeFromOrg')" :aria-label="translateUi('edu.removeFromOrg')" @click="confirming = teacher"><UserMinus :size="15" aria-hidden="true" /></button>
        </div>
      </div>
    </div>
    <EduModal v-if="confirming" :title="translateUi('edu.removeFromOrg')" @close="confirming = null">
      {{ translateUi('edu.confirmRemoveTeacher', { name: confirming.username }) }}
      <template #footer>
        <button type="button" class="edu-btn" @click="confirming = null">{{ translateUi('edu.cancel') }}</button>
        <button type="button" class="edu-btn primary" :disabled="busy" @click="remove">{{ translateUi('edu.confirm') }}</button>
      </template>
    </EduModal>
    <EduModal v-if="allocation" :title="translateUi('edu.allocateTeacherTitle', { name: allocation.teacher.username })" @close="closeAllocation">
      <form id="edu-teacher-allocation" @submit.prevent="allocatePoints">
        <div class="edu-field">
          <label for="edu-teacher-amount">{{ translateUi('edu.allocate') }}</label>
          <input id="edu-teacher-amount" v-model="allocation.amount" class="edu-input" type="number" min="0.01" step="0.01" required :disabled="busy" />
        </div>
        <p class="edu-muted">{{ translateUi('edu.teacherPointsHint') }}</p>
        <div v-if="allocationError" class="edu-alert error" role="alert">{{ allocationError }}</div>
      </form>
      <template #footer>
        <button type="button" class="edu-btn" :disabled="busy" @click="closeAllocation">{{ translateUi('edu.cancel') }}</button>
        <button form="edu-teacher-allocation" type="submit" class="edu-btn primary" :disabled="busy || !(Number(allocation.amount) > 0)">{{ translateUi('edu.confirm') }}</button>
      </template>
    </EduModal>
  </section>
</template>
