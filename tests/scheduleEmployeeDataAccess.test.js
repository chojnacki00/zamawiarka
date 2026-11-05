import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const read = path => readFile(path, 'utf8')

test('widoki Grafiku korzystają z ograniczonego store pracowników', async () => {
  const files = [
    'src/views/grafik/GrafikTworzenieView.vue',
    'src/views/grafik/GrafikKalendarzDyspozycjiView.vue',
    'src/views/grafik/GrafikKalendarzZmianView.vue',
    'src/views/grafik/GrafikiListaView.vue',
    'src/views/grafik/GrafikProfileZatrudnieniaView.vue'
  ]
  for (const file of files) {
    const source = await read(file)
    assert.match(source, /scheduleEmployeesStore\.js/)
    assert.doesNotMatch(source, /stores\/employeesStore\.js/)
  }
})

test('przygotowanie Grafiku i kontrola obsady nie czytają całej kolekcji employees', async () => {
  const drafts = await read('src/stores/scheduleDraftsStore.js')
  const periods = await read('src/stores/scheduleAvailabilityPeriodsStore.js')
  const backend = await read('functions/employeeAvailability.js')

  assert.match(drafts, /'scheduleEmployees'/)
  assert.doesNotMatch(drafts, /collection\(db, 'users', restaurantId, 'employees'\)/)
  assert.match(periods, /'scheduleEmployees'/)
  assert.doesNotMatch(periods, /collection\(db, 'users', restaurantId, 'employees'\)/)
  assert.match(backend, /scheduleEmployeeCollection/)
  assert.match(backend, /transaction\.get\(scheduleEmployeeCollection\)/)
})

test('odebranie uprawnień i wylogowanie czyszczą oba store pracowników', async () => {
  const cleanup = await read('src/utils/businessSessionCleanup.js')
  const accountSession = await read('src/stores/accountSessionStore.js')
  const fullStore = await read('src/stores/employeesStore.js')
  const scheduleStore = await read('src/stores/scheduleEmployeesStore.js')

  assert.match(cleanup, /useEmployeesStore\(\)\.clearSensitiveData\(\)/)
  assert.match(cleanup, /useScheduleEmployeesStore\(\)\.clearSensitiveData\(\)/)
  assert.match(accountSession, /clearBusinessDataForPermissionChange/)
  assert.match(fullStore, /listenerGeneration/)
  assert.match(scheduleStore, /listenerGeneration/)
  assert.match(fullStore, /isPermissionDeniedError[\s\S]*employees\.value = \[\]/)
  assert.match(scheduleStore, /permissionDenied[\s\S]*employees\.value = \[\]/)
})

test('klient nie włącza trwałego cache dokumentów Firestore', async () => {
  const source = await read('src/firebase.js')
  assert.match(source, /localCache:\s*memoryLocalCache\(\)/)
  assert.match(source, /clearIndexedDbPersistence\(db\)/)
  assert.doesNotMatch(source, /persistentLocalCache/)
})
