<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Pencil } from '@lucide/vue'
import { t as translateUi, currentLanguage } from '@/i18n'
import { eduApi, newRequestId } from '@/api/edu'
import EduModal from './EduModal.vue'

const props = defineProps({
  classId: { type: String, required: true },
  student: { type: Object, required: true }
})
const emit = defineEmits(['close', 'saved'])

const notes = ref(null)
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const editor = ref(null)
const closeButton = ref(null)
const editing = ref(null)
const content = ref('')
const canSave = computed(() => {
  const text = content.value.trim()
  return !saving.value && (text.length > 0 || editing.value?.id === 'legacy') && editing.value?.content !== text
})
let requestId = newRequestId()
let opener

const formatDate = value => new Date(Number(value)).toLocaleString(currentLanguage.value)
const isoDate = value => new Date(Number(value)).toISOString()

async function load() {
  loading.value = true
  error.value = ''
  try {
    notes.value = (await eduApi.studentNotes(props.classId, props.student.id)).notes
  } catch (e) {
    error.value = e?.message || translateUi('edu.genericError')
  } finally {
    loading.value = false
  }
}

async function startEdit(note) {
  editing.value = note
  content.value = note.content
  error.value = ''
  await nextTick()
  editor.value?.focus()
}

function resetEditor() {
  editing.value = null
  content.value = ''
  requestId = newRequestId()
}

async function save() {
  if (!canSave.value) return
  const text = content.value.trim()
  saving.value = true
  error.value = ''
  try {
    const result = editing.value
      ? await eduApi.updateStudentNote(props.classId, props.student.id, editing.value.id, text)
      : await eduApi.createStudentNote(props.classId, props.student.id, { content: text, request_id: requestId })
    notes.value = result.notes
    resetEditor()
    emit('saved')
  } catch (e) {
    error.value = e?.message || translateUi('edu.genericError')
  } finally {
    saving.value = false
    await nextTick()
    editor.value?.focus()
  }
}

function close() {
  if (!saving.value) emit('close')
}

onMounted(() => {
  opener = document.activeElement
  closeButton.value?.focus()
  load()
})
onBeforeUnmount(() => opener?.focus())
</script>

<template>
  <EduModal :title="translateUi('edu.studentNotesTitle', { name: student.username })" @close="close">
    <div v-if="error" class="edu-alert error" role="alert">{{ error }}</div>
    <p v-if="loading" class="edu-muted" role="status">{{ translateUi('edu.loading') }}</p>
    <button v-else-if="!notes" type="button" class="edu-btn" @click="load">{{ translateUi('common.retry') }}</button>
    <template v-else>
      <form class="note-editor" @submit.prevent="save">
        <div class="edu-field">
          <label for="edu-note-content">{{ translateUi(editing ? 'edu.editRemark' : 'edu.addStudentNote') }}</label>
          <textarea id="edu-note-content" ref="editor" v-model="content" class="edu-textarea edu-remark-input" maxlength="500" :disabled="saving" />
        </div>
        <div class="note-actions">
          <button v-if="editing" type="button" class="edu-btn" :disabled="saving" @click="resetEditor">{{ translateUi('edu.cancel') }}</button>
          <button type="submit" class="edu-btn primary" :disabled="!canSave">{{ translateUi('edu.save') }}</button>
        </div>
      </form>
      <p v-if="!notes.length" class="edu-muted">{{ translateUi('edu.noStudentNotes') }}</p>
      <ul v-else class="note-list">
        <li v-for="note in notes" :key="note.id">
          <div class="note-heading">
            <div class="edu-muted">
              <time v-if="note.created_at" :datetime="isoDate(note.created_at)">{{ formatDate(note.created_at) }}</time>
              <span v-else-if="!note.updated_at">{{ translateUi('edu.noteWithoutDate') }}</span>
              <time v-if="note.updated_at && note.updated_at !== note.created_at" :datetime="isoDate(note.updated_at)">
                {{ translateUi('edu.noteEditedAt', { date: formatDate(note.updated_at) }) }}
              </time>
            </div>
            <button type="button" class="edu-icon-btn" :title="translateUi('edu.editRemark')" :aria-label="translateUi('edu.editRemark')" :disabled="saving" @click="startEdit(note)">
              <Pencil :size="15" aria-hidden="true" />
            </button>
          </div>
          <p>{{ note.content }}</p>
        </li>
      </ul>
    </template>
    <template #footer>
      <button ref="closeButton" type="button" class="edu-btn" :disabled="saving" @click="close">{{ translateUi('edu.close') }}</button>
    </template>
  </EduModal>
</template>

<style scoped>
.note-editor { margin-top: 8px; }
.note-editor .edu-textarea:focus-visible { outline: 2px solid var(--canvas-chrome-strong); outline-offset: 1px; }
.note-actions { display: flex; justify-content: flex-end; gap: 8px; }
.note-list { list-style: none; margin: 12px 0 0; padding: 0; }
.note-list li { padding: 8px 0 12px; border-top: 1px solid var(--canvas-chrome-border); }
.note-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.note-heading time { display: block; }
.note-list p { margin: 2px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
