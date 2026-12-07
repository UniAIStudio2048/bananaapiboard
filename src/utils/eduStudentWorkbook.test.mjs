import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import readXlsxFile from 'read-excel-file/node'
import { parseStudentRows } from './eduStudentWorkbook.js'

const header = ['用户名✳️', '密码✳️', '邮箱', '手机号', '学号']

test('the downloadable workbook has the five supported columns and no example accounts', async () => {
  const file = await readFile(new URL('../../public/edu-student-import-template.xlsx', import.meta.url))
  const rows = await readXlsxFile(file)
  assert.deepEqual(rows[0], header)
  const instructions = await readXlsxFile(file, { sheet: '填写说明' })
  assert.match(instructions[2][0], /✳️.*必填/)
  assert.throws(() => parseStudentRows(rows), { message: 'workbookEmpty' })
})

test('workbook import accepts text identifiers, optional fields and headerless lists', () => {
  const row = [' alice ', '000007', 'a@example.com', 13800138000, '000123']
  assert.deepEqual(parseStudentRows([header, row, [null], ['bob', 'bob123']]), [
    { row: 2, username: 'alice', password: '000007', email: 'a@example.com', phone: '13800138000', student_number: '000123' },
    { row: 4, username: 'bob', password: 'bob123', email: '', phone: '', student_number: '' }
  ])
  assert.equal(parseStudentRows([row])[0].row, 1)
})

test('workbook import reports invalid rows and enforces the 200-student limit', () => {
  assert.throws(() => parseStudentRows([header, ['', 'secret']]), { message: 'workbookUsername', row: 2 })
  assert.throws(() => parseStudentRows([header, ['alice', '']]), { message: 'workbookPassword', row: 2 })
  assert.throws(() => parseStudentRows([header, ['alice', '', '', '', 1234567890123456]]), { message: 'workbookCell', row: 2 })
  assert.throws(() => parseStudentRows(Array.from({ length: 201 }, (_, index) => [`student-${index}`, 'secret'])), { message: 'workbookLimit' })
})
