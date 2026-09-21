import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  addMissingEmployeeSnapshots,
  buildScheduleActorSnapshotUpdate
} from '../src/utils/employeeDataCleanup.js'
import {
  runEmployeeHardDeletePlan
} from '../src/services/employeeHardDelete.js'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('uzupełnia brakujący snapshot bez zmiany danych historycznej zmiany', () => {
  const original = [{
    id: 'shift-1',
    employeeId: 'employee-1',
    employeeNameSnapshot: null,
    from: '09:00',
    to: '17:00',
    positionId: 'position-1'
  }]
  const result = addMissingEmployeeSnapshots(
    original,
    new Map([['employee-1', 'Jan Kowalski']])
  )

  assert.equal(result.changed, true)
  assert.deepEqual(result.shifts, [{
    ...original[0],
    employeeNameSnapshot: 'Jan Kowalski'
  }])
  assert.equal(original[0].employeeNameSnapshot, null)
})

test('nie nadpisuje istniejącego snapshotu historycznego', () => {
  const result = addMissingEmployeeSnapshots([{
    id: 'shift-1',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Poprzednia nazwa'
  }], new Map([['employee-1', 'Nowa nazwa']]))

  assert.equal(result.changed, false)
  assert.equal(result.shifts[0].employeeNameSnapshot, 'Poprzednia nazwa')
})

test('zabezpiecza nazwy autorów bez usuwania identyfikatorów audytowych', () => {
  const schedule = {
    createdByEmployeeId: 'employee-1',
    publishedByEmployeeId: 'employee-1',
    lastPublishedByEmployeeId: 'employee-1',
    continuity: {
      warningAcknowledgedBy: 'employee-1',
      previousDate: '2026-09-01'
    }
  }
  const update = buildScheduleActorSnapshotUpdate(
    schedule,
    new Map([['employee-1', 'Jan Kowalski']])
  )

  assert.equal(update.createdByEmployeeNameSnapshot, 'Jan Kowalski')
  assert.equal(update.publishedByEmployeeNameSnapshot, 'Jan Kowalski')
  assert.equal(update.lastPublishedByEmployeeNameSnapshot, 'Jan Kowalski')
  assert.equal(
    update.continuity.warningAcknowledgedByNameSnapshot,
    'Jan Kowalski'
  )
  assert.equal(update.continuity.warningAcknowledgedBy, 'employee-1')
  assert.equal('createdByEmployeeId' in update, false)
})

test('plan usuwa profil dopiero po blokadzie, historii i artefaktach dostępu', async () => {
  const calls = []
  const step = name => async () => {
    calls.push(name)
    return name
  }
  const result = await runEmployeeHardDeletePlan([
    ['blocked', step('blocked')],
    ['history', step('history')],
    ['devices', step('devices')],
    ['invitations', step('invitations')],
    ['availability', step('availability')],
    ['membership', step('membership')],
    ['employee', step('employee')]
  ])

  assert.deepEqual(calls, [
    'blocked',
    'history',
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
    ['history', async () => {
      calls.push('history')
      throw new Error('Przerwanie')
    }],
    ['employee', async () => calls.push('employee')]
  ]), /Przerwanie/)
  assert.deepEqual(calls, ['blocked', 'history'])
})

test('implementacja nie usuwa Auth, konta ani danych innych restauracji', async () => {
  const source = await readSource('src/services/employeeHardDelete.js')

  assert.doesNotMatch(source, /deleteUser|accounts\/|collectionGroup/)
  assert.match(source, /normalizedRestaurantId/)
  assert.match(source, /deleteDoc\(membershipSnapshot\.ref\)/)
  assert.match(source, /deleteDoc\(employeeRef\)/)
  assert.ok(
    source.lastIndexOf('deleteDoc(employeeRef)') >
      source.indexOf('secureEmployeeScheduleHistory')
  )
})

test('nowe grafiki i publikacje zapisują snapshoty nazw autorów', async () => {
  const source = await readSource('src/stores/scheduleDraftsStore.js')

  assert.match(source, /createdByEmployeeNameSnapshot/)
  assert.match(source, /warningAcknowledgedByNameSnapshot/)
  assert.match(source, /publishedByEmployeeNameSnapshot/)
  assert.match(source, /lastPublishedByEmployeeNameSnapshot/)
})
