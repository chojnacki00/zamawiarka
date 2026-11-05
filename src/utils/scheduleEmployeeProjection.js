export const SCHEDULE_EMPLOYEE_SCHEMA_VERSION = 1
export const SCHEDULE_EMPLOYEE_LIST_LIMIT = 16

export const SCHEDULE_EMPLOYEE_FIELDS = Object.freeze([
  'id',
  'employeeId',
  'imie',
  'nazwisko',
  'aktywny',
  'archived',
  'deletionPending',
  'positionIds',
  'competencyStars',
  'employeeGroupIds',
  'employmentProfileId',
  'employmentPercentage',
  'schemaVersion',
  'updatedAt'
])

const normalizeText = value => String(value || '').trim()

const normalizePercentage = (profileId, value) => {
  if (!profileId) return null
  return Math.min(200, Math.max(5, Number(value) || 100))
}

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

const normalizeGroups = employee => [...new Set(
  (Array.isArray(employee?.employeeGroupIds)
    ? employee.employeeGroupIds
    : [])
    .map(normalizeText)
    .filter(Boolean)
)]

const assertListLimit = (values, label) => {
  if (values.length > SCHEDULE_EMPLOYEE_LIST_LIMIT) {
    throw new Error(
      `${label} przekracza limit danych pracownika Grafiku (${SCHEDULE_EMPLOYEE_LIST_LIMIT}).`
    )
  }
  return values
}

export const buildScheduleEmployeeFields = employee => {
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

export const withScheduleEmployeeFields = employee => ({
  ...employee,
  ...buildScheduleEmployeeFields(employee)
})

export const buildScheduleEmployeeProjection = (
  employee,
  employeeId,
  { updatedAt = employee?.updatedAt || null } = {}
) => {
  const id = normalizeText(employeeId || employee?.id)
  if (!id) throw new Error('Brakuje identyfikatora pracownika Grafiku.')

  const safeFields = buildScheduleEmployeeFields(employee)
  const employmentProfileId = normalizeText(employee?.employmentProfileId) || null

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
    employeeGroupIds: assertListLimit(
      normalizeGroups(employee),
      'Liczba grup pracowniczych'
    ),
    employmentProfileId,
    employmentPercentage: normalizePercentage(
      employmentProfileId,
      employee?.employmentPercentage
    ),
    schemaVersion: SCHEDULE_EMPLOYEE_SCHEMA_VERSION,
    updatedAt
  }
}

export const normalizeScheduleEmployeeProjection = (
  projection,
  documentId = projection?.id
) => {
  const id = normalizeText(documentId || projection?.employeeId)
  const rawPositionIds = Array.isArray(projection?.positionIds)
    ? projection.positionIds
    : []
  const rawCompetencyStars = Array.isArray(projection?.competencyStars)
    ? projection.competencyStars
    : []
  const rawEmployeeGroupIds = Array.isArray(projection?.employeeGroupIds)
    ? projection.employeeGroupIds
    : []
  const positionIds = rawPositionIds.map(normalizeText)
  const competencyStars = rawCompetencyStars.map(Number)

  if (
    !id ||
    projection?.id !== id ||
    projection?.employeeId !== id ||
    projection?.schemaVersion !== SCHEDULE_EMPLOYEE_SCHEMA_VERSION ||
    positionIds.length !== competencyStars.length ||
    positionIds.length > SCHEDULE_EMPLOYEE_LIST_LIMIT ||
    rawEmployeeGroupIds.length > SCHEDULE_EMPLOYEE_LIST_LIMIT ||
    rawPositionIds.some(value => typeof value !== 'string' || !value.trim()) ||
    rawCompetencyStars.some(value => (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 5
    )) ||
    rawEmployeeGroupIds.some(value => (
      typeof value !== 'string' || !value.trim()
    ))
  ) {
    throw new Error(
      'Dane pracowników Grafiku są niekompletne. Przygotuj projekcję ponownie.'
    )
  }

  return {
    id,
    employeeId: id,
    imie: normalizeText(projection?.imie),
    nazwisko: normalizeText(projection?.nazwisko),
    aktywny: projection?.aktywny !== false,
    archived: projection?.archived === true,
    deletionPending: projection?.deletionPending === true,
    positionAssignments: positionIds.map((positionId, index) => ({
      positionId,
      competencyStars: competencyStars[index]
    })).filter(assignment => assignment.positionId),
    employeeGroupIds: [...new Set(
      rawEmployeeGroupIds
        .map(normalizeText)
        .filter(Boolean)
    )],
    employmentProfileId:
      normalizeText(projection?.employmentProfileId) || null,
    employmentPercentage:
      projection?.employmentProfileId
        ? normalizePercentage(
            projection.employmentProfileId,
            projection.employmentPercentage
          )
        : null,
    schemaVersion: SCHEDULE_EMPLOYEE_SCHEMA_VERSION,
    updatedAt: projection?.updatedAt || null
  }
}

export const assertScheduleEmployeeProjectionFields = projection => {
  const unexpected = Object.keys(projection || {}).filter(
    field => !SCHEDULE_EMPLOYEE_FIELDS.includes(field)
  )
  if (unexpected.length) {
    throw new Error(
      `Projekcja pracownika zawiera niedozwolone pola: ${unexpected.join(', ')}.`
    )
  }
  normalizeScheduleEmployeeProjection(projection, projection?.id)
  return true
}
