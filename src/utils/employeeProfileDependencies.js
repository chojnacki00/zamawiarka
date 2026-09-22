import { getEmployeeFullName } from './employeeAssignments.js'

const normalizeId = value => String(value || '').trim()

export const isCurrentEmployeeProfileRecord = employee => (
  Boolean(employee) && employee.archived !== true
)

export const getEmployeeProfileDependencies = ({
  employees = [],
  profileId,
  field
} = {}) => {
  const normalizedProfileId = normalizeId(profileId)
  if (!normalizedProfileId || !field) return []

  return employees
    .filter(isCurrentEmployeeProfileRecord)
    .filter(employee => normalizeId(employee?.[field]) === normalizedProfileId)
    .map(employee => ({
      employeeId: normalizeId(employee?.id),
      employeeName: getEmployeeFullName(employee) || 'Pracownik bez nazwy',
      active: employee?.aktywny !== false,
      statusLabel: employee?.aktywny === false ? 'Nieaktywny' : 'Aktywny'
    }))
    .sort((first, second) => (
      first.employeeName.localeCompare(second.employeeName, 'pl')
    ))
}

export const createProfileInUseError = ({ profileType, dependencies }) => {
  const count = dependencies.length
  const error = new Error(
    `${profileType} jest przypisany do ${count} ${count === 1 ? 'pracownika' : 'pracowników'}.`
  )
  error.code = 'profile/in-use'
  error.dependencies = dependencies
  return error
}
