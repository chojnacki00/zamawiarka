import { getShiftInterval } from '../domain/scheduleGenerator/time.js'

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const POLISH_MONTH_NAMES = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia'
]

const getDayInterval = dateKey => {
  if (!DATE_KEY_PATTERN.test(String(dateKey || ''))) return null

  const start = new Date(`${dateKey}T00:00:00.000Z`).getTime()
  if (!Number.isFinite(start)) return null

  return { start, end: start + (24 * 60 * 60 * 1000) }
}

export const normalizeScheduleClosedDateKeys = ({
  dateFrom,
  dateTo,
  dateKeys = []
} = {}) => [...new Set(
  (Array.isArray(dateKeys) ? dateKeys : [])
    .map(value => String(value || '').trim())
    .filter(dateKey => (
      DATE_KEY_PATTERN.test(dateKey) &&
      dateKey >= String(dateFrom || '') &&
      dateKey <= String(dateTo || '')
    ))
)].sort()

const getDateFromKey = dateKey => {
  if (!DATE_KEY_PATTERN.test(String(dateKey || ''))) return null
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(year, month - 1, day, 12)
  return Number.isNaN(date.getTime()) ? null : date
}

const formatClosedDate = date => (
  `${date.getDate()} ${POLISH_MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`
)

const formatClosedDateRange = ({ from, to }) => {
  const fromDate = getDateFromKey(from)
  const toDate = getDateFromKey(to)
  if (!fromDate || !toDate) return [from, to].filter(Boolean).join('–')
  if (from === to) return formatClosedDate(fromDate)

  if (
    fromDate.getFullYear() === toDate.getFullYear() &&
    fromDate.getMonth() === toDate.getMonth()
  ) {
    return `${fromDate.getDate()}–${toDate.getDate()} ` +
      `${POLISH_MONTH_NAMES[toDate.getMonth()]} ${toDate.getFullYear()}`
  }

  if (fromDate.getFullYear() === toDate.getFullYear()) {
    return `${fromDate.getDate()} ${POLISH_MONTH_NAMES[fromDate.getMonth()]}–` +
      `${toDate.getDate()} ${POLISH_MONTH_NAMES[toDate.getMonth()]} ` +
      `${toDate.getFullYear()}`
  }

  return `${formatClosedDate(fromDate)}–${formatClosedDate(toDate)}`
}

const getClosedDaysCountLabel = count => {
  if (count === 1) return '1 dzień'
  const lastTwo = count % 100
  const last = count % 10
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) {
    return `${count} dni`
  }
  return `${count} dni`
}

export const formatScheduleClosedDatesSummary = dateKeys => {
  const normalized = [...new Set(
    (Array.isArray(dateKeys) ? dateKeys : [])
      .map(value => String(value || '').trim())
      .filter(value => DATE_KEY_PATTERN.test(value))
  )].sort()
  if (!normalized.length) return 'Nie wybrano dni'

  const ranges = []
  let from = normalized[0]
  let to = normalized[0]
  normalized.slice(1).forEach(dateKey => {
    const previous = getDateFromKey(to)
    previous?.setDate(previous.getDate() + 1)
    if (previous && formatLocalDateKey(previous) === dateKey) {
      to = dateKey
      return
    }
    ranges.push({ from, to })
    from = dateKey
    to = dateKey
  })
  ranges.push({ from, to })

  return `Wybrano ${getClosedDaysCountLabel(normalized.length)}: ` +
    ranges.map(formatClosedDateRange).join(', ')
}

const formatLocalDateKey = date => (
  `${date.getFullYear()}-` +
  `${String(date.getMonth() + 1).padStart(2, '0')}-` +
  String(date.getDate()).padStart(2, '0')
)

export const isScheduleDayClosed = day => day?.isClosed === true

export const doesScheduleShiftOverlapClosedDate = ({
  date,
  from,
  to,
  closedDateKeys = []
} = {}) => {
  let shiftInterval
  try {
    shiftInterval = getShiftInterval({ date, from, to })
  } catch {
    return false
  }
  if (!shiftInterval) return false

  return closedDateKeys.some(dateKey => {
    const dayInterval = getDayInterval(dateKey)
    return dayInterval &&
      shiftInterval.start < dayInterval.end &&
      shiftInterval.end > dayInterval.start
  })
}

export const assertScheduleShiftAllowed = ({
  date,
  from,
  to,
  closedDateKeys = []
} = {}) => {
  if (doesScheduleShiftOverlapClosedDate({
    date,
    from,
    to,
    closedDateKeys
  })) {
    throw new Error(
      'Nie można dodać zmiany, która przypada na dzień oznaczony „Lokal nieczynny”.'
    )
  }
  return true
}

export const assertClosedScheduleDaysHaveNoShifts = (days = []) => {
  const closedDateKeys = (Array.isArray(days) ? days : [])
    .filter(isScheduleDayClosed)
    .map(day => String(day?.date || day?.id || '').trim())
    .filter(Boolean)

  for (const day of Array.isArray(days) ? days : []) {
    const shifts = Array.isArray(day?.workingShifts)
      ? day.workingShifts
      : Array.isArray(day?.shifts) ? day.shifts : []
    for (const shift of shifts) {
      assertScheduleShiftAllowed({
        date: day?.date || day?.id,
        from: shift?.from,
        to: shift?.to,
        closedDateKeys
      })
    }
  }

  return true
}

export const filterDemandDayForClosedDates = ({
  day,
  closedDateKeys = []
} = {}) => {
  if (!day || day.isClosed === true) return day

  const shiftGroups = (Array.isArray(day.shiftGroups) ? day.shiftGroups : [])
    .filter(group => !doesScheduleShiftOverlapClosedDate({
      date: day.date,
      from: group?.from,
      to: group?.to,
      closedDateKeys
    }))

  return {
    ...day,
    shiftGroups,
    slotsCount: shiftGroups.reduce(
      (sum, group) => sum + Math.max(0, Number(group?.slotsCount) || 0),
      0
    )
  }
}
