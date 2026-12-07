const headers = [
  ['用户名', '密码', '邮箱', '手机号', '学号'],
  ['username', 'password', 'email', 'phone', 'student number']
]

export function parseStudentRows(rows) {
  const students = []
  for (const [index, cells] of rows.entries()) {
    const row = index + 1
    const firstFive = Array.from({ length: 5 }, (_, column) => cells[column])
    if (firstFive.every(value => value == null || typeof value === 'string' && !value.trim())) continue
    if (!students.length && headers.some(header => header.every((label, column) => {
      const cell = String(firstFive[column] ?? '').trim().replace(/\s*[✳*]\uFE0F?$/u, '').toLowerCase()
      return label === cell
    }))) continue
    if (firstFive.some(value => value != null && typeof value !== 'string' && !(Number.isSafeInteger(value) && Math.abs(value) < 1e15))) {
      throw Object.assign(new Error('workbookCell'), { row })
    }
    const [username, password, email, phone, student_number] = firstFive.map((value, column) => {
      const text = String(value ?? '')
      return column === 1 ? text : text.trim()
    })
    if (!username) throw Object.assign(new Error('workbookUsername'), { row })
    if (!password.trim()) throw Object.assign(new Error('workbookPassword'), { row })
    students.push({ row, username, password, email, phone, student_number })
    if (students.length > 200) throw new Error('workbookLimit')
  }
  if (!students.length) throw new Error('workbookEmpty')
  return students
}

export async function readStudentWorkbook(file) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 2 * 1024 * 1024) throw new Error('workbookFormat')
  let rows
  try {
    const { default: readXlsxFile } = await import('read-excel-file')
    rows = await readXlsxFile(file, { trim: false })
  } catch { throw new Error('workbookReadError') }
  return parseStudentRows(rows)
}
