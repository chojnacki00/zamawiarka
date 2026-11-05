import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  runEmployeeHardDeletePlan
} from '../src/services/employeeHardDelete.js'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('plan usuwa profil dopiero po blokadzie i bieżących danych dostępu', async () => {
  const calls = []
  const step = name => async () => {
    calls.push(name)
    return name
  }
  const result = await runEmployeeHardDeletePlan([
    ['blocked', step('blocked')],
    ['devices', step('devices')],
    ['invitations', step('invitations')],
    ['availability', step('availability')],
    ['membership', step('membership')],
    ['employee', step('employee')]
  ])

  assert.deepEqual(calls, [
    'blocked',
    'devices',
    'invitations',
    'availability',
    'membership',
    'employee'
  ])
  assert.equal(result.employee, 'employee')
})

test('częściowe niepowodzenie nie wykonuje późniejszych kroków', async () => {
  const calls = []
  await assert.rejects(runEmployeeHardDeletePlan([
    ['blocked', async () => calls.push('blocked')],
    ['devices', async () => {
      calls.push('devices')
      throw new Error('Przerwanie')
    }],
    ['employee', async () => calls.push('employee')]
  ]), /Przerwanie/)
  assert.deepEqual(calls, ['blocked', 'devices'])
})

test('plan można bezpiecznie ponowić po częściowym niepowodzeniu', async () => {
  const state = {
    blocked: false,
    devicesRemoved: false,
    currentDataRemoved: false,
    membershipRemoved: false,
    employeeRemoved: false
  }
  let shouldFail = true
  const createPlan = () => [
    ['blocked', async () => { state.blocked = true }],
    ['devices', async () => { state.devicesRemoved = true }],
    ['invitations', async () => {
      if (shouldFail) throw new Error('Przerwanie zaproszeń')
    }],
    ['currentData', async () => { state.currentDataRemoved = true }],
    ['membership', async () => { state.membershipRemoved = true }],
    ['employee', async () => { state.employeeRemoved = true }]
  ]

  await assert.rejects(
    runEmployeeHardDeletePlan(createPlan()),
    /Przerwanie zaproszeń/
  )
  assert.deepEqual(state, {
    blocked: true,
    devicesRemoved: true,
    currentDataRemoved: false,
    membershipRemoved: false,
    employeeRemoved: false
  })

  shouldFail = false
  await runEmployeeHardDeletePlan(createPlan())
  assert.deepEqual(state, {
    blocked: true,
    devicesRemoved: true,
    currentDataRemoved: true,
    membershipRemoved: true,
    employeeRemoved: true
  })
})

test('implementacja nie usuwa Auth, konta, innych restauracji ani grafików', async () => {
  const source = await readSource('src/services/employeeHardDelete.js')

  assert.doesNotMatch(
    source,
    /deleteUser|accounts\/|collectionGroup|grafik_dni|grafiki|secureEmployeeScheduleHistory/
  )
  assert.match(source, /normalizedRestaurantId/)
  assert.match(source, /deleteDoc\(membershipSnapshot\.ref\)/)
  assert.match(source, /batch\.delete\(scheduleEmployeeRef\)/)
  assert.match(source, /batch\.delete\(employeeRef\)/)
  assert.ok(
    source.lastIndexOf('batch.delete(employeeRef)') >
      source.indexOf('removeEmployeeCurrentData')
  )
})

test('usunięcie wymaga tylko istniejącego uprawnienia zarządzania zespołem', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const removalFlow = source.slice(
    source.indexOf('const removeEmployeeFromRestaurant'),
    source.indexOf('const blockRestaurantAccess')
  )

  assert.match(removalFlow, /can_manage_employees/)
  assert.doesNotMatch(removalFlow, /can_manage_schedule/)
})

test('nowe grafiki i publikacje zapisują snapshoty nazw autorów', async () => {
  const source = await readSource('src/stores/scheduleDraftsStore.js')

  assert.match(source, /createdByEmployeeNameSnapshot/)
  assert.match(source, /warningAcknowledgedByNameSnapshot/)
  assert.match(source, /publishedByEmployeeNameSnapshot/)
  assert.match(source, /lastPublishedByEmployeeNameSnapshot/)
})
