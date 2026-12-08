<script setup>
import { computed, onMounted, ref, useId, watch } from 'vue'
import { t as translateUi } from '@/i18n'
import { eduApi } from '@/api/edu'

const props = defineProps({
  role: { type: String, required: true },
  classId: { type: String, default: '' },
  autofocus: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false }
})
const selected = defineModel({ type: Array, required: true })
const searchInput = ref(null)
const groupName = useId()
const query = ref('')
const matches = ref([])
const loading = ref(false)
const error = ref('')
const hasMore = ref(false)
const multiple = computed(() => props.role === 'student')
const searchLabel = computed(() => translateUi(props.role === 'teacher' ? 'edu.teacherLogin' : 'edu.searchStudents'))
const keyword = computed(() => query.value.trim())
const canSearch = computed(() => [...keyword.value].length >= 3)
const browseTeachers = computed(() => props.role === 'teacher' && Boolean(props.classId) && !keyword.value)
const selectedIds = computed(() => new Set(selected.value.map(item => item.id)))
const options = computed(() => [...selected.value, ...matches.value.filter(item => !selectedIds.value.has(item.id))])
const statusKey = computed(() => {
  if (loading.value) return 'edu.loading'
  if (browseTeachers.value) return matches.value.length ? 'edu.browseOrgTeachers' : 'edu.noOrgTeachersToAssign'
  if (!canSearch.value) return 'edu.searchMinimum'
  if (hasMore.value) return 'edu.moreCandidates'
  return matches.value.length ? '' : 'edu.noCandidates'
})

watch(keyword, (value, _, onCleanup) => {
  matches.value = []
  error.value = ''
  hasMore.value = false
  loading.value = canSearch.value || browseTeachers.value
  if (!loading.value) return

  let active = true
  const timer = setTimeout(async () => {
    try {
      const result = props.classId
        ? await eduApi.classCandidates(props.classId, props.role, value)
        : await eduApi.teacherCandidates(value)
      if (active) {
        matches.value = result.users || []
        hasMore.value = result.has_more
      }
    } catch (e) {
      if (active) error.value = e.message || translateUi('edu.genericError')
    } finally {
      if (active) loading.value = false
    }
  }, browseTeachers.value ? 0 : 250)
  onCleanup(() => { active = false; clearTimeout(timer) })
}, { immediate: true })

function select(item, checked) {
  if (!multiple.value) selected.value = [item]
  else if (checked) selected.value = [...selected.value, item]
  else selected.value = selected.value.filter(current => current.id !== item.id)
}

onMounted(() => {
  if (props.autofocus) searchInput.value.focus()
})
</script>

<template>
  <div class="edu-account-picker">
    <div class="edu-account-picker-search">
      <input ref="searchInput" v-model="query" class="edu-input" type="search" :placeholder="searchLabel" :aria-label="searchLabel" autocomplete="off" maxlength="128" :disabled="disabled" @keydown.enter.prevent />
      <slot name="action" />
    </div>
    <p v-if="error" class="edu-alert error" role="alert">{{ error }}</p>
    <p v-else-if="statusKey" class="edu-muted" role="status">
      {{ translateUi(statusKey) }}
    </p>
    <div v-if="options.length" class="edu-check-list" role="group" :aria-label="searchLabel">
      <label v-for="item in options" :key="item.id">
        <input :type="multiple ? 'checkbox' : 'radio'" :name="groupName" :checked="selectedIds.has(item.id)" :disabled="disabled || (multiple && selected.length >= 200 && !selectedIds.has(item.id))" @change="select(item, $event.target.checked)" />
        <span class="edu-account-picker-identity"><span class="edu-name">{{ item.username }}</span><span v-if="item.email" class="edu-muted">{{ item.email }}</span></span>
      </label>
    </div>
    <p v-if="multiple && selected.length" class="edu-muted" role="status">{{ translateUi('edu.selected', { count: selected.length }) }}</p>
  </div>
</template>
