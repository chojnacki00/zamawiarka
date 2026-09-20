import { parseDateKey, shiftDateKey } from './time.js'

export const SETTLEMENT_PERIOD_UNITS = Object.freeze([
  'week',
  'month'
])

const PERIOD_LIMITS = Object.freeze({
  week: 52,
  month: 12
})

const toDateKey = date => date.toISOString().slice(0, 10)

const getMonthIndex = date => (
  date.getUTCFullYear() * 12 + date.getUTCMonth()
)

const dateFromMonthIndex = monthIndex => new Date(Date.UTC(
  Math.floor(monthIndex / 12),
  monthIndex % 12,
  1
))

const normalizeAmount = (value, unit) => {
  const number = Number(value)
  const rounded = Number.isFinite(number) ? Math.round(number) : 1
  return Math.min(PERIOD_LIMITS[unit], Math.max(1, rounded))
}

export const isSettlementPeriodUnit = value => (
  SETTLEMENT_PERIOD_UNITS.includes(value)
)

export const settlementPeriodRequiresStart = config => (
  config?.applies === true && Number(config?.amount) > 1
)

export const isSettlementPeriodStartInFuture = (
  rawConfig,
  todayDateKey
) => {
  const config = normalizeSettlementPeriodConfig(rawConfig)
  return Boolean(
    settlementPeriodRequiresStart(config) &&
    parseDateKey(todayDateKey) &&
    config.startDate &&
    config.startDate > todayDateKey
  )
}

export const settlementPeriodRangeStartsBeforeFirstCycle = ({
  config: rawConfig,
  dateFrom
}) => {
  const config = normalizeSettlementPeriodConfig(rawConfig)
  return Boolean(
    settlementPeriodRequiresStart(config) &&
    config.startDate &&
    parseDateKey(dateFrom) &&
    dateFrom < config.startDate
  )
}

export const normalizeSettlementPeriodStartInput = ({
  unit,
  value
}) => {
  const rawValue = String(value || '').trim()
  if (!rawValue) return null

  const candidate = unit === 'month' && /^\d{4}-\d{2}$/.test(rawValue)
    ? `${rawValue}-01`
    : rawValue
  const parsed = parseDateKey(candidate)
  if (!parsed) return null

  const dateKey = toDateKey(parsed)
  return unit === 'month'
    ? `${dateKey.slice(0, 7)}-01`
    : dateKey
}

export const normalizeSettlementPeriodConfig = value => {
  const source = value || {}
  const unit = isSettlementPeriodUnit(source.unit)
    ? source.unit
    : 'month'
  const amount = normalizeAmount(source.amount, unit)
  const applies = source.applies !== false
  let startDate = normalizeSettlementPeriodStartInput({
    unit,
    value: source.startDate
  })

  if (amount === 1 || !applies) startDate = null
  return {
    applies,
    amount,
    unit,
    startDate
  }
}

export const updateSettlementPeriodConfiguration = (
  currentValue,
  changes
) => {
  const current = normalizeSettlementPeriodConfig(currentValue)
  const nextSource = { ...current, ...(changes || {}) }
  const unitChanged = Object.hasOwn(changes || {}, 'unit') &&
    changes.unit !== current.unit
  const amountChanged = Object.hasOwn(changes || {}, 'amount') &&
    Number(changes.amount) !== current.amount

  if (unitChanged || amountChanged) nextSource.startDate = null
  return normalizeSettlementPeriodConfig(nextSource)
}

export const describeSettlementPeriod = rules => {
  const config = normalizeSettlementPeriodConfig(
    rules?.settlementPeriod || { applies: false }
  )
  const requiresStartDate = settlementPeriodRequiresStart(config)
  const missingStartDate = requiresStartDate && !config.startDate

  return {
    ...config,
    requiresStartDate,
    canResolveBoundary: !missingStartDate,
    missingDecision: missingStartDate
      ? 'settlement_period_start'
      : null
  }
}

const getCalendarMonthPeriod = date => {
  const dateFrom = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    1
  ))
  const nextMonth = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    1
  ))

  return {
    dateFrom: toDateKey(dateFrom),
    dateTo: toDateKey(new Date(nextMonth.getTime() - 1))
  }
}

const getMultiMonthPeriod = (config, date) => {
  const anchor = parseDateKey(config.startDate)
  if (!anchor) return null
  const anchorMonth = getMonthIndex(anchor)
  const dateMonth = getMonthIndex(date)
  const periodIndex = Math.floor(
    (dateMonth - anchorMonth) / config.amount
  )
  const startMonth = anchorMonth + periodIndex * config.amount
  const dateFrom = dateFromMonthIndex(startMonth)
  const nextPeriod = dateFromMonthIndex(startMonth + config.amount)

  return {
    dateFrom: toDateKey(dateFrom),
    dateTo: toDateKey(new Date(nextPeriod.getTime() - 1))
  }
}

const getCalendarWeekPeriod = dateKey => {
  const date = parseDateKey(dateKey)
  if (!date) return null
  const weekday = date.getUTCDay() || 7
  const dateFrom = shiftDateKey(dateKey, 1 - weekday)

  return {
    dateFrom,
    dateTo: shiftDateKey(dateFrom, 6)
  }
}

const getMultiWeekPeriod = (config, dateKey) => {
  const date = parseDateKey(dateKey)
  const anchor = parseDateKey(config.startDate)
  if (!date || !anchor) return null
  const periodDays = config.amount * 7
  const differenceDays = Math.floor(
    (date.getTime() - anchor.getTime()) / (24 * 60 * 60 * 1000)
  )
  const periodIndex = Math.floor(differenceDays / periodDays)
  const dateFrom = shiftDateKey(
    config.startDate,
    periodIndex * periodDays
  )

  return {
    dateFrom,
    dateTo: shiftDateKey(dateFrom, periodDays - 1)
  }
}

export const getSettlementPeriodContainingDate = (
  rawConfig,
  dateKey
) => {
  const config = normalizeSettlementPeriodConfig(rawConfig)
  const date = parseDateKey(dateKey)
  if (!config.applies || !date) return null
  if (settlementPeriodRequiresStart(config) && !config.startDate) {
    return null
  }
  if (settlementPeriodRangeStartsBeforeFirstCycle({
    config,
    dateFrom: dateKey
  })) return null

  const boundaries = config.unit === 'month'
    ? config.amount === 1
      ? getCalendarMonthPeriod(date)
      : getMultiMonthPeriod(config, date)
    : config.amount === 1
      ? getCalendarWeekPeriod(dateKey)
      : getMultiWeekPeriod(config, dateKey)

  return boundaries
    ? { ...config, ...boundaries }
    : null
}

export const getNextSettlementPeriod = (config, dateKey) => {
  const current = getSettlementPeriodContainingDate(config, dateKey)
  return current
    ? getSettlementPeriodContainingDate(
        config,
        shiftDateKey(current.dateTo, 1)
      )
    : null
}

export const getPreviousSettlementPeriod = (config, dateKey) => {
  const current = getSettlementPeriodContainingDate(config, dateKey)
  return current
    ? getSettlementPeriodContainingDate(
        config,
        shiftDateKey(current.dateFrom, -1)
      )
    : null
}

export const splitDateRangeBySettlementPeriods = ({
  config,
  dateFrom,
  dateTo
}) => {
  const start = parseDateKey(dateFrom)
  const end = parseDateKey(dateTo)
  if (!start || !end || start > end) return []

  const fragments = []
  let cursor = dateFrom
  while (cursor && cursor <= dateTo) {
    const period = getSettlementPeriodContainingDate(config, cursor)
    if (!period) return []
    const fragmentDateTo = period.dateTo < dateTo
      ? period.dateTo
      : dateTo
    fragments.push({
      dateFrom: cursor,
      dateTo: fragmentDateTo,
      periodDateFrom: period.dateFrom,
      periodDateTo: period.dateTo
    })
    cursor = shiftDateKey(fragmentDateTo, 1)
  }

  return fragments
}

export const resolveEmployeeSettlementPeriods = ({
  employees,
  dateFrom,
  dateTo
}) => (Array.isArray(employees) ? employees : []).map(employee => {
  const rules = employee?.effectiveEmploymentRules || {}
  const descriptor = describeSettlementPeriod(rules)
  const rangeBeforeStart = settlementPeriodRangeStartsBeforeFirstCycle({
    config: descriptor,
    dateFrom
  })

  return {
    employeeId: String(employee?.id || employee?.employeeId || ''),
    profileId: String(
      employee?.employmentProfileId || rules?.id || ''
    ) || null,
    profileName: String(rules?.name || '').trim() || null,
    ...descriptor,
    rangeBeforeStart,
    periods: descriptor.canResolveBoundary && descriptor.applies &&
      !rangeBeforeStart
      ? splitDateRangeBySettlementPeriods({
          config: descriptor,
          dateFrom,
          dateTo
        })
      : []
  }
})
