import assert from 'node:assert/strict'
import test from 'node:test'
import { subuserExportDates } from './subuserExportDates.js'

process.env.TZ = 'America/Chicago'

test('monthly export uses local calendar boundaries, including leap days and year rollover', () => {
  assert.deepEqual(subuserExportDates('month', '2024-02'), {
    start: Date.parse('2024-02-01T00:00:00-06:00'),
    end: Date.parse('2024-03-01T00:00:00-06:00'),
    label: '2024-02'
  })
  assert.equal(subuserExportDates('month', '2025-12').end, Date.parse('2026-01-01T00:00:00-06:00'))
})

test('custom dates include the entire end day even when the clocks change', () => {
  const range = subuserExportDates('custom', '2026-03-08', '2026-03-08')
  assert.equal(range.start, Date.parse('2026-03-08T00:00:00-06:00'))
  assert.equal(range.end, Date.parse('2026-03-09T00:00:00-05:00'))
})

test('invalid, incomplete and reversed dates are rejected', () => {
  assert.equal(subuserExportDates('month', '2026-13'), null)
  assert.equal(subuserExportDates('custom', '2026-02-29', '2026-03-01'), null)
  assert.equal(subuserExportDates('custom', '2026-03-02', '2026-03-01'), null)
  assert.equal(subuserExportDates('custom', '2026-03-02', ''), null)
})
