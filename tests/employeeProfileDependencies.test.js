import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  createProfileInUseError,
  getEmployeeProfileDependencies,
  isCurrentEmployeeProfileRecord
} from '../src/utils/employeeProfileDependencies.js'

const employees = [
  {
    id: 'active',
    imie: 'Anna',
    nazwisko: 'Aktywna',
    aktywny: true,
    employmentProfileId: 'employment-1',
    permissionProfileId: 'permission-1'
  },
  {
    id: 'inactive',
    imie: 'Roman',
    nazwisko: 'Nieaktywny',
    aktywny: false,
    employmentProfileId: 'employment-1',
    permissionProfileId: 'permission-1'
  },
  {
    id: 'removed',
    imie: 'Kasia',
    nazwisko: 'Usunięta',
    aktywny: false,
    archived: true,
    employmentProfileId: 'employment-1',
    permissionProfileId: 'permission-1'
  }
]

test('aktywny i nieaktywny pracownik blokują używany profil zatrudnienia', () => {
  const dependencies = getEmployeeProfileDependencies({
    employees,
    profileId: 'employment-1',
    field: 'employmentProfileId'
  })

  assert.deepEqual(dependencies.map(item => item.employeeId), [
    'active',
    'inactive'
  ])
  assert.equal(dependencies[0].statusLabel, 'Aktywny')
  assert.equal(dependencies[1].statusLabel, 'Nieaktywny')
})

test('aktywny i nieaktywny pracownik blokują używany profil uprawnień', () => {
  const dependencies = getEmployeeProfileDependencies({
    employees,
    profileId: 'permission-1',
    field: 'permissionProfileId'
  })

  assert.equal(dependencies.length, 2)
  assert.equal(isCurrentEmployeeProfileRecord(employees[2]), false)
})

test('usunięty pracownik i historyczne snapshoty nie blokują profilu', () => {
  assert.deepEqual(getEmployeeProfileDependencies({
    employees: [employees[2]],
    profileId: 'employment-1',
    field: 'employmentProfileId'
  }), [])
  assert.deepEqual(getEmployeeProfileDependencies({
    employees: [],
    profileId: 'employment-1',
    field: 'employmentProfileId'
  }), [])
})

test('nieużywany profil nie ma zależności, a używany zwraca czytelny błąd', () => {
  const dependencies = getEmployeeProfileDependencies({
    employees,
    profileId: 'unused',
    field: 'employmentProfileId'
  })
  assert.deepEqual(dependencies, [])

  const error = createProfileInUseError({
    profileType: 'Profil zatrudnienia',
    dependencies: getEmployeeProfileDependencies({
      employees,
      profileId: 'employment-1',
      field: 'employmentProfileId'
    })
  })
  assert.equal(error.code, 'profile/in-use')
  assert.match(error.message, /2 pracowników/)
})

test('oba modale wymieniają pracowników i prowadzą do ich profilu', async () => {
  const [employmentView, permissionView, employmentStore, permissionStore] = await Promise.all([
    readFile(new URL(
      '../src/views/grafik/GrafikProfileZatrudnieniaView.vue',
      import.meta.url
    ), 'utf8'),
    readFile(new URL('../src/views/UstawieniaProfiliView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/scheduleEmploymentProfilesStore.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/permissionProfilesStore.js', import.meta.url), 'utf8')
  ])

  for (const source of [employmentView, permissionView]) {
    assert.match(source, /profileDependencies\.length/)
    assert.match(source, /dependency\.employeeName/)
    assert.match(source, /dependency\.statusLabel/)
    assert.match(source, /query: \{ employeeId \}/)
  }
  assert.match(permissionView, /v-if="canInspectAssignments"/)
  assert.match(permissionView, /assignedEmployees/u)
  for (const source of [employmentStore, permissionStore]) {
    assert.match(source, /dependenciesVerified/)
    assert.match(source, /Nie udało się bezpiecznie sprawdzić przypisań profilu/)
  }
})
