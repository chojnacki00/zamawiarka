import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  assertDictionaryCanBeDeleted,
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

test('aktualna dodatkowa kompetencja blokuje usunięcie', () => {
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

test('nieaktywny i archiwalny pracownik pozostają widoczną zależnością', () => {
  const inactiveUsage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      aktywny: false,
      positionAssignments: [{ positionId: pizzer.id, competencyStars: 3 }]
    })]
  })
  const archivedUsage = findPositionUsage({
    position: pizzer,
    employees: [employee({
      archived: true,
      positionAssignments: [{ positionId: pizzer.id, competencyStars: 3 }]
    })]
  })
  assert.equal(inactiveUsage.employees[0].statusLabel, 'Nieaktywny')
  assert.equal(archivedUsage.employees[0].visibleInTeam, false)
  assert.match(archivedUsage.employees[0].statusLabel, /Archiwalny/)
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
  assert.match(positionStore, /deletePosition = async \(positionId, verifiedUsage = null\)/)
  assert.match(groupStore, /deleteGroup = async \(groupId, verifiedUsage = null\)/)
  assert.match(positionStore, /assertDictionaryCanBeDeleted\(verifiedUsage\)/)
  assert.match(groupStore, /assertDictionaryCanBeDeleted\(verifiedUsage\)/)
  assert.match(employeeStore, /employees\.value = replaceEmployeeInList/)
})
