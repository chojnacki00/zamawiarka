import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PERMISSION_KEYS } from '../src/config/permissions.js'
import {
  normalizePermissionDependencies,
  togglePermissionWithDependencies
} from '../src/utils/permissionDependencies.js'
import {
  parseWorkTimeQrCredential,
  resolveWorkTimeShortcutMethod
} from '../src/utils/workTimeQr.js'

test('metoda skrótu zależy wyłącznie od aktualnych uprawnień, a błąd nie zezwala na PIN', () => {
  for (const device of ['telefon', 'komputer']) {
    assert.equal(
      resolveWorkTimeShortcutMethod({ canUseWorkTime: true, canRegisterWorkTimeWithoutQr: true }),
      'pin',
      device
    )
    assert.equal(
      resolveWorkTimeShortcutMethod({ canUseWorkTime: true, canRegisterWorkTimeWithoutQr: false }),
      'qr',
      device
    )
  }
  assert.equal(resolveWorkTimeShortcutMethod(null), 'unavailable')
  assert.equal(resolveWorkTimeShortcutMethod({}), 'unavailable')
  assert.equal(resolveWorkTimeShortcutMethod({ canUseWorkTime: true }), 'qr')
})

test('kod QR ma ścisły format i wskazuje restaurację bez danych pracownika', () => {
  const secret = 'a'.repeat(43)
  const parsed = parseWorkTimeQrCredential(
    `gm-work-time:1:restaurant-a:${secret}`
  )
  assert.equal(parsed.restaurantId, 'restaurant-a')
  assert.equal(parsed.raw.includes('employee'), false)
  assert.throws(
    () => parseWorkTimeQrCredential(`gm-work-time:2:restaurant-a:${secret}`),
    /prawidłowy kod QR/u
  )
  assert.throws(
    () => parseWorkTimeQrCredential('https://example.test/qr'),
    /prawidłowy kod QR/u
  )
})

test('uprawnienia QR i terminali są niezależne, ale wymagają podstawowego Czasu pracy', () => {
  assert.ok(PERMISSION_KEYS.includes('can_display_work_time_qr'))
  assert.ok(PERMISSION_KEYS.includes('can_register_work_time_without_qr'))
  assert.ok(PERMISSION_KEYS.includes('can_manage_work_time_qr_terminals'))

  const none = normalizePermissionDependencies({ can_use_work_time: true })
  assert.notEqual(none.can_display_work_time_qr, true)
  assert.notEqual(none.can_register_work_time_without_qr, true)
  assert.notEqual(none.can_manage_work_time_qr_terminals, true)

  const display = togglePermissionWithDependencies(
    { can_use_work_time: true },
    'can_display_work_time_qr'
  )
  assert.equal(display.can_display_work_time_qr, true)
  assert.notEqual(display.can_register_work_time_without_qr, true)

  const pin = togglePermissionWithDependencies(
    { can_use_work_time: true },
    'can_register_work_time_without_qr'
  )
  assert.equal(pin.can_register_work_time_without_qr, true)
  assert.notEqual(pin.can_display_work_time_qr, true)

  const terminals = togglePermissionWithDependencies(
    { can_use_work_time: true },
    'can_manage_work_time_qr_terminals'
  )
  assert.equal(terminals.can_manage_work_time_qr_terminals, true)
  assert.notEqual(terminals.can_display_work_time_qr, true)
  assert.notEqual(terminals.can_register_work_time_without_qr, true)

  const both = togglePermissionWithDependencies(
    display,
    'can_register_work_time_without_qr'
  )
  assert.equal(both.can_display_work_time_qr, true)
  assert.equal(both.can_register_work_time_without_qr, true)

  const cleared = togglePermissionWithDependencies(both, 'can_use_work_time')
  assert.equal(cleared.can_use_work_time, false)
  assert.equal(cleared.can_display_work_time_qr, false)
  assert.equal(cleared.can_register_work_time_without_qr, false)
  assert.equal(togglePermissionWithDependencies(terminals, 'can_use_work_time').can_manage_work_time_qr_terminals, false)
})

test('skróty PIN nie zmieniają kluczy poprzedniej wersji i nie otwierają tras aplikacji', async () => {
  const [pinView, actionBadge, sessionStore, router, service, functionsSource] = await Promise.all([
    readFile(new URL('../src/views/LocalPinLockView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/workTime/WorkTimeActionBadge.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/accountSessionStore.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/router.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/workTime.js', import.meta.url), 'utf8'),
    readFile(new URL('../functions/workTime.js', import.meta.url), 'utf8')
  ])
  assert.match(pinView, /verifyLocalPinForShortcut/u)
  assert.match(pinView, /const context = await loadShortcutContext\(\)/u)
  assert.match(pinView, /loadShortcutContext\(\{ reconcile: true \}\)/u)
  assert.match(pinView, /setInterval\(refreshOpenShortcutAccess, 5000\)/u)
  assert.match(pinView, /Wpisz PIN, aby zarejestrować wejście lub wyjście/u)
  assert.match(pinView, /work-time-pin-mode/u)
  assert.match(pinView, /work-time-pin-screen/u)
  assert.match(pinView, /work-time-clock-mark/u)
  assert.match(pinView, /qr-pin-screen/u)
  assert.match(pinView, /qr-pin-mode/u)
  assert.match(pinView, /qr-code-mark/u)
  assert.match(pinView, /Wpisz PIN, aby wyświetlić kod QR/u)
  assert.match(pinView, /pin-mode-title/u)
  assert.match(pinView, />Wróć do logowania</u)
  assert.match(pinView, /<WorkTimeActionBadge/u)
  assert.match(pinView, /<strong>Gotowe<\/strong>/u)
  assert.match(pinView, /setTimeout\(\(\) => \{[\s\S]*2000\)/u)
  assert.match(pinView, /hideShortcutSuccess\(\)[\s\S]*clearRetryTimer/u)
  assert.doesNotMatch(pinView, /Rozpoczęcie pracy zostało zapisane/u)
  assert.doesNotMatch(pinView, /Zakończenie pracy zostało zapisane/u)
  assert.doesNotMatch(pinView, />Anuluj skrót</u)
  assert.match(actionBadge, /work-time-confirm-action/u)
  assert.match(actionBadge, /Potwierdzenie rozpoczęcia pracy/u)
  assert.match(actionBadge, /Potwierdzenie zakończenia pracy/u)
  assert.match(pinView, /isPinLocked/u)
  assert.doesNotMatch(pinView, /router\.push\('\/czas-pracy/u)
  assert.match(sessionStore, /remainLocked/u)
  assert.match(sessionStore, /isPinLocked\.value = true/u)
  assert.match(router, /path: LOCAL_PIN_LOCK_PATH/u)
  assert.match(service, /getWorkTimeShortcutContext/u)
  assert.match(service, /qrCredential/u)
  assert.doesNotMatch(functionsSource, /console\.(?:log|info|warn)\([^\n]*qrCredential/u)
})

test('kamera jest zatrzymywana po zamknięciu, a route QR ma osobne uprawnienie', async () => {
  const [scanner, display, access, menu] = await Promise.all([
    readFile(new URL('../src/components/workTime/WorkTimeQrScanner.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/workTime/WorkTimeQrDisplay.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/utils/accessControl.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyView.vue', import.meta.url), 'utf8')
  ])
  assert.match(scanner, /getTracks\?\.\(\)\.forEach\(track => track\.stop\(\)\)/u)
  assert.equal((scanner.match(/decodeFromConstraints\(/gu) || []).length, 1)
  assert.doesNotMatch(scanner, /mediaDevices\.getUserMedia\(/u)
  assert.match(scanner, /\{ audio: false, video: \{ facingMode: \{ ideal: 'environment' \} \} \}/u)
  assert.match(scanner, /if \(startPending\) return[\s\S]*startPending = true/u)
  assert.match(scanner, /finally \{[\s\S]*startPending = false/u)
  assert.match(scanner, /onMounted\(startScanner\)/u)
  assert.match(scanner, /onBeforeUnmount\(stopScanner\)/u)
  assert.doesNotMatch(scanner, /(?:visibilitychange|pageshow|window\.addEventListener\('focus')/u)
  assert.match(scanner, /NotAllowedError/u)
  assert.match(scanner, /NotFoundError/u)
  assert.match(scanner, /Użyj telefonu z aparatem albo poproś uprawnionego managera/u)
  assert.doesNotMatch(scanner, /Wklej zawartość kodu QR/u)
  assert.doesNotMatch(scanner, /Nie działa aparat/u)
  assert.match(display, /remainingSeconds/u)
  assert.match(display, /hasActiveCode/u)
  assert.match(access, /'\/czas-pracy\/kod-qr': \['can_display_work_time_qr'\]/u)
  assert.match(menu, /v-if="canDisplayQr"/u)
})
