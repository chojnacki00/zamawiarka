import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  SCHEDULE_EMPLOYEE_FIELDS,
  assertScheduleEmployeeProjectionFields,
  buildScheduleEmployeeProjection,
  normalizeScheduleEmployeeProjection
} from '../src/utils/scheduleEmployeeProjection.js'

test('projekcja Grafiku zawiera tylko jawnie dozwolone pola', () => {
  const projection = buildScheduleEmployeeProjection({
    id: 'employee-1',
    imie: 'Jan',
    nazwisko: 'Testowy',
    aktywny: true,
    telefon: '123456789',
    email: 'jan@example.com',
    stawkaGodzinowa: 45,
    permissionProfileId: 'profile-admin',
    authUid: 'auth-secret',
    pin: '1234',
    positionAssignments: [{
      positionId: 'position-1',
      competencyStars: 4,
      hourlyRateOverride: 120,
      privateNote: 'nie kopiuj'
    }],
    employeeGroupIds: ['group-1'],
    employmentProfileId: 'employment-1',
    employmentPercentage: 80,
    updatedAt: 'timestamp'
  }, 'employee-1')

  assert.deepEqual(Object.keys(projection).sort(), [...SCHEDULE_EMPLOYEE_FIELDS].sort())
  assert.deepEqual(projection.positionIds, ['position-1'])
  assert.deepEqual(projection.competencyStars, [4])
  assert.equal(Object.hasOwn(projection, 'telefon'), false)
  assert.equal(Object.hasOwn(projection, 'stawkaGodzinowa'), false)
  assert.equal(Object.hasOwn(projection, 'permissionProfileId'), false)
  assert.equal(Object.hasOwn(projection, 'authUid'), false)
  assert.equal(Object.hasOwn(projection, 'pin'), false)
  assert.equal(Object.hasOwn(projection, 'positionAssignments'), false)
  assert.equal(assertScheduleEmployeeProjectionFields(projection), true)
})

test('odczyt projekcji odtwarza kompetencje bez stawek', () => {
  const employee = normalizeScheduleEmployeeProjection({
    id: 'employee-1',
    employeeId: 'employee-1',
    imie: 'Jan',
    nazwisko: 'Testowy',
    aktywny: true,
    archived: false,
    deletionPending: false,
    positionIds: ['position-1', 'position-2'],
    competencyStars: [4, 2],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    schemaVersion: 1,
    updatedAt: 'timestamp'
  }, 'employee-1')

  assert.deepEqual(employee.positionAssignments, [
    { positionId: 'position-1', competencyStars: 4 },
    { positionId: 'position-2', competencyStars: 2 }
  ])
  assert.equal(
    employee.positionAssignments.some(assignment => (
      Object.hasOwn(assignment, 'hourlyRateOverride')
    )),
    false
  )
})

test('niespójna liczba stanowisk i kompetencji jest odrzucana', () => {
  assert.throws(() => normalizeScheduleEmployeeProjection({
    id: 'employee-1',
    employeeId: 'employee-1',
    schemaVersion: 1,
    positionIds: ['position-1'],
    competencyStars: []
  }, 'employee-1'), /niekompletne/i)
})

test('projekcja odrzuca zagnieżdżone dane i listy ponad jawny limit', () => {
  assert.throws(() => normalizeScheduleEmployeeProjection({
    id: 'employee-1',
    employeeId: 'employee-1',
    schemaVersion: 1,
    positionIds: [{ positionId: 'position-1', hourlyRateOverride: 120 }],
    competencyStars: [4],
    employeeGroupIds: []
  }, 'employee-1'), /niekompletne/i)

  assert.throws(() => buildScheduleEmployeeProjection({
    id: 'employee-1',
    positionAssignments: Array.from({ length: 17 }, (_, index) => ({
      positionId: `position-${index}`,
      competencyStars: 3
    }))
  }, 'employee-1'), /limit danych pracownika Grafiku/i)

  assert.throws(() => buildScheduleEmployeeProjection({
    id: 'employee-1',
    employeeGroupIds: Array.from({ length: 17 }, (_, index) => (
      `group-${index}`
    ))
  }, 'employee-1'), /limit danych pracownika Grafiku/i)
})

test('formularz pracownika wyjaśnia limity przed zapisem', async () => {
  const source = await readFile(
    new URL('../src/views/UstawieniaZespoluView.vue', import.meta.url),
    'utf8'
  )
  assert.match(source, /positionAssignments\.length > SCHEDULE_EMPLOYEE_LIST_LIMIT/)
  assert.match(source, /employeeGroupIds\.length > SCHEDULE_EMPLOYEE_LIST_LIMIT/)
  assert.match(source, /najwyżej.*przypisanych stanowisk/)
  assert.match(source, /najwyżej do.*grup pracowniczych/)
})
