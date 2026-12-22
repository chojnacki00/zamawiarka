import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import {
  ACCESS_PRINCIPALS,
  accessContextCanOpenRoute,
  accessContextHasPermission,
  requireAccessPermission,
  requireRestaurantAccess,
  resolveAccessContext
} from '../src/utils/accessControl.js'
import { useAccountSessionStore } from '../src/stores/accountSessionStore.js'
import { useAuthorizationStore } from '../src/stores/authorizationStore.js'

const activeMembership = ({
  role = 'employee',
  status = 'active',
  authUid = 'auth-marzena',
  employeeId = 'employee-marzena'
} = {}) => ({
  id: authUid,
  authUid,
  restaurantId: 'restaurant-a',
  employeeId: role === 'owner' ? null : employeeId,
  role,
  status
})

const resolveEmployee = (permissions = {}, overrides = {}) => (
  resolveAccessContext({
    firebaseAuthUid: 'auth-marzena',
    hasActiveAccountContext: true,
    membership: activeMembership(overrides),
    employee: {
      id: 'employee-marzena',
      aktywny: overrides.employeeActive !== false
    },
    permissions
  })
)

beforeEach(() => {
  setActivePinia(createPinia())
})

test('sama sesja Firebase pracownika nie nadaje praw właściciela', () => {
  const context = resolveEmployee({ can_view_zamawiarka: true })

  assert.equal(context.principal, ACCESS_PRINCIPALS.EMPLOYEE)
  assert.equal(accessContextHasPermission(context, 'can_view_zamawiarka'), true)
  assert.equal(accessContextHasPermission(context, 'can_edit_products'), false)
  assert.equal(accessContextHasPermission(context, 'can_manage_roles'), false)
})

test('właściciel z aktywnym członkostwem ma pełny dostęp', () => {
  const context = resolveAccessContext({
    firebaseAuthUid: 'auth-owner',
    hasActiveAccountContext: true,
    membership: activeMembership({
      role: 'owner',
      authUid: 'auth-owner'
    })
  })

  assert.equal(context.principal, ACCESS_PRINCIPALS.OWNER)
  assert.equal(accessContextHasPermission(context, 'can_edit_products'), true)
  assert.equal(accessContextHasPermission(context, 'can_manage_schedule'), true)
})

test('właściciel nie wymaga urządzenia ani PIN-u, a pracownik nadal ich wymaga', () => {
  const ownerStore = useAccountSessionStore()
  ownerStore.authUser = {
    uid: 'auth-owner',
    emailVerified: true
  }
  ownerStore.currentRestaurantId = 'restaurant-a'
  ownerStore.currentMembership = activeMembership({
    role: 'owner',
    authUid: 'auth-owner'
  })
  ownerStore.isMembershipContextReady = true

  assert.equal(ownerStore.localPinConfigured, false)
  assert.equal(ownerStore.currentDeviceSession, null)
  assert.equal(ownerStore.needsLocalPinSetup, false)
  assert.equal(ownerStore.hasActiveContext, true)

  setActivePinia(createPinia())
  const employeeStore = useAccountSessionStore()
  employeeStore.authUser = {
    uid: 'auth-marzena',
    emailVerified: true
  }
  employeeStore.currentRestaurantId = 'restaurant-a'
  employeeStore.currentMembership = activeMembership()
  employeeStore.currentEmployee = {
    id: 'employee-marzena',
    aktywny: true
  }
  employeeStore.isMembershipContextReady = true

  assert.equal(employeeStore.needsLocalPinSetup, true)
  assert.equal(employeeStore.hasActiveContext, false)

  employeeStore.localPinConfigured = true
  employeeStore.currentDeviceSession = { status: 'active' }
  assert.equal(employeeStore.needsLocalPinSetup, false)
  assert.equal(employeeStore.hasActiveContext, true)
})

test('właściciel i pracownik tej samej restauracji rozwiązują ten sam restaurantId', () => {
  const ownerContext = resolveAccessContext({
    firebaseAuthUid: 'auth-owner',
    hasActiveAccountContext: true,
    membership: activeMembership({ role: 'owner', authUid: 'auth-owner' })
  })
  const employeeContext = resolveEmployee({ can_edit_products: true })

  assert.equal(requireRestaurantAccess(ownerContext), 'restaurant-a')
  assert.equal(requireRestaurantAccess(employeeContext), 'restaurant-a')
  assert.notEqual(employeeContext.restaurantId, employeeContext.authUid)
})

test('brak aktywnego członkostwa nie uruchamia fallbacku restaurantId do authUid', () => {
  const context = resolveAccessContext({
    firebaseAuthUid: 'auth-employee',
    hasActiveAccountContext: false
  })

  assert.equal(context.restaurantId, null)
  assert.throws(
    () => requireRestaurantAccess(context),
    /Nie udało się rozpoznać aktywnej restauracji/
  )
})

test('brak lub zablokowane członkostwo nie daje dostępu', () => {
  const withoutMembership = resolveAccessContext({
    firebaseAuthUid: 'auth-marzena',
    hasActiveAccountContext: false
  })
  const blockedMembership = resolveEmployee(
    { can_edit_products: true },
    { status: 'blocked' }
  )

  assert.equal(withoutMembership.principal, ACCESS_PRINCIPALS.NONE)
  assert.equal(blockedMembership.principal, ACCESS_PRINCIPALS.NONE)
  assert.equal(accessContextHasPermission(blockedMembership, 'can_edit_products'), false)
})

test('parametry starej sesji PIN nie tworzą kontekstu dostępu', () => {
  const context = resolveAccessContext({
    legacySessionMode: 'legacy_pin',
    legacyRestaurantId: 'legacy-restaurant',
    legacyEmployee: {
      id: 'employee-legacy',
      aktywny: true,
      uprawnienia: {
        can_view_zamawiarka: true,
        can_edit_products: true,
        can_manage_schedule: true
      }
    }
  })

  assert.equal(context.principal, ACCESS_PRINCIPALS.NONE)
  assert.equal(context.restaurantId, null)
  assert.equal(accessContextHasPermission(context, 'can_view_zamawiarka'), false)
  assert.equal(accessContextHasPermission(context, 'can_edit_products'), false)
  assert.equal(accessContextHasPermission(context, 'can_manage_schedule'), false)
})

test('uprawnienie grafiku nie rozszerza dostępu do ustawień Zamawiarki', () => {
  const context = resolveEmployee({
    can_view_zamawiarka: true,
    can_view_schedule: true,
    can_manage_schedule: true
  })

  assert.equal(accessContextCanOpenRoute(context, '/grafik/grafiki'), true)
  assert.equal(accessContextCanOpenRoute(context, '/zamawiarka'), true)
  assert.equal(accessContextHasPermission(context, 'can_edit_products'), false)
  assert.throws(
    () => requireAccessPermission(context, 'can_edit_products'),
    /Nie masz uprawnienia/
  )
})

test('router odrzuca bezpośredni adres ekranu bez uprawnienia', () => {
  const context = resolveEmployee({ can_view_zamawiarka: true })

  assert.equal(accessContextCanOpenRoute(context, '/profile-uprawnien'), false)
  assert.equal(accessContextCanOpenRoute(context, '/zespol'), false)
  assert.equal(accessContextCanOpenRoute(context, '/grafik/grafiki/abc'), false)
})

test('manager Grafiku otwiera ustawienia bez zarządzania zespołem i rolami', () => {
  const context = resolveEmployee({
    can_view_schedule: true,
    can_manage_schedule: true,
    can_manage_employees: false,
    can_manage_roles: false
  })

  assert.equal(accessContextCanOpenRoute(context, '/grafik/ustawienia'), true)
  assert.equal(
    accessContextCanOpenRoute(context, '/grafik/ustawienia/reguly'),
    true
  )
  assert.equal(accessContextCanOpenRoute(context, '/zespol'), false)
  assert.equal(accessContextCanOpenRoute(context, '/profile-uprawnien'), false)
})

test('pracownik bez zarządzania Grafikiem nie otwiera jego ustawień', () => {
  const context = resolveEmployee({ can_view_schedule: true })

  assert.equal(accessContextCanOpenRoute(context, '/grafik/ustawienia'), false)
  assert.equal(
    accessContextCanOpenRoute(context, '/grafik/ustawienia/reguly'),
    false
  )
})

test('ustawienia własne otwiera wyłącznie administrator, nie manager aplikacji', () => {
  const ownerContext = resolveAccessContext({
    firebaseAuthUid: 'auth-owner',
    hasActiveAccountContext: true,
    membership: activeMembership({ role: 'owner', authUid: 'auth-owner' })
  })
  const managerContext = resolveEmployee({
    can_manage_roles: true,
    can_manage_employees: true,
    can_manage_schedule: true,
    can_edit_products: true
  })
  assert.equal(accessContextCanOpenRoute(ownerContext, '/ustawienia/wlasne'), true)
  assert.equal(accessContextCanOpenRoute(managerContext, '/ustawienia/wlasne'), false)
})

test('właściwe uprawnienie pozwala otworzyć ekran i wykonać operację', () => {
  const context = resolveEmployee({ can_edit_products: true })

  assert.equal(accessContextCanOpenRoute(context, '/zamawiarka'), true)
  assert.equal(requireAccessPermission(context, 'can_edit_products'), true)
})

test('Czas pracy wymaga osobnego dostępu podstawowego, a właściciel ma go zawsze', () => {
  const employeeWithoutAccess = resolveEmployee({ can_view_schedule: true })
  const employeeWithAccess = resolveEmployee({ can_use_work_time: true })
  const employeeWithOnlyTeamFlag = resolveEmployee({
    can_manage_team_work_time: true
  })
  const employeeManagingTerminals = resolveEmployee({
    can_use_work_time: true,
    can_manage_work_time_qr_terminals: true
  })
  const ownerContext = resolveAccessContext({
    firebaseAuthUid: 'auth-owner-work-time',
    hasActiveAccountContext: true,
    membership: activeMembership({
      role: 'owner',
      authUid: 'auth-owner-work-time'
    })
  })

  assert.equal(accessContextCanOpenRoute(employeeWithoutAccess, '/czas-pracy'), false)
  assert.equal(accessContextCanOpenRoute(employeeWithAccess, '/czas-pracy'), true)
  assert.equal(accessContextCanOpenRoute(employeeWithOnlyTeamFlag, '/czas-pracy'), false)
  assert.equal(accessContextCanOpenRoute(ownerContext, '/czas-pracy'), true)
  assert.equal(accessContextCanOpenRoute(ownerContext, '/czas-pracy/ustawienia'), true)
  assert.equal(accessContextCanOpenRoute(employeeWithAccess, '/czas-pracy/ustawienia'), false)
  assert.equal(accessContextCanOpenRoute(employeeManagingTerminals, '/czas-pracy/ustawienia'), true)
  assert.equal(accessContextCanOpenRoute(employeeManagingTerminals, '/czas-pracy/ustawienia/terminale-qr'), true)
  assert.equal(accessContextCanOpenRoute(employeeWithOnlyTeamFlag, '/czas-pracy/aktualnie-w-pracy'), true)
  assert.equal(accessContextCanOpenRoute(employeeWithAccess, '/czas-pracy/aktualnie-w-pracy'), false)
})

test('zmiana profilu jest uwzględniana bez tworzenia nowej sesji', () => {
  const beforeChange = resolveEmployee({ can_edit_products: false })
  const afterChange = resolveEmployee({ can_edit_products: true })

  assert.equal(accessContextHasPermission(beforeChange, 'can_edit_products'), false)
  assert.equal(accessContextHasPermission(afterChange, 'can_edit_products'), true)
})

test('store autoryzacji odrzuca ręczne wywołanie zapisu bez uprawnienia', () => {
  const accountSessionStore = useAccountSessionStore()
  accountSessionStore.authUser = {
    uid: 'auth-marzena',
    emailVerified: true
  }
  accountSessionStore.currentRestaurantId = 'restaurant-a'
  accountSessionStore.currentMembership = activeMembership()
  accountSessionStore.currentEmployee = {
    id: 'employee-marzena',
    aktywny: true
  }
  accountSessionStore.permissions = {
    can_view_zamawiarka: true,
    can_manage_schedule: true
  }
  accountSessionStore.localPinConfigured = true
  accountSessionStore.currentDeviceSession = { status: 'active' }
  accountSessionStore.isMembershipContextReady = true

  const authorizationStore = useAuthorizationStore()

  assert.equal(authorizationStore.isOwner, false)
  assert.throws(
    () => authorizationStore.requirePermission('can_edit_products'),
    /Nie masz uprawnienia/
  )
})

test('store autoryzacji traci dostęp po zablokowaniu członkostwa', () => {
  const accountSessionStore = useAccountSessionStore()
  accountSessionStore.authUser = {
    uid: 'auth-marzena',
    emailVerified: true
  }
  accountSessionStore.currentRestaurantId = 'restaurant-a'
  accountSessionStore.currentMembership = activeMembership()
  accountSessionStore.currentEmployee = {
    id: 'employee-marzena',
    aktywny: true
  }
  accountSessionStore.permissions = { can_edit_products: true }
  accountSessionStore.localPinConfigured = true
  accountSessionStore.currentDeviceSession = { status: 'active' }
  accountSessionStore.isMembershipContextReady = true

  const authorizationStore = useAuthorizationStore()
  assert.equal(authorizationStore.hasPermission('can_edit_products'), true)

  accountSessionStore.currentMembership = activeMembership({
    status: 'blocked'
  })
  assert.equal(authorizationStore.hasPermission('can_edit_products'), false)
})
