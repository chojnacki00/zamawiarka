const DEMAND_DAY_KEYS = [
  'sunday', 'monday', 'tuesday', 'wednesday',
  'thursday', 'friday', 'saturday'
]

const getDemandDayKey = dateKey => {
  if (!dateKey) return null
  const [year, month, day] = String(dateKey).split('-').map(Number)
  return DEMAND_DAY_KEYS[new Date(year, month - 1, day).getDay()] || null
}

const getTimeMinutes = timeValue => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(timeValue || ''))
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null
}

const getTimeRange = (timeFrom, timeTo) => {
  const start = getTimeMinutes(timeFrom)
  let end = getTimeMinutes(timeTo)
  if (start === null || end === null || start === end) return null
  if (end < start) end += 24 * 60
  return { start, end }
}

const getCompetencyStars = (employee, positionId) => {
  const assignment = Array.isArray(employee?.positionAssignments)
    ? employee.positionAssignments.find(item => item?.positionId === positionId)
    : null
  const stars = Number(assignment?.competencyStars)
  return Number.isFinite(stars) ? Math.min(5, Math.max(0, stars)) : 0
}

const getRequiredPeople = vacancy => {
  const count = Math.trunc(Number(vacancy?.requiredPeople))
  return Number.isFinite(count) && count >= 1 ? count : 1
}

export const doesAvailabilityCoverDemand = (availability, from, to) => {
  const type = availability?.type || 'full'
  if (type === 'unavailable') return false
  if (type === 'full' || type === 'preferred_off') return true
  if (type !== 'partial') return true
  const demand = getTimeRange(from, to)
  const available = getTimeRange(availability.timeFrom, availability.timeTo)
  return Boolean(
    demand && available &&
    available.start <= demand.start &&
    available.end >= demand.end
  )
}

export const evaluateAvailabilityDayCoverage = ({
  dateKey,
  period,
  demandModel,
  employees = [],
  availabilityByEmployee = {},
  getPositionName = positionId => positionId || 'Nieznane stanowisko'
}) => {
  if (!dateKey) return {
    periodName: '', modelName: '', message: 'Wybierz dzień w kalendarzu.',
    shortageCount: 0, groups: []
  }
  if (!period) return {
    periodName: '', modelName: '',
    message: 'Ten dzień nie ma przypisanego okresu i modelu zapotrzebowania.',
    shortageCount: 0, groups: []
  }
  if (period.blockedDates?.includes(dateKey)) return {
    periodName: period.name || 'Okres bez nazwy', modelName: '',
    message: 'Ten dzień został wyłączony z okresu dyspozycji.',
    status: 'empty', matchedCount: 0, hardMatchedCount: 0,
    shortageCount: 0, preferredOffUsedCount: 0,
    affectedPositionNames: [], groups: []
  }
  if (!period.demandModelId) return {
    periodName: period.name || 'Okres bez nazwy', modelName: '',
    message: 'Do tego okresu nie przypisano modelu zapotrzebowania.',
    shortageCount: 0, groups: []
  }
  if (!demandModel) return {
    periodName: period.name || 'Okres bez nazwy', modelName: '',
    message: 'Nie znaleziono modelu przypisanego do tego okresu.',
    shortageCount: 0, groups: []
  }

  const dayKey = getDemandDayKey(dateKey)
  const vacancies = Array.isArray(demandModel.days?.[dayKey])
    ? demandModel.days[dayKey]
    : []
  const slots = []
  vacancies.forEach((vacancy, vacancyIndex) => {
    if (!vacancy?.positionId || !vacancy?.from || !vacancy?.to ||
      vacancy.from === vacancy.to) return
    const range = getTimeRange(vacancy.from, vacancy.to)
    for (let index = 0; index < getRequiredPeople(vacancy); index += 1) {
      slots.push({
        id: `${vacancy.id || `vacancy-${vacancyIndex}`}-slot-${index + 1}`,
        positionId: vacancy.positionId,
        positionName: vacancy.positionNameSnapshot ||
          getPositionName(vacancy.positionId),
        from: vacancy.from,
        to: vacancy.to,
        duration: range ? range.end - range.start : 0
      })
    }
  })

  const competencyCount = employee => (employee.positionAssignments || [])
    .filter(item => Number(item?.competencyStars) >= 1).length
  slots.forEach(slot => {
    const candidates = employees
      .filter(employee => (
        getCompetencyStars(employee, slot.positionId) >= 1 &&
        doesAvailabilityCoverDemand(
          availabilityByEmployee[employee.id] || null,
          slot.from,
          slot.to
        )
      ))
      .map(employee => ({
        employeeId: employee.id,
        isPreferredOff:
          availabilityByEmployee[employee.id]?.type === 'preferred_off',
        competencyCount: competencyCount(employee),
        sortName: `${employee.nazwisko || ''} ${employee.imie || ''}`
      }))
      .sort((first, second) => {
        if (first.isPreferredOff !== second.isPreferredOff) {
          return first.isPreferredOff ? 1 : -1
        }
        if (first.competencyCount !== second.competencyCount) {
          return first.competencyCount - second.competencyCount
        }
        return first.sortName.localeCompare(second.sortName, 'pl')
      })
    slot.candidates = candidates
    slot.candidateIds = candidates.map(candidate => candidate.employeeId)
    slot.hardCandidateIds = candidates
      .filter(candidate => !candidate.isPreferredOff)
      .map(candidate => candidate.employeeId)
  })

  const orderedSlots = [...slots].sort((first, second) => {
    if (first.hardCandidateIds.length !== second.hardCandidateIds.length) {
      return first.hardCandidateIds.length - second.hardCandidateIds.length
    }
    if (first.candidateIds.length !== second.candidateIds.length) {
      return first.candidateIds.length - second.candidateIds.length
    }
    if (first.duration !== second.duration) return second.duration - first.duration
    if (first.from !== second.from) return first.from.localeCompare(second.from)
    return first.positionName.localeCompare(second.positionName, 'pl')
  })
  const slotById = new Map(slots.map(slot => [slot.id, slot]))
  const employeeToSlot = new Map()
  const tryAssignSlot = (slotId, allowPreferredOff, visited) => {
    const slot = slotById.get(slotId)
    if (!slot) return false
    const candidates = allowPreferredOff ? slot.candidateIds : slot.hardCandidateIds
    for (const employeeId of candidates) {
      if (visited.has(employeeId)) continue
      visited.add(employeeId)
      const previousSlotId = employeeToSlot.get(employeeId)
      if (!previousSlotId || tryAssignSlot(previousSlotId, allowPreferredOff, visited)) {
        employeeToSlot.set(employeeId, slotId)
        return true
      }
    }
    return false
  }
  orderedSlots.forEach(slot => tryAssignSlot(slot.id, false, new Set()))
  const hardMatchedCount = new Set(employeeToSlot.values()).size
  let assignedSlotIds = new Set(employeeToSlot.values())
  orderedSlots.forEach(slot => {
    if (assignedSlotIds.has(slot.id)) return
    tryAssignSlot(slot.id, true, new Set())
    assignedSlotIds = new Set(employeeToSlot.values())
  })
  const slotToEmployee = new Map()
  employeeToSlot.forEach((slotId, employeeId) => slotToEmployee.set(slotId, employeeId))
  slots.forEach(slot => {
    slot.assignedEmployeeId = slotToEmployee.get(slot.id) || null
  })

  const groupsMap = new Map()
  slots.forEach(slot => {
    if (!groupsMap.has(slot.positionId)) groupsMap.set(slot.positionId, {
      positionId: slot.positionId,
      positionName: slot.positionName,
      slots: []
    })
    groupsMap.get(slot.positionId).slots.push(slot)
  })
  const groups = [...groupsMap.values()]
    .map(group => ({
      ...group,
      slots: group.slots.sort((first, second) => (
        first.from.localeCompare(second.from) ||
        first.to.localeCompare(second.to) ||
        first.id.localeCompare(second.id)
      ))
    }))
    .sort((first, second) => first.positionName.localeCompare(second.positionName, 'pl'))
  const shortageCount = slots.filter(slot => !slot.assignedEmployeeId).length
  const preferredOffUsedCount = [...employeeToSlot.keys()].filter(employeeId => (
    availabilityByEmployee[employeeId]?.type === 'preferred_off'
  )).length
  const affectedSlotIds = new Set(
    slots.filter(slot => !slot.assignedEmployeeId).map(slot => slot.id)
  )
  const visitedEmployees = new Set()
  const pendingSlots = [...affectedSlotIds]
  while (pendingSlots.length) {
    const slot = slotById.get(pendingSlots.shift())
    if (!slot) continue
    slot.candidateIds.forEach(employeeId => {
      if (visitedEmployees.has(employeeId)) return
      visitedEmployees.add(employeeId)
      const assignedSlotId = employeeToSlot.get(employeeId)
      if (assignedSlotId && !affectedSlotIds.has(assignedSlotId)) {
        affectedSlotIds.add(assignedSlotId)
        pendingSlots.push(assignedSlotId)
      }
    })
  }
  const affectedPositionNames = [...new Set(
    [...affectedSlotIds]
      .map(slotId => slotById.get(slotId)?.positionName)
      .filter(Boolean)
  )].sort((first, second) => first.localeCompare(second, 'pl'))

  return {
    periodName: period.name || 'Okres bez nazwy',
    modelName: demandModel.name || 'Model bez nazwy',
    message: slots.length
      ? ''
      : 'Model nie przewiduje zapotrzebowania na ten dzień.',
    status: slots.length === 0
      ? 'empty'
      : shortageCount > 0
        ? 'shortage'
        : preferredOffUsedCount > 0
          ? 'preferred'
          : 'complete',
    matchedCount: employeeToSlot.size,
    hardMatchedCount,
    shortageCount,
    preferredOffUsedCount,
    affectedPositionNames,
    groups
  }
}

export const evaluateEmployeeCoverageChange = ({
  availabilityType,
  currentCoverage,
  proposedCoverage
}) => {
  const currentAffected = new Set(currentCoverage?.affectedPositionNames || [])
  const newAffectedPosition = (proposedCoverage?.affectedPositionNames || [])
    .some(positionName => !currentAffected.has(positionName))
  const worsensCoverage = (
    Number(proposedCoverage?.matchedCount || 0) <
      Number(currentCoverage?.matchedCount || 0) ||
    (Number(proposedCoverage?.shortageCount || 0) > 0 && newAffectedPosition)
  )
  return {
    worsensCoverage,
    blocked: availabilityType !== 'preferred_off' && worsensCoverage,
    affectedPositionNames: proposedCoverage?.affectedPositionNames || []
  }
}

export const listCoverageShortages = ({ dateKey, coverage }) => {
  const grouped = new Map()
  ;(coverage?.groups || []).forEach(group => {
    ;(group.slots || []).filter(slot => !slot.assignedEmployeeId).forEach(slot => {
      const key = `${group.positionId}__${slot.from}__${slot.to}`
      const item = grouped.get(key) || {
        date: dateKey,
        positionId: group.positionId,
        positionName: group.positionName,
        from: slot.from,
        to: slot.to,
        missingCount: 0
      }
      item.missingCount += 1
      grouped.set(key, item)
    })
  })
  return [...grouped.values()]
}

export const evaluatePeriodOpeningCoverageShortages = ({
  period,
  openedDaySnapshots = [],
  employees = [],
  availabilityEntries = []
}) => {
  const activeEmployees = employees.filter(employee => (
    employee?.aktywny !== false &&
    employee?.archived !== true &&
    employee?.deleted !== true
  ))
  const availabilityByDate = new Map()

  availabilityEntries.forEach(entry => {
    if (!entry?.date || !entry?.employeeId) return
    if (!availabilityByDate.has(entry.date)) {
      availabilityByDate.set(entry.date, {})
    }
    availabilityByDate.get(entry.date)[entry.employeeId] = entry
  })

  return openedDaySnapshots.flatMap(day => {
    const coverage = evaluateAvailabilityDayCoverage({
      dateKey: day.date,
      period: {
        ...period,
        demandModelId: day.demandModelId
      },
      demandModel: day.demandModelSnapshot,
      employees: activeEmployees,
      availabilityByEmployee: availabilityByDate.get(day.date) || {}
    })

    return listCoverageShortages({
      dateKey: day.date,
      coverage
    })
  })
}

export const buildManagerCoverageWarningMessage = (
  currentCoverage,
  proposedCoverage,
  dateLabel = ''
) => {
  const prefix = dateLabel ? `Dzień ${dateLabel}: ` : ''
  if (proposedCoverage.status === 'shortage') {
    const count = proposedCoverage.shortageCount || 0
    const label = count === 1
      ? '1 wakat pozostanie nieobsadzony'
      : count % 10 >= 2 && count % 10 <= 4 &&
          (count % 100 < 12 || count % 100 > 14)
        ? `${count} wakaty pozostaną nieobsadzone`
        : `${count} wakatów pozostanie nieobsadzonych`
    const positions = proposedCoverage.affectedPositionNames || []
    const positionsMessage = positions.length
      ? ` Problem dotyczy stanowisk: ${positions.join(', ')}.`
      : ''
    const beginning = currentCoverage.status === 'shortage'
      ? 'po zapisaniu dzień nadal będzie miał problem z obsadą. '
      : 'ta zmiana spowoduje problem z obsadą. '
    return `${prefix}${beginning}${label}.${positionsMessage}`
  }
  if (proposedCoverage.status === 'preferred') {
    return `${prefix}po tej zmianie pełna obsada będzie możliwa ` +
      'tylko z wykorzystaniem pracownika mającego prośbę o wolne.'
  }
  return ''
}
