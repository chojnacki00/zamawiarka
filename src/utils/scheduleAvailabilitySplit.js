import {
  assignShiftManually,
  splitRegularVacancy
} from './scheduleAssignments.js'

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

const getTimeInterval = (from, to) => {
  const start = parseTimeMinutes(from)
  let end = parseTimeMinutes(to)
  if (start === null || end === null || start === end) return null
  if (end <= start) end += MINUTES_PER_DAY
  return { start, end }
}

const alignAvailabilityToShift = (availability, shiftInterval) => {
  const variants = [-MINUTES_PER_DAY, 0, MINUTES_PER_DAY].map(offset => ({
    start: availability.start + offset,
    end: availability.end + offset
  }))

  return variants
    .map(interval => ({
      ...interval,
      overlap: Math.max(0, Math.min(interval.end, shiftInterval.end) - Math.max(interval.start, shiftInterval.start)),
      distance: Math.abs(interval.start - shiftInterval.start)
    }))
    .sort((first, second) => (
      second.overlap - first.overlap ||
      first.distance - second.distance ||
      first.start - second.start
    ))[0]
}

export const getAvailabilityEdgeSplitProposal = ({
  shift,
  availabilityEntry
} = {}) => {
  if (availabilityEntry?.type !== 'partial') return null

  const shiftInterval = getTimeInterval(shift?.from, shift?.to)
  const availability = getTimeInterval(
    availabilityEntry?.timeFrom,
    availabilityEntry?.timeTo
  )
  if (!shiftInterval || !availability) return null

  const aligned = alignAvailabilityToShift(availability, shiftInterval)
  const overlapStart = Math.max(shiftInterval.start, aligned.start)
  const overlapEnd = Math.min(shiftInterval.end, aligned.end)
  if (overlapStart >= overlapEnd) return null

  const coversStart = overlapStart === shiftInterval.start
  const coversEnd = overlapEnd === shiftInterval.end
  if (coversStart === coversEnd) return null

  const boundary = coversStart ? overlapEnd : overlapStart
  if (boundary <= shiftInterval.start || boundary >= shiftInterval.end) return null

  return {
    assignedPart: coversStart ? 'first' : 'second',
    boundaryTime: formatTimeMinutes(boundary),
    employeePart: coversStart
      ? { from: shift.from, to: formatTimeMinutes(boundary) }
      : { from: formatTimeMinutes(boundary), to: shift.to },
    vacancyPart: coversStart
      ? { from: formatTimeMinutes(boundary), to: shift.to }
      : { from: shift.from, to: formatTimeMinutes(boundary) }
  }
}

export const splitAndAssignRegularVacancy = ({
  shift,
  boundaryTime,
  assignedPart,
  employeeId,
  employeeNameSnapshot,
  warnings = [],
  decision = null
} = {}) => {
  if (!['first', 'second'].includes(assignedPart)) {
    throw new Error('Nie wskazano części zmiany dla pracownika.')
  }

  const segments = splitRegularVacancy({
    shift,
    boundaryTimes: [boundaryTime]
  })
  const assignedIndex = assignedPart === 'first' ? 0 : 1
  const assignedSegment = assignShiftManually(segments[assignedIndex], {
    employeeId,
    employeeNameSnapshot,
    warnings,
    decision
  })
  const nextSegments = segments.map((segment, index) => (
    index === assignedIndex ? assignedSegment : segment
  ))

  return {
    segments: nextSegments,
    assignedSegment,
    vacancySegment: nextSegments[assignedIndex === 0 ? 1 : 0]
  }
}
