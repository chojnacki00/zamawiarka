import {
  ASSIGNMENT_SOURCES,
  clearRegularVacancyAssignment,
  getWorkingShiftCounters,
  isAutomaticAssignment,
  isExtraShift,
  isManualAssignment
} from './scheduleAssignments.js'
import {
  assertClosedScheduleDaysHaveNoShifts
} from './scheduleClosedDays.js'

export const GENERATOR_APPLICATION_ERROR_CODES = Object.freeze({
  STALE_PROPOSAL: 'schedule-generator/stale-proposal',
  INVALID_PROPOSAL: 'schedule-generator/invalid-proposal',
  UNDO_UNAVAILABLE: 'schedule-generator/undo-unavailable',
  UNDO_STALE: 'schedule-generator/undo-stale'
})

export const createGeneratorApplicationError = (code, message) => {
  const error = new Error(message)
  error.code = code
  return error
}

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

const normalizeWarnings = warnings => (
  Array.isArray(warnings) ? warnings.filter(Boolean).map(String) : []
)

const getDayKey = day => String(day?.date || day?.id || '').trim()

const getShiftKey = shift => String(shift?.id || '').trim()

const getAutomaticState = shift => {
  if (!isAutomaticAssignment(shift)) return null
  return {
    employeeId: String(shift.employeeId),
    employeeNameSnapshot: String(shift.employeeNameSnapshot || ''),
    assignmentSource: ASSIGNMENT_SOURCES.AUTO,
    decision: clone(shift.decision),
    warnings: normalizeWarnings(shift.warnings)
  }
}

const applyAutomaticState = (shift, state) => {
  if (!state) return clearRegularVacancyAssignment(shift)
  if (!state.employeeId || !state.employeeNameSnapshot) {
    throw createGeneratorApplicationError(
      GENERATOR_APPLICATION_ERROR_CODES.INVALID_PROPOSAL,
      'Propozycja generatora nie zawiera pełnych danych pracownika.'
    )
  }
  return {
    ...shift,
    employeeId: state.employeeId,
    employeeNameSnapshot: state.employeeNameSnapshot,
    assignmentSource: ASSIGNMENT_SOURCES.AUTO,
    decision: clone(state.decision),
    warnings: normalizeWarnings(state.warnings)
  }
}

const shiftsAreEqual = (first, second) => (
  JSON.stringify(first) === JSON.stringify(second)
)

export const buildGeneratorApplicationPlan = ({
  sourceDays = [],
  proposalDays = []
} = {}) => {
  assertClosedScheduleDaysHaveNoShifts(sourceDays)
  assertClosedScheduleDaysHaveNoShifts(proposalDays)

  const proposalByDate = new Map(
    proposalDays.map(day => [getDayKey(day), day])
  )
  const changedDays = []
  let addedCount = 0
  let changedCount = 0
  let removedCount = 0
  let assignedCount = 0
  let unfilledCount = 0

  const days = sourceDays.map(sourceDay => {
    const dayKey = getDayKey(sourceDay)
    const proposalDay = proposalByDate.get(dayKey)
    if (!dayKey || !proposalDay) {
      throw createGeneratorApplicationError(
        GENERATOR_APPLICATION_ERROR_CODES.INVALID_PROPOSAL,
        'Propozycja generatora nie obejmuje całego grafiku.'
      )
    }

    const sourceShifts = Array.isArray(sourceDay.workingShifts)
      ? sourceDay.workingShifts
      : []
    const proposalShifts = Array.isArray(proposalDay.workingShifts)
      ? proposalDay.workingShifts
      : []
    const proposalByShiftId = new Map(
      proposalShifts.map(shift => [getShiftKey(shift), shift])
    )
    const previousAssignments = []

    const nextShifts = sourceShifts.map(sourceShift => {
      const shiftId = getShiftKey(sourceShift)
      const proposedShift = proposalByShiftId.get(shiftId)
      if (!shiftId || !proposedShift) {
        throw createGeneratorApplicationError(
          GENERATOR_APPLICATION_ERROR_CODES.INVALID_PROPOSAL,
          `Propozycja nie zawiera zmiany ${shiftId || 'bez identyfikatora'}.`
        )
      }

      if (isExtraShift(sourceShift) || isManualAssignment(sourceShift)) {
        return clone(sourceShift)
      }

      previousAssignments.push({
        shiftId,
        automaticState: getAutomaticState(sourceShift)
      })
      const previousState = getAutomaticState(sourceShift)
      const proposedState = getAutomaticState(proposedShift)
      const nextShift = applyAutomaticState(sourceShift, proposedState)

      if (JSON.stringify(previousState) !== JSON.stringify(proposedState)) {
        if (!previousState && proposedState) addedCount += 1
        else if (previousState && !proposedState) removedCount += 1
        else changedCount += 1
      }
      return nextShift
    })

    const counters = getWorkingShiftCounters(nextShifts)
    assignedCount += counters.assignedCount
    unfilledCount += counters.unfilledCount
    const nextDay = { ...clone(sourceDay), workingShifts: nextShifts }

    if (!shiftsAreEqual(sourceShifts, nextShifts)) {
      changedDays.push({
        dayId: dayKey,
        previousAssignments,
        beforeWorkingRevision: Number(sourceDay.workingRevision) || 0,
        beforeHasUnpublishedChanges:
          sourceDay.hasUnpublishedChanges === true,
        nextDay
      })
    }
    return nextDay
  })

  return {
    days,
    changedDays,
    addedCount,
    changedCount,
    removedCount,
    assignedCount,
    unfilledCount,
    hasChanges: changedDays.length > 0
  }
}

export const restoreGeneratorApplicationDay = ({
  currentDay,
  previousAssignments = []
} = {}) => {
  const previousByShiftId = new Map(
    previousAssignments.map(item => [String(item?.shiftId || ''), item])
  )
  const nextShifts = (Array.isArray(currentDay?.workingShifts)
    ? currentDay.workingShifts
    : []).map(shift => {
    if (isExtraShift(shift) || isManualAssignment(shift)) return clone(shift)
    const previous = previousByShiftId.get(getShiftKey(shift))
    if (!previous) {
      throw createGeneratorApplicationError(
        GENERATOR_APPLICATION_ERROR_CODES.UNDO_STALE,
        'Nie można bezpiecznie cofnąć zmian, ponieważ zmieniła się struktura grafiku.'
      )
    }
    return applyAutomaticState(shift, previous.automaticState)
  })

  return { ...clone(currentDay), workingShifts: nextShifts }
}

export const assertGeneratorProposalRevision = ({
  schedule,
  days,
  expectedScheduleRevision,
  expectedDayRevisions
} = {}) => {
  if (
    Number(schedule?.workingRevision) !== Number(expectedScheduleRevision)
  ) {
    throw createGeneratorApplicationError(
      GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL,
      'Grafik zmienił się od czasu wygenerowania propozycji. Wygeneruj ją ponownie.'
    )
  }
  const expected = expectedDayRevisions || {}
  for (const day of days || []) {
    const dayKey = getDayKey(day)
    if (
      !Object.hasOwn(expected, dayKey) ||
      Number(day?.workingRevision) !== Number(expected[dayKey])
    ) {
      throw createGeneratorApplicationError(
        GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL,
        'Dni grafiku zmieniły się od czasu wygenerowania propozycji. Wygeneruj ją ponownie.'
      )
    }
  }
}

export const getGeneratorApplicationErrorMessage = error => {
  if (error?.code === GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL) {
    return error.message
  }
  if (error?.code === GENERATOR_APPLICATION_ERROR_CODES.UNDO_STALE) {
    return error.message
  }
  if (error?.code === GENERATOR_APPLICATION_ERROR_CODES.UNDO_UNAVAILABLE) {
    return 'Nie ma bezpiecznej operacji generatora do cofnięcia.'
  }
  return 'Nie udało się zapisać zmian generatora. Odśwież widok i spróbuj ponownie.'
}
