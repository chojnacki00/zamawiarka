import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { normalizeEmployeeData } from '../src/utils/employeeDictionaryReferences.js'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('brak profilu uprawnień jest normalizowany do bezpiecznego null', () => {
  assert.equal(normalizeEmployeeData({
    id: 'employee-1',
    imie: 'Julia',
    nazwisko: 'Testowa',
    permissionProfileId: ''
  }).permissionProfileId, null)
})

test('formularz pozwala odpiąć profil i zapisuje pracownika oraz członkostwo atomowo', async () => {
  const [viewSource, employeeStoreSource] = await Promise.all([
    readSource('src/views/UstawieniaZespoluView.vue'),
    readSource('src/stores/employeesStore.js')
  ])

  assert.match(viewSource, /<option value="">Brak profilu uprawnień<\/option>/)
  assert.doesNotMatch(viewSource, /Wybierz wymagany profil uprawnień/)
  assert.match(viewSource, /permissionProfileId:\s*\n\s*isPermissionProfileSelectionLocked\.value[\s\S]*originalPermissionProfileId\.value[\s\S]*form\.value\.permissionProfileId \|\| null/)
  assert.doesNotMatch(viewSource, /syncEmployeeMembershipProfile\(\{/)

  const updateSource = employeeStoreSource.slice(
    employeeStoreSource.indexOf('const updateEmployee ='),
    employeeStoreSource.indexOf('const deleteEmployee =')
  )
  assert.match(updateSource, /collection\(db, 'restaurants', uid, 'members'\)/)
  assert.match(updateSource, /where\('employeeId', '==', empId\)/)
  assert.match(updateSource, /batch\.set\(employeeRef/)
  assert.match(updateSource, /batch\.update\(membershipsSnapshot\.docs\[0\]\.ref/)
  assert.match(updateSource, /permissionProfileId:[\s\S]*normalizedEmployee\.permissionProfileId \|\| null/)
  assert.match(updateSource, /await batch\.commit\(\)/)
})

test('listener odbiera uprawnienia na żywo i kontrolowanie kończy poprzedni profil', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const listeners = source.slice(
    source.indexOf('const startContextListeners ='),
    source.indexOf('const initializeForUser =')
  )

  assert.match(listeners, /permissionProfileListenerGeneration/)
  assert.match(listeners, /let hasReceivedSnapshot = false/)
  assert.match(listeners, /hasReceivedSnapshot = true/)
  assert.match(listeners, /hasReceivedSnapshot &&[\s\S]*isPermissionDeniedError/)
  assert.doesNotMatch(listeners, /getDocFromServer/)
  assert.match(listeners, /permissionProfile\.value = null[\s\S]*permissions\.value = \{\}/)
  assert.match(listeners, /currentMembership\.value\.permissionProfileId !==[\s\S]*listenedPermissionProfileId/)
  assert.match(listeners, /startPermissionProfileListener\([\s\S]*currentMembership\.value\.permissionProfileId/)
  assert.match(listeners, /handleContextListenerError\([\s\S]*listenerError/)
})
