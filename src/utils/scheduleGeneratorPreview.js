import {
  GENERATOR_INPUT_VERSION,
  LIMITATION_CODES,
  REASON_CODES,
  SOLVER_REASON_CODES
} from '../domain/scheduleGenerator/index.js'
import {
  PLANNING_CONTEXT_VERSION
} from './schedulePlanningContext.js'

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
      workingRevision: Number(schedule.workingRevision) || 0
    },
    days: clone(days).map(day => ({
      id: day.id || day.date,
      date: day.date,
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
  [REASON_CODES.HISTORY_CONTINUITY_MISSING]: 'Brak ciągłości danych historycznych.',
  [LIMITATION_CODES.TARGET_HOURS_DATA_INCOMPLETE]: 'Brakuje pełnych danych celu godzinowego.',
  [LIMITATION_CODES.SETTLEMENT_PERIOD_RANGE_BEFORE_START]: 'Grafik rozpoczyna się przed początkiem cyklu rozliczeniowego.',
  [SOLVER_REASON_CODES.SEARCH_LIMIT_REACHED]: 'Osiągnięto limit wyszukiwania.'
}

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

export const buildScheduleGeneratorPreviewModel = ({ input, result }) => {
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
      warnings: (assignment.warnings || []).map(getGeneratorMessage)
    }
  })
  const assignmentsByDate = new Map()
  ;[...manual, ...automatic].forEach(assignment => {
    const items = assignmentsByDate.get(assignment.date) || []
    items.push(assignment)
    assignmentsByDate.set(assignment.date, items)
  })

  const combinedWarnings = [...(result.warnings || []), ...(result.limitations || [])]
  const warnings = [...new Map(combinedWarnings.map(item => [
    `${item.code || ''}::${item.employeeId || ''}::${getGeneratorMessage(item)}`,
    { code: item.code || null, message: getGeneratorMessage(item) }
  ])).values()]

  return {
    summary: {
      vacancies: result.assignments.length + result.unfilled.length +
        result.protectedAssignments.filter(item => (
          item.origin !== 'MANUAL_EXTRA'
        )).length,
      assigned: result.assignments.length,
      unfilled: result.unfilled.length,
      manual: result.protectedAssignments.length,
      automatic: result.assignments.length,
      warnings: warnings.length,
      searchLimitReached: result.diagnostics?.searchLimitReached === true
    },
    days: input.days.map(day => ({
      date: day.date,
      assignments: (assignmentsByDate.get(day.date) || []).sort((first, second) => (
        first.from.localeCompare(second.from) || first.id.localeCompare(second.id)
      ))
    })).filter(day => day.assignments.length),
    unfilled: result.unfilled.map(item => ({
      ...item,
      positionName: positions.get(item.positionId) || 'Nieznane stanowisko',
      explanation: getGeneratorMessage(item)
    })),
    warnings,
    employees: result.employeeSummaries.map(summary => ({
      ...summary,
      employeeName: employees.get(summary.employeeId) || 'Nieznany pracownik',
      settlementLabel: summary.settlementPeriods?.length
        ? summary.settlementPeriods.map(period => `${period.periodDateFrom}–${period.periodDateTo}`).join(', ')
        : 'Brak pełnego okresu w zakresie grafiku'
    }))
  }
}
