const REMOVED_EMPLOYEE_STATUSES = new Set([
  'archived',
  'deleted',
  'removed'
])

const normalizeStatus = value => String(value || '')
  .trim()
  .toLocaleLowerCase('pl')

export const isCurrentPlanningEmployeeRecord = employee => {
  if (!employee || typeof employee !== 'object') return false
  if (
    employee.archived === true ||
    employee.deletionPending === true ||
    employee.deleted === true ||
    employee.isDeleted === true ||
    Boolean(employee.deletedAt) ||
    Boolean(employee.removedAt)
  ) return false

  return ![
    employee.status,
    employee.lifecycleStatus,
    employee.restaurantRelationshipStatus,
    employee.membershipStatus
  ].some(status => REMOVED_EMPLOYEE_STATUSES.has(normalizeStatus(status)))
}
