export const ASSIGNMENT_SOURCES = Object.freeze({
  MANUAL: 'MANUAL',
  AUTO: 'AUTO'
})

export const SHIFT_ORIGINS = Object.freeze({
  MANUAL_EXTRA: 'MANUAL_EXTRA'
})

export const REQUIREMENT_STATUSES = Object.freeze({
  UNFILLED: 'unfilled',
  PARTIAL: 'partial',
  FILLED: 'filled'
})

export const SHIFT_SPLIT_ERROR_CODES = Object.freeze({
  STALE_SCHEDULE: 'schedule/stale-shift-split'
})

const MINUTES_PER_DAY = 24 * 60

const parseTimeMinutes = value => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return (hour * 60) + minute
}

const formatTimeMinutes = value => {
  const normalized = ((value % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`
}

export const getShiftDurationMinutes = shift => {
  const start = parseTimeMinutes(shift?.from)
  let end = parseTimeMinutes(shift?.to)
  if (start === null || end === null || start === end) return 0
  if (end <= start) end += MINUTES_PER_DAY
  return end - start
}

export const getShiftRequirementId = shift => String(
  shift?.requirementId || shift?.id || ''
).trim()

export const isSplitShiftSegment = shift => (
  Boolean(String(shift?.requirementId || '').trim()) &&
  Number.isInteger(Number(shift?.segmentIndex)) &&
  Number(shift?.segmentCount) > 1
)

const normalizeWarnings = warnings => [...new Set(
  (Array.isArray(warnings) ? warnings : [])
    .filter(Boolean)
    .map(String)
)]

const buildDecision = (decision, warnings) => {
  const normalizedDecision = decision && typeof decision === 'object'
    ? { ...decision }
    : {}

  if (warnings.length > 0) {
    normalizedDecision.godModeAccepted = true
  }

  return Object.keys(normalizedDecision).length
    ? normalizedDecision
    : null
}

export const isExtraShift = shift => (
  shift?.origin === SHIFT_ORIGINS.MANUAL_EXTRA
)

export const isManualAssignment = shift => (
  Boolean(shift?.employeeId) &&
  shift?.assignmentSource === ASSIGNMENT_SOURCES.MANUAL
)

export const isAutomaticAssignment = shift => (
  Boolean(shift?.employeeId) &&
  shift?.assignmentSource === ASSIGNMENT_SOURCES.AUTO
)

export const isEmptyRegularVacancy = shift => (
  Boolean(shift) &&
  !isExtraShift(shift) &&
  !shift.employeeId &&
  shift.assignmentSource === null
)

export const canGeneratorModifyShift = shift => (
  isEmptyRegularVacancy(shift) || (
    !isExtraShift(shift) && isAutomaticAssignment(shift)
  )
)

export const createEmptyRegularVacancy = shift => ({
  ...(shift || {}),
  employeeId: null,
  employeeNameSnapshot: null,
  assignmentSource: null,
  decision: null,
  warnings: []
})

export const splitRegularVacancy = ({
  shift,
  boundaryTimes = []
} = {}) => {
  if (!shift || isExtraShift(shift)) {
    throw new Error('Podzielić można wyłącznie wymagany wakat.')
  }
  if (shift.employeeId) {
    throw new Error('Najpierw usuń obsadę wakatu, a następnie podziel zmianę.')
  }
  if (isSplitShiftSegment(shift)) {
    throw new Error('Ten wakat został już podzielony.')
  }
  if (!Array.isArray(boundaryTimes) || boundaryTimes.length < 1 || boundaryTimes.length > 3) {
    throw new Error('Wakat można podzielić na od 2 do 4 części.')
  }

  const start = parseTimeMinutes(shift.from)
  let end = parseTimeMinutes(shift.to)
  if (start === null || end === null || start === end) {
    throw new Error('Godziny wakatu są nieprawidłowe.')
  }
  if (end <= start) end += MINUTES_PER_DAY

  const boundaries = boundaryTimes.map(value => {
    const parsed = parseTimeMinutes(value)
    if (parsed === null) throw new Error('Granica podziału ma nieprawidłową godzinę.')
    return parsed <= start ? parsed + MINUTES_PER_DAY : parsed
  })
  const points = [start, ...boundaries, end]
  if (points.some((point, index) => index > 0 && point <= points[index - 1]) ||
    boundaries.some(point => point <= start || point >= end)) {
    throw new Error('Części muszą być ciągłe, mieć dodatnią długość i mieścić się w godzinach wakatu.')
  }

  const requirementId = getShiftRequirementId(shift)
  if (!requirementId) throw new Error('Wakat nie ma trwałego identyfikatora.')
  const segmentCount = points.length - 1

  return Array.from({ length: segmentCount }, (_, index) => createEmptyRegularVacancy({
    ...shift,
    id: `${requirementId}__segment_${index + 1}`,
    requirementId,
    requirementFrom: shift.from,
    requirementTo: shift.to,
    segmentIndex: index + 1,
    segmentCount,
    from: formatTimeMinutes(points[index]),
    to: formatTimeMinutes(points[index + 1])
  }))
}

export const restoreSplitVacancy = (segments = []) => {
  const normalized = [...(Array.isArray(segments) ? segments : [])]
    .sort((first, second) => (
      Number(first?.segmentIndex) - Number(second?.segmentIndex)
    ))

  if (normalized.length < 2 || normalized.length > 4) {
    throw new Error('Nie znaleziono kompletnego podziału wakatu.')
  }

  const first = normalized[0]
  const requirementId = getShiftRequirementId(first)
  const requirementFrom = String(first?.requirementFrom || '').trim()
  const requirementTo = String(first?.requirementTo || '').trim()
  const expectedCount = Number(first?.segmentCount)

  const isComplete = Boolean(requirementId && requirementFrom && requirementTo) &&
    expectedCount === normalized.length &&
    normalized.every((segment, index) => (
      isSplitShiftSegment(segment) &&
      getShiftRequirementId(segment) === requirementId &&
      String(segment.requirementFrom || '').trim() === requirementFrom &&
      String(segment.requirementTo || '').trim() === requirementTo &&
      Number(segment.segmentCount) === expectedCount &&
      Number(segment.segmentIndex) === index + 1 &&
      getShiftDurationMinutes(segment) > 0 &&
      (index === 0
        ? segment.from === requirementFrom
        : normalized[index - 1].to === segment.from) &&
      (index < normalized.length - 1 || segment.to === requirementTo)
    ))

  if (!isComplete) {
    throw new Error('Podział wakatu jest niekompletny albo niespójny.')
  }
  if (normalized.some(segment => Boolean(segment.employeeId))) {
    throw new Error(
      'Najpierw usuń przydziały ze wszystkich części, a następnie cofnij podział.'
    )
  }

  const restored = {
    ...first,
    id: requirementId,
    from: requirementFrom,
    to: requirementTo
  }
  delete restored.requirementId
  delete restored.requirementFrom
  delete restored.requirementTo
  delete restored.segmentIndex
  delete restored.segmentCount

  return createEmptyRegularVacancy(restored)
}

export const assertShiftSplitRevision = ({
  schedule,
  day,
  expectedScheduleRevision,
  expectedDayRevision
} = {}) => {
  const currentScheduleRevision = Number(schedule?.workingRevision) || 0
  const currentDayRevision = Number(day?.workingRevision) || 0
  if (
    currentScheduleRevision !== Number(expectedScheduleRevision) ||
    currentDayRevision !== Number(expectedDayRevision)
  ) {
    const error = new Error(
      'Grafik zmienił się w innym oknie. Wyjdź z tego grafiku i otwórz go ponownie.'
    )
    error.code = SHIFT_SPLIT_ERROR_CODES.STALE_SCHEDULE
    throw error
  }
  return true
}

export const getWorkingRequirementSummaries = shifts => {
  const regularShifts = (Array.isArray(shifts) ? shifts : []).filter(
    shift => !isExtraShift(shift)
  )
  const grouped = new Map()
  regularShifts.forEach(shift => {
    const requirementId = getShiftRequirementId(shift)
    if (!requirementId) return
    const summary = grouped.get(requirementId) || {
      requirementId,
      segments: [],
      totalMinutes: 0,
      assignedMinutes: 0,
      missingMinutes: 0,
      hasWarnings: false,
      status: REQUIREMENT_STATUSES.UNFILLED
    }
    const duration = getShiftDurationMinutes(shift)
    summary.segments.push(shift)
    summary.totalMinutes += duration
    if (shift.employeeId) {
      summary.assignedMinutes += duration
      summary.hasWarnings = summary.hasWarnings || Boolean(shift.warnings?.length)
    }
    grouped.set(requirementId, summary)
  })

  return [...grouped.values()].map(summary => {
    const missingMinutes = Math.max(0, summary.totalMinutes - summary.assignedMinutes)
    return {
      ...summary,
      missingMinutes,
      status: summary.assignedMinutes === 0
        ? REQUIREMENT_STATUSES.UNFILLED
        : missingMinutes > 0
          ? REQUIREMENT_STATUSES.PARTIAL
          : REQUIREMENT_STATUSES.FILLED
    }
  })
}

export const assignShiftManually = (
  shift,
  {
    employeeId,
    employeeNameSnapshot,
    decision = null,
    warnings = []
  } = {}
) => {
  const normalizedEmployeeId = String(employeeId || '').trim()
  const normalizedEmployeeName = String(
    employeeNameSnapshot || ''
  ).trim()

  if (!normalizedEmployeeId || !normalizedEmployeeName) {
    throw new Error('Brak danych pracownika do ręcznego przypisania.')
  }

  const normalizedWarnings = normalizeWarnings(warnings)

  return {
    ...(shift || {}),
    employeeId: normalizedEmployeeId,
    employeeNameSnapshot: normalizedEmployeeName,
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL,
    decision: buildDecision(decision, normalizedWarnings),
    warnings: normalizedWarnings
  }
}

export const clearRegularVacancyAssignment = shift => {
  if (isExtraShift(shift)) {
    throw new Error(
      'Zmiana dodatkowa musi zostać usunięta jako cały wpis.'
    )
  }

  return createEmptyRegularVacancy(shift)
}

export const createManualExtraShift = shift => assignShiftManually(
  {
    ...(shift || {}),
    origin: SHIFT_ORIGINS.MANUAL_EXTRA
  },
  shift
)

export const replaceShiftWarnings = (shift, warnings = []) => ({
  ...(shift || {}),
  warnings: normalizeWarnings(warnings)
})

export const getWorkingShiftCounters = shifts => {
  const normalizedShifts = Array.isArray(shifts) ? shifts : []
  const requirements = getWorkingRequirementSummaries(normalizedShifts)

  return {
    vacanciesCount: requirements.length,
    assignedCount: requirements.filter(
      requirement => requirement.status === REQUIREMENT_STATUSES.FILLED
    ).length,
    partiallyAssignedCount: requirements.filter(
      requirement => requirement.status === REQUIREMENT_STATUSES.PARTIAL
    ).length,
    unfilledCount: requirements.filter(
      requirement => requirement.status !== REQUIREMENT_STATUSES.FILLED
    ).length,
    extraShiftsCount: normalizedShifts.filter(isExtraShift).length
  }
}
