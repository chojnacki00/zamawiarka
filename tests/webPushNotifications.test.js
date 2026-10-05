import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  PUSH_DEVICE_STATES,
  getWebPushCapability,
  resolvePushConsistencyState,
  serializePushSubscription,
  urlBase64ToUint8Array
} from '../src/services/webPushNotifications.js'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getOrCreateOwnerNotificationInstallationId,
  notificationIsEnabledForInstallation,
  readLocalNotificationSettings,
  writeLocalNotificationSettings
} from '../src/utils/notificationPreferences.js'
import { NOTIFICATION_TYPES } from '../src/utils/notificationRules.js'

const supportedWindow = { isSecureContext: true, PushManager: function () {} }
const serviceWorkerNavigator = userAgent => ({
  userAgent,
  serviceWorker: {}
})

test('push nie żąda zgody automatycznie i rozpoznaje brak wsparcia', () => {
  const result = getWebPushCapability({
    windowObject: { isSecureContext: false },
    navigatorObject: {},
    notificationApi: null
  })
  assert.equal(result.state, PUSH_DEVICE_STATES.UNSUPPORTED)
})

test('iPhone wymaga instalacji na ekranie głównym', () => {
  const result = getWebPushCapability({
    windowObject: supportedWindow,
    navigatorObject: serviceWorkerNavigator('iPhone'),
    matchMedia: () => ({ matches: false }),
    notificationApi: { permission: 'default' }
  })
  assert.equal(result.state, PUSH_DEVICE_STATES.UNSUPPORTED)
  assert.match(result.message, /ekranu głównego/)
})

test('systemowa odmowa jest pokazywana jako stan zablokowany', () => {
  const result = getWebPushCapability({
    windowObject: supportedWindow,
    navigatorObject: {
      ...serviceWorkerNavigator('iPhone'),
      standalone: true
    },
    notificationApi: { permission: 'denied' }
  })
  assert.equal(result.state, PUSH_DEVICE_STATES.BLOCKED)
  assert.match(result.message, /ustawieniach powiadomień/)
})

test('obsługiwana instalacja pozostaje wyłączona do świadomej akcji', () => {
  const result = getWebPushCapability({
    windowObject: supportedWindow,
    navigatorObject: serviceWorkerNavigator('Windows'),
    notificationApi: { permission: 'default' }
  })
  assert.equal(result.state, PUSH_DEVICE_STATES.DISABLED)
})

test('Android Chrome korzysta z wykrywania standardowych API bez wymogu standalone', () => {
  const result = getWebPushCapability({
    windowObject: supportedWindow,
    navigatorObject: serviceWorkerNavigator(
      'Mozilla/5.0 (Linux; Android 15) AppleWebKit Chrome/141 Mobile'
    ),
    matchMedia: () => ({ matches: false }),
    notificationApi: { permission: 'default' }
  })
  assert.equal(result.state, PUSH_DEVICE_STATES.DISABLED)
})

test('subskrypcja jest serializowana bez utraty kluczy', () => {
  assert.deepEqual(serializePushSubscription({
    toJSON: () => ({
      endpoint: 'https://push.example/subscription',
      expirationTime: null,
      keys: { p256dh: 'public-key', auth: 'auth-key' }
    })
  }), {
    endpoint: 'https://push.example/subscription',
    expirationTime: null,
    keys: { p256dh: 'public-key', auth: 'auth-key' }
  })
  assert.ok(urlBase64ToUint8Array('AQAB') instanceof Uint8Array)
})

test('ponowne włączenie zastępuje subskrypcję unieważnioną przez usługę push', async () => {
  const source = await readFile(
    new URL('../src/services/webPushNotifications.js', import.meta.url),
    'utf8'
  )
  assert.match(source, /storedSnapshot\.data\(\)\?\.status === 'invalid'/)
  assert.match(source, /subscription\.unsubscribe\(\)/)
  assert.match(source, /verifiedSnapshot\.data\(\)\?\.endpoint === serialized\.endpoint/)
  assert.match(source, /snapshot\.data\(\)\?\.status !== 'active'/)
})

test('chwilowa niespójność nie jest przedstawiana jako świadome wyłączenie', () => {
  assert.equal(resolvePushConsistencyState({
    permissionGranted: true,
    browserSubscriptionPresent: true,
    storedSubscriptionActive: true,
    endpointMatches: true,
    sessionMatches: true,
    localPushEnabled: true
  }), PUSH_DEVICE_STATES.ENABLED)
  assert.equal(resolvePushConsistencyState({
    permissionGranted: true,
    browserSubscriptionPresent: false,
    storedSubscriptionActive: true,
    endpointMatches: false,
    sessionMatches: true,
    localPushEnabled: true
  }), PUSH_DEVICE_STATES.ERROR)
  assert.equal(resolvePushConsistencyState({
    permissionGranted: true,
    browserSubscriptionPresent: false,
    storedSubscriptionActive: false,
    endpointMatches: false,
    sessionMatches: false,
    localPushEnabled: false
  }), PUSH_DEVICE_STATES.DISABLED)
})

const memoryStorage = () => {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  }
}

test('nowa instalacja ma oba rodzaje zaznaczone, ale główny push wyłączony', () => {
  assert.deepEqual(readLocalNotificationSettings({
    restaurantId: 'restaurant-a',
    authUid: 'employee-auth',
    installationId: 'device-a',
    storage: memoryStorage()
  }), {
    pushEnabled: false,
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES }
  })
})

test('preferencje są izolowane pomiędzy instalacjami', () => {
  const storage = memoryStorage()
  const common = { restaurantId: 'restaurant-a', authUid: 'employee-auth', storage }
  writeLocalNotificationSettings({
    ...common,
    installationId: 'device-a',
    pushEnabled: true,
    preferences: { schedulePublished: false, availabilityPeriodOpened: true }
  })
  assert.equal(readLocalNotificationSettings({
    ...common,
    installationId: 'device-a'
  }).preferences.schedulePublished, false)
  assert.equal(readLocalNotificationSettings({
    ...common,
    installationId: 'device-b'
  }).preferences.schedulePublished, true)
})

test('wyłączenie rodzaju zatrzymuje powiadomienie tej instalacji', () => {
  const settings = {
    pushEnabled: true,
    preferences: { schedulePublished: false, availabilityPeriodOpened: true }
  }
  assert.equal(notificationIsEnabledForInstallation({
    settings,
    type: NOTIFICATION_TYPES.SCHEDULE_PUBLISHED
  }), false)
  assert.equal(notificationIsEnabledForInstallation({
    settings,
    type: NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED
  }), true)
})

test('administrator otrzymuje trwały identyfikator wyłącznie bieżącej instalacji', () => {
  const storage = memoryStorage()
  let calls = 0
  const cryptoObject = { randomUUID: () => `uuid-${++calls}` }
  const first = getOrCreateOwnerNotificationInstallationId({
    restaurantId: 'restaurant-a', authUid: 'owner-auth', storage, cryptoObject
  })
  const again = getOrCreateOwnerNotificationInstallationId({
    restaurantId: 'restaurant-a', authUid: 'owner-auth', storage, cryptoObject
  })
  const otherRestaurant = getOrCreateOwnerNotificationInstallationId({
    restaurantId: 'restaurant-b', authUid: 'owner-auth', storage, cryptoObject
  })
  assert.equal(first, again)
  assert.notEqual(first, otherRestaurant)
})
