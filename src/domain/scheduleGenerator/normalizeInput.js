import { normalizeGeneratorSettings } from '../../utils/scheduleGeneratorSettings.js'
import { GENERATOR_INPUT_VERSION } from './constants.js'
import { parseDateKey, parseTimeMinutes } from './time.js'

const SETTLEMENT_PERIOD_UNITS = new Set(['day', 'week', 'month'])

const clonePlain = value => {
  if (value === undefined) return null
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(clonePlain)
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, nestedValue]) => nestedValue !== undefined)
      .map(([key, nestedValue]) => [key, clonePlain(nestedValue)])
  )
}

const normalizeId = value => String(value || '').trim()

const normalizeShift = (shift, date) => ({
  ...clonePlain(shift || {}),
  id: normalizeId(shift?.id),
  date,
  positionId: normalizeId(shift?.positionId) || null,
  employeeId: normalizeId(shift?.employeeId) || null,
  from: String(shift?.from || ''),
  to: String(shift?.to || '')
})

const normalizeDay = day => {
  const date = String(day?.date || day?.id || '')
  if (!parseDateKey(date)) {
    throw new Error(`Nieprawidłowa data dnia grafiku: ${date || 'brak'}.`)
  }

  const shifts = Array.isArray(day?.shifts)
    ? day.shifts
    : Array.isArray(day?.workingShifts) ? day.workingShifts : []

  return {
    ...clonePlain(day || {}),
    id: normalizeId(day?.id) || date,
    date,
    shifts: shifts.map(shift => normalizeShift(shift, date))
  }
}

const normalizeEmployee = employee => ({
  ...clonePlain(employee || {}),
  id: normalizeId(employee?.id || employee?.employeeId),
  active: employee?.active !== false && employee?.aktywny !== false,
  positionAssignments: (Array.isArray(employee?.positionAssignments)
    ? employee.positionAssignments
    : []).map(assignment => ({
      positionId: normalizeId(assignment?.positionId),
      competencyStars: Math.min(
        5,
        Math.max(0, Number(assignment?.competencyStars) || 0)
      )
    })).filter(assignment => assignment.positionId),
  effectiveEmploymentRules: clonePlain(
    employee?.effectiveEmploymentRules || null
  )
})

const normalizeAvailability = availabilityByDate => Object.fromEntries(
  Object.entries(availabilityByDate || {}).map(([date, entries]) => [
    date,
    Object.fromEntries(
      Object.entries(entries || {}).map(([employeeId, entry]) => [
        employeeId,
        {
          type: String(entry?.type || 'full'),
          timeFrom: entry?.type === 'partial'
            ? String(entry?.timeFrom || '')
            : null,
          timeTo: entry?.type === 'partial'
            ? String(entry?.timeTo || '')
            : null,
          source: String(entry?.source || 'default')
        }
      ])
    )
  ])
)

export const describeSettlementPeriod = rules => {
  const source = rules?.settlementPeriod || {}
  const unit = SETTLEMENT_PERIOD_UNITS.has(source.unit)
    ? source.unit
    : 'month'
  const amount = Math.max(1, Math.trunc(Number(source.amount) || 1))
  const startDate = parseDateKey(source.startDate)
    ? String(source.startDate)
    : null

  return {
    applies: source.applies === true,
    amount,
    unit,
    startDate,
    canResolveBoundary: source.applies !== true || Boolean(startDate),
    missingDecision: source.applies === true && !startDate
      ? 'settlement_period_start'
      : null
  }
}

export const normalizeScheduleGeneratorInput = input => {
  const source = clonePlain(input || {})
  const contractVersion = Number(source.contractVersion || 0)
  if (contractVersion !== GENERATOR_INPUT_VERSION) {
    throw new Error(
      `Nieobsługiwana wersja kontraktu generatora: ${contractVersion || 'brak'}.`
    )
  }

  const days = (Array.isArray(source.days) ? source.days : [])
    .map(normalizeDay)
    .sort((first, second) => first.date.localeCompare(second.date))
  const employees = (Array.isArray(source.employees) ? source.employees : [])
    .map(normalizeEmployee)
    .filter(employee => employee.id)
  const historyDays = (
    Array.isArray(source.history?.days) ? source.history.days : []
  ).map(normalizeDay).sort(
    (first, second) => first.date.localeCompare(second.date)
  )

  days.flatMap(day => day.shifts).forEach(shift => {
    if (!shift.id || !shift.positionId ||
      parseTimeMinutes(shift.from) === null ||
      parseTimeMinutes(shift.to) === null || shift.from === shift.to) {
      throw new Error(
        `Nieprawidłowe dane zmiany ${shift.id || 'bez identyfikatora'}.`
      )
    }
  })

  return {
    contractVersion: GENERATOR_INPUT_VERSION,
    schedule: clonePlain(source.schedule || {}),
    days,
    employees,
    positions: clonePlain(Array.isArray(source.positions)
      ? source.positions
      : []),
    availabilityByDate: normalizeAvailability(source.availabilityByDate),
    generatorSettings: normalizeGeneratorSettings(source.generatorSettings),
    history: {
      isContinuous: source.history?.isContinuous === true,
      dateFrom: source.history?.dateFrom || null,
      dateTo: source.history?.dateTo || null,
      days: historyDays
    },
    engine: clonePlain(source.engine || {}),
    settlementPeriods: employees.map(employee => ({
      employeeId: employee.id,
      ...describeSettlementPeriod(employee.effectiveEmploymentRules)
    }))
  }
}
