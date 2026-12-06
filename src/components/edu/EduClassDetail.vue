<script setup>
import { computed, ref, watch } from 'vue'
import { Ban, CircleCheck, Coins, Copy, Eye, KeyRound, Link, Pencil, ReceiptText, Trash2, Undo2, UserMinus, UserPlus, Users, X } from '@lucide/vue'
import { t as translateUi, currentLanguage } from '@/i18n'
import { apiRequest, persistAuthSession } from '@/api/client'
import { eduApi, newRequestId } from '@/api/edu'
import { startImpersonation } from '@/utils/eduImpersonation'
import EduModal from './EduModal.vue'

const props = defineProps({ classInfo: { type: Object, required: true }, isOwner: { type: Boolean, default: false } })
const emit = defineEmits(['changed', 'deleted'])

const students = ref([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const failures = ref([])
const search = ref('')
const selected = ref([])
const modal = ref(null) // { type, target }
const form = ref({})
const orgTeachers = ref([])
const candidates = ref([])
const invitations = ref([])
const createdLink = ref('')
const copied = ref(false)
const ledger = ref({ records: [], page: 1, total: 0 })

const points = value => Number(value || 0).toLocaleString(currentLanguage.value, { maximumFractionDigits: 2 })
const date = value => Number(value) ? new Date(Number(value)).toLocaleString(currentLanguage.value) : '—'
const budgetPercent = computed(() => {
  const budget = props.classInfo.budget_points
  if (budget === null || budget === undefined) return 0
  return budget > 0 ? Math.min(100, Math.round(props.classInfo.used_points / budget * 100)) : 100
})
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? students.value.filter(item => item.username.toLowerCase().includes(q) || (item.email || '').toLowerCase().includes(q)) : students.value
})
const allSelected = computed(() => filtered.value.length > 0 && filtered.value.every(item => selected.value.includes(item.id)))
const selectedNames = computed(() => students.value.filter(item => selected.value.includes(item.id)).map(item => item.username))
const addableTeachers = computed(() => orgTeachers.value.filter(item => !props.classInfo.teachers.some(teacher => teacher.id === item.id)))

function fail(e) { error.value = e?.message || translateUi('edu.genericError') }
function reset() { error.value = ''; notice.value = ''; failures.value = [] }
function open(type, target = null, values = {}) {
  reset()
  modal.value = { type, target }
  form.value = { request_id: newRequestId(), ...values }
}
function close() { modal.value = null; createdLink.value = ''; copied.value = false }
function studentStatus(item) {
  if (item.deletion_status === 'releasing') return { label: translateUi('edu.statusReleasing'), tone: 'warn' }
  if (item.disabled) return { label: translateUi('edu.statusDisabled'), tone: 'off' }
  return { label: translateUi('edu.statusActive'), tone: '' }
}
function summarize(results, nameOf) {
  const ok = results.filter(item => item.success).length
  failures.value = results.filter(item => !item.success).map(item => `${nameOf(item)}：${item.message || item.error}`)
  notice.value = translateUi('edu.batchResult', { ok, fail: results.length - ok })
}
const nameOfUser = item => students.value.find(student => student.id === item.user_id)?.username || item.user_id

async function load() {
  loading.value = true
  try {
    students.value = (await eduApi.students(props.classInfo.id)).students || []
    selected.value = selected.value.filter(id => students.value.some(item => item.id === id))
  } catch (e) { fail(e) } finally { loading.value = false }
}

async function run(work, { refresh = true, keepOpen = false } = {}) {
  busy.value = true
  error.value = ''
  try {
    await work()
    if (!keepOpen) close()
    if (refresh) { await load(); emit('changed') }
  } catch (e) { fail(e) } finally { busy.value = false }
}

function toggleAll() {
  selected.value = allSelected.value ? selected.value.filter(id => !filtered.value.some(item => item.id === id)) : [...new Set([...selected.value, ...filtered.value.map(item => item.id)])]
}

// ---- 班级 ----
const rename = () => run(() => eduApi.updateClass(props.classInfo.id, { name: form.value.name }), { refresh: false }).then(() => emit('changed'))
const saveBudget = () => run(() => eduApi.updateClass(props.classInfo.id, { budget_points: form.value.budget === '' || form.value.budget === undefined ? null : form.value.budget }), { refresh: false }).then(() => emit('changed'))
async function removeClass() {
  busy.value = true
  try { await eduApi.deleteClass(props.classInfo.id); close(); emit('deleted') } catch (e) { fail(e) } finally { busy.value = false }
}
async function openTeacherPicker() {
  open('teacher', null, { user_id: '' })
  try { orgTeachers.value = (await eduApi.teachers()).teachers || [] } catch (e) { fail(e) }
}
const addTeacher = () => run(() => eduApi.addClassTeacher(props.classInfo.id, form.value.user_id), { refresh: false }).then(() => emit('changed'))
const removeTeacher = teacher => run(() => eduApi.removeClassTeacher(props.classInfo.id, teacher.id), { refresh: false }).then(() => emit('changed'))

// ---- 学生 ----
function parseStudents(text) {
  return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const [username, password] = line.split(/[,，\t]/).map(part => part.trim())
    return password ? { username, password } : { username }
  })
}
async function createStudents() {
  const list = parseStudents(form.value.lines || '')
  busy.value = true
  reset()
  try {
    const result = await eduApi.createStudents(props.classInfo.id, {
      students: list,
      default_password: form.value.password,
      ...(form.value.amount ? { amount: form.value.amount } : {}),
      request_id: form.value.request_id
    })
    const ok = result.results.filter(item => item.success).length
    failures.value = result.results.filter(item => !item.success).map(item => `${item.username || '—'}：${item.message || item.error}`)
    notice.value = translateUi('edu.createResult', { ok, fail: result.results.length - ok })
    if (!failures.value.length) close()
    await load()
    emit('changed')
  } catch (e) { fail(e) } finally { busy.value = false }
}
async function openAddExisting() {
  open('add', null, { ids: [] })
  try { candidates.value = (await eduApi.candidates({ exclude_class_id: props.classInfo.id })).students || [] } catch (e) { fail(e) }
}
async function addExisting() {
  busy.value = true
  reset()
  try {
    const result = await eduApi.addStudents(props.classInfo.id, form.value.ids)
    summarize(result.results, nameOfUser)
    close()
    await load()
    emit('changed')
  } catch (e) { fail(e) } finally { busy.value = false }
}
const saveProfile = () => run(() => eduApi.updateStudent(modal.value.target.id, { username: form.value.username, email: form.value.email }))
const savePassword = () => run(() => eduApi.setPassword(modal.value.target.id, form.value.password), { refresh: false })
const toggleDisabled = item => run(() => eduApi.setDisabled(item.id, !item.owner_disabled))
const removeFromClass = () => run(() => eduApi.removeStudent(props.classInfo.id, modal.value.target.id))
const deleteAccount = () => run(() => eduApi.deleteStudent(modal.value.target.id))
async function openLedger(item, page = 1) {
  if (!modal.value || modal.value.type !== 'ledger') open('ledger', item)
  try { ledger.value = await eduApi.ledger(item.id, page) } catch (e) { fail(e) }
}
async function impersonate() {
  busy.value = true
  try {
    await startImpersonation({ studentId: modal.value.target.id, request: apiRequest, persistSession: persistAuthSession })
    window.location.assign('/canvas')
  } catch (e) { fail(e); busy.value = false }
}

// ---- 积分 ----
async function allocate() {
  busy.value = true
  reset()
  try {
    const expires = form.value.expires ? new Date(form.value.expires).getTime() : 0
    const result = await eduApi.allocate(props.classInfo.id, { user_ids: selected.value, amount: form.value.amount, expires_at: expires, request_id: form.value.request_id })
    summarize(result.results, nameOfUser)
    if (!failures.value.length) close()
    await load()
    emit('changed')
  } catch (e) { fail(e) } finally { busy.value = false }
}
async function revoke() {
  busy.value = true
  reset()
  try {
    const result = await eduApi.revoke(props.classInfo.id, { user_ids: selected.value, ...(form.value.amount ? { amount: form.value.amount } : {}), request_id: form.value.request_id })
    summarize(result.results, nameOfUser)
    if (!failures.value.length) close()
    await load()
    emit('changed')
  } catch (e) { fail(e) } finally { busy.value = false }
}

// ---- 邀请 ----
async function openInvites() {
  open('invite')
  try { invitations.value = (await eduApi.invitations(props.classInfo.id)).invitations || [] } catch (e) { fail(e) }
}
async function createInvite() {
  busy.value = true
  try {
    const created = await eduApi.createInvitation(props.classInfo.id)
    const url = new URL('/edu/join', window.location.origin)
    url.hash = new URLSearchParams({ code: created.code }).toString()
    createdLink.value = url.href
    copied.value = false
    invitations.value = (await eduApi.invitations(props.classInfo.id)).invitations || []
  } catch (e) { fail(e) } finally { busy.value = false }
}
async function copyLink() {
  try { await navigator.clipboard.writeText(createdLink.value); copied.value = true } catch { copied.value = false }
}
async function revokeInvite(invite) {
  try {
    await eduApi.revokeInvitation(props.classInfo.id, invite.id)
    invitations.value = invitations.value.filter(item => item.id !== invite.id)
  } catch (e) { fail(e) }
}

watch(() => props.classInfo.id, () => { selected.value = []; search.value = ''; close(); reset(); load() }, { immediate: true })
</script>

<template>
  <section class="edu-section">
    <div class="edu-card">
      <div class="edu-card-head">
        <h2>{{ classInfo.name }}</h2>
        <button type="button" class="edu-icon-btn" :title="translateUi('edu.rename')" :aria-label="translateUi('edu.rename')" @click="open('rename', null, { name: classInfo.name })"><Pencil :size="15" aria-hidden="true" /></button>
        <span class="edu-spacer" />
        <button type="button" class="edu-btn danger" @click="open('deleteClass')"><Trash2 :size="15" aria-hidden="true" />{{ translateUi('edu.deleteClass') }}</button>
      </div>
      <div class="edu-field">
        <label>{{ translateUi('edu.budget') }}</label>
        <div class="edu-toolbar" style="margin-bottom: 0">
          <span>{{ classInfo.budget_points === null ? translateUi('edu.budgetUnlimited', { used: points(classInfo.used_points) }) : translateUi('edu.budgetUsed', { used: points(classInfo.used_points), budget: points(classInfo.budget_points) }) }}</span>
          <button v-if="isOwner" type="button" class="edu-btn" @click="open('budget', null, { budget: classInfo.budget_points ?? '' })">{{ translateUi('edu.editBudget') }}</button>
        </div>
        <div v-if="classInfo.budget_points !== null" class="edu-meter" :class="{ full: budgetPercent >= 100 }" role="progressbar" :aria-valuenow="budgetPercent" aria-valuemin="0" aria-valuemax="100"><div :style="{ width: `${budgetPercent}%` }" /></div>
        <p class="edu-muted" style="margin: 0">{{ translateUi('edu.orgPointsHint') }}</p>
      </div>
      <div class="edu-field" style="margin-bottom: 0">
        <label>{{ translateUi('edu.classTeachers') }}</label>
        <div class="edu-chips">
          <span v-for="teacher in classInfo.teachers" :key="teacher.id" class="edu-chip">
            {{ teacher.username }}
            <button type="button" :title="translateUi('edu.remove')" :aria-label="translateUi('edu.remove')" @click="removeTeacher(teacher)"><X :size="12" aria-hidden="true" /></button>
          </span>
          <span v-if="!classInfo.teachers.length" class="edu-muted">{{ translateUi('edu.noClassTeachers') }}</span>
          <button type="button" class="edu-btn" @click="openTeacherPicker"><UserPlus :size="14" aria-hidden="true" />{{ translateUi('edu.addClassTeacher') }}</button>
        </div>
      </div>
    </div>

    <div class="edu-card">
      <div class="edu-card-head">
        <h3>{{ translateUi('edu.students') }} · {{ students.length }}</h3>
        <span class="edu-spacer" />
        <button type="button" class="edu-btn" @click="open('create', null, { lines: '', password: '', amount: '' })"><UserPlus :size="15" aria-hidden="true" />{{ translateUi('edu.createStudents') }}</button>
        <button type="button" class="edu-btn" @click="openAddExisting"><Users :size="15" aria-hidden="true" />{{ translateUi('edu.addExisting') }}</button>
        <button type="button" class="edu-btn" @click="openInvites"><Link :size="15" aria-hidden="true" />{{ translateUi('edu.invite') }}</button>
      </div>
      <div class="edu-toolbar">
        <input v-model="search" class="edu-input" type="search" :placeholder="translateUi('edu.searchStudents')" :aria-label="translateUi('edu.searchStudents')" />
        <span class="edu-muted">{{ translateUi('edu.selected', { count: selected.length }) }}</span>
        <span class="edu-spacer" />
        <button type="button" class="edu-btn primary" :disabled="!selected.length" @click="open('allocate', null, { amount: '', expires: '' })"><Coins :size="15" aria-hidden="true" />{{ translateUi('edu.allocate') }}</button>
        <button type="button" class="edu-btn" :disabled="!selected.length" @click="open('revoke', null, { amount: '' })"><Undo2 :size="15" aria-hidden="true" />{{ translateUi('edu.revoke') }}</button>
      </div>
      <div v-if="notice && !modal" class="edu-alert" role="status" style="margin-bottom: 12px">{{ notice }}<ul v-if="failures.length"><li v-for="item in failures" :key="item">{{ item }}</li></ul></div>
      <div v-if="error && !modal" class="edu-alert error" role="alert" style="margin-bottom: 12px">{{ error }}</div>
      <p v-if="loading && !students.length" class="edu-empty" role="status">{{ translateUi('edu.loading') }}</p>
      <p v-else-if="!students.length" class="edu-empty">{{ translateUi('edu.noStudents') }}</p>
      <div v-else class="edu-table-wrap">
        <table class="edu-table">
          <thead>
            <tr>
              <th><input type="checkbox" :checked="allSelected" :aria-label="translateUi('edu.selectAll')" @change="toggleAll" /></th>
              <th>{{ translateUi('edu.colStudent') }}</th>
              <th>{{ translateUi('edu.colSource') }}</th>
              <th>{{ translateUi('edu.colPoints') }}</th>
              <th>{{ translateUi('edu.colClassPoints') }}</th>
              <th>{{ translateUi('edu.colStatus') }}</th>
              <th style="text-align: right">{{ translateUi('edu.colActions') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in filtered" :key="item.id">
              <td><input v-model="selected" type="checkbox" :value="item.id" :aria-label="item.username" /></td>
              <td><div class="edu-name">{{ item.username }}</div><div class="edu-muted">{{ item.email }}</div></td>
              <td><span class="edu-tag">{{ item.source === 'invited' ? translateUi('edu.sourceInvited') : translateUi('edu.sourceCreated') }}</span></td>
              <td>{{ points(item.subuser_points + item.points + item.package_points) }}</td>
              <td>{{ points(item.class_allocated) }} / {{ points(item.class_remaining) }}</td>
              <td><span class="edu-tag" :class="studentStatus(item).tone">{{ studentStatus(item).label }}</span></td>
              <td>
                <div class="actions">
                  <button type="button" class="edu-icon-btn" :title="translateUi('edu.viewAsStudent')" :aria-label="translateUi('edu.viewAsStudent')" :disabled="item.disabled" @click="open('impersonate', item)"><Eye :size="15" aria-hidden="true" /></button>
                  <button type="button" class="edu-icon-btn" :title="translateUi('edu.edit')" :aria-label="translateUi('edu.edit')" @click="open('profile', item, { username: item.username, email: item.email })"><Pencil :size="15" aria-hidden="true" /></button>
                  <button type="button" class="edu-icon-btn" :title="translateUi('edu.password')" :aria-label="translateUi('edu.password')" @click="open('password', item, { password: '' })"><KeyRound :size="15" aria-hidden="true" /></button>
                  <button type="button" class="edu-icon-btn" :title="item.owner_disabled ? translateUi('edu.enable') : translateUi('edu.disable')" :aria-label="item.owner_disabled ? translateUi('edu.enable') : translateUi('edu.disable')" :disabled="busy" @click="toggleDisabled(item)">
                    <CircleCheck v-if="item.owner_disabled" :size="15" aria-hidden="true" /><Ban v-else :size="15" aria-hidden="true" />
                  </button>
                  <button type="button" class="edu-icon-btn" :title="translateUi('edu.ledger')" :aria-label="translateUi('edu.ledger')" @click="openLedger(item)"><ReceiptText :size="15" aria-hidden="true" /></button>
                  <button type="button" class="edu-icon-btn danger" :title="translateUi('edu.removeFromClass')" :aria-label="translateUi('edu.removeFromClass')" @click="open('remove', item)"><UserMinus :size="15" aria-hidden="true" /></button>
                  <button v-if="item.source !== 'invited'" type="button" class="edu-icon-btn danger" :title="translateUi('edu.deleteAccount')" :aria-label="translateUi('edu.deleteAccount')" @click="open('delete', item)"><Trash2 :size="15" aria-hidden="true" /></button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <EduModal v-if="modal" :title="{
      rename: translateUi('edu.rename'), budget: translateUi('edu.editBudget'), deleteClass: translateUi('edu.deleteClass'),
      teacher: translateUi('edu.addClassTeacher'), create: translateUi('edu.createStudents'), add: translateUi('edu.pickStudents'),
      invite: translateUi('edu.invite'), allocate: translateUi('edu.allocate'), revoke: translateUi('edu.revoke'),
      profile: translateUi('edu.edit'), password: translateUi('edu.password'), remove: translateUi('edu.removeFromClass'),
      delete: translateUi('edu.deleteAccount'), impersonate: translateUi('edu.viewAsStudent'), ledger: translateUi('edu.ledger')
    }[modal.type]" :wide="['create', 'invite', 'ledger'].includes(modal.type)" @close="close">
      <div v-if="error" class="edu-alert error" role="alert" style="margin-bottom: 12px">{{ error }}</div>
      <div v-if="notice && failures.length" class="edu-alert" role="status" style="margin-bottom: 12px">{{ notice }}<ul><li v-for="item in failures" :key="item">{{ item }}</li></ul></div>

      <template v-if="modal.type === 'rename'">
        <div class="edu-field"><label for="edu-class-name">{{ translateUi('edu.className') }}</label><input id="edu-class-name" v-model="form.name" class="edu-input" maxlength="100" /></div>
      </template>
      <template v-else-if="modal.type === 'budget'">
        <div class="edu-field"><label for="edu-budget">{{ translateUi('edu.budget') }}</label><input id="edu-budget" v-model="form.budget" class="edu-input" type="number" min="0" step="0.01" /></div>
        <p class="edu-muted">{{ translateUi('edu.budgetHint') }}</p>
      </template>
      <template v-else-if="modal.type === 'deleteClass'">{{ translateUi('edu.confirmDeleteClass', { name: classInfo.name }) }}</template>
      <template v-else-if="modal.type === 'teacher'">
        <p v-if="!addableTeachers.length" class="edu-muted">{{ translateUi('edu.noTeachers') }}</p>
        <select v-else v-model="form.user_id" class="edu-select" :aria-label="translateUi('edu.addClassTeacher')">
          <option value="" disabled>{{ translateUi('edu.addClassTeacher') }}</option>
          <option v-for="teacher in addableTeachers" :key="teacher.id" :value="teacher.id">{{ teacher.username }}</option>
        </select>
      </template>
      <template v-else-if="modal.type === 'create'">
        <div class="edu-field"><label for="edu-lines">{{ translateUi('edu.batchStudents') }}</label><textarea id="edu-lines" v-model="form.lines" class="edu-textarea" placeholder="student01&#10;student02,abc123" /></div>
        <p class="edu-muted">{{ translateUi('edu.batchHint') }}</p>
        <div class="edu-field"><label for="edu-default-password">{{ translateUi('edu.defaultPassword') }}</label><input id="edu-default-password" v-model="form.password" class="edu-input" type="text" autocomplete="new-password" /></div>
        <div class="edu-field"><label for="edu-initial-points">{{ translateUi('edu.initialPoints') }}</label><input id="edu-initial-points" v-model="form.amount" class="edu-input" type="number" min="0" step="0.01" /></div>
      </template>
      <template v-else-if="modal.type === 'add'">
        <p v-if="!candidates.length" class="edu-muted">{{ translateUi('edu.noCandidates') }}</p>
        <div v-else class="edu-check-list">
          <label v-for="item in candidates" :key="item.id"><input v-model="form.ids" type="checkbox" :value="item.id" /> <span class="edu-name">{{ item.username }}</span> <span class="edu-muted">{{ item.email }}</span></label>
        </div>
      </template>
      <template v-else-if="modal.type === 'invite'">
        <p class="edu-muted" style="margin-top: 0">{{ translateUi('edu.inviteHint') }}</p>
        <div v-if="createdLink" class="edu-field">
          <label>{{ translateUi('edu.inviteCreated') }}</label>
          <div class="edu-link-box"><input class="edu-input" :value="createdLink" readonly @focus="$event.target.select()" /><button type="button" class="edu-btn" @click="copyLink"><Copy :size="14" aria-hidden="true" />{{ copied ? translateUi('edu.copied') : translateUi('edu.copy') }}</button></div>
        </div>
        <button type="button" class="edu-btn primary" :disabled="busy" @click="createInvite"><Link :size="14" aria-hidden="true" />{{ translateUi('edu.createInvite') }}</button>
        <h4 class="edu-muted" style="margin: 16px 0 4px">{{ translateUi('edu.activeInvites') }}</h4>
        <p v-if="!invitations.length" class="edu-muted">{{ translateUi('edu.noInvites') }}</p>
        <div v-for="invite in invitations" :key="invite.id" class="edu-list-row">
          <span>{{ translateUi('edu.inviteMeta', { inviter: invite.inviter_name || '—', uses: invite.uses, expires: date(invite.expires_at) }) }}</span>
          <span class="edu-spacer" />
          <button type="button" class="edu-btn" @click="revokeInvite(invite)">{{ translateUi('edu.revokeInvite') }}</button>
        </div>
      </template>
      <template v-else-if="modal.type === 'allocate'">
        <p class="edu-muted" style="margin-top: 0">{{ selectedNames.join('、') }}</p>
        <div class="edu-field"><label for="edu-amount">{{ translateUi('edu.amountPerStudent') }}</label><input id="edu-amount" v-model="form.amount" class="edu-input" type="number" min="0.01" step="0.01" /></div>
        <div class="edu-field"><label for="edu-expires">{{ translateUi('edu.expiresAt') }}</label><input id="edu-expires" v-model="form.expires" class="edu-input" type="datetime-local" /></div>
        <p class="edu-muted">{{ translateUi('edu.orgPointsHint') }}</p>
      </template>
      <template v-else-if="modal.type === 'revoke'">
        <p class="edu-muted" style="margin-top: 0">{{ selectedNames.join('、') }}</p>
        <div class="edu-field"><label for="edu-revoke-amount">{{ translateUi('edu.revokeAmount') }}</label><input id="edu-revoke-amount" v-model="form.amount" class="edu-input" type="number" min="0.01" step="0.01" /></div>
      </template>
      <template v-else-if="modal.type === 'profile'">
        <div class="edu-field"><label for="edu-username">{{ translateUi('edu.username') }}</label><input id="edu-username" v-model="form.username" class="edu-input" maxlength="64" /></div>
        <div class="edu-field"><label for="edu-email">{{ translateUi('edu.email') }}</label><input id="edu-email" v-model="form.email" class="edu-input" type="email" maxlength="128" /></div>
      </template>
      <template v-else-if="modal.type === 'password'">
        <div class="edu-field"><label for="edu-password">{{ translateUi('edu.newPassword') }}</label><input id="edu-password" v-model="form.password" class="edu-input" type="text" autocomplete="new-password" minlength="6" /></div>
      </template>
      <template v-else-if="modal.type === 'remove'">
        {{ modal.target.source === 'invited' ? translateUi('edu.confirmRemoveInvited', { name: modal.target.username }) : translateUi('edu.confirmRemoveStudent', { name: modal.target.username }) }}
      </template>
      <template v-else-if="modal.type === 'delete'">{{ translateUi('edu.confirmDeleteStudent', { name: modal.target.username }) }}</template>
      <template v-else-if="modal.type === 'impersonate'">{{ translateUi('edu.confirmImpersonate', { name: modal.target.username }) }}</template>
      <template v-else-if="modal.type === 'ledger'">
        <p v-if="!ledger.records.length" class="edu-muted">{{ translateUi('edu.ledgerEmpty') }}</p>
        <table v-else class="edu-table">
          <tbody>
            <tr v-for="record in ledger.records" :key="record.id">
              <td class="edu-muted">{{ date(record.created_at) }}</td>
              <td>{{ record.memo || record.type }}</td>
              <td style="text-align: right">{{ record.value > 0 ? '+' : '' }}{{ points(record.value) }}</td>
            </tr>
          </tbody>
        </table>
        <div v-if="ledger.total > ledger.page_size" class="edu-toolbar" style="margin: 12px 0 0">
          <button type="button" class="edu-btn" :disabled="ledger.page <= 1" @click="openLedger(modal.target, ledger.page - 1)">{{ translateUi('edu.prevPage') }}</button>
          <button type="button" class="edu-btn" :disabled="ledger.page * ledger.page_size >= ledger.total" @click="openLedger(modal.target, ledger.page + 1)">{{ translateUi('edu.nextPage') }}</button>
        </div>
      </template>

      <template #footer>
        <button type="button" class="edu-btn" @click="close">{{ ['invite', 'ledger'].includes(modal.type) ? translateUi('edu.close') : translateUi('edu.cancel') }}</button>
        <button v-if="modal.type === 'rename'" type="button" class="edu-btn primary" :disabled="busy || !form.name?.trim()" @click="rename">{{ translateUi('edu.save') }}</button>
        <button v-else-if="modal.type === 'budget'" type="button" class="edu-btn primary" :disabled="busy" @click="saveBudget">{{ translateUi('edu.save') }}</button>
        <button v-else-if="modal.type === 'deleteClass'" type="button" class="edu-btn primary" :disabled="busy" @click="removeClass">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'teacher'" type="button" class="edu-btn primary" :disabled="busy || !form.user_id" @click="addTeacher">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'create'" type="button" class="edu-btn primary" :disabled="busy || !form.lines?.trim()" @click="createStudents">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'add'" type="button" class="edu-btn primary" :disabled="busy || !form.ids?.length" @click="addExisting">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'allocate'" type="button" class="edu-btn primary" :disabled="busy || !(Number(form.amount) > 0)" @click="allocate">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'revoke'" type="button" class="edu-btn primary" :disabled="busy" @click="revoke">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'profile'" type="button" class="edu-btn primary" :disabled="busy || !form.username?.trim()" @click="saveProfile">{{ translateUi('edu.save') }}</button>
        <button v-else-if="modal.type === 'password'" type="button" class="edu-btn primary" :disabled="busy || (form.password || '').length < 6" @click="savePassword">{{ translateUi('edu.save') }}</button>
        <button v-else-if="modal.type === 'remove'" type="button" class="edu-btn primary" :disabled="busy" @click="removeFromClass">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'delete'" type="button" class="edu-btn primary" :disabled="busy" @click="deleteAccount">{{ translateUi('edu.confirm') }}</button>
        <button v-else-if="modal.type === 'impersonate'" type="button" class="edu-btn primary" :disabled="busy" @click="impersonate">{{ translateUi('edu.confirm') }}</button>
      </template>
    </EduModal>
  </section>
</template>
