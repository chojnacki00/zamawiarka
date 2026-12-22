import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  after,
  before,
  beforeEach,
  test
} from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }
import {
  cleanupDisconnectedDeviceSessions,
  cleanupExpiredInvitations
} from '../src/services/temporaryDataCleanup.js'
import {
  setLocalPin,
  verifyLocalPin
} from '../src/utils/localPinLock.js'

let testEnv
const AUTH_TIME = 1700000000

const now = () => Timestamp.now()
const future = () => Timestamp.fromMillis(Date.now() + 60 * 60 * 1000)
const past = () => Timestamp.fromMillis(Date.now() - 60 * 60 * 1000)

const context = ({ uid, email, verified = true, authTime = AUTH_TIME }) => (
  testEnv.authenticatedContext(uid, {
    email,
    email_verified: verified,
    auth_time: authTime
  })
)

const seed = async documents => {
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const db = adminContext.firestore()
    const batch = writeBatch(db)
    documents.forEach(([path, data]) => batch.set(doc(db, path), data))
    await batch.commit()
  })
}

test('A2: manager Grafiku odczytuje wyłącznie bezpieczną projekcję pracowników', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const updatedAt = now()
  await seed([
    ['users/restaurant-a/employees/employee-a2-target', {
      id: 'employee-a2-target',
      imie: 'Pracownik',
      nazwisko: 'Grafiku',
      aktywny: true,
      archived: false,
      deletionPending: false,
      telefon: 'dane-prywatne',
      stawkaGodzinowa: 99,
      permissionProfileId: 'profile-secret',
      pin: '1234',
      positionAssignments: [{
        positionId: 'position-1',
        competencyStars: 4,
        hourlyRateOverride: 120
      }],
      schedulePositionIds: ['position-1'],
      scheduleCompetencyStars: [4],
      employeeGroupIds: ['group-1'],
      employmentProfileId: 'employment-1',
      employmentPercentage: 80,
      updatedAt
    }],
    ['users/restaurant-a/scheduleEmployees/employee-a2-target', {
      id: 'employee-a2-target',
      employeeId: 'employee-a2-target',
      imie: 'Pracownik',
      nazwisko: 'Grafiku',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: ['position-1'],
      competencyStars: [4],
      employeeGroupIds: ['group-1'],
      employmentProfileId: 'employment-1',
      employmentPercentage: 80,
      schemaVersion: 1,
      updatedAt
    }]
  ])

  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(getDoc(doc(
    db,
    'users/restaurant-a/employees/employee-a2-target'
  )))
  const projection = await assertSucceeds(getDoc(doc(
    db,
    'users/restaurant-a/scheduleEmployees/employee-a2-target'
  )))
  const projectionList = await assertSucceeds(getDocs(collection(
    db,
    'users/restaurant-a/scheduleEmployees'
  )))
  assert.equal(projectionList.size, 1)
  assert.deepEqual(projection.data().positionIds, ['position-1'])
  assert.equal(Object.hasOwn(projection.data(), 'telefon'), false)
  assert.equal(Object.hasOwn(projection.data(), 'permissionProfileId'), false)
  assert.equal(Object.hasOwn(projection.data(), 'pin'), false)
  assert.equal(Object.hasOwn(projection.data(), 'positionAssignments'), false)

  await assertFails(updateDoc(projection.ref, { imie: 'Sfałszowane' }))

  await seed([['users/restaurant-a/permissionProfiles/profile-1', {
    nazwa: 'Profil bez Grafiku',
    uprawnienia: {}
  }]])
  await assertFails(getDoc(projection.ref))
})

test('zamknięty dzień grafiku pozostaje pusty i nie można zmienić jego statusu po utworzeniu', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const closedRef = doc(db, 'users/restaurant-a/grafik_dni/2026-12-24')
  const openRef = doc(db, 'users/restaurant-a/grafik_dni/2026-12-23')
  const legacyOpenRef = doc(db, 'users/restaurant-a/grafik_dni/2026-12-22')
  const base = {
    scheduleId: 'schedule-closed-days',
    employeeIds: [],
    positionIds: [],
    workingShifts: [],
    publishedShifts: [],
    workingRevision: 1,
    publishedRevision: 0
  }

  await assertSucceeds(setDoc(closedRef, {
    ...base,
    id: '2026-12-24',
    date: '2026-12-24',
    isClosed: true
  }))
  await assertFails(updateDoc(closedRef, {
    workingShifts: [{ id: 'forbidden', from: '10:00', to: '18:00' }]
  }))

  await assertSucceeds(setDoc(openRef, {
    ...base,
    id: '2026-12-23',
    date: '2026-12-23',
    isClosed: false
  }))
  await assertFails(updateDoc(openRef, { isClosed: true }))

  await assertSucceeds(setDoc(legacyOpenRef, {
    ...base,
    id: '2026-12-22',
    date: '2026-12-22'
  }))
  await assertSucceeds(updateDoc(legacyOpenRef, {
    workingRevision: 2
  }))
})

test('publiczny zamknięty dzień nie może zawierać zmiany', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const publicDayRef = doc(
    db,
    'users/restaurant-a/grafik_opublikowane_dni/2026-12-24'
  )
  const base = {
    id: '2026-12-24',
    date: '2026-12-24',
    scheduleId: 'schedule-closed-days',
    publishedRevision: 1,
    employeeIds: [],
    schemaVersion: 1,
    publishedAt: now(),
    updatedAt: now()
  }

  await assertFails(setDoc(publicDayRef, {
    ...base,
    isClosed: true,
    employeeIds: ['employee-1'],
    shifts: [{
      id: 'forbidden',
      employeeId: 'employee-1',
      from: '10:00',
      to: '18:00'
    }]
  }))
  await assertSucceeds(setDoc(publicDayRef, {
    ...base,
    isClosed: true,
    shifts: []
  }))

  await assertSucceeds(setDoc(doc(
    db,
    'users/restaurant-a/grafik_opublikowane_dni/2026-12-23'
  ), {
    ...base,
    id: '2026-12-23',
    date: '2026-12-23',
    shifts: []
  }))
})

test('A2: pełny pracownik i projekcja są zapisywane atomowo', async () => {
  await seedEmployeeAccess({
    permissions: { can_manage_employees: true }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const employeeRef = doc(
    db,
    'users/restaurant-a/employees/employee-a2-created'
  )
  const projectionRef = doc(
    db,
    'users/restaurant-a/scheduleEmployees/employee-a2-created'
  )
  const updatedAt = now()
  const employee = {
    id: 'employee-a2-created',
    imie: 'Nowy',
    nazwisko: 'Pracownik',
    aktywny: true,
    archived: false,
    deletionPending: false,
    permissionProfileId: null,
    positionAssignments: [{
      positionId: 'position-1',
      competencyStars: 3,
      hourlyRateOverride: 80
    }],
    schedulePositionIds: ['position-1'],
    scheduleCompetencyStars: [3],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    updatedAt
  }
  const projection = {
    id: 'employee-a2-created',
    employeeId: 'employee-a2-created',
    imie: 'Nowy',
    nazwisko: 'Pracownik',
    aktywny: true,
    archived: false,
    deletionPending: false,
    positionIds: ['position-1'],
    competencyStars: [3],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    schemaVersion: 1,
    updatedAt
  }

  await assertFails(setDoc(employeeRef, employee))

  const createBatch = writeBatch(db)
  createBatch.set(employeeRef, employee)
  createBatch.set(projectionRef, projection)
  await assertSucceeds(createBatch.commit())

  await assertFails(updateDoc(employeeRef, { imie: 'Niespójne' }))
  await assertFails(updateDoc(projectionRef, { imie: 'Niespójne' }))

  const nextUpdatedAt = Timestamp.fromMillis(updatedAt.toMillis() + 1)
  const updateBatch = writeBatch(db)
  updateBatch.update(employeeRef, {
    imie: 'Spójne',
    updatedAt: nextUpdatedAt
  })
  updateBatch.update(projectionRef, {
    imie: 'Spójne',
    updatedAt: nextUpdatedAt
  })
  await assertSucceeds(updateBatch.commit())

  const nestedPrivateDataBatch = writeBatch(db)
  const nestedUpdatedAt = Timestamp.fromMillis(nextUpdatedAt.toMillis() + 1)
  nestedPrivateDataBatch.update(employeeRef, {
    schedulePositionIds: [{ hourlyRateOverride: 120 }],
    scheduleCompetencyStars: [3],
    updatedAt: nestedUpdatedAt
  })
  nestedPrivateDataBatch.update(projectionRef, {
    positionIds: [{ hourlyRateOverride: 120 }],
    competencyStars: [3],
    updatedAt: nestedUpdatedAt
  })
  await assertFails(nestedPrivateDataBatch.commit())

  await assertFails(deleteDoc(employeeRef))
  const deleteBatch = writeBatch(db)
  deleteBatch.delete(projectionRef)
  deleteBatch.delete(employeeRef)
  await assertSucceeds(deleteBatch.commit())
})

test('właściciel i manager zapisują pracownika z maksymalnie 16 stanowiskami i grupami bez przekroczenia reguł', async () => {
  await seedOwner()
  await seedEmployeeAccess({
    uid: 'limit-manager-auth',
    employeeId: 'limit-manager-employee',
    profileId: 'limit-manager-profile',
    permissions: { can_manage_employees: true }
  })
  const positionIds = Array.from({ length: 16 }, (_, index) => `position-${index + 1}`)
  const competencyStars = Array.from({ length: 16 }, () => 3)
  const employeeGroupIds = Array.from({ length: 16 }, (_, index) => `group-${index + 1}`)

  const createWithProjection = async ({ db, employeeId, groupIds = employeeGroupIds }) => {
    const updatedAt = now()
    const batch = writeBatch(db)
    batch.set(doc(db, `users/restaurant-a/employees/${employeeId}`), {
      id: employeeId,
      imie: 'Limit',
      nazwisko: employeeId,
      aktywny: true,
      archived: false,
      deletionPending: false,
      permissionProfileId: null,
      schedulePositionIds: positionIds,
      scheduleCompetencyStars: competencyStars,
      employeeGroupIds: groupIds,
      employmentProfileId: null,
      employmentPercentage: null,
      updatedAt
    })
    batch.set(doc(db, `users/restaurant-a/scheduleEmployees/${employeeId}`), {
      id: employeeId,
      employeeId,
      imie: 'Limit',
      nazwisko: employeeId,
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds,
      competencyStars,
      employeeGroupIds: groupIds,
      employmentProfileId: null,
      employmentPercentage: null,
      schemaVersion: 1,
      updatedAt
    })
    return batch.commit()
  }

  const ownerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const managerDb = context({ uid: 'limit-manager-auth', email: 'manager@example.com' }).firestore()
  await assertSucceeds(createWithProjection({ db: ownerDb, employeeId: 'limit-owner-target' }))
  await assertSucceeds(createWithProjection({ db: managerDb, employeeId: 'limit-manager-target' }))
  await assertFails(createWithProjection({
    db: managerDb,
    employeeId: 'limit-too-many-target',
    groupIds: [...employeeGroupIds, 'group-17']
  }))
})

const memberData = ({
  uid,
  restaurantId,
  employeeId = null,
  permissionProfileId = null,
  invitationId = null,
  role = 'employee',
  status = 'active'
}) => ({
  authUid: uid,
  restaurantId,
  employeeId,
  permissionProfileId,
  invitationId,
  role,
  status,
  createdAt: now(),
  acceptedAt: now()
})

const seedEmployeeAccess = async ({
  restaurantId = 'restaurant-a',
  uid = 'employee-auth',
  employeeId = 'employee-1',
  profileId = 'profile-1',
  permissions = {},
  profileName = 'Profil pracownika',
  status = 'active'
} = {}) => {
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: restaurantId,
      ownerAuthUid: 'owner-auth',
      status: 'active'
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      imie: 'Jan',
      nazwisko: 'Testowy',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`users/${restaurantId}/permissionProfiles/${profileId}`, {
      nazwa: profileName,
      uprawnienia: permissions
    }],
    [`restaurants/${restaurantId}/members/${uid}`, memberData({
      uid,
      restaurantId,
      employeeId,
      permissionProfileId: profileId,
      status
    })],
    [`restaurants/${restaurantId}/members/${uid}/deviceSessions/${AUTH_TIME}`, {
      deviceId: `device-${restaurantId}-${uid}`,
      restaurantId,
      employeeId,
      authUid: uid,
      deviceName: 'Urządzenie testowe',
      platform: 'Emulator',
      authTime: AUTH_TIME,
      status: 'active',
      addedAt: now(),
      lastActiveAt: now(),
      approvedAt: now(),
      approvedByAuthUid: 'owner-auth',
      invitationId: 'seed-invitation',
      disconnectedAt: null,
      disconnectedByAuthUid: null
    }]
  ])
}

const seedOwner = async ({
  restaurantId = 'restaurant-a',
  uid = 'owner-auth'
} = {}) => seed([
  [`restaurants/${restaurantId}`, {
    id: restaurantId,
    name: restaurantId,
    ownerAuthUid: uid,
    status: 'active'
  }],
  [`restaurants/${restaurantId}/members/${uid}`, memberData({
    uid,
    restaurantId,
    role: 'owner'
  })]
])

const identityInvitationDocuments = ({
  tokenHash = 'a'.repeat(64),
  restaurantId = 'restaurant-a',
  employeeId = 'employee-1',
  profileId = 'profile-1',
  email = 'employee@example.com',
  purpose = 'ACCOUNT_ACTIVATION',
  targetAuthUid = null,
  createdAt = null,
  expiresAt = null,
  status = 'pending',
  createdByAuthUid = 'owner-auth',
  permissionAssignmentVersion = 1
} = {}) => {
  const slotId = `${restaurantId}__${employeeId}`
  const emailHash = 'e'.repeat(64)
  const resolvedCreatedAt = createdAt || now()
  const resolvedExpiresAt = expiresAt || Timestamp.fromMillis(
    resolvedCreatedAt.toMillis() + (7 * 24 * 60 * 60 * 1000)
  )
  return [
    [`identityInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      slotId,
      purpose,
      restaurantId,
      employeeId,
      permissionProfileId: profileId,
      ...(permissionAssignmentVersion == null
        ? {}
        : { permissionAssignmentVersion }),
      emailNormalized: email,
      emailHash,
      targetAuthUid,
      status,
      createdByAuthUid,
      createdAt: resolvedCreatedAt,
      expiresAt: resolvedExpiresAt
    }],
    [`activationInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      purpose,
      restaurantNameSnapshot: 'Restauracja testowa',
      maskedEmail: 'e***@example.com',
      emailHash,
      status,
      createdAt: resolvedCreatedAt,
      expiresAt: resolvedExpiresAt
    }],
    [`restaurants/${restaurantId}/identityInvitationSlots/${slotId}`, {
      id: slotId,
      tokenHash,
      restaurantId,
      employeeId,
      purpose,
      createdAt: resolvedCreatedAt,
      expiresAt: resolvedExpiresAt
    }]
  ]
}

const writeIdentityInvitation = async ({ db, options = {} }) => {
  const batch = writeBatch(db)
  identityInvitationDocuments(options).forEach(([path, data]) => {
    batch.set(doc(db, path), data)
  })
  await batch.commit()
}

const replaceIdentityInvitation = async ({
  db,
  options = {},
  restoreMembershipAuthUid = null
}) => {
  const documents = identityInvitationDocuments(options)
  const privateEntry = documents.find(([path]) => path.startsWith('identityInvitations/'))
  const publicEntry = documents.find(([path]) => path.startsWith('activationInvitations/'))
  const slotEntry = documents.find(([path]) => path.includes('/identityInvitationSlots/'))
  const slotRef = doc(db, slotEntry[0])
  const memberRef = restoreMembershipAuthUid
    ? doc(
        db,
        `restaurants/${options.restaurantId || 'restaurant-a'}/members/${restoreMembershipAuthUid}`
      )
    : null
  const employeeRef = restoreMembershipAuthUid
    ? doc(
        db,
        `users/${options.restaurantId || 'restaurant-a'}/employees/${options.employeeId || 'employee-1'}`
      )
    : null

  await runTransaction(db, async transaction => {
    const [slotSnapshot, memberSnapshot, employeeSnapshot] = await Promise.all([
      transaction.get(slotRef),
      memberRef ? transaction.get(memberRef) : Promise.resolve(null),
      employeeRef ? transaction.get(employeeRef) : Promise.resolve(null)
    ])
    let oldPrivate = null
    let oldPublic = null
    if (slotSnapshot.exists()) {
      const oldTokenHash = slotSnapshot.data().tokenHash
      ;[oldPrivate, oldPublic] = await Promise.all([
        transaction.get(doc(db, `identityInvitations/${oldTokenHash}`)),
        transaction.get(doc(db, `activationInvitations/${oldTokenHash}`))
      ])
    }

    if (oldPrivate?.exists()) transaction.delete(oldPrivate.ref)
    if (oldPublic?.exists()) transaction.delete(oldPublic.ref)
    if (memberRef) {
      assert.equal(memberSnapshot?.exists(), true)
      assert.equal(employeeSnapshot?.exists(), true)
      transaction.update(memberRef, {
        status: 'active',
        permissionProfileId:
          employeeSnapshot.data().permissionProfileId || null
      })
    }
    transaction.set(doc(db, privateEntry[0]), privateEntry[1])
    transaction.set(doc(db, publicEntry[0]), publicEntry[1])
    transaction.set(slotRef, slotEntry[1])
  })
}

const deviceSessionData = ({
  uid = 'employee-auth',
  restaurantId = 'restaurant-a',
  employeeId = 'employee-1',
  invitationId = 'a'.repeat(64),
  authTime = AUTH_TIME,
  approvedByAuthUid = 'owner-auth'
} = {}) => ({
  deviceId: `device-${uid}-${authTime}`,
  restaurantId,
  employeeId,
  authUid: uid,
  deviceName: 'Telefon testowy',
  platform: 'Emulator',
  authTime,
  status: 'active',
  addedAt: now(),
  lastActiveAt: now(),
  approvedAt: now(),
  approvedByAuthUid,
  invitationId,
  disconnectedAt: null,
  disconnectedByAuthUid: null
})

const acceptIdentityInvitation = async ({
  db,
  tokenHash = 'a'.repeat(64),
  uid = 'employee-auth',
  restaurantId = 'restaurant-a',
  employeeId = 'employee-1',
  profileId = 'profile-1',
  purpose = 'ACCOUNT_ACTIVATION',
  authTime = AUTH_TIME,
  deleteArtifacts = true
}) => {
  const slotId = `${restaurantId}__${employeeId}`
  const batch = writeBatch(db)
  if (purpose === 'ACCOUNT_ACTIVATION') {
    batch.set(doc(db, `restaurants/${restaurantId}/members/${uid}`), memberData({
      uid,
      restaurantId,
      employeeId,
      permissionProfileId: profileId,
      invitationId: tokenHash
    }))
  }
  batch.set(
    doc(db, `restaurants/${restaurantId}/members/${uid}/deviceSessions/${authTime}`),
    deviceSessionData({
      uid,
      restaurantId,
      employeeId,
      invitationId: tokenHash,
      authTime
    })
  )
  if (deleteArtifacts) {
    batch.delete(doc(db, `identityInvitations/${tokenHash}`))
    batch.delete(doc(db, `activationInvitations/${tokenHash}`))
    batch.delete(doc(
      db,
      `restaurants/${restaurantId}/identityInvitationSlots/${slotId}`
    ))
  }
  await batch.commit()
}

const reactivateIdentityInvitation = async ({
  db,
  tokenHash = 'b'.repeat(64),
  restaurantId = 'restaurant-a',
  employeeId = 'employee-1',
  uid = 'employee-auth',
  authTime = AUTH_TIME,
  deviceName = 'Telefon ponownie zatwierdzony'
}) => {
  const slotId = `${restaurantId}__${employeeId}`
  const sessionRef = doc(
    db,
    `restaurants/${restaurantId}/members/${uid}/deviceSessions/${authTime}`
  )

  await runTransaction(db, async transaction => {
    const sessionSnapshot = await transaction.get(sessionRef)
    const existing = sessionSnapshot.data()
    const approvedAt = now()
    transaction.update(sessionRef, {
      ...existing,
      deviceName,
      platform: 'Emulator po reaktywacji',
      status: 'active',
      lastActiveAt: approvedAt,
      approvedAt,
      approvedByAuthUid: 'owner-auth',
      invitationId: tokenHash,
      disconnectedAt: null,
      disconnectedByAuthUid: null
    })
    transaction.delete(doc(db, `identityInvitations/${tokenHash}`))
    transaction.delete(doc(db, `activationInvitations/${tokenHash}`))
    transaction.delete(doc(
      db,
      `restaurants/${restaurantId}/identityInvitationSlots/${slotId}`
    ))
  })
}

const publicHeader = ({ id = 'schedule-1' } = {}) => ({
  id,
  scheduleId: id,
  name: 'Grafik testowy',
  dateFrom: '2026-09-01',
  dateTo: '2026-09-07',
  publicationStatus: 'published',
  publishedUntil: '2026-09-07',
  publishedDaysCount: 7,
  publishedRevision: 1,
  publishedAt: now(),
  lastPublishedAt: now(),
  schemaVersion: 1,
  updatedAt: now()
})

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: emulatorConfig.projectId,
    firestore: {
      host: emulatorConfig.host,
      port: emulatorConfig.firestorePort,
      rules: await readFile(
        new URL('../firestore.rules', import.meta.url),
        'utf8'
      )
    }
  })
})

beforeEach(async () => {
  await testEnv.clearFirestore()
})

after(async () => {
  await testEnv.cleanup()
})

test('niezalogowany użytkownik nie odczytuje konta GM', async () => {
  await seed([['accounts/account-1', { authUid: 'account-1' }]])
  await assertFails(getDoc(doc(
    testEnv.unauthenticatedContext().firestore(),
    'accounts/account-1'
  )))
})

test('konto odczytuje własne dane, ale nie dane innego konta', async () => {
  await seed([
    ['accounts/account-1', { authUid: 'account-1' }],
    ['accounts/account-2', { authUid: 'account-2' }]
  ])
  const db = context({
    uid: 'account-1',
    email: 'one@example.com'
  }).firestore()
  await assertSucceeds(getDoc(doc(db, 'accounts/account-1')))
  await assertFails(getDoc(doc(db, 'accounts/account-2')))
})

test('konto nie zapisuje restaurantId, uprawnień ani danych uwierzytelniających', async () => {
  const db = context({
    uid: 'account-1',
    email: 'one@example.com'
  }).firestore()
  const base = {
    authUid: 'account-1',
    email: 'one@example.com',
    displayName: 'Jan Testowy',
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  }
  for (const forbidden of [
    { restaurantId: 'restaurant-a' },
    { permissions: { can_manage_schedule: true } },
    { password: 'tajne' },
    { pin: '1234' },
    { firebaseToken: 'token' }
  ]) {
    await assertFails(setDoc(
      doc(db, 'accounts/account-1'),
      { ...base, ...forbidden }
    ))
  }
})

test('stary właściciel wykonuje bootstrap tylko z dokumentem app/state', async () => {
  const uid = 'legacy-owner'
  await seed([[`users/${uid}/app/state`, { initialized: true }]])
  const db = context({
    uid,
    email: 'owner@example.com'
  }).firestore()
  const marker = await assertSucceeds(getDoc(doc(
    db,
    `users/${uid}/app/state`
  )))
  assert.equal(marker.data().initialized, true)
  const batch = writeBatch(db)
  batch.set(doc(db, `accounts/${uid}`), {
    authUid: uid,
    email: 'owner@example.com',
    displayName: '',
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  })
  batch.set(doc(db, `restaurants/${uid}`), {
    id: uid,
    name: 'Stara restauracja',
    ownerAuthUid: uid,
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  })
  batch.set(
    doc(db, `restaurants/${uid}/members/${uid}`),
    memberData({ uid, restaurantId: uid, role: 'owner' })
  )
  await assertSucceeds(batch.commit())
})

test('marker właściciela nie pozwala utworzyć samej restauracji bez konta i członkostwa', async () => {
  const uid = 'incomplete-owner'
  await seed([[`users/${uid}/app/state`, { initialized: true }]])
  const db = context({
    uid,
    email: 'incomplete@example.com'
  }).firestore()

  await assertFails(setDoc(doc(db, `restaurants/${uid}`), {
    id: uid,
    name: 'Niepełna restauracja',
    ownerAuthUid: uid,
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  }))
})

test('nowe konto bez app/state nie wykonuje bootstrapu właściciela', async () => {
  const uid = 'new-account'
  const db = context({ uid, email: 'new@example.com' }).firestore()
  await assertFails(setDoc(doc(db, `restaurants/${uid}`), {
    id: uid,
    name: 'Nieuprawniona restauracja',
    ownerAuthUid: uid,
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  }))
})

test('konto nie wykonuje bootstrapu cudzej restauracji', async () => {
  await seed([['users/account-1/app/state', { initialized: true }]])
  const db = context({
    uid: 'account-1',
    email: 'one@example.com'
  }).firestore()
  await assertFails(setDoc(doc(db, 'restaurants/restaurant-other'), {
    id: 'restaurant-other',
    name: 'Cudza restauracja',
    ownerAuthUid: 'account-1',
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  }))
})

test('manager grafiku odczytuje grupy do filtrowania eksportu, ale ich nie zmienia', async () => {
  await seedEmployeeAccess({
    uid: 'schedule-manager',
    employeeId: 'schedule-manager-employee',
    profileId: 'schedule-manager-profile',
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  await seed([[
    'users/restaurant-a/employeeGroups/kitchen',
    { id: 'kitchen', name: 'Kuchnia', active: true }
  ]])
  const db = context({
    uid: 'schedule-manager',
    email: 'schedule-manager@example.com'
  }).firestore()

  await assertSucceeds(getDocs(collection(
    db,
    'users/restaurant-a/employeeGroups'
  )))
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/employeeGroups/floor'
  ), {
    id: 'floor',
    name: 'Sala',
    active: true
  }))
})

test('bootstrap nie nadpisuje istniejącego właściciela', async () => {
  await seed([
    ['users/account-1/app/state', { initialized: true }],
    ['restaurants/account-1', {
      id: 'account-1',
      name: 'Istniejąca',
      ownerAuthUid: 'other-owner',
      status: 'active'
    }]
  ])
  const db = context({
    uid: 'account-1',
    email: 'one@example.com'
  }).firestore()
  await assertFails(updateDoc(doc(db, 'restaurants/account-1'), {
    ownerAuthUid: 'account-1'
  }))
})

test('publiczne zaproszenie ujawnia tylko bezpieczny podgląd, a prywatne wymaga zgodnego konta', async () => {
  await seed(identityInvitationDocuments())
  const publicRef = doc(
    testEnv.unauthenticatedContext().firestore(),
    `activationInvitations/${'a'.repeat(64)}`
  )
  const publicSnapshot = await assertSucceeds(getDoc(publicRef))
  assert.equal(publicSnapshot.data().maskedEmail, 'e***@example.com')
  assert.equal('emailNormalized' in publicSnapshot.data(), false)
  await assertFails(getDoc(doc(
    testEnv.unauthenticatedContext().firestore(),
    `identityInvitations/${'a'.repeat(64)}`
  )))
  await assertFails(getDoc(doc(
    context({ uid: 'wrong', email: 'wrong@example.com' }).firestore(),
    `identityInvitations/${'a'.repeat(64)}`
  )))
})

test('właściciel atomowo tworzy prywatne, publiczne i indeksowane zaproszenie', async () => {
  await seedOwner()
  await seed([
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1',
      email: 'employee@example.com'
    }],
    ['users/restaurant-a/permissionProfiles/profile-1', { uprawnienia: {} }]
  ])
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  await assertSucceeds(writeIdentityInvitation({ db }))
})

test('właściciel tworzy pierwsze zaproszenie bez authUid mimo niewielkiego wyprzedzenia zegara klienta', async () => {
  await seedOwner()
  await seed([
    ['users/restaurant-a/employees/employee-new', {
      aktywny: true,
      permissionProfileId: 'profile-new',
      email: 'new@example.com'
    }],
    ['users/restaurant-a/permissionProfiles/profile-new', { uprawnienia: {} }]
  ])
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const createdAt = Timestamp.fromMillis(Date.now() + (2 * 60 * 1000))

  await assertSucceeds(replaceIdentityInvitation({
    db,
    options: {
      employeeId: 'employee-new',
      profileId: 'profile-new',
      email: 'new@example.com',
      targetAuthUid: null,
      createdAt
    }
  }))
})

test('manager zespołu tworzy pierwsze zaproszenie bez authUid', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([['users/restaurant-a/employees/employee-new', {
    aktywny: true,
    permissionProfileId: 'manager-profile',
    email: 'new@example.com'
  }]])
  const db = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  await assertSucceeds(replaceIdentityInvitation({
    db,
    options: {
      employeeId: 'employee-new',
      profileId: 'manager-profile',
      email: 'new@example.com',
      targetAuthUid: null,
      createdByAuthUid: 'manager-auth'
    }
  }))
})

test('właściciel tworzy zaproszenie urządzenia po odłączeniu wszystkich sesji pracownika', async () => {
  await seedOwner()
  await seedEmployeeAccess()
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const memberRef = doc(db, 'restaurants/restaurant-a/members/employee-auth')
  const sessionRef = doc(
    db,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )
  const membershipBefore = (await getDoc(memberRef)).data()

  await assertSucceeds(updateDoc(sessionRef, {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'owner-auth'
  }))
  await assertSucceeds(writeIdentityInvitation({
    db,
    options: {
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))

  const membershipAfter = (await getDoc(memberRef)).data()
  assert.deepEqual(membershipAfter, membershipBefore)
  assert.equal(membershipAfter.status, 'active')
  assert.equal(membershipAfter.authUid, 'employee-auth')
})

test('manager zespołu tworzy zaproszenie urządzenia dla aktywnego członka bez aktywnej sesji', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seedEmployeeAccess()
  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()
  const targetMemberRef = doc(
    managerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const membershipBefore = (await getDoc(targetMemberRef)).data()

  await assertSucceeds(updateDoc(doc(
    managerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ), {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'manager-auth'
  }))
  await assertSucceeds(writeIdentityInvitation({
    db: managerDb,
    options: {
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth',
      createdByAuthUid: 'manager-auth'
    }
  }))

  assert.deepEqual((await getDoc(targetMemberRef)).data(), membershipBefore)
})

test('zwykły pracownik nie tworzy zaproszenia urządzenia dla innego członka', async () => {
  await seedEmployeeAccess()
  await seedEmployeeAccess({
    uid: 'target-auth',
    employeeId: 'target-employee',
    profileId: 'target-profile'
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(writeIdentityInvitation({
    db,
    options: {
      purpose: 'DEVICE_ENROLLMENT',
      employeeId: 'target-employee',
      profileId: 'target-profile',
      targetAuthUid: 'target-auth',
      createdByAuthUid: 'employee-auth'
    }
  }))
})

test('zaproszenie urządzenia odrzuca niezgodne lub nieaktywne członkostwo celu', async () => {
  await seedOwner()
  await seedEmployeeAccess()
  await seed([['users/restaurant-a/employees/employee-other', {
    aktywny: true,
    permissionProfileId: 'profile-1'
  }]])
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()

  await assertFails(writeIdentityInvitation({
    db: ownerDb,
    options: {
      employeeId: 'employee-other',
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      'restaurants/restaurant-a/members/employee-auth'
    ), { status: 'blocked' })
  })
  await assertFails(writeIdentityInvitation({
    db: ownerDb,
    options: {
      tokenHash: 'b'.repeat(64),
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))
})

test('nowe zaproszenie urządzenia zastępuje poprzedni token po odłączeniu sesji', async () => {
  const oldTokenHash = 'a'.repeat(64)
  const newTokenHash = 'b'.repeat(64)
  await seedOwner()
  await seedEmployeeAccess()
  await seed(identityInvitationDocuments({
    tokenHash: oldTokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }))
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  await assertSucceeds(updateDoc(doc(
    db,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ), {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'owner-auth'
  }))

  const batch = writeBatch(db)
  batch.delete(doc(db, `identityInvitations/${oldTokenHash}`))
  batch.delete(doc(db, `activationInvitations/${oldTokenHash}`))
  identityInvitationDocuments({
    tokenHash: newTokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }).forEach(([path, data]) => batch.set(doc(db, path), data))
  await assertSucceeds(batch.commit())
})

test('czyszczenie starego slotu kończy się przed utworzeniem nowego zaproszenia urządzenia', async () => {
  const oldTokenHash = 'a'.repeat(64)
  const newTokenHash = 'b'.repeat(64)
  await seedOwner()
  await seedEmployeeAccess()
  await seed(identityInvitationDocuments({
    tokenHash: oldTokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth',
    expiresAt: past()
  }))
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  await assertSucceeds(updateDoc(doc(
    db,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ), {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'owner-auth'
  }))

  const cleanup = await cleanupExpiredInvitations({
    db,
    restaurantId: 'restaurant-a'
  })
  assert.equal(cleanup.completed, true)
  assert.equal(cleanup.deletedCount, 1)
  await assertSucceeds(writeIdentityInvitation({
    db,
    options: {
      tokenHash: newTokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))
})

test('reguły nie pozwalają przesunąć siedmiodniowej ważności zaproszenia w przyszłość', async () => {
  await seedOwner()
  await seed([
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1',
      email: 'employee@example.com'
    }],
    ['users/restaurant-a/permissionProfiles/profile-1', { uprawnienia: {} }]
  ])
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const futureCreatedAt = Timestamp.fromMillis(
    Date.now() + (24 * 60 * 60 * 1000)
  )
  await assertFails(writeIdentityInvitation({
    db,
    options: { createdAt: futureCreatedAt }
  }))
})

test('nowe zaproszenie tego samego celu atomowo unieważnia poprzedni token', async () => {
  await seedOwner()
  await seed([
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }],
    ['users/restaurant-a/permissionProfiles/profile-1', { uprawnienia: {} }],
    ...identityInvitationDocuments({ tokenHash: 'a'.repeat(64) })
  ])
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const batch = writeBatch(db)
  batch.delete(doc(db, `identityInvitations/${'a'.repeat(64)}`))
  batch.delete(doc(db, `activationInvitations/${'a'.repeat(64)}`))
  identityInvitationDocuments({ tokenHash: 'b'.repeat(64) })
    .forEach(([path, data]) => batch.set(doc(db, path), data))
  await assertSucceeds(batch.commit())
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(adminDb, `identityInvitations/${'a'.repeat(64)}`))).exists(), false)
    assert.equal((await getDoc(doc(adminDb, `identityInvitations/${'b'.repeat(64)}`))).exists(), true)
  })
})

test('nowe zaproszenie pracownika zastępuje poprzednie także przy zmianie rodzaju technicznego', async () => {
  const oldTokenHash = 'a'.repeat(64)
  const newTokenHash = 'b'.repeat(64)
  await seedOwner()
  await seedEmployeeAccess()
  await seed(identityInvitationDocuments({
    tokenHash: oldTokenHash,
    purpose: 'ACCOUNT_ACTIVATION'
  }))
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()

  await assertSucceeds(replaceIdentityInvitation({
    db,
    options: {
      tokenHash: newTokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${oldTokenHash}`
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      `activationInvitations/${oldTokenHash}`
    ))).exists(), false)
    const slot = await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
    ))
    assert.equal(slot.data().tokenHash, newTokenHash)
    assert.equal(slot.data().purpose, 'DEVICE_ENROLLMENT')
  })
})

test('dwa równoczesne zaproszenia kończą się jednym spójnym tokenem i slotem', async () => {
  const firstTokenHash = 'a'.repeat(64)
  const secondTokenHash = 'b'.repeat(64)
  await seedOwner()
  await seed([
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1',
      email: 'employee@example.com'
    }],
    ['users/restaurant-a/permissionProfiles/profile-1', { uprawnienia: {} }]
  ])
  const db = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()

  await Promise.all([
    replaceIdentityInvitation({
      db,
      options: { tokenHash: firstTokenHash }
    }),
    replaceIdentityInvitation({
      db,
      options: { tokenHash: secondTokenHash }
    })
  ])

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    const slot = await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
    ))
    const winningToken = slot.data().tokenHash
    const losingToken = winningToken === firstTokenHash
      ? secondTokenHash
      : firstTokenHash
    assert.equal([firstTokenHash, secondTokenHash].includes(winningToken), true)
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${winningToken}`
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      `activationInvitations/${winningToken}`
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${losingToken}`
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      `activationInvitations/${losingToken}`
    ))).exists(), false)
  })
})

test('manager zespołu tworzy zaproszenie, a zwykły pracownik nie', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }],
    ['users/restaurant-a/permissionProfiles/profile-1', {
      nazwa: 'Profil bez dodatkowych uprawnień',
      uprawnienia: {}
    }]
  ])
  const managerDb = context({ uid: 'manager-auth', email: 'manager@example.com' }).firestore()
  await assertSucceeds(writeIdentityInvitation({
    db: managerDb,
    options: { createdByAuthUid: 'manager-auth' }
  }))

  await testEnv.clearFirestore()
  await seedEmployeeAccess()
  await seed([['users/restaurant-a/employees/invited', {
    aktywny: true,
    permissionProfileId: 'profile-1'
  }]])
  const employeeDb = context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore()
  await assertFails(getDocs(collection(
    employeeDb,
    'restaurants/restaurant-a/members/employee-auth/deviceSessions'
  )))
  await assertFails(writeIdentityInvitation({
    db: employeeDb,
    options: {
      tokenHash: 'b'.repeat(64),
      employeeId: 'invited',
      createdByAuthUid: 'employee-auth'
    }
  }))
})

test('pierwsza aktywacja atomowo tworzy członkostwo i zatwierdza tylko bieżącą sesję', async () => {
  await seed([
    ...identityInvitationDocuments(),
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }]
  ])
  const db = context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore()
  await assertSucceeds(acceptIdentityInvitation({ db }))
  await assertSucceeds(getDoc(doc(db, 'restaurants/restaurant-a')))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(adminDb, `identityInvitations/${'a'.repeat(64)}`))).exists(), false)
    assert.equal((await getDoc(doc(adminDb, `activationInvitations/${'a'.repeat(64)}`))).exists(), false)
  })
})

test('akceptacja odrzuca niezweryfikowany i niezgodny e-mail oraz zachowuje token', async () => {
  await seed([
    ...identityInvitationDocuments(),
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }]
  ])
  await assertFails(acceptIdentityInvitation({
    db: context({
      uid: 'employee-auth', email: 'employee@example.com', verified: false
    }).firestore()
  }))
  await assertFails(acceptIdentityInvitation({
    db: context({ uid: 'employee-auth', email: 'wrong@example.com' }).firestore()
  }))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    assert.equal((await getDoc(doc(
      adminContext.firestore(),
      `identityInvitations/${'a'.repeat(64)}`
    ))).exists(), true)
  })
})

test('zaproszenie jest jednorazowe i nie działa bez atomowego usunięcia artefaktów', async () => {
  await seed([
    ...identityInvitationDocuments(),
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }]
  ])
  const db = context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore()
  await assertFails(acceptIdentityInvitation({ db, deleteArtifacts: false }))
  await assertSucceeds(acceptIdentityInvitation({ db }))
  await assertFails(acceptIdentityInvitation({ db }))
})

test('wygasłe i anulowane zaproszenie nie tworzy konta ani urządzenia', async () => {
  await seed([
    ...identityInvitationDocuments({
      tokenHash: 'f'.repeat(64),
      expiresAt: past()
    }),
    ...identityInvitationDocuments({
      tokenHash: 'g'.repeat(64),
      employeeId: 'employee-2',
      status: 'cancelled'
    }),
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }],
    ['users/restaurant-a/employees/employee-2', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }]
  ])
  const db = context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore()
  await assertFails(acceptIdentityInvitation({ db, tokenHash: 'f'.repeat(64) }))
  await assertFails(acceptIdentityInvitation({
    db,
    tokenHash: 'g'.repeat(64),
    employeeId: 'employee-2'
  }))
})

test('zaproszenie urządzenia działa tylko dla istniejącego właściwego authUid', async () => {
  const newAuthTime = AUTH_TIME + 100
  await seedEmployeeAccess()
  await seed(identityInvitationDocuments({
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }))
  await assertFails(acceptIdentityInvitation({
    db: context({
      uid: 'other-auth', email: 'employee@example.com', authTime: newAuthTime
    }).firestore(),
    uid: 'other-auth',
    purpose: 'DEVICE_ENROLLMENT',
    authTime: newAuthTime
  }))
  const db = context({
    uid: 'employee-auth', email: 'employee@example.com', authTime: newAuthTime
  }).firestore()
  await assertSucceeds(acceptIdentityInvitation({
    db,
    purpose: 'DEVICE_ENROLLMENT',
    authTime: newAuthTime
  }))
})

test('istniejące konto z innej restauracji przyjmuje pierwsze zaproszenie do kolejnej', async () => {
  await seedEmployeeAccess({
    restaurantId: 'restaurant-b',
    uid: 'employee-auth',
    employeeId: 'employee-b',
    profileId: 'profile-b'
  })
  await seed([
    ...identityInvitationDocuments(),
    ['restaurants/restaurant-a', {
      id: 'restaurant-a',
      name: 'restaurant-a',
      ownerAuthUid: 'owner-auth',
      status: 'active'
    }],
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }],
    ['users/restaurant-a/permissionProfiles/profile-1', { uprawnienia: {} }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertSucceeds(acceptIdentityInvitation({ db }))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/members/employee-auth'
    ))).data().status, 'active')
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-b/members/employee-auth'
    ))).data().status, 'active')
  })
})

test('blokada odłącza sesje i zaproszenie, a przywrócenie tworzy wyłącznie nową sesję', async () => {
  const oldTokenHash = 'a'.repeat(64)
  const newTokenHash = 'b'.repeat(64)
  const newAuthTime = AUTH_TIME + 200
  await seedOwner()
  await seedEmployeeAccess()
  await seedEmployeeAccess({
    restaurantId: 'restaurant-b',
    uid: 'employee-auth',
    employeeId: 'employee-b',
    profileId: 'profile-b'
  })
  await seed(identityInvitationDocuments({
    tokenHash: oldTokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }))
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const memberRef = doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const oldSessionRef = doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )
  const blockBatch = writeBatch(ownerDb)
  blockBatch.update(memberRef, { status: 'blocked' })
  blockBatch.update(oldSessionRef, {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'owner-auth'
  })
  blockBatch.delete(doc(ownerDb, `identityInvitations/${oldTokenHash}`))
  blockBatch.delete(doc(ownerDb, `activationInvitations/${oldTokenHash}`))
  blockBatch.delete(doc(
    ownerDb,
    'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
  ))

  await assertSucceeds(blockBatch.commit())
  assert.equal((await getDoc(memberRef)).data().status, 'blocked')
  assert.equal((await getDoc(oldSessionRef)).data().status, 'disconnected')
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-b/members/employee-auth'
    ))).data().status, 'active')
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${oldTokenHash}`
    ))).exists(), false)
  })

  await assertSucceeds(replaceIdentityInvitation({
    db: ownerDb,
    restoreMembershipAuthUid: 'employee-auth',
    options: {
      tokenHash: newTokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))
  assert.equal((await getDoc(memberRef)).data().status, 'active')
  assert.equal((await getDoc(oldSessionRef)).data().status, 'disconnected')

  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com',
    authTime: newAuthTime
  }).firestore()
  await assertSucceeds(acceptIdentityInvitation({
    db: employeeDb,
    tokenHash: newTokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    authTime: newAuthTime
  }))
  const newSession = await getDoc(doc(
    employeeDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${newAuthTime}`
  ))
  assert.equal(newSession.data().status, 'active')
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const oldSession = await getDoc(doc(
      adminContext.firestore(),
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))
    assert.equal(oldSession.data().status, 'disconnected')
  })
})

test('zapomniany PIN wymaga nowego zaproszenia, a ta sama instalacja ustawia nowy PIN bez zmiany konta', async () => {
  const newTokenHash = '6'.repeat(64)
  const oldDeviceId = 'device-restaurant-a-employee-auth'
  const newDeviceId = `device-employee-auth-${AUTH_TIME}`
  const stored = new Map()
  const storage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: key => stored.delete(key)
  }

  await seedOwner()
  await seedEmployeeAccess()
  await seed([['users/restaurant-a/app/state', { suppliers: [] }]])

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const employeeRef = doc(
    employeeDb,
    'users/restaurant-a/employees/employee-1'
  )
  const employeeBefore = (await getDoc(employeeRef)).data()

  await setLocalPin({
    authUid: 'employee-auth',
    deviceId: oldDeviceId,
    pin: '0302',
    storage,
    cryptoImpl: globalThis.crypto,
    iterations: 1
  })
  await assertSucceeds(getDoc(doc(employeeDb, 'users/restaurant-a/app/state')))

  await assertSucceeds(deleteDoc(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )))
  await assertFails(getDoc(doc(employeeDb, 'users/restaurant-a/app/state')))

  await assertSucceeds(replaceIdentityInvitation({
    db: ownerDb,
    options: {
      tokenHash: newTokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))
  await assertSucceeds(acceptIdentityInvitation({
    db: employeeDb,
    tokenHash: newTokenHash,
    purpose: 'DEVICE_ENROLLMENT'
  }))
  await assertSucceeds(getDoc(doc(employeeDb, 'users/restaurant-a/app/state')))

  await setLocalPin({
    authUid: 'employee-auth',
    deviceId: newDeviceId,
    pin: '2304',
    storage,
    cryptoImpl: globalThis.crypto,
    iterations: 1
  })
  assert.equal((await verifyLocalPin({
    authUid: 'employee-auth',
    deviceId: newDeviceId,
    pin: '0302',
    storage,
    cryptoImpl: globalThis.crypto
  })).ok, false)
  assert.equal((await verifyLocalPin({
    authUid: 'employee-auth',
    deviceId: newDeviceId,
    pin: '2304',
    storage,
    cryptoImpl: globalThis.crypto
  })).ok, true)

  assert.deepEqual((await getDoc(employeeRef)).data(), employeeBefore)
  assert.equal((await getDoc(doc(
    employeeDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ))).data().deviceId, newDeviceId)
})

test('przywrócenie dostępu reaktywuje atomowo tylko bieżącą odłączoną sesję z tym samym auth_time', async () => {
  const tokenHash = 'c'.repeat(64)
  const otherAuthTime = AUTH_TIME + 100
  await seedOwner()
  await seedEmployeeAccess()
  await seed([[
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${otherAuthTime}`,
    deviceSessionData({ authTime: otherAuthTime })
  ]])

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const memberRef = doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const currentSessionRef = doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )
  const otherSessionRef = doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${otherAuthTime}`
  )
  const originalSession = (await getDoc(currentSessionRef)).data()
  const blockBatch = writeBatch(ownerDb)
  blockBatch.update(memberRef, { status: 'blocked' })
  for (const sessionRef of [currentSessionRef, otherSessionRef]) {
    blockBatch.update(sessionRef, {
      status: 'disconnected',
      disconnectedAt: now(),
      disconnectedByAuthUid: 'owner-auth'
    })
  }
  await assertSucceeds(blockBatch.commit())

  await assertSucceeds(replaceIdentityInvitation({
    db: ownerDb,
    restoreMembershipAuthUid: 'employee-auth',
    options: {
      tokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))
  assert.equal((await getDoc(memberRef)).data().status, 'active')
  assert.equal((await getDoc(currentSessionRef)).data().status, 'disconnected')

  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com',
    authTime: AUTH_TIME
  }).firestore()
  await assertSucceeds(reactivateIdentityInvitation({
    db: employeeDb,
    tokenHash
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    const currentSession = (await getDoc(doc(
      adminDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))).data()
    const otherSession = (await getDoc(doc(
      adminDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${otherAuthTime}`
    ))).data()

    assert.equal(currentSession.status, 'active')
    assert.equal(currentSession.authTime, AUTH_TIME)
    assert.equal(currentSession.deviceId, originalSession.deviceId)
    assert.equal(currentSession.addedAt.toMillis(), originalSession.addedAt.toMillis())
    assert.equal(currentSession.deviceName, 'Telefon ponownie zatwierdzony')
    assert.equal(currentSession.invitationId, tokenHash)
    assert.equal(currentSession.disconnectedAt, null)
    assert.equal(currentSession.disconnectedByAuthUid, null)
    assert.equal(otherSession.status, 'disconnected')
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${tokenHash}`
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      `activationInvitations/${tokenHash}`
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
    ))).exists(), false)
  })

  await assertFails(reactivateIdentityInvitation({
    db: employeeDb,
    tokenHash
  }))
  assert.equal((await getDoc(doc(
    employeeDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ))).data().status, 'active')
})

test('odłączonej sesji nie można reaktywować bez ważnego zaproszenia', async () => {
  await seedEmployeeAccess()
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ), {
      status: 'disconnected',
      disconnectedAt: now(),
      disconnectedByAuthUid: 'owner-auth'
    })
  })

  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com',
    authTime: AUTH_TIME
  }).firestore()
  await assertFails(reactivateIdentityInvitation({
    db: employeeDb,
    tokenHash: 'd'.repeat(64)
  }))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const session = await getDoc(doc(
      adminContext.firestore(),
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))
    assert.equal(session.data().status, 'disconnected')
  })
})

test('inne konto nie może reaktywować bieżącej sesji pracownika', async () => {
  const tokenHash = 'e'.repeat(64)
  await seedEmployeeAccess()
  await seed(identityInvitationDocuments({
    tokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ), {
      status: 'disconnected',
      disconnectedAt: now(),
      disconnectedByAuthUid: 'owner-auth'
    })
  })

  const otherDb = context({
    uid: 'other-auth',
    email: 'employee@example.com',
    authTime: AUTH_TIME
  }).firestore()
  await assertFails(reactivateIdentityInvitation({
    db: otherDb,
    tokenHash
  }))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))).data().status, 'disconnected')
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${tokenHash}`
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      `activationInvitations/${tokenHash}`
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
    ))).exists(), true)
  })
})

test('manager z can_manage_employees blokuje i przywraca dostęp pracownika', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seedEmployeeAccess()
  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()
  const memberRef = doc(
    managerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const sessionRef = doc(
    managerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )
  const batch = writeBatch(managerDb)
  batch.update(memberRef, { status: 'blocked' })
  batch.update(sessionRef, {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'manager-auth'
  })
  await assertSucceeds(batch.commit())

  await assertSucceeds(replaceIdentityInvitation({
    db: managerDb,
    restoreMembershipAuthUid: 'employee-auth',
    options: {
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth',
      createdByAuthUid: 'manager-auth'
    }
  }))
  assert.equal((await getDoc(memberRef)).data().status, 'active')
  assert.equal((await getDoc(sessionRef)).data().status, 'disconnected')
})

test('samo hasło bez zaproszenia nie zatwierdza nowej sesji urządzenia', async () => {
  await seedEmployeeAccess()
  const secondAuthTime = AUTH_TIME + 100
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com',
    authTime: secondAuthTime
  }).firestore()
  await assertFails(setDoc(doc(
    db,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`
  ), deviceSessionData({ authTime: secondAuthTime, invitationId: 'missing' })))
  await assertFails(getDoc(doc(db, 'restaurants/restaurant-a')))
})

test('pracownik nie listuje urządzeń, a manager bez uprawnienia ich nie odłącza', async () => {
  await seedEmployeeAccess()
  const employeeDb = context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore()
  await assertFails(getDoc(doc(
    employeeDb,
    `restaurants/restaurant-a/members/other-auth/deviceSessions/${AUTH_TIME}`
  )))

  await seedEmployeeAccess({
    uid: 'limited-manager',
    employeeId: 'limited-employee',
    profileId: 'limited-profile',
    permissions: { can_view_schedule: true }
  })
  const limitedDb = context({
    uid: 'limited-manager', email: 'limited@example.com'
  }).firestore()
  await assertFails(updateDoc(doc(
    limitedDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ), {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'limited-manager'
  }))
})

test('odłączenie wszystkich sesji dotyczy tylko wskazanej restauracji', async () => {
  const secondAuthTime = AUTH_TIME + 100
  await seedEmployeeAccess()
  await seedEmployeeAccess({ restaurantId: 'restaurant-b' })
  await seedOwner()
  await seed([[
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`,
    deviceSessionData({ authTime: secondAuthTime })
  ]])
  const managerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const batch = writeBatch(managerDb)
  for (const authTime of [AUTH_TIME, secondAuthTime]) {
    batch.update(doc(
      managerDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${authTime}`
    ), {
      status: 'disconnected',
      disconnectedAt: now(),
      disconnectedByAuthUid: 'owner-auth'
    })
  }
  await assertSucceeds(batch.commit())
  await assertFails(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-a'
  )))
  await assertSucceeds(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-b'
  )))
})

test('odłączenie jednej sesji blokuje ją, ale druga sesja i druga restauracja pozostają aktywne', async () => {
  const secondAuthTime = AUTH_TIME + 100
  await seedEmployeeAccess()
  await seedEmployeeAccess({ restaurantId: 'restaurant-b' })
  await seed([[
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`,
    deviceSessionData({ authTime: secondAuthTime })
  ]])
  const managerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  await seedOwner()
  await assertSucceeds(updateDoc(doc(
    managerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ), {
    status: 'disconnected',
    disconnectedAt: now(),
    disconnectedByAuthUid: 'owner-auth'
  }))
  await assertFails(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-a'
  )))
  await assertSucceeds(getDoc(doc(
    context({
      uid: 'employee-auth', email: 'employee@example.com', authTime: secondAuthTime
    }).firestore(),
    'restaurants/restaurant-a'
  )))
  await assertSucceeds(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-b'
  )))
})

// Testy starego modelu zastąpiono aktywnymi testami tokenów jednorazowych.
test('stare kody parowania są całkowicie zablokowane przez reguły', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([
    ['pairing_codes/code-a', {
      companyUid: 'restaurant-a',
      expiresAt: past()
    }],
    ['pairing_codes/code-b', {
      companyUid: 'restaurant-b',
      expiresAt: past()
    }]
  ])
  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  await assertFails(getDoc(doc(managerDb, 'pairing_codes/code-a')))
  await assertFails(setDoc(doc(managerDb, 'pairing_codes/code-new'), {
    companyUid: 'restaurant-a',
    expiresAt: future()
  }))
  await assertFails(updateDoc(doc(managerDb, 'pairing_codes/code-a'), {
    expiresAt: future()
  }))
  await assertFails(deleteDoc(doc(managerDb, 'pairing_codes/code-a')))
  await assertFails(deleteDoc(doc(managerDb, 'pairing_codes/code-b')))
  await assertFails(getDoc(doc(
    testEnv.unauthenticatedContext().firestore(),
    'pairing_codes/code-b'
  )))
})

test('stare pola PIN nie mogą być tworzone ani zmieniane, ale nie blokują zwykłej edycji i usunięcia', async () => {
  await seedOwner()
  await seed([['users/restaurant-a/employees/legacy-employee', {
    id: 'legacy-employee',
    imie: 'Stary',
    nazwisko: 'Rekord',
    telefon: '',
    aktywny: true,
    permissionProfileId: null,
    pin: '1234'
  }]])
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const legacyRef = doc(
    ownerDb,
    'users/restaurant-a/employees/legacy-employee'
  )

  await assertSucceeds(updateDoc(legacyRef, { telefon: 'zmiana-dozwolona' }))
  await assertFails(updateDoc(legacyRef, { pin: '9999' }))
  await assertFails(updateDoc(legacyRef, { pinHash: 'nowe-pole' }))
  await assertSucceeds(updateDoc(legacyRef, {
    pin: deleteField(),
    telefon: 'po-oczyszczeniu'
  }))

  const employee = {
    id: 'new-employee',
    imie: 'Nowy',
    nazwisko: 'Pracownik',
    aktywny: true,
    archived: false,
    deletionPending: false,
    permissionProfileId: null,
    schedulePositionIds: [],
    scheduleCompetencyStars: [],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    updatedAt: now()
  }
  const projection = {
    id: employee.id,
    employeeId: employee.id,
    imie: employee.imie,
    nazwisko: employee.nazwisko,
    aktywny: true,
    archived: false,
    deletionPending: false,
    positionIds: [],
    competencyStars: [],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    schemaVersion: 1,
    updatedAt: employee.updatedAt
  }
  const createPair = extraEmployeeData => {
    const batch = writeBatch(ownerDb)
    batch.set(doc(
      ownerDb,
      `users/restaurant-a/employees/${extraEmployeeData.id}`
    ), extraEmployeeData)
    batch.set(doc(
      ownerDb,
      `users/restaurant-a/scheduleEmployees/${extraEmployeeData.id}`
    ), { ...projection, id: extraEmployeeData.id, employeeId: extraEmployeeData.id })
    return batch.commit()
  }

  await assertSucceeds(createPair(employee))
  await assertFails(createPair({
    ...employee,
    id: 'new-employee-with-pin',
    pin: '1234'
  }))
})

test('sprzątanie usuwa wygasłe zaproszenie wraz z publicznym dokumentem i slotem', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([
    ...identityInvitationDocuments({
      tokenHash: 'c'.repeat(64),
      expiresAt: past(),
      createdByAuthUid: 'manager-auth'
    }),
    ...identityInvitationDocuments({
      tokenHash: 'd'.repeat(64),
      employeeId: 'employee-2',
      createdByAuthUid: 'manager-auth'
    })
  ])
  const db = context({ uid: 'manager-auth', email: 'manager@example.com' }).firestore()
  const result = await cleanupExpiredInvitations({ db, restaurantId: 'restaurant-a' })
  assert.equal(result.completed, true)
  assert.equal(result.deletedCount, 1)
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(adminDb, `identityInvitations/${'c'.repeat(64)}`))).exists(), false)
    assert.equal((await getDoc(doc(adminDb, `activationInvitations/${'c'.repeat(64)}`))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
    ))).exists(), false)
    assert.equal((await getDoc(doc(adminDb, `identityInvitations/${'d'.repeat(64)}`))).exists(), true)
  })
})

test('sprzątanie wielu zaproszeń kończy bezpieczne pojedyncze partie', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([
    ...identityInvitationDocuments({
      tokenHash: 'e'.repeat(64),
      employeeId: 'employee-2',
      expiresAt: past(),
      createdByAuthUid: 'manager-auth'
    }),
    ...identityInvitationDocuments({
      tokenHash: 'f'.repeat(64),
      employeeId: 'employee-3',
      expiresAt: past(),
      createdByAuthUid: 'manager-auth'
    })
  ])
  const db = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  const result = await cleanupExpiredInvitations({
    db,
    restaurantId: 'restaurant-a'
  })

  assert.equal(result.completed, true)
  assert.equal(result.deletedCount, 2)
  assert.equal(result.batchCount, 2)
})

test('sprzątanie usuwa odłączone sesje dopiero po 90 dniach', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seedEmployeeAccess({ uid: 'worker-auth' })
  const oldDate = Timestamp.fromMillis(Date.now() - (100 * 24 * 60 * 60 * 1000))
  await seed([
    ['restaurants/restaurant-a/members/worker-auth/deviceSessions/old-session', {
      ...deviceSessionData({ uid: 'worker-auth' }),
      status: 'disconnected',
      disconnectedAt: oldDate,
      disconnectedByAuthUid: 'manager-auth'
    }],
    ['restaurants/restaurant-a/members/worker-auth/deviceSessions/recent-session', {
      ...deviceSessionData({ uid: 'worker-auth', authTime: AUTH_TIME + 1 }),
      status: 'disconnected',
      disconnectedAt: now(),
      disconnectedByAuthUid: 'manager-auth'
    }]
  ])
  const db = context({ uid: 'manager-auth', email: 'manager@example.com' }).firestore()
  const result = await cleanupDisconnectedDeviceSessions({
    db,
    restaurantId: 'restaurant-a'
  })
  assert.equal(result.completed, true)
  assert.equal(result.deletedCount, 1)
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/members/worker-auth/deviceSessions/old-session'
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/members/worker-auth/deviceSessions/recent-session'
    ))).exists(), true)
  })
})

test('jedno konto zachowuje niezależne członkostwa w dwóch restauracjach', async () => {
  await seedEmployeeAccess({ restaurantId: 'restaurant-a' })
  await seedEmployeeAccess({
    restaurantId: 'restaurant-b',
    employeeId: 'employee-8',
    profileId: 'profile-8'
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const memberA = await assertSucceeds(getDoc(doc(
    db,
    'restaurants/restaurant-a/members/employee-auth'
  )))
  const memberB = await assertSucceeds(getDoc(doc(
    db,
    'restaurants/restaurant-b/members/employee-auth'
  )))
  assert.equal(memberA.data().employeeId, 'employee-1')
  assert.equal(memberB.data().employeeId, 'employee-8')
  assert.equal(memberB.data().permissionProfileId, 'profile-8')
})

test('konto bez członkostwa nie odczytuje restauracji', async () => {
  await seed([['restaurants/restaurant-a', { id: 'restaurant-a' }]])
  const db = context({ uid: 'outsider', email: 'out@example.com' }).firestore()
  await assertFails(getDoc(doc(db, 'restaurants/restaurant-a')))
})

test('zablokowanie restauracji A nie blokuje aktywnej restauracji B', async () => {
  await seedEmployeeAccess({ restaurantId: 'restaurant-a', status: 'blocked' })
  await seedEmployeeAccess({ restaurantId: 'restaurant-b' })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(getDoc(doc(db, 'restaurants/restaurant-a')))
  await assertSucceeds(getDoc(doc(db, 'restaurants/restaurant-b')))
})

test('zwykły pracownik nie zmienia statusu ani profilu członkostwa', async () => {
  await seedEmployeeAccess()
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const memberRef = doc(
    db,
    'restaurants/restaurant-a/members/employee-auth'
  )
  await assertFails(updateDoc(memberRef, { status: 'blocked' }))
  await assertFails(updateDoc(memberRef, {
    permissionProfileId: 'profile-admin'
  }))
})

test('can_view_schedule czyta publiczny grafik i własną dyspozycyjność', async () => {
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([
    ['users/restaurant-a/grafiki_opublikowane/schedule-1', publicHeader()],
    ['users/restaurant-a/grafik_dyspozycyjnosc/availability-1', {
      employeeId: 'employee-1'
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertSucceeds(getDoc(doc(
    db,
    'users/restaurant-a/grafiki_opublikowane/schedule-1'
  )))
  await assertSucceeds(getDoc(doc(
    db,
    'users/restaurant-a/grafik_dyspozycyjnosc/availability-1'
  )))
})

test('pracownik czyta pełną publiczną obsadę dnia, ale tylko własną dyspozycję', async () => {
  const dateKey = '2026-09-05'
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([
    [`users/restaurant-a/grafik_opublikowane_dni/${dateKey}`, {
      id: dateKey,
      date: dateKey,
      scheduleId: 'schedule-1',
      publishedRevision: 1,
      employeeIds: ['employee-1', 'employee-2'],
      shifts: [{
        id: 'shift-1',
        shiftGroupId: 'group-1',
        employeeId: 'employee-1',
        employeeNameSnapshot: 'Jan Testowy',
        positionId: 'position-1',
        positionNameSnapshot: 'Kucharz',
        from: '09:00',
        to: '16:00',
        shiftType: 'REGULAR'
      }, {
        id: 'shift-2',
        shiftGroupId: 'group-1',
        employeeId: 'employee-2',
        employeeNameSnapshot: 'Anna Testowa',
        positionId: 'position-1',
        positionNameSnapshot: 'Kucharz',
        from: '16:00',
        to: '22:00',
        shiftType: 'REGULAR'
      }],
      schemaVersion: 1,
      publishedAt: now(),
      updatedAt: now()
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-1_${dateKey}`, {
      employeeId: 'employee-1',
      date: dateKey,
      type: 'full'
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-2_${dateKey}`, {
      employeeId: 'employee-2',
      date: dateKey,
      type: 'unavailable'
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  const publicDay = await assertSucceeds(getDoc(doc(
    db,
    `users/restaurant-a/grafik_opublikowane_dni/${dateKey}`
  )))
  assert.equal(publicDay.data().shifts.length, 2)

  const ownAvailability = await assertSucceeds(getDocs(query(
    collection(db, 'users/restaurant-a/grafik_dyspozycyjnosc'),
    where('employeeId', '==', 'employee-1'),
    where('date', '==', dateKey)
  )))
  assert.equal(ownAvailability.size, 1)
  await assertFails(getDoc(doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-2_${dateKey}`
  )))
})

test('manager grafiku może odczytać dyspozycję wybranego pracownika', async () => {
  const dateKey = '2026-09-05'
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  await seed([[
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-2_${dateKey}`,
    {
      employeeId: 'employee-2',
      date: dateKey,
      type: 'preferred_off'
    }
  ]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  const selectedAvailability = await assertSucceeds(getDocs(query(
    collection(db, 'users/restaurant-a/grafik_dyspozycyjnosc'),
    where('employeeId', '==', 'employee-2'),
    where('date', '==', dateKey)
  )))
  assert.equal(selectedAvailability.size, 1)

  await assertSucceeds(setDoc(doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-2_2026-09-06`
  ), {
    employeeId: 'employee-2',
    date: '2026-09-06',
    periodId: null,
    type: 'unavailable',
    timeFrom: null,
    timeTo: null,
    note: '',
    effectiveSource: 'manager',
    managerEntry: {
      periodId: null,
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      enteredById: 'employee-1',
      enteredByName: 'Manager',
      enteredAt: now()
    },
    updatedAt: now()
  }))
})

test('manager usuwa zaznaczone wpisy managera bez naruszania wpisu pracownika, a obce konta są odrzucane', async () => {
  const firstDate = '2026-09-07'
  const secondDate = '2026-09-08'
  const emptyDate = '2026-09-09'
  await seedEmployeeAccess({
    uid: 'schedule-manager-auth',
    employeeId: 'schedule-manager',
    profileId: 'schedule-manager-profile',
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  await seedEmployeeAccess({
    uid: 'ordinary-auth',
    employeeId: 'ordinary',
    profileId: 'ordinary-profile',
    permissions: { can_view_schedule: true }
  })
  await seedEmployeeAccess({
    restaurantId: 'restaurant-b',
    uid: 'foreign-manager-auth',
    employeeId: 'foreign-manager',
    profileId: 'foreign-manager-profile',
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })

  const employeeEntry = {
    periodId: 'period-employee',
    type: 'partial',
    timeFrom: '10:00',
    timeTo: '18:00',
    note: 'Wpis pracownika',
    enteredById: 'employee-target',
    enteredByName: 'Pracownik',
    enteredAt: now()
  }
  const managerEntry = {
    periodId: 'period-manager',
    type: 'unavailable',
    timeFrom: null,
    timeTo: null,
    note: '',
    enteredById: 'schedule-manager',
    enteredByName: 'Manager',
    enteredAt: now()
  }
  await seed([
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${firstDate}`, {
      employeeId: 'employee-target',
      date: firstDate,
      periodId: 'period-manager',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      effectiveSource: 'manager',
      employeeEntry,
      managerEntry,
      updatedAt: now()
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${secondDate}`, {
      employeeId: 'employee-target',
      date: secondDate,
      periodId: 'period-manager',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      effectiveSource: 'manager',
      managerEntry,
      updatedAt: now()
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${emptyDate}`, {
      employeeId: 'employee-target',
      date: emptyDate,
      periodId: 'period-employee',
      type: 'preferred_off',
      timeFrom: null,
      timeTo: null,
      note: '',
      effectiveSource: 'employee',
      employeeEntry: {
        ...employeeEntry,
        periodId: 'period-employee',
        type: 'preferred_off',
        timeFrom: null,
        timeTo: null
      },
      updatedAt: now()
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc_wersje/${firstDate}`, {
      date: firstDate,
      version: 1,
      updatedAt: now()
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc_wersje/${secondDate}`, {
      date: secondDate,
      version: 1,
      updatedAt: now()
    }]
  ])

  const managerDb = context({
    uid: 'schedule-manager-auth',
    email: 'manager@example.com'
  }).firestore()
  const firstRef = doc(
    managerDb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${firstDate}`
  )
  const secondRef = doc(
    managerDb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${secondDate}`
  )
  const firstVersionRef = doc(
    managerDb,
    `users/restaurant-a/grafik_dyspozycyjnosc_wersje/${firstDate}`
  )
  const secondVersionRef = doc(
    managerDb,
    `users/restaurant-a/grafik_dyspozycyjnosc_wersje/${secondDate}`
  )

  await assertSucceeds(runTransaction(managerDb, async transaction => {
    const [firstVersion, secondVersion] = await Promise.all([
      transaction.get(firstVersionRef),
      transaction.get(secondVersionRef)
    ])
    transaction.set(firstRef, {
      employeeId: 'employee-target',
      date: firstDate,
      periodId: employeeEntry.periodId,
      type: employeeEntry.type,
      timeFrom: employeeEntry.timeFrom,
      timeTo: employeeEntry.timeTo,
      note: employeeEntry.note,
      effectiveSource: 'employee',
      employeeEntry,
      updatedAt: now()
    })
    transaction.delete(secondRef)
    transaction.set(firstVersionRef, {
      date: firstDate,
      version: firstVersion.data().version + 1,
      updatedAt: now()
    })
    transaction.set(secondVersionRef, {
      date: secondDate,
      version: secondVersion.data().version + 1,
      updatedAt: now()
    })
  }))

  assert.equal((await getDoc(firstRef)).data().effectiveSource, 'employee')
  assert.equal((await getDoc(firstRef)).data().managerEntry, undefined)
  assert.equal((await getDoc(secondRef)).exists(), false)
  assert.equal((await getDoc(doc(
    managerDb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${emptyDate}`
  ))).data().type, 'preferred_off')

  const ordinaryDb = context({
    uid: 'ordinary-auth',
    email: 'ordinary@example.com'
  }).firestore()
  await assertFails(deleteDoc(doc(
    ordinaryDb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${emptyDate}`
  )))

  const foreignDb = context({
    uid: 'foreign-manager-auth',
    email: 'foreign-manager@example.com'
  }).firestore()
  await assertFails(deleteDoc(doc(
    foreignDb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-target_${emptyDate}`
  )))
})

test('pracownik nie omija backendu bezpośrednim zapisem własnej dyspozycji', async () => {
  const dateKey = '2026-09-20'
  const availabilityId = `employee-1_${dateKey}`
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([
    [`users/restaurant-a/dyspozycje_dni/${dateKey}`, {
      date: dateKey,
      availabilityStatus: 'open',
      availabilityClosesAt: future(),
      availabilityDisabled: false,
      sourcePeriodId: 'period-open'
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc_wersje/${dateKey}`, {
      date: dateKey,
      version: 2,
      updatedAt: now()
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const availabilityRef = doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc/${availabilityId}`
  )
  const versionRef = doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc_wersje/${dateKey}`
  )
  const writtenAt = now()

  await assertFails(runTransaction(db, async transaction => {
    const versionSnapshot = await transaction.get(versionRef)
    transaction.set(availabilityRef, {
      employeeId: 'employee-1',
      date: dateKey,
      periodId: 'period-open',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: 'Wizyta',
      effectiveSource: 'employee',
      employeeEntry: {
        periodId: 'period-open',
        type: 'unavailable',
        timeFrom: null,
        timeTo: null,
        note: 'Wizyta',
        enteredById: 'employee-1',
        enteredByName: 'Jan Testowy',
        enteredAt: writtenAt
      },
      updatedAt: writtenAt
    })
    transaction.set(versionRef, {
      date: dateKey,
      version: versionSnapshot.data().version + 1,
      updatedAt: writtenAt
    })
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const saved = await getDoc(doc(
      adminContext.firestore(),
      `users/restaurant-a/grafik_dyspozycyjnosc/${availabilityId}`
    ))
    assert.equal(saved.exists(), false)
  })
  assert.equal((await getDoc(versionRef)).data().version, 2)
})

test('reguły kierują ograniczenie i poprawę dyspozycji pracownika przez backend', async () => {
  const dateKey = '2027-01-04'
  await seedEmployeeAccess({
    uid: 'employee-a-auth',
    employeeId: 'employee-a',
    profileId: 'profile-a',
    permissions: { can_view_schedule: true }
  })
  await seedEmployeeAccess({
    uid: 'employee-b-auth',
    employeeId: 'employee-b',
    profileId: 'profile-b',
    permissions: { can_view_schedule: true }
  })
  await seed([
    [`users/restaurant-a/dyspozycje_dni/${dateKey}`, {
      date: dateKey,
      availabilityStatus: 'open',
      availabilityClosesAt: future(),
      availabilityDisabled: false,
      sourcePeriodId: 'period-new',
      demandModelId: 'model-three'
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc_wersje/${dateKey}`, {
      date: dateKey,
      version: 1,
      updatedAt: now()
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-a_${dateKey}`, {
      employeeId: 'employee-a',
      date: dateKey,
      periodId: 'period-old',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      effectiveSource: 'employee',
      employeeEntry: {
        periodId: 'period-old',
        type: 'unavailable',
        timeFrom: null,
        timeTo: null,
        note: '',
        enteredById: 'employee-a',
        enteredByName: 'Pracownik A',
        enteredAt: now()
      },
      updatedAt: now()
    }]
  ])

  const employeeBDb = context({
    uid: 'employee-b-auth',
    email: 'employee-b@example.com'
  }).firestore()
  const versionBRef = doc(
    employeeBDb,
    `users/restaurant-a/grafik_dyspozycyjnosc_wersje/${dateKey}`
  )
  const employeeBRef = doc(
    employeeBDb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-b_${dateKey}`
  )
  const writtenAt = now()

  await assertFails(runTransaction(employeeBDb, async transaction => {
    const versionSnapshot = await transaction.get(versionBRef)
    transaction.set(employeeBRef, {
      employeeId: 'employee-b',
      date: dateKey,
      periodId: 'period-new',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      effectiveSource: 'employee',
      employeeEntry: {
        periodId: 'period-new',
        type: 'unavailable',
        timeFrom: null,
        timeTo: null,
        note: '',
        enteredById: 'employee-b',
        enteredByName: 'Pracownik B',
        enteredAt: writtenAt
      },
      updatedAt: writtenAt
    })
    transaction.set(versionBRef, {
      date: dateKey,
      version: versionSnapshot.data().version + 1,
      updatedAt: writtenAt
    })
  }))

  const employeeADb = context({
    uid: 'employee-a-auth',
    email: 'employee-a@example.com'
  }).firestore()
  const versionARef = doc(
    employeeADb,
    `users/restaurant-a/grafik_dyspozycyjnosc_wersje/${dateKey}`
  )
  const employeeARef = doc(
    employeeADb,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-a_${dateKey}`
  )

  await assertFails(runTransaction(employeeADb, async transaction => {
    const versionSnapshot = await transaction.get(versionARef)
    transaction.delete(employeeARef)
    transaction.set(versionARef, {
      date: dateKey,
      version: versionSnapshot.data().version + 1,
      updatedAt: now()
    })
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    assert.equal((await getDoc(doc(
      adminContext.firestore(),
      `users/restaurant-a/grafik_dyspozycyjnosc/employee-b_${dateKey}`
    ))).exists(), false)
  })
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    assert.equal((await getDoc(doc(
      adminContext.firestore(),
      `users/restaurant-a/grafik_dyspozycyjnosc/employee-a_${dateKey}`
    ))).data().type, 'unavailable')
  })
})

test('pracownik czyta własną historię, ale nie cudze dyspozycje ani dane managerskie', async () => {
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([
    ['users/restaurant-a/grafik_dyspozycyjnosc/employee-1_2026-08-01', {
      employeeId: 'employee-1',
      date: '2026-08-01',
      type: 'preferred_off'
    }],
    ['users/restaurant-a/grafik_dyspozycyjnosc/employee-2_2026-08-01', {
      employeeId: 'employee-2',
      date: '2026-08-01',
      type: 'full'
    }],
    ['users/restaurant-a/scheduleDemandModels/model-1', {
      name: 'Model managerski'
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  const ownSnapshot = await assertSucceeds(getDocs(query(
    collection(db, 'users/restaurant-a/grafik_dyspozycyjnosc'),
    where('employeeId', '==', 'employee-1')
  )))
  assert.equal(ownSnapshot.size, 1)
  await assertFails(getDoc(doc(
    db,
    'users/restaurant-a/grafik_dyspozycyjnosc/employee-2_2026-08-01'
  )))
  await assertFails(getDocs(collection(
    db,
    'users/restaurant-a/employees'
  )))
  await assertFails(getDocs(collection(
    db,
    'users/restaurant-a/scheduleDemandModels'
  )))
})

test('zamknięty i wyłączony dzień pozostają dla pracownika tylko do odczytu', async () => {
  const closedDate = '2026-09-21'
  const disabledDate = '2026-09-22'
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([
    [`users/restaurant-a/dyspozycje_dni/${closedDate}`, {
      date: closedDate,
      availabilityStatus: 'closed',
      availabilityClosesAt: future(),
      availabilityDisabled: false,
      sourcePeriodId: 'period-closed'
    }],
    [`users/restaurant-a/dyspozycje_dni/${disabledDate}`, {
      date: disabledDate,
      availabilityStatus: 'open',
      availabilityClosesAt: future(),
      availabilityDisabled: true,
      sourcePeriodId: 'period-open'
    }],
    [`users/restaurant-a/grafik_dyspozycyjnosc/employee-1_${closedDate}`, {
      employeeId: 'employee-1',
      date: closedDate,
      periodId: 'period-closed',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      effectiveSource: 'employee',
      employeeEntry: {
        periodId: 'period-closed',
        type: 'unavailable',
        timeFrom: null,
        timeTo: null,
        note: '',
        enteredById: 'employee-1',
        enteredByName: 'Jan Testowy',
        enteredAt: now()
      },
      updatedAt: now()
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const closedRef = doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-1_${closedDate}`
  )

  await assertSucceeds(getDoc(closedRef))
  await assertFails(updateDoc(closedRef, { note: 'Nie wolno' }))
  await assertFails(deleteDoc(closedRef))
  await assertFails(setDoc(doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-1_${disabledDate}`
  ), {
    employeeId: 'employee-1',
    date: disabledDate,
    periodId: 'period-open',
    type: 'unavailable',
    timeFrom: null,
    timeTo: null,
    note: '',
    effectiveSource: 'employee',
    employeeEntry: {
      periodId: 'period-open',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      enteredById: 'employee-1',
      enteredByName: 'Jan Testowy',
      enteredAt: now()
    },
    updatedAt: now()
  }))
})

test('pracownik nie podszywa się pod inne employeeId w otwartym okresie', async () => {
  const dateKey = '2026-09-23'
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([[`users/restaurant-a/dyspozycje_dni/${dateKey}`, {
    date: dateKey,
    availabilityStatus: 'open',
    availabilityClosesAt: future(),
    availabilityDisabled: false,
    sourcePeriodId: 'period-open'
  }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(setDoc(doc(
    db,
    `users/restaurant-a/grafik_dyspozycyjnosc/employee-2_${dateKey}`
  ), {
    employeeId: 'employee-2',
    date: dateKey,
    periodId: 'period-open',
    type: 'unavailable',
    timeFrom: null,
    timeTo: null,
    note: '',
    effectiveSource: 'employee',
    employeeEntry: {
      periodId: 'period-open',
      type: 'unavailable',
      timeFrom: null,
      timeTo: null,
      note: '',
      enteredById: 'employee-2',
      enteredByName: 'Inny Pracownik',
      enteredAt: now()
    },
    updatedAt: now()
  }))
})

test('can_view_schedule nie zarządza, nie publikuje i nie czyta snapshotu roboczego', async () => {
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([
    ['users/restaurant-a/grafiki/schedule-1', { name: 'Roboczy' }],
    ['users/restaurant-a/grafik_aktualizacje/context-1', {
      scheduleId: 'schedule-1',
      recordType: 'planning_context'
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(getDoc(doc(db, 'users/restaurant-a/grafiki/schedule-1')))
  await assertFails(getDoc(doc(
    db,
    'users/restaurant-a/grafik_aktualizacje/context-1'
  )))
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafiki/schedule-2'
  ), { name: 'Niedozwolony' }))
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafiki_opublikowane/schedule-2'
  ), publicHeader({ id: 'schedule-2' })))
})

test('can_manage_schedule wymaga również podstawowego can_view_schedule', async () => {
  await seedEmployeeAccess({
    permissions: { can_manage_schedule: true }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafiki/schedule-1'
  ), { name: 'Niedozwolony' }))
})

test('manager Grafiku odczytuje i zapisuje ustawienia bez zarządzania zespołem lub rolami', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true,
      can_manage_employees: false,
      can_manage_roles: false
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const settingsRef = doc(
    db,
    'users/restaurant-a/grafik_ustawienia/generator'
  )

  const missingSettings = await assertSucceeds(getDoc(settingsRef))
  assert.equal(missingSettings.exists(), false)
  await assertSucceeds(setDoc(settingsRef, {
    schemaVersion: 1,
    useEmploymentProfiles: true,
    updatedAt: now(),
    updatedBy: 'employee-1'
  }))
  await assertSucceeds(updateDoc(settingsRef, {
    useEmploymentProfiles: false,
    updatedAt: now()
  }))
  const storedSettings = await assertSucceeds(getDoc(settingsRef))
  assert.equal(storedSettings.data().useEmploymentProfiles, false)
})

test('pracownik bez zarządzania Grafikiem nie odczytuje ani nie zapisuje ustawień', async () => {
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([[
    'users/restaurant-a/grafik_ustawienia/generator',
    { schemaVersion: 1, useEmploymentProfiles: true }
  ]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const settingsRef = doc(
    db,
    'users/restaurant-a/grafik_ustawienia/generator'
  )

  await assertFails(getDoc(settingsRef))
  await assertFails(setDoc(settingsRef, {
    schemaVersion: 1,
    useEmploymentProfiles: false
  }))
})

test('manager Grafiku nie odczytuje ani nie zapisuje ustawień obcej restauracji', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  await seed([[
    'users/restaurant-b/grafik_ustawienia/generator',
    { schemaVersion: 1, useEmploymentProfiles: true }
  ]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const foreignSettingsRef = doc(
    db,
    'users/restaurant-b/grafik_ustawienia/generator'
  )

  await assertFails(getDoc(foreignSettingsRef))
  await assertFails(setDoc(foreignSettingsRef, {
    schemaVersion: 1,
    useEmploymentProfiles: false
  }))
})

test('administrator zarządza profilami zatrudnienia', async () => {
  await seedOwner()
  const db = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const profileRef = doc(
    db,
    'users/restaurant-a/grafik_profile_zatrudnienia/profile-owner'
  )

  await assertSucceeds(setDoc(profileRef, {
    id: 'profile-owner',
    name: 'Profil administratora'
  }))
  await assertSucceeds(getDoc(profileRef))
  await assertSucceeds(updateDoc(profileRef, {
    name: 'Profil administratora po zmianie'
  }))
  await assertSucceeds(deleteDoc(profileRef))
})

test('manager zespołu zarządza profilami zatrudnienia bez dostępu do grafiku', async () => {
  await seedEmployeeAccess({
    permissions: { can_manage_employees: true }
  })
  await seed([
    ['users/restaurant-a/employees/employee-target', {
      id: 'employee-target',
      imie: 'Cel',
      nazwisko: 'Profilu',
      aktywny: true,
      permissionProfileId: null
    }],
    ['users/restaurant-a/grafik_profile_zatrudnienia/profile-existing', {
      id: 'profile-existing',
      name: 'Istniejący profil'
    }],
    ['users/restaurant-a/scheduleDemandModels/model-forbidden', {
      id: 'model-forbidden',
      name: 'Niedostępny model'
    }],
    ['users/restaurant-a/grafiki/schedule-forbidden', {
      id: 'schedule-forbidden',
      name: 'Niedostępny grafik'
    }]
  ])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const profilesRef = collection(
    db,
    'users/restaurant-a/grafik_profile_zatrudnienia'
  )
  const createdProfileRef = doc(profilesRef, 'profile-created')
  const unusedProfileRef = doc(profilesRef, 'profile-unused')

  await assertSucceeds(getDocs(profilesRef))
  await assertSucceeds(setDoc(createdProfileRef, {
    id: 'profile-created',
    name: 'Nowy profil'
  }))
  await assertSucceeds(updateDoc(createdProfileRef, {
    name: 'Edytowany profil'
  }))
  await assertSucceeds(updateDoc(doc(
    db,
    'users/restaurant-a/employees/employee-target'
  ), {
    employmentProfileId: 'profile-created',
    employmentPercentage: 80
  }))
  await assertSucceeds(setDoc(unusedProfileRef, {
    id: 'profile-unused',
    name: 'Profil do usunięcia'
  }))
  await assertSucceeds(deleteDoc(unusedProfileRef))

  const target = await getDoc(doc(
    db,
    'users/restaurant-a/employees/employee-target'
  ))
  assert.equal(target.data().employmentProfileId, 'profile-created')
  assert.equal(target.data().employmentPercentage, 80)

  await assertFails(getDocs(collection(
    db,
    'users/restaurant-a/scheduleDemandModels'
  )))
  await assertFails(getDoc(doc(
    db,
    'users/restaurant-a/grafiki/schedule-forbidden'
  )))
})

test('manager grafiku zachowuje zarządzanie profilami zatrudnienia', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true,
      can_manage_employees: false
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const profileRef = doc(
    db,
    'users/restaurant-a/grafik_profile_zatrudnienia/profile-schedule'
  )

  await assertSucceeds(setDoc(profileRef, {
    id: 'profile-schedule',
    name: 'Profil grafiku'
  }))
  await assertSucceeds(getDoc(profileRef))
  await assertSucceeds(updateDoc(profileRef, {
    name: 'Profil grafiku po zmianie'
  }))
  await assertSucceeds(deleteDoc(profileRef))
})

test('pracownik bez obu uprawnień nie odczytuje ani nie zmienia profili zatrudnienia', async () => {
  await seedEmployeeAccess({ permissions: {} })
  await seed([[
    'users/restaurant-a/grafik_profile_zatrudnienia/profile-protected',
    { id: 'profile-protected', name: 'Profil chroniony' }
  ]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const profileRef = doc(
    db,
    'users/restaurant-a/grafik_profile_zatrudnienia/profile-protected'
  )

  await assertFails(getDoc(profileRef))
  await assertFails(getDocs(collection(
    db,
    'users/restaurant-a/grafik_profile_zatrudnienia'
  )))
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafik_profile_zatrudnienia/profile-forbidden'
  ), {
    id: 'profile-forbidden',
    name: 'Niedozwolony profil'
  }))
  await assertFails(updateDoc(profileRef, { name: 'Niedozwolona zmiana' }))
  await assertFails(deleteDoc(profileRef))
})

test('manager atomowo odpina i ponownie przypina profil pracownika oraz członkostwa', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: {
      can_manage_employees: true,
      can_view_schedule: true
    }
  })
  await seed([
    ['users/restaurant-a/permissionProfiles/employee-profile', {
      nazwa: 'Profil pracownika',
      uprawnienia: { can_view_schedule: true }
    }],
    ['users/restaurant-a/employees/target-employee', {
      id: 'target-employee',
      imie: 'Julia',
      nazwisko: 'Testowa',
      aktywny: true,
      permissionProfileId: 'employee-profile'
    }],
    ['restaurants/restaurant-a/members/target-auth', memberData({
      uid: 'target-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'target-employee',
      permissionProfileId: 'employee-profile'
    })],
    [`restaurants/restaurant-a/members/target-auth/deviceSessions/${AUTH_TIME}`, {
      deviceId: 'target-device',
      restaurantId: 'restaurant-a',
      employeeId: 'target-employee',
      authUid: 'target-auth',
      authTime: AUTH_TIME,
      status: 'active'
    }]
  ])

  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()
  const employeeRef = doc(
    managerDb,
    'users/restaurant-a/employees/target-employee'
  )
  const membershipRef = doc(
    managerDb,
    'restaurants/restaurant-a/members/target-auth'
  )
  const oldProfileRef = doc(
    context({
      uid: 'target-auth',
      email: 'target@example.com'
    }).firestore(),
    'users/restaurant-a/permissionProfiles/employee-profile'
  )

  const detachBatch = writeBatch(managerDb)
  detachBatch.update(employeeRef, { permissionProfileId: null })
  detachBatch.update(membershipRef, { permissionProfileId: null })
  await assertSucceeds(detachBatch.commit())

  const [detachedEmployee, detachedMembership] = await Promise.all([
    getDoc(employeeRef),
    getDoc(membershipRef)
  ])
  assert.equal(detachedEmployee.data().permissionProfileId, null)
  assert.equal(detachedMembership.data().permissionProfileId, null)
  await assertFails(getDoc(oldProfileRef))

  const attachBatch = writeBatch(managerDb)
  attachBatch.update(employeeRef, {
    permissionProfileId: 'employee-profile'
  })
  attachBatch.update(membershipRef, {
    permissionProfileId: 'employee-profile'
  })
  await assertSucceeds(attachBatch.commit())
  await assertSucceeds(getDoc(oldProfileRef))
})

test('manager zespołu nie eskaluje uprawnień przez pracownika, członkostwo, batch, utworzenie ani zaproszenie', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([
    ['users/restaurant-a/permissionProfiles/basic-profile', {
      nazwa: 'Profil podstawowy',
      uprawnienia: {}
    }],
    ['users/restaurant-a/permissionProfiles/roles-profile', {
      nazwa: 'Zarządzanie rolami',
      uprawnienia: { can_manage_roles: true }
    }],
    ['users/restaurant-a/employees/employee-only-target', {
      id: 'employee-only-target',
      imie: 'Osoba',
      nazwisko: 'Pierwsza',
      aktywny: true,
      permissionProfileId: 'basic-profile'
    }],
    ['restaurants/restaurant-a/members/employee-only-auth', memberData({
      uid: 'employee-only-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'employee-only-target',
      permissionProfileId: 'basic-profile'
    })],
    ['users/restaurant-a/employees/member-only-target', {
      id: 'member-only-target',
      imie: 'Osoba',
      nazwisko: 'Druga',
      aktywny: true,
      permissionProfileId: 'roles-profile'
    }],
    ['restaurants/restaurant-a/members/member-only-auth', memberData({
      uid: 'member-only-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'member-only-target',
      permissionProfileId: 'basic-profile'
    })],
    ['users/restaurant-a/employees/batch-target', {
      id: 'batch-target',
      imie: 'Osoba',
      nazwisko: 'Trzecia',
      aktywny: true,
      permissionProfileId: 'basic-profile'
    }],
    ['restaurants/restaurant-a/members/batch-auth', memberData({
      uid: 'batch-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'batch-target',
      permissionProfileId: 'basic-profile'
    })],
    ['users/restaurant-a/employees/invitation-target', {
      id: 'invitation-target',
      imie: 'Osoba',
      nazwisko: 'Zapraszana',
      email: 'invite@example.com',
      aktywny: true,
      permissionProfileId: 'roles-profile'
    }],
    ['users/restaurant-a/employees/activation-target', {
      id: 'activation-target',
      imie: 'Osoba',
      nazwisko: 'Aktywowana',
      email: 'activation@example.com',
      aktywny: true,
      permissionProfileId: 'roles-profile'
    }],
    ...identityInvitationDocuments({
      tokenHash: 'c'.repeat(64),
      employeeId: 'activation-target',
      profileId: 'roles-profile',
      email: 'activation@example.com',
      createdByAuthUid: 'manager-auth',
      permissionAssignmentVersion: null
    })
  ])

  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  await assertFails(updateDoc(doc(
    managerDb,
    'users/restaurant-a/employees/employee-only-target'
  ), { permissionProfileId: 'roles-profile' }))

  await assertFails(updateDoc(doc(
    managerDb,
    'restaurants/restaurant-a/members/member-only-auth'
  ), { permissionProfileId: 'roles-profile' }))

  const escalationBatch = writeBatch(managerDb)
  escalationBatch.update(doc(
    managerDb,
    'users/restaurant-a/employees/batch-target'
  ), { permissionProfileId: 'roles-profile' })
  escalationBatch.update(doc(
    managerDb,
    'restaurants/restaurant-a/members/batch-auth'
  ), { permissionProfileId: 'roles-profile' })
  await assertFails(escalationBatch.commit())

  await assertFails(setDoc(doc(
    managerDb,
    'users/restaurant-a/employees/created-with-roles'
  ), {
    id: 'created-with-roles',
    imie: 'Nowa',
    nazwisko: 'Osoba',
    aktywny: true,
    permissionProfileId: 'roles-profile'
  }))

  await assertFails(writeIdentityInvitation({
    db: managerDb,
    options: {
      tokenHash: 'b'.repeat(64),
      employeeId: 'invitation-target',
      profileId: 'roles-profile',
      email: 'invite@example.com',
      createdByAuthUid: 'manager-auth'
    }
  }))

  const activationDb = context({
    uid: 'activation-auth',
    email: 'activation@example.com'
  }).firestore()
  await assertFails(acceptIdentityInvitation({
    db: activationDb,
    tokenHash: 'c'.repeat(64),
    uid: 'activation-auth',
    employeeId: 'activation-target',
    profileId: 'roles-profile'
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    const [employeeOnly, memberOnly, batchEmployee, batchMember] =
      await Promise.all([
        getDoc(doc(
          adminDb,
          'users/restaurant-a/employees/employee-only-target'
        )),
        getDoc(doc(
          adminDb,
          'restaurants/restaurant-a/members/member-only-auth'
        )),
        getDoc(doc(
          adminDb,
          'users/restaurant-a/employees/batch-target'
        )),
        getDoc(doc(
          adminDb,
          'restaurants/restaurant-a/members/batch-auth'
        ))
      ])
    assert.equal(employeeOnly.data().permissionProfileId, 'basic-profile')
    assert.equal(memberOnly.data().permissionProfileId, 'basic-profile')
    assert.equal(batchEmployee.data().permissionProfileId, 'basic-profile')
    assert.equal(batchMember.data().permissionProfileId, 'basic-profile')
  })
})

test('manager zespołu przypisuje profile równe lub węższe i edytuje dane silniejszego pracownika bez zmiany profilu', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: {
      can_manage_employees: true,
      can_view_schedule: true
    }
  })
  await seed([
    ['users/restaurant-a/permissionProfiles/equal-profile', {
      nazwa: 'Profil równy',
      uprawnienia: {
        can_manage_employees: true,
        can_view_schedule: true
      }
    }],
    ['users/restaurant-a/permissionProfiles/narrow-profile', {
      nazwa: 'Profil węższy',
      uprawnienia: { can_view_schedule: true }
    }],
    ['users/restaurant-a/permissionProfiles/strong-profile', {
      nazwa: 'Profil silniejszy',
      uprawnienia: { can_manage_roles: true }
    }],
    ['users/restaurant-a/employees/equal-target', {
      id: 'equal-target',
      imie: 'Równa',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: null
    }],
    ['restaurants/restaurant-a/members/equal-auth', memberData({
      uid: 'equal-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'equal-target',
      permissionProfileId: null
    })],
    ['users/restaurant-a/employees/strong-target', {
      id: 'strong-target',
      imie: 'Silna',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: 'strong-profile'
    }],
    ['restaurants/restaurant-a/members/strong-auth', memberData({
      uid: 'strong-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'strong-target',
      permissionProfileId: 'strong-profile'
    })],
    [`restaurants/restaurant-a/members/strong-auth/deviceSessions/${AUTH_TIME}`, {
      deviceId: 'strong-device',
      restaurantId: 'restaurant-a',
      employeeId: 'strong-target',
      authUid: 'strong-auth',
      authTime: AUTH_TIME,
      status: 'active'
    }]
  ])

  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()
  const allowedBatch = writeBatch(managerDb)
  allowedBatch.update(doc(
    managerDb,
    'users/restaurant-a/employees/equal-target'
  ), { permissionProfileId: 'equal-profile' })
  allowedBatch.update(doc(
    managerDb,
    'restaurants/restaurant-a/members/equal-auth'
  ), { permissionProfileId: 'equal-profile' })
  await assertSucceeds(allowedBatch.commit())

  const narrowCreatedAt = now()
  const narrowCreateBatch = writeBatch(managerDb)
  narrowCreateBatch.set(doc(
    managerDb,
    'users/restaurant-a/employees/narrow-created'
  ), {
    id: 'narrow-created',
    imie: 'Nowa',
    nazwisko: 'Osoba',
    aktywny: true,
    permissionProfileId: 'narrow-profile',
    schedulePositionIds: [],
    scheduleCompetencyStars: [],
    updatedAt: narrowCreatedAt
  })
  narrowCreateBatch.set(doc(
    managerDb,
    'users/restaurant-a/scheduleEmployees/narrow-created'
  ), {
    id: 'narrow-created',
    employeeId: 'narrow-created',
    imie: 'Nowa',
    nazwisko: 'Osoba',
    aktywny: true,
    archived: false,
    deletionPending: false,
    positionIds: [],
    competencyStars: [],
    employeeGroupIds: [],
    employmentProfileId: null,
    employmentPercentage: null,
    schemaVersion: 1,
    updatedAt: narrowCreatedAt
  })
  await assertSucceeds(narrowCreateBatch.commit())

  await assertSucceeds(updateDoc(doc(
    managerDb,
    'users/restaurant-a/employees/strong-target'
  ), {
    nazwisko: 'Osoba po zmianie'
  }))
})

test('dostęp podstawowy Czasu pracy podlega ochronie zakresu profilu', async () => {
  await seedOwner()
  await seedEmployeeAccess({
    uid: 'roles-auth',
    employeeId: 'roles-employee',
    profileId: 'roles-profile',
    permissions: {
      can_manage_roles: true,
      can_use_work_time: true
    }
  })

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  await assertSucceeds(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-work-time'
  ), {
    nazwa: 'Czas pracy właściciela',
    uprawnienia: { can_use_work_time: true }
  }))
  await assertSucceeds(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-team-work-time'
  ), {
    nazwa: 'Obecność zespołu',
    uprawnienia: {
      can_use_work_time: true,
      can_manage_team_work_time: true
    }
  }))
  await assertFails(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/invalid-team-work-time'
  ), {
    nazwa: 'Niespójna obecność zespołu',
    uprawnienia: { can_manage_team_work_time: true }
  }))
  await assertFails(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/invalid-correction-work-time'
  ), {
    nazwa: 'Niespójne korekty czasu pracy',
    uprawnienia: {
      can_use_work_time: true,
      can_correct_work_time: true
    }
  }))
  await assertSucceeds(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-correction-work-time'
  ), {
    nazwa: 'Korekty czasu pracy',
    uprawnienia: {
      can_use_work_time: true,
      can_manage_team_work_time: true,
      can_correct_work_time: true
    }
  }))
  await assertSucceeds(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-work-time-qr'
  ), {
    nazwa: 'Kod QR Czasu pracy',
    uprawnienia: {
      can_use_work_time: true,
      can_display_work_time_qr: true,
      can_register_work_time_without_qr: true,
      can_manage_work_time_qr_terminals: true
    }
  }))
  await assertFails(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/invalid-work-time-qr'
  ), {
    nazwa: 'Niespójny kod QR Czasu pracy',
    uprawnienia: { can_display_work_time_qr: true }
  }))
  await assertFails(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/invalid-terminal-management'
  ), {
    nazwa: 'Niespójne zarządzanie terminalami',
    uprawnienia: { can_manage_work_time_qr_terminals: true }
  }))

  const rolesDb = context({
    uid: 'roles-auth',
    email: 'roles@example.com'
  }).firestore()
  await assertSucceeds(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/allowed-work-time'
  ), {
    nazwa: 'Czas pracy',
    uprawnienia: { can_use_work_time: true }
  }))
  await assertFails(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/forbidden-team-work-time'
  ), {
    nazwa: 'Obecność zespołu poza zakresem',
    uprawnienia: {
      can_use_work_time: true,
      can_manage_team_work_time: true
    }
  }))
  await assertFails(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/forbidden-terminal-management'
  ), {
    nazwa: 'ZarzÄ…dzanie terminalami poza zakresem',
    uprawnienia: {
      can_use_work_time: true,
      can_manage_work_time_qr_terminals: true
    }
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      'users/restaurant-a/permissionProfiles/roles-profile'
    ), {
      uprawnienia: {
        can_manage_roles: true,
        can_use_work_time: true,
        can_manage_team_work_time: true,
        can_correct_work_time: true,
        can_display_work_time_qr: true,
        can_register_work_time_without_qr: true,
        can_manage_work_time_qr_terminals: true
      }
    })
  })
  await assertSucceeds(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/allowed-team-work-time'
  ), {
    nazwa: 'Dozwolona obecność zespołu',
    uprawnienia: {
      can_use_work_time: true,
      can_manage_team_work_time: true
    }
  }))
  await assertSucceeds(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/allowed-correction-work-time'
  ), {
    nazwa: 'Dozwolone korekty czasu pracy',
    uprawnienia: {
      can_use_work_time: true,
      can_manage_team_work_time: true,
      can_correct_work_time: true
    }
  }))
  await assertSucceeds(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/allowed-work-time-qr'
  ), {
    nazwa: 'Dozwolony kod QR Czasu pracy',
    uprawnienia: {
      can_use_work_time: true,
      can_display_work_time_qr: true,
      can_register_work_time_without_qr: true,
      can_manage_work_time_qr_terminals: true
    }
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      'users/restaurant-a/permissionProfiles/roles-profile'
    ), {
      uprawnienia: { can_manage_roles: true }
    })
  })

  await assertFails(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/forbidden-work-time'
  ), {
    nazwa: 'Niedozwolony Czas pracy',
    uprawnienia: { can_use_work_time: true }
  }))
  await assertFails(setDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/forbidden-work-time-qr'
  ), {
    nazwa: 'Niedozwolony kod QR Czasu pracy',
    uprawnienia: {
      can_display_work_time_qr: true,
      can_register_work_time_without_qr: true,
      can_manage_work_time_qr_terminals: true
    }
  }))
  await assertFails(updateDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/allowed-work-time'
  ), {
    nazwa: 'Próba zmiany po odebraniu uprawnienia'
  }))
})

test('właściciel i manager ról zachowują przypisywanie, a manager zespołu nie zmienia siebie, właściciela, obcej restauracji ani definicji profilu', async () => {
  await seedOwner()
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seedEmployeeAccess({
    uid: 'roles-auth',
    employeeId: 'roles-employee',
    profileId: 'roles-manager-profile',
    permissions: {
      can_manage_employees: true,
      can_manage_roles: true,
      can_edit_products: true
    }
  })
  await seed([
    ['users/restaurant-a/permissionProfiles/basic-profile', {
      nazwa: 'Profil podstawowy',
      uprawnienia: {}
    }],
    ['users/restaurant-a/permissionProfiles/roles-profile', {
      nazwa: 'Profil ról',
      uprawnienia: { can_manage_roles: true }
    }],
    ['users/restaurant-a/employees/target-employee', {
      id: 'target-employee',
      imie: 'Docelowa',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: 'basic-profile'
    }],
    ['restaurants/restaurant-a/members/target-auth', memberData({
      uid: 'target-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'target-employee',
      permissionProfileId: 'basic-profile'
    })],
    ['users/restaurant-b/employees/foreign-employee', {
      id: 'foreign-employee',
      imie: 'Obca',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: null
    }]
  ])

  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()
  await assertFails(updateDoc(doc(
    managerDb,
    'users/restaurant-a/employees/manager-employee'
  ), { permissionProfileId: 'roles-profile' }))
  await assertFails(updateDoc(doc(
    managerDb,
    'restaurants/restaurant-a/members/manager-auth'
  ), { permissionProfileId: 'roles-profile' }))
  await assertFails(updateDoc(doc(
    managerDb,
    'restaurants/restaurant-a/members/owner-auth'
  ), { permissionProfileId: 'roles-profile' }))
  await assertFails(updateDoc(doc(
    managerDb,
    'users/restaurant-b/employees/foreign-employee'
  ), { nazwisko: 'Niedozwolona zmiana' }))
  await assertFails(updateDoc(doc(
    managerDb,
    'users/restaurant-a/permissionProfiles/roles-profile'
  ), { uprawnienia: { can_manage_roles: true, can_manage_employees: true } }))

  const sameBatchEscalation = writeBatch(managerDb)
  sameBatchEscalation.update(doc(
    managerDb,
    'users/restaurant-a/permissionProfiles/manager-profile'
  ), {
    uprawnienia: {
      can_manage_employees: true,
      can_manage_roles: true
    }
  })
  sameBatchEscalation.update(doc(
    managerDb,
    'users/restaurant-a/employees/target-employee'
  ), { permissionProfileId: 'roles-profile' })
  sameBatchEscalation.update(doc(
    managerDb,
    'restaurants/restaurant-a/members/target-auth'
  ), { permissionProfileId: 'roles-profile' })
  await assertFails(sameBatchEscalation.commit())

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  await assertSucceeds(setDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-managed-profile'
  ), {
    nazwa: 'Profil zarządzany przez właściciela',
    uprawnienia: { can_manage_roles: true, can_edit_menu: true }
  }))
  await assertSucceeds(updateDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-managed-profile'
  ), {
    uprawnienia: { can_view_foodcost: true }
  }))
  await assertSucceeds(deleteDoc(doc(
    ownerDb,
    'users/restaurant-a/permissionProfiles/owner-managed-profile'
  )))
  const ownerAssignment = writeBatch(ownerDb)
  ownerAssignment.update(doc(
    ownerDb,
    'users/restaurant-a/employees/target-employee'
  ), { permissionProfileId: 'roles-profile' })
  ownerAssignment.update(doc(
    ownerDb,
    'restaurants/restaurant-a/members/target-auth'
  ), { permissionProfileId: 'roles-profile' })
  await assertSucceeds(ownerAssignment.commit())

  const rolesDb = context({
    uid: 'roles-auth',
    email: 'roles@example.com'
  }).firestore()
  await assertSucceeds(updateDoc(doc(
    rolesDb,
    'users/restaurant-a/permissionProfiles/roles-profile'
  ), {
    nazwa: 'Profil ról po zmianie',
    uprawnienia: {
      can_manage_roles: true,
      can_edit_products: true
    }
  }))
  const rolesAssignment = writeBatch(rolesDb)
  rolesAssignment.update(doc(
    rolesDb,
    'users/restaurant-a/employees/target-employee'
  ), { permissionProfileId: 'basic-profile' })
  rolesAssignment.update(doc(
    rolesDb,
    'restaurants/restaurant-a/members/target-auth'
  ), { permissionProfileId: 'basic-profile' })
  await assertSucceeds(rolesAssignment.commit())
})

test('odebrane uprawnienie działa natychmiast mimo starego stanu zapamiętanego przez klienta', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seed([['users/restaurant-a/employees/target-employee', {
    id: 'target-employee',
    imie: 'Docelowa',
    nazwisko: 'Osoba',
    aktywny: true,
    permissionProfileId: null
  }]])
  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  await assertSucceeds(updateDoc(doc(
    managerDb,
    'users/restaurant-a/employees/target-employee'
  ), { nazwisko: 'Pierwsza zmiana' }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      'users/restaurant-a/permissionProfiles/manager-profile'
    ), { uprawnienia: {} })
  })

  await assertFails(updateDoc(doc(
    managerDb,
    'users/restaurant-a/employees/target-employee'
  ), { nazwisko: 'Zmiana z pamięci klienta' }))
})

test('manager profili nie edytuje ani nie usuwa własnego współdzielonego profilu i nie wychodzi poza swój zakres', async () => {
  await seedEmployeeAccess({
    uid: 'roles-auth',
    employeeId: 'roles-employee',
    profileId: 'shared-actor-profile',
    permissions: {
      can_manage_roles: true,
      can_manage_employees: true,
      can_view_schedule: true
    }
  })
  await seed([
    ['users/restaurant-a/employees/shared-employee', {
      id: 'shared-employee',
      imie: 'Współdzielona',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: 'shared-actor-profile'
    }],
    ['users/restaurant-a/permissionProfiles/narrow-profile', {
      nazwa: 'Węższy profil',
      uprawnienia: { can_view_schedule: true }
    }],
    ['users/restaurant-a/permissionProfiles/strong-profile', {
      nazwa: 'Silniejszy profil',
      uprawnienia: {
        can_manage_roles: true,
        can_edit_products: true
      }
    }]
  ])

  const db = context({
    uid: 'roles-auth',
    email: 'roles@example.com'
  }).firestore()

  await assertFails(updateDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/shared-actor-profile'
  ), { nazwa: 'Próba edycji własnego profilu' }))
  await assertFails(deleteDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/shared-actor-profile'
  )))

  await assertSucceeds(setDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/equal-created'
  ), {
    nazwa: 'Profil równy',
    uprawnienia: {
      can_manage_roles: true,
      can_manage_employees: true,
      can_view_schedule: true
    }
  }))
  await assertSucceeds(setDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/narrow-created'
  ), {
    nazwa: 'Profil węższy',
    uprawnienia: { can_view_schedule: true }
  }))
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/too-strong-created'
  ), {
    nazwa: 'Profil z obcym prawem',
    uprawnienia: { can_edit_products: true }
  }))

  await assertSucceeds(updateDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/narrow-profile'
  ), {
    nazwa: 'Węższy po zmianie',
    uprawnienia: {
      can_view_schedule: true,
      can_manage_employees: true
    }
  }))
  await assertFails(updateDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/narrow-profile'
  ), {
    uprawnienia: {
      can_view_schedule: true,
      can_edit_products: true
    }
  }))

  await assertFails(updateDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/strong-profile'
  ), {
    nazwa: 'Próba osłabienia silniejszego profilu',
    uprawnienia: {}
  }))
  await assertFails(deleteDoc(doc(
    db,
    'users/restaurant-a/permissionProfiles/strong-profile'
  )))
})

test('zmiana cudzego przypisania sprawdza obecny i nowy profil, a własne przypisanie pozostaje chronione', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'schedule-manager-profile',
    permissions: {
      can_manage_roles: true,
      can_manage_employees: true,
      can_view_schedule: true
    }
  })
  await seed([
    ['users/restaurant-a/permissionProfiles/schedule-profile', {
      nazwa: 'Grafik',
      uprawnienia: { can_view_schedule: true }
    }],
    ['users/restaurant-a/permissionProfiles/empty-profile', {
      nazwa: 'Profil podstawowy',
      uprawnienia: {}
    }],
    ['users/restaurant-a/permissionProfiles/zamawiarka-profile', {
      nazwa: 'Zamawiarka',
      uprawnienia: { can_view_zamawiarka: true }
    }],
    ['users/restaurant-a/employees/zamawiarka-manager', {
      id: 'zamawiarka-manager',
      imie: 'Manager',
      nazwisko: 'Zamawiarki',
      aktywny: true,
      permissionProfileId: 'zamawiarka-profile'
    }],
    ['restaurants/restaurant-a/members/zamawiarka-auth', memberData({
      uid: 'zamawiarka-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'zamawiarka-manager',
      permissionProfileId: 'zamawiarka-profile'
    })],
    ['users/restaurant-a/employees/schedule-target', {
      id: 'schedule-target',
      imie: 'Osoba',
      nazwisko: 'Grafiku',
      aktywny: true,
      permissionProfileId: 'schedule-profile'
    }],
    ['restaurants/restaurant-a/members/schedule-target-auth', memberData({
      uid: 'schedule-target-auth',
      restaurantId: 'restaurant-a',
      employeeId: 'schedule-target',
      permissionProfileId: 'schedule-profile'
    })],
    ['users/restaurant-a/employees/invalid-target', {
      id: 'invalid-target',
      imie: 'Nieprawidłowa',
      nazwisko: 'Referencja',
      aktywny: true,
      permissionProfileId: 'missing-profile'
    }]
  ])

  const db = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  const replaceOtherManager = writeBatch(db)
  replaceOtherManager.update(doc(
    db,
    'users/restaurant-a/employees/zamawiarka-manager'
  ), { permissionProfileId: 'schedule-manager-profile' })
  replaceOtherManager.update(doc(
    db,
    'restaurants/restaurant-a/members/zamawiarka-auth'
  ), { permissionProfileId: 'schedule-manager-profile' })
  await assertFails(replaceOtherManager.commit())

  await assertFails(updateDoc(doc(
    db,
    'users/restaurant-a/employees/zamawiarka-manager'
  ), { permissionProfileId: null }))
  await assertSucceeds(updateDoc(doc(
    db,
    'users/restaurant-a/employees/zamawiarka-manager'
  ), { nazwisko: 'Zamawiarki po zwykłej zmianie' }))

  const allowedChange = writeBatch(db)
  allowedChange.update(doc(
    db,
    'users/restaurant-a/employees/schedule-target'
  ), { permissionProfileId: 'empty-profile' })
  allowedChange.update(doc(
    db,
    'restaurants/restaurant-a/members/schedule-target-auth'
  ), { permissionProfileId: 'empty-profile' })
  await assertSucceeds(allowedChange.commit())

  await assertFails(updateDoc(doc(
    db,
    'users/restaurant-a/employees/manager-employee'
  ), { permissionProfileId: 'schedule-profile' }))
  await assertFails(updateDoc(doc(
    db,
    'restaurants/restaurant-a/members/manager-auth'
  ), { permissionProfileId: 'schedule-profile' }))
  await assertFails(updateDoc(doc(
    db,
    'users/restaurant-a/employees/invalid-target'
  ), { permissionProfileId: null }))
})

test('batch i transakcja nie łączą zmiany definicji profilu z niedozwolonym przypisaniem', async () => {
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: {
      can_manage_roles: true,
      can_manage_employees: true,
      can_view_schedule: true
    }
  })
  await seed([
    ['users/restaurant-a/permissionProfiles/weak-profile', {
      nazwa: 'Profil grafiku',
      uprawnienia: { can_view_schedule: true }
    }],
    ['users/restaurant-a/permissionProfiles/strong-profile', {
      nazwa: 'Profil Zamawiarki',
      uprawnienia: { can_view_zamawiarka: true }
    }],
    ['users/restaurant-a/employees/target-employee', {
      id: 'target-employee',
      imie: 'Docelowa',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: null
    }]
  ])
  const db = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()

  const strengthenAndAssign = writeBatch(db)
  strengthenAndAssign.update(doc(
    db,
    'users/restaurant-a/permissionProfiles/weak-profile'
  ), {
    uprawnienia: {
      can_view_schedule: true,
      can_view_zamawiarka: true
    }
  })
  strengthenAndAssign.update(doc(
    db,
    'users/restaurant-a/employees/target-employee'
  ), { permissionProfileId: 'weak-profile' })
  await assertFails(strengthenAndAssign.commit())

  const weakenAndAssign = writeBatch(db)
  weakenAndAssign.update(doc(
    db,
    'users/restaurant-a/permissionProfiles/strong-profile'
  ), { uprawnienia: { can_view_schedule: true } })
  weakenAndAssign.update(doc(
    db,
    'users/restaurant-a/employees/target-employee'
  ), { permissionProfileId: 'strong-profile' })
  await assertFails(weakenAndAssign.commit())

  const createAndAssign = writeBatch(db)
  createAndAssign.set(doc(
    db,
    'users/restaurant-a/permissionProfiles/new-profile'
  ), {
    nazwa: 'Nowy profil',
    uprawnienia: { can_view_schedule: true }
  })
  createAndAssign.update(doc(
    db,
    'users/restaurant-a/employees/target-employee'
  ), { permissionProfileId: 'new-profile' })
  await assertFails(createAndAssign.commit())

  await assertFails(runTransaction(db, async transaction => {
    const employeeRef = doc(
      db,
      'users/restaurant-a/employees/target-employee'
    )
    await transaction.get(employeeRef)
    transaction.update(employeeRef, {
      permissionProfileId: 'strong-profile'
    })
  }))
})

test('nazwa profilu nie nadaje uprawnień grafiku', async () => {
  await seedEmployeeAccess({
    profileName: 'Administrator grafiku',
    permissions: {}
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafiki/schedule-1'
  ), { name: 'Niedozwolony' }))
})

test('manager grafiku może tworzyć, publikować, rozszerzać, wycofywać i usuwać', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const scheduleRef = doc(db, 'users/restaurant-a/grafiki/schedule-1')
  const publicRef = doc(
    db,
    'users/restaurant-a/grafiki_opublikowane/schedule-1'
  )
  await assertSucceeds(setDoc(scheduleRef, { name: 'Roboczy' }))
  await assertSucceeds(setDoc(publicRef, publicHeader()))
  await assertSucceeds(updateDoc(publicRef, {
    publishedRevision: 2,
    updatedAt: now()
  }))
  await assertSucceeds(deleteDoc(publicRef))
  await assertSucceeds(deleteDoc(scheduleRef))
})

test('publiczna projekcja odrzuca niedozwolone pola', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafiki_opublikowane/schedule-1'
  ), {
    ...publicHeader(),
    planningWarnings: ['tajne'],
    godMode: true
  }))
})

test('pracownik restauracji A nie odczytuje grafiku restauracji B', async () => {
  await seedEmployeeAccess({
    permissions: { can_view_schedule: true }
  })
  await seed([[
    'users/restaurant-b/grafiki_opublikowane/schedule-1',
    publicHeader()
  ]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(getDoc(doc(
    db,
    'users/restaurant-b/grafiki_opublikowane/schedule-1'
  )))
})

test('zablokowane członkostwo odcina grafik przy aktywnej sesji Auth', async () => {
  await seedEmployeeAccess({
    status: 'blocked',
    permissions: { can_view_schedule: true }
  })
  await seed([[
    'users/restaurant-a/grafiki_opublikowane/schedule-1',
    publicHeader()
  ]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  await assertFails(getDoc(doc(
    db,
    'users/restaurant-a/grafiki_opublikowane/schedule-1'
  )))
})

test('legacy PIN, Pinia i localStorage nie zastępują request.auth', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const fakeBrowserState = {
    sessionMode: 'legacy_pin',
    restaurantId: 'restaurant-a',
    can_manage_schedule: true
  }
  assert.equal(fakeBrowserState.can_manage_schedule, true)
  const db = testEnv.unauthenticatedContext().firestore()
  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/grafiki/schedule-pin'
  ), { name: 'Niedozwolony' }))
  await assertFails(getDoc(doc(db, 'users/employee-auth/app/state')))
})

test('konto Firebase pracownika nie otrzymuje praw właściciela', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_zamawiarka: true,
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(updateDoc(doc(db, 'restaurants/restaurant-a'), {
    name: 'Nieuprawniona zmiana właścicielska'
  }))
})

test('pracownik bez zarządzania ustawieniami nie zapisuje słowników Zamawiarki', async () => {
  await seedEmployeeAccess({
    permissions: {
      can_view_zamawiarka: true,
      can_view_schedule: true,
      can_manage_schedule: true
    }
  })
  await seed([['users/restaurant-a/app/state', {
    suppliers: [],
    warehouses: [],
    units: [],
    categories: [],
    orderTimings: [],
    whoOrders: [],
    fcSettings: {},
    dishCategories: []
  }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const stateRef = doc(db, 'users/restaurant-a/app/state')

  for (const forbiddenUpdate of [
    { suppliers: [{ id: 'supplier-1', name: 'Hurtownia' }] },
    { warehouses: [{ id: 'warehouse-1', name: 'Magazyn' }] },
    { units: [{ id: 'unit-1', name: 'kg' }] },
    { categories: [{ id: 'category-1', name: 'Nabiał' }] },
    { orderTimings: [{ id: 'timing-1', name: 'Poniedziałek' }] },
    { whoOrders: [{ id: 'person-1', name: 'Manager' }] }
  ]) {
    await assertFails(updateDoc(stateRef, forbiddenUpdate))
  }

  await assertFails(setDoc(doc(
    db,
    'users/restaurant-a/towary/product-1'
  ), { id: 'product-1', name: 'Towar' }))
})

test('can_edit_menu nie pozwala zmieniać słowników Zamawiarki w app/state', async () => {
  await seedEmployeeAccess({ permissions: { can_edit_menu: true } })
  await seed([['users/restaurant-a/app/state', {
    suppliers: [],
    fcSettings: {},
    dishCategories: []
  }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const stateRef = doc(db, 'users/restaurant-a/app/state')

  await assertFails(updateDoc(stateRef, {
    suppliers: [{ id: 'supplier-1', name: 'Hurtownia' }]
  }))
  await assertSucceeds(updateDoc(stateRef, {
    fcSettings: { target: 30 }
  }))
})

test('właściwe uprawnienie oraz właściciel zapisują ustawienia', async () => {
  await seedEmployeeAccess({ permissions: { can_edit_products: true } })
  await seed([['users/restaurant-a/app/state', { suppliers: [] }]])
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertSucceeds(updateDoc(
    doc(employeeDb, 'users/restaurant-a/app/state'),
    { suppliers: [{ id: 'supplier-1', name: 'Hurtownia' }] }
  ))

  await testEnv.clearFirestore()
  await seedOwner()
  await seed([['users/restaurant-a/app/state', { suppliers: [] }]])
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  await assertSucceeds(updateDoc(
    doc(ownerDb, 'users/restaurant-a/app/state'),
    {
      suppliers: [{ id: 'supplier-owner', name: 'Właściciel' }],
      fcSettings: { target: 31 }
    }
  ))
})

test('właściciel i uprawniony pracownik współdzielą ten sam stan restauracji', async () => {
  await seedEmployeeAccess({ permissions: { can_edit_products: true } })
  await seedOwner()
  await seed([['users/restaurant-a/app/state', {
    initialized: true,
    suppliers: [{ id: 'supplier-1', name: 'Hurtownia testowa' }],
    warehouses: [{ id: 'warehouse-1', name: 'Magazyn' }]
  }]])

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const sharedPath = 'users/restaurant-a/app/state'

  const ownerBefore = await assertSucceeds(getDoc(doc(ownerDb, sharedPath)))
  const employeeBefore = await assertSucceeds(getDoc(doc(employeeDb, sharedPath)))
  assert.deepEqual(employeeBefore.data().suppliers, ownerBefore.data().suppliers)

  await assertSucceeds(updateDoc(doc(employeeDb, sharedPath), {
    suppliers: [
      { id: 'supplier-1', name: 'Hurtownia po edycji' },
      { id: 'supplier-2', name: 'Druga hurtownia' }
    ]
  }))
  let ownerAfter = await assertSucceeds(getDoc(doc(ownerDb, sharedPath)))
  assert.equal(ownerAfter.data().suppliers.length, 2)
  assert.equal(ownerAfter.data().suppliers[0].name, 'Hurtownia po edycji')

  await assertSucceeds(updateDoc(doc(employeeDb, sharedPath), {
    suppliers: [{ id: 'supplier-2', name: 'Druga hurtownia' }]
  }))
  ownerAfter = await assertSucceeds(getDoc(doc(ownerDb, sharedPath)))
  assert.deepEqual(ownerAfter.data().suppliers, [
    { id: 'supplier-2', name: 'Druga hurtownia' }
  ])
})

test('pracownik nie czyta app/state spod authUid ani obcej restauracji', async () => {
  await seedEmployeeAccess({ permissions: { can_edit_products: true } })
  await seed([['users/restaurant-b/app/state', {
    suppliers: [{ id: 'foreign' }]
  }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(getDoc(doc(db, 'users/employee-auth/app/state')))
  await assertFails(getDoc(doc(db, 'users/restaurant-b/app/state')))
  await assertFails(updateDoc(doc(db, 'users/employee-auth/app/state'), {
    suppliers: []
  }))
})

test('usunięcie ostatniej hurtowni zapisuje pustą listę i zachowuje resztę app/state', async () => {
  await seedEmployeeAccess({ permissions: { can_edit_products: true } })
  await seed([['users/restaurant-a/app/state', {
    initialized: true,
    suppliers: [{ id: 'supplier-1', name: 'Ostatnia hurtownia' }],
    warehouses: [{ id: 'warehouse-1', name: 'Magazyn' }],
    units: [{ id: 'unit-1', name: 'kg' }],
    fcSettings: { target: 30 }
  }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const stateRef = doc(db, 'users/restaurant-a/app/state')

  await assertSucceeds(updateDoc(stateRef, { suppliers: [] }))
  const snapshot = await assertSucceeds(getDoc(stateRef))

  assert.deepEqual(snapshot.data().suppliers, [])
  assert.deepEqual(snapshot.data().warehouses, [
    { id: 'warehouse-1', name: 'Magazyn' }
  ])
  assert.deepEqual(snapshot.data().units, [{ id: 'unit-1', name: 'kg' }])
  assert.deepEqual(snapshot.data().fcSettings, { target: 30 })
  assert.equal(snapshot.data().initialized, true)
})

test('zablokowane członkostwo traci zapis ustawień', async () => {
  await seedEmployeeAccess({
    status: 'blocked',
    permissions: { can_edit_products: true }
  })
  await seed([['users/restaurant-a/app/state', { suppliers: [] }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(updateDoc(
    doc(db, 'users/restaurant-a/app/state'),
    { suppliers: [{ id: 'supplier-1', name: 'Hurtownia' }] }
  ))
})

test('zmiana profilu uprawnień działa w tej samej sesji Firebase', async () => {
  await seedEmployeeAccess({
    permissions: { can_view_zamawiarka: true }
  })
  await seed([['users/restaurant-a/app/state', { suppliers: [] }]])
  const db = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const stateRef = doc(db, 'users/restaurant-a/app/state')

  await assertFails(updateDoc(stateRef, {
    suppliers: [{ id: 'supplier-1', name: 'Przed zmianą' }]
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      'users/restaurant-a/permissionProfiles/profile-1'
    ), {
      'uprawnienia.can_edit_products': true
    })
  })

  await assertSucceeds(updateDoc(stateRef, {
    suppliers: [{ id: 'supplier-1', name: 'Po zmianie' }]
  }))
})

test('nowe zaproszenie urządzenia nie usuwa już aktywnego urządzenia', async () => {
  await seedOwner()
  await seedEmployeeAccess()
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const sessionPath =
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`

  await assertSucceeds(writeIdentityInvitation({
    db: ownerDb,
    options: {
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))

  const session = await assertSucceeds(getDoc(doc(ownerDb, sessionPath)))
  assert.equal(session.exists(), true)
  assert.equal(session.data().status, 'active')
})

test('usunięcie jednego urządzenia nie zmienia członkostwa ani drugiego urządzenia', async () => {
  const secondAuthTime = AUTH_TIME + 100
  await seedOwner()
  await seedEmployeeAccess()
  await seed([[
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`,
    deviceSessionData({ authTime: secondAuthTime })
  ]])
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const memberRef = doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const membershipBefore = (await getDoc(memberRef)).data()

  await assertSucceeds(deleteDoc(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )))

  assert.deepEqual((await getDoc(memberRef)).data(), membershipBefore)
  assert.equal((await getDoc(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`
  ))).data().status, 'active')
  await assertFails(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-a'
  )))
  await assertSucceeds(getDoc(doc(
    context({
      uid: 'employee-auth',
      email: 'employee@example.com',
      authTime: secondAuthTime
    }).firestore(),
    'restaurants/restaurant-a'
  )))
})

test('aktywny klient wykrywa na żywo usunięcie dokładnie własnej sesji urządzenia', async () => {
  const secondAuthTime = AUTH_TIME + 100
  await seedOwner()
  await seedEmployeeAccess()
  await seed([[
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`,
    deviceSessionData({ authTime: secondAuthTime })
  ]])

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const employeeSessionRef = doc(
    employeeDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )

  let initialSnapshotResolve
  const initialSnapshot = new Promise(resolve => {
    initialSnapshotResolve = resolve
  })
  let removalResolve
  let removalReject
  const removalSnapshot = new Promise((resolve, reject) => {
    removalResolve = resolve
    removalReject = reject
  })
  const timeout = setTimeout(() => {
    removalReject(new Error('Klient nie otrzymał informacji o usunięciu sesji.'))
  }, 5000)
  const unsubscribe = onSnapshot(employeeSessionRef, snapshot => {
    if (snapshot.exists()) {
      initialSnapshotResolve()
      return
    }
    removalResolve()
  }, removalReject)

  try {
    await initialSnapshot
    await assertSucceeds(deleteDoc(doc(
      ownerDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    )))
    await removalSnapshot
  } finally {
    clearTimeout(timeout)
    unsubscribe()
  }

  assert.equal((await getDoc(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ))).exists(), false)
  assert.equal((await getDoc(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`
  ))).data().status, 'active')
})

test('użytkownik usuwa tylko własną bieżącą sesję, a manager nadal usuwa inne urządzenia', async () => {
  const secondAuthTime = AUTH_TIME + 100
  await seedOwner()
  await seedEmployeeAccess()
  await seed([[
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`,
    deviceSessionData({ authTime: secondAuthTime })
  ]])
  await seedEmployeeAccess({
    uid: 'manager-auth',
    employeeId: 'manager-employee',
    profileId: 'manager-profile',
    permissions: { can_manage_employees: true }
  })
  await seedEmployeeAccess({
    uid: 'limited-auth',
    employeeId: 'limited-employee',
    profileId: 'limited-profile',
    permissions: { can_view_schedule: true }
  })
  const sessionPath =
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  const secondSessionPath =
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${secondAuthTime}`
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const memberRef = doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const membershipBefore = (await getDoc(memberRef)).data()
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(deleteDoc(doc(
    context({ uid: 'limited-auth', email: 'limited@example.com' }).firestore(),
    sessionPath
  )))
  await assertFails(deleteDoc(doc(
    employeeDb,
    secondSessionPath
  )))
  await assertSucceeds(deleteDoc(doc(employeeDb, sessionPath)))

  assert.deepEqual((await getDoc(memberRef)).data(), membershipBefore)
  assert.equal((await getDoc(doc(ownerDb, sessionPath))).exists(), false)
  assert.equal((await getDoc(doc(ownerDb, secondSessionPath))).exists(), true)

  await assertSucceeds(deleteDoc(doc(
    context({ uid: 'manager-auth', email: 'manager@example.com' }).firestore(),
    secondSessionPath
  )))
  assert.equal((await getDoc(doc(ownerDb, secondSessionPath))).exists(), false)
})

test('manager widzi na żywo samodzielne usunięcie bieżącego urządzenia pracownika', async () => {
  await seedOwner()
  await seedEmployeeAccess()
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const devicesRef = collection(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth/deviceSessions'
  )

  let initialResolve
  const initialSnapshot = new Promise(resolve => { initialResolve = resolve })
  let removalResolve
  let removalReject
  const removalSnapshot = new Promise((resolve, reject) => {
    removalResolve = resolve
    removalReject = reject
  })
  const timeout = setTimeout(() => {
    removalReject(new Error('Lista managera nie otrzymała aktualizacji urządzeń.'))
  }, 5000)
  const unsubscribe = onSnapshot(devicesRef, snapshot => {
    if (snapshot.size === 1) initialResolve()
    if (snapshot.empty) removalResolve()
  }, removalReject)

  try {
    await initialSnapshot
    await assertSucceeds(deleteDoc(doc(
      employeeDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    )))
    await removalSnapshot
  } finally {
    clearTimeout(timeout)
    unsubscribe()
  }
})

test('wyłączenie konta odcina dostęp przed usunięciem urządzeń i zaproszeń', async () => {
  const tokenHash = 'f'.repeat(64)
  await seedOwner()
  await seedEmployeeAccess()
  await seed(identityInvitationDocuments({
    tokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }))
  await seed([
    ['users/restaurant-a/grafiki/schedule-1', {
      id: 'schedule-1',
      employeeNameSnapshot: 'Jan Testowy'
    }],
    ['users/restaurant-a/grafik_dyspozycyjnosc/availability-1', {
      employeeId: 'employee-1',
      date: '2026-09-10'
    }]
  ])
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const employeeRef = doc(ownerDb, 'users/restaurant-a/employees/employee-1')
  const memberRef = doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  )
  const accessBatch = writeBatch(ownerDb)
  accessBatch.update(employeeRef, { aktywny: false })
  accessBatch.update(memberRef, { status: 'blocked' })
  await assertSucceeds(accessBatch.commit())

  await assertFails(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-a'
  )))

  const cleanupBatch = writeBatch(ownerDb)
  cleanupBatch.delete(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  ))
  cleanupBatch.delete(doc(ownerDb, `identityInvitations/${tokenHash}`))
  cleanupBatch.delete(doc(ownerDb, `activationInvitations/${tokenHash}`))
  cleanupBatch.delete(doc(
    ownerDb,
    'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
  ))
  await assertSucceeds(cleanupBatch.commit())

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${tokenHash}`
    ))).exists(), false)
    assert.equal((await getDoc(doc(
      adminDb,
      'users/restaurant-a/employees/employee-1'
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      'users/restaurant-a/grafiki/schedule-1'
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      'users/restaurant-a/grafik_dyspozycyjnosc/availability-1'
    ))).exists(), true)
  })
})

test('ponowne włączenie konta nie przywraca urządzeń i pozwala utworzyć nowe zaproszenie', async () => {
  await seedOwner()
  await seedEmployeeAccess({ status: 'blocked' })
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    await updateDoc(doc(
      adminDb,
      'users/restaurant-a/employees/employee-1'
    ), { aktywny: false })
    await deleteDoc(doc(
      adminDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))
  })
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const activationBatch = writeBatch(ownerDb)
  activationBatch.update(
    doc(ownerDb, 'users/restaurant-a/employees/employee-1'),
    { aktywny: true }
  )
  activationBatch.update(
    doc(ownerDb, 'restaurants/restaurant-a/members/employee-auth'),
    { status: 'active' }
  )
  await assertSucceeds(activationBatch.commit())

  await assertFails(getDoc(doc(
    context({ uid: 'employee-auth', email: 'employee@example.com' }).firestore(),
    'restaurants/restaurant-a'
  )))
  await assertSucceeds(writeIdentityInvitation({
    db: ownerDb,
    options: {
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth'
    }
  }))
})

test('archiwizacja zachowuje dokument pracownika i historię, ale usuwa dostęp', async () => {
  await seedOwner()
  await seedEmployeeAccess()
  await seed([
    ['users/restaurant-a/grafiki/schedule-history', {
      id: 'schedule-history',
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Testowy'
    }],
    ['users/restaurant-a/orders/order-history', {
      id: 'order-history',
      createdByEmployeeId: 'employee-1'
    }]
  ])
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const archiveBatch = writeBatch(ownerDb)
  archiveBatch.update(
    doc(ownerDb, 'users/restaurant-a/employees/employee-1'),
    { aktywny: false, archived: true, archivedAt: now() }
  )
  archiveBatch.update(
    doc(ownerDb, 'restaurants/restaurant-a/members/employee-auth'),
    { status: 'blocked' }
  )
  await assertSucceeds(archiveBatch.commit())
  await assertSucceeds(deleteDoc(doc(
    ownerDb,
    `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
  )))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    const employee = await getDoc(doc(
      adminDb,
      'users/restaurant-a/employees/employee-1'
    ))
    assert.equal(employee.exists(), true)
    assert.equal(employee.data().aktywny, false)
    assert.equal(employee.data().archived, true)
    assert.equal((await getDoc(doc(
      adminDb,
      'users/restaurant-a/grafiki/schedule-history'
    ))).exists(), true)
    assert.equal((await getDoc(doc(
      adminDb,
      'users/restaurant-a/orders/order-history'
    ))).exists(), true)
  })
})

test('niespójny aktywny i archiwalny pracownik nie uzyskuje dostępu', async () => {
  await seedOwner()
  await seedEmployeeAccess()
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await updateDoc(doc(
      adminContext.firestore(),
      'users/restaurant-a/employees/employee-1'
    ), { aktywny: true, archived: true })
  })
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(getDoc(doc(employeeDb, 'users/restaurant-a/app/state')))
  await assertFails(setDoc(doc(
    employeeDb,
    'users/restaurant-a/cartItems/archived-employee-item'
  ), { quantity: 1 }))
})

test('reset dostępu blokuje wyścig aktywacji, a nowe zaproszenie działa po zakończeniu', async () => {
  const tokenHash = '9'.repeat(64)
  await seedOwner()
  await seedEmployeeAccess({ status: 'blocked' })
  await seed(identityInvitationDocuments({
    tokenHash,
    purpose: 'DEVICE_ENROLLMENT',
    targetAuthUid: 'employee-auth'
  }))
  await seed([['restaurants/restaurant-a/backupControl/restore', {
    operationId: 'restore-with-employees',
    employeeAccessResetInProgress: true,
    employeeAccessResetStarted: true,
    status: 'resetting_access'
  }]])
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()

  await assertFails(acceptIdentityInvitation({
    db: employeeDb,
    tokenHash,
    purpose: 'DEVICE_ENROLLMENT'
  }))

  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    // Przywrócenie odtwarza profil zapisany przy pracowniku, ale pozostawia
    // członkostwo zablokowane i bez urządzeń do czasu nowego zaproszenia.
    await updateDoc(doc(
      adminDb,
      'users/restaurant-a/employees/employee-1'
    ), { permissionProfileId: 'restored-profile' })
    await setDoc(doc(
      adminDb,
      'users/restaurant-a/permissionProfiles/restored-profile'
    ), {
      nazwa: 'Profil odtworzony',
      uprawnienia: { can_view_schedule: true }
    })
    await deleteDoc(doc(
      adminDb,
      'restaurants/restaurant-a/backupControl/restore'
    ))
    await deleteDoc(doc(
      adminDb,
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))
    await deleteDoc(doc(adminDb, `identityInvitations/${tokenHash}`))
    await deleteDoc(doc(adminDb, `activationInvitations/${tokenHash}`))
    await deleteDoc(doc(
      adminDb,
      'restaurants/restaurant-a/identityInvitationSlots/restaurant-a__employee-1'
    ))
  })

  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const rejectedTokenHash = '7'.repeat(64)
  await assertFails(replaceIdentityInvitation({
    db: ownerDb,
    options: {
      tokenHash: rejectedTokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth',
      profileId: null
    },
    restoreMembershipAuthUid: 'employee-auth'
  }))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    assert.equal((await getDoc(doc(
      adminDb,
      'restaurants/restaurant-a/members/employee-auth'
    ))).data().status, 'blocked')
    assert.equal((await getDoc(doc(
      adminDb,
      'users/restaurant-a/employees/employee-1'
    ))).data().permissionProfileId, 'restored-profile')
    assert.equal((await getDoc(doc(
      adminDb,
      `identityInvitations/${rejectedTokenHash}`
    ))).exists(), false)
  })

  const newTokenHash = '8'.repeat(64)
  await assertSucceeds(replaceIdentityInvitation({
    db: ownerDb,
    options: {
      tokenHash: newTokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      targetAuthUid: 'employee-auth',
      profileId: 'restored-profile'
    },
    restoreMembershipAuthUid: 'employee-auth'
  }))
  assert.equal((await getDoc(doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  ))).data().status, 'active')
  assert.equal((await getDoc(doc(
    ownerDb,
    'users/restaurant-a/employees/employee-1'
  ))).data().permissionProfileId, 'restored-profile')
  assert.equal((await getDoc(doc(
    ownerDb,
    'restaurants/restaurant-a/members/employee-auth'
  ))).data().permissionProfileId, 'restored-profile')

  // Samo świadome odblokowanie i wystawienie zaproszenia nie przywraca
  // starego urządzenia. Istniejące konto Auth odzyskuje dostęp dopiero po
  // przyjęciu nowego zaproszenia i utworzeniu nowej sesji urządzenia.
  await assertFails(getDoc(doc(employeeDb, 'users/restaurant-a/app/state')))
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    assert.equal((await getDoc(doc(
      adminContext.firestore(),
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))).exists(), false)
  })

  await assertSucceeds(acceptIdentityInvitation({
    db: employeeDb,
    tokenHash: newTokenHash,
    purpose: 'DEVICE_ENROLLMENT'
  }))
  await assertSucceeds(getDoc(doc(employeeDb, 'users/restaurant-a/app/state')))
})
