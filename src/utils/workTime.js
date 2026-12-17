const FALLBACK_TIME_ZONE = 'Europe/Warsaw'
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

const zonedParts = (value, timeZone) => Object.fromEntries(
  new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone || FALLBACK_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(value))
    .filter(part => part.type !== 'literal')
    .map(part => [part.type, Number(part.value)])
)

const timeZoneOffsetMillis = (value, timeZone) => {
  const parts = zonedParts(value, timeZone)
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  ) - Math.floor(value / 1000) * 1000
}

export const localDateTimeToMillis = ({ date, time = '00:00', timeZone }) => {
  const dateMatch = String(date || '').match(DATE_PATTERN)
  const timeMatch = String(time || '').match(/^(\d{2}):(\d{2})$/)
  if (!dateMatch || !timeMatch) return null
  const parts = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2])
  }
  if (parts.hour > 23 || parts.minute > 59) return null
  const utcGuess = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute
  )
  let result = utcGuess - timeZoneOffsetMillis(utcGuess, timeZone)
  result = utcGuess - timeZoneOffsetMillis(result, timeZone)
  const resultParts = zonedParts(result, timeZone)
  if (
    resultParts.year !== parts.year ||
    resultParts.month !== parts.month ||
    resultParts.day !== parts.day ||
    resultParts.hour !== parts.hour ||
    resultParts.minute !== parts.minute
  ) return null
  return result
}

export const normalizeWorkTimeClockInput = value => {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 4)
  if (digits.length !== 4) return String(value || '').trim()
  const hours = Number(digits.slice(0, 2))
  const minutes = Number(digits.slice(2))
  return hours <= 23 && minutes <= 59
    ? `${digits.slice(0, 2)}:${digits.slice(2)}`
    : String(value || '').trim()
}

export const buildWorkTimeHistoryRange = ({
  dateFrom,
  timeFrom = '00:00',
  dateTo,
  timeTo = '00:00',
  timeZone = FALLBACK_TIME_ZONE,
  includeCancelled = true,
  fullMonth = false
}) => {
  const rangeStartMillis = localDateTimeToMillis({
    date: dateFrom,
    time: timeFrom,
    timeZone
  })
  const inclusiveEndMinuteMillis = localDateTimeToMillis({
    date: dateTo,
    time: timeTo,
    timeZone
  })
  if (
    !Number.isFinite(rangeStartMillis) ||
    !Number.isFinite(inclusiveEndMinuteMillis)
  ) return null
  const rangeEndMillis = inclusiveEndMinuteMillis + 60 * 1000
  if (rangeEndMillis <= rangeStartMillis) return null
  return {
    dateFrom,
    timeFrom,
    dateTo,
    timeTo,
    rangeStartMillis,
    rangeEndMillis,
    includeCancelled: true,
    fullMonth: fullMonth === true
  }
}

export const getWorkTimeMonthEndDate = date => {
  const match = String(date || '').match(DATE_PATTERN)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) return ''
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
}

export const getCurrentWorkTimeMonthRange = (
  timeZone = FALLBACK_TIME_ZONE,
  referenceMillis = Date.now()
) => {
  const parts = zonedParts(referenceMillis, timeZone)
  const dateFrom = `${parts.year}-${String(parts.month).padStart(2, '0')}-01`
  const dateTo = getWorkTimeMonthEndDate(dateFrom)
  return buildWorkTimeHistoryRange({
    dateFrom,
    timeFrom: '00:00',
    dateTo,
    timeTo: '23:59',
    timeZone,
    fullMonth: true
  })
}

export const createWorkTimeRequestId = () => {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`
}

export const getWorkTimeErrorCode = error => String(
  error?.details?.reason || error?.code || ''
).replace(/^functions\//, '')

export const getWorkTimeErrorMessage = error => {
  const code = getWorkTimeErrorCode(error)
  if (code.includes('foreign-qr')) return 'Ten kod QR należy do innej restauracji.'
  if (code.includes('qr-required')) return 'Zeskanuj aktualny kod QR przed potwierdzeniem.'
  if (code.includes('qr-expired')) return 'Kod QR wygasł. Zeskanuj aktualny kod.'
  if (code.includes('invalid-qr')) return 'To nie jest prawidłowy kod QR Czasu pracy.'
  if (code.includes('qr-issuer')) return 'Kod QR nie jest już aktywny. Zeskanuj nowy kod.'
  if (code.includes('permission-denied') || code.includes('device-or-permission')) {
    return 'Nie masz już dostępu do tej operacji. Sprawdź konto i urządzenie.'
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded') ||
    code.includes('network-request-failed')) {
    return 'Rejestracja czasu wymaga połączenia z internetem. Sprawdź stan i spróbuj ponownie.'
  }
  return String(error?.message || '').replace(/^Firebase:\s*/i, '').trim() ||
    'Nie udało się wykonać operacji. Sprawdź stan i spróbuj ponownie.'
}

export const formatWorkTimeDateTime = (
  value,
  timeZone = FALLBACK_TIME_ZONE
) => new Intl.DateTimeFormat('pl-PL', {
  timeZone: timeZone || FALLBACK_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
}).format(new Date(Number(value)))

export const formatWorkTimeDuration = milliseconds => {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '—'
  const totalSeconds = Math.floor(milliseconds / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${hours} godz. ${String(minutes).padStart(2, '0')} min ` +
    `${String(seconds).padStart(2, '0')} s`
}

export const workTimeEntrySpansLocalDates = (
  entry,
  timeZone = entry?.restaurantTimeZone || FALLBACK_TIME_ZONE
) => {
  if (!entry?.startedAtMillis || !entry?.endedAtMillis) return false
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
  return formatter.format(new Date(entry.startedAtMillis)) !==
    formatter.format(new Date(entry.endedAtMillis))
}
