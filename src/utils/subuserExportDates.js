function parseLocalDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00`)
  const [year, month, day] = value.split('-').map(Number)
  return date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day ? date : null
}

export function subuserExportDates(mode, first, last) {
  if (mode === 'month') {
    const start = parseLocalDate(`${first}-01`)
    if (!start) return null
    const end = new Date(start.getTime())
    end.setMonth(end.getMonth() + 1, 1)
    end.setHours(0, 0, 0, 0)
    return { start: start.getTime(), end: end.getTime(), label: first }
  }

  const start = parseLocalDate(first)
  const end = parseLocalDate(last)
  if (!start || !end || start > end) return null
  end.setDate(end.getDate() + 1)
  end.setHours(0, 0, 0, 0)
  return { start: start.getTime(), end: end.getTime(), label: `${first}_${last}` }
}
