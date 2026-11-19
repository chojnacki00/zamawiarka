import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch
} from 'firebase/firestore'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }

const AUTH_TIME = 1700000000
let testEnv

const now = () => Timestamp.now()
const context = ({ uid, email, authTime = AUTH_TIME }) => (
  testEnv.authenticatedContext(uid, {
    email,
    email_verified: true,
    auth_time: authTime
  })
)

const seed = async documents => {
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const batch = writeBatch(adminContext.firestore())
    documents.forEach(([path, data]) => (
      batch.set(doc(adminContext.firestore(), path), data)
    ))
    await batch.commit()
  })
}

const member = ({ uid, employeeId, role = 'employee' }) => ({
  authUid: uid,
  restaurantId: 'restaurant-a',
  employeeId: employeeId || null,
  permissionProfileId: role === 'employee' ? `profile-${employeeId}` : null,
  invitationId: null,
  role,
  status: 'active',
  createdAt: now(),
  acceptedAt: now()
})

const seedOwner = () => seed([
  ['restaurants/restaurant-a', {
    id: 'restaurant-a',
    name: 'Restauracja A',
    ownerAuthUid: 'owner-auth',
    status: 'active'
  }],
  ['restaurants/restaurant-a/members/owner-auth', member({
    uid: 'owner-auth',
    role: 'owner'
  })]
])

const seedEmployee = ({ uid = 'employee-auth', employeeId = 'employee-1' } = {}) => seed([
  ['restaurants/restaurant-a', {
    id: 'restaurant-a',
    name: 'Restauracja A',
    ownerAuthUid: 'owner-auth',
    status: 'active'
  }],
  [`users/restaurant-a/employees/${employeeId}`, {
    imie: 'Jan',
    nazwisko: 'Testowy',
    aktywny: true,
    permissionProfileId: `profile-${employeeId}`
  }],
  [`users/restaurant-a/permissionProfiles/profile-${employeeId}`, {
    nazwa: 'Pracownik',
    uprawnienia: {}
  }],
  [`restaurants/restaurant-a/members/${uid}`, member({ uid, employeeId })],
  [`restaurants/restaurant-a/members/${uid}/deviceSessions/${AUTH_TIME}`, {
    deviceId: `device-${uid}`,
    restaurantId: 'restaurant-a',
    employeeId,
    authUid: uid,
    deviceName: 'Telefon testowy',
    platform: 'Emulator',
    authTime: AUTH_TIME,
    status: 'active',
    addedAt: now(),
    lastActiveAt: now(),
    approvedAt: now(),
    approvedByAuthUid: 'owner-auth',
    invitationId: 'seed',
    disconnectedAt: null,
    disconnectedByAuthUid: null
  }]
])

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: emulatorConfig.projectId,
    firestore: {
      host: emulatorConfig.host,
      port: emulatorConfig.firestorePort,
      rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8')
    }
  })
})

beforeEach(async () => testEnv.clearFirestore())
after(async () => testEnv.cleanup())

test('subskrypcja push należy wyłącznie do własnej bieżącej sesji', async () => {
  await seedEmployee()
  await seedEmployee({ uid: 'other-auth', employeeId: 'employee-2' })
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const path =
    'restaurants/restaurant-a/members/employee-auth/notificationSubscriptions/device-employee-auth'
  assert.equal((await assertSucceeds(getDoc(doc(employeeDb, path)))).exists(), false)
  const subscription = {
    authUid: 'employee-auth',
    restaurantId: 'restaurant-a',
    employeeId: 'employee-1',
    deviceId: 'device-employee-auth',
    installationId: 'device-employee-auth',
    sessionId: String(AUTH_TIME),
    authTime: AUTH_TIME,
    principal: 'employee',
    endpoint: 'https://push.example/current',
    expirationTime: null,
    keys: { p256dh: 'public-key', auth: 'auth-key' },
    preferences: {
      schedulePublished: true,
      availabilityPeriodOpened: true
    },
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  }
  await assertSucceeds(setDoc(doc(employeeDb, path), subscription))
  await assertSucceeds(getDoc(doc(employeeDb, path)))
  await assertSucceeds(updateDoc(doc(employeeDb, path), {
    preferences: {
      schedulePublished: false,
      availabilityPeriodOpened: true
    },
    updatedAt: now()
  }))

  const stalePath =
    'restaurants/restaurant-a/members/employee-auth/notificationSubscriptions/other-device'
  await seed([[stalePath, {
    ...subscription,
    deviceId: 'other-device',
    installationId: 'other-device',
    endpoint: 'https://push.example/other'
  }]])
  await assertFails(getDoc(doc(employeeDb, stalePath)))
  await assertFails(deleteDoc(doc(employeeDb, stalePath)))

  const otherDb = context({
    uid: 'other-auth',
    email: 'other@example.com'
  }).firestore()
  await assertFails(getDoc(doc(otherDb, path)))
  await assertFails(deleteDoc(doc(otherDb, path)))
  await assertSucceeds(deleteDoc(doc(employeeDb, path)))
})

test('administrator zapisuje własną instalację bez pracowniczej sesji urządzenia', async () => {
  await seedOwner()
  await seedEmployee({ uid: 'manager-auth', employeeId: 'manager-1' })
  const ownerDb = context({
    uid: 'owner-auth',
    email: 'owner@example.com'
  }).firestore()
  const path =
    'restaurants/restaurant-a/members/owner-auth/notificationSubscriptions/owner-installation-a'
  assert.equal((await assertSucceeds(getDoc(doc(ownerDb, path)))).exists(), false)
  const subscription = {
    authUid: 'owner-auth',
    restaurantId: 'restaurant-a',
    employeeId: null,
    deviceId: 'owner-installation-a',
    installationId: 'owner-installation-a',
    sessionId: null,
    authTime: null,
    principal: 'owner',
    endpoint: 'https://push.example/owner',
    expirationTime: null,
    keys: { p256dh: 'public-key', auth: 'auth-key' },
    preferences: {
      schedulePublished: true,
      availabilityPeriodOpened: false
    },
    status: 'active',
    createdAt: now(),
    updatedAt: now()
  }
  await assertSucceeds(setDoc(doc(ownerDb, path), subscription))
  await assertSucceeds(getDoc(doc(ownerDb, path)))

  const managerDb = context({
    uid: 'manager-auth',
    email: 'manager@example.com'
  }).firestore()
  await assertFails(getDoc(doc(managerDb, path)))
  await assertFails(setDoc(doc(managerDb,
    'restaurants/restaurant-a/members/manager-auth/notificationSubscriptions/owner-forged'
  ), {
    ...subscription,
    authUid: 'manager-auth',
    deviceId: 'owner-forged',
    installationId: 'owner-forged'
  }))

  await seed([[
    'restaurants/restaurant-b/members/owner-auth',
    { ...member({ uid: 'owner-auth', role: 'owner' }), restaurantId: 'restaurant-b' }
  ]])
  await assertFails(setDoc(doc(ownerDb,
    'restaurants/restaurant-b/members/owner-auth/notificationSubscriptions/owner-installation-a'
  ), subscription))
})

test('historię czyta odbiorca bez aktywnego push i zmienia wyłącznie readAt', async () => {
  await seedEmployee()
  await seedEmployee({ uid: 'other-auth', employeeId: 'employee-2' })
  const path = 'restaurants/restaurant-a/members/employee-auth/notifications/event-1'
  await seed([[path, {
    id: 'event-1',
    eventId: 'event-1',
    restaurantId: 'restaurant-a',
    authUid: 'employee-auth',
    employeeId: 'employee-1',
    type: 'schedule_published',
    title: 'Opublikowano nowy grafik',
    body: 'Sprawdź swój opublikowany grafik.',
    target: { name: 'published_schedule', scheduleId: 'schedule-1' },
    createdAt: now(),
    readAt: null
  }]])
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const otherDb = context({
    uid: 'other-auth',
    email: 'other@example.com'
  }).firestore()
  await assertSucceeds(getDoc(doc(employeeDb, path)))
  await assertFails(getDoc(doc(otherDb, path)))
  await assertSucceeds(updateDoc(doc(employeeDb, path), { readAt: now() }))
  await assertFails(updateDoc(doc(employeeDb, path), { title: 'Zmieniony' }))
  await assertFails(setDoc(doc(employeeDb, `${path}-forged`), {
    title: 'Fałszywe powiadomienie'
  }))
  await assertFails(deleteDoc(doc(otherDb, path)))
  await assertSucceeds(deleteDoc(doc(employeeDb, path)))
})

test('lokalna blokada PIN nie blokuje bezpośredniego SDK, dopóki sesja urządzenia jest aktywna', async () => {
  await seedEmployee()
  const path =
    'restaurants/restaurant-a/members/employee-auth/notifications/pin-boundary'
  await seed([[path, {
    id: 'pin-boundary',
    eventId: 'pin-boundary',
    restaurantId: 'restaurant-a',
    authUid: 'employee-auth',
    employeeId: 'employee-1',
    type: 'schedule_published',
    title: 'Opublikowano nowy grafik',
    body: 'Sprawdź swój opublikowany grafik.',
    target: { name: 'published_schedule', scheduleId: 'schedule-1' },
    createdAt: now(),
    readAt: null
  }]])

  // PIN jest stanem wyłącznie lokalnego interfejsu. Nie trafia do tokenu Auth
  // ani do reguł Firestore, więc sam nie unieważnia istniejącej sesji.
  const localApplicationState = { isPinLocked: true }
  assert.equal(localApplicationState.isPinLocked, true)

  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const notificationRef = doc(employeeDb, path)

  await assertSucceeds(getDoc(notificationRef))
  await assertSucceeds(updateDoc(notificationRef, { readAt: now() }))

  // Granicą serwerową jest zatwierdzona sesja urządzenia związana z auth_time.
  // Po jej usunięciu ten sam token nie ma już dostępu mimo niezmienionej sesji Auth.
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    await deleteDoc(doc(
      adminContext.firestore(),
      `restaurants/restaurant-a/members/employee-auth/deviceSessions/${AUTH_TIME}`
    ))
  })

  await assertFails(getDoc(notificationRef))
  await assertFails(updateDoc(notificationRef, { readAt: now() }))
})

test('użytkownik zapisuje znacznik czyszczenia wyłącznie własnej historii', async () => {
  await seedEmployee()
  await seedEmployee({ uid: 'other-auth', employeeId: 'employee-2' })
  const employeeDb = context({
    uid: 'employee-auth',
    email: 'employee@example.com'
  }).firestore()
  const otherDb = context({
    uid: 'other-auth',
    email: 'other@example.com'
  }).firestore()
  const statePath =
    'restaurants/restaurant-a/members/employee-auth/notificationState/history'
  await assertSucceeds(setDoc(doc(employeeDb, statePath), {
    clearedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }))
  await assertSucceeds(getDoc(doc(employeeDb, statePath)))
  await assertFails(getDoc(doc(otherDb, statePath)))
  await assertFails(setDoc(doc(otherDb, statePath), {
    clearedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }))
  await assertFails(setDoc(doc(employeeDb, statePath), {
    clearedAt: now(),
    updatedAt: now(),
    subscriptionsDeleted: true
  }))
  await assertFails(deleteDoc(doc(employeeDb, statePath)))
})

test('pierwsza publikacja wymaga atomowego zdarzenia', async () => {
  await seedOwner()
  await seed([['users/restaurant-a/grafiki/schedule-1', {
    id: 'schedule-1',
    publicationStatus: 'unpublished',
    publishedRevision: 0
  }]])
  const ownerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const scheduleRef = doc(ownerDb, 'users/restaurant-a/grafiki/schedule-1')
  await assertFails(updateDoc(scheduleRef, {
    publicationStatus: 'published',
    publishedRevision: 1
  }))
  const eventId = 'schedule_published__schedule-1__1'
  const invalidBatch = writeBatch(ownerDb)
  invalidBatch.update(scheduleRef, {
    publicationStatus: 'published',
    publishedRevision: 1,
    notificationPublicationSequence: 1,
    notificationPublicationEventId: eventId
  })
  invalidBatch.set(doc(ownerDb,
    `restaurants/restaurant-a/notificationEvents/${eventId}`
  ), {
    id: eventId,
    restaurantId: 'restaurant-a',
    type: 'schedule_published',
    sourceId: 'schedule-1',
    sourceRevision: 1,
    title: 'Nieprawidłowe zdarzenie',
    body: 'Sprawdź swój opublikowany grafik.',
    target: { name: 'published_schedule', scheduleId: 'schedule-1' },
    status: 'pending',
    createdAt: serverTimestamp(),
    createdByAuthUid: 'owner-auth'
  })
  await assertFails(invalidBatch.commit())
  assert.equal((await getDoc(scheduleRef)).data().publicationStatus, 'unpublished')

  const batch = writeBatch(ownerDb)
  batch.update(scheduleRef, {
    publicationStatus: 'published',
    publishedRevision: 1,
    notificationPublicationSequence: 1,
    notificationPublicationEventId: eventId
  })
  batch.set(doc(ownerDb, `restaurants/restaurant-a/notificationEvents/${eventId}`), {
    id: eventId,
    restaurantId: 'restaurant-a',
    type: 'schedule_published',
    sourceId: 'schedule-1',
    sourceRevision: 1,
    title: 'Opublikowano grafik',
    body: 'Sprawdź swój opublikowany grafik.',
    target: { name: 'published_schedule', scheduleId: 'schedule-1' },
    status: 'pending',
    createdAt: serverTimestamp(),
    createdByAuthUid: 'owner-auth'
  })
  await assertSucceeds(batch.commit())
  await assertSucceeds(updateDoc(scheduleRef, {
    workingRevision: 2
  }))
})

test('wycofanie i ponowna publikacja tworzą nową tożsamość niezależnie od preferencji push', async () => {
  await seedOwner()
  const ownerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()

  for (const [suffix, pushEnabled] of [
    ['push-on', true],
    ['push-off', false]
  ]) {
    const scheduleId = `schedule-${suffix}`
    const schedulePath = `users/restaurant-a/grafiki/${scheduleId}`
    const firstEventId = `schedule_published__${scheduleId}__1`
    const secondEventId = `schedule_published__${scheduleId}__2`
    const firstEventPath = `restaurants/restaurant-a/notificationEvents/${firstEventId}`
    const secondEventPath = `restaurants/restaurant-a/notificationEvents/${secondEventId}`
    await seed([
      [schedulePath, {
        id: scheduleId,
        publicationStatus: 'unpublished',
        publishedRevision: 0
      }],
      [`restaurants/restaurant-a/members/recipient-${suffix}`, member({
        uid: `recipient-${suffix}`,
        employeeId: `employee-${suffix}`
      })],
      [`restaurants/restaurant-a/members/recipient-${suffix}/notificationSubscriptions/device-${suffix}`, {
        status: pushEnabled ? 'active' : 'disabled',
        pushEnabled,
        preferences: {
          schedulePublished: pushEnabled,
          availabilityPeriodOpened: true
        }
      }]
    ])
    const scheduleRef = doc(ownerDb, schedulePath)
    const firstEventRef = doc(ownerDb, firstEventPath)
    const secondEventRef = doc(ownerDb, secondEventPath)
    const eventData = ({ id, sourceRevision, title }) => ({
      id,
      restaurantId: 'restaurant-a',
      type: 'schedule_published',
      sourceId: scheduleId,
      sourceRevision,
      title,
      body: 'Sprawdź swój opublikowany grafik.',
      target: { name: 'published_schedule', scheduleId },
      status: 'pending',
      createdAt: serverTimestamp(),
      createdByAuthUid: 'owner-auth'
    })

    const firstPublication = writeBatch(ownerDb)
    firstPublication.update(scheduleRef, {
      publicationStatus: 'published',
      publishedRevision: 1,
      notificationPublicationSequence: 1,
      notificationPublicationEventId: firstEventId
    })
    firstPublication.set(firstEventRef, eventData({
      id: firstEventId,
      sourceRevision: 1,
      title: 'Opublikowano grafik'
    }))
    await assertSucceeds(firstPublication.commit())
    await assertSucceeds(getDoc(firstEventRef))
    const recipientDb = context({
      uid: `recipient-${suffix}`,
      email: `recipient-${suffix}@example.com`
    }).firestore()
    await assertFails(getDoc(doc(recipientDb, firstEventPath)))

    await assertSucceeds(updateDoc(scheduleRef, {
      publicationStatus: 'unpublished',
      publishedRevision: 0
    }))

    const secondPublication = writeBatch(ownerDb)
    secondPublication.update(scheduleRef, {
      publicationStatus: 'published',
      publishedRevision: 1,
      notificationPublicationSequence: 2,
      notificationPublicationEventId: secondEventId
    })
    secondPublication.set(secondEventRef, eventData({
      id: secondEventId,
      sourceRevision: 2,
      title: 'Ponownie opublikowano grafik'
    }))
    await assertSucceeds(secondPublication.commit())
    await assertSucceeds(getDoc(secondEventRef))

    const duplicateRequest = writeBatch(ownerDb)
    duplicateRequest.update(scheduleRef, {
      publicationStatus: 'published',
      publishedRevision: 1,
      notificationPublicationSequence: 2,
      notificationPublicationEventId: secondEventId
    })
    duplicateRequest.set(secondEventRef, eventData({
      id: secondEventId,
      sourceRevision: 2,
      title: 'Ponownie opublikowano grafik'
    }))
    await assertFails(duplicateRequest.commit())
    const storedSchedule = (await getDoc(scheduleRef)).data()
    assert.equal(storedSchedule.publicationStatus, 'published')
    assert.equal(storedSchedule.notificationPublicationSequence, 2)
  }
})

test('stare zdarzenie grafiku oznacza kolejną publikację bez nadpisywania historii', async () => {
  await seedOwner()
  const scheduleId = 'legacy-schedule'
  const legacyEventId = `schedule_published__${scheduleId}`
  const nextEventId = `schedule_published__${scheduleId}__1`
  await seed([
    [`users/restaurant-a/grafiki/${scheduleId}`, {
      id: scheduleId,
      publicationStatus: 'unpublished',
      publishedRevision: 0
    }],
    [`restaurants/restaurant-a/notificationEvents/${legacyEventId}`, {
      id: legacyEventId,
      restaurantId: 'restaurant-a',
      type: 'schedule_published',
      sourceId: scheduleId,
      sourceRevision: 1,
      title: 'Opublikowano nowy grafik',
      body: 'Sprawdź swój opublikowany grafik.',
      target: { name: 'published_schedule', scheduleId },
      status: 'processed',
      createdAt: now(),
      createdByAuthUid: 'owner-auth'
    }]
  ])
  const ownerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const batch = writeBatch(ownerDb)
  batch.update(doc(ownerDb, `users/restaurant-a/grafiki/${scheduleId}`), {
    publicationStatus: 'published',
    publishedRevision: 1,
    notificationPublicationSequence: 1,
    notificationPublicationEventId: nextEventId
  })
  batch.set(doc(ownerDb, `restaurants/restaurant-a/notificationEvents/${nextEventId}`), {
    id: nextEventId,
    restaurantId: 'restaurant-a',
    type: 'schedule_published',
    sourceId: scheduleId,
    sourceRevision: 1,
    title: 'Ponownie opublikowano grafik',
    body: 'Sprawdź swój opublikowany grafik.',
    target: { name: 'published_schedule', scheduleId },
    status: 'pending',
    createdAt: serverTimestamp(),
    createdByAuthUid: 'owner-auth'
  })
  await assertSucceeds(batch.commit())
  assert.equal((await getDoc(doc(ownerDb,
    `restaurants/restaurant-a/notificationEvents/${legacyEventId}`
  ))).exists(), true)
})

test('otwarcie okresu wymaga zdarzenia kolejnej sekwencji', async () => {
  await seedOwner()
  await seed([['users/restaurant-a/grafik_okresy_dyspozycji/period-1', {
    id: 'period-1',
    status: 'draft',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31'
  }]])
  const ownerDb = context({ uid: 'owner-auth', email: 'owner@example.com' }).firestore()
  const periodRef = doc(
    ownerDb,
    'users/restaurant-a/grafik_okresy_dyspozycji/period-1'
  )
  const eventId = 'availability_period_opened__period-1__1'
  await assertFails(updateDoc(periodRef, {
    status: 'open',
    notificationOpenSequence: 1,
    notificationOpenEventId: eventId
  }))
  const mismatchedRangeBatch = writeBatch(ownerDb)
  mismatchedRangeBatch.update(periodRef, {
    status: 'open',
    notificationOpenSequence: 1,
    notificationOpenEventId: eventId
  })
  mismatchedRangeBatch.set(doc(
    ownerDb,
    `restaurants/restaurant-a/notificationEvents/${eventId}`
  ), {
    id: eventId,
    restaurantId: 'restaurant-a',
    type: 'availability_period_opened',
    sourceId: 'period-1',
    sourceRevision: 1,
    title: 'Otwarto okres dyspozycji',
    body: '',
    dateRange: {
      dateFrom: '2026-12-02',
      dateTo: '2026-12-31'
    },
    target: { name: 'availability_period', periodId: 'period-1' },
    status: 'pending',
    createdAt: serverTimestamp(),
    createdByAuthUid: 'owner-auth'
  })
  await assertFails(mismatchedRangeBatch.commit())
  const batch = writeBatch(ownerDb)
  batch.update(periodRef, {
    status: 'open',
    notificationOpenSequence: 1,
    notificationOpenEventId: eventId
  })
  batch.set(doc(ownerDb, `restaurants/restaurant-a/notificationEvents/${eventId}`), {
    id: eventId,
    restaurantId: 'restaurant-a',
    type: 'availability_period_opened',
    sourceId: 'period-1',
    sourceRevision: 1,
    title: 'Otwarto okres dyspozycji',
    body: '',
    dateRange: {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31'
    },
    target: { name: 'availability_period', periodId: 'period-1' },
    status: 'pending',
    createdAt: serverTimestamp(),
    createdByAuthUid: 'owner-auth'
  })
  await assertSucceeds(batch.commit())
})
