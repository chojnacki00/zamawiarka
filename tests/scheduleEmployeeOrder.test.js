import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  buildDefaultScheduleEmployeeOrder,
  getPrimarySchedulePositionId,
  moveScheduleEmployee,
  resolveScheduleEmployeeOrder,
  sortScheduleEmployees
} from '../src/utils/scheduleEmployeeOrder.js'

const employee = (id, name, assignments = []) => ({
  id,
  fullNameSnapshot: name,
  positionAssignments: assignments
})

const assignment = (positionId, competencyStars) => ({
  positionId,
  competencyStars
})

const positions = [
  { id: 'waiter', nazwa: 'Kelner', displayOrder: 1 },
  { id: 'cook', nazwa: 'Kucharz', displayOrder: 2 }
]

test('główne stanowisko ma najwięcej gwiazdek', () => {
  assert.equal(getPrimarySchedulePositionId(employee('e1', 'Anna', [
    assignment('waiter', 2),
    assignment('cook', 5)
  ])), 'cook')
})

test('remis kompetencji zachowuje pierwsze przypisane stanowisko', () => {
  assert.equal(getPrimarySchedulePositionId(employee('e1', 'Anna', [
    assignment('cook', 5),
    assignment('waiter', 5)
  ])), 'cook')
})

test('początkowo grupuje według kolejności stanowisk i nazwisk w grupie', () => {
  const employees = [
    employee('cook-b', 'Bartek Kucharski', [assignment('cook', 5)]),
    employee('waiter-z', 'Zenon Kelnerski', [assignment('waiter', 3)]),
    employee('cook-a', 'Anna Kucharska', [assignment('cook', 4)])
  ]

  assert.deepEqual(buildDefaultScheduleEmployeeOrder({
    employees,
    positions
  }), ['waiter-z', 'cook-a', 'cook-b'])
})

test('bez zapisanej kolejności stanowisk grupuje według ich nazw', () => {
  const employees = [
    employee('cook', 'Anna', [assignment('cook', 5)]),
    employee('waiter', 'Zenon', [assignment('waiter', 5)])
  ]

  assert.deepEqual(buildDefaultScheduleEmployeeOrder({
    employees,
    positions: positions.map(({ id, nazwa }) => ({ id, nazwa }))
  }), ['waiter', 'cook'])
})

test('ręczne przesunięcie może przekroczyć granicę grupy i respektuje krańce', () => {
  const initial = ['waiter', 'cook-a', 'cook-b']
  assert.deepEqual(moveScheduleEmployee({
    employeeOrder: initial,
    employeeId: 'cook-a',
    direction: -1
  }), ['cook-a', 'waiter', 'cook-b'])
  assert.deepEqual(moveScheduleEmployee({
    employeeOrder: initial,
    employeeId: 'waiter',
    direction: -1
  }), initial)
  assert.deepEqual(moveScheduleEmployee({
    employeeOrder: initial,
    employeeId: 'cook-b',
    direction: 1
  }), initial)
})

test('zapisana kolejność wygrywa po ponownym odczycie, a nowy pracownik jest dopinany', () => {
  const employees = [
    employee('waiter', 'Zenon', [assignment('waiter', 5)]),
    employee('cook-a', 'Anna', [assignment('cook', 5)]),
    employee('cook-b', 'Bartek', [assignment('cook', 5)])
  ]

  assert.deepEqual(resolveScheduleEmployeeOrder({
    employeeOrder: ['cook-b', 'waiter'],
    employees,
    positions
  }), ['cook-b', 'waiter', 'cook-a'])
  assert.deepEqual(sortScheduleEmployees({
    employeeOrder: ['cook-b', 'waiter', 'cook-a'],
    employees,
    positions
  }).map(item => item.id), ['cook-b', 'waiter', 'cook-a'])
})

test('starszy grafik bez employeeOrder otrzymuje kolejność wyliczoną bez migracji', () => {
  const employees = [
    employee('cook', 'Anna', [assignment('cook', 5)]),
    employee('waiter', 'Zenon', [assignment('waiter', 5)])
  ]
  assert.deepEqual(resolveScheduleEmployeeOrder({
    employees,
    positions
  }), ['waiter', 'cook'])

  const storeSource = fs.readFileSync('src/stores/scheduleDraftsStore.js', 'utf8')
  assert.match(storeSource, /employeeOrder: buildDefaultScheduleEmployeeOrder\(\{/)
  assert.match(storeSource, /transaction\.update\(scheduleRef, \{[\s\S]*employeeOrder: normalizedOrder/)
  const fetchScheduleSource = storeSource.slice(
    storeSource.indexOf('const fetchSchedule ='),
    storeSource.indexOf('const fetchScheduleDays =')
  )
  assert.doesNotMatch(fetchScheduleSource, /employeeOrder|transaction\.update/)
})

test('przyciski są ukrywane w podglądzie generatora i zapisują tylko kolejność grafiku', () => {
  const viewSource = fs.readFileSync(
    'src/views/grafik/GrafikRoboczyView.vue',
    'utf8'
  )
  assert.match(viewSource, /canShowEmployeeOrderControls/)
  assert.match(viewSource, /!isGeneratorPreview\.value/)
  assert.match(viewSource, /scheduleDraftsStore\.saveEmployeeOrder/)
})
