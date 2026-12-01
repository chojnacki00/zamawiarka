import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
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
  buildManagerAvailabilityWrite
} from '../src/utils/scheduleAvailability.js'
import {
  evaluateAvailabilityDayCoverage
} from '../src/utils/scheduleAvailabilityCoverage.js'
import {
  buildOpenedPeriodDaySnapshots
} from '../src/utils/schedulePeriodDemandLifecycle.js'
import {
  buildDemandDaySnapshot,
  buildPlanningContextSnapshot,
  buildWorkingShiftsFromDemandDay,
  PLANNING_CONTEXT_VERSION
} from '../src/utils/schedulePlanningContext.js'
import {
  buildScheduleEmployeeProjection,
  normalizeScheduleEmployeeProjection
} from '../src/utils/scheduleEmployeeProjection.js'
import {
  buildScheduleGeneratorPreviewInput
} from '../src/utils/scheduleGeneratorPreview.js'
import {
  createGeneratorInputFixture,
  generateScheduleProposal
} from '../src/domain/scheduleGenerator/index.js'
import {
  buildAvailabilityPeriodOpenedEvent,
  buildAvailabilityPeriodOpenedEventId
} from '../src/utils/notificationRules.js'

let rulesEnv
let appCounter = 0
const apps = []
const restaurantId = 'availability-backend-restaurant'
const profileId = 'availability-profile'
const managerProfileId = 'availability-manager-profile'
const dates = ['2026-12-07', '2026-12-08']

const createVerifiedClient = async employeeId => {
  appCounter += 1
  const app = initializeApp({
    apiKey: 'demo-api-key',
    projectId: emulatorConfig.projectId,
    authDomain: `${emulatorConfig.projectId}.firebaseapp.com`,
    appId: `availability-test-${appCounter}`
  }, `availability-test-${appCounter}`)
  const auth = getAuth(app)
  connectAuthEmulator(
    auth,
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}`,
    { disableWarnings: true }
  )
  const credential = await createUserWithEmailAndPassword(
    auth,
    `${employeeId}-${appCounter}@example.test`,
    'Testowe-haslo-123'
  )
  await sendEmailVerification(credential.user)
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/oobCodes`
  )
  assert.equal(response.ok, true)
  const oobCodes = (await response.json()).oobCodes || []
  const code = oobCodes.find(item => (
    item.requestType === 'VERIFY_EMAIL' &&
    item.email === credential.user.email
  ))?.oobCode
  assert.ok(code)
  await applyActionCode(auth, code)
  await credential.user.reload()
  await credential.user.getIdToken(true)

  const db = getFirestore(app)
  connectFirestoreEmulator(
    db,
    emulatorConfig.host,
    emulatorConfig.firestorePort
  )
  const functions = getFunctions(app, 'europe-west1')
  connectFunctionsEmulator(
    functions,
    emulatorConfig.host,
    emulatorConfig.functionsPort
  )
  apps.push(app)

  return {
    app,
    auth,
    db,
    user: credential.user,
    authTime: Number(
      (await credential.user.getIdTokenResult()).claims.auth_time
    ),
    save: httpsCallable(functions, 'saveEmployeeAvailability')
  }
}

const clearAuthEmulator = async () => {
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/accounts`,
    { method: 'DELETE' }
  )
  assert.equal(response.ok, true)
}

const seed = async documents => {
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    const db = adminContext.firestore()
    await Promise.all(documents.map(([path, data]) => (
      setDoc(doc(db, path), data)
    )))
  })
}

const readAsAdmin = async path => {
  let snapshot
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    snapshot = await getDoc(doc(adminContext.firestore(), path))
  })
  return snapshot
}

const demandModelSnapshot = {
  id: 'model-1',
  name: 'Model sali',
  days: {
    monday: [{
      id: 'monday-waiter',
      positionId: 'waiter',
      positionNameSnapshot: 'Kelner',
      from: '10:00',
      to: '22:00',
      requiredPeople: 2
    }],
    tuesday: [{
      id: 'tuesday-waiter',
      positionId: 'waiter',
      positionNameSnapshot: 'Kelner',
      from: '10:00',
      to: '22:00',
      requiredPeople: 2
    }]
  }
}

const seedScenario = async clients => {
  const future = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000)
  const documents = [
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja testowa',
      ownerAuthUid: 'availability-owner',
      status: 'active',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now()
    }],
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-1`, {
      id: 'period-1',
      name: 'Okres testowy',
      status: 'open',
      dateFrom: dates[0],
      dateTo: dates[1],
      blockedDates: [],
      demandModelId: 'model-1',
      closesAt: future
    }],
    [`users/${restaurantId}/permissionProfiles/${profileId}`, {
      nazwa: 'Grafik pracownika',
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: false
      }
    }],
    ...dates.map(date => [`users/${restaurantId}/dyspozycje_dni/${date}`, {
      date,
      availabilityStatus: 'open',
      availabilityClosesAt: future,
      availabilityDisabled: false,
      sourcePeriodId: 'period-1',
      demandModelId: 'model-1',
      demandModelSnapshot
    }])
  ]
  for (const [employeeId, client] of Object.entries(clients)) {
    documents.push(
      [`users/${restaurantId}/employees/${employeeId}`, {
        imie: employeeId.toUpperCase(),
        nazwisko: 'Test',
        aktywny: true,
        permissionProfileId: profileId,
        positionAssignments: [{
          positionId: 'waiter',
          competencyStars: 3
        }],
        schedulePositionIds: ['waiter'],
        scheduleCompetencyStars: [3]
      }],
      [`users/${restaurantId}/scheduleEmployees/${employeeId}`, {
        id: employeeId,
        employeeId,
        imie: employeeId.toUpperCase(),
        nazwisko: 'Test',
        aktywny: true,
        archived: false,
        deletionPending: false,
        positionIds: ['waiter'],
        competencyStars: [3],
        employeeGroupIds: [],
        employmentProfileId: null,
        employmentPercentage: null,
        schemaVersion: 1,
        updatedAt: Timestamp.now()
      }],
      [`restaurants/${restaurantId}/members/${client.user.uid}`, {
        authUid: client.user.uid,
        restaurantId,
        employeeId,
        permissionProfileId: profileId,
        role: 'employee',
        status: 'active'
      }],
      [`restaurants/${restaurantId}/members/${client.user.uid}` +
        `/deviceSessions/${client.authTime}`, {
        authUid: client.user.uid,
        authTime: client.authTime,
        restaurantId,
        employeeId,
        status: 'active'
      }]
    )
  }
  await seed(documents)
}

const entry = (date, type, extra = {}) => ({
  date,
  type,
  note: '',
  ...extra
})

const callSave = (client, entries) => client.save({
  restaurantId,
  entries
})

const employeeRecord = ({
  employeeId,
  permissionProfileId = profileId,
  positions = [{ positionId: 'waiter', competencyStars: 3 }]
}) => ({
  id: employeeId,
  imie: employeeId.toUpperCase(),
  nazwisko: 'Test',
  aktywny: true,
  archived: false,
  deletionPending: false,
  permissionProfileId,
  positionAssignments: positions,
  schedulePositionIds: positions.map(item => item.positionId),
  scheduleCompetencyStars: positions.map(item => item.competencyStars),
  employeeGroupIds: [],
  employmentProfileId: null,
  employmentPercentage: null,
  updatedAt: Timestamp.now()
})

const seedManagerAccess = async manager => {
  const managerEmployee = employeeRecord({
    employeeId: 'manager-employee',
    permissionProfileId: managerProfileId,
    positions: []
  })
  await seed([
    [`users/${restaurantId}/permissionProfiles/${managerProfileId}`, {
      nazwa: 'Manager Grafiku i zespołu',
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true,
        can_manage_employees: true,
        can_manage_roles: false
      }
    }],
    [`users/${restaurantId}/employees/manager-employee`, managerEmployee],
    [`users/${restaurantId}/scheduleEmployees/manager-employee`,
      buildScheduleEmployeeProjection(
        managerEmployee,
        'manager-employee',
        { updatedAt: managerEmployee.updatedAt }
      )],
    [`restaurants/${restaurantId}/members/${manager.user.uid}`, {
      authUid: manager.user.uid,
      restaurantId,
      employeeId: 'manager-employee',
      permissionProfileId: managerProfileId,
      role: 'employee',
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${manager.user.uid}` +
      `/deviceSessions/${manager.authTime}`, {
      authUid: manager.user.uid,
      authTime: manager.authTime,
      restaurantId,
      employeeId: 'manager-employee',
      status: 'active'
    }]
  ])
}

const openPeriodAsManager = async ({
  manager,
  periodId,
  demandModel,
  positions
}) => {
  const periodRef = doc(
    manager.db,
    `users/${restaurantId}/grafik_okresy_dyspozycji/${periodId}`
  )
  const periodSnapshot = await getDoc(periodRef)
  assert.equal(periodSnapshot.exists(), true)
  const period = { id: periodId, ...periodSnapshot.data() }
  const openedDaySnapshots = buildOpenedPeriodDaySnapshots({
    period,
    demandModel,
    positions
  })
  const eventId = buildAvailabilityPeriodOpenedEventId(periodId, 1)
  const batch = writeBatch(manager.db)
  batch.update(periodRef, {
    status: 'open',
    openedAt: serverTimestamp(),
    firstOpenedAt: serverTimestamp(),
    notificationOpenSequence: 1,
    notificationOpenEventId: eventId,
    periodRevision: 1,
    demandModelNameSnapshot: demandModel.name,
    demandModelSnapshotSchemaVersion: 1,
    demandModelSnapshot: openedDaySnapshots[0].demandModelSnapshot,
    updatedAt: serverTimestamp()
  })
  openedDaySnapshots.forEach(day => {
    batch.set(doc(
      manager.db,
      `users/${restaurantId}/dyspozycje_dni/${day.date}`
    ), {
      ...day,
      availabilityStatus: 'open',
      availabilityClosesAt: period.closesAt,
      availabilityDisabled: (period.blockedDates || []).includes(day.date),
      updatedAt: serverTimestamp()
    })
  })
  batch.set(doc(
    manager.db,
    `restaurants/${restaurantId}/notificationEvents/${eventId}`
  ), buildAvailabilityPeriodOpenedEvent({
    restaurantId,
    periodId,
    openSequence: 1,
    dateFrom: period.dateFrom,
    dateTo: period.dateTo,
    createdAt: serverTimestamp(),
    createdByAuthUid: manager.user.uid
  }))
  await batch.commit()
  return openedDaySnapshots
}

const readTeamState = async manager => {
  const [employeeSnapshots, availabilitySnapshots] = await Promise.all([
    getDocs(collection(manager.db, `users/${restaurantId}/scheduleEmployees`)),
    getDocs(collection(manager.db, `users/${restaurantId}/grafik_dyspozycyjnosc`))
  ])
  return {
    employees: employeeSnapshots.docs.map(snapshot => (
      normalizeScheduleEmployeeProjection(snapshot.data(), snapshot.id)
    )),
    availability: availabilitySnapshots.docs.map(snapshot => ({
      id: snapshot.id,
      ...snapshot.data()
    }))
  }
}

before(async () => {
  rulesEnv = await initializeTestEnvironment({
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
  await Promise.all([
    clearAuthEmulator(),
    rulesEnv.clearFirestore()
  ])
})

after(async () => {
  await rulesEnv.cleanup()
  await Promise.all(apps.map(app => deleteApp(app)))
})

test('backend blokuje pogorszenie obsady, a bezpośredni zapis klienta jest zabroniony', async () => {
  const first = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  await seedScenario({
    'employee-a': first,
    'employee-b': second,
    'employee-c': third
  })

  await assert.rejects(
    setDoc(
      doc(
        first.db,
        `users/${restaurantId}/grafik_dyspozycyjnosc/employee-a_${dates[0]}`
      ),
      {
        employeeId: 'employee-a',
        date: dates[0],
        type: 'unavailable'
      }
    ),
    error => error?.code === 'permission-denied'
  )

  await callSave(first, [entry(dates[0], 'unavailable')])
  await assert.rejects(
    callSave(second, [entry(dates[0], 'partial', {
      timeFrom: '12:00',
      timeTo: '22:00'
    })]),
    error => (
      error?.code === 'functions/failed-precondition' &&
      error?.details?.code === 'availability-coverage-would-worsen' &&
      error?.details?.dates?.includes(dates[0])
    )
  )

  const deniedSnapshot = await readAsAdmin(
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-b_${dates[0]}`
  )
  assert.equal(deniedSnapshot.exists(), false)

  await callSave(second, [entry(dates[0], 'preferred_off')])
  const allowedSnapshot = await getDoc(doc(
    second.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-b_${dates[0]}`
  ))
  assert.equal(allowedSnapshot.data()?.type, 'preferred_off')
})

test('zapis wielu dni jest atomowy, gdy choć jeden dzień pogarsza obsadę', async () => {
  const first = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  await seedScenario({
    'employee-a': first,
    'employee-b': second,
    'employee-c': third
  })
  await callSave(first, [entry(dates[0], 'unavailable')])

  await assert.rejects(
    callSave(second, [
      entry(dates[0], 'unavailable'),
      entry(dates[1], 'unavailable')
    ]),
    error => error?.code === 'functions/failed-precondition'
  )

  const secondDateSnapshot = await readAsAdmin(
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-b_${dates[1]}`
  )
  assert.equal(secondDateSnapshot.exists(), false)
})

test('aktywna operacja przywracania blokuje także zapis dyspozycji przez backend', async () => {
  const employee = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  await seedScenario({
    'employee-a': employee,
    'employee-b': second,
    'employee-c': third
  })
  await seed([[
    `restaurants/${restaurantId}/backupControl/restore`,
    {
      operationId: 'restore-in-progress',
      status: 'running',
      expiresAt: Timestamp.fromMillis(Date.now() + 60_000)
    }
  ]])

  await assert.rejects(
    callSave(employee, [entry(dates[0], 'full')]),
    error => (
      error?.code === 'functions/aborted' &&
      error?.details?.code === 'backup-restore-in-progress'
    )
  )
  assert.equal(
    (await readAsAdmin(
      `users/${restaurantId}/grafik_dyspozycyjnosc/employee-a_${dates[0]}`
    )).exists(),
    false
  )
})

test('nadrzędny wpis managera pozostaje obowiązujący po zapisie pracownika', async () => {
  const employee = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  await seedScenario({
    'employee-a': employee,
    'employee-b': second,
    'employee-c': third
  })
  await seed([[
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-a_${dates[0]}`,
    {
      employeeId: 'employee-a',
      date: dates[0],
      periodId: 'period-1',
      type: 'unavailable',
      effectiveSource: 'manager',
      managerEntry: {
        periodId: 'period-1',
        type: 'unavailable',
        timeFrom: null,
        timeTo: null,
        note: '',
        enteredById: 'manager-1',
        enteredByName: 'Manager'
      }
    }
  ]])

  await callSave(employee, [entry(dates[0], 'full')])
  const snapshot = await getDoc(doc(
    employee.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-a_${dates[0]}`
  ))
  assert.equal(snapshot.data()?.type, 'unavailable')
  assert.equal(snapshot.data()?.effectiveSource, 'manager')
  assert.equal(snapshot.data()?.employeeEntry?.type, 'full')
})

test('backend odrzuca niezatwierdzoną sesję i zamknięty okres', async () => {
  const employee = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  await seedScenario({
    'employee-a': employee,
    'employee-b': second,
    'employee-c': third
  })
  const sessionPath = `restaurants/${restaurantId}/members/${employee.user.uid}` +
    `/deviceSessions/${employee.authTime}`

  await seed([[sessionPath, {
    authUid: employee.user.uid,
    authTime: employee.authTime,
    restaurantId,
    employeeId: 'employee-a',
    status: 'disconnected'
  }]])
  await assert.rejects(
    callSave(employee, [entry(dates[0], 'unavailable')]),
    error => error?.code === 'functions/permission-denied'
  )

  await seed([
    [sessionPath, {
      authUid: employee.user.uid,
      authTime: employee.authTime,
      restaurantId,
      employeeId: 'employee-a',
      status: 'active'
    }],
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-1`, {
      id: 'period-1',
      name: 'Okres testowy',
      status: 'closed',
      dateFrom: dates[0],
      dateTo: dates[1],
      blockedDates: [],
      demandModelId: 'model-1'
    }]
  ])
  await assert.rejects(
    callSave(employee, [entry(dates[0], 'unavailable')]),
    error => (
      error?.code === 'functions/failed-precondition' &&
      error?.details?.code === 'availability-day-not-editable'
    )
  )
})

test('równoczesne ograniczenia nie omijają kontroli obsady', async () => {
  const first = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  await seedScenario({
    'employee-a': first,
    'employee-b': second,
    'employee-c': third
  })

  const results = await Promise.allSettled([
    callSave(first, [entry(dates[0], 'unavailable')]),
    callSave(second, [entry(dates[0], 'unavailable')])
  ])

  assert.equal(
    results.filter(result => result.status === 'fulfilled').length,
    1
  )
  assert.equal(
    results.filter(result => (
      result.status === 'rejected' &&
      result.reason?.code === 'functions/failed-precondition'
    )).length,
    1
  )
})

test('ponowienie zapisu w tej samej sesji korzysta z aktualnego zespołu po dodaniu kelnera', async () => {
  const first = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  const manager = await createVerifiedClient('manager')
  await seedScenario({
    'employee-a': first,
    'employee-b': second,
    'employee-c': third
  })
  await seedManagerAccess(manager)

  await callSave(first, [entry(dates[0], 'unavailable')])
  await assert.rejects(
    callSave(second, [entry(dates[0], 'unavailable')]),
    error => (
      error?.code === 'functions/failed-precondition' &&
      error?.details?.code === 'availability-coverage-would-worsen'
    )
  )
  assert.equal(
    (await readAsAdmin(
      `users/${restaurantId}/grafik_dyspozycyjnosc/employee-b_${dates[0]}`
    )).exists(),
    false
  )

  const addedEmployee = employeeRecord({ employeeId: 'employee-d' })
  const addEmployeeBatch = writeBatch(manager.db)
  addEmployeeBatch.set(
    doc(manager.db, `users/${restaurantId}/employees/employee-d`),
    addedEmployee
  )
  addEmployeeBatch.set(
    doc(manager.db, `users/${restaurantId}/scheduleEmployees/employee-d`),
    buildScheduleEmployeeProjection(
      addedEmployee,
      'employee-d',
      { updatedAt: addedEmployee.updatedAt }
    )
  )
  await addEmployeeBatch.commit()

  // Ten sam klient, sesja Auth i instancja callable ponawiają zapis bez
  // odświeżenia ekranu ani ponownego pobrania zespołu przez pracownika.
  await callSave(second, [entry(dates[0], 'unavailable')])

  const saved = await readAsAdmin(
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-b_${dates[0]}`
  )
  assert.equal(saved.data()?.employeeEntry?.type, 'unavailable')

  const teamAfterRetry = await readTeamState(manager)
  const coverageAfterRetry = evaluateAvailabilityDayCoverage({
    dateKey: dates[0],
    period: {
      id: 'period-1',
      demandModelId: 'model-1',
      blockedDates: []
    },
    demandModel: demandModelSnapshot,
    employees: teamAfterRetry.employees,
    availabilityByEmployee: Object.fromEntries(
      teamAfterRetry.availability
        .filter(record => record.date === dates[0])
        .map(record => [record.employeeId, record])
    )
  })
  assert.equal(coverageAfterRetry.shortageCount, 0)
})

test('edycja dni wyłączonych działa w szkicu, otwartym i zamkniętym okresie bez utraty dyspozycji', async () => {
  const first = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  const manager = await createVerifiedClient('manager')
  await seedScenario({
    'employee-a': first,
    'employee-b': second,
    'employee-c': third
  })
  await seedManagerAccess(manager)

  const periodRef = doc(
    manager.db,
    `users/${restaurantId}/grafik_okresy_dyspozycji/period-1`
  )
  const dayRef = date => doc(
    manager.db,
    `users/${restaurantId}/dyspozycje_dni/${date}`
  )
  const closesAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000)
  const positions = [{
    id: 'waiter',
    nazwa: 'Kelner',
    scheduleColor: '#2563eb',
    active: true
  }]

  await seed([
    [`users/${restaurantId}/scheduleDemandModels/model-1`, demandModelSnapshot],
    [`users/${restaurantId}/positions/waiter`, positions[0]],
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-1`, {
      id: 'period-1',
      name: 'Okres z edycją dni',
      status: 'draft',
      dateFrom: dates[0],
      dateTo: dates[1],
      blockedDates: [],
      demandModelId: 'model-1',
      closesAt
    }]
  ])
  await Promise.all(dates.map(date => deleteDoc(dayRef(date))))

  await updateDoc(periodRef, {
    blockedDates: [dates[0]],
    updatedAt: serverTimestamp()
  })
  assert.equal((await getDoc(dayRef(dates[0]))).exists(), false)

  await openPeriodAsManager({
    manager,
    periodId: 'period-1',
    demandModel: demandModelSnapshot,
    positions
  })
  assert.equal(
    (await getDoc(dayRef(dates[0]))).data()?.availabilityDisabled,
    true
  )

  const updateBlockedDates = async ({
    blockedDates,
    availabilityStatus
  }) => {
    const batch = writeBatch(manager.db)
    batch.update(periodRef, {
      blockedDates,
      closesAt,
      blockedDatesUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
    dates.forEach(date => {
      batch.set(dayRef(date), {
        date,
        availabilityStatus,
        availabilityClosesAt: closesAt,
        availabilityDisabled: blockedDates.includes(date),
        sourcePeriodId: 'period-1',
        updatedAt: serverTimestamp()
      }, { merge: true })
    })
    await batch.commit()
  }

  await updateBlockedDates({
    blockedDates: [],
    availabilityStatus: 'open'
  })
  await callSave(first, [entry(dates[0], 'preferred_off')])
  const availabilityRef = doc(
    manager.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-a_${dates[0]}`
  )
  const employeeAvailability = (await getDoc(availabilityRef)).data()
  await setDoc(availabilityRef, buildManagerAvailabilityWrite({
    employeeId: 'employee-a',
    dateKey: dates[0],
    periodId: 'period-1',
    type: 'full',
    editorId: 'manager-employee',
    editorName: 'Manager Test',
    enteredAt: Timestamp.now(),
    employeeEntry: employeeAvailability.employeeEntry
  }).data)
  const preservedAvailability = (await getDoc(availabilityRef)).data()
  const preservedDemand = (await getDoc(dayRef(dates[0]))).data()
    ?.demandModelSnapshot

  await updateBlockedDates({
    blockedDates: [dates[0]],
    availabilityStatus: 'open'
  })
  await assert.rejects(
    callSave(first, [entry(dates[0], 'unavailable')]),
    error => (
      error?.code === 'functions/failed-precondition' &&
      error?.details?.code === 'availability-day-not-editable'
    )
  )
  assert.deepEqual((await getDoc(availabilityRef)).data(), preservedAvailability)
  assert.deepEqual(
    (await getDoc(dayRef(dates[0]))).data()?.demandModelSnapshot,
    preservedDemand
  )

  await assert.rejects(
    updateDoc(doc(
      second.db,
      `users/${restaurantId}/grafik_okresy_dyspozycji/period-1`
    ), { blockedDates: [] }),
    error => error?.code === 'permission-denied'
  )
  await assert.rejects(
    setDoc(doc(
      manager.db,
      'users/foreign-restaurant/grafik_okresy_dyspozycji/period-1'
    ), {
      id: 'period-1',
      status: 'draft',
      dateFrom: dates[0],
      dateTo: dates[1],
      blockedDates: []
    }),
    error => error?.code === 'permission-denied'
  )

  await updateBlockedDates({
    blockedDates: [],
    availabilityStatus: 'open'
  })
  await callSave(first, [entry(dates[0], 'unavailable')])
  const afterReenable = (await getDoc(availabilityRef)).data()
  assert.equal(afterReenable.employeeEntry?.type, 'unavailable')
  assert.equal(afterReenable.managerEntry?.type, 'full')

  const periodBeforeRejectedClose = (await getDoc(periodRef)).data()
  const dayBeforeRejectedClose = (await getDoc(dayRef(dates[0]))).data()
  const rejectedCloseBatch = writeBatch(manager.db)
  rejectedCloseBatch.update(periodRef, {
    status: 'closed',
    blockedDates: [dates[0]],
    closesAt,
    closedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  })
  dates.forEach(date => {
    rejectedCloseBatch.set(dayRef(date), {
      availabilityStatus: 'closed',
      availabilityClosesAt: closesAt,
      availabilityDisabled: date === dates[0],
      updatedAt: serverTimestamp()
    }, { merge: true })
  })
  rejectedCloseBatch.set(doc(
    manager.db,
    'users/foreign-restaurant/grafik_okresy_dyspozycji/foreign-period'
  ), {
    id: 'foreign-period',
    status: 'closed',
    dateFrom: dates[0],
    dateTo: dates[1]
  })

  await assert.rejects(
    rejectedCloseBatch.commit(),
    error => error?.code === 'permission-denied'
  )
  assert.equal(
    (await getDoc(periodRef)).data()?.status,
    periodBeforeRejectedClose.status
  )
  assert.deepEqual(
    (await getDoc(periodRef)).data()?.blockedDates,
    periodBeforeRejectedClose.blockedDates
  )
  assert.equal(
    (await getDoc(dayRef(dates[0]))).data()?.availabilityStatus,
    dayBeforeRejectedClose.availabilityStatus
  )
  assert.equal(
    (await getDoc(dayRef(dates[0]))).data()?.availabilityDisabled,
    dayBeforeRejectedClose.availabilityDisabled
  )

  const closeBatch = writeBatch(manager.db)
  closeBatch.update(periodRef, {
    status: 'closed',
    blockedDates: [dates[0]],
    closesAt,
    closedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  })
  dates.forEach(date => {
    closeBatch.set(dayRef(date), {
      availabilityStatus: 'closed',
      availabilityClosesAt: closesAt,
      availabilityDisabled: date === dates[0],
      updatedAt: serverTimestamp()
    }, { merge: true })
  })
  await closeBatch.commit()

  await updateBlockedDates({
    blockedDates: [dates[0]],
    availabilityStatus: 'closed'
  })
  assert.equal((await getDoc(dayRef(dates[0]))).data()?.availabilityDisabled, true)
  assert.equal((await getDoc(dayRef(dates[0]))).data()?.availabilityStatus, 'closed')
  await updateBlockedDates({
    blockedDates: [],
    availabilityStatus: 'closed'
  })
  assert.equal((await getDoc(dayRef(dates[0]))).data()?.availabilityDisabled, false)
  assert.deepEqual((await getDoc(availabilityRef)).data(), afterReenable)
  assert.deepEqual(
    (await getDoc(dayRef(dates[0]))).data()?.demandModelSnapshot,
    preservedDemand
  )

  const reopenEventId = buildAvailabilityPeriodOpenedEventId('period-1', 2)
  const reopenBatch = writeBatch(manager.db)
  reopenBatch.update(periodRef, {
    status: 'open',
    closesAt,
    blockedDates: [dates[1]],
    notificationOpenSequence: 2,
    notificationOpenEventId: reopenEventId,
    reopenedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  })
  dates.forEach(date => {
    reopenBatch.set(dayRef(date), {
      date,
      availabilityStatus: 'open',
      availabilityClosesAt: closesAt,
      availabilityDisabled: date === dates[1],
      sourcePeriodId: 'period-1',
      updatedAt: serverTimestamp()
    }, { merge: true })
  })
  reopenBatch.set(doc(
    manager.db,
    `restaurants/${restaurantId}/notificationEvents/${reopenEventId}`
  ), buildAvailabilityPeriodOpenedEvent({
    restaurantId,
    periodId: 'period-1',
    openSequence: 2,
    dateFrom: dates[0],
    dateTo: dates[1],
    createdAt: serverTimestamp(),
    createdByAuthUid: manager.user.uid
  }))
  await reopenBatch.commit()

  assert.equal((await getDoc(periodRef)).data()?.status, 'open')
  assert.deepEqual((await getDoc(periodRef)).data()?.blockedDates, [dates[1]])
  assert.equal((await getDoc(dayRef(dates[0]))).data()?.availabilityDisabled, false)
  assert.equal((await getDoc(dayRef(dates[1]))).data()?.availabilityDisabled, true)
  assert.deepEqual((await getDoc(availabilityRef)).data(), afterReenable)
})

test('otwarty okres korzysta z aktualnego zespołu, zachowuje wpisy i zamraża zespół dopiero w nowym grafiku', async () => {
  const first = await createVerifiedClient('employee-a')
  const second = await createVerifiedClient('employee-b')
  const third = await createVerifiedClient('employee-c')
  const manager = await createVerifiedClient('manager')
  await seedScenario({
    'employee-a': first,
    'employee-b': second,
    'employee-c': third
  })
  await seedManagerAccess(manager)

  const positions = [
    {
      id: 'waiter',
      nazwa: 'Kelner',
      scheduleColor: '#2563eb',
      active: true
    },
    {
      id: 'cook',
      nazwa: 'Kucharz',
      scheduleColor: '#dc2626',
      active: true
    }
  ]
  const liveDemandModel = {
    id: 'model-1',
    name: 'Sala i kuchnia',
    active: true,
    days: {
      monday: [
        {
          id: 'monday-waiter',
          positionId: 'waiter',
          from: '10:00',
          to: '18:00',
          requiredPeople: 2
        },
        {
          id: 'monday-cook',
          positionId: 'cook',
          from: '10:00',
          to: '18:00',
          requiredPeople: 1
        }
      ],
      tuesday: []
    }
  }
  const closesAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000)
  await seed([
    [`users/${restaurantId}/scheduleDemandModels/model-1`, liveDemandModel],
    ...positions.map(position => [
      `users/${restaurantId}/positions/${position.id}`,
      position
    ]),
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-1`, {
      id: 'period-1',
      name: 'Okres dynamicznego zespołu',
      status: 'draft',
      dateFrom: dates[0],
      dateTo: dates[1],
      blockedDates: [],
      demandModelId: 'model-1',
      closesAt
    }]
  ])
  await Promise.all(dates.map(date => deleteDoc(doc(
    manager.db,
    `users/${restaurantId}/dyspozycje_dni/${date}`
  ))))

  const openedDays = await openPeriodAsManager({
    manager,
    periodId: 'period-1',
    demandModel: liveDemandModel,
    positions
  })
  assert.equal(openedDays[0].sourcePeriodId, 'period-1')
  assert.equal(Object.hasOwn(openedDays[0], 'employees'), false)

  await callSave(first, [entry(dates[0], 'preferred_off')])
  const firstAvailabilityRef = doc(
    manager.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-a_${dates[0]}`
  )
  const firstEmployeeAvailability = (await getDoc(firstAvailabilityRef)).data()
  const managerWrite = buildManagerAvailabilityWrite({
    employeeId: 'employee-a',
    dateKey: dates[0],
    periodId: 'period-1',
    type: 'full',
    editorId: 'manager-employee',
    editorName: 'Manager Test',
    enteredAt: Timestamp.now(),
    employeeEntry: firstEmployeeAvailability.employeeEntry
  })
  await setDoc(firstAvailabilityRef, managerWrite.data)

  const added = await createVerifiedClient('employee-d')
  const addedEmployee = employeeRecord({ employeeId: 'employee-d' })
  const addBatch = writeBatch(manager.db)
  addBatch.set(
    doc(manager.db, `users/${restaurantId}/employees/employee-d`),
    addedEmployee
  )
  addBatch.set(
    doc(manager.db, `users/${restaurantId}/scheduleEmployees/employee-d`),
    buildScheduleEmployeeProjection(
      addedEmployee,
      'employee-d',
      { updatedAt: addedEmployee.updatedAt }
    )
  )
  await addBatch.commit()
  await seed([
    [`restaurants/${restaurantId}/members/${added.user.uid}`, {
      authUid: added.user.uid,
      restaurantId,
      employeeId: 'employee-d',
      permissionProfileId: profileId,
      role: 'employee',
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${added.user.uid}` +
      `/deviceSessions/${added.authTime}`, {
      authUid: added.user.uid,
      authTime: added.authTime,
      restaurantId,
      employeeId: 'employee-d',
      status: 'active'
    }]
  ])

  assert.equal((await getDoc(doc(
    added.db,
    `users/${restaurantId}/grafik_okresy_dyspozycji/period-1`
  ))).data()?.status, 'open')
  assert.equal((await getDoc(doc(
    added.db,
    `users/${restaurantId}/dyspozycje_dni/${dates[0]}`
  ))).data()?.sourcePeriodId, 'period-1')
  await callSave(added, [entry(dates[0], 'unavailable')])

  const beforePositionChange = await readTeamState(manager)
  const availabilityByEmployee = Object.fromEntries(
    beforePositionChange.availability
      .filter(record => record.date === dates[0])
      .map(record => [record.employeeId, record])
  )
  assert.equal(
    beforePositionChange.employees.some(employee => employee.id === 'employee-d'),
    true
  )
  const coverageBefore = evaluateAvailabilityDayCoverage({
    dateKey: dates[0],
    period: { id: 'period-1', demandModelId: 'model-1', blockedDates: [] },
    demandModel: openedDays[0].demandModelSnapshot,
    employees: beforePositionChange.employees,
    availabilityByEmployee
  })
  assert.equal(coverageBefore.shortageCount, 1)
  assert.deepEqual(coverageBefore.affectedPositionNames, ['Kucharz'])

  const generatorSettings = createGeneratorInputFixture().generatorSettings
  const oldPlanningContext = buildPlanningContextSnapshot({
    scheduleId: 'schedule-before-position-change',
    dateKeys: [dates[0]],
    employees: beforePositionChange.employees,
    positions,
    employmentProfiles: [],
    generatorSettings,
    availabilityEntries: beforePositionChange.availability
  })
  const availabilityBeforeUpdate = (await getDoc(firstAvailabilityRef)).data()
  const firstEmployeeRef = doc(
    manager.db,
    `users/${restaurantId}/employees/employee-a`
  )
  const firstEmployeeData = (await getDoc(firstEmployeeRef)).data()
  const updatedAt = Timestamp.now()
  const updatedEmployee = {
    ...firstEmployeeData,
    positionAssignments: [
      { positionId: 'waiter', competencyStars: 3 },
      { positionId: 'cook', competencyStars: 4 }
    ],
    schedulePositionIds: ['waiter', 'cook'],
    scheduleCompetencyStars: [3, 4],
    updatedAt
  }
  const updateBatch = writeBatch(manager.db)
  updateBatch.set(firstEmployeeRef, updatedEmployee, { merge: false })
  updateBatch.set(
    doc(manager.db, `users/${restaurantId}/scheduleEmployees/employee-a`),
    buildScheduleEmployeeProjection(updatedEmployee, 'employee-a', { updatedAt }),
    { merge: false }
  )
  await updateBatch.commit()
  assert.deepEqual(
    (await getDoc(firstAvailabilityRef)).data(),
    availabilityBeforeUpdate
  )

  const afterPositionChange = await readTeamState(manager)
  const coverageAfter = evaluateAvailabilityDayCoverage({
    dateKey: dates[0],
    period: { id: 'period-1', demandModelId: 'model-1', blockedDates: [] },
    demandModel: openedDays[0].demandModelSnapshot,
    employees: afterPositionChange.employees,
    availabilityByEmployee: Object.fromEntries(
      afterPositionChange.availability
        .filter(record => record.date === dates[0])
        .map(record => [record.employeeId, record])
    )
  })
  assert.equal(coverageAfter.shortageCount, 0)
  assert.deepEqual(
    oldPlanningContext.employees
      .find(employee => employee.employeeId === 'employee-a')
      ?.positionAssignments.map(item => item.positionId),
    ['waiter']
  )

  const newPlanningContext = buildPlanningContextSnapshot({
    scheduleId: 'schedule-after-position-change',
    dateKeys: [dates[0]],
    employees: afterPositionChange.employees,
    positions,
    employmentProfiles: [],
    generatorSettings,
    availabilityEntries: afterPositionChange.availability
  })
  const demandDay = buildDemandDaySnapshot({
    dateKey: dates[0],
    demandModel: openedDays[0].demandModelSnapshot,
    positions
  })
  const generatorInput = buildScheduleGeneratorPreviewInput({
    schedule: {
      id: 'schedule-after-position-change',
      name: 'Nowy grafik',
      dateFrom: dates[0],
      dateTo: dates[0],
      planningContextVersion: PLANNING_CONTEXT_VERSION,
      workingRevision: 1
    },
    days: [{
      id: dates[0],
      date: dates[0],
      workingRevision: 1,
      workingShifts: buildWorkingShiftsFromDemandDay(demandDay)
    }],
    planningContext: newPlanningContext
  })
  const proposal = generateScheduleProposal(generatorInput)
  assert.equal(proposal.assignments.length, 3)
  assert.equal(
    proposal.assignments.some(assignment => (
      assignment.positionId === 'cook' &&
      assignment.employeeId === 'employee-a'
    )),
    true
  )
  assert.equal(
    proposal.assignments.some(assignment => assignment.employeeId === 'employee-d'),
    false
  )

  await updateDoc(
    doc(manager.db, `users/${restaurantId}/grafik_okresy_dyspozycji/period-1`),
    { status: 'closed', updatedAt: serverTimestamp() }
  )
  await Promise.all([
    ...dates.map(date => deleteDoc(doc(
      manager.db,
      `users/${restaurantId}/dyspozycje_dni/${date}`
    ))),
    deleteDoc(doc(
      manager.db,
      `users/${restaurantId}/grafik_okresy_dyspozycji/period-1`
    ))
  ])
  const retainedFirst = (await getDoc(firstAvailabilityRef)).data()
  const addedAvailabilityRef = doc(
    manager.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc/employee-d_${dates[0]}`
  )
  assert.equal(retainedFirst.periodId, 'period-1')
  assert.equal(retainedFirst.employeeEntry?.periodId, 'period-1')
  assert.equal(retainedFirst.managerEntry?.periodId, 'period-1')
  assert.equal((await getDoc(addedAvailabilityRef)).data()?.periodId, 'period-1')

  await setDoc(doc(
    manager.db,
    `users/${restaurantId}/grafik_okresy_dyspozycji/period-2`
  ), {
    id: 'period-2',
    name: 'Ponownie utworzony okres',
    status: 'draft',
    dateFrom: dates[0],
    dateTo: dates[1],
    blockedDates: [],
    demandModelId: 'model-1',
    closesAt
  })
  const reopenedDays = await openPeriodAsManager({
    manager,
    periodId: 'period-2',
    demandModel: liveDemandModel,
    positions
  })
  const retainedTeamState = await readTeamState(manager)
  const preservedCoverage = evaluateAvailabilityDayCoverage({
    dateKey: dates[0],
    period: { id: 'period-2', demandModelId: 'model-1', blockedDates: [] },
    demandModel: reopenedDays[0].demandModelSnapshot,
    employees: retainedTeamState.employees,
    availabilityByEmployee: Object.fromEntries(
      retainedTeamState.availability
        .filter(record => record.date === dates[0])
        .map(record => [record.employeeId, record])
    )
  })
  assert.equal(preservedCoverage.shortageCount, 0)
  await callSave(added, [entry(dates[0], 'preferred_off')])
  assert.equal(
    (await getDoc(addedAvailabilityRef)).data()?.employeeEntry?.periodId,
    'period-2'
  )
})
