import { apiRequest } from './client'

const send = (path, method = 'GET', body) => apiRequest(path, body === undefined ? { method } : { method, body })
const id = value => encodeURIComponent(value)
const query = params => {
  const search = new URLSearchParams(Object.entries(params || {}).filter(([, value]) => value !== undefined && value !== null && value !== ''))
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const eduApi = {
  teachers: () => send('/api/edu/teachers'),
  teacherCandidates: q => send(`/api/edu/teachers/candidates${query({ q })}`),
  addTeacher: userId => send('/api/edu/teachers', 'POST', { user_id: userId }),
  removeTeacher: userId => send(`/api/edu/teachers/${id(userId)}`, 'DELETE'),
  allocateTeacherPoints: (userId, body) => send(`/api/edu/teachers/${id(userId)}/allocations`, 'POST', body),
  managedStudents: () => send('/api/edu/org/students'),
  removeOrgStudent: userId => send(`/api/edu/org/students/${id(userId)}`, 'DELETE'),

  classes: () => send('/api/edu/classes'),
  createClass: body => send('/api/edu/classes', 'POST', body),
  updateClass: (classId, body) => send(`/api/edu/classes/${id(classId)}`, 'PATCH', body),
  deleteClass: classId => send(`/api/edu/classes/${id(classId)}`, 'DELETE'),
  classCandidates: (classId, role, q) => send(`/api/edu/classes/${id(classId)}/member-candidates${query({ role, q })}`),
  addClassTeacher: (classId, userId) => send(`/api/edu/classes/${id(classId)}/teachers`, 'POST', { user_id: userId }),
  removeClassTeacher: (classId, userId) => send(`/api/edu/classes/${id(classId)}/teachers/${id(userId)}`, 'DELETE'),

  students: (classId, params) => send(`/api/edu/classes/${id(classId)}/students${query(params)}`),
  createStudents: (classId, body) => send(`/api/edu/classes/${id(classId)}/students`, 'POST', body),
  addStudents: (classId, userIds) => send(`/api/edu/classes/${id(classId)}/students/add`, 'POST', { user_ids: userIds }),
  updateClassStudent: (classId, userId, body) => send(`/api/edu/classes/${id(classId)}/students/${id(userId)}`, 'PATCH', body),
  studentNotes: (classId, userId) => send(`/api/edu/classes/${id(classId)}/students/${id(userId)}/notes`),
  createStudentNote: (classId, userId, body) => send(`/api/edu/classes/${id(classId)}/students/${id(userId)}/notes`, 'POST', body),
  updateStudentNote: (classId, userId, noteId, content) => send(`/api/edu/classes/${id(classId)}/students/${id(userId)}/notes/${id(noteId)}`, 'PATCH', { content }),
  removeStudent: (classId, userId) => send(`/api/edu/classes/${id(classId)}/students/${id(userId)}`, 'DELETE'),
  allocate: (classId, body) => send(`/api/edu/classes/${id(classId)}/allocations`, 'POST', body),
  revoke: (classId, body) => send(`/api/edu/classes/${id(classId)}/revoke`, 'POST', body),

  setPassword: (userId, password) => send(`/api/edu/students/${id(userId)}/password`, 'POST', { password }),
  setDisabled: (userId, disabled) => send(`/api/edu/students/${id(userId)}/status`, 'PATCH', { disabled }),
  deleteStudent: userId => send(`/api/edu/students/${id(userId)}`, 'DELETE'),
  ledger: (userId, page = 1) => send(`/api/edu/students/${id(userId)}/ledger${query({ page })}`),

  invitations: classId => send(`/api/edu/classes/${id(classId)}/invitations`),
  createInvitation: classId => send(`/api/edu/classes/${id(classId)}/invitations`, 'POST', {}),
  revokeInvitation: (classId, invitationId) => send(`/api/edu/classes/${id(classId)}/invitations/${id(invitationId)}`, 'DELETE'),
  previewInvitation: code => send('/api/edu/invitations/preview', 'POST', { code }),
  acceptInvitation: code => send('/api/edu/invitations/accept', 'POST', { code })
}

export const newRequestId = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)
