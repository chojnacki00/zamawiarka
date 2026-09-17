const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^(\d{2}):(\d{2})$/
const DAY_MS = 24 * 60 * 60 * 1000

export const parseDateKey = value => {
  const dateKey = String(value || '')
  if (!DATE_KEY_PATTERN.test(dateKey)) return null
  const date = new Date(`${dateKey}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== dateKey
    ? null
    : date
}

export const parseTimeMinutes = value => {
  const match = String(value || '').match(TIME_PATTERN)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

export const getShiftInterval = ({ date, from, to } = {}) => {
  const day = parseDateKey(date)
  const startMinutes = parseTimeMinutes(from)
  const endMinutes = parseTimeMinutes(to)
  if (!day || startMinutes === null || endMinutes === null ||
    startMinutes === endMinutes) {
    return null
  }

  const dayStart = day.getTime()
  const start = dayStart + startMinutes * 60 * 1000
  let end = dayStart + endMinutes * 60 * 1000
  if (end <= start) end += DAY_MS

  return { start, end }
}

export const intervalsOverlap = (first, second) => Boolean(
  first && second && first.start < second.end && second.start < first.end
)

export const getRestHoursBetween = (first, second) => {
  if (!first || !second || intervalsOverlap(first, second)) return 0
  const gap = first.end <= second.start
    ? second.start - first.end
    : first.start - second.end
  return gap / (60 * 60 * 1000)
}

export const getIsoWeekKey = dateKey => {
  const date = parseDateKey(dateKey)
  if (!date) return null
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() - day + 1)
  return date.toISOString().slice(0, 10)
}

export const shiftDateKey = (dateKey, days) => {
  const date = parseDateKey(dateKey)
  if (!date) return null
  date.setUTCDate(date.getUTCDate() + Number(days || 0))
  return date.toISOString().slice(0, 10)
}

export const getWeekday = dateKey => parseDateKey(dateKey)?.getUTCDay()

export const areConsecutiveDates = (first, second) => {
  const firstDate = parseDateKey(first)
  const secondDate = parseDateKey(second)
  return Boolean(
    firstDate && secondDate && secondDate.getTime() - firstDate.getTime() === DAY_MS
  )
}
