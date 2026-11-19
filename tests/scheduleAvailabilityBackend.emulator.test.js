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
  connectFirestoreEmulator,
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

let rulesEnv
let appCounter = 0
const apps = []
const restaurantId = 'availability-backend-restaurant'
const profileId = 'availability-profile'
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
        }]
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
