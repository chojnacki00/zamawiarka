const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const formatLocalDateKey = date => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

const parseLocalDateKey = dateKey => {
  const normalized = String(dateKey || '').trim()

  if (!DATE_KEY_PATTERN.test(normalized)) return null

  const [year, month, day] = normalized.split('-').map(Number)
  const date = new Date(year, month - 1, day)

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }

  return date
}

export const getDefaultAvailabilityDeadline = ({
  dateFrom,
  today = new Date(),
  daysBefore = 10
} = {}) => {
  const startDate = parseLocalDateKey(dateFrom)
  const todayKey = formatLocalDateKey(today)

  if (!startDate || !todayKey) return ''

  const calculatedDate = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate() - daysBefore
  )
  const calculatedKey = formatLocalDateKey(calculatedDate)

  return calculatedKey < todayKey ? todayKey : calculatedKey
}

export const getNextAvailabilityDeadline = ({
  dateFrom,
  currentDeadline = '',
  isCreating = false,
  wasManuallyChanged = false,
  today = new Date()
} = {}) => {
  if (!isCreating || wasManuallyChanged) {
    return currentDeadline
  }

  return getDefaultAvailabilityDeadline({ dateFrom, today })
}
