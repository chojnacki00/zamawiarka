import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp } from 'firebase/app'
import {
  applyActionCode,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification
} from 'firebase/auth'
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch
} from 'firebase/firestore'
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable
} from 'firebase/functions'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }
import {
  persistRestaurantDataWhenReady,
  persistRestaurantProductChange,
  RESTAURANT_DATA_STATUS
} from '../src/utils/restaurantDataContext.js'

let rulesEnv
let appCounter = 0
const apps = []

const clearAuthEmulator = async () => {
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/accounts`,
    { method: 'DELETE' }
  )
  assert.equal(response.ok, true)
}

const createVerifiedClient = async ({ email, password = 'Testowe-haslo-123' }) => {
  appCounter += 1
  const app = initializeApp({
    apiKey: 'demo-api-key',
    projectId: emulatorConfig.projectId,
    authDomain: `${emulatorConfig.projectId}.firebaseapp.com`,
    appId: `platform-admin-test-${appCounter}`
  }, `platform-admin-test-${appCounter}`)
  apps.push(app)
  const auth = getAuth(app)
  connectAuthEmulator(
    auth,
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}`,
    { disableWarnings: true }
  )
  const credential = await createUserWithEmailAndPassword(auth, email, password)
  await sendEmailVerification(credential.user)
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/oobCodes`
  )
  assert.equal(response.ok, true)
  const oobCodes = (await response.json()).oobCodes || []
  const oobCode = oobCodes.find(item => (
    item.requestType === 'VERIFY_EMAIL' && item.email === email
  ))?.oobCode
  assert.ok(oobCode)
  await applyActionCode(auth, oobCode)
  await credential.user.reload()
  await credential.user.getIdToken(true)

  const db = getFirestore(app)
  connectFirestoreEmulator(db, emulatorConfig.host, emulatorConfig.firestorePort)
  const functions = getFunctions(app, 'europe-west1')
  connectFunctionsEmulator(functions, emulatorConfig.host, emulatorConfig.functionsPort)
  return { app, auth, db, functions, user: credential.user, password }
}

const call = (client, name, data = {}) => httpsCallable(
  client.functions,
  name,
  // Pierwsze uruchomienie osobnego eksportu Functions pod pobranym Node 22
  // na Windows może trwać dłużej niż produkcyjny zimny start.
  { timeout: 300_000 }
)(data)

const seed = async documents => {
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    const db = adminContext.firestore()
    const batch = writeBatch(db)
    documents.forEach(([path, data]) => batch.set(doc(db, path), data))
    await batch.commit()
  })
}

const deleteSeeded = async paths => {
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    const db = adminContext.firestore()
    const batch = writeBatch(db)
    paths.forEach(path => batch.delete(doc(db, path)))
    await batch.commit()
  })
}

const readAsAdmin = async path => {
  let snapshot
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    snapshot = await getDoc(doc(adminContext.firestore(), path))
  })
  return snapshot
}

const readCollectionAsAdmin = async path => {
  let snapshots
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    snapshots = await getDocs(collection(adminContext.firestore(), path))
  })
  return snapshots.docs.map(snapshot => snapshot.data())
}

const waitFor = async (read, predicate, timeoutMs = 60_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (predicate(value)) return value
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error('Przekroczono czas oczekiwania na wynik Emulatora.')
}

const tokenFromInvitationUrl = invitationUrl => (
  new URL(invitationUrl).searchParams.get('t')
)

const addEmployeeAsOwner = async ({ db, restaurantId, employeeId }) => {
  const profileId = `profile-${employeeId}`
  await setDoc(doc(db, `users/${restaurantId}/permissionProfiles/${profileId}`), {
    nazwa: 'Podstawowy',
    uprawnienia: { can_view_schedule: true }
  })
  const updatedAt = Timestamp.now()
  const batch = writeBatch(db)
  batch.set(doc(db, `users/${restaurantId}/employees/${employeeId}`), {
    id: employeeId,
    imie: 'Testowy',
    nazwisko: 'Pracownik',
    aktywny: true,
    archived: false,
    deletionPending: false,
    permissionProfileId: profileId,
    positionAssignments: [],
    schedulePositionIds: [],
    scheduleCompetencyStars: [],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    updatedAt
  })
  batch.set(doc(db, `users/${restaurantId}/scheduleEmployees/${employeeId}`), {
    id: employeeId,
    employeeId,
    imie: 'Testowy',
    nazwisko: 'Pracownik',
    aktywny: true,
    archived: false,
    deletionPending: false,
    positionIds: [],
    competencyStars: [],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    schemaVersion: 1,
    updatedAt
  })
  await batch.commit()
}

before(async () => {
  rulesEnv = await initializeTestEnvironment({
    projectId: emulatorConfig.projectId,
    firestore: {
      host: emulatorConfig.host,
      port: emulatorConfig.firestorePort,
      rules: await readFile('firestore.rules', 'utf8')
    }
  })
})

beforeEach(async () => {
  await rulesEnv.clearFirestore()
  await clearAuthEmulator()
})

after(async () => {
  await Promise.all(apps.map(app => deleteApp(app)))
  await rulesEnv.cleanup()
})

test('administrator tworzy dwie restauracje, a nowy i istniejący użytkownik przyjmują zaproszenia właściciela', async () => {
  const admin = await createVerifiedClient({ email: 'admin@example.test' })
  const existingOwner = await createVerifiedClient({ email: 'owner-b@example.test' })
  await seed([['platformAdmins/' + admin.user.uid, {
    status: 'active',
    createdAt: Timestamp.now()
  }]])

  const first = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja A',
    ownerEmail: 'owner-a@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  const second = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja B',
    ownerEmail: existingOwner.user.email,
    baseUrl: 'http://localhost:5173'
  })).data

  assert.notEqual(first.restaurant.id, second.restaurant.id)
  assert.notEqual(first.restaurant.id, admin.user.uid)
  const firstToken = tokenFromInvitationUrl(first.invitation.invitationUrl)
  const secondToken = tokenFromInvitationUrl(second.invitation.invitationUrl)
  assert.ok(firstToken)
  assert.ok(secondToken)
  assert.notEqual(firstToken, secondToken)

  await seed([[
    `users/${second.restaurant.id}/app/state`,
    {
      initialized: true,
      suppliers: [{ id: 'supplier-before-activation', name: 'Zapisane dane' }],
      towary: [],
      warehouses: [],
      orderTimings: [],
      units: [],
      categories: [],
      whoOrders: [],
      fcSettings: { target: 30, tolerance: 5 },
      dishCategories: []
    }
  ]])

  const newOwner = await createVerifiedClient({ email: 'owner-a@example.test' })
  assert.equal((await call(newOwner, 'getRestaurantOwnerInvitation', {
    token: firstToken
  })).data.restaurantName, 'Restauracja A')
  await assert.rejects(
    call(existingOwner, 'acceptRestaurantOwnerInvitation', {
      token: firstToken
    }),
    error => String(error?.code || '').includes('permission-denied')
  )
  await assert.rejects(
    call(newOwner, 'acceptRestaurantOwnerInvitation', {
      token: secondToken
    }),
    error => String(error?.code || '').includes('permission-denied')
  )
  await call(newOwner, 'acceptRestaurantOwnerInvitation', { token: firstToken })
  await call(existingOwner, 'acceptRestaurantOwnerInvitation', { token: secondToken })

  const auditEntries = await readCollectionAsAdmin('platformAdminAudit')
  assert.equal(auditEntries.filter(entry => (
    entry.action === 'restaurant_created' &&
    entry.actorUid === admin.user.uid
  )).length, 2)
  assert.equal(auditEntries.every(entry => !entry.token && !entry.ownerEmail), true)

  const firstRestaurant = await assertSucceeds(getDoc(doc(
    newOwner.db,
    `restaurants/${first.restaurant.id}`
  )))
  assert.equal(firstRestaurant.data().ownerAuthUid, newOwner.user.uid)
  assert.equal(firstRestaurant.data().status, 'active')
  await assertFails(updateDoc(firstRestaurant.ref, { status: 'suspended' }))

  const firstStateRef = doc(
    newOwner.db,
    `users/${first.restaurant.id}/app/state`
  )
  const initialState = await assertSucceeds(getDoc(firstStateRef))
  assert.deepEqual(initialState.data(), {
    initialized: true,
    suppliers: [],
    towary: [],
    warehouses: [],
    orderTimings: [],
    units: [],
    categories: [],
    whoOrders: [],
    fcSettings: { target: 30, tolerance: 5 },
    dishCategories: []
  })

  await assertSucceeds(updateDoc(firstStateRef, {
    suppliers: [{ id: 'supplier-a', name: 'Dostawca A' }]
  }))
  const stateAfterFirstWrite = await assertSucceeds(getDoc(firstStateRef))
  assert.deepEqual(stateAfterFirstWrite.data().suppliers, [
    { id: 'supplier-a', name: 'Dostawca A' }
  ])

  const blockedEmptyState = {
    initialized: true,
    suppliers: [],
    towary: [],
    warehouses: [],
    orderTimings: [],
    units: [],
    categories: [],
    whoOrders: [],
    fcSettings: { target: 30, tolerance: 5 },
    dishCategories: []
  }
  let blockedPersistAttempts = 0
  const tryBlockedEmptyStateWrite = context => persistRestaurantDataWhenReady({
    ...context,
    persistValue: async () => {
      blockedPersistAttempts += 1
      await setDoc(firstStateRef, blockedEmptyState)
    }
  })

  await assert.rejects(tryBlockedEmptyStateWrite({
    status: RESTAURANT_DATA_STATUS.LOADING,
    loadedRestaurantId: null,
    currentRestaurantId: first.restaurant.id
  }), /Zapis zosta.*zablokowany/u)
  await assert.rejects(tryBlockedEmptyStateWrite({
    status: RESTAURANT_DATA_STATUS.ERROR,
    loadedRestaurantId: first.restaurant.id,
    currentRestaurantId: first.restaurant.id
  }), /Zapis zosta.*zablokowany/u)
  await assert.rejects(tryBlockedEmptyStateWrite({
    status: RESTAURANT_DATA_STATUS.READY,
    loadedRestaurantId: first.restaurant.id,
    currentRestaurantId: second.restaurant.id
  }), /Zapis zosta.*zablokowany/u)
  assert.equal(blockedPersistAttempts, 0)
  const stateAfterBlockedWrites = await assertSucceeds(getDoc(firstStateRef))
  assert.deepEqual(stateAfterBlockedWrites.data().suppliers, [
    { id: 'supplier-a', name: 'Dostawca A' }
  ])

  const firstProductRef = doc(
    newOwner.db,
    `users/${first.restaurant.id}/towary/first-product`
  )
  const firstProduct = {
    id: 'first-product',
    name: 'Pierwszy towar',
    active: true
  }
  const visibleProducts = []
  await persistRestaurantProductChange({
    status: RESTAURANT_DATA_STATUS.READY,
    loadedRestaurantId: first.restaurant.id,
    currentRestaurantId: first.restaurant.id,
    product: firstProduct,
    persistProduct: product => setDoc(firstProductRef, product),
    applyProduct: product => visibleProducts.push(product)
  })
  assert.deepEqual(visibleProducts, [firstProduct])
  const firstProductAfterRefresh = await assertSucceeds(getDoc(firstProductRef))
  assert.equal(firstProductAfterRefresh.data().name, 'Pierwszy towar')

  const secondStateRef = doc(
    existingOwner.db,
    `users/${second.restaurant.id}/app/state`
  )
  const secondInitialState = await assertSucceeds(getDoc(secondStateRef))
  assert.deepEqual(secondInitialState.data().suppliers, [
    { id: 'supplier-before-activation', name: 'Zapisane dane' }
  ])
  assert.deepEqual(secondInitialState.data().fcSettings, {
    target: 30,
    tolerance: 5
  })
  await assertFails(getDoc(doc(
    newOwner.db,
    `users/${second.restaurant.id}/app/state`
  )))

  await addEmployeeAsOwner({
    db: newOwner.db,
    restaurantId: first.restaurant.id,
    employeeId: 'employee-a'
  })
  assert.equal((await getDocs(collection(
    newOwner.db,
    `users/${first.restaurant.id}/employees`
  ))).size, 1)

  await seed([[
    `restaurants/${second.restaurant.id}/backupOperations/operation-b`,
    { id: 'operation-b', restaurantId: second.restaurant.id, status: 'completed' }
  ]])

  await assertFails(getDoc(doc(
    newOwner.db,
    `users/${second.restaurant.id}/employees/employee-b`
  )))
  await assertFails(setDoc(doc(
    newOwner.db,
    `users/${second.restaurant.id}/towary/foreign-product`
  ), { name: 'Niedozwolony' }))
  await assertFails(getDoc(doc(
    newOwner.db,
    `restaurants/${second.restaurant.id}/backupOperations/operation-b`
  )))
  await assertFails(getDoc(doc(newOwner.db, 'platformAdmins/' + newOwner.user.uid)))
  await assertFails(setDoc(doc(
    newOwner.db,
    'platformAdmins/' + newOwner.user.uid
  ), { status: 'active' }))
  await assertFails(setDoc(doc(
    admin.db,
    'platformAdmins/' + admin.user.uid
  ), { status: 'active' }))
  await assertFails(getDoc(doc(
    admin.db,
    `users/${first.restaurant.id}`
  )))
  await assertFails(getDocs(collection(admin.db, 'restaurants')))

  await assert.rejects(
    call(newOwner, 'acceptRestaurantOwnerInvitation', { token: secondToken }),
    error => String(error?.code || '').includes('permission-denied') ||
      String(error?.code || '').includes('failed-precondition')
  )
  await assert.rejects(
    call(newOwner, 'acceptRestaurantOwnerInvitation', { token: 'nieprawidlowy' }),
    error => String(error?.code || '').includes('not-found')
  )
})

test('ponowienie unieważnia stare zaproszenie i nie przejmuje aktywnej restauracji', async () => {
  const admin = await createVerifiedClient({ email: 'admin@example.test' })
  await seed([['platformAdmins/' + admin.user.uid, { status: 'active' }]])
  const created = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja zaproszeń',
    ownerEmail: 'old@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  const oldToken = tokenFromInvitationUrl(created.invitation.invitationUrl)
  const resent = (await call(admin, 'resendRestaurantOwnerInvitation', {
    restaurantId: created.restaurant.id,
    ownerEmail: 'new@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  const newToken = tokenFromInvitationUrl(resent.invitation.invitationUrl)
  assert.notEqual(oldToken, newToken)
  const oldOwner = await createVerifiedClient({ email: 'old@example.test' })
  const newOwner = await createVerifiedClient({ email: 'new@example.test' })

  await assert.rejects(
    call(oldOwner, 'acceptRestaurantOwnerInvitation', { token: oldToken }),
    error => String(error?.code || '').includes('permission-denied') ||
      String(error?.code || '').includes('not-found')
  )
  await assert.rejects(
    call(oldOwner, 'acceptRestaurantOwnerInvitation', { token: newToken }),
    error => String(error?.code || '').includes('permission-denied')
  )
  await call(newOwner, 'acceptRestaurantOwnerInvitation', { token: newToken })
  await assert.rejects(
    call(admin, 'resendRestaurantOwnerInvitation', {
      restaurantId: created.restaurant.id,
      ownerEmail: 'third@example.test',
      baseUrl: 'http://localhost:5173'
    }),
    error => String(error?.code || '').includes('failed-precondition')
  )
})

test('przyjęcie starszego zaproszenia uzupełnia brakujący stan bez nadpisywania danych', async () => {
  const admin = await createVerifiedClient({ email: 'admin@example.test' })
  await seed([['platformAdmins/' + admin.user.uid, { status: 'active' }]])
  const created = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja sprzed poprawki',
    ownerEmail: 'legacy-owner@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  await deleteSeeded([
    `users/${created.restaurant.id}/app/state`
  ])

  const owner = await createVerifiedClient({ email: 'legacy-owner@example.test' })
  await call(owner, 'acceptRestaurantOwnerInvitation', {
    token: tokenFromInvitationUrl(created.invitation.invitationUrl)
  })

  const state = await assertSucceeds(getDoc(doc(
    owner.db,
    `users/${created.restaurant.id}/app/state`
  )))
  assert.equal(state.data().initialized, true)
  assert.deepEqual(state.data().suppliers, [])
})

test('blokada odcina stare sesje, aktywację i push, a odblokowanie przywraca wyłącznie ważny dostęp', async () => {
  const admin = await createVerifiedClient({ email: 'admin@example.test' })
  await seed([['platformAdmins/' + admin.user.uid, { status: 'active' }]])
  const created = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja aktywna',
    ownerEmail: 'owner@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  const owner = await createVerifiedClient({ email: 'owner@example.test' })
  await call(owner, 'acceptRestaurantOwnerInvitation', {
    token: tokenFromInvitationUrl(created.invitation.invitationUrl)
  })
  const employee = await createVerifiedClient({ email: 'employee@example.test' })
  await addEmployeeAsOwner({
    db: owner.db,
    restaurantId: created.restaurant.id,
    employeeId: 'employee-active-session'
  })
  const authTime = Number(
    (await employee.user.getIdTokenResult()).claims.auth_time
  )
  await seed([
    [`restaurants/${created.restaurant.id}/members/${employee.user.uid}`, {
      authUid: employee.user.uid,
      restaurantId: created.restaurant.id,
      employeeId: 'employee-active-session',
      permissionProfileId: 'profile-employee-active-session',
      invitationId: 'test-invitation',
      role: 'employee',
      status: 'active',
      createdAt: Timestamp.now(),
      acceptedAt: Timestamp.now()
    }],
    [`restaurants/${created.restaurant.id}/members/${employee.user.uid}/deviceSessions/${authTime}`, {
      deviceId: 'test-device',
      restaurantId: created.restaurant.id,
      employeeId: 'employee-active-session',
      authUid: employee.user.uid,
      deviceName: 'Telefon testowy',
      platform: 'Emulator',
      authTime,
      status: 'active',
      addedAt: Timestamp.now(),
      lastActiveAt: Timestamp.now(),
      approvedAt: Timestamp.now(),
      approvedByAuthUid: owner.user.uid,
      invitationId: 'test-invitation',
      disconnectedAt: null,
      disconnectedByAuthUid: null
    }]
  ])
  await setDoc(doc(owner.db, `users/${created.restaurant.id}`), {
    initialized: true
  }, { merge: true })
  await assertSucceeds(getDoc(doc(employee.db, `users/${created.restaurant.id}`)))

  const otherRestaurant = (await call(admin, 'createPlatformRestaurant', {
    name: 'Druga restauracja',
    ownerEmail: 'owner-b@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  const otherOwner = await createVerifiedClient({
    email: 'owner-b@example.test'
  })
  await call(otherOwner, 'acceptRestaurantOwnerInvitation', {
    token: tokenFromInvitationUrl(otherRestaurant.invitation.invitationUrl)
  })
  await setDoc(doc(otherOwner.db, `users/${otherRestaurant.restaurant.id}`), {
    initialized: true
  }, { merge: true })
  await assertSucceeds(getDoc(doc(
    otherOwner.db,
    `users/${otherRestaurant.restaurant.id}`
  )))

  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: true
  })
  const suspendedRestaurant = await assertSucceeds(getDoc(doc(
    owner.db,
    `restaurants/${created.restaurant.id}`
  )))
  assert.equal(suspendedRestaurant.data().status, 'suspended')
  await assertFails(getDoc(doc(owner.db, `users/${created.restaurant.id}`)))
  await assertFails(getDoc(doc(employee.db, `users/${created.restaurant.id}`)))
  await assertSucceeds(getDoc(doc(
    otherOwner.db,
    `users/${otherRestaurant.restaurant.id}`
  )))

  const pending = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja oczekująca',
    ownerEmail: 'pending@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: pending.restaurant.id,
    suspended: true
  })
  const pendingOwner = await createVerifiedClient({ email: 'pending@example.test' })
  await assert.rejects(
    call(pendingOwner, 'acceptRestaurantOwnerInvitation', {
      token: tokenFromInvitationUrl(pending.invitation.invitationUrl)
    }),
    error => String(error?.code || '').includes('permission-denied')
  )

  const eventPath = `restaurants/${created.restaurant.id}/notificationEvents/test-event`
  await seed([[eventPath, {
    id: 'test-event',
    type: 'availability_period_opened',
    sourceId: 'period-1',
    dateRange: { from: '2026-12-01', to: '2026-12-31' },
    target: { route: '/grafik/dyspozycje' },
    createdAt: Timestamp.now(),
    status: 'pending'
  }]])
  const suppressed = await waitFor(
    async () => (await readAsAdmin(eventPath)).data(),
    value => value?.status === 'suppressed_restaurant_inactive'
  )
  assert.equal(suppressed.sentCount, 0)

  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: false
  })
  await assertSucceeds(getDoc(doc(owner.db, `users/${created.restaurant.id}`)))
  await assertSucceeds(getDoc(doc(employee.db, `users/${created.restaurant.id}`)))
  await assertFails(getDoc(doc(owner.db, `users/${pending.restaurant.id}`)))

  const employeeMemberPath =
    `restaurants/${created.restaurant.id}/members/${employee.user.uid}`
  const employeeSessionPath = `${employeeMemberPath}/deviceSessions/${authTime}`

  await updateDoc(doc(owner.db, employeeMemberPath), { status: 'blocked' })
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: true
  })
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: false
  })
  assert.equal((await readAsAdmin(employeeMemberPath)).data().status, 'blocked')
  await assertFails(getDoc(doc(employee.db, `users/${created.restaurant.id}`)))

  await seed([
    [employeeMemberPath, {
      ...(await readAsAdmin(employeeMemberPath)).data(),
      status: 'active'
    }],
    [employeeSessionPath, {
      ...(await readAsAdmin(employeeSessionPath)).data(),
      status: 'disconnected'
    }]
  ])
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: true
  })
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: false
  })
  assert.equal(
    (await readAsAdmin(employeeSessionPath)).data().status,
    'disconnected'
  )
  await assertFails(getDoc(doc(employee.db, `users/${created.restaurant.id}`)))

  await deleteSeeded([employeeSessionPath])
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: true
  })
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: false
  })
  assert.equal((await readAsAdmin(employeeSessionPath)).exists(), false)
  await assertFails(getDoc(doc(employee.db, `users/${created.restaurant.id}`)))
  await assertSucceeds(getDoc(doc(
    otherOwner.db,
    `users/${otherRestaurant.restaurant.id}`
  )))
})

test('blokada restauracji i restore nie przejmują się wzajemnie', async () => {
  const admin = await createVerifiedClient({ email: 'admin@example.test' })
  await seed([['platformAdmins/' + admin.user.uid, { status: 'active' }]])
  const created = (await call(admin, 'createPlatformRestaurant', {
    name: 'Restauracja kopii',
    ownerEmail: 'owner@example.test',
    baseUrl: 'http://localhost:5173'
  })).data
  const owner = await createVerifiedClient({ email: 'owner@example.test' })
  await call(owner, 'acceptRestaurantOwnerInvitation', {
    token: tokenFromInvitationUrl(created.invitation.invitationUrl)
  })
  const lockPath = `restaurants/${created.restaurant.id}/backupControl/restore`
  await seed([[lockPath, {
    operationId: 'operation-a',
    status: 'applying',
    leaseId: 'lease-a',
    updatedAt: Timestamp.now()
  }]])

  await assert.rejects(
    call(admin, 'setPlatformRestaurantStatus', {
      restaurantId: created.restaurant.id,
      suspended: true
    }),
    error => String(error?.code || '').includes('failed-precondition')
  )
  assert.equal((await readAsAdmin(
    `restaurants/${created.restaurant.id}`
  )).data().status, 'active')

  await deleteSeeded([lockPath])
  await call(admin, 'setPlatformRestaurantStatus', {
    restaurantId: created.restaurant.id,
    suspended: true
  })
  await assert.rejects(
    call(owner, 'createRestaurantBackup', {
      restaurantId: created.restaurant.id
    }),
    error => String(error?.code || '').includes('permission-denied')
  )
})
