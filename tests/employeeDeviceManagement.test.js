import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('lista urządzeń zawiera wyłącznie aktywne sesje', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const devices = source.slice(
    source.indexOf('const getEmployeeDevices'),
    source.indexOf('const removeEmployeeDevice')
  )

  assert.match(devices, /\.filter\(device => device\.status === 'active'\)/)
  assert.match(devices, /right\.addedAt/)
  assert.match(devices, /left\.addedAt/)
})

test('usunięcie urządzenia kasuje dokładny dokument bez zmiany członkostwa', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const removal = source.slice(
    source.indexOf('const removeEmployeeDevice'),
    source.indexOf('const removeAllEmployeeDevices')
  )

  assert.match(removal, /'deviceSessions',[\s\S]*sessionId/)
  assert.match(removal, /batch\.delete\(sessionRef\)/)
  assert.doesNotMatch(removal, /status:\s*'disconnected'|memberRef|membership/)
})

test('wyłączenie konta najpierw atomowo blokuje pracownika i członkostwo', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const transition = source.slice(
    source.indexOf('const setEmployeeAccountActive'),
    source.indexOf('const archiveEmployeeFromTeam')
  )

  assert.match(transition, /aktywny:\s*active === true/)
  assert.match(transition, /status:\s*active === true \? 'active' : 'blocked'/)
  assert.ok(
    transition.indexOf('await batch.commit()') <
      transition.indexOf('removeEmployeeAccessArtifacts'),
    'Blokada pracownika i członkostwa musi poprzedzać czyszczenie urządzeń.'
  )
  assert.match(transition, /employee-access\/cleanup-incomplete/)
})

test('bezpośrednia zmiana aktywności w store używa wspólnego cyklu konta', async () => {
  const source = await readSource('src/stores/employeesStore.js')
  const update = source.slice(
    source.indexOf('const updateEmployee'),
    source.indexOf('const deleteEmployee')
  )

  assert.match(update, /wasActive !== normalizedEmployee\.aktywny/)
  assert.match(update, /setEmployeeAccountActive\(\{[\s\S]*active: normalizedEmployee\.aktywny/)
})

test('ponowne włączenie nie przywraca urządzeń ani zaproszeń', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const transition = source.slice(
    source.indexOf('const setEmployeeAccountActive'),
    source.indexOf('const archiveEmployeeFromTeam')
  )
  const activeBranch = transition.slice(
    transition.indexOf('if (active === true)'),
    transition.indexOf('try {', transition.indexOf('if (active === true)'))
  )

  assert.match(activeBranch, /removedDevices:\s*0/)
  assert.match(activeBranch, /removedInvitations:\s*0/)
  assert.doesNotMatch(activeBranch, /createInvitation|deviceSessions|status:\s*'active'/)
})

test('przywrócenie dostępu atomowo uzgadnia zablokowane członkostwo z odtworzonym profilem pracownika', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const invitationFlow = source.slice(
    source.indexOf('const createInvitation ='),
    source.indexOf('const createEmployeeAccessInvitation')
  )

  assert.match(
    invitationFlow,
    /const permissionProfileId =[\s\S]*employeeSnapshot\.data\(\)\.permissionProfileId/
  )
  assert.match(
    invitationFlow,
    /currentEmployeeProfileId !== permissionProfileId/
  )
  assert.match(
    invitationFlow,
    /transaction\.update\(targetMembershipRef, \{[\s\S]*status: 'active',[\s\S]*permissionProfileId: currentEmployeeProfileId/
  )
  assert.doesNotMatch(invitationFlow, /transaction\.update\(employeeRef/)
  assert.ok(
    invitationFlow.indexOf('transaction.update(targetMembershipRef') <
      invitationFlow.indexOf('transaction.set(privateRef'),
    'Uzgodnienie członkostwa i zaproszenie muszą należeć do jednej transakcji.'
  )
})

test('usunięcie pracownika uruchamia fizyczne usunięcie profilu', async () => {
  const [accountSource, employeeSource] = await Promise.all([
    readSource('src/stores/accountSessionStore.js'),
    readSource('src/stores/employeesStore.js')
  ])
  const removalFlow = accountSource.slice(
    accountSource.indexOf('const removeEmployeeFromRestaurant'),
    accountSource.indexOf('const blockRestaurantAccess')
  )
  const removal = employeeSource.slice(
    employeeSource.indexOf('const deleteEmployee'),
    employeeSource.indexOf('const clearSensitiveData')
  )

  assert.match(removalFlow, /hardDeleteEmployeeFromRestaurant/)
  assert.match(removalFlow, /can_manage_employees/)
  assert.doesNotMatch(removalFlow, /can_manage_schedule/)
  assert.match(removal, /removeEmployeeFromRestaurant/)
  assert.doesNotMatch(accountSource, /archiveEmployeeFromTeam/)
})

test('usunięty pracownik znika z listy, a nieaktywny pozostaje wyszarzony', async () => {
  const [viewSource, employeeSource, employeeDataSource] = await Promise.all([
    readSource('src/views/UstawieniaZespoluView.vue'),
    readSource('src/stores/employeesStore.js'),
    readSource('src/utils/employeeDictionaryReferences.js')
  ])
  const filtered = viewSource.slice(
    viewSource.indexOf('const filteredEmployees'),
    viewSource.indexOf('const availablePermissionProfiles')
  )

  assert.match(filtered, /employee\.archived !== true/)
  assert.match(employeeSource, /normalizeEmployeeData/)
  assert.match(employeeDataSource, /archived:\s*employee\?\.archived === true/)
  assert.match(viewSource, /inactive:\s*employee\.aktywny === false/)
  assert.match(viewSource, /employee\.aktywny === false \? 'Nieaktywny' : 'Aktywny'/)
})

test('usunięcie profilu nie odczytuje ani nie zmienia grafików', async () => {
  const source = await readSource('src/services/employeeHardDelete.js')

  assert.match(source, /removeEmployeeCurrentData/)
  assert.doesNotMatch(
    source,
    /secureEmployeeScheduleHistory|grafik_dni|grafik_opublikowane_dni|grafiki/
  )
  assert.doesNotMatch(source, /deleteUser|accounts\//)
})

test('nieaktywny pracownik nie trafia do nowych grafików', async () => {
  const [creationSource, draftSource] = await Promise.all([
    readSource('src/views/grafik/GrafikTworzenieView.vue'),
    readSource('src/views/grafik/GrafikRoboczyView.vue')
  ])

  assert.match(creationSource, /\.filter\(employee => employee\.aktywny !== false\)/)
  assert.match(draftSource, /\.filter\(e => e\.aktywny !== false\)/)
})

test('stara trasa logowania kieruje do Firebase, a lokalny PIN pozostaje dostępny', async () => {
  const [routerSource, pinSource] = await Promise.all([
    readSource('src/router.js'),
    readSource('src/views/LocalPinLockView.vue')
  ])

  assert.match(routerSource, /path:\s*'\/logowanie', redirect:\s*'\/login'/)
  assert.match(routerSource, /path:\s*LOCAL_PIN_LOCK_PATH/)
  assert.match(pinSource, /Wpisz 4-cyfrowy PIN/)
  await assert.rejects(
    readSource('src/views/PinLoginView.vue'),
    error => error?.code === 'ENOENT'
  )
})
