import {
  assignShiftManually,
  getWorkingRequirementSummaries,
  isSplitShiftSegment,
  splitRegularVacancy
} from './scheduleAssignments.js'

export const SPLIT_COPY_ERROR_CODES = {
  INVALID_SOURCE: 'split-copy/invalid-source',
  INVALID_TARGET: 'split-copy/invalid-target',
  STALE_SOURCE: 'split-copy/stale-source'
}

const createSplitCopyError = (code, message) => {
  const error = new Error(message)
  error.code = code
  return error
}

const getDayId = day => String(day?.date || day?.id || '').trim()

const getSourceDefinition = requirement => {
  const segments = [...(requirement?.segments || [])].sort(
    (first, second) => Number(first.segmentIndex) - Number(second.segmentIndex)
  )
  const isSplit = segments.length > 1 && segments.every(isSplitShiftSegment)
  if (!isSplit || segments.length < 2 || segments.length > 4) {
    throw createSplitCopyError(
      SPLIT_COPY_ERROR_CODES.INVALID_SOURCE,
      'Źródłem kopiowania musi być podzielona zmiana.'
    )
  }
  return {
    requirementId: requirement.requirementId,
    positionId: segments[0]?.positionId || null,
    positionName: segments[0]?.positionNameSnapshot || 'Stanowisko',
    from: requirement.from || segments[0]?.requirementFrom || segments[0]?.from,
    to: requirement.to || segments[0]?.requirementTo || segments.at(-1)?.to,
    segments,
    boundaryTimes: segments.slice(0, -1).map(segment => segment.to)
  }
}

export const getSplitCopyTargetOptions = ({
  days = [],
  sourceDayId,
  sourceRequirement
} = {}) => {
  const source = getSourceDefinition(sourceRequirement)

  return [...days]
    .sort((first, second) => getDayId(first).localeCompare(getDayId(second)))
    .flatMap(day => {
      const dayId = getDayId(day)
      const matching = getWorkingRequirementSummaries(day?.workingShifts)
        .filter(requirement => {
          const first = requirement.segments?.[0]
          const last = requirement.segments?.at(-1)
          const from = requirement.from || first?.requirementFrom || first?.from
          const to = requirement.to || first?.requirementTo || last?.to
          return first?.positionId === source.positionId &&
            from === source.from &&
            to === source.to &&
            !(dayId === sourceDayId && requirement.requirementId === source.requirementId)
        })

      if (!matching.length) {
        if (dayId === sourceDayId) return []
        return [{
          id: `${dayId}::missing`,
          dayId,
          shiftId: null,
          requirementId: null,
          date: day?.date || dayId,
          positionName: source.positionName,
          from: source.from,
          to: source.to,
          expectedDayRevision: Number(day?.workingRevision) || 0,
          selectable: false,
          reason: 'Brak pasującego wakatu.'
        }]
      }

      return matching.map((requirement, index) => {
        const onlyShift = requirement.segments?.[0] || null
        let reason = ''
        const isSplit = requirement.segments?.length > 1 &&
          requirement.segments.every(isSplitShiftSegment)
        if (isSplit) {
          reason = 'Ten wakat jest już podzielony.'
        } else if (!onlyShift || requirement.segments.length !== 1) {
          reason = 'Wakat ma nieprawidłową strukturę.'
        } else if (onlyShift.employeeId) {
          reason = 'Ten wakat jest już obsadzony.'
        }

        return {
          id: `${dayId}::${requirement.requirementId}`,
          dayId,
          shiftId: onlyShift?.id || null,
          requirementId: requirement.requirementId,
          date: day?.date || dayId,
          positionName: source.positionName,
          from: source.from,
          to: source.to,
          occurrence: index + 1,
          occurrenceCount: matching.length,
          expectedDayRevision: Number(day?.workingRevision) || 0,
          selectable: !reason,
          reason
        }
      })
    })
}

const getAssignmentsByIndex = assignments => new Map(
  (Array.isArray(assignments) ? assignments : [])
    .map(assignment => [Number(assignment?.segmentIndex), assignment])
)

export const copySplitRequirementToDay = ({
  day,
  targetShiftId,
  sourceRequirement,
  includeAssignments = false,
  assignments = []
} = {}) => {
  const source = getSourceDefinition(sourceRequirement)
  const workingShifts = Array.isArray(day?.workingShifts)
    ? day.workingShifts
    : []
  const targetIndex = workingShifts.findIndex(shift => shift?.id === targetShiftId)
  if (targetIndex === -1) {
    throw createSplitCopyError(
      SPLIT_COPY_ERROR_CODES.INVALID_TARGET,
      'Nie znaleziono wybranego wakatu docelowego.'
    )
  }

  const target = workingShifts[targetIndex]
  if (
    target?.origin === 'MANUAL_EXTRA' ||
    target?.requirementId ||
    target?.employeeId ||
    target?.positionId !== source.positionId ||
    target?.from !== source.from ||
    target?.to !== source.to
  ) {
    throw createSplitCopyError(
      SPLIT_COPY_ERROR_CODES.INVALID_TARGET,
      'Wybrany wakat nie jest już pustym, pasującym celem kopiowania.'
    )
  }

  const assignmentByIndex = getAssignmentsByIndex(assignments)
  const sourceAssigned = source.segments.filter(segment => segment.employeeId)
  if (includeAssignments) {
    const assignmentsMatchSource = sourceAssigned.every(segment => (
      assignmentByIndex.get(Number(segment.segmentIndex))?.employeeId ===
      segment.employeeId
    ))
    if (!assignmentsMatchSource || assignmentByIndex.size !== sourceAssigned.length) {
      throw createSplitCopyError(
        SPLIT_COPY_ERROR_CODES.STALE_SOURCE,
        'Obsada źródłowej zmiany uległa zmianie. Otwórz kopiowanie ponownie.'
      )
    }
  }

  const segments = splitRegularVacancy({
    shift: target,
    boundaryTimes: source.boundaryTimes
  }).map(segment => {
    if (!includeAssignments) return segment
    const assignment = assignmentByIndex.get(Number(segment.segmentIndex))
    if (!assignment) return segment
    return assignShiftManually(segment, {
      employeeId: assignment.employeeId,
      employeeNameSnapshot: assignment.employeeNameSnapshot,
      warnings: assignment.warnings,
      decision: assignment.decision
    })
  })

  const nextWorkingShifts = [
    ...workingShifts.slice(0, targetIndex),
    ...segments,
    ...workingShifts.slice(targetIndex + 1)
  ]

  return {
    day: {
      ...day,
      workingShifts: nextWorkingShifts
    },
    segments
  }
}

export const getSplitCopySourceDefinition = getSourceDefinition
