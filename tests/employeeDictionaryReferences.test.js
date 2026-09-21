import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  assertDictionaryCanBeDeleted,
  buildRemovedEmployeeDictionaryCleanup,
  findGroupUsage,
  findPositionUsage,
  getEmployeeDictionaryFormValues,
  normalizeEmployeeData,
  replaceEmployeeInList
} from '../src/utils/employeeDictionaryReferences.js'

const pizzer = { id: 'position-pizzer', nazwa: 'Pizzer' }
const kitchen = { id: 'group-kitchen', name: 'Kuchnia' }
const employee = (overrides = {}) => ({
  id: 'employee-1',
  imie: 'Jan',
  nazwisko: 'Kowalski',
  aktywny: true,
  positionAssignments: [],
  employeeGroupIds: [],
  ...overrides
})

test('nieużywane stanowisko można usunąć', () => {
  const usage = findPositionUsage({ position: pizzer, employees: [] })
  assert.equal(usage.isUsed, false)
  assert.equal(assertDictionaryCanBeDeleted(usage), true)
})

test('starsze główne stanowisko blokuje usunięcie', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({ positionId: pizzer.id })]
  })
  assert.equal(usage.isUsed, true)
  assert.match(usage.employees[0].dependencyLabels[0], /stanowiska głównego/i)
})

test('aktywny pracownik z aktualną kompetencją blokuje usunięcie stanowiska', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      positionAssignments: [{
        positionId: pizzer.id,
        competencyStars: 4
      }]
    })]
  })
  assert.equal(usage.employeeCount, 1)
  assert.match(usage.employees[0].dependencyLabels[0], /4★/)
})

test('starszy obiekt kompetencje jest wykrywany', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({ kompetencje: { [pizzer.id]: 5 } })]
  })
  assert.equal(usage.isUsed, true)
  assert.match(usage.employees[0].dependencyLabels.join(' '), /Starsza kompetencja 5★/)
})

test('nieaktywny pracownik pozostaje bieżącą zależnością stanowiska', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      aktywny: false,
      positionAssignments: [{ positionId: pizzer.id, competencyStars: 3 }]
    })]
  })
  assert.equal(usage.employeeCount, 1)
  assert.equal(usage.employees[0].statusLabel, 'Nieaktywny')
  assert.equal(usage.employees[0].visibleInTeam, true)
})

test('usunięty pracownik z positionAssignments nie blokuje stanowiska', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      archived: true,
      positionAssignments: [{ positionId: pizzer.id, competencyStars: 3 }]
    })]
  })
  assert.equal(usage.isUsed, false)
  assert.equal(usage.employeeCount, 0)
})

test('usunięty pracownik ze starszą kompetencją 5★ nie blokuje stanowiska', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      archived: true,
      kompetencje: { [pizzer.id]: 5 }
    })]
  })
  assert.equal(usage.isUsed, false)
  assert.deepEqual(usage.employees, [])
})

test('nieużywaną grupę można usunąć', () => {
  const usage = findGroupUsage({ group: kitchen, employees: [] })
  assert.equal(usage.isUsed, false)
  assert.equal(assertDictionaryCanBeDeleted(usage), true)
})

test('aktualne przypisanie grupy blokuje usunięcie', () => {
  const usage = findGroupUsage({
    group: kitchen,
    employees: [employee({ employeeGroupIds: [kitchen.id] })]
  })
  assert.equal(usage.isUsed, true)
  assert.deepEqual(usage.employees[0].dependencyLabels, [
    'Przypisanie do grupy'
  ])
})

test('nieaktywny pracownik blokuje używaną grupę', () => {
  const usage = findGroupUsage({
    group: kitchen,
    employees: [employee({
      aktywny: false,
      employeeGroupIds: [kitchen.id]
    })]
  })
  assert.equal(usage.isUsed, true)
  assert.equal(usage.employees[0].statusLabel, 'Nieaktywny')
})

test('usunięty pracownik ze starym employeeGroupIds nie blokuje grupy', () => {
  const usage = findGroupUsage({
    group: kitchen,
    employees: [employee({
      archived: true,
      employeeGroupIds: [kitchen.id]
    })]
  })
  assert.equal(usage.isUsed, false)
  assert.equal(usage.employeeCount, 0)
})

test('starsze pole grupy jako obiekt albo nazwa jest wykrywane', () => {
  const objectUsage = findGroupUsage({
    group: kitchen,
    employees: [employee({ group: { id: kitchen.id, name: 'Kuchnia' } })]
  })
  const nameUsage = findGroupUsage({
    group: kitchen,
    employees: [employee({ groups: ['Kuchnia'] })]
  })
  assert.equal(objectUsage.isUsed, true)
  assert.equal(nameUsage.isUsed, true)
  assert.match(nameUsage.employees[0].dependencyLabels[0], /Starsze pole grupy/)
})

test('licznik grupy odpowiada unikalnej liście pracowników', () => {
  const usage = findGroupUsage({
    group: kitchen,
    employees: [
      employee({
        id: 'employee-1',
        employeeGroupIds: [kitchen.id],
        groups: ['Kuchnia']
      }),
      employee({
        id: 'employee-2',
        imie: 'Anna',
        employeeGroupId: kitchen.id
      })
    ]
  })
  assert.equal(usage.employeeCount, 2)
  assert.equal(usage.employees.length, 2)
})

test('formularz pokazuje zgodne starsze przypisania stanowisk i grup', () => {
  const values = getEmployeeDictionaryFormValues({
    employee: employee({
      roleId: pizzer.id,
      kompetencje: { [pizzer.id]: 4 },
      groups: [{ name: 'Kuchnia' }]
    }),
    positions: [pizzer],
    groups: [kitchen]
  })
  assert.deepEqual(values.employeeGroupIds, [kitchen.id])
  assert.equal(values.positionAssignments.length, 1)
  assert.equal(values.positionAssignments[0].positionId, pizzer.id)
  assert.equal(values.positionAssignments[0].competencyStars, 4)
})

test('zapis po świadomym usunięciu przypisań nie odtwarza pól starszego schematu', () => {
  const normalized = normalizeEmployeeData({
    ...employee(),
    positionAssignments: [],
    employeeGroupIds: [],
    dictionaryReferences: {
      positions: [{ id: pizzer.id, field: 'kompetencje' }],
      groups: [{ id: kitchen.id, field: 'groups' }]
    }
  })
  assert.deepEqual(normalized.positionAssignments, [])
  assert.deepEqual(normalized.employeeGroupIds, [])
  assert.equal('kompetencje' in normalized, false)
  assert.equal('groups' in normalized, false)
  assert.equal('dictionaryReferences' in normalized, false)
})

test('przyszłe usunięcie pracownika czyści bieżące i starsze przypisania słowników', () => {
  const deletedField = Symbol('delete-field')
  const cleanup = buildRemovedEmployeeDictionaryCleanup(deletedField)
  const legacyFields = [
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
    'stanowiska',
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

  assert.deepEqual(cleanup.positionAssignments, [])
  assert.deepEqual(cleanup.employeeGroupIds, [])
  legacyFields.forEach(field => assert.equal(cleanup[field], deletedField))
  assert.deepEqual(
    Object.keys(cleanup).sort(),
    ['positionAssignments', 'employeeGroupIds', ...legacyFields].sort()
  )
})

test('lokalny store może natychmiast zastąpić pracownika po zapisie', () => {
  const before = [employee({ employeeGroupIds: [kitchen.id] })]
  const after = replaceEmployeeInList(before, employee({ employeeGroupIds: [] }))
  assert.deepEqual(after[0].employeeGroupIds, [])
  assert.notEqual(after, before)
})

test('snapshot historycznego grafiku nie tworzy bieżącej zależności', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [],
    historicalSchedules: [{
      shifts: [{ positionId: pizzer.id, employeeId: 'employee-1' }]
    }]
  })
  assert.equal(usage.isUsed, false)
})

test('informacja o blokadzie zawiera pracownika, status i rodzaj zależności', () => {
  const usage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      aktywny: false,
      kompetencje: { [pizzer.id]: 3 }
    })]
  })
  assert.equal(usage.employees[0].employeeName, 'Jan Kowalski')
  assert.equal(usage.employees[0].statusLabel, 'Nieaktywny')
  assert.match(usage.employees[0].dependencyLabels[0], /kompetencja/i)
})

test('prawdziwa zależność zatrzymuje usunięcie słownika', () => {
  const usage = findGroupUsage({
    group: kitchen,
    employees: [employee({ employeeGroupIds: [kitchen.id] })]
  })
  assert.throws(
    () => assertDictionaryCanBeDeleted(usage),
    error => error.code === 'dictionary/in-use' && error.usage === usage
  )
})

test('widoki i store używają wspólnej analizy oraz wymagają zweryfikowanego wyniku', async () => {
  const [positionView, groupView, teamView, positionStore, groupStore, employeeStore] = await Promise.all([
    readFile('src/views/StanowiskaGrafikoweView.vue', 'utf8'),
    readFile('src/views/UstawieniaGrupPracowniczychView.vue', 'utf8'),
    readFile('src/views/UstawieniaZespoluView.vue', 'utf8'),
    readFile('src/stores/schedulePositionsStore.js', 'utf8'),
    readFile('src/stores/employeeGroupsStore.js', 'utf8'),
    readFile('src/stores/employeesStore.js', 'utf8')
  ])
  assert.match(positionView, /findPositionUsage/)
  assert.match(positionView, /employee\.employeeName/)
  assert.match(positionView, /employee\.dependencyLabels/)
  assert.match(positionView, /openBlockingEmployee\(employee\.employeeId\)/)
  assert.match(groupView, /findGroupUsage/)
  assert.match(groupView, /getGroupUsage\(group\)\.employeeCount/)
  assert.match(groupView, /openBlockingEmployee\(employee\.employeeId\)/)
  assert.match(teamView, /route\.query\.employeeId/)
  assert.match(teamView, /openForm\(requestedEmployee\)/)
  assert.match(teamView, /!isRemovedEmployeeRecord\(requestedEmployee\)/)
  assert.doesNotMatch(positionView, /Archiwalny|ukryty na liście zespołu/i)
  assert.doesNotMatch(groupView, /Archiwalny|ukryty na liście zespołu/i)
  assert.match(positionStore, /deletePosition = async \(positionId, verifiedUsage = null\)/)
  assert.match(groupStore, /deleteGroup = async \(groupId, verifiedUsage = null\)/)
  assert.match(positionStore, /assertDictionaryCanBeDeleted\(verifiedUsage\)/)
  assert.match(groupStore, /assertDictionaryCanBeDeleted\(verifiedUsage\)/)
  assert.match(employeeStore, /employees\.value = replaceEmployeeInList/)
})
