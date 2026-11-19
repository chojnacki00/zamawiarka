import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('zablokowany dostęp pokazuje bezpośredni powrót do logowania', async () => {
  const source = await readSource('src/views/AccountAccessView.vue')
  const blockedState = source.slice(
    source.indexOf('v-else-if="sessionStore.accessRevoked"'),
    source.indexOf('v-else-if="sessionStore.deviceApprovalRequired"')
  )

  assert.match(blockedState, /Dostęp zablokowany|Dostęp do tej restauracji został zablokowany/)
  assert.match(blockedState, /@click="returnFromBlockedAccess">Wróć do logowania</)
  assert.doesNotMatch(blockedState, /Wyloguj to urządzenie|window\.confirm|logoutDevice/)
  assert.match(blockedState, /sessionStore\.restaurantSuspended/)
  assert.match(blockedState, /Sprawdź dostęp ponownie/)
})

test('odblokowanie restauracji uruchamia pełną ponowną kontrolę dostępu', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const recovery = source.slice(
    source.indexOf('const recheckBlockedAccess'),
    source.indexOf('const selectRestaurant')
  )

  assert.match(recovery, /blockedAccessRecheckPromise/)
  assert.match(recovery, /user\.reload\(\)/)
  assert.match(recovery, /user\.getIdToken\(true\)/)
  assert.match(recovery, /'restaurants',[\s\S]*restaurantId/)
  assert.match(recovery, /restaurantSnapshot\.data\(\)\.status !== 'active'/)
  assert.match(recovery, /initializeForUser\(user, \{ force: true \}\)/)
  assert.match(recovery, /hasActiveContext\.value/)
  assert.match(recovery, /isPinLocked\.value/)
  assert.match(recovery, /deviceApprovalRequired\.value/)
})

test('blokada restauracji czyści dane biznesowe, ale zachowuje lekki nasłuch jej statusu', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const suspension = source.slice(
    source.indexOf('const watchSuspendedRestaurantStatus'),
    source.indexOf('const handleBusinessPermissionDenied')
  )

  assert.match(suspension, /onSnapshot/)
  assert.match(suspension, /snapshot\.data\(\)\.status === 'active'/)
  assert.match(suspension, /recheckBlockedAccess\(\)/)
  assert.match(suspension, /runApplicationLockCleanup\(\)/)
  assert.match(suspension, /stopSensitiveListeners\(\)/)
  assert.match(suspension, /currentEmployee\.value = null/)
  assert.match(suspension, /permissions\.value = \{\}/)
})

test('ponowne uruchomienie właściciela zachowuje kontekst zablokowanej restauracji', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const accountLoad = source.slice(
    source.indexOf('const loadAccountContext'),
    source.indexOf('const initializeForUser')
  )

  assert.match(accountLoad, /restaurantStatus === 'suspended'/)
  assert.match(accountLoad, /currentRestaurantId\.value = suspendedMembership\.restaurantId/)
  assert.match(accountLoad, /handleRestaurantSuspended\(currentMembership\.value\)/)
})

test('ekran blokady sprawdza dostęp po powrocie PWA z tła', async () => {
  const [source, controller] = await Promise.all([
    readSource('src/views/AccountAccessView.vue'),
    readSource('src/utils/blockedAccessRecheck.js')
  ])

  assert.match(source, /visibilitychange/)
  assert.match(source, /pageshow/)
  assert.match(source, /sessionStore\.recheckBlockedAccess\(\)/)
  assert.match(source, /removeEventListener\('visibilitychange'/)
  assert.match(source, /removeEventListener\('pageshow'/)
  assert.match(controller, /getVisibilityState\(\) === 'visible'/)
  assert.match(controller, /if \(pending\) return pending/)
})

test('powrót z blokady czyści konto przed przejściem do loginu i nie pokazuje potwierdzenia', async () => {
  const source = await readSource('src/views/AccountAccessView.vue')
  const handler = source.slice(
    source.indexOf('const returnFromBlockedAccess'),
    source.indexOf('const logoutDevice')
  )

  assert.match(handler, /returnToLoginAfterAccessRevoked\(\)/)
  assert.match(handler, /router\.replace\('\/login'\)/)
  assert.ok(
    handler.indexOf('returnToLoginAfterAccessRevoked()') <
      handler.indexOf("router.replace('/login')")
  )
  assert.doesNotMatch(handler, /window\.confirm|deviceApprovalRequired/)
})

test('czyszczenie zablokowanego konta usuwa lokalny PIN także po ponownym uruchomieniu', async () => {
  const source = await readSource('src/stores/accountSessionStore.js')
  const cleanup = source.slice(
    source.indexOf('const clearLocalAccountAndSignOut'),
    source.indexOf('const disconnectCurrentDevice')
  )

  assert.match(cleanup, /localStorage\.getItem\(ACTIVE_RESTAURANT_KEY\)/)
  assert.match(cleanup, /readLocalApprovedDevice\(\{ authUid, restaurantId \}\)/)
  assert.match(cleanup, /clearLocalPin\(\{ authUid, deviceId \}\)/)
  assert.match(cleanup, /clearLocalApprovedDevice\(\{ authUid, restaurantId \}\)/)
  assert.match(cleanup, /runApplicationLockCleanup\(\)/)
  assert.match(cleanup, /clearSensitiveContext\(\)/)
  assert.match(cleanup, /localStorage\.removeItem\(ACTIVE_RESTAURANT_KEY\)/)
  assert.match(cleanup, /isLoading\.value = false/)
  assert.match(cleanup, /await signOut\(auth\)/)
  assert.match(cleanup, /const returnToLoginAfterAccessRevoked = \(\) => clearLocalAccountAndSignOut\(\)/)
  assert.doesNotMatch(cleanup, /deleteDoc|removeEmployeeDevice|deviceApprovalRequired\.value = true/)
})

test('świadome odłączanie aktywnego urządzenia nadal wymaga potwierdzenia', async () => {
  const [accountSource, pinSource] = await Promise.all([
    readSource('src/views/AccountAccessView.vue'),
    readSource('src/views/LocalPinLockView.vue')
  ])
  const activeLogout = accountSource.slice(
    accountSource.indexOf('const logoutDevice'),
    accountSource.indexOf('onMounted(async', accountSource.indexOf('const logoutDevice'))
  )

  assert.match(accountSource, /<AppConfirmationDialog/)
  assert.match(accountSource, /:open="isLogoutConfirmationOpen"/)
  assert.match(accountSource, /Wylogować to urządzenie\?/)
  assert.match(accountSource, /@confirm="confirmLogoutDevice"/)
  assert.match(activeLogout, /isLogoutConfirmationOpen\.value = true/)
  assert.match(activeLogout, /await sessionStore\.logoutCurrentDevice\(\)/)
  assert.doesNotMatch(activeLogout, /window\.confirm\(/)
  assert.doesNotMatch(pinSource, /window\.confirm\(/)
  assert.match(pinSource, /role="alertdialog"/)
  assert.match(pinSource, /Odłącz urządzenie/)
})

test('pozostałe publiczne i przejściowe trasy dostępu pozostają rozdzielone', async () => {
  const [routerSource, routeAccessSource] = await Promise.all([
    readSource('src/router.js'),
    readSource('src/utils/routeAccess.js')
  ])

  for (const path of ['/pin', '/aktywacja', '/akcja-konta', '/logowanie']) {
    assert.match(`${routerSource}\n${routeAccessSource}`, new RegExp(path.replace('/', '\\/')))
  }
})
