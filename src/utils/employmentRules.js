import {
  getShiftInterval,
  shiftDateKey
} from '../domain/scheduleGenerator/time.js'

export const roundHours = value => (
  Math.round(Number(value || 0) * 100) / 100
)

export const getRequiredWeeklyMaximumHours = profile => {
  if (
    !profile?.targetHours?.applies ||
    profile.targetHours.unit !== 'week'
  ) {
    return null
  }

  const targetHours = roundHours(profile.targetHours.amount)
  const plusHours = profile.targetTolerance?.applies
    ? roundHours(profile.targetTolerance.plusHours)
    : 0

  return roundHours(targetHours + plusHours)
}

export const getWeeklyMaximumValidationMessage = profile => {
  if (!profile?.maximumWeeklyHours?.applies) return ''

  const requiredMaximum = getRequiredWeeklyMaximumHours(profile)
  if (requiredMaximum === null) return ''

  const maximumWeeklyHours = Number(
    profile.maximumWeeklyHours.hours
  )
  if (
    Number.isFinite(maximumWeeklyHours) &&
    maximumWeeklyHours + 0.001 >= requiredMaximum
  ) {
    return ''
  }

  const targetHours = roundHours(profile.targetHours.amount)
  const plusHours = profile.targetTolerance?.applies
    ? roundHours(profile.targetTolerance.plusHours)
    : 0

  return `Maksymalna liczba godzin tygodniowo nie może być mniejsza niż górna granica celu: ${requiredMaximum} h (cel ${targetHours} h + odchylenie ${plusHours} h).`
}

export const getScaledEmploymentProfile = (employee, profile) => {
  if (!employee?.employmentProfileId || !profile) return null
  const factor = Math.min(200, Math.max(5, Number(employee.employmentPercentage) || 100)) / 100
  return {
    ...profile,
    employmentPercentage: factor * 100,
    targetHours: { ...profile.targetHours, amount: roundHours(Number(profile.targetHours?.amount || 0) * factor) },
    targetTolerance: {
      ...profile.targetTolerance,
      minusHours: roundHours(Number(profile.targetTolerance?.minusHours || 0) * factor),
      plusHours: roundHours(Number(profile.targetTolerance?.plusHours || 0) * factor)
    },
    maximumWeeklyHours: {
      ...profile.maximumWeeklyHours,
      hours: roundHours(
        Number(profile.maximumWeeklyHours?.hours || 0) * factor
      )
    }
  }
}

const getTimeMinutes = value => {
  if (!value) return null
  const [hours, minutes] = String(value).split(':').map(Number)
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null
}

export const getShiftHours = shift => {
  const start = getTimeMinutes(shift?.from)
  let end = getTimeMinutes(shift?.to)
  if (start === null || end === null || start === end) return 0
  if (end < start) end += 1440
  return (end - start) / 60
}

const getWeekKey = dateKey => {
  const date = new Date(`${dateKey}T12:00:00`)
  const day = date.getDay() || 7
  date.setDate(date.getDate() - day + 1)
  return date.toISOString().slice(0, 10)
}

const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS

export const getConsecutiveWorkRunContainingDate = (
  workedDates,
  evaluatedDate
) => {
  const normalizedDate = String(evaluatedDate || '')
  const dates = new Set(
    (Array.isArray(workedDates) ? workedDates : [])
      .map(String)
      .filter(Boolean)
  )
  if (!normalizedDate || !dates.has(normalizedDate)) return 0

  let runLength = 1
  let cursor = shiftDateKey(normalizedDate, -1)
  while (cursor && dates.has(cursor)) {
    runLength += 1
    cursor = shiftDateKey(cursor, -1)
  }
  cursor = shiftDateKey(normalizedDate, 1)
  while (cursor && dates.has(cursor)) {
    runLength += 1
    cursor = shiftDateKey(cursor, 1)
  }
  return runLength
}

const getLongestRestInWindow = (intervals, windowStart, windowEnd) => {
  const clipped = intervals
    .filter(interval => (
      interval.start < windowEnd && interval.end > windowStart
    ))
    .map(interval => ({
      start: Math.max(interval.start, windowStart),
      end: Math.min(interval.end, windowEnd)
    }))
    .sort((first, second) => first.start - second.start)

  const merged = []
  clipped.forEach(interval => {
    const previous = merged.at(-1)
    if (!previous || previous.end < interval.start) {
      merged.push({ ...interval })
      return
    }
    previous.end = Math.max(previous.end, interval.end)
  })

  let longestRest = 0
  let cursor = windowStart
  merged.forEach(interval => {
    longestRest = Math.max(longestRest, interval.start - cursor)
    cursor = Math.max(cursor, interval.end)
  })
  longestRest = Math.max(longestRest, windowEnd - cursor)
  return longestRest / (60 * 60 * 1000)
}

export const getWeeklyRestAssessment = ({
  shifts,
  evaluatedShift,
  rangeDateFrom,
  rangeDateTo,
  minimumHours
}) => {
  const candidateInterval = getShiftInterval(evaluatedShift)
  const rangeStart = new Date(`${rangeDateFrom}T00:00:00.000Z`).getTime()
  const rangeLastDay = new Date(`${rangeDateTo}T00:00:00.000Z`).getTime()
  const rangeEnd = rangeLastDay + DAY_MS
  const requiredHours = Number(minimumHours)
  if (
    !candidateInterval ||
    !Number.isFinite(rangeStart) ||
    !Number.isFinite(rangeLastDay) ||
    !Number.isFinite(requiredHours) ||
    requiredHours < 0 ||
    rangeEnd - rangeStart < WEEK_MS
  ) {
    return {
      evaluated: false,
      violation: false,
      longestRestHours: null,
      minimumHours: requiredHours
    }
  }

  const intervals = [
    ...(Array.isArray(shifts) ? shifts : []),
    evaluatedShift
  ].map(getShiftInterval).filter(Boolean)
  const windows = []
  for (
    let windowStart = rangeStart;
    windowStart + WEEK_MS <= rangeEnd;
    windowStart += DAY_MS
  ) {
    const windowEnd = windowStart + WEEK_MS
    if (
      candidateInterval.start < windowEnd &&
      candidateInterval.end > windowStart
    ) {
      windows.push({
        windowStart,
        windowEnd,
        longestRestHours: getLongestRestInWindow(
          intervals,
          windowStart,
          windowEnd
        )
      })
    }
  }

  if (!windows.length) {
    return {
      evaluated: false,
      violation: false,
      longestRestHours: null,
      minimumHours: requiredHours
    }
  }

  const violatingWindow = windows.find(window => (
    window.longestRestHours + 0.0001 < requiredHours
  ))
  const longestRestHours = violatingWindow
    ? violatingWindow.longestRestHours
    : Math.min(...windows.map(window => window.longestRestHours))

  return {
    evaluated: true,
    violation: Boolean(violatingWindow),
    longestRestHours: roundHours(longestRestHours),
    minimumHours: requiredHours,
    windowDateFrom: violatingWindow
      ? new Date(violatingWindow.windowStart).toISOString().slice(0, 10)
      : null,
    windowDateTo: violatingWindow
      ? new Date(violatingWindow.windowEnd - DAY_MS).toISOString().slice(0, 10)
      : null
  }
}

export const getEmploymentRuleWarnings = ({ employee, profile, days, day, shift }) => {
  const scaledProfile = employee?.effectiveEmploymentRules
    ? employee.effectiveEmploymentRules
    : getScaledEmploymentProfile(employee, profile)
  if (!scaledProfile || !day || !shift) return []
  const warnings = []
  const employeeShifts = (days || []).flatMap(scheduleDay => (
    (scheduleDay.workingShifts || [])
      .filter(item => {
        const isEvaluatedShift =
          item.id === shift.id &&
          (
            scheduleDay.id === day.id ||
            scheduleDay.date === day.date
          )

        return (
          item.employeeId === employee.id &&
          !isEvaluatedShift
        )
      })
      .map(item => ({ ...item, date: scheduleDay.date }))
  ))
  const candidateHours = getShiftHours(shift)
  const sameDayHours = employeeShifts.filter(item => item.date === day.date).reduce((sum, item) => sum + getShiftHours(item), candidateHours)

  if (scaledProfile.maximumDailyHours?.applies && sameDayHours > Number(scaledProfile.maximumDailyHours.hours)) {
    warnings.push(`Przekroczony limit dzienny profilu: ${roundHours(sameDayHours)} h zamiast maksymalnie ${scaledProfile.maximumDailyHours.hours} h.`)
  }

  const weekKey = getWeekKey(day.date)
  const weekHours = employeeShifts.filter(item => getWeekKey(item.date) === weekKey).reduce((sum, item) => sum + getShiftHours(item), candidateHours)
  if (scaledProfile.maximumWeeklyHours?.applies && weekHours > Number(scaledProfile.maximumWeeklyHours.hours)) {
    warnings.push(`Przekroczony limit tygodniowy profilu: ${roundHours(weekHours)} h zamiast maksymalnie ${scaledProfile.maximumWeeklyHours.hours} h.`)
  }

  if (
    scaledProfile.targetHours?.applies &&
    scaledProfile.targetHours.unit === 'week'
  ) {
    const plusHours = scaledProfile.targetTolerance?.applies
      ? Number(scaledProfile.targetTolerance.plusHours) || 0
      : 0
    const upperTarget = Number(
      scaledProfile.targetHours.amount
    ) + plusHours
    if (weekHours > upperTarget) warnings.push(`Przekroczony cel tygodniowy z tolerancją: ${roundHours(weekHours)} h przy limicie ${roundHours(upperTarget)} h.`)
  }

  if (scaledProfile.minimumWeeklyRest?.applies) {
    const sortedDates = (days || [])
      .map(scheduleDay => scheduleDay.date || scheduleDay.id)
      .filter(Boolean)
      .sort()
    const weeklyRest = getWeeklyRestAssessment({
      shifts: employeeShifts,
      evaluatedShift: { ...shift, date: day.date || day.id },
      rangeDateFrom: sortedDates[0],
      rangeDateTo: sortedDates.at(-1),
      minimumHours: scaledProfile.minimumWeeklyRest.hours
    })
    if (weeklyRest.violation) {
      warnings.push(
        `Brak minimalnego odpoczynku tygodniowego: najdłuższa nieprzerwana przerwa wynosi ${weeklyRest.longestRestHours} h zamiast co najmniej ${weeklyRest.minimumHours} h.`
      )
    }
  }

  if (scaledProfile.maximumConsecutiveDays?.applies) {
    const workedDates = new Set(employeeShifts.map(item => item.date))
    workedDates.add(day.date)
    const evaluatedRun = getConsecutiveWorkRunContainingDate(
      [...workedDates],
      day.date
    )
    if (evaluatedRun > Number(scaledProfile.maximumConsecutiveDays.days)) {
      warnings.push(`Przekroczony limit kolejnych dni pracy: ${evaluatedRun} dni zamiast maksymalnie ${scaledProfile.maximumConsecutiveDays.days}.`)
    }
  }
  return warnings
}
