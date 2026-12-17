import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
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
const {
  NOTIFICATION_TYPES,
  selectRecipientMembers
} = requireFromFunctions('./notificationDomain.js')

let rulesEnv
let appCounter = 0
const apps = []
const adminApps = []
const restaurantId = 'backup-restaurant'

const createDirectBackend = ({
  failAfterBatches = null,
  abruptAfterBatches = null,
  abruptBeforeAccessReset = false,
  abruptDuringAccessPreparationAfterBatches = null,
  abruptDuringAccessResetAfterBatches = null,
  failAccessResetCollectionQueries = 0,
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
        abruptBeforeAccessReset,
        abruptDuringAccessPreparationAfterBatches,
        abruptDuringAccessResetAfterBatches,
        failAccessResetCollectionQueries,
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
  data: {
    confirmEmployeeAccessReset: true,
    ...data
  }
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
  const selectedKeys = [...moduleKeys]
  if (
    selectedKeys.includes('employees') &&
    !selectedKeys.includes('accessProfileDefinitions')
  ) selectedKeys.push('accessProfileDefinitions')
  selected.modules = Object.fromEntries(selectedKeys.map(moduleKey => [
    moduleKey,
    selected.modules[moduleKey]
  ]))
  selected.scope.includedModules = [...selectedKeys]
  selected.integrity.digest = calculateBackupDigest(selected)
  return selected
}

const createEmployeeOnlyBackup = (records, profiles = null) => {
  const profileRecords = profiles || [...new Set(
    records
      .map(record => record.data.permissionProfileId)
      .filter(value => typeof value === 'string' && value.trim())
  )].map(id => ({
    id,
    data: { nazwa: `Profil ${id}`, uprawnienia: {} }
  }))
  return createBackupFile({
    restaurantId,
    projectId: emulatorConfig.projectId,
    modules: {
      accessProfileDefinitions: createModule({
        key: 'accessProfileDefinitions',
        sourceCollection: 'permissionProfiles',
        records: profileRecords
      }),
      employees: createModule({
        key: 'employees',
        sourceCollection: 'employees',
        records
      })
    }
  })
}

const createRulesEmployeeDb = ({ uid, authTime }) => (
  rulesEnv.authenticatedContext(uid, {
    email: `${uid}@example.test`,
    email_verified: true,
    auth_time: authTime
  }).firestore()
)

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

const waitForBackupCallableRegistration = async () => {
  const callableUrl =
    `http://${emulatorConfig.host}:${emulatorConfig.functionsPort}/` +
    `${emulatorConfig.projectId}/europe-west1/createRestaurantBackup`
  // Pierwsze uruchomienie Functions na pobranym przez npx Node 22 jest na
  // Windows wyraźnie wolniejsze niż ponowne uruchomienia z globalnego Node.
  // Czekamy na faktyczną rejestrację callable, a nie tylko otwarcie portu.
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try {
      const response = await fetch(callableUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: {} })
      })
      if (response.status !== 404) return
    } catch {
      // Emulator Functions może jeszcze otwierać port lub rejestrować funkcje.
    }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('Emulator Functions nie zarejestrował funkcji kopii na czas.')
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
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja kopii testowych',
      ownerAuthUid: 'backup-owner-auth',
      status: 'active'
    }],
    [
      `restaurants/${restaurantId}/members/${credential.user.uid}`,
      {
      authUid: credential.user.uid,
      restaurantId,
      role,
      status: 'active',
      employeeId: role === 'owner' ? null : 'manager-employee',
      permissionProfileId: role === 'owner' ? null : 'manager-profile'
      }
    ]
  ])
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
  await waitForBackupCallableRegistration()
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
  assert.equal(exportedEmployee.permissionProfileId, 'schedule-profile')
  assert.equal(
    backup.modules.accessProfileDefinitions.records[0].data.name,
    'Grafik'
  )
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

  let restoreResult
  try {
    restoreResult = await owner.restoreBackup({
      restaurantId,
      backup,
      operationId,
      confirmDeletions: true,
      confirmEmployeeAccessReset: true
    })
  } catch (error) {
    const operation = (await readAdmin(
      `restaurants/${restaurantId}/backupOperations/${operationId}`
    )).data() || {}
    assert.fail(
      `Restore failed: status=${operation.status || 'unknown'}, ` +
      `errorCode=${operation.failureCode || 'none'}, ` +
      `errorMessage=${operation.failureMessage || 'none'}, ` +
      `rollbackErrorCode=${operation.rollbackFailureCode || 'none'}, ` +
      `rollbackErrorMessage=${operation.rollbackFailureMessage || 'none'}, ` +
      `phase=${operation.phase || 'none'}; callable=${error?.code || 'unknown'}`
    )
  }
  assert.equal(restoreResult.data.status, 'completed')

  const [
    state,
    product,
    cart,
    menu,
    employee,
    scheduleEmployee,
    employeeMember,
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
      readAdmin(`restaurants/${restaurantId}/members/linked-employee-auth`),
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
  assert.equal(employee.data().aktywny, true)
  assert.equal(employee.data().permissionProfileId, 'schedule-profile')
  assert.equal(Object.hasOwn(employee.data(), 'pinHash'), false)
  assert.equal(scheduleEmployee.data().employeeId, 'employee-1')
  assert.equal(scheduleEmployee.data().imie, 'Ala')
  assert.equal(scheduleEmployee.data().aktywny, true)
  assert.deepEqual(scheduleEmployee.data().positionIds, ['cook'])
  assert.equal(Object.hasOwn(scheduleEmployee.data(), 'pinHash'), false)
  assert.equal(
    Object.hasOwn(scheduleEmployee.data(), 'permissionProfileId'),
    false
  )
  assert.equal(accessProfile.data().name, 'Grafik')
  assert.equal(employeeMember.data().status, 'blocked')
  assert.equal(publicDay.data().shifts[0].employeeNameSnapshot, 'Ala Testowa')
  assert.equal(publicDay.data().id, '2026-10-05')
  assert.ok(version.data().updatedAt instanceof Timestamp)
  assert.equal(deviceSession.exists(), false)
  assert.equal(notificationSubscription.exists(), false)
  assert.equal(notificationHistory.data().type, 'schedule_published')
  assert.equal(invitation.exists(), false)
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

test('pełna kopia odtwarza pracowników, profile i przypisania do pustej restauracji', async () => {
  const owner = await createVerifiedClient({ suffix: 'empty-restaurant-owner' })
  const backup = createEmployeeOnlyBackup([
    {
      id: 'employee-with-profile',
      data: {
        imie: 'Pierwszy',
        aktywny: true,
        permissionProfileId: 'restored-profile'
      }
    },
    {
      id: 'employee-without-profile',
      data: {
        imie: 'Drugi',
        aktywny: true,
        permissionProfileId: null
      }
    }
  ], [{
    id: 'restored-profile',
    data: {
      nazwa: 'Odtworzony profil',
      opis: 'Pełna definicja',
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true
      }
    }
  }])

  const preview = (await owner.previewBackup({ restaurantId, backup })).data
  assert.equal(preview.preview.canRestore, true)
  assert.equal(
    preview.preview.modules.find(
      module => module.moduleKey === 'accessProfileDefinitions'
    ).added.length,
    1
  )
  await owner.restoreBackup({
    restaurantId,
    backup,
    operationId: preview.operationId,
    confirmDeletions: false,
    confirmEmployeeAccessReset: true
  })

  const profile = (await readAdmin(
    `users/${restaurantId}/permissionProfiles/restored-profile`
  )).data()
  const withProfile = (await readAdmin(
    `users/${restaurantId}/employees/employee-with-profile`
  )).data()
  const withoutProfile = (await readAdmin(
    `users/${restaurantId}/employees/employee-without-profile`
  )).data()
  assert.equal(profile.nazwa, 'Odtworzony profil')
  assert.equal(profile.opis, 'Pełna definicja')
  assert.equal(withProfile.permissionProfileId, 'restored-profile')
  assert.equal(withoutProfile.permissionProfileId, null)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/${owner.user.uid}`
  )).data().status, 'active')
})

test('restore zastępuje obecne profile i nie pozwala staremu członkostwu zmienić przypisania', async () => {
  const owner = await createVerifiedClient({ suffix: 'replace-profiles-owner' })
  const employeeId = 'stable-profile-employee'
  const employeeUid = 'stable-profile-auth'
  await seed([
    [`users/${restaurantId}/permissionProfiles/old-profile`, {
      nazwa: 'Stary profil',
      uprawnienia: { can_manage_roles: true }
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      id: employeeId,
      imie: 'Pracownik',
      aktywny: true,
      permissionProfileId: 'old-profile'
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}`, {
      authUid: employeeUid,
      restaurantId,
      role: 'employee',
      status: 'active',
      employeeId,
      permissionProfileId: 'old-profile'
    }]
  ])
  const backup = createEmployeeOnlyBackup([{
    id: employeeId,
    data: {
      imie: 'Pracownik z kopii',
      aktywny: true,
      permissionProfileId: 'backup-profile'
    }
  }], [{
    id: 'backup-profile',
    data: {
      nazwa: 'Profil z kopii',
      uprawnienia: { can_view_schedule: true }
    }
  }])
  const preview = (await owner.previewBackup({ restaurantId, backup })).data
  assert.equal(preview.preview.hasDeletions, true)
  await owner.restoreBackup({
    restaurantId,
    backup,
    operationId: preview.operationId,
    confirmDeletions: true,
    confirmEmployeeAccessReset: true
  })

  assert.equal((await readAdmin(
    `users/${restaurantId}/permissionProfiles/old-profile`
  )).exists(), false)
  assert.equal((await readAdmin(
    `users/${restaurantId}/permissionProfiles/backup-profile`
  )).data().nazwa, 'Profil z kopii')
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/${employeeId}`
  )).data().permissionProfileId, 'backup-profile')
  const staleMember = (await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}`
  )).data()
  assert.equal(staleMember.status, 'blocked')
  assert.equal(staleMember.permissionProfileId, 'old-profile')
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
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'active')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), true)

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

test('moduł pracowników usuwa brakujący profil i unieważnia powiązany dostęp', async () => {
  const owner = await createVerifiedClient({ suffix: 'linked-owner' })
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
      authUid: 'linked-employee-auth',
      restaurantId,
      employeeId: 'employee-1',
      deviceId: 'device-1',
      status: 'active'
    }],
    [`users/${restaurantId}/employees/employee-1`, {
      id: 'employee-1',
      imie: 'Pracownik',
      aktywny: true,
      permissionProfileId: 'schedule-profile'
    }],
    [`users/${restaurantId}/scheduleEmployees/employee-1`, {
      id: 'employee-1',
      employeeId: 'employee-1',
      imie: 'Pracownik',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: 100,
      schemaVersion: 1
    }]
  ])
  const backup = createEmployeeOnlyBackup([])

  const result = (await owner.previewBackup({ restaurantId, backup })).data
  assert.equal(result.preview.canRestore, true)
  assert.equal(result.preview.requiresEmployeeAccessReset, true)
  await owner.restoreBackup({
    restaurantId,
    backup,
    operationId: result.operationId,
    confirmDeletions: true,
    confirmEmployeeAccessReset: true
  })
  assert.equal(
    (await readAdmin(`users/${restaurantId}/employees/employee-1`)).exists(),
    false
  )
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), false)
})

test('stary klient bez jawnego potwierdzenia nie rozpoczyna resetu dostępu', async () => {
  const owner = await createVerifiedClient({ suffix: 'old-restore-client' })
  await seedCompleteApplication(owner.user.uid)
  const backup = (await owner.createBackup({ restaurantId })).data.backup
  const preview = (await owner.previewBackup({ restaurantId, backup })).data

  await assert.rejects(
    owner.restoreBackup({
      restaurantId,
      backup,
      operationId: preview.operationId,
      confirmDeletions: false,
      confirmEmployeeAccessReset: false
    }),
    error => (
      error?.code === 'functions/failed-precondition' &&
      error?.details?.reason ===
        'backup/employee-access-reset-confirmation-required'
    )
  )
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'active')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), true)
  assert.equal(Object.hasOwn((await readAdmin(
    `restaurants/${restaurantId}/members/${owner.user.uid}`
  )).data(), 'employeeAccessResetInProgress'), false)
})

test('restore resetuje dostęp także dla tego samego employeeId', async () => {
  const ownerUid = 'access-audit-owner'
  const employeeUid = 'access-audit-employee'
  const employeeId = 'stable-employee-id'
  const authTime = 1_900_000_001
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja kopii testowych',
      ownerAuthUid: ownerUid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${ownerUid}`, {
      authUid: ownerUid,
      restaurantId,
      role: 'owner',
      status: 'active',
      employeeId: null,
      permissionProfileId: null
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}`, {
      authUid: employeeUid,
      restaurantId,
      role: 'employee',
      status: 'active',
      employeeId,
      permissionProfileId: 'current-profile'
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}/deviceSessions/${authTime}`, {
      authUid: employeeUid,
      restaurantId,
      employeeId,
      authTime,
      deviceId: 'current-device',
      status: 'active'
    }],
    [`users/${restaurantId}/permissionProfiles/current-profile`, {
      name: 'Bieżący profil',
      uprawnienia: { can_view_schedule: true }
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      id: employeeId,
      imie: 'Bieżące',
      nazwisko: 'Dane',
      aktywny: true,
      archived: false,
      permissionProfileId: 'current-profile'
    }],
    [`users/${restaurantId}/scheduleEmployees/${employeeId}`, {
      id: employeeId,
      employeeId,
      imie: 'Bieżące',
      nazwisko: 'Dane',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: 100,
      schemaVersion: 1
    }],
    [`users/${restaurantId}/app/state`, { suppliers: [] }]
  ])
  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: ownerUid,
    data: { restaurantId, ...data }
  })
  const backup = createEmployeeOnlyBackup([{
    id: employeeId,
    data: {
      imie: 'Dane z kopii',
      nazwisko: 'Dane',
      aktywny: false,
      archived: true
    }
  }])
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )
  const restored = await backend.handlers.restoreRestaurantBackup(request({
    backup,
    operationId: preview.operationId,
    confirmDeletions: true
  }))
  assert.equal(restored.status, 'completed')

  const employee = (await readAdmin(
    `users/${restaurantId}/employees/${employeeId}`
  )).data()
  const member = (await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}`
  )).data()
  const session = await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}/deviceSessions/${authTime}`
  )
  const projection = (await readAdmin(
    `users/${restaurantId}/scheduleEmployees/${employeeId}`
  )).data()
  assert.equal(employee.imie, 'Dane z kopii')
  assert.equal(Object.hasOwn(employee, 'permissionProfileId'), false)
  assert.equal(employee.aktywny, false)
  assert.equal(employee.archived, true)
  assert.equal(member.status, 'blocked')
  assert.equal(member.permissionProfileId, 'current-profile')
  assert.equal(session.exists(), false)
  assert.equal(projection.aktywny, false)
  assert.equal(projection.archived, true)

  const existingSessionDb = createRulesEmployeeDb({
    uid: employeeUid,
    authTime
  })
  await assertFails(getDoc(doc(
    existingSessionDb,
    `users/${restaurantId}/app/state`
  )))
  const newLoginDb = createRulesEmployeeDb({
    uid: employeeUid,
    authTime: authTime + 1
  })
  await assertFails(getDoc(doc(
    newLoginDb,
    `users/${restaurantId}/app/state`
  )))
  await seed([
    [`restaurants/${restaurantId}/members/${employeeUid}`, {
      ...member,
      status: 'active'
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      ...employee,
      aktywny: true,
      archived: false,
      permissionProfileId: 'current-profile'
    }]
  ])
  await assertFails(getDoc(doc(
    existingSessionDb,
    `users/${restaurantId}/app/state`
  )))
  await assertFails(getDoc(doc(
    newLoginDb,
    `users/${restaurantId}/app/state`
  )))
})

test('usunięcie pracownika z kopii usuwa dane i blokuje jego członkostwo', async () => {
  const ownerUid = 'delete-audit-owner'
  const employeeUid = 'delete-audit-employee'
  const employeeId = 'linked-delete-id'
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja kopii testowych',
      ownerAuthUid: ownerUid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${ownerUid}`, {
      authUid: ownerUid,
      restaurantId,
      role: 'owner',
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}`, {
      authUid: employeeUid,
      restaurantId,
      role: 'employee',
      status: 'active',
      employeeId,
      permissionProfileId: null
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      id: employeeId,
      imie: 'Ta sama',
      nazwisko: 'Osoba',
      aktywny: true,
      permissionProfileId: null
    }],
    [`users/${restaurantId}/scheduleEmployees/${employeeId}`, {
      id: employeeId,
      employeeId,
      imie: 'Ta sama',
      nazwisko: 'Osoba',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: 100,
      schemaVersion: 1
    }]
  ])
  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: ownerUid,
    data: { restaurantId, ...data }
  })
  const backup = createEmployeeOnlyBackup([{
    id: 'different-employee-id',
    data: {
      imie: 'Ta sama',
      nazwisko: 'Osoba',
      aktywny: true
    }
  }])
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )
  assert.equal(preview.preview.canRestore, true)
  await backend.handlers.restoreRestaurantBackup(request({
    backup,
    operationId: preview.operationId,
    confirmDeletions: true
  }))
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/${employeeId}`
  )).exists(), false)
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/different-employee-id`
  )).exists(), true)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}`
  )).data().status, 'blocked')
})

test('odtworzenie employeeId usuwa stare artefakty dostępu i nie reaktywuje konta', async () => {
  const ownerUid = 'restore-audit-owner'
  const employeeUid = 'restore-audit-employee'
  const employeeId = 'restored-employee-id'
  const authTime = 1_900_000_101
  const invitationId = 'stale-invitation'
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja kopii testowych',
      ownerAuthUid: ownerUid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${ownerUid}`, {
      authUid: ownerUid,
      restaurantId,
      role: 'owner',
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}`, {
      authUid: employeeUid,
      restaurantId,
      role: 'employee',
      status: 'active',
      employeeId,
      permissionProfileId: 'stale-profile'
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}/deviceSessions/${authTime}`, {
      authUid: employeeUid,
      restaurantId,
      employeeId,
      authTime,
      deviceId: 'stale-device',
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${employeeUid}/notificationSubscriptions/stale-installation`, {
      authUid: employeeUid,
      restaurantId,
      employeeId,
      installationId: 'stale-installation',
      deviceId: 'stale-installation',
      sessionId: String(authTime),
      status: 'active',
      preferences: {
        schedulePublished: true,
        availabilityPeriodOpened: true
      }
    }],
    [`identityInvitations/${invitationId}`, {
      restaurantId,
      employeeId,
      permissionProfileId: 'stale-profile',
      status: 'active'
    }],
    [`users/${restaurantId}/permissionProfiles/stale-profile`, {
      name: 'Stary profil',
      uprawnienia: { can_view_schedule: true }
    }],
    [`users/${restaurantId}/app/state`, { suppliers: [] }]
  ])
  const employeeDb = createRulesEmployeeDb({ uid: employeeUid, authTime })
  await assertFails(getDoc(doc(
    employeeDb,
    `users/${restaurantId}/app/state`
  )))

  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: ownerUid,
    data: { restaurantId, ...data }
  })
  const backup = createEmployeeOnlyBackup([{
    id: employeeId,
    data: {
      imie: 'Odtworzony',
      nazwisko: 'Pracownik',
      aktywny: true,
      archived: false
    }
  }])
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )
  assert.equal(preview.preview.canRestore, true)
  await backend.handlers.restoreRestaurantBackup(request({
    backup,
    operationId: preview.operationId,
    confirmDeletions: true
  }))

  const restoredEmployee = (await readAdmin(
    `users/${restaurantId}/employees/${employeeId}`
  )).data()
  const restoredProjection = (await readAdmin(
    `users/${restaurantId}/scheduleEmployees/${employeeId}`
  )).data()
  const staleMember = (await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}`
  )).data()
  assert.equal(restoredEmployee.aktywny, true)
  assert.equal(restoredProjection.aktywny, true)
  assert.equal(staleMember.status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}/deviceSessions/${authTime}`
  )).exists(), false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/${employeeUid}/notificationSubscriptions/stale-installation`
  )).exists(), false)
  assert.equal((await readAdmin(`identityInvitations/${invitationId}`)).exists(), false)
  await assertFails(getDoc(doc(
    employeeDb,
    `users/${restaurantId}/app/state`
  )))

  const notificationRecipients = selectRecipientMembers({
    eventType: NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED,
    members: [{ id: employeeUid, ...staleMember }],
    employeesById: new Map([[employeeId, restoredProjection]])
  })
  assert.equal(notificationRecipients.length, 0)

  await seed([[`users/${restaurantId}/employees/${employeeId}`, {
    ...restoredEmployee,
    permissionProfileId: 'stale-profile'
  }]])
  await assertFails(getDoc(doc(
    employeeDb,
    `users/${restaurantId}/app/state`
  )))

  await seed([[`users/${restaurantId}/employees/${employeeId}`, {
    ...restoredEmployee,
    permissionProfileId: 'stale-profile',
    aktywny: true,
    archived: true
  }]])
  await assertFails(getDoc(doc(
    employeeDb,
    `users/${restaurantId}/app/state`
  )))
})

test('to samo imię i nazwisko z innym employeeId nie łączy pracowników', async () => {
  const ownerUid = 'identity-audit-owner'
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja kopii testowych',
      ownerAuthUid: ownerUid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${ownerUid}`, {
      authUid: ownerUid,
      restaurantId,
      role: 'owner',
      status: 'active'
    }],
    [`users/${restaurantId}/employees/old-id`, {
      id: 'old-id',
      imie: 'Takie samo',
      nazwisko: 'Nazwisko',
      aktywny: true
    }],
    [`users/${restaurantId}/scheduleEmployees/old-id`, {
      id: 'old-id',
      employeeId: 'old-id',
      imie: 'Takie samo',
      nazwisko: 'Nazwisko',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: 100,
      schemaVersion: 1
    }]
  ])
  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: ownerUid,
    data: { restaurantId, ...data }
  })
  const backup = createEmployeeOnlyBackup([{
    id: 'new-id',
    data: {
      imie: 'Takie samo',
      nazwisko: 'Nazwisko',
      aktywny: true
    }
  }])
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )
  assert.equal(preview.preview.canRestore, true)
  await backend.handlers.restoreRestaurantBackup(request({
    backup,
    operationId: preview.operationId,
    confirmDeletions: true
  }))
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/old-id`
  )).exists(), false)
  assert.equal((await readAdmin(
    `users/${restaurantId}/scheduleEmployees/old-id`
  )).exists(), false)
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/new-id`
  )).exists(), true)
  assert.equal((await readAdmin(
    `users/${restaurantId}/scheduleEmployees/new-id`
  )).exists(), true)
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

test('rollback po zapisaniu profili odtwarza ich pełne definicje i przypisania', async () => {
  const owner = await createVerifiedClient({ suffix: 'profile-rollback-owner' })
  const failingBackend = createDirectBackend({ failAfterBatches: 1 })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = createEmployeeOnlyBackup(
    [{
      id: 'employee-1',
      data: {
        imie: 'Stan z kopii',
        nazwisko: 'Pracownik',
        aktywny: true,
        permissionProfileId: 'backup-profile'
      }
    }],
    [{
      id: 'backup-profile',
      data: {
        nazwa: 'Profil z kopii',
        uprawnienia: { can_view_schedule: true }
      }
    }]
  )
  await seed([
    [`users/${restaurantId}/permissionProfiles/current-profile`, {
      nazwa: 'Profil przed importem',
      uprawnienia: { can_manage_employees: true }
    }],
    [`users/${restaurantId}/employees/employee-1`, {
      id: 'employee-1',
      imie: 'Stan przed importem',
      nazwisko: 'Pracownik',
      aktywny: true,
      permissionProfileId: 'current-profile'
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

  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
  )).data().status, 'rolled_back')
  const currentProfile = (await readAdmin(
    `users/${restaurantId}/permissionProfiles/current-profile`
  )).data()
  assert.deepEqual(currentProfile, {
    nazwa: 'Profil przed importem',
    uprawnienia: { can_manage_employees: true }
  })
  assert.equal((await readAdmin(
    `users/${restaurantId}/permissionProfiles/backup-profile`
  )).exists(), false)
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/employee-1`
  )).data().permissionProfileId, 'current-profile')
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

test('przerwanie przygotowania przed trwałym resetem przywraca wcześniejszy dostęp', async () => {
  const owner = await createVerifiedClient({ suffix: 'before-reset-owner' })
  await seedCompleteApplication(owner.user.uid)
  const backend = createDirectBackend({
    abruptDuringAccessPreparationAfterBatches: 1
  })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = selectBackupModules(
    (await backend.handlers.createRestaurantBackup(request({}))).backup,
    ['employees']
  )
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    backend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: false
    })),
    error => error?.code === 'backup/simulated-abrupt-termination'
  )
  const operation = (await readAdmin(
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
  )).data()
  assert.equal(operation.employeeAccessResetStarted, false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), true)

  const lockPath = `restaurants/${restaurantId}/backupControl/restore`
  const lock = (await readAdmin(lockPath)).data()
  await seed([[lockPath, {
    ...lock,
    expiresAt: Timestamp.fromMillis(Date.now() - 60_000)
  }]])
  const recovered = await createDirectBackend().handlers
    .recoverRestaurantBackup(request({ operationId: preview.operationId }))
  assert.equal(recovered.status, 'rolled_back')
  assert.equal(recovered.employeeAccessResetStarted, false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'active')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), true)
  assert.equal(Object.hasOwn((await readAdmin(
    `restaurants/${restaurantId}/members/${owner.user.uid}`
  )).data(), 'employeeAccessResetInProgress'), false)
})

test('odzyskiwanie przygotowania nie cofa nowszej blokady dostępu ani odłączenia urządzenia', async () => {
  const owner = await createVerifiedClient({ suffix: 'independent-access-block-owner' })
  await seedCompleteApplication(owner.user.uid)
  const backend = createDirectBackend({
    abruptDuringAccessPreparationAfterBatches: 1
  })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = selectBackupModules(
    (await backend.handlers.createRestaurantBackup(request({}))).backup,
    ['employees']
  )
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    backend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: false
    })),
    error => error?.code === 'backup/simulated-abrupt-termination'
  )

  const memberPath =
    `restaurants/${restaurantId}/members/linked-employee-auth`
  const sessionPath = `${memberPath}/deviceSessions/session-1`

  // Podczas aktywnej operacji zwykły klient nie może sam zmienić
  // członkostwa ani odłączyć urządzenia pomiędzy partiami backendu.
  await assertFails(setDoc(doc(owner.db, memberPath), {
    independentBlockReason: 'security-review'
  }, { merge: true }))
  await assertFails(deleteDoc(doc(owner.db, sessionPath)))

  // Zaufana interwencja przejmuje dokument: usuwa znacznik przygotowania,
  // zapisuje nowszą blokadę i odłącza urządzenie. Odzyskiwanie ma
  // cofnąć wyłącznie nadal oznaczone zmiany własnej operacji.
  const preparedMember = (await readAdmin(memberPath)).data()
  const {
    accessResetPreparationOperationId,
    accessResetPreviousStatus,
    accessResetPreparedAt,
    ...memberWithoutPreparationMarker
  } = preparedMember
  assert.equal(accessResetPreparationOperationId, preview.operationId)
  assert.equal(accessResetPreviousStatus, 'active')
  assert.ok(accessResetPreparedAt)
  await seed([[memberPath, {
    ...memberWithoutPreparationMarker,
    status: 'blocked',
    independentBlockReason: 'security-review'
  }]])
  await deleteAdmin(sessionPath)

  const lockPath = `restaurants/${restaurantId}/backupControl/restore`
  const lock = (await readAdmin(lockPath)).data()
  await seed([[lockPath, {
    ...lock,
    expiresAt: Timestamp.fromMillis(Date.now() - 60_000)
  }]])
  const recovered = await createDirectBackend().handlers
    .recoverRestaurantBackup(request({ operationId: preview.operationId }))

  assert.equal(recovered.status, 'rolled_back')
  assert.equal(recovered.employeeAccessResetStarted, false)
  const recoveredMember = (await readAdmin(memberPath)).data()
  assert.equal(recoveredMember.status, 'blocked')
  assert.equal(recoveredMember.independentBlockReason, 'security-review')
  assert.equal(
    Object.hasOwn(recoveredMember, 'accessResetPreparationOperationId'),
    false
  )
  assert.equal((await readAdmin(sessionPath)).exists(), false)
})

test('operacja po braku indeksu resetu dostępu pozostaje możliwa do odzyskania', async () => {
  const owner = await createVerifiedClient({ suffix: 'missing-index-owner' })
  await seedCompleteApplication(owner.user.uid)
  const failingBackend = createDirectBackend({
    // Pierwszy błąd zatrzymuje restore, drugi jego automatyczne cofanie.
    failAccessResetCollectionQueries: 2
  })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = selectBackupModules(
    (await failingBackend.handlers.createRestaurantBackup(request({}))).backup,
    ['employees']
  )
  const preview = await failingBackend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    failingBackend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: false
    })),
    error => error?.code === 'internal' && error?.details?.rolledBack === false
  )

  const operationPath =
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
  const lockPath = `restaurants/${restaurantId}/backupControl/restore`
  const failedOperation = (await readAdmin(operationPath)).data()
  assert.equal(failedOperation.status, 'rollback_failed')
  assert.equal(String(failedOperation.failureCode), '9')
  assert.equal(String(failedOperation.rollbackFailureCode), '9')
  assert.equal(failedOperation.employeeAccessResetStarted, true)
  assert.equal(failedOperation.employeeAccessResetProgress, 0)
  assert.equal((await readAdmin(lockPath)).data().status, 'rollback_failed')

  // Po udostępnieniu brakującego indeksu nowa rewizja backendu może
  // przejąć i dokończyć tę samą, istniejącą operację.
  const recovered = await createDirectBackend().handlers
    .recoverRestaurantBackup(request({ operationId: preview.operationId }))
  assert.equal(recovered.status, 'rolled_back')
  assert.equal(recovered.employeeAccessResetStarted, true)
  assert.equal((await readAdmin(lockPath)).exists(), false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `users/${restaurantId}/employees/employee-1`
  )).data().aktywny, true)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/notificationSubscriptions/install-1`
  )).exists(), false)
})

test('przerwanie w trakcie resetu jest wznawiane bez reaktywacji dostępu', async () => {
  const owner = await createVerifiedClient({ suffix: 'during-reset-owner' })
  await seedCompleteApplication(owner.user.uid)
  await seed(Array.from({ length: 190 }, (_, index) => [
    `identityInvitations/reset-invitation-${String(index).padStart(3, '0')}`,
    {
      restaurantId,
      employeeId: 'employee-1',
      status: 'active'
    }
  ]))
  await seed([
    ['restaurants/other-restaurant/members/other-employee', {
      authUid: 'other-employee',
      restaurantId: 'other-restaurant',
      role: 'employee',
      status: 'active',
      employeeId: 'other-employee-id'
    }],
    ['restaurants/other-restaurant/members/other-employee/deviceSessions/other-session', {
      authUid: 'other-employee',
      restaurantId: 'other-restaurant',
      status: 'active'
    }],
    ['identityInvitations/other-restaurant-invitation', {
      restaurantId: 'other-restaurant',
      employeeId: 'other-employee-id',
      status: 'active'
    }]
  ])
  const backend = createDirectBackend({
    abruptDuringAccessResetAfterBatches: 1
  })
  const request = data => createDirectRequest({
    uid: owner.user.uid,
    data: { restaurantId, ...data }
  })
  const backup = selectBackupModules(
    (await backend.handlers.createRestaurantBackup(request({}))).backup,
    ['employees']
  )
  const preview = await backend.handlers.previewRestaurantBackup(
    request({ backup })
  )

  await assert.rejects(
    backend.handlers.restoreRestaurantBackup(request({
      backup,
      operationId: preview.operationId,
      confirmDeletions: false
    })),
    error => error?.code === 'backup/simulated-abrupt-termination'
  )
  const operation = (await readAdmin(
    `restaurants/${restaurantId}/backupOperations/${preview.operationId}`
  )).data()
  assert.equal(operation.employeeAccessResetStarted, true)
  const remainingBeforeRecovery = await readAdminCollection(
    'identityInvitations'
  )
  assert.ok(remainingBeforeRecovery.some(item => item.restaurantId === restaurantId))

  const lockPath = `restaurants/${restaurantId}/backupControl/restore`
  const lock = (await readAdmin(lockPath)).data()
  await seed([[lockPath, {
    ...lock,
    expiresAt: Timestamp.fromMillis(Date.now() - 60_000)
  }]])
  const recovered = await createDirectBackend().handlers
    .recoverRestaurantBackup(request({ operationId: preview.operationId }))
  assert.equal(recovered.status, 'rolled_back')
  assert.equal(recovered.employeeAccessResetStarted, true)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/${owner.user.uid}`
  )).data().status, 'active')
  assert.equal((await readAdmin(
    'restaurants/other-restaurant/members/other-employee/deviceSessions/other-session'
  )).exists(), true)
  assert.equal((await readAdmin(
    'identityInvitations/other-restaurant-invitation'
  )).exists(), true)
  const remainingAfterRecovery = await readAdminCollection(
    'identityInvitations'
  )
  assert.equal(
    remainingAfterRecovery.some(item => item.restaurantId === restaurantId),
    false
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
    }],
    [`users/${restaurantId}/permissionProfiles/target-profile`, {
      nazwa: 'Profil przed importem',
      uprawnienia: { can_view_schedule: true }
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
    )).data().employeeAccessResetStarted,
    true
  )
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), false)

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
      aktywny: false,
      permissionProfileId: 'concurrent-profile',
      pinHash: 'concurrent-pin'
    }],
    [`restaurants/${restaurantId}/members/linked-employee-auth`, {
      authUid: 'linked-employee-auth',
      restaurantId,
      role: 'employee',
      status: 'blocked',
      employeeId: 'employee-1',
      permissionProfileId: 'schedule-profile'
    }],
    [`restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`, {
      status: 'disconnected',
      employeeId: 'employee-1',
      authUid: 'linked-employee-auth'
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
  // Migawka cofania zawierała wcześniejszy stan aktywności pracownika, więc
  // sam profil wraca do aktywnego. Niezależne blokady dostępu pozostają jednak
  // poza zakresem backupu i nie są cofane.
  assert.equal(employee.aktywny, true)
  assert.equal(employee.permissionProfileId, 'target-profile')
  assert.equal(Object.hasOwn(employee, 'pinHash'), false)
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), false)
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
  assert.equal(beforeEmployee.data.permissionProfileId, 'target-profile')
  assert.equal(Object.hasOwn(beforeEmployee.data, 'pinHash'), false)
  assert.equal((await readAdmin(
    `users/${restaurantId}/permissionProfiles/target-profile`
  )).data().nazwa, 'Profil przed importem')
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
    'employees',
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
  assert.equal(failedOperation.data().employeeAccessResetStarted, true)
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
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth`
  )).data().status, 'blocked')
  assert.equal((await readAdmin(
    `restaurants/${restaurantId}/members/linked-employee-auth/deviceSessions/session-1`
  )).exists(), false)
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

test('restore nie obejmuje ani nie usuwa rejestru Czasu pracy', async () => {
  const ownerUid = 'work-time-backup-owner'
  const employeeId = 'work-time-backup-employee'
  const entryPath = `restaurants/${restaurantId}/workTimeEmployees/${employeeId}/entries/entry-1`
  const startedAt = Timestamp.fromMillis(Date.UTC(2026, 11, 6, 21, 0))
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja kopii testowych',
      ownerAuthUid: ownerUid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${ownerUid}`, {
      authUid: ownerUid,
      restaurantId,
      role: 'owner',
      status: 'active'
    }],
    [`users/${restaurantId}/app/state`, { suppliers: [{ id: 'one', name: 'Pierwsza' }] }],
    [`restaurants/${restaurantId}/workTimeEmployees/${employeeId}`, {
      schemaVersion: 1,
      employeeId,
      openEntryId: 'entry-1'
    }],
    [entryPath, {
      schemaVersion: 1,
      restaurantId,
      employeeId,
      startedAt,
      endedAt: null,
      source: 'self_device'
    }]
  ])
  const backend = createDirectBackend()
  const request = data => createDirectRequest({
    uid: ownerUid,
    data: { restaurantId, ...data }
  })
  const backup = (await backend.handlers.createRestaurantBackup(
    request({})
  )).backup
  assert.equal(Object.keys(backup.modules).some(key => /workTime/i.test(key)), false)
  await seed([[entryPath, {
    schemaVersion: 1,
    restaurantId,
    employeeId,
    startedAt,
    endedAt: Timestamp.fromMillis(Date.UTC(2026, 11, 6, 23, 0)),
    durationMilliseconds: 7_200_000,
    source: 'self_device'
  }]])
  const preview = await backend.handlers.previewRestaurantBackup(request({ backup }))
  await backend.handlers.restoreRestaurantBackup(request({
    backup,
    operationId: preview.operationId,
    confirmDeletions: true
  }))
  const preserved = (await readAdmin(entryPath)).data()
  assert.equal(preserved.durationMilliseconds, 7_200_000)
  assert.equal(preserved.endedAt.toMillis(), Date.UTC(2026, 11, 6, 23, 0))
})
