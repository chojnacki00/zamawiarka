import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { test } from 'node:test'
import {
  assertLocalDeviceStorageAvailable,
  readLocalApprovedDevice
} from '../src/utils/deviceAccess.js'
import {
  hasLocalPin,
  verifyLocalPin
} from '../src/utils/localPinLock.js'
import {
  appendLocalPinDigit,
  getLocalPinAccessFailure,
  LOCAL_PIN_ACCESS_FAILURES,
  removeLocalPinDigit
} from '../src/utils/localPinAccess.js'

const validContext = (overrides = {}) => ({
  firebaseAuthUid: 'auth-1',
  membership: {
    id: 'auth-1',
    authUid: 'auth-1',
    restaurantId: 'restaurant-1',
    employeeId: 'employee-1',
    role: 'employee',
    status: 'active'
  },
  deviceSession: {
    sessionId: '1700000000',
    authUid: 'auth-1',
    restaurantId: 'restaurant-1',
    employeeId: 'employee-1',
    deviceId: 'device-1',
    status: 'active'
  },
  expectedRestaurantId: 'restaurant-1',
  expectedEmployeeId: 'employee-1',
  expectedSessionId: '1700000000',
  localPinConfigured: true,
  ...overrides
})

test('aktywny kontekst konta, członkostwa, sesji urządzenia i PIN-u pozwala odblokować aplikację', () => {
  assert.equal(getLocalPinAccessFailure(validContext()), null)
})

test('aktualizacja zachowuje zatwierdzone urządzenie i PIN zapisane przez poprzednią wersję', async () => {
  const entries = new Map([
    [
      'gm_approved_device_v1:auth-1:restaurant-1',
      JSON.stringify({ deviceId: 'device-1', sessionId: '1700000000' })
    ],
    [
      'gm_local_pin_v2:auth-1:device-1',
      JSON.stringify({
        version: 2,
        salt: 'AAECAwQFBgcICQoLDA0ODw==',
        verifier: '3A48FeWwD1qezK4V8NYPNtepAYjOijdVVeoBLl2tGow=',
        iterations: 1000,
        failedAttempts: 0,
        blockedUntil: 0
      })
    ]
  ])
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
    removeItem: key => entries.delete(key)
  }
  const before = new Map(entries)

  assert.equal(assertLocalDeviceStorageAvailable({ storage }), true)
  assert.deepEqual(readLocalApprovedDevice({
    authUid: 'auth-1',
    restaurantId: 'restaurant-1',
    storage
  }), {
    deviceId: 'device-1',
    sessionId: '1700000000'
  })
  assert.equal(hasLocalPin({
    authUid: 'auth-1',
    deviceId: 'device-1',
    storage
  }), true)
  assert.equal(getLocalPinAccessFailure(validContext()), null)
  assert.deepEqual(await verifyLocalPin({
    authUid: 'auth-1',
    deviceId: 'device-1',
    pin: '0302',
    storage,
    cryptoImpl: webcrypto
  }), { ok: true, retryAfterMs: 0 })

  assert.equal(entries.has('gm_approved_device_v1:storage-probe'), false)
  assert.equal(
    entries.get('gm_approved_device_v1:auth-1:restaurant-1'),
    before.get('gm_approved_device_v1:auth-1:restaurant-1')
  )
})

test('PIN nie otwiera aplikacji bez sesji Firebase', () => {
  assert.equal(getLocalPinAccessFailure(validContext({
    firebaseAuthUid: null
  })), LOCAL_PIN_ACCESS_FAILURES.NO_FIREBASE_SESSION)
})

test('PIN nie otwiera aplikacji bez członkostwa ani przy nieaktywnym członkostwie', () => {
  assert.equal(getLocalPinAccessFailure(validContext({
    membership: null
  })), LOCAL_PIN_ACCESS_FAILURES.MEMBERSHIP_MISSING)
  assert.equal(getLocalPinAccessFailure(validContext({
    membership: {
      ...validContext().membership,
      status: 'blocked'
    }
  })), LOCAL_PIN_ACCESS_FAILURES.MEMBERSHIP_INACTIVE)
})

test('PIN nie otwiera innej restauracji ani konta pracownika', () => {
  assert.equal(getLocalPinAccessFailure(validContext({
    expectedRestaurantId: 'restaurant-2'
  })), LOCAL_PIN_ACCESS_FAILURES.MEMBERSHIP_MISMATCH)
  assert.equal(getLocalPinAccessFailure(validContext({
    expectedEmployeeId: 'employee-2'
  })), LOCAL_PIN_ACCESS_FAILURES.MEMBERSHIP_MISMATCH)
})

test('brak, wstrzymanie i odłączenie sesji urządzenia mają oddzielne wyniki', () => {
  assert.equal(getLocalPinAccessFailure(validContext({
    deviceSession: null
  })), LOCAL_PIN_ACCESS_FAILURES.DEVICE_SESSION_MISSING)
  assert.equal(getLocalPinAccessFailure(validContext({
    deviceSession: {
      ...validContext().deviceSession,
      status: 'suspended'
    }
  })), LOCAL_PIN_ACCESS_FAILURES.DEVICE_SESSION_SUSPENDED)
  assert.equal(getLocalPinAccessFailure(validContext({
    deviceSession: {
      ...validContext().deviceSession,
      status: 'disconnected'
    }
  })), LOCAL_PIN_ACCESS_FAILURES.DEVICE_SESSION_INACTIVE)
})

test('PIN jest związany z bieżącym authTime, kontem, restauracją, pracownikiem i urządzeniem', () => {
  for (const deviceSession of [{
    ...validContext().deviceSession,
    sessionId: 'inna-sesja'
  }, {
    ...validContext().deviceSession,
    authUid: 'inne-konto'
  }, {
    ...validContext().deviceSession,
    restaurantId: 'restaurant-2'
  }, {
    ...validContext().deviceSession,
    employeeId: 'employee-2'
  }, {
    ...validContext().deviceSession,
    deviceId: ''
  }]) {
    assert.equal(getLocalPinAccessFailure(validContext({ deviceSession })),
      LOCAL_PIN_ACCESS_FAILURES.DEVICE_SESSION_MISMATCH)
  }
  assert.equal(getLocalPinAccessFailure(validContext({
    localPinConfigured: false
  })), LOCAL_PIN_ACCESS_FAILURES.LOCAL_PIN_MISMATCH)
})

test('klawiatura przyjmuje tylko cyfry, ogranicza PIN do czterech znaków i usuwa ostatnią cyfrę', () => {
  assert.equal(appendLocalPinDigit('', 0), '0')
  assert.equal(appendLocalPinDigit('23', 0), '230')
  assert.equal(appendLocalPinDigit('', 1), '1')
  assert.equal(appendLocalPinDigit('12', 'x'), '12')
  assert.equal(appendLocalPinDigit('1234', 5), '1234')
  assert.equal(removeLocalPinDigit('1234'), '123')
})
