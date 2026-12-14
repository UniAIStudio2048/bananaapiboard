import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from '@vue/compiler-sfc'
import { computed, ref } from 'vue'
import { subuserExportDates } from '../utils/subuserExportDates.js'

const { descriptor } = parse(readFileSync(new URL('./SubuserPanel.vue', import.meta.url), 'utf8'))
const source = descriptor.scriptSetup.content.replace(/^import .*$/gm, '')

function setup() {
  const requests = []
  const downloads = []
  let total = 105
  const props = { parentId: '', async request(url, options) {
    requests.push({ url, options })
    if (options?.responseType === 'blob') {
      return new Blob(['workbook'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    }
    const query = new URL(url, 'http://localhost').searchParams
    const page = Number(query.get('page'))
    const first = (page - 1) * Number(query.get('page_size'))
    return { users: first < total ? [{ id: `first-${page}` }, { id: `second-${page}` }] : [], total }
  } }
  const ui = new Function('ref', 'computed', 'onMounted', 'defineProps', 'translateUi', 'triggerBlobDownload', 'subuserExportDates', `${source}; return {
    list, search, status, load, applyFilters, changeSort, togglePageSelection, toggleSelection,
    selectedIds, pageSelection, pageSize, changePageSize, exportAccounts, exportLedger, exportDialog
  }`)(ref, computed, () => {}, () => props, key => key, (_, filename) => downloads.push(filename), subuserExportDates)
  ui.exportDialog.value = { close() {} }
  return { ...ui, requests, downloads, setTotal: value => { total = value } }
}

test('sorting and page size requests reset the page while keeping cross-page selection', async () => {
  const ui = setup()
  await ui.load()
  ui.togglePageSelection(true)
  assert.equal(ui.pageSelection.value, 'all')
  await ui.load({ page: 2 })
  ui.toggleSelection('first-2', true)
  assert.equal(ui.pageSelection.value, 'some')
  assert.deepEqual([...ui.selectedIds.value], ['first-1', 'second-1', 'first-2'])

  await ui.changeSort('allocated_points')
  assert.equal(ui.list.value.page, 1)
  assert.equal(ui.list.value.sort_by, 'allocated_points')
  assert.equal(ui.list.value.sort_direction, 'asc')
  await ui.changeSort('allocated_points')
  assert.match(ui.requests.at(-1).url, /sort_direction=desc/)
  ui.pageSize.value = 50
  await ui.changePageSize()
  assert.match(ui.requests.at(-1).url, /page_size=50/)

  ui.togglePageSelection(false)
  assert.deepEqual([...ui.selectedIds.value], ['first-2'])
  ui.search.value = ' unsubmitted '
  await ui.load({ page: 2 })
  assert.equal(new URL(ui.requests.at(-1).url, 'http://localhost').searchParams.get('q'), '')
  ui.status.value = 'disabled'
  await ui.applyFilters()
  assert.equal(ui.list.value.page, 1)
  assert.equal(ui.list.value.q, 'unsubmitted')
  assert.equal(ui.list.value.status, 'disabled')
  assert.equal(ui.selectedIds.value.size, 0)

  await ui.load({ page: 2 })
  ui.setTotal(33)
  await ui.load()
  assert.equal(ui.list.value.page, 1)
  assert.match(ui.requests.at(-1).url, /page=1/)
})

test('a cross-page selection is sent with account and ledger exports, otherwise the existing filtered ledger export is used', async () => {
  const ui = setup()
  await ui.load()
  ui.toggleSelection('first-1', true)
  await ui.load({ page: 2 })
  ui.toggleSelection('second-2', true)
  await ui.exportAccounts()
  assert.deepEqual(ui.requests.at(-1), {
    url: '/api/subusers/account-export',
    options: { method: 'POST', body: { ids: ['first-1', 'second-2'] }, responseType: 'blob' }
  })
  await ui.exportLedger()
  const { url, options } = ui.requests.at(-1)
  assert.equal(url, '/api/subusers/ledger-export')
  assert.deepEqual(options.body.ids, ['first-1', 'second-2'])
  assert.equal(options.method, 'POST')
  assert.ok(Number(options.body.end) > Number(options.body.start))

  ui.selectedIds.value = new Set()
  await ui.exportLedger()
  assert.match(ui.requests.at(-1).url, /^\/api\/subusers\/ledger-export\?q=&status=/)
  assert.equal(ui.requests.at(-1).options.method, undefined)
  assert.equal(ui.downloads.length, 3)
})
