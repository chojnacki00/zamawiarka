import {
  GENERATOR_INPUT_VERSION,
  LIMITATION_CODES,
  REASON_CODES,
  SOLVER_REASON_CODES
} from '../domain/scheduleGenerator/index.js'
import {
  PLANNING_CONTEXT_VERSION
} from './schedulePlanningContext.js'
import {
  resolveScheduleEmployeeOrder
} from './scheduleEmployeeOrder.js'
import {
  REQUIREMENT_STATUSES,
  getShiftRequirementId,
  getWorkingRequirementSummaries,
  getWorkingShiftCounters
} from './scheduleAssignments.js'
import { isAvailabilityWarning } from './scheduleShiftWarnings.js'

const clone = value => {
  if (value === undefined) return null
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(clone)
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, nested]) => nested !== undefined)
      .map(([key, nested]) => [key, clone(nested)])
  )
}

const dateKeysInRange = (dateFrom, dateTo) => {
  const from = new Date(`${dateFrom}T00:00:00.000Z`)
  const to = new Date(`${dateTo}T00:00:00.000Z`)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    return []
  }

  const result = []
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    result.push(cursor.toISOString().slice(0, 10))
  }
  return result
}

const assertCompletePreviewSource = ({ schedule, days, planningContext }) => {
  if (!schedule?.id || !schedule.dateFrom || !schedule.dateTo) {
    throw new Error('Brakuje nagłówka lub zakresu grafiku.')
  }
  if (
    Number(schedule.planningContextVersion) !== PLANNING_CONTEXT_VERSION ||
    Number(planningContext?.version) !== PLANNING_CONTEXT_VERSION
  ) {
    throw new Error(
      'Ten grafik korzysta ze starszego snapshotu danych. Utwórz nowy grafik, aby użyć generatora.'
    )
  }

  const expectedDates = dateKeysInRange(schedule.dateFrom, schedule.dateTo)
  const availableDates = new Set((days || []).map(day => day?.date))
  const missingDates = expectedDates.filter(date => !availableDates.has(date))
  if (!expectedDates.length || missingDates.length) {
    throw new Error(
      `Snapshot grafiku jest niekompletny. Brakuje dni: ${missingDates.join(', ') || 'nieprawidłowy zakres'}.`
    )
  }

  if (
    !Array.isArray(planningContext.employees) ||
    !Array.isArray(planningContext.positions) ||
    !Array.isArray(planningContext.availabilityDays) ||
    !planningContext.generatorSettings
  ) {
    throw new Error('Snapshot grafiku nie zawiera kompletu danych generatora.')
  }
}

const buildAvailabilityByDate = availabilityDays => Object.fromEntries(
  availabilityDays.map(day => [
    day.date,
    Object.fromEntries((day.entries || [])
      .filter(entry => entry?.employeeId)
      .map(entry => [
        entry.employeeId,
        {
          type: entry.effective?.type || 'full',
          timeFrom: entry.effective?.timeFrom || null,
          timeTo: entry.effective?.timeTo || null,
          source: entry.effectiveSource || 'default'
        }
      ]))
  ])
)

const getFrozenHistory = ({ schedule, planningContext }) => {
  const history = planningContext.meta?.history || schedule.generatorHistory
  if (history) return clone(history)

  return {
    isContinuous: schedule.continuity?.previousDayWasPublished === true,
    dateFrom: null,
    dateTo: schedule.continuity?.previousDate || null,
    days: []
  }
}

export const buildScheduleGeneratorPreviewInput = ({
  schedule,
  days,
  planningContext,
  engine = {}
}) => {
  assertCompletePreviewSource({ schedule, days, planningContext })

  return {
    contractVersion: GENERATOR_INPUT_VERSION,
    schedule: {
      id: schedule.id,
      name: schedule.name || 'Grafik',
      dateFrom: schedule.dateFrom,
      dateTo: schedule.dateTo,
      employeeOrder: Array.isArray(schedule.employeeOrder)
        ? [...schedule.employeeOrder]
        : null,
      workingRevision: Number(schedule.workingRevision) || 0
    },
    days: clone(days).map(day => ({
      id: day.id || day.date,
      date: day.date,
      isClosed: day.isClosed === true,
      workingRevision: Number(day.workingRevision) || 0,
      shifts: Array.isArray(day.workingShifts) ? day.workingShifts : []
    })),
    employees: clone(planningContext.employees),
    positions: clone(planningContext.positions),
    availabilityByDate: buildAvailabilityByDate(
      planningContext.availabilityDays
    ),
    generatorSettings: clone(planningContext.generatorSettings),
    history: getFrozenHistory({ schedule, planningContext }),
    engine: clone(engine)
  }
}

const WARNING_LABELS = {
  [REASON_CODES.AVAILABILITY_PREFERRED_OFF]: 'Pracownik poprosił o wolne.',
  [REASON_CODES.LOW_COMPETENCY_RESERVE]: 'Wybrano pracownika rezerwowego z kompetencją 1★.',
  [REASON_CODES.COMPETENCY_BELOW_AUTOMATIC_MINIMUM]:
    'Kompetencja pracownika jest niższa od minimum dla generatora.',
  [REASON_CODES.HISTORY_CONTINUITY_MISSING]: 'Brak ciągłości danych historycznych.',
  [LIMITATION_CODES.TARGET_HOURS_DATA_INCOMPLETE]: 'Brakuje pełnych danych celu godzinowego.',
  [LIMITATION_CODES.SETTLEMENT_PERIOD_RANGE_BEFORE_START]: 'Grafik rozpoczyna się przed początkiem cyklu rozliczeniowego.',
  [SOLVER_REASON_CODES.SEARCH_LIMIT_REACHED]: 'Osiągnięto limit wyszukiwania.'
}

const SUGGESTION_RULE_LABELS = {
  availability: 'Prośba o wolne',
  competencyStars: 'Poziom kompetencji',
  targetHours: 'Cel godzinowy',
  maxDailyHours: 'Maksymalna liczba godzin dziennie',
  maxWeeklyHours: 'Maksymalna liczba godzin tygodniowo',
  maxSettlementPeriodHours: 'Maksymalna liczba godzin w okresie rozliczeniowym',
  minRestHours: 'Minimalny odpoczynek między zmianami',
  minimumWeeklyRest: 'Minimalny odpoczynek tygodniowy',
  maximumConsecutiveDays: 'Maksymalna liczba kolejnych dni pracy',
  weekendRotation: 'Rotacja weekendów'
}

const getSuggestionDateLabel = warning => {
  const dateFrom = warning?.details?.dateFrom || warning?.date || null
  const dateTo = warning?.details?.dateTo || dateFrom
  if (!dateFrom) return null
  return dateFrom === dateTo ? dateFrom : `${dateFrom}–${dateTo}`
}

const buildSuggestionDetails = warnings => [...new Map(
  warnings.map(warning => {
    const dateLabel = getSuggestionDateLabel(warning)
    const ruleLabel = SUGGESTION_RULE_LABELS[warning?.rule] || 'Sugestia generatora'
    const message = getGeneratorMessage(warning)
    const key = [warning?.code, warning?.rule, dateLabel, message].join('::')
    return [key, { ruleLabel, dateLabel, message }]
  })
).values()]

export const getGeneratorMessage = item => (
  String(
    item?.message ||
    item?.explanation ||
    WARNING_LABELS[item?.code || item?.reasonCode] ||
    item?.code ||
    item?.reasonCode ||
    'Brak szczegółowego opisu.'
  )
)

const AVAILABILITY_WARNING_CODES = new Set([
  REASON_CODES.AVAILABILITY_UNAVAILABLE,
  REASON_CODES.AVAILABILITY_OUTSIDE_HOURS,
  REASON_CODES.AVAILABILITY_PREFERRED_OFF
])

const isAvailabilityWarningItem = item => (
  AVAILABILITY_WARNING_CODES.has(item?.code) ||
  isAvailabilityWarning(getGeneratorMessage(item))
)

const formatAssignmentWarningDate = value => {
  const [year, month, day] = String(value || '').split('-')
  return year && month && day ? `${day}.${month}.${year}` : String(value || '')
}

const buildAssignmentWarning = (assignment, warning) => {
  const normalized = typeof warning === 'string'
    ? { message: warning }
    : { ...warning, message: getGeneratorMessage(warning) }
  const message = getGeneratorMessage(normalized)
  const contextualMessage = isAvailabilityWarningItem(normalized)
    ? `${assignment.employeeName} — ${formatAssignmentWarningDate(assignment.date)}, ` +
      `${assignment.from}–${assignment.to}: ${message}`
    : message

  return {
    ...normalized,
    employeeId: normalized.employeeId || assignment.employeeId,
    employeeName: assignment.employeeName,
    date: assignment.date,
    from: assignment.from,
    to: assignment.to,
    message: contextualMessage,
    sourceMessage: message,
    isAvailabilityWarning: isAvailabilityWarningItem(normalized)
  }
}

const buildCandidateFailureSummary = ({ failures = [], employees }) => {
  const grouped = new Map()
  failures.forEach(failure => {
    const employeeId = String(failure?.employeeId || '')
    if (!employeeId) return
    const current = grouped.get(employeeId) || {
      employeeId,
      employeeName: employees.get(employeeId) || 'Nieznany pracownik',
      hasPositionCompetency: true,
      reasons: []
    }
    if (failure.code === REASON_CODES.POSITION_COMPETENCY_MISSING) {
      current.hasPositionCompetency = false
    }
    const reason = getCandidateFailureMessage(failure)
    if (!current.reasons.includes(reason)) current.reasons.push(reason)
    grouped.set(employeeId, current)
  })
  return [...grouped.values()].sort((first, second) => (
    first.employeeName.localeCompare(second.employeeName, 'pl')
  ))
}

const getMessageNumbers = message => (
  [...String(message || '').matchAll(/\d+(?:[.,]\d+)?/g)]
    .map(match => match[0].replace(',', '.'))
)

const getMessageHours = message => (
  [...String(message || '').matchAll(/(\d+(?:[.,]\d+)?)\s*h/g)]
    .map(match => match[1])
)

const formatPolishNumber = value => {
  const number = Number(String(value ?? '').replace(',', '.'))
  return Number.isFinite(number)
    ? new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 2 }).format(number)
    : String(value || '')
}

export const getCandidateFailureMessage = failure => {
  const message = getGeneratorMessage(failure)
  const [value, limit] = [
    REASON_CODES.MAXIMUM_CONSECUTIVE_DAYS,
    REASON_CODES.WEEKEND_ROTATION
  ].includes(failure?.code)
    ? getMessageNumbers(message)
    : getMessageHours(message)

  switch (failure?.code) {
    case REASON_CODES.EMPLOYEE_INACTIVE:
      return 'Przydział nie byłby możliwy, ponieważ pracownik jest nieaktywny.'
    case REASON_CODES.POSITION_COMPETENCY_MISSING:
      return 'Nie ma kompetencji na tym stanowisku.'
    case REASON_CODES.COMPETENCY_BELOW_AUTOMATIC_MINIMUM:
      return 'Kompetencja jest niższa od minimum dla generatora.'
    case REASON_CODES.AVAILABILITY_UNAVAILABLE:
      return 'Przydział byłby poza zadeklarowaną dyspozycyjnością.'
    case REASON_CODES.AVAILABILITY_OUTSIDE_HOURS:
      return 'Zmiana wykraczałaby poza zadeklarowane godziny dyspozycyjności.'
    case REASON_CODES.SHIFT_OVERLAP:
      return 'Zmiana nakładałaby się na inną zmianę.'
    case REASON_CODES.MAXIMUM_DAILY_HOURS:
      return value && limit
        ? `Limit dzienny zostałby przekroczony: ${formatPolishNumber(value)} h przy maksimum ${formatPolishNumber(limit)} h.`
        : 'Limit dzienny zostałby przekroczony.'
    case REASON_CODES.MAXIMUM_WEEKLY_HOURS:
      return value && limit
        ? `Limit tygodniowy zostałby przekroczony: ${formatPolishNumber(value)} h przy maksimum ${formatPolishNumber(limit)} h.`
        : 'Limit tygodniowy zostałby przekroczony.'
    case REASON_CODES.TARGET_HOURS_UPPER_BOUND:
      return value && limit
        ? `Górna granica celu godzinowego zostałaby przekroczona: ${formatPolishNumber(value)} h przy maksimum ${formatPolishNumber(limit)} h.`
        : 'Górna granica celu godzinowego zostałaby przekroczona.'
    case REASON_CODES.MINIMUM_REST:
      return value && limit
        ? `Przerwa między zmianami wyniosłaby ${formatPolishNumber(value)} h przy wymaganych ${formatPolishNumber(limit)} h.`
        : 'Przerwa między zmianami byłaby zbyt krótka.'
    case REASON_CODES.MINIMUM_WEEKLY_REST:
      return value && limit
        ? `Najdłuższy odpoczynek tygodniowy wyniósłby ${formatPolishNumber(value)} h przy wymaganych ${formatPolishNumber(limit)} h.`
        : 'Nie zostałby zachowany minimalny odpoczynek tygodniowy.'
    case REASON_CODES.MAXIMUM_CONSECUTIVE_DAYS:
      return value && limit
        ? `Limit kolejnych dni pracy zostałby przekroczony: ${formatPolishNumber(value)} dni przy maksimum ${formatPolishNumber(limit)}.`
        : 'Limit kolejnych dni pracy zostałby przekroczony.'
    case REASON_CODES.WEEKEND_ROTATION:
      return value && limit
        ? `Limit kolejnych weekendów zostałby przekroczony: ${formatPolishNumber(value)} przy maksimum ${formatPolishNumber(limit)}.`
        : 'Limit kolejnych weekendów zostałby przekroczony.'
    default:
      return message
  }
}

export const getWarningsLabel = count => {
  const value = Math.max(0, Number(count) || 0)
  const lastTwo = value % 100
  const last = value % 10
  if (value === 1) return '1 ostrzeżenie'
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) {
    return `${value} ostrzeżenia`
  }
  return `${value} ostrzeżeń`
}

export const getSuggestionViolationsLabel = count => {
  const value = Math.max(0, Number(count) || 0)
  const form = new Intl.PluralRules('pl-PL').select(value)
  if (form === 'one') return `${value} naruszona sugestia`
  if (form === 'few') return `${value} naruszone sugestie`
  return `${value} naruszonych sugestii`
}

const TARGET_MODE_LABELS = {
  off: 'wyłączony w generatorze',
  suggestion: 'sugestia generatora',
  hard: 'twarda zasada generatora'
}

const TARGET_UNIT_LABELS = {
  week: 'tydzień',
  month: 'miesiąc',
  settlementPeriod: 'okres rozliczeniowy'
}

export const getGeneratorTargetLabel = employee => {
  if (!employee?.targetHours) return null
  const amount = Number(employee.targetHours.amount)
  if (!Number.isFinite(amount)) return null
  const unit = TARGET_UNIT_LABELS[employee.targetHours.unit] ||
    employee.targetHours.unit || 'okres'
  const mode = TARGET_MODE_LABELS[employee.targetMode] ||
    TARGET_MODE_LABELS.off
  return `Cel z profilu: ${amount} godz. / ${unit} — ${mode}`
}

const formatMissingDuration = minutes => {
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  if (!remainingMinutes) return `${hours} godz.`
  if (!hours) return `${remainingMinutes} min`
  return `${hours} godz. ${remainingMinutes} min`
}

export const getScheduleVacancyStatus = (shift, shifts = [shift]) => {
  const requirement = getWorkingRequirementSummaries(shifts).find(
    item => item.requirementId === getShiftRequirementId(shift)
  )
  if (requirement?.status === REQUIREMENT_STATUSES.PARTIAL) {
    const missing = formatMissingDuration(requirement.missingMinutes)
    return {
      className: 'vacancy-partial',
      label: `Częściowo obsadzony · brak ${missing}`,
      ariaLabel: `Wakat częściowo obsadzony, brakuje ${missing}`
    }
  }

  if (!shift?.employeeId) {
    return {
      className: 'vacancy-unfilled',
      label: 'Brak obsady',
      ariaLabel: 'Wakat bez obsady'
    }
  }

  if (requirement?.hasWarnings || (shift.warnings || []).length > 0) {
    return {
      className: 'vacancy-warning',
      label: 'Obsadzony z ostrzeżeniem',
      ariaLabel: 'Wakat obsadzony z ostrzeżeniem'
    }
  }

  return {
    className: 'vacancy-filled',
    label: 'Obsadzony',
    ariaLabel: 'Wakat obsadzony prawidłowo'
  }
}

export const getScheduleDayVacancySummary = day => (
  getWorkingRequirementSummaries(day?.workingShifts || [])
    .reduce((summary, requirement) => {
      if (requirement.status === REQUIREMENT_STATUSES.UNFILLED) summary.unfilled += 1
      if (requirement.status === REQUIREMENT_STATUSES.PARTIAL) {
        summary.partial += 1
        summary.unfilled += 1
      }
      if (
        requirement.status === REQUIREMENT_STATUSES.FILLED &&
        requirement.hasWarnings
      ) summary.warning += 1
      if (
        requirement.status === REQUIREMENT_STATUSES.FILLED &&
        !requirement.hasWarnings
      ) summary.filled += 1
      return summary
    }, { unfilled: 0, partial: 0, warning: 0, filled: 0 })
)

export const buildScheduleGeneratorWorkspaceDays = ({ input, result }) => {
  const assignments = new Map((result.assignments || []).map(item => [
    `${item.date}::${item.shiftId}`,
    item
  ]))

  return clone(input.days).map(day => ({
    ...day,
    workingShifts: day.shifts.map(shift => {
      if (shift.employeeId && shift.assignmentSource !== 'AUTO') return shift

      const assignment = assignments.get(`${day.date}::${shift.id}`)
      if (!assignment) {
        return {
          ...shift,
          employeeId: null,
          employeeNameSnapshot: null,
          assignmentSource: null,
          decision: null,
          warnings: []
        }
      }

      const availability =
        input.availabilityByDate?.[day.date]?.[assignment.employeeId] || {}
      return {
        ...shift,
        employeeId: assignment.employeeId,
        employeeNameSnapshot: assignment.employeeNameSnapshot,
        assignmentSource: 'AUTO',
        decision: {
          competency: assignment.competencyStars,
          availabilityType: availability.type || 'full',
          availabilitySource: availability.source || 'default',
          generatedBy: result.engineVersion || 'global-solver'
        },
        warnings: (assignment.warnings || []).map(getGeneratorMessage)
      }
    })
  }))
}

export const buildScheduleGeneratorPreviewModel = ({ input, result }) => {
  const workspaceDays = buildScheduleGeneratorWorkspaceDays({ input, result })
  const employees = new Map(input.employees.map(employee => [
    employee.id,
    employee.fullNameSnapshot || `${employee.imie || ''} ${employee.nazwisko || ''}`.trim() || 'Nieznany pracownik'
  ]))
  const positions = new Map(input.positions.map(position => [
    position.id,
    position.nazwa || position.name || 'Nieznane stanowisko'
  ]))
  const sourceShifts = new Map(input.days.flatMap(day => day.shifts.map(shift => [
    `${day.date}::${shift.id}`,
    { ...shift, date: day.date }
  ])))
  const manual = result.protectedAssignments.map(assignment => {
    const source = sourceShifts.get(`${assignment.date}::${assignment.shiftId}`) || {}
    return {
      ...source,
      ...assignment,
      employeeName: assignment.employeeNameSnapshot || employees.get(assignment.employeeId) || 'Nieznany pracownik',
      positionName: source.positionNameSnapshot || positions.get(source.positionId) || 'Nieznane stanowisko',
      mode: 'manual',
      warningItems: source.warnings || [],
      warnings: (source.warnings || []).map(warning => typeof warning === 'string' ? warning : getGeneratorMessage(warning))
    }
  })
  const automatic = result.assignments.map(assignment => {
    const source = sourceShifts.get(`${assignment.date}::${assignment.shiftId}`) || {}
    return {
      ...source,
      ...assignment,
      employeeName: assignment.employeeNameSnapshot || employees.get(assignment.employeeId) || 'Nieznany pracownik',
      positionName: source.positionNameSnapshot || positions.get(assignment.positionId) || 'Nieznane stanowisko',
      mode: 'automatic',
      warningItems: assignment.warnings || [],
      warnings: (assignment.warnings || []).map(getGeneratorMessage)
    }
  })
  const assignmentsByDate = new Map()
  ;[...manual, ...automatic].forEach(assignment => {
    const items = assignmentsByDate.get(assignment.date) || []
    items.push(assignment)
    assignmentsByDate.set(assignment.date, items)
  })

  const assignmentWarnings = [...manual, ...automatic].flatMap(assignment => (
    assignment.warningItems.map(warning => (
      buildAssignmentWarning(assignment, warning)
    ))
  ))
  const contextualAvailabilityWarnings = new Set(
    assignmentWarnings
      .filter(warning => warning.isAvailabilityWarning)
      .map(warning => `${warning.code || ''}::${warning.sourceMessage}`)
  )
  const standaloneResultWarnings = (result.warnings || []).filter(warning => (
    !isAvailabilityWarningItem(warning) ||
    !contextualAvailabilityWarnings.has(
      `${warning.code || ''}::${getGeneratorMessage(warning)}`
    )
  ))
  const combinedWarnings = [
    ...standaloneResultWarnings,
    ...(result.limitations || []),
    ...assignmentWarnings
  ].filter(item => item?.code !== SOLVER_REASON_CODES.OPTIMIZATION_LIMIT_REACHED)
  const resultSuggestionWarnings = (result.warnings || []).filter(
    item => item?.mode === 'suggestion'
  )
  const warnings = [...new Map(combinedWarnings.map(item => [
    `${item.code || ''}::${item.employeeId || ''}::${getGeneratorMessage(item)}`,
    { code: item.code || null, message: getGeneratorMessage(item) }
  ])).values()]

  const requiredManualAssignments = result.protectedAssignments.filter(
    item => item.origin !== 'MANUAL_EXTRA'
  )
  const employeeModels = result.employeeSummaries.map(summary => {
    const assignmentSuggestionWarnings = assignmentWarnings.filter(warning => (
      warning.employeeId === summary.employeeId &&
      warning.mode === 'suggestion'
    ))
    const suggestionWarnings = buildSuggestionDetails(
      assignmentSuggestionWarnings.length
        ? assignmentSuggestionWarnings
        : resultSuggestionWarnings.filter(warning => (
            warning.employeeId === summary.employeeId
          ))
    )
    return {
      ...summary,
      suggestionCount: suggestionWarnings.length,
      suggestionWarnings,
      employeeName: employees.get(summary.employeeId) || 'Nieznany pracownik',
      targetLabel: getGeneratorTargetLabel(summary),
      settlementLabel: summary.settlementPeriods?.length
        ? summary.settlementPeriods.map(period => `${period.periodDateFrom}–${period.periodDateTo}`).join(', ')
        : 'Brak pełnego okresu w zakresie grafiku'
    }
  })
  const employeeModelById = new Map(employeeModels.map(employee => [
    employee.employeeId,
    employee
  ]))
  const orderedEmployeeIds = resolveScheduleEmployeeOrder({
    employeeOrder: input.schedule?.employeeOrder,
    employees: input.employees,
    positions: input.positions
  })

  const requirementCounters = workspaceDays.reduce((summary, day) => {
    const counters = getWorkingShiftCounters(day.workingShifts)
    summary.vacancies += counters.vacanciesCount
    summary.assigned += counters.assignedCount
    summary.unfilled += counters.unfilledCount
    return summary
  }, { vacancies: 0, assigned: 0, unfilled: 0 })

  return {
    summary: {
      vacancies: requirementCounters.vacancies,
      assigned: requirementCounters.assigned,
      unfilled: requirementCounters.unfilled,
      manual: requiredManualAssignments.length,
      automatic: result.assignments.length,
      warnings: warnings.length,
      searchLimitReached: result.diagnostics?.searchLimitReached === true
    },
    workspaceDays,
    days: input.days.map(day => ({
      date: day.date,
      assignments: (assignmentsByDate.get(day.date) || []).sort((first, second) => (
        first.from.localeCompare(second.from) || first.id.localeCompare(second.id)
      ))
    })).filter(day => day.assignments.length),
    unfilled: result.unfilled.map(item => {
      const candidateFailures = buildCandidateFailureSummary({
        failures: item.hardRuleFailures,
        employees
      })
      return {
        ...item,
        positionName: positions.get(item.positionId) || 'Nieznane stanowisko',
        explanation: item.reasonCode === SOLVER_REASON_CODES.NO_ELIGIBLE_CANDIDATE
          ? 'W obecnej propozycji żaden pracownik nie spełnia wszystkich twardych warunków tego wakatu.'
          : getGeneratorMessage(item),
        candidateFailures: candidateFailures.filter(candidate => (
          candidate.hasPositionCompetency
        )),
        candidateTechnicalFailures: candidateFailures.filter(candidate => (
          !candidate.hasPositionCompetency
        ))
      }
    }),
    warnings,
    employees: [
      ...orderedEmployeeIds
        .map(employeeId => employeeModelById.get(employeeId))
        .filter(Boolean),
      ...employeeModels.filter(employee => (
        !orderedEmployeeIds.includes(employee.employeeId)
      )).sort((first, second) => (
        first.employeeName.localeCompare(second.employeeName, 'pl')
      ))
    ]
  }
}
