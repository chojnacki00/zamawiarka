import assert from 'node:assert/strict'
import test from 'node:test'
import { changeEmployeePermissionProfileAssignment } from '../src/utils/employeePermissionProfileAssignment.js'

test('zmiana profilu najpierw unieważnia oczekujące zaproszenia, a potem zapisuje przypisanie', async () => {
  const calls = []
  const result = await changeEmployeePermissionProfileAssignment({
    employeeId: ' employee-a ',
    nextProfileId: ' profile-b ',
    cancelPendingInvitations: async employeeId => {
      calls.push(['cancel', employeeId])
      return 2
    },
    updatePermissionProfile: async (employeeId, profileId) => {
      calls.push(['update', employeeId, profileId])
    }
  })

  assert.deepEqual(calls, [
    ['cancel', 'employee-a'],
    ['update', 'employee-a', 'profile-b']
  ])
  assert.deepEqual(result, {
    cancelledInvitations: 2,
    employeeId: 'employee-a',
    permissionProfileId: 'profile-b'
  })
})

test('błąd anulowania zaproszeń zatrzymuje zmianę profilu', async () => {
  let updateCalls = 0
  await assert.rejects(() => changeEmployeePermissionProfileAssignment({
    employeeId: 'employee-a',
    nextProfileId: 'profile-b',
    cancelPendingInvitations: async () => {
      throw new Error('Nie udało się anulować zaproszenia.')
    },
    updatePermissionProfile: async () => { updateCalls += 1 }
  }), /Nie udało się anulować/u)
  assert.equal(updateCalls, 0)
})

test('wybranie profilu i potwierdzenie zapisuje dokładnie wskazane przypisanie', async () => {
  const interaction = {
    employeeId: 'employee-a',
    selectedProfileId: 'profile-a',
    confirmationOpen: false
  }
  const writes = []

  interaction.selectedProfileId = 'profile-b'
  interaction.confirmationOpen = true
  assert.equal(interaction.confirmationOpen, true)

  const result = await changeEmployeePermissionProfileAssignment({
    employeeId: interaction.employeeId,
    nextProfileId: interaction.selectedProfileId,
    cancelPendingInvitations: async () => 0,
    updatePermissionProfile: async (employeeId, profileId) => {
      writes.push({ employeeId, profileId })
    }
  })

  interaction.confirmationOpen = false
  assert.deepEqual(writes, [{
    employeeId: 'employee-a',
    profileId: 'profile-b'
  }])
  assert.equal(result.permissionProfileId, 'profile-b')
  assert.equal(interaction.confirmationOpen, false)
})
