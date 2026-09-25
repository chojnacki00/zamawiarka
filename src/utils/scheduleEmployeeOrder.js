const normalizeId = value => String(value || '').trim()

const getEmployeeName = employee => (
  String(
    employee?.fullNameSnapshot ||
    employee?.displayName ||
    `${employee?.imie || ''} ${employee?.nazwisko || ''}`
  ).trim() || 'Pracownik bez nazwy'
)

const getPositionName = position => (
  String(position?.nazwa || position?.name || '').trim() ||
  'Bez stanowiska'
)

export const getPrimarySchedulePositionId = employee => {
  const assignments = Array.isArray(employee?.positionAssignments)
    ? employee.positionAssignments
    : []

  return assignments.reduce((primary, assignment, index) => {
    const positionId = normalizeId(assignment?.positionId)
    if (!positionId) return primary

    const competencyStars = Math.max(
      0,
      Number(assignment?.competencyStars) || 0
    )
    if (!primary || competencyStars > primary.competencyStars) {
      return { positionId, competencyStars, index }
    }
    return primary
  }, null)?.positionId || null
}

const getPositionGroupOrder = positions => {
  const normalized = (Array.isArray(positions) ? positions : []).map(
    (position, index) => ({
      id: normalizeId(position?.id || position?.positionId),
      name: getPositionName(position),
      displayOrder: Number(position?.displayOrder),
      snapshotIndex: index
    })
  ).filter(position => position.id)
  const hasSavedOrder = normalized.some(position => (
    Number.isFinite(position.displayOrder) && position.displayOrder > 0
  ))

  normalized.sort((first, second) => {
    if (hasSavedOrder) {
      const firstOrder = first.displayOrder > 0
        ? first.displayOrder
        : Number.MAX_SAFE_INTEGER
      const secondOrder = second.displayOrder > 0
        ? second.displayOrder
        : Number.MAX_SAFE_INTEGER
      const orderDifference = firstOrder - secondOrder
      if (orderDifference) return orderDifference
    }

    return first.name.localeCompare(second.name, 'pl') ||
      first.snapshotIndex - second.snapshotIndex
  })

  return new Map(normalized.map((position, index) => [position.id, index]))
}

export const buildDefaultScheduleEmployeeOrder = ({
  employees = [],
  positions = []
} = {}) => {
  const positionOrder = getPositionGroupOrder(positions)

  return [...employees]
    .filter(employee => normalizeId(employee?.id || employee?.employeeId))
    .sort((first, second) => {
      const firstPositionId = getPrimarySchedulePositionId(first)
      const secondPositionId = getPrimarySchedulePositionId(second)
      const firstGroup = positionOrder.has(firstPositionId)
        ? positionOrder.get(firstPositionId)
        : Number.MAX_SAFE_INTEGER
      const secondGroup = positionOrder.has(secondPositionId)
        ? positionOrder.get(secondPositionId)
        : Number.MAX_SAFE_INTEGER

      return firstGroup - secondGroup ||
        getEmployeeName(first).localeCompare(getEmployeeName(second), 'pl') ||
        normalizeId(first?.id || first?.employeeId).localeCompare(
          normalizeId(second?.id || second?.employeeId)
        )
    })
    .map(employee => normalizeId(employee?.id || employee?.employeeId))
}

export const resolveScheduleEmployeeOrder = ({
  employeeOrder,
  employees = [],
  positions = []
} = {}) => {
  const employeesById = new Map(employees.map(employee => [
    normalizeId(employee?.id || employee?.employeeId),
    employee
  ]).filter(([employeeId]) => employeeId))
  const defaultOrder = buildDefaultScheduleEmployeeOrder({
    employees,
    positions
  })
  const savedOrder = Array.isArray(employeeOrder)
    ? employeeOrder.map(normalizeId).filter(Boolean)
    : []
  const result = []
  const used = new Set()

  ;[...savedOrder, ...defaultOrder].forEach(employeeId => {
    if (!employeesById.has(employeeId) || used.has(employeeId)) return
    used.add(employeeId)
    result.push(employeeId)
  })

  return result
}

export const sortScheduleEmployees = options => {
  const employees = Array.isArray(options?.employees)
    ? options.employees
    : []
  const employeesById = new Map(employees.map(employee => [
    normalizeId(employee?.id || employee?.employeeId),
    employee
  ]))

  return resolveScheduleEmployeeOrder(options)
    .map(employeeId => employeesById.get(employeeId))
    .filter(Boolean)
}

export const moveScheduleEmployee = ({ employeeOrder, employeeId, direction }) => {
  const normalizedOrder = [...new Set(
    (Array.isArray(employeeOrder) ? employeeOrder : [])
      .map(normalizeId)
      .filter(Boolean)
  )]
  const sourceIndex = normalizedOrder.indexOf(normalizeId(employeeId))
  const targetIndex = sourceIndex + Number(direction)

  if (
    sourceIndex < 0 ||
    ![-1, 1].includes(Number(direction)) ||
    targetIndex < 0 ||
    targetIndex >= normalizedOrder.length
  ) return normalizedOrder

  const [movedEmployeeId] = normalizedOrder.splice(sourceIndex, 1)
  normalizedOrder.splice(targetIndex, 0, movedEmployeeId)
  return normalizedOrder
}
