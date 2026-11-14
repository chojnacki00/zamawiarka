import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import test from 'node:test'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('stary ekran, sesja PIN i terminal nie są częścią klienta', async () => {
  const [router, routeAccess, employeeStore, app] = await Promise.all([
    readSource('src/router.js'),
    readSource('src/utils/routeAccess.js'),
    readSource('src/stores/employeeAuthStore.js'),
    readSource('src/App.vue')
  ])

  await assert.rejects(
    access(new URL('../src/views/PinLoginView.vue', import.meta.url)),
    error => error?.code === 'ENOENT'
  )
  await assert.rejects(
    access(new URL('../src/views/TerminalView.vue', import.meta.url)),
    error => error?.code === 'ENOENT'
  )
  assert.match(router, /path: '\/logowanie', redirect: '\/login'/)
  assert.match(router, /path: '\/terminal', redirect: '\/login'/)
  assert.doesNotMatch(routeAccess, /hasStoredLegacyPinSession|LEGACY_PIN_LOGIN_PATH/)
  assert.doesNotMatch(employeeStore, /getDoc|onSnapshot|employee\.pin|legacy_pin/)
  assert.doesNotMatch(app, /activateLegacyPinRestaurant|hasLegacyPinSession|\/logowanie/)
})

test('formularz pracownika nie generuje ani nie zapisuje starego PIN-u', async () => {
  const [view, normalizer] = await Promise.all([
    readSource('src/views/UstawieniaZespoluView.vue'),
    readSource('src/utils/employeeDictionaryReferences.js')
  ])

  assert.doesNotMatch(view, /generateRandomPin|generatePairingCode|form\.value\.pin/)
  assert.doesNotMatch(normalizer, /pin:\s*normalizeText\(employee\?\.pin\)/)
})

test('reguły blokują pairing_codes i nowe pola starego dostępu', async () => {
  const rules = await readSource('firestore.rules')

  assert.match(
    rules,
    /match \/pairing_codes\/\{codeId\} \{\s*allow read, write: if false;/
  )
  assert.match(rules, /employeeLegacyAccessFieldsAreAbsent/)
  assert.match(rules, /employeeLegacyAccessFieldsAreUnchangedOrRemoved/)
  for (const field of ['pin', 'pinHash', 'pinSalt', 'localPin']) {
    assert.match(rules, new RegExp(`'${field}'`))
  }
})

test('bieżące logowanie, zaproszenia urządzeń i lokalny PIN pozostają w kliencie', async () => {
  const [accountStore, activation, localPin] = await Promise.all([
    readSource('src/stores/accountSessionStore.js'),
    readSource('src/views/ActivationView.vue'),
    readSource('src/utils/localPinLock.js')
  ])

  assert.match(accountStore, /signInWithEmailAndPassword|DEVICE_ENROLLMENT|removeEmployeeDevice/)
  assert.match(activation, /DEVICE_ENROLLMENT|setLocalPin|signInWithEmailAndPassword/)
  assert.match(localPin, /derivePinVerifier|verifyLocalPin/)
})
