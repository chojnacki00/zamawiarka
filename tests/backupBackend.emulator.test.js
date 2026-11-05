import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteApp as deleteClientApp, initializeApp } from 'firebase/app'
import {
  applyActionCode,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification
} from 'firebase/auth'
import {
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  setDoc,
  Timestamp
} from 'firebase/firestore'
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable
} from 'firebase/functions'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }
import {
  buildPublishedCalendarIndex,
  getEmployeePublishedShifts,
  mergePublishedCalendarMonth
} from '../src/utils/publishedScheduleCalendar.js'
import {
  hydratePlanningContext
} from '../src/utils/schedulePlanningContext.js'
import {
  buildScheduleGeneratorPreviewInput
} from '../src/utils/scheduleGeneratorPreview.js'
import {
  generateScheduleProposal
} from '../src/domain/scheduleGenerator/index.js'

const requireFromFunctions = createRequire(
  new URL('../functions/package.json', import.meta.url)
)
const {
  deleteApp: deleteAdminApp,
  initializeApp: initializeAdminApp
} = requireFromFunctions('firebase-admin/app')
const { getFirestore: getAdminFirestore } = requireFromFunctions(
  'firebase-admin/firestore'
)
const { HttpsError } = requireFromFunctions('firebase-functions/v2/https')
const {
  acquireRecoveryLease,
  assertFreshOwner,
  cleanupCompletedBackupOperations,
  createBackupHandlers,
  guardedOperationTransaction
} = requireFromFunctions('./backupService.js')
const {
  MAX_BACKUP_FILE_BYTES,
  backupUtf8ByteLength,
  calculateBackupDigest,
  createBackupFile,
  createModule,
  validateBackupFile
} = requireFromFunctions('./backupDomain.js')

let rulesEnv
let appCounter = 0
const apps = []
const adminApps = []
const restaurantId = 'backup-restaurant'

const createDirectBackend = ({
  failAfterBatches = null,
  abruptAfterBatches = null,
  failRollbackAfterBatches = null,
  failRecoveryAfterBatches = null
} = {}) => {
  appCounter += 1
  const app = initializeAdminApp({
    projectId: emulatorConfig.projectId
  }, `backup-admin-${appCounter}`)
  adminApps.push(app)
  const db = getAdminFirestore(app)
  return {
    app,
    db,
    handlers: createBackupHandlers({
      db,
      HttpsError,
      projectId: emulatorConfig.projectId,
      testHooks: {
        failAfterBatches,
        abruptAfterBatches,
        failRollbackAfterBatches,
        failRecoveryAfterBatches
      }
    })
  }
}

const createDirectRequest = ({
  uid,
  data,
  authTime = Math.floor(Date.now() / 1000)
}) => ({
  auth: {
    uid,
    token: {
      auth_time: authTime,
      email_verified: true
    }
  },
  data
})

const createOversizedBackup = () => {
  const records = Array.from({ length: 32 }, (_, index) => ({
    id: `oversized-${index}`,
    data: { note: '' }
  }))
  const backup = createBackupFile({
    restaurantId,
    projectId: emulatorConfig.projectId,
    modules: {
      products: createModule({
        key: 'products',
        sourceCollection: 'towary',
        records
      })
    }
  })
  let remaining = MAX_BACKUP_FILE_BYTES + 1 - backupUtf8ByteLength(backup)
  backup.modules.products.records.forEach(record => {
    const added = Math.min(800_000, Math.max(0, remaining))
    record.data.note = 'x'.repeat(added)
    remaining -= added
  })
  assert.equal(remaining, 0)
  backup.integrity.digest = calculateBackupDigest(backup)
  return backup
}

const selectBackupModules = (backup, moduleKeys) => {
  const selected = structuredClone(backup)
  selected.modules = Object.fromEntries(moduleKeys.map(moduleKey => [
    moduleKey,
    selected.modules[moduleKey]
  ]))
  selected.scope.includedModules = [...moduleKeys]
  selected.integrity.digest = calculateBackupDigest(selected)
  return selected
}

const backupRefs = (db, operationId) => ({
  lockRef: db.collection('restaurants').doc(restaurantId)
    .collection('backupControl').doc('restore'),
  operationRef: id => db.collection('restaurants').doc(restaurantId)
    .collection('backupOperations').doc(id || operationId)
})

const clearAuthEmulator = async () => {
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/accounts`,
    { method: 'DELETE' }
  )
  assert.equal(response.ok, true)
}

const createVerifiedClient = async ({ role = 'owner', suffix = 'owner' } = {}) => {
  appCounter += 1
  const app = initializeApp({
    apiKey: 'demo-api-key',
    projectId: emulatorConfig.projectId,
    authDomain: `${emulatorConfig.projectId}.firebaseapp.com`,
    appId: `backup-${appCounter}`
  }, `backup-${appCounter}`)
  const auth = getAuth(app)
  connectAuthEmulator(
    auth,
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}`,
    { disableWarnings: true }
  )
  const credential = await createUserWithEmailAndPassword(
    auth,
    `${suffix}-${appCounter}@example.test`,
    'Testowe-haslo-123'
  )
  await sendEmailVerification(credential.user)
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/oobCodes`
  )
  const codes = (await response.json()).oobCodes || []
  const code = codes.find(item => (
    item.requestType === 'VERIFY_EMAIL' && item.email === credential.user.email
  ))?.oobCode
  assert.ok(code)
  await applyActionCode(auth, code)
  await credential.user.reload()
  await credential.user.getIdToken(true)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, emulatorConfig.host, emulatorConfig.firestorePort)
  const functions = getFunctions(app, 'europe-west1')
  connectFunctionsEmulator(
    functions,
    emulatorConfig.host,
    emulatorConfig.functionsPort
  )
  apps.push(app)
  await seed([[
    `restaurants/${restaurantId}/members/${credential.user.uid}`,
    {
      authUid: credential.user.uid,
      restaurantId,
      role,
      status: 'active',
      employeeId: role === 'owner' ? null : 'manager-employee',
      permissionProfileId: role === 'owner' ? null : 'manager-profile'
    }
  ]])
  return {
    auth,
    db,
    user: credential.user,
    createBackup: httpsCallable(functions, 'createRestaurantBackup'),
    previewBackup: httpsCallable(functions, 'previewRestaurantBackup'),
    restoreBackup: httpsCallable(functions, 'restoreRestaurantBackup'),
    recoverBackup: httpsCallable(functions, 'recoverRestaurantBackup')
  }
}

const seed = async documents => {
  await rulesEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore()
    await Promise.all(documents.map(([path, data]) => setDoc(doc(db, path), data)))
  })
}

const readAdmin = async path => {
  let snapshot
  await rulesEnv.withSecurityRulesDisabled(async context => {
    snapshot = await getDoc(doc(context.firestore(), path))
  })
  return snapshot
}

const readAdminCollection = async path => {
  let snapshots = []
  await rulesEnv.withSecurityRulesDisabled(async context => {
    const snapshot = await context.firestore().collection(path).get()
    snapshots = snapshot.docs.map(document => ({
      id: document.id,
      ...document.data()
    }))
  })
  return snapshots
}

const deleteAdmin = async path => {
  await rulesEnv.withSecurityRulesDisabled(async context => {
    await deleteDoc(doc(context.firestore(), path))
  })
}

const replaceAdminCollection = async ({ db, path, documents }) => {
  const collectionRef = db.collection(path)
  const current = await collectionRef.get()
  const operations = [
    ...current.docs.map(snapshot => ({ type: 'delete', ref: snapshot.ref })),
    ...documents.map(({ id, data }) => ({
      type: 'set',
      ref: collectionRef.doc(id),
      data
    }))
  ]
  for (let offset = 0; offset < operations.length; offset += 400) {
    const batch = db.batch()
    operations.slice(offset, offset + 400).forEach(operation => {
      if (operation.type === 'delete') batch.delete(operation.ref)
      else batch.set(operation.ref, operation.data)
    })
    await batch.commit()
  }
}

const seedCompleteApplication = async ownerUid => {
  const timestamp = Timestamp.fromMillis(Date.UTC(2026, 9, 20, 10, 0))
  await seed([
    [`restaurants/${restaurantId}/members/linked-employee-auth`, {
      authUid: 'linked-employee-auth',
      restaurantId,
      role: 'employee',
      status: 'active',
      employeeId: 'employee-1',
      permissionProfileId: 'schedule-profile'
    }],
    [`restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`, {
      status: 'active',
      employeeId: 'employee-1',
      authUid: 'linked-employee-auth'
    }],
    [`restaurants/${restaurantId}/members/linked-employee-auth/notificationSubscriptions/install-1`, {
      status: 'active',
      endpointHash: 'local-test-only'
    }],
    [`restaurants/${restaurantId}/members/linked-employee-auth/notifications/history-1`, {
      type: 'schedule_published',
      readAt: null
    }],
    [`restaurants/${restaurantId}/invitations/invitation-1`, {
      employeeId: 'employee-1',
      status: 'active'
    }],
    [`restaurants/${restaurantId}/notificationEvents/event-1`, {
      type: 'schedule_published',
      status: 'processed'
    }],
    [`users/${restaurantId}/app/state`, {
      suppliers: [{ id: 1, name: 'Hurtownia' }],
      warehouses: [{ id: 2, name: 'Magazyn' }],
      units: [{ id: 3, name: 'kg' }],
      categories: [{ id: 4, name: 'Warzywa' }],
      orderTimings: [{ id: 5, name: 'Poniedziałek' }],
      whoOrders: [{ id: 6, name: 'Kuchnia' }],
      fcSettings: { target: 25 },
      dishCategories: [{ id: 'menu', name: 'Dania' }]
    }],
    [`users/${restaurantId}/towary/product-1`, {
      id: 'product-1',
      name: 'Pomidor',
      supplier: 'Hurtownia',
      warehouse: 'Magazyn',
      unit: 'kg',
      categories: ['Warzywa'],
      orderTimings: ['Poniedziałek'],
      whoOrders: ['Kuchnia'],
      netPrice: '',
      vat: 0
    }],
    [`users/${restaurantId}/orders/order-1`, {
      id: 'order-1',
      supplier: 'Hurtownia',
      total: 0,
      items: [{ id: 'product-1', qty: 2 }]
    }],
    [`users/${restaurantId}/cartItems/product-1`, { qty: 7 }],
    [`users/${restaurantId}/menuItems/dish-1`, { name: 'Danie testowe' }],
    [`users/${restaurantId}/positions/cook`, {
      id: 'cook', nazwa: 'Kucharz', active: true, displayOrder: 1
    }],
    [`users/${restaurantId}/employeeGroups/kitchen`, {
      id: 'kitchen', name: 'Kuchnia', active: true
    }],
    [`users/${restaurantId}/grafik_profile_zatrudnienia/full-time`, {
      id: 'full-time', name: 'Pełny etat', targetHours: { applies: true, value: 40 }
    }],
    [`users/${restaurantId}/employees/employee-1`, {
      id: 'employee-1',
      imie: 'Ala',
      nazwisko: 'Testowa',
      aktywny: true,
      permissionProfileId: 'schedule-profile',
      pin: '1234',
      employeeGroupIds: ['kitchen'],
      employmentProfileId: 'full-time',
      employmentPercentage: 100,
      positionAssignments: [{ positionId: 'cook', competencyStars: 5 }],
      schedulePositionIds: ['cook'],
      scheduleCompetencyStars: [5],
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/scheduleEmployees/employee-1`, {
      id: 'employee-1',
      employeeId: 'employee-1',
      imie: 'Ala',
      nazwisko: 'Testowa',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: ['cook'],
      competencyStars: [5],
      employeeGroupIds: ['kitchen'],
      employmentProfileId: 'full-time',
      employmentPercentage: 100,
      schemaVersion: 1,
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/permissionProfiles/schedule-profile`, {
      name: 'Grafik',
      uprawnienia: { can_view_schedule: true }
    }],
    [`users/${restaurantId}/grafik_ustawienia/generator`, {
      useEmploymentProfiles: true,
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/scheduleDemandModels/model-1`, {
      id: 'model-1',
      name: 'Model',
      days: {
        monday: [{
          id: 'slot', positionId: 'cook', from: '10:00', to: '18:00', requiredPeople: 1
        }]
      }
    }],
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-1`, {
      name: 'Okres',
      dateFrom: '2026-10-05',
      dateTo: '2026-10-05',
      status: 'closed',
      demandModelId: 'model-1',
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/dyspozycje_dni/2026-10-05`, {
      id: '2026-10-05',
      date: '2026-10-05',
      sourcePeriodId: 'period-1',
      demandModelId: 'model-1',
      demandModelSnapshot: { id: 'model-1', name: 'Model' }
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc/employee-1_2026-10-05`, {
      employeeId: 'employee-1',
      date: '2026-10-05',
      periodId: 'period-1',
      type: 'full',
      effectiveSource: 'employee',
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc_wersje/2026-10-05`, {
      date: '2026-10-05', version: 2, updatedAt: timestamp
    }],
    [`users/${restaurantId}/grafiki/schedule-1`, {
      id: 'schedule-1',
      name: 'Grafik testowy',
      dateFrom: '2026-10-05',
      dateTo: '2026-10-05',
      employeeOrder: ['employee-1'],
      workingRevision: 3,
      publishedRevision: 1,
      publicationStatus: 'published',
      planningContextVersion: 3,
      planningContextDocumentsCount: 4,
      planningContextCollection: 'grafik_aktualizacje',
      createdByAuthUid: ownerUid,
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/grafik_dni/2026-10-05`, {
      id: '2026-10-05',
      date: '2026-10-05',
      scheduleId: 'schedule-1',
      workingRevision: 3,
      publishedRevision: 1,
      workingShifts: [{
        id: 'shift-1', employeeId: null, positionId: 'cook',
        employeeNameSnapshot: null, positionNameSnapshot: 'Kucharz',
        from: '10:00', to: '18:00', assignmentSource: null
      }],
      publishedShifts: [{
        id: 'shift-1', employeeId: 'employee-1', positionId: 'cook',
        employeeNameSnapshot: 'Ala Testowa', positionNameSnapshot: 'Kucharz',
        from: '10:00', to: '18:00', assignmentSource: 'AUTO'
      }],
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/grafik_aktualizacje/schedule-1__planning__meta`, {
      scheduleId: 'schedule-1',
      recordType: 'planning_context',
      contextType: 'meta',
      planningContextVersion: 3,
      defaultAvailability: { type: 'full', source: 'default' },
      generatorSettings: { useEmploymentProfiles: false },
      employeesCount: 1,
      positionsCount: 1,
      employmentProfilesCount: 0,
      availabilityDaysCount: 1
    }],
    [`users/${restaurantId}/grafik_aktualizacje/schedule-1__planning__employee__employee-1`, {
      scheduleId: 'schedule-1',
      recordType: 'planning_context',
      contextType: 'employee',
      planningContextVersion: 3,
      employee: {
        id: 'employee-1',
        employeeId: 'employee-1',
        imie: 'Ala',
        nazwisko: 'Testowa',
        fullNameSnapshot: 'Ala Testowa',
        aktywny: true,
        positionAssignments: [{ positionId: 'cook', competencyStars: 5 }],
        employmentProfileId: null,
        employmentPercentage: null,
        individualScheduleSettings: {},
        effectiveEmploymentRules: null
      }
    }],
    [`users/${restaurantId}/grafik_aktualizacje/schedule-1__planning__position__cook`, {
      scheduleId: 'schedule-1',
      recordType: 'planning_context',
      contextType: 'position',
      planningContextVersion: 3,
      position: {
        id: 'cook',
        positionId: 'cook',
        nazwa: 'Kucharz',
        scheduleColor: '#22c55e',
        displayOrder: 1,
        active: true
      }
    }],
    [`users/${restaurantId}/grafik_aktualizacje/schedule-1__planning__availability_day__2026-10-05`, {
      scheduleId: 'schedule-1',
      recordType: 'planning_context',
      contextType: 'availability_day',
      planningContextVersion: 3,
      date: '2026-10-05',
      entries: []
    }],
    [`users/${restaurantId}/grafiki_opublikowane/schedule-1`, {
      id: 'schedule-1',
      scheduleId: 'schedule-1',
      name: 'Grafik testowy',
      dateFrom: '2026-10-05',
      dateTo: '2026-10-05',
      publicationStatus: 'published',
      publishedUntil: '2026-10-05',
      publishedDaysCount: 1,
      publishedRevision: 1,
      publishedAt: timestamp,
      lastPublishedAt: timestamp,
      schemaVersion: 1,
      updatedAt: timestamp
    }],
    [`users/${restaurantId}/grafik_opublikowane_dni/2026-10-05`, {
      id: '2026-10-05',
      date: '2026-10-05',
      scheduleId: 'schedule-1',
      publishedRevision: 1,
      employeeIds: ['employee-1'],
      shifts: [{
        id: 'shift-1',
        shiftGroupId: null,
        employeeId: 'employee-1',
        employeeNameSnapshot: 'Ala Testowa',
        positionId: 'cook',
        positionNameSnapshot: 'Kucharz',
        from: '10:00',
        to: '18:00',
        shiftType: 'REGULAR',
        positionColorSnapshot: '#22c55e'
      }],
      schemaVersion: 1,
      publishedAt: timestamp,
      updatedAt: timestamp
    }]
  ])
}

before(async () => {
  rulesEnv = await initializeTestEnvironment({
    projectId: emulatorConfig.projectId,
    firestore: { rules: await readFile('firestore.rules', 'utf8') }
  })
})

beforeEach(async () => {
  await rulesEnv.clearFirestore()
  await clearAuthEmulator()
})

after(async () => {
  await Promise.all(apps.map(app => deleteClientApp(app)))
  await Promise.all(adminApps.map(app => deleteAdminApp(app)))
  await rulesEnv.cleanup()
})

test('eksport i import odtwarza Zamawiarkę i Grafik bez koszyka, menu i dostępu', async () => {
  const owner = await createVerifiedClient()
  await seedCompleteApplication(owner.user.uid)
  const exportResult = await owner.createBackup({ restaurantId })
  const backup = exportResult.data.backup

  assert.ok(backup.modules.products)
  assert.ok(backup.modules.orders)
  assert.ok(backup.modules.publishedScheduleDays)
  assert.equal(Object.hasOwn(backup.modules, 'cartItems'), false)
  assert.equal(Object.hasOwn(backup.modules, 'menuItems'), false)
  const exportedEmployee = backup.modules.employees.records[0].data
  assert.equal(Object.hasOwn(exportedEmployee, 'pin'), false)
  assert.equal(Object.hasOwn(exportedEmployee, 'permissionProfileId'), false)
  assert.equal(Object.hasOwn(exportedEmployee, 'schedulePositionIds'), false)
  assert.equal(
    Object.hasOwn(exportedEmployee, 'scheduleCompetencyStars'),
    false
  )

  await seed([
    [`users/${restaurantId}/app/state`, {
      suppliers: [{ id: 99, name: 'Inna' }],
      fcSettings: { target: 44 },
      dishCategories: [{ id: 'preserved', name: 'Zachowane' }]
    }],
    [`users/${restaurantId}/towary/product-1`, { id: 'product-1', name: 'Zmieniony' }],
    [`users/${restaurantId}/towary/extra`, { id: 'extra', name: 'Do usunięcia' }],
    [`users/${restaurantId}/cartItems/product-1`, { qty: 99 }],
    [`users/${restaurantId}/menuItems/dish-1`, { name: 'Menu po zmianie' }],
    [`users/${restaurantId}/permissionProfiles/schedule-profile`, {
      name: 'Bieżący profil dostępu',
      uprawnienia: { can_manage_schedule: true }
    }],
    [`users/${restaurantId}/employees/employee-1`, {
      id: 'employee-1',
      imie: 'Zmieniona',
      aktywny: false,
      permissionProfileId: 'schedule-profile',
      pinHash: 'target-only'
    }]
  ])
  await deleteAdmin(`users/${restaurantId}/grafiki_opublikowane/schedule-1`)
  await deleteAdmin(`users/${restaurantId}/grafik_opublikowane_dni/2026-10-05`)

  const previewResult = await owner.previewBackup({ restaurantId, backup })
  const { operationId, preview } = previewResult.data
  assert.equal(preview.canRestore, true)
  assert.equal(preview.hasDeletions, true)
  assert.ok(preview.modules.find(module => module.moduleKey === 'products').deleted.includes('extra'))

  const restoreResult = await owner.restoreBackup({
    restaurantId,
    backup,
    operationId,
    confirmDeletions: true
  })
  assert.equal(restoreResult.data.status, 'completed')

  const [
    state,
    product,
    cart,
    menu,
    employee,
    scheduleEmployee,
    accessProfile,
    publicDay,
    version,
    deviceSession,
    notificationSubscription,
    notificationHistory,
    invitation,
    notificationEvent
  ] =
    await Promise.all([
      readAdmin(`users/${restaurantId}/app/state`),
      readAdmin(`users/${restaurantId}/towary/product-1`),
      readAdmin(`users/${restaurantId}/cartItems/product-1`),
      readAdmin(`users/${restaurantId}/menuItems/dish-1`),
      readAdmin(`users/${restaurantId}/employees/employee-1`),
      readAdmin(`users/${restaurantId}/scheduleEmployees/employee-1`),
      readAdmin(`users/${restaurantId}/permissionProfiles/schedule-profile`),
      readAdmin(`users/${restaurantId}/grafik_opublikowane_dni/2026-10-05`),
      readAdmin(`users/${restaurantId}/grafik_dyspozycyjnosc_wersje/2026-10-05`),
      readAdmin(`restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`),
      readAdmin(`restaurants/${restaurantId}/members/linked-employee-auth/notificationSubscriptions/install-1`),
      readAdmin(`restaurants/${restaurantId}/members/linked-employee-auth/notifications/history-1`),
      readAdmin(`restaurants/${restaurantId}/invitations/invitation-1`),
      readAdmin(`restaurants/${restaurantId}/notificationEvents/event-1`)
    ])
  assert.equal(product.data().name, 'Pomidor')
  assert.equal(product.data().id, 'product-1')
  assert.equal(product.data().netPrice, '')
  assert.equal(product.data().vat, 0)
  assert.equal(cart.data().qty, 99)
  assert.equal(menu.data().name, 'Menu po zmianie')
  assert.deepEqual(state.data().fcSettings, { target: 44 })
  assert.deepEqual(state.data().dishCategories, [{ id: 'preserved', name: 'Zachowane' }])
  assert.equal(state.data().suppliers[0].name, 'Hurtownia')
  assert.equal(employee.data().imie, 'Ala')
  assert.equal(employee.data().id, 'employee-1')
  assert.equal(employee.data().aktywny, false)
  assert.equal(employee.data().permissionProfileId, 'schedule-profile')
  assert.equal(employee.data().pinHash, 'target-only')
  assert.equal(scheduleEmployee.data().employeeId, 'employee-1')
  assert.equal(scheduleEmployee.data().imie, 'Ala')
  assert.equal(scheduleEmployee.data().aktywny, false)
  assert.deepEqual(scheduleEmployee.data().positionIds, ['cook'])
  assert.equal(Object.hasOwn(scheduleEmployee.data(), 'pinHash'), false)
  assert.equal(
    Object.hasOwn(scheduleEmployee.data(), 'permissionProfileId'),
    false
  )
  assert.equal(accessProfile.data().name, 'Bieżący profil dostępu')
  assert.equal(publicDay.data().shifts[0].employeeNameSnapshot, 'Ala Testowa')
  assert.equal(publicDay.data().id, '2026-10-05')
  assert.ok(version.data().updatedAt instanceof Timestamp)
  assert.equal(deviceSession.data().status, 'active')
  assert.equal(notificationSubscription.data().endpointHash, 'local-test-only')
  assert.equal(notificationHistory.data().type, 'schedule_published')
  assert.equal(invitation.data().status, 'active')
  assert.equal(notificationEvent.data().status, 'processed')
  assert.equal((await readAdmin(`users/${restaurantId}/towary/extra`)).exists(), false)

  const publicHeader = (await readAdmin(
    `users/${restaurantId}/grafiki_opublikowane/schedule-1`
  )).data()
  assert.equal(publicHeader.id, 'schedule-1')
  const calendarIndex = buildPublishedCalendarIndex([publicHeader])
  const calendarMonth = mergePublishedCalendarMonth({
    monthKey: '2026-10',
    calendarIndex,
    publicDays: [publicDay.data()]
  })
  assert.equal(
    getEmployeePublishedShifts({
      day: calendarMonth.daysByDate['2026-10-05'],
      employeeId: 'employee-1'
    })[0].positionNameSnapshot,
    'Kucharz'
  )

  const planningContext = hydratePlanningContext(
    await readAdminCollection(
      `users/${restaurantId}/grafik_aktualizacje`
    )
  )
  const restoredSchedule = (await readAdmin(
    `users/${restaurantId}/grafiki/schedule-1`
  )).data()
  const restoredDay = (await readAdmin(
    `users/${restaurantId}/grafik_dni/2026-10-05`
  )).data()
  const generatorInput = buildScheduleGeneratorPreviewInput({
    schedule: restoredSchedule,
    days: [restoredDay],
    planningContext
  })
  const proposal = generateScheduleProposal(generatorInput)
  assert.equal(proposal.assignments.length, 1)
  assert.equal(proposal.assignments[0].employeeId, 'employee-1')
})

test('eksport i ponowna walidacja akceptują stare przypisania usuniętego pracownika', async () => {
  const owner = await createVerifiedClient()
  await seedCompleteApplication(owner.user.uid)
  await seed([[
    `users/${restaurantId}/employees/removed-employee`,
    {
      id: 'removed-employee',
      archived: true,
      aktywny: false,
      positionAssignments: [{
        positionId: 'removed-position',
        competencyStars: 5
      }],
      employeeGroupIds: ['removed-group'],
      employmentProfileId: 'removed-profile'
    }
  ]])

  const result = await owner.createBackup({ restaurantId })
  const backup = result.data.backup

  assert.ok(backup.modules.employees.records.some(
    record => record.id === 'removed-employee'
  ))
  assert.doesNotThrow(() => validateBackupFile(backup))
})

test('manager nie może tworzyć ani przywracać kopii', async () => {
  const manager = await createVerifiedClient({ role: 'employee', suffix: 'manager' })
  await seed([
    [`users/${restaurantId}/employees/manager-employee`, {
      id: 'manager-employee',
      aktywny: true,
      permissionProfileId: 'manager-profile'
    }],
    [`users/${restaurantId}/permissionProfiles/manager-profile`, {
      uprawnienia: {
        can_manage_schedule: true,
        can_manage_employees: true,
        can_manage_roles: true
      }
    }]
  ])
  await assert.rejects(
    manager.createBackup({ restaurantId }),
    error => error?.code === 'functions/permission-denied'
  )
})

test('brak modułu nie zmienia danych, a pusty moduł wymaga potwierdzenia', async () => {
  const owner = await createVerifiedClient()
  await seedCompleteApplication(owner.user.uid)
  const original = (await owner.createBackup({ restaurantId })).data.backup
  const partial = structuredClone(original)
  partial.modules = { products: partial.modules.products }
  partial.scope.includedModules = ['products']
  partial.integrity.digest = calculateBackupDigest(partial)
  const projectionBeforePartialRestore = (await readAdmin(
    `users/${restaurantId}/scheduleEmployees/employee-1`
  )).data()
  const preview = (await owner.previewBackup({ restaurantId, backup: partial })).data
  assert.ok(preview.preview.untouched.some(item => item.moduleKey === 'schedules'))
  await owner.restoreBackup({
    restaurantId,
    backup: partial,
    operationId: preview.operationId,
    confirmDeletions: false
  })
  assert.equal((await readAdmin(`users/${restaurantId}/grafiki/schedule-1`)).exists(), true)
  const projectionAfterPartialRestore = (await readAdmin(
    `users/${restaurantId}/scheduleEmployees/employee-1`
  )).data()
  assert.deepEqual(
    projectionAfterPartialRestore,
    projectionBeforePartialRestore
  )

  const empty = structuredClone(partial)
  empty.modules.products.records = []
  empty.modules.products.recordCount = 0
  empty.integrity.digest = calculateBackupDigest(empty)
  const emptyPreview = (await owner.previewBackup({ restaurantId, backup: empty })).data
  await assert.rejects(
    owner.restoreBackup({
      restaurantId,
      backup: empty,
      operationId: emptyPreview.operationId,
      confirmDeletions: false
    }),
    error => error?.code === 'functions/failed-precondition'
  )
  assert.equal((await readAdmin(`users/${restaurantId}/towary/product-1`)).exists(), true)
})

test('kopia nie usuwa profilu pracownika połączonego z bieżącym członkostwem', async () => {
  const owner = await createVerifiedClient({ suffix: 'linked-owner' })
  await seedCompleteApplication(owner.user.uid)
  const backup = (await owner.createBackup({ restaurantId })).data.backup
  backup.modules.employees.records = []
  backup.modules.employees.recordCount = 0
  backup.integrity.digest = calculateBackupDigest(backup)

  const result = (await owner.previewBackup({ restaurantId, backup })).data
  assert.equal(result.preview.canRestore, false)
  assert.ok(result.preview.conflicts.some(message => (
    message.includes('employee-1') && message.includes('konto dostępu')
  )), JSON.stringify(result.preview.conflicts))
  assert.equal(
    (await readAdmin(`users/${restaurantId}/employees/employee-1`)).exists(),
    true
  )
})

test('pracownik, właściciel innej restauracji i nieświeża sesja nie mają dostępu', async () => {
  const employee = await createVerifiedClient({
    role: 'employee',
    suffix: 'employee'
  })
  await assert.rejects(
    employee.createBackup({ restaurantId }),
    error => error?.code === 'functions/permission-denied'
  )

  const owner = await createVerifiedClient({ suffix: 'foreign-owner' })
  await seed([[
    'restaurants/foreign-restaurant/members/different-owner',
    {
      authUid: 'different-owner',
      restaurantId: 'foreign-restaurant',
      role: 'owner',
      status: 'active'
    }
  ]])
  await assert.rejects(
    owner.createBackup({ restaurantId: 'foreign-restaurant' }),
    error => error?.code === 'functions/permission-denied'
  )

  const { db } = createDirectBackend()
  await assert.rejects(
    assertFreshOwner({
      request: createDirectRequest({
        uid: owner.user.uid,
        data: { restaurantId },
        authTime: Math.floor(Date.now() / 1000) - 601
      }),
      db,
      HttpsError
    }),
    error => error?.code === 'failed-precondition'
  )
})

test('przerwana operacja cofa zapisane partie i pozwala bezpiecznie ponowić import', async () => {
  const owner = await createVerifiedClient({ suffix: 'rollback-owner' })
  await seedCompleteApplication(owner.user.uid)
  const failingBackend = createDirectBackend({ failAfterBatches: 1 })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = (await failingBackend.handlers.createRestaurantBackup(
    request({})
  )).backup

  await seed([
    [`users/${restaurantId}/app/state`, {
      suppliers: [{ id: 'target', name: 'Stan przed próbą' }],
      fcSettings: { target: 77 }
    }],
    [`users/${restaurantId}/towary/product-1`, {
      name: 'Towar przed próbą'
    }]
  ])
  const preview = await failingBackend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    failingBackend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: true
    })),
    error => error?.code === 'internal' && error?.details?.rolledBack === true
  )
  const rolledBackOperation = await readAdmin(
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
  )
  assert.equal(rolledBackOperation.data().status, 'rolled_back')
  assert.equal(
    (await readAdmin(`users/${restaurantId}/app/state`)).data().suppliers[0].name,
    'Stan przed próbą'
  )
  assert.equal(
    (await readAdmin(`users/${restaurantId}/towary/product-1`)).data().name,
    'Towar przed próbą'
  )

  const retryBackend = createDirectBackend()
  const retryPreview = await retryBackend.handlers.previewRestaurantBackup(
    request({ backup })
  )
  const retryResult = await retryBackend.handlers.restoreRestaurantBackup(
    request({
      backup,
      operationId: retryPreview.operationId,
      confirmDeletions: true
    })
  )
  assert.equal(retryResult.status, 'completed')
  assert.equal(
    (await readAdmin(`users/${restaurantId}/towary/product-1`)).data().name,
    'Pomidor'
  )
  const repeated = await retryBackend.handlers.restoreRestaurantBackup(
    request({
      backup,
      operationId: retryPreview.operationId,
      confirmDeletions: true
    })
  )
  assert.equal(repeated.repeated, true)
})

test('przywracanie ponad 500 dokumentów dzieli zapis na bezpieczne partie', async () => {
  const owner = await createVerifiedClient({ suffix: 'bulk-owner' })
  const backend = createDirectBackend()
  const sourceProducts = Array.from({ length: 520 }, (_, index) => ({
    id: `product-${String(index + 1).padStart(3, '0')}`,
    data: {
      name: `Towar ${index + 1}`,
      netPrice: index === 0 ? 0 : null,
      vat: index === 0 ? 0 : null
    }
  }))
  await replaceAdminCollection({
    db: backend.db,
    path: `users/${restaurantId}/towary`,
    documents: sourceProducts
  })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const completeBackup = (await backend.handlers.createRestaurantBackup(
    request({})
  )).backup
  const backup = structuredClone(completeBackup)
  backup.modules = { products: backup.modules.products }
  backup.scope.includedModules = ['products']
  backup.integrity.digest = calculateBackupDigest(backup)

  await replaceAdminCollection({
    db: backend.db,
    path: `users/${restaurantId}/towary`,
    documents: [{ id: 'extra-target', data: { name: 'Do usunięcia' } }]
  })
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )
  const result = await backend.handlers.restoreRestaurantBackup(request({
    backup,
    operationId: preview.operationId,
    confirmDeletions: true
  }))
  assert.equal(result.status, 'completed')
  assert.ok(result.completedBatches >= 2)
  const restored = await backend.db.collection(
    `users/${restaurantId}/towary`
  ).get()
  assert.equal(restored.size, 520)
  assert.equal(restored.docs.some(document => document.id === 'extra-target'), false)
  assert.equal(restored.docs[0].data().netPrice, 0)
  assert.equal(restored.docs[0].data().vat, 0)
})

test('blokada przywracania zatrzymuje dane kopii, ale nie bieżący koszyk', async () => {
  const owner = await createVerifiedClient({ suffix: 'lock-owner' })
  const backend = createDirectBackend()
  await seed([
    [`restaurants/${restaurantId}/backupControl/restore`, {
      operationId: 'operation-in-progress',
      status: 'running',
      expiresAt: Timestamp.fromMillis(Date.now() + 60_000)
    }],
    [`restaurants/${restaurantId}/backupOperations/operation-in-progress`, {
      operationId: 'operation-in-progress',
      restaurantId,
      authUid: owner.user.uid,
      status: 'applying',
      completedBatches: 2,
      completedWrites: 310,
      currentModule: 'products'
    }]
  ])

  const activeOperation = await backend.handlers
    .getActiveRestaurantBackupOperation(createDirectRequest({
      uid: owner.user.uid,
      data: { restaurantId }
    }))
  assert.equal(activeOperation.active, true)
  assert.equal(activeOperation.operation.operationId, 'operation-in-progress')
  assert.equal(activeOperation.operation.currentModule, 'products')

  await assert.rejects(
    setDoc(doc(owner.db, 'users', restaurantId, 'towary', 'blocked'), {
      name: 'Nie powinien powstać'
    }),
    error => error?.code === 'permission-denied'
  )
  await setDoc(doc(owner.db, 'users', restaurantId, 'cartItems', 'allowed'), {
    qty: 2
  })
  await assert.rejects(
    getDoc(doc(
      owner.db,
      'restaurants',
      restaurantId,
      'backupOperations',
      'operation-in-progress'
    )),
    error => error?.code === 'permission-denied'
  )
  assert.equal(
    (await readAdmin(`users/${restaurantId}/cartItems/allowed`)).data().qty,
    2
  )
})

test('backend odrzuca import większy niż 24 MiB przed utworzeniem operacji', async () => {
  const owner = await createVerifiedClient({ suffix: 'oversized-import-owner' })
  const backend = createDirectBackend()
  const backup = createOversizedBackup()
  assert.equal(backupUtf8ByteLength(backup), MAX_BACKUP_FILE_BYTES + 1)

  await assert.rejects(
    backend.handlers.previewRestaurantBackup(createDirectRequest({
      uid: owner.user.uid,
      data: { restaurantId, backup }
    })),
    error => error?.code === 'invalid-argument' &&
      error?.details?.reason === 'backup/file-too-large'
  )

  const operations = await backend.db.collection(
    `restaurants/${restaurantId}/backupOperations`
  ).get()
  assert.equal(operations.empty, true)
})

test('backend nie tworzy eksportu większego niż wspólny limit', async () => {
  const owner = await createVerifiedClient({ suffix: 'oversized-export-owner' })
  const backend = createDirectBackend()
  const products = backend.db.collection(`users/${restaurantId}/towary`)
  await Promise.all(Array.from({ length: 32 }, (_, index) => (
    products.doc(`large-${index}`).set({
      id: `large-${index}`,
      name: `Towar ${index}`,
      note: 'x'.repeat(800_000)
    })
  )))

  await assert.rejects(
    backend.handlers.createRestaurantBackup(createDirectRequest({
      uid: owner.user.uid,
      data: { restaurantId }
    })),
    error => error?.code === 'invalid-argument' &&
      error?.details?.reason === 'backup/file-too-large'
  )
})

test('nagłe zakończenie po zapisanej partii pozostawia blokadę i pozwala wznowić cofanie', async () => {
  const owner = await createVerifiedClient({ suffix: 'abrupt-owner' })
  await seedCompleteApplication(owner.user.uid)
  const abruptBackend = createDirectBackend({ abruptAfterBatches: 1 })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const completeBackup = (await abruptBackend.handlers.createRestaurantBackup(
    request({})
  )).backup
  const backup = selectBackupModules(completeBackup, [
    'zamawiarkaSettings',
    'employees'
  ])

  await seed([
    [`users/${restaurantId}/app/state`, {
      suppliers: [{ id: 'before', name: 'Stan docelowy' }],
      fcSettings: { target: 44 }
    }],
    [`users/${restaurantId}/employees/employee-1`, {
      id: 'employee-1',
      imie: 'Stan docelowy',
      nazwisko: 'Pracownik',
      aktywny: true,
      permissionProfileId: 'target-profile',
      pinHash: 'before-pin'
    }]
  ])
  const preview = await abruptBackend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    abruptBackend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: true
    })),
    error => error?.code === 'backup/simulated-abrupt-termination'
  )
  assert.equal(
    (await readAdmin(
      `restaurants/${restaurantId}/backupControl/restore`
    )).exists(),
    true
  )
  assert.equal(
    (await readAdmin(
      `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
    )).data().status,
    'applying'
  )

  const recoveryBackend = createDirectBackend()
  const activeBeforeExpiry = await recoveryBackend.handlers
    .getActiveRestaurantBackupOperation(request({}))
  assert.equal(activeBeforeExpiry.operation.status, 'applying')
  assert.equal(activeBeforeExpiry.operation.recoveryAvailable, false)
  assert.equal(activeBeforeExpiry.operation.recoveryState, 'restore-in-progress')
  await assert.rejects(
    recoveryBackend.handlers.recoverRestaurantBackup(
      request({ operationId: preview.operationId })
    ),
    error => error?.code === 'aborted' &&
      error?.details?.reason === 'backup/restore-in-progress'
  )

  const lockPath = `restaurants/${restaurantId}/backupControl/restore`
  const lockBeforeExpiry = (await readAdmin(lockPath)).data()
  await seed([[lockPath, {
    ...lockBeforeExpiry,
    expiresAt: Timestamp.fromMillis(Date.now() - 60_000)
  }]])
  const abandonedAfterExpiry = await recoveryBackend.handlers
    .getActiveRestaurantBackupOperation(request({}))
  assert.equal(abandonedAfterExpiry.operation.status, 'applying')
  assert.equal(abandonedAfterExpiry.operation.recoveryAvailable, true)
  assert.equal(abandonedAfterExpiry.operation.recoveryState, 'abandoned-restore')

  await seed([
    [`users/${restaurantId}/app/state`, {
      suppliers: [{ id: 1, name: 'Hurtownia' }],
      fcSettings: { target: 99 },
      dishCategories: [{ id: 'new-menu', name: 'Nowa kategoria' }]
    }],
    [`users/${restaurantId}/employees/employee-1`, {
      id: 'employee-1',
      imie: 'Stan docelowy',
      nazwisko: 'Pracownik',
      aktywny: true,
      permissionProfileId: 'concurrent-profile',
      pinHash: 'concurrent-pin'
    }]
  ])

  const recovered = await recoveryBackend.handlers.recoverRestaurantBackup(
    request({ operationId: preview.operationId })
  )
  assert.equal(recovered.status, 'rolled_back')
  assert.equal(
    (await readAdmin(
      `restaurants/${restaurantId}/backupControl/restore`
    )).exists(),
    false
  )
  const state = (await readAdmin(`users/${restaurantId}/app/state`)).data()
  assert.equal(state.suppliers[0].name, 'Stan docelowy')
  assert.equal(state.fcSettings.target, 99)
  assert.equal(state.dishCategories[0].name, 'Nowa kategoria')
  const employee = (await readAdmin(
    `users/${restaurantId}/employees/employee-1`
  )).data()
  assert.equal(employee.imie, 'Stan docelowy')
  assert.equal(employee.permissionProfileId, 'concurrent-profile')
  assert.equal(employee.pinHash, 'concurrent-pin')
  const scheduleEmployee = (await readAdmin(
    `users/${restaurantId}/scheduleEmployees/employee-1`
  )).data()
  assert.equal(scheduleEmployee.imie, 'Stan docelowy')
  assert.equal(scheduleEmployee.employeeId, 'employee-1')
  assert.equal(Object.hasOwn(scheduleEmployee, 'permissionProfileId'), false)
  assert.equal(Object.hasOwn(scheduleEmployee, 'pinHash'), false)

  const beforeSnapshots = await recoveryBackend.db.collection(
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}/beforeDocuments`
  ).get()
  const snapshots = beforeSnapshots.docs.map(document => document.data())
  const beforeSettings = snapshots.find(item => item.moduleKey === 'zamawiarkaSettings')
  const beforeEmployee = snapshots.find(item => item.moduleKey === 'employees')
  assert.equal(Object.hasOwn(beforeSettings.data, 'fcSettings'), false)
  assert.equal(Object.hasOwn(beforeSettings.data, 'dishCategories'), false)
  assert.equal(Object.hasOwn(beforeEmployee.data, 'permissionProfileId'), false)
  assert.equal(Object.hasOwn(beforeEmployee.data, 'pinHash'), false)
})

test('awaria rollbacku zachowuje blokadę, postęp i pozwala ponowić odzyskiwanie', async () => {
  const owner = await createVerifiedClient({ suffix: 'rollback-retry-owner' })
  await seedCompleteApplication(owner.user.uid)
  const failingBackend = createDirectBackend({
    failAfterBatches: 1,
    failRollbackAfterBatches: 1
  })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const completeBackup = (await failingBackend.handlers.createRestaurantBackup(
    request({})
  )).backup
  const backup = selectBackupModules(completeBackup, [
    'zamawiarkaSettings',
    'products'
  ])
  await seed([[`users/${restaurantId}/app/state`, {
    suppliers: [{ id: 'target', name: 'Przed importem' }],
    fcSettings: { target: 77 }
  }]])
  const preview = await failingBackend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    failingBackend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: true
    })),
    error => error?.code === 'internal' && error?.details?.rolledBack === false
  )
  const failedOperation = await readAdmin(
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
  )
  assert.equal(failedOperation.data().status, 'rollback_failed')
  assert.ok(failedOperation.data().rollbackProgress > 0)
  assert.equal(
    (await readAdmin(
      `restaurants/${restaurantId}/backupControl/restore`
    )).exists(),
    true
  )

  const recoveryBackend = createDirectBackend()
  const recovered = await recoveryBackend.handlers.recoverRestaurantBackup(
    request({ operationId: preview.operationId })
  )
  assert.equal(recovered.status, 'rolled_back')
  assert.equal(
    (await readAdmin(
      `restaurants/${restaurantId}/backupControl/restore`
    )).exists(),
    false
  )
  assert.equal(
    (await readAdmin(`users/${restaurantId}/app/state`)).data().suppliers[0].name,
    'Przed importem'
  )
})

test('wygasłe expiresAt nie pozwala nadpisać blokady nowym importem', async () => {
  const owner = await createVerifiedClient({ suffix: 'expired-lock-owner' })
  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = (await backend.handlers.createRestaurantBackup(request({}))).backup
  const preview = await backend.handlers.previewRestaurantBackup(request({ backup }))
  await seed([
    [`restaurants/${restaurantId}/backupOperations/unfinished-operation`, {
      operationId: 'unfinished-operation',
      restaurantId,
      authUid: owner.user.uid,
      status: 'applying',
      executionToken: 'old-token'
    }],
    [`restaurants/${restaurantId}/backupControl/restore`, {
      operationId: 'unfinished-operation',
      authUid: owner.user.uid,
      phase: 'restore',
      token: 'old-token',
      status: 'running',
      expiresAt: Timestamp.fromMillis(Date.now() - 60_000)
    }]
  ])

  await assert.rejects(
    backend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: true
    })),
    error => error?.code === 'aborted' &&
      error?.details?.reason === 'backup/recovery-required'
  )
  assert.equal(
    (await readAdmin(
      `restaurants/${restaurantId}/backupControl/restore`
    )).data().operationId,
    'unfinished-operation'
  )
})

test('odzyskiwanie odgradza stary proces, drugi import i drugą próbę odzyskania', async () => {
  const owner = await createVerifiedClient({ suffix: 'recovery-race-owner' })
  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = (await backend.handlers.createRestaurantBackup(request({}))).backup
  const preview = await backend.handlers.previewRestaurantBackup(request({ backup }))
  const oldOperationId = 'race-operation'
  await seed([
    [`restaurants/${restaurantId}/backupOperations/${oldOperationId}`, {
      operationId: oldOperationId,
      restaurantId,
      authUid: owner.user.uid,
      status: 'applying',
      executionToken: 'restore-token'
    }],
    [`restaurants/${restaurantId}/backupControl/restore`, {
      operationId: oldOperationId,
      authUid: owner.user.uid,
      phase: 'restore',
      token: 'restore-token',
      status: 'running',
      expiresAt: Timestamp.fromMillis(Date.now() - 60_000)
    }]
  ])
  const refs = backupRefs(backend.db, oldOperationId)
  const operationRef = refs.operationRef(oldOperationId)
  const acquired = await acquireRecoveryLease({
    db: backend.db,
    refs,
    operationRef,
    operationId: oldOperationId,
    authUid: owner.user.uid,
    HttpsError
  })

  await assert.rejects(
    acquireRecoveryLease({
      db: backend.db,
      refs,
      operationRef,
      operationId: oldOperationId,
      authUid: owner.user.uid,
      HttpsError
    }),
    error => error?.code === 'aborted' &&
      error?.details?.reason === 'backup/recovery-in-progress'
  )
  await assert.rejects(
    guardedOperationTransaction({
      db: backend.db,
      refs,
      operationRef,
      operationId: oldOperationId,
      token: 'restore-token',
      phase: 'restore',
      callback: () => true
    }),
    error => error?.code === 'backup/lease-lost'
  )
  await assert.rejects(
    backend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: true
    })),
    error => error?.code === 'aborted' &&
      error?.details?.reason === 'backup/recovery-required'
  )
  assert.ok(acquired.token)

  const activeRecovery = await backend.handlers
    .getActiveRestaurantBackupOperation(request({}))
  assert.equal(activeRecovery.operation.status, 'rolling_back')
  assert.equal(activeRecovery.operation.recoveryAvailable, false)
  assert.equal(activeRecovery.operation.recoveryState, 'recovery-in-progress')

  const recoveryLockPath = `restaurants/${restaurantId}/backupControl/restore`
  const recoveryLock = (await readAdmin(recoveryLockPath)).data()
  await seed([[recoveryLockPath, {
    ...recoveryLock,
    recoveryLeaseUntil: Timestamp.fromMillis(Date.now() - 60_000)
  }]])
  const abandonedRecovery = await backend.handlers
    .getActiveRestaurantBackupOperation(request({}))
  assert.equal(abandonedRecovery.operation.status, 'rolling_back')
  assert.equal(abandonedRecovery.operation.recoveryAvailable, true)
  assert.equal(abandonedRecovery.operation.recoveryState, 'abandoned-recovery')

  const resumedRecovery = await backend.handlers.recoverRestaurantBackup(
    request({ operationId: oldOperationId })
  )
  assert.equal(resumedRecovery.status, 'rolled_back')
})

test('retencja usuwa podkolekcje tylko zakończonych operacji po terminie', async () => {
  const backend = createDirectBackend()
  const past = Timestamp.fromMillis(Date.now() - 60_000)
  const future = Timestamp.fromMillis(Date.now() + 60_000)
  const operationPath = id => (
    `restaurants/${restaurantId}/backupOperations/${id}`
  )
  await seed([
    [operationPath('completed-old'), { status: 'completed', purgeAfter: past }],
    [`${operationPath('completed-old')}/beforeDocuments/one`, { moduleKey: 'products' }],
    [operationPath('rolled-back-old'), { status: 'rolled_back', purgeAfter: past }],
    [`${operationPath('rolled-back-old')}/beforeDocuments/one`, { moduleKey: 'products' }],
    [operationPath('rollback-failed-old'), { status: 'rollback_failed', purgeAfter: past }],
    [`${operationPath('rollback-failed-old')}/beforeDocuments/one`, { moduleKey: 'products' }],
    [operationPath('applying-old'), { status: 'applying', purgeAfter: past }],
    [`${operationPath('applying-old')}/beforeDocuments/one`, { moduleKey: 'products' }],
    [operationPath('completed-future'), { status: 'completed', purgeAfter: future }],
    [`${operationPath('completed-future')}/beforeDocuments/one`, { moduleKey: 'products' }]
  ])

  const result = await cleanupCompletedBackupOperations({ db: backend.db })
  assert.equal(result.deletedOperations, 2)
  assert.equal(result.deletedBeforeDocuments, 2)
  assert.equal((await readAdmin(operationPath('completed-old'))).exists(), false)
  assert.equal((await readAdmin(operationPath('rolled-back-old'))).exists(), false)
  assert.equal(
    (await readAdmin(`${operationPath('completed-old')}/beforeDocuments/one`)).exists(),
    false
  )
  assert.equal((await readAdmin(operationPath('rollback-failed-old'))).exists(), true)
  assert.equal(
    (await readAdmin(`${operationPath('rollback-failed-old')}/beforeDocuments/one`)).exists(),
    true
  )
  assert.equal((await readAdmin(operationPath('applying-old'))).exists(), true)
  assert.equal((await readAdmin(operationPath('completed-future'))).exists(), true)
})
