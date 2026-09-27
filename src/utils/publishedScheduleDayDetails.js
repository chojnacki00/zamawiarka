import { getAvailabilityPresentation } from './scheduleAvailabilityPresentation.js'

const toDate = value => {
  if (!value) return null
  if (value instanceof Date) return value
  if (typeof value?.toDate === 'function') return value.toDate()
  if (Number.isFinite(value?.seconds)) {
    return new Date(value.seconds * 1000)
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export const formatPublishedDayDate = dateKey => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''))
  if (!match) return ''

  return new Intl.DateTimeFormat('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  )))
}

export const formatAvailabilityEntryTime = value => {
  const date = toDate(value)
  if (!date) return ''

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

export const buildPublishedAvailabilityDetails = record => {
  const presentation = getAvailabilityPresentation(record)
  const effectiveEntry = presentation.source === 'manager'
    ? record?.managerEntry || null
    : presentation.source === 'employee'
      ? record?.employeeEntry || record || null
      : null

  return {
    label: presentation.label,
    className: presentation.className,
    source: presentation.source,
    sourceLabel: presentation.source === 'manager'
      ? 'Obowiązuje wpis managera'
      : presentation.source === 'employee'
        ? 'Obowiązuje wpis pracownika'
        : 'Brak wpisu — domyślnie pracownik może pracować',
    authorName: String(effectiveEntry?.enteredByName || '').trim(),
    enteredAtLabel: formatAvailabilityEntryTime(effectiveEntry?.enteredAt),
    note: String(effectiveEntry?.note || '').trim()
  }
}
