import { getCompetencyStars } from '../../utils/employeeAssignments.js'
import {
  getConsecutiveWorkRunContainingDate,
  getShiftHours,
  getWeeklyRestAssessment,
  roundHours
} from '../../utils/employmentRules.js'
import { isManualAssignment } from '../../utils/scheduleAssignments.js'
import {
  CANDIDATE_STATUSES,
  HISTORY_DEPENDENT_RULES,
  LIMITATION_CODES,
  REASON_CODES,
  REASON_SEVERITIES,
  VACANCY_STATUSES
} from './constants.js'
import { normalizeScheduleGeneratorInput } from './normalizeInput.js'
import {
  getIsoWeekKey,
  getRestHoursBetween,
  getShiftInterval,
  getWeekday,
  intervalsOverlap,
  shiftDateKey
} from './time.js'

const makeReason = ({
  code,
  rule,
  mode = 'hard',
  severity = REASON_SEVERITIES.BLOCKING,
  message,
  penalty = 0,
  details = {}
}) => ({ code, rule, mode, severity, message, penalty, details })

const formatDateKey = value => {
  const [year, month, day] = String(value || '').split('-')
  return year && month && day ? `${day}.${month}.${year}` : String(value || '')
}

const getAvailability = (input, employeeId, date) => (
  input.availabilityByDate?.[date]?.[employeeId] || {
    type: 'full',
    timeFrom: null,
    timeTo: null,
    source: 'default'
  }
)

const partialAvailabilityCoversShift = (availability, shift) => {
  const shiftInterval = getShiftInterval(shift)
  const availabilityInterval = getShiftInterval({
    date: shift.date,
    from: availability.timeFrom,
    to: availability.timeTo
  })
  return Boolean(
    shiftInterval && availabilityInterval &&
    availabilityInterval.start <= shiftInterval.start &&
    availabilityInterval.end >= shiftInterval.end
  )
}

const getEmployeeShifts = (input, employeeId, evaluatedShift) => (
  [...input.history.days, ...input.days].flatMap(day => (
    day.shifts
      .filter(shift => (
        shift.employeeId === employeeId && !(
          shift.id === evaluatedShift.id &&
          shift.date === evaluatedShift.date
        )
      ))
      .map(shift => ({ ...shift, date: day.date }))
  ))
)

const addProfileFinding = ({
  input,
  findings,
  rule,
  code,
  message,
  details
}) => {
  const mode = input.generatorSettings.profileRules?.[rule]?.mode || 'off'
  if (mode === 'off') return
  findings.push(makeReason({
    code,
    rule,
    mode,
    severity: mode === 'hard'
      ? REASON_SEVERITIES.BLOCKING
      : REASON_SEVERITIES.WARNING,
    message,
    penalty: mode === 'suggestion' ? 25 : 0,
    details
  }))
}

const getConsecutiveWeekendCount = (workedDates, date, weekday) => {
  if (getWeekday(date) !== weekday) return 0
  const dates = new Set(workedDates)
  let count = 1
  let cursor = shiftDateKey(date, -7)
  while (cursor && dates.has(cursor)) {
    count += 1
    cursor = shiftDateKey(cursor, -7)
  }
  cursor = shiftDateKey(date, 7)
  while (cursor && dates.has(cursor)) {
    count += 1
    cursor = shiftDateKey(cursor, 7)
  }
  return count
}

const getTargetBoundary = ({ input, employee, date, unit }) => {
  if (unit === 'week') {
    const dateFrom = getIsoWeekKey(date)
    return { dateFrom, dateTo: shiftDateKey(dateFrom, 6) }
  }

  if (unit === 'month') {
    const [year, month] = String(date || '').split('-').map(Number)
    if (!year || !month) return null
    const nextMonth = month === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(month + 1).padStart(2, '0')}-01`
    return {
      dateFrom: `${year}-${String(month).padStart(2, '0')}-01`,
      dateTo: shiftDateKey(nextMonth, -1)
    }
  }

  if (unit === 'settlementPeriod') {
    const descriptor = input.settlementPeriods.find(item => (
      item.employeeId === employee.id
    ))
    const period = descriptor?.periods?.find(item => (
      date >= item.periodDateFrom && date <= item.periodDateTo
    ))
    return period ? {
      dateFrom: period.periodDateFrom,
      dateTo: period.periodDateTo
    } : null
  }

  return null
}

const evaluateProfileRules = ({ input, employee, shift, existingShifts }) => {
  const rules = employee.effectiveEmploymentRules
  if (!input.generatorSettings.useEmploymentProfiles || !rules) return []
  const findings = []
  const candidateHours = getShiftHours(shift)
  const sameDayHours = roundHours(
    existingShifts
      .filter(item => item.date === shift.date)
      .reduce((sum, item) => sum + getShiftHours(item), candidateHours)
  )

  if (rules.maximumDailyHours?.applies &&
    sameDayHours > Number(rules.maximumDailyHours.hours)) {
    addProfileFinding({
      input,
      findings,
      rule: 'maximumDailyHours',
      code: REASON_CODES.MAXIMUM_DAILY_HOURS,
      message: `Przekroczony limit dzienny: ${sameDayHours} h zamiast ${rules.maximumDailyHours.hours} h.`,
      details: { hours: sameDayHours, limit: Number(rules.maximumDailyHours.hours) }
    })
  }

  const weekKey = getIsoWeekKey(shift.date)
  const weekHours = roundHours(
    existingShifts
      .filter(item => getIsoWeekKey(item.date) === weekKey)
      .reduce((sum, item) => sum + getShiftHours(item), candidateHours)
  )
  if (rules.maximumWeeklyHours?.applies &&
    weekHours > Number(rules.maximumWeeklyHours.hours)) {
    addProfileFinding({
      input,
      findings,
      rule: 'maximumWeeklyHours',
      code: REASON_CODES.MAXIMUM_WEEKLY_HOURS,
      message: `Przekroczony limit tygodniowy: ${weekHours} h zamiast ${rules.maximumWeeklyHours.hours} h.`,
      details: { hours: weekHours, limit: Number(rules.maximumWeeklyHours.hours) }
    })
  }

  if (rules.targetHours?.applies) {
    const tolerance = rules.targetTolerance?.applies
      ? Number(rules.targetTolerance.plusHours) || 0
      : 0
    const upperBound = roundHours(Number(rules.targetHours.amount) + tolerance)
    const targetBoundary = getTargetBoundary({
      input,
      employee,
      date: shift.date,
      unit: rules.targetHours.unit
    })
    const targetPeriodHours = targetBoundary
      ? roundHours(existingShifts
        .filter(item => (
          item.date >= targetBoundary.dateFrom &&
          item.date <= targetBoundary.dateTo
        ))
        .reduce((sum, item) => sum + getShiftHours(item), candidateHours))
      : null
    if (targetPeriodHours !== null && targetPeriodHours > upperBound) {
      const employeeName = employee.fullNameSnapshot || employee.id
      addProfileFinding({
        input,
        findings,
        rule: 'targetHours',
        code: REASON_CODES.TARGET_HOURS_UPPER_BOUND,
        message: `${employeeName}: przekroczona górna granica celu w okresie ${formatDateKey(targetBoundary.dateFrom)}–${formatDateKey(targetBoundary.dateTo)}: ${targetPeriodHours} h zamiast ${upperBound} h.`,
        details: {
          employeeId: employee.id,
          employeeName,
          dateFrom: targetBoundary.dateFrom,
          dateTo: targetBoundary.dateTo,
          hours: targetPeriodHours,
          limit: upperBound
        }
      })
    }
  }

  if (rules.minimumRest?.applies) {
    const candidateInterval = getShiftInterval(shift)
    const insufficientRest = existingShifts
      .map(item => ({
        shift: item,
        restHours: getRestHoursBetween(
          candidateInterval,
          getShiftInterval(item)
        )
      }))
      .filter(item => !intervalsOverlap(
        candidateInterval,
        getShiftInterval(item.shift)
      ))
      .find(item => item.restHours < Number(rules.minimumRest.hours))
    if (insufficientRest) {
      addProfileFinding({
        input,
        findings,
        rule: 'minimumRest',
        code: REASON_CODES.MINIMUM_REST,
        message: `Odpoczynek między zmianami wynosi ${roundHours(insufficientRest.restHours)} h zamiast co najmniej ${rules.minimumRest.hours} h.`,
        details: {
          hours: roundHours(insufficientRest.restHours),
          limit: Number(rules.minimumRest.hours),
          conflictingShiftId: insufficientRest.shift.id
        }
      })
    }
  }

  if (rules.minimumWeeklyRest?.applies) {
    const availableDates = [...input.history.days, ...input.days]
      .map(day => day.date)
      .filter(Boolean)
      .sort()
    const weeklyRest = getWeeklyRestAssessment({
      shifts: existingShifts,
      evaluatedShift: shift,
      rangeDateFrom: availableDates[0],
      rangeDateTo: availableDates.at(-1),
      minimumHours: rules.minimumWeeklyRest.hours
    })
    if (weeklyRest.violation) {
      addProfileFinding({
        input,
        findings,
        rule: 'minimumWeeklyRest',
        code: REASON_CODES.MINIMUM_WEEKLY_REST,
        message: `Najdłuższy odpoczynek tygodniowy wynosi ${weeklyRest.longestRestHours} h zamiast co najmniej ${rules.minimumWeeklyRest.hours} h.`,
        details: {
          hours: weeklyRest.longestRestHours,
          limit: Number(rules.minimumWeeklyRest.hours)
        }
      })
    }
  }

  const workedDates = existingShifts.map(item => item.date)
  workedDates.push(shift.date)
  if (rules.maximumConsecutiveDays?.applies) {
    const evaluatedRun = getConsecutiveWorkRunContainingDate(
      workedDates,
      shift.date
    )
    if (evaluatedRun > Number(rules.maximumConsecutiveDays.days)) {
      addProfileFinding({
        input,
        findings,
        rule: 'maximumConsecutiveDays',
        code: REASON_CODES.MAXIMUM_CONSECUTIVE_DAYS,
        message: `Przekroczony limit kolejnych dni pracy: ${evaluatedRun} zamiast ${rules.maximumConsecutiveDays.days}.`,
        details: { days: evaluatedRun, limit: Number(rules.maximumConsecutiveDays.days) }
      })
    }
  }

  if (rules.weekendRotation?.applies) {
    const saturdayCount = getConsecutiveWeekendCount(
      workedDates,
      shift.date,
      6
    )
    const sundayCount = getConsecutiveWeekendCount(
      workedDates,
      shift.date,
      0
    )
    const saturdayLimit = Number(
      rules.weekendRotation.maxConsecutiveSaturdays
    )
    const sundayLimit = Number(
      rules.weekendRotation.maxConsecutiveSundays
    )
    if (saturdayCount > saturdayLimit || sundayCount > sundayLimit) {
      const count = Math.max(saturdayCount, sundayCount)
      const limit = saturdayCount > saturdayLimit
        ? saturdayLimit
        : sundayLimit
      addProfileFinding({
        input,
        findings,
        rule: 'weekendRotation',
        code: REASON_CODES.WEEKEND_ROTATION,
        message: `Przekroczony limit kolejnych weekendów: ${count} zamiast ${limit}.`,
        details: { count, limit }
      })
    }
  }

  return findings
}

const evaluateCandidate = ({ input, employee, shift }) => {
  const reasons = []
  const warnings = []
  const addBlocking = reason => reasons.push(makeReason(reason))
  const addWarning = reason => warnings.push(makeReason({
    ...reason,
    mode: reason.mode || 'suggestion',
    severity: REASON_SEVERITIES.WARNING
  }))

  if (!employee.active) {
    addBlocking({
      code: REASON_CODES.EMPLOYEE_INACTIVE,
      rule: 'employeeActive',
      message: 'Pracownik jest nieaktywny.'
    })
  }

  const competencyStars = getCompetencyStars(employee, shift.positionId)
  if (competencyStars < 1) {
    addBlocking({
      code: REASON_CODES.POSITION_COMPETENCY_MISSING,
      rule: 'competencyStars',
      message: 'Pracownik nie ma kompetencji na tym stanowisku.'
    })
  } else if (
    competencyStars < input.generatorSettings.competenceStars
      .minimumAutomaticStars
  ) {
    addBlocking({
      code: REASON_CODES.COMPETENCY_BELOW_AUTOMATIC_MINIMUM,
      rule: 'competencyStars',
      message: `Kompetencja ${competencyStars}★ jest niższa od minimum ${input.generatorSettings.competenceStars.minimumAutomaticStars}★ dla generatora.`,
      details: {
        stars: competencyStars,
        minimumAutomaticStars: input.generatorSettings.competenceStars
          .minimumAutomaticStars
      }
    })
  }

  const availability = getAvailability(input, employee.id, shift.date)
  if (availability.type === 'unavailable') {
    addBlocking({
      code: REASON_CODES.AVAILABILITY_UNAVAILABLE,
      rule: 'availability',
      message: 'Pracownik oznaczył, że nie może pracować.'
    })
  } else if (availability.type === 'partial' &&
    !partialAvailabilityCoversShift(availability, shift)) {
    addBlocking({
      code: REASON_CODES.AVAILABILITY_OUTSIDE_HOURS,
      rule: 'availability',
      message: 'Godziny dyspozycyjności nie obejmują całej zmiany.',
      details: {
        timeFrom: availability.timeFrom,
        timeTo: availability.timeTo
      }
    })
  } else if (availability.type === 'preferred_off') {
    addWarning({
      code: REASON_CODES.AVAILABILITY_PREFERRED_OFF,
      rule: 'availability',
      message: 'Pracownik poprosił o wolne.',
      penalty: 100
    })
  }

  const existingShifts = getEmployeeShifts(input, employee.id, shift)
  const candidateInterval = getShiftInterval(shift)
  const overlappingShift = existingShifts.find(item => intervalsOverlap(
    candidateInterval,
    getShiftInterval(item)
  ))
  if (overlappingShift) {
    addBlocking({
      code: REASON_CODES.SHIFT_OVERLAP,
      rule: 'shiftOverlap',
      message: 'Pracownik ma już zmianę nakładającą się godzinowo.',
      details: { conflictingShiftId: overlappingShift.id }
    })
  }

  evaluateProfileRules({ input, employee, shift, existingShifts })
    .forEach(finding => {
      const employeeFinding = {
        ...finding,
        employeeId: employee.id,
        employeeNameSnapshot: employee.fullNameSnapshot || ''
      }
      if (finding.severity === REASON_SEVERITIES.BLOCKING) {
        reasons.push(employeeFinding)
      } else {
        warnings.push(employeeFinding)
      }
    })

  const status = reasons.length > 0
    ? CANDIDATE_STATUSES.INELIGIBLE
    : warnings.length > 0
      ? CANDIDATE_STATUSES.ELIGIBLE_WITH_WARNINGS
      : CANDIDATE_STATUSES.ELIGIBLE

  return {
    employeeId: employee.id,
    employeeNameSnapshot: employee.fullNameSnapshot || '',
    competencyStars,
    status,
    eligible: reasons.length === 0,
    reasons,
    warnings,
    suggestionPenalty: warnings.reduce(
      (sum, warning) => sum + Number(warning.penalty || 0),
      0
    )
  }
}

export const getGeneratorContinuityWarnings = input => {
  if (
    input.history.isContinuous ||
    input.generatorSettings.useEmploymentProfiles !== true
  ) return []
  const sampleRules = input.employees
    .map(employee => employee.effectiveEmploymentRules)
    .filter(Boolean)
  const omittedCriteria = HISTORY_DEPENDENT_RULES.filter(rule => (
    input.generatorSettings.profileRules?.[rule]?.mode !== 'off' &&
    sampleRules.some(rules => rules?.[rule]?.applies)
  ))

  return [makeReason({
    code: REASON_CODES.HISTORY_CONTINUITY_MISSING,
    rule: 'historyContinuity',
    mode: 'suggestion',
    severity: REASON_SEVERITIES.WARNING,
    message: 'Brak ciągłości danych historycznych. Kryteria zależne od wcześniejszych dni zostały ocenione tylko w dostępnym zakresie.',
    details: { omittedCriteria }
  })]
}

export const getGeneratorEvaluationLimitations = input => {
  const limitations = []
  input.employees.forEach(employee => {
    const rules = employee.effectiveEmploymentRules
    if (!rules || !input.generatorSettings.useEmploymentProfiles) return
    const settlementPeriod = input.settlementPeriods.find(item => (
      item.employeeId === employee.id
    ))
    if (settlementPeriod?.missingDecision) {
      const profileLabel = settlementPeriod.profileName ||
        settlementPeriod.profileId ||
        'bez nazwy'
      limitations.push({
        code: LIMITATION_CODES.SETTLEMENT_PERIOD_START_MISSING,
        employeeId: employee.id,
        profileId: settlementPeriod.profileId,
        message: `Profil „${profileLabel}” nie określa początku okresu rozliczeniowego.`,
        details: {
          amount: settlementPeriod.amount,
          unit: settlementPeriod.unit,
          profileId: settlementPeriod.profileId,
          profileName: settlementPeriod.profileName
        }
      })
    }
    if (settlementPeriod?.rangeBeforeStart) {
      const profileLabel = settlementPeriod.profileName ||
        settlementPeriod.profileId ||
        'bez nazwy'
      limitations.push({
        code: LIMITATION_CODES.SETTLEMENT_PERIOD_RANGE_BEFORE_START,
        employeeId: employee.id,
        profileId: settlementPeriod.profileId,
        message: `Grafik rozpoczyna się przed pierwszym cyklem okresu rozliczeniowego profilu „${profileLabel}”.`,
        details: {
          scheduleDateFrom: input.schedule.dateFrom || input.days[0]?.date || null,
          settlementPeriodStartDate: settlementPeriod.startDate,
          profileId: settlementPeriod.profileId,
          profileName: settlementPeriod.profileName
        }
      })
    }
    if (
      rules.targetHours?.applies &&
      ['month', 'settlementPeriod'].includes(rules.targetHours.unit) &&
      input.generatorSettings.profileRules.targetHours.mode !== 'off' &&
      (!settlementPeriod || settlementPeriod.periods.length === 0)
    ) {
      limitations.push({
        code: LIMITATION_CODES.PERIOD_TARGET_BOUNDARY_UNRESOLVED,
        employeeId: employee.id,
        message: 'Cel godzinowy wymaga granic pełnego miesiąca albo okresu rozliczeniowego.'
      })
    }
    if (
      rules.breaks?.some(item => item?.applies) &&
      input.generatorSettings.profileRules.breaks.mode !== 'off'
    ) {
      limitations.push({
        code: LIMITATION_CODES.BREAK_PLACEMENT_NOT_AVAILABLE,
        employeeId: employee.id,
        message: 'Zmiana nie zawiera danych o rozmieszczeniu przerw.'
      })
    }
  })
  return limitations
}

export const evaluateVacancyCandidatesFromNormalizedInput = (
  input,
  vacancyReference
) => {
  const day = input.days.find(item => (
    item.id === vacancyReference?.dayId ||
    item.date === vacancyReference?.date
  ))
  const shift = day?.shifts.find(item => (
    item.id === vacancyReference?.shiftId
  ))
  if (!day || !shift) {
    throw new Error('Nie znaleziono wskazanego wakatu w danych generatora.')
  }

  if (isManualAssignment(shift)) {
    return {
      status: VACANCY_STATUSES.PROTECTED_MANUAL_ASSIGNMENT,
      vacancy: { dayId: day.id, date: day.date, shiftId: shift.id },
      protectedAssignment: {
        employeeId: shift.employeeId,
        assignmentSource: shift.assignmentSource
      },
      contextWarnings: getGeneratorContinuityWarnings(input),
      limitations: getGeneratorEvaluationLimitations(input),
      candidates: []
    }
  }

  return {
    status: VACANCY_STATUSES.EVALUATED,
    vacancy: { dayId: day.id, date: day.date, shiftId: shift.id },
    contextWarnings: getGeneratorContinuityWarnings(input),
    limitations: getGeneratorEvaluationLimitations(input),
    candidates: input.employees.map(employee => evaluateCandidate({
      input,
      employee,
      shift
    }))
  }
}

export const evaluateVacancyCandidates = (rawInput, vacancyReference) => (
  evaluateVacancyCandidatesFromNormalizedInput(
    normalizeScheduleGeneratorInput(rawInput),
    vacancyReference
  )
)
