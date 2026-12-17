import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('ręczne Wyloguj i bezczynność korzystają z jednej funkcji centralnej blokady', async () => {
  const source = await readSource('src/App.vue')
  const calls = source.match(/accountSessionStore\.lockApplication\(\)/g) || []
  const pinRedirects = source.match(/redirectToLocalPin\(\)/g) || []

  assert.equal(calls.length, 2)
  assert.equal(pinRedirects.length, 1)
  assert.doesNotMatch(source, /router\.replace\(LOCAL_PIN_LOCK_PATH\)/)
  assert.match(source, /createLocalPinRedirector\(router\)/)
  assert.match(source, /route\.matched\.length > 0/)
  assert.match(source, /const handleLogout = async \(\) =>/)
  assert.match(source, /const resetInactivityTimer = event =>/)
  assert.match(source, /createInactivityLockController\(/)
  assert.match(source, /'scroll'/)
  assert.match(source, /'input'/)
  assert.match(source, /'touchstart'/)
  assert.match(source, /document\.addEventListener\('visibilitychange'/)
  assert.match(source, /window\.addEventListener\('pageshow'/)
  assert.match(source, /import\.meta\.env\.MODE === 'test'/)
  assert.match(source, /\[GastroManager:test\]\[blokada PIN\]/)
  assert.match(source, /\[GastroManager:test\]\[PWA\]/)
  assert.match(source, /registerApplicationLockCleanup/)
  assert.match(source, /clearPiniaBusinessSessionData\(\)/)
  assert.match(source, /saveTimeout = null/)

  const cleanup = source.slice(
    source.indexOf('registerApplicationLockCleanup(() =>'),
    source.indexOf('let activatedRestaurantId')
  )
  assert.ok(
    cleanup.indexOf('stopCompanyDataListeners()') <
      cleanup.indexOf('resetCompanyDataState()'),
    'Listenery i opóźniony zapis muszą zostać zatrzymane przed resetem danych.'
  )
})

test('nowy ekran PIN ma oddzielną trasę i żądaną klawiaturę ekranową', async () => {
  const [routerSource, viewSource] = await Promise.all([
    readSource('src/router.js'),
    readSource('src/views/LocalPinLockView.vue')
  ])

  assert.match(routerSource, /path: LOCAL_PIN_LOCK_PATH/)
  assert.match(viewSource, /Wpisz 4-cyfrowy PIN/)
  assert.match(viewSource, /Object\.freeze\(\[1, 2, 3, 4, 5, 6, 7, 8, 9\]\)/)
  assert.match(viewSource, /aria-label="Usuń ostatnią cyfrę"/)
  assert.match(viewSource, /aria-label="Cyfra 0"/)
  assert.match(viewSource, /'Odblokuj aplikację'/)
  assert.match(viewSource, /'Potwierdź PIN dla rejestracji czasu pracy'/)
  assert.match(routerSource, /path: '\/logowanie', redirect: '\/login'/)
})

test('odblokowanie ponownie odczytuje członkostwo i dokładną sesję urządzenia', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')

  assert.match(source, /const unlockWithLocalPin = async \(pin, \{ remainLocked = false \} = \{\}\) =>/)
  assert.match(source, /const verifyLocalPinForShortcut = pin => unlockWithLocalPin\(pin, \{[\s\S]*remainLocked: true/)
  assert.match(source, /if \(remainLocked\) \{[\s\S]*isPinLocked\.value = true/)
  assert.match(source, /'restaurants',[\s\S]*'members',[\s\S]*'deviceSessions'/)
  assert.match(source, /getFirebaseAuthTime\(user\)/)
  assert.match(source, /getLocalPinAccessFailure\(/)
  assert.match(source, /verifyLocalPin\(/)
  assert.match(source, /clearLocalApprovedDevice\(/)
})

test('centralne czyszczenie obejmuje store’y zespołu i grafiku', async () => {
  const source = await readSource('src/utils/businessSessionCleanup.js')

  for (const call of [
    'useEmployeesStore().clearSensitiveData()',
    'useSchedulePositionsStore().clearSensitiveData()',
    'useEmployeeGroupsStore().clearSensitiveData()',
    'usePermissionProfilesStore().clearSensitiveData()',
    'useScheduleDemandModelsStore().clearSensitiveData()',
    'useScheduleEmploymentProfilesStore().clearSensitiveData()',
    'useScheduleGeneratorSettingsStore().clearSensitiveData()',
    'useScheduleDraftsStore().clearSensitiveData()',
    'useScheduleAvailabilityPeriodsStore().clearSensitiveData()',
    'usePublishedScheduleCalendarStore().reset()'
  ]) {
    assert.ok(source.includes(call), `Brak czyszczenia: ${call}`)
  }
})

test('pełne odłączenie urządzenia na ekranie PIN używa własnego potwierdzenia', async () => {
  const [pinSource, accountSource] = await Promise.all([
    readSource('src/views/LocalPinLockView.vue'),
    readSource('src/views/AccountAccessView.vue')
  ])

  assert.doesNotMatch(pinSource, /window\.confirm\(|window\.alert\(/)
  assert.match(pinSource, /role="alertdialog"/)
  assert.match(pinSource, /Odłączyć urządzenie\?/)
  assert.match(pinSource, /Odłącz urządzenie/)
  assert.doesNotMatch(accountSource, /window\.confirm\(|window\.alert\(/)
  assert.match(accountSource, /AppConfirmationDialog/)
  assert.match(accountSource, /Wylogować to urządzenie\?/)
  assert.match(accountSource, /Wyloguj to urządzenie/)
})
