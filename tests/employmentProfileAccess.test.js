import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  accessContextCanOpenRoute,
  accessContextHasAnyPermission,
  resolveAccessContext
} from '../src/utils/accessControl.js'
import {
  EMPLOYMENT_PROFILE_ACCESS_PERMISSIONS,
  hasEmploymentProfileAccess
} from '../src/stores/scheduleEmploymentProfilesStore.js'
import {
  createScheduleListenerSlot,
  shouldIgnoreScheduleListenerError
} from '../src/utils/scheduleAvailabilityAccess.js'

const employeeContext = permissions => resolveAccessContext({
  firebaseAuthUid: 'auth-manager',
  hasActiveAccountContext: true,
  membership: {
    authUid: 'auth-manager',
    restaurantId: 'restaurant-a',
    employeeId: 'employee-manager',
    role: 'employee',
    status: 'active'
  },
  employee: {
    id: 'employee-manager',
    aktywny: true
  },
  permissions
})

const ownerContext = () => resolveAccessContext({
  firebaseAuthUid: 'auth-owner',
  hasActiveAccountContext: true,
  membership: {
    authUid: 'auth-owner',
    restaurantId: 'restaurant-a',
    role: 'owner',
    status: 'active'
  }
})

const authorizationFor = context => ({
  hasAnyPermission: permissionKeys => (
    accessContextHasAnyPermission(context, permissionKeys)
  )
})

test('administrator i oba istniejące uprawnienia otwierają profile zatrudnienia', () => {
  const contexts = [
    ownerContext(),
    employeeContext({ can_manage_employees: true }),
    employeeContext({ can_manage_schedule: true })
  ]

  contexts.forEach(context => {
    assert.equal(
      accessContextCanOpenRoute(
        context,
        '/ustawienia/profile-zatrudnienia'
      ),
      true
    )
    assert.equal(
      hasEmploymentProfileAccess(authorizationFor(context)),
      true
    )
  })
})

test('brak obu uprawnień blokuje profile zatrudnienia', () => {
  const context = employeeContext({
    can_manage_employees: false,
    can_manage_schedule: false
  })

  assert.equal(
    accessContextCanOpenRoute(
      context,
      '/ustawienia/profile-zatrudnienia'
    ),
    false
  )
  assert.equal(
    hasEmploymentProfileAccess(authorizationFor(context)),
    false
  )
})

test('odebranie ostatniego uprawnienia zatrzymuje listener i unieważnia callbacki', () => {
  const slot = createScheduleListenerSlot('employment-profiles')
  let unsubscribeCalls = 0
  const listener = slot.begin()
  slot.attach(listener, () => { unsubscribeCalls += 1 })
  slot.markSnapshotDelivered(listener)

  assert.equal(slot.getStats().activeCount, 1)
  assert.equal(slot.stop(), true)
  assert.equal(slot.getStats().activeCount, 0)
  assert.equal(unsubscribeCalls, 1)
  assert.equal(shouldIgnoreScheduleListenerError({
    listener,
    isCurrentListener: slot.isCurrent,
    managerAccessRequired: true,
    managerAccessAtStart: true,
    error: { code: 'permission-denied' }
  }), true)
})

test('nieoczekiwany permission-denied przed pierwszym snapshotem jest raportowany', () => {
  const slot = createScheduleListenerSlot('employment-profiles')
  const listener = slot.begin()

  assert.equal(shouldIgnoreScheduleListenerError({
    listener,
    isCurrentListener: slot.isCurrent,
    managerAccessRequired: true,
    managerAccessAtStart: true,
    error: { code: 'permission-denied' }
  }), false)
})

test('store i interfejs używają wspólnej macierzy dostępu', async () => {
  const [storeSource, settingsSource, teamSource] = await Promise.all([
    readFile(new URL(
      '../src/stores/scheduleEmploymentProfilesStore.js',
      import.meta.url
    ), 'utf8'),
    readFile(new URL('../src/views/UstawieniaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/UstawieniaZespoluView.vue', import.meta.url), 'utf8')
  ])

  assert.deepEqual(EMPLOYMENT_PROFILE_ACCESS_PERMISSIONS, [
    'can_manage_employees',
    'can_manage_schedule'
  ])
  assert.match(storeSource, /ensureAccessWatcher/)
  assert.match(storeSource, /stopProfilesListener\(\{ clearProfiles: true \}\)/)
  assert.match(storeSource, /markSnapshotDelivered\(listener\)/)
  assert.doesNotMatch(
    storeSource,
    /requirePermission\('can_manage_schedule'\)/
  )
  assert.match(settingsSource, /hasAnyPermission/)
  assert.match(settingsSource, /can_manage_employees/)
  assert.match(settingsSource, /can_manage_schedule/)
  assert.match(teamSource, /v-model="form\.employmentProfileId"/)
  assert.match(teamSource, /v-model\.number="form\.employmentPercentage"/)
})
