import {
  getEmployeeFullName,
  normalizeCompensation,
  normalizePositionAssignments
} from './employeeAssignments.js'

const normalizeText = value => String(value ?? '').trim()
const normalizeComparableText = value => normalizeText(value)
  .toLocaleLowerCase('pl')

const LEGACY_POSITION_FIELDS = [
  'kompetencje',
  'positionId',
  'primaryPositionId',
  'stanowiskoId',
  'stanowisko',
  'roleId',
  'positionIds',
  'additionalPositionIds',
  'additionalRoles',
  'positions',
  'stanowiska'
]

const LEGACY_GROUP_FIELDS = [
  'employeeGroupId',
  'groupId',
  'grupaId',
  'group',
  'grupa',
  'groupIds',
  'groups',
  'employeeGroups',
  'grupy'
]

export const isRemovedEmployeeRecord = employee => (
  employee?.archived === true
)

export const buildRemovedEmployeeDictionaryCleanup = deleteValue => ({
  positionAssignments: [],
  employeeGroupIds: [],
  ...Object.fromEntries(
    [...LEGACY_POSITION_FIELDS, ...LEGACY_GROUP_FIELDS]
      .map(field => [field, deleteValue])
  )
})

const clampStars = value => {
  const stars = Number(value)
  return Number.isFinite(stars)
    ? Math.min(5, Math.max(1, Math.round(stars)))
    : null
}

const toReference = (value, defaults = {}) => {
  if (value === null || value === undefined || value === '') return null

  if (typeof value === 'object' && !Array.isArray(value)) {
    const id = normalizeText(
      value.id ??
      value.positionId ??
      value.groupId ??
      value.employeeGroupId
    )
    const name = normalizeText(
      value.name ??
      value.nazwa ??
      value.positionName ??
      value.groupName
    )
    if (!id && !name) return null
    return {
      ...defaults,
      id: id || null,
      name: name || null,
      stars: clampStars(
        value.competencyStars ?? value.stars ?? value.gwiazdki
      ) ?? defaults.stars ?? null
    }
  }

  const text = normalizeText(value)
  if (!text) return null
  return {
    ...defaults,
    id: text,
    name: defaults.identifierOnly === true ? null : text,
    stars: defaults.stars ?? null
  }
}

const addReference = (target, reference) => {
  if (!reference) return
  const key = [
    reference.source,
    reference.field,
    reference.id,
    reference.name
  ].join('|')
  if (!target.some(item => item.key === key)) {
    target.push({ key, ...reference })
  }
}

const addReferenceValues = (target, value, defaults) => {
  const values = Array.isArray(value) ? value : [value]
  values.forEach(item => addReference(
    target,
    toReference(item, defaults)
  ))
}

export const collectEmployeeDictionaryReferences = employee => {
  const positions = []
  const groups = []

  ;(Array.isArray(employee?.positionAssignments)
    ? employee.positionAssignments
    : []).forEach((assignment, index) => {
    addReference(positions, toReference(assignment, {
      source: 'current',
      field: 'positionAssignments',
      identifierOnly: true,
      relation: assignment?.primary === true || assignment?.isPrimary === true
        ? 'primary-position'
        : 'position-competency',
      stars: clampStars(assignment?.competencyStars),
      order: index
    }))
  })

  if (employee?.kompetencje && typeof employee.kompetencje === 'object') {
    Object.entries(employee.kompetencje).forEach(([positionId, stars]) => {
      addReference(positions, toReference(positionId, {
        source: 'legacy',
        field: 'kompetencje',
        identifierOnly: true,
        relation: 'legacy-competency',
        stars: clampStars(stars)
      }))
    })
  }

  ;[
    ['positionId', employee?.positionId, true],
    ['primaryPositionId', employee?.primaryPositionId, true],
    ['stanowiskoId', employee?.stanowiskoId, true],
    ['stanowisko', employee?.stanowisko, false],
    ['roleId', employee?.roleId, true]
  ].forEach(([field, value, identifierOnly]) => addReferenceValues(positions, value, {
    source: 'legacy',
    field,
    relation: 'legacy-primary-position',
    identifierOnly
  }))

  ;[
    ['positionIds', employee?.positionIds, true],
    ['additionalPositionIds', employee?.additionalPositionIds, true],
    ['additionalRoles', employee?.additionalRoles, true],
    ['positions', employee?.positions, false],
    ['stanowiska', employee?.stanowiska, false]
  ].forEach(([field, value, identifierOnly]) => addReferenceValues(positions, value, {
    source: 'legacy',
    field,
    relation: 'legacy-additional-position',
    identifierOnly
  }))

  addReferenceValues(groups, employee?.employeeGroupIds || [], {
    source: 'current',
    field: 'employeeGroupIds',
    relation: 'employee-group',
    identifierOnly: true
  })

  ;[
    ['employeeGroupId', employee?.employeeGroupId, true],
    ['groupId', employee?.groupId, true],
    ['grupaId', employee?.grupaId, true],
    ['group', employee?.group, false],
    ['grupa', employee?.grupa, false]
  ].forEach(([field, value, identifierOnly]) => addReferenceValues(groups, value, {
    source: 'legacy',
    field,
    relation: 'legacy-primary-group',
    identifierOnly
  }))

  ;[
    ['groupIds', employee?.groupIds, true],
    ['groups', employee?.groups, false],
    ['employeeGroups', employee?.employeeGroups, false],
    ['grupy', employee?.grupy, false]
  ].forEach(([field, value, identifierOnly]) => addReferenceValues(groups, value, {
    source: 'legacy',
    field,
    relation: 'legacy-groups',
    identifierOnly
  }))

  return { positions, groups }
}

const getDictionaryReferences = employee => (
  employee?.dictionaryReferences &&
  Array.isArray(employee.dictionaryReferences.positions) &&
  Array.isArray(employee.dictionaryReferences.groups)
    ? employee.dictionaryReferences
    : collectEmployeeDictionaryReferences(employee)
)

const referenceMatches = (reference, dictionaryItem, nameFields) => {
  const itemId = normalizeText(dictionaryItem?.id)
  const itemName = normalizeComparableText(
    nameFields.map(field => dictionaryItem?.[field]).find(Boolean)
  )
  return Boolean(
    (itemId && normalizeText(reference?.id) === itemId) ||
    (itemName && normalizeComparableText(reference?.name) === itemName)
  )
}

const resolveReferenceItem = (reference, dictionary, nameFields) => (
  dictionary.find(item => referenceMatches(reference, item, nameFields)) || null
)

const mergeLegacyCompetencies = employee => {
  const assignments = normalizePositionAssignments(
    employee?.positionAssignments
  )
  const assignmentsById = new Map(
    assignments.map(assignment => [assignment.positionId, assignment])
  )

  if (employee?.kompetencje && typeof employee.kompetencje === 'object') {
    Object.entries(employee.kompetencje).forEach(([positionId, stars]) => {
      const normalizedId = normalizeText(positionId)
      if (!normalizedId || assignmentsById.has(normalizedId)) return
      assignmentsById.set(normalizedId, {
        positionId: normalizedId,
        competencyStars: clampStars(stars) || 1,
        hourlyRateOverride: null
      })
    })
  }

  return [...assignmentsById.values()]
}

export const normalizeEmployeeData = (
  employee,
  id = null,
  { includeDictionaryReferences = false } = {}
) => {
  const normalized = {
    id: id || employee?.id || null,
    imie: normalizeText(employee?.imie),
    nazwisko: normalizeText(employee?.nazwisko),
    telefon: normalizeText(employee?.telefon),
    email: normalizeText(employee?.email),
    pin: normalizeText(employee?.pin),
    aktywny: employee?.aktywny !== false,
    archived: employee?.archived === true,
    archivedAt: employee?.archivedAt || null,
    employmentProfileId: employee?.employmentProfileId || null,
    employmentPercentage: Math.min(
      200,
      Math.max(5, Number(employee?.employmentPercentage) || 100)
    ),
    employeeGroupIds: [...new Set(
      (Array.isArray(employee?.employeeGroupIds)
        ? employee.employeeGroupIds
        : [])
        .map(normalizeText)
        .filter(Boolean)
    )],
    compensation: normalizeCompensation(employee),
    positionAssignments: mergeLegacyCompetencies(employee),
    permissionProfileId: employee?.permissionProfileId || null,
    schemaVersion: 3
  }

  if (includeDictionaryReferences) {
    normalized.dictionaryReferences = collectEmployeeDictionaryReferences(
      employee
    )
  }

  return normalized
}

export const getEmployeeDictionaryFormValues = ({
  employee,
  positions = [],
  groups = []
}) => {
  const assignmentsById = new Map(
    normalizePositionAssignments(employee?.positionAssignments)
      .map(assignment => [assignment.positionId, assignment])
  )
  const groupIds = new Set(
    Array.isArray(employee?.employeeGroupIds)
      ? employee.employeeGroupIds.map(normalizeText).filter(Boolean)
      : []
  )
  const references = getDictionaryReferences(employee)

  references.positions.forEach(reference => {
    const position = resolveReferenceItem(
      reference,
      positions,
      ['nazwa', 'name']
    )
    if (!position?.id || assignmentsById.has(position.id)) return
    assignmentsById.set(position.id, {
      positionId: position.id,
      competencyStars: reference.stars || 5,
      hourlyRateOverride: null
    })
  })

  references.groups.forEach(reference => {
    const group = resolveReferenceItem(reference, groups, ['name', 'nazwa'])
    if (group?.id) groupIds.add(group.id)
  })

  return {
    positionAssignments: [...assignmentsById.values()],
    employeeGroupIds: [...groupIds]
  }
}

const getEmployeeStatus = employee => {
  if (
    employee?.status === 'blocked' ||
    employee?.blocked === true
  ) {
    return {
      key: 'blocked',
      label: 'Zablokowany',
      visibleInTeam: true
    }
  }
  if (employee?.aktywny === false || employee?.status === 'inactive') {
    return {
      key: 'inactive',
      label: 'Nieaktywny',
      visibleInTeam: true
    }
  }
  return { key: 'active', label: 'Aktywny', visibleInTeam: true }
}

const positionDependencyLabel = reference => {
  if (reference.relation === 'primary-position') {
    return 'Stanowisko główne'
  }
  if (reference.relation === 'position-competency') {
    return `Kompetencja stanowiskowa${reference.stars ? ` ${reference.stars}★` : ''}`
  }
  if (reference.relation === 'legacy-primary-position') {
    return `Starsze pole stanowiska głównego (${reference.field})`
  }
  if (reference.relation === 'legacy-additional-position') {
    return `Starsze pole dodatkowego stanowiska (${reference.field})`
  }
  return `Starsza kompetencja${reference.stars ? ` ${reference.stars}★` : ''} (${reference.field})`
}

const groupDependencyLabel = reference => (
  reference.source === 'current'
    ? 'Przypisanie do grupy'
    : `Starsze pole grupy (${reference.field})`
)

const buildEmployeeUsage = (employee, dependencies) => {
  const status = getEmployeeStatus(employee)
  const labels = [...new Set(dependencies.map(item => item.label))]
  return {
    employeeId: employee?.id || null,
    employeeName: getEmployeeFullName(employee) || 'Pracownik bez nazwy',
    status: status.key,
    statusLabel: status.label,
    visibleInTeam: status.visibleInTeam,
    dependencies,
    dependencyLabels: labels
  }
}

export const findPositionUsage = ({
  position,
  employees = [],
  demandModels = []
}) => {
  const employeeUsage = employees.flatMap(employee => {
    if (isRemovedEmployeeRecord(employee)) return []
    const matches = getDictionaryReferences(employee).positions
      .filter(reference => referenceMatches(
        reference,
        position,
        ['nazwa', 'name']
      ))
      .map(reference => ({
        ...reference,
        label: positionDependencyLabel(reference)
      }))
    return matches.length ? [buildEmployeeUsage(employee, matches)] : []
  })

  const modelUsage = demandModels.flatMap(model => {
    const isUsed = Object.values(model?.days || {}).some(vacancies => (
      (Array.isArray(vacancies) ? vacancies : []).some(vacancy => (
        normalizeText(vacancy?.positionId) === normalizeText(position?.id)
      ))
    ))
    return isUsed
      ? [{
          modelId: model?.id || null,
          modelName: normalizeText(model?.name || model?.nazwa) ||
            'Model zapotrzebowania',
          dependencyLabel: 'Model zapotrzebowania'
        }]
      : []
  })

  return {
    type: 'position',
    dictionaryId: position?.id || null,
    dictionaryName: position?.nazwa || position?.name || 'Stanowisko',
    employees: employeeUsage,
    demandModels: modelUsage,
    employeeCount: employeeUsage.length,
    dependencyCount: employeeUsage.length + modelUsage.length,
    isUsed: employeeUsage.length > 0 || modelUsage.length > 0
  }
}

export const findGroupUsage = ({ group, employees = [] }) => {
  const employeeUsage = employees.flatMap(employee => {
    if (isRemovedEmployeeRecord(employee)) return []
    const matches = getDictionaryReferences(employee).groups
      .filter(reference => referenceMatches(
        reference,
        group,
        ['name', 'nazwa']
      ))
      .map(reference => ({
        ...reference,
        label: groupDependencyLabel(reference)
      }))
    return matches.length ? [buildEmployeeUsage(employee, matches)] : []
  })

  return {
    type: 'group',
    dictionaryId: group?.id || null,
    dictionaryName: group?.name || group?.nazwa || 'Grupa pracownicza',
    employees: employeeUsage,
    employeeCount: employeeUsage.length,
    dependencyCount: employeeUsage.length,
    isUsed: employeeUsage.length > 0
  }
}

export const assertDictionaryCanBeDeleted = usage => {
  if (!usage || usage.isUsed !== false) {
    const error = new Error(
      'Nie można usunąć elementu słownika, ponieważ nadal jest używany.'
    )
    error.code = 'dictionary/in-use'
    error.usage = usage || null
    throw error
  }
  return true
}

export const replaceEmployeeInList = (employees, employee) => {
  const index = employees.findIndex(item => item.id === employee.id)
  if (index === -1) return [...employees, employee]
  return employees.map((item, itemIndex) => (
    itemIndex === index ? employee : item
  ))
}

export const buildDictionaryUsageDiagnostic = usage => ({
  type: usage?.type || null,
  dictionaryName: usage?.dictionaryName || null,
  employeeCount: usage?.employeeCount || 0,
  demandModelCount: usage?.demandModels?.length || 0,
  employeeDependencies: (usage?.employees || []).map(employee => ({
    status: employee.status,
    visibleInTeam: employee.visibleInTeam,
    fields: employee.dependencies.map(item => item.field)
  }))
})
