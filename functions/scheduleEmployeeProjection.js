'use strict'

const SCHEDULE_EMPLOYEE_SCHEMA_VERSION = 1
const SCHEDULE_EMPLOYEE_LIST_LIMIT = 16

const normalizeText = value => String(value || '').trim()

const normalizeAssignments = employee => {
  const seen = new Set()
  return (Array.isArray(employee?.positionAssignments)
    ? employee.positionAssignments
    : [])
    .map(assignment => ({
      positionId: normalizeText(assignment?.positionId),
      competencyStars: Math.min(
        5,
        Math.max(0, Number(assignment?.competencyStars) || 0)
      )
    }))
    .filter(assignment => {
      if (!assignment.positionId || seen.has(assignment.positionId)) return false
      seen.add(assignment.positionId)
      return true
    })
}

const assertListLimit = (values, label) => {
  if (values.length > SCHEDULE_EMPLOYEE_LIST_LIMIT) {
    throw new Error(
      `${label} przekracza limit danych pracownika Grafiku (${SCHEDULE_EMPLOYEE_LIST_LIMIT}).`
    )
  }
  return values
}

const buildScheduleEmployeeFields = employee => {
  const assignments = assertListLimit(
    normalizeAssignments(employee),
    'Liczba stanowisk'
  )
  return {
    schedulePositionIds: assignments.map(assignment => assignment.positionId),
    scheduleCompetencyStars: assignments.map(
      assignment => assignment.competencyStars
    )
  }
}

const withScheduleEmployeeFields = employee => ({
  ...employee,
  ...buildScheduleEmployeeFields(employee)
})

const buildScheduleEmployeeProjection = (
  employee,
  employeeId,
  { updatedAt = employee?.updatedAt || null } = {}
) => {
  const id = normalizeText(employeeId || employee?.id)
  if (!id) throw new Error('Brakuje identyfikatora pracownika Grafiku.')
  const safeFields = buildScheduleEmployeeFields(employee)
  const employmentProfileId = normalizeText(employee?.employmentProfileId) || null
  const employeeGroupIds = assertListLimit(
    [...new Set(
      (Array.isArray(employee?.employeeGroupIds)
        ? employee.employeeGroupIds
        : [])
        .map(normalizeText)
        .filter(Boolean)
    )],
    'Liczba grup pracowniczych'
  )
  return {
    id,
    employeeId: id,
    imie: String(employee?.imie || ''),
    nazwisko: String(employee?.nazwisko || ''),
    aktywny: employee?.aktywny !== false,
    archived: employee?.archived === true,
    deletionPending: employee?.deletionPending === true,
    positionIds: safeFields.schedulePositionIds,
    competencyStars: safeFields.scheduleCompetencyStars,
    employeeGroupIds,
    employmentProfileId,
    employmentPercentage: employmentProfileId
      ? Math.min(200, Math.max(5, Number(employee?.employmentPercentage) || 100))
      : null,
    schemaVersion: SCHEDULE_EMPLOYEE_SCHEMA_VERSION,
    updatedAt
  }
}

module.exports = {
  SCHEDULE_EMPLOYEE_LIST_LIMIT,
  SCHEDULE_EMPLOYEE_SCHEMA_VERSION,
  buildScheduleEmployeeFields,
  buildScheduleEmployeeProjection,
  withScheduleEmployeeFields
}
