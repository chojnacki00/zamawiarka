import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp } from 'firebase/app'
import { applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, sendEmailVerification, signInWithCustomToken } from 'firebase/auth'
import { collection, connectFirestoreEmulator, deleteDoc, deleteField, doc, getDoc, getDocs, getFirestore, setDoc, Timestamp, updateDoc } from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }

let rulesEnv
let appCounter = 0
const apps = []
const restaurantId = 'work-time-restaurant'

const clearAuthEmulator = async () => {
  const response = await fetch(`http://${emulatorConfig.host}:${emulatorConfig.authPort}/emulator/v1/projects/${emulatorConfig.projectId}/accounts`, { method: 'DELETE' })
  assert.equal(response.ok, true)
}

const waitForWorkTimeCallableRegistration = async () => {
  const callableUrl =
    `http://${emulatorConfig.host}:${emulatorConfig.functionsPort}/` +
    `${emulatorConfig.projectId}/europe-west1/getOwnWorkTimeState`

  // emulators:exec uruchamia test dopiero po odkryciu definicji, ale pierwszy
  // worker HTTP nadal może potrzebować kilku sekund. Nie przerywamy go po
  // sekundzie i nie tworzymy wielu równoległych workerów zimnego startu.
  const registrationDeadline = Date.now() + 120_000
  while (Date.now() < registrationDeadline) {
    try {
      const response = await fetch(callableUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: {} }),
        signal: AbortSignal.timeout(30_000)
      })
      if (response.status !== 404) return
    } catch {
      // Na zimnym starcie port może działać przed rejestracją callable.
    }
    await new Promise(resolve => setTimeout(resolve, 1_000))
  }
  throw new Error('Emulator Functions nie zarejestrował funkcji Czasu pracy na czas.')
}

const createVerifiedClient = async label => {
  appCounter += 1
  const app = initializeApp({ apiKey: 'demo-api-key', projectId: emulatorConfig.projectId, authDomain: `${emulatorConfig.projectId}.firebaseapp.com`, appId: `work-time-${appCounter}` }, `work-time-${appCounter}`)
  const auth = getAuth(app)
  connectAuthEmulator(auth, `http://${emulatorConfig.host}:${emulatorConfig.authPort}`, { disableWarnings: true })
  const credential = await createUserWithEmailAndPassword(auth, `${label}-${appCounter}@example.test`, 'Testowe-haslo-123!')
  await sendEmailVerification(credential.user)
  const response = await fetch(`http://${emulatorConfig.host}:${emulatorConfig.authPort}/emulator/v1/projects/${emulatorConfig.projectId}/oobCodes`)
  const codes = (await response.json()).oobCodes || []
  const code = codes.find(item => item.requestType === 'VERIFY_EMAIL' && item.email === credential.user.email)?.oobCode
  await applyActionCode(auth, code)
  await credential.user.reload()
  await credential.user.getIdToken(true)
  const authTime = Number((await credential.user.getIdTokenResult()).claims.auth_time)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, emulatorConfig.host, emulatorConfig.firestorePort)
  const functions = getFunctions(app, 'europe-west1')
  connectFunctionsEmulator(functions, emulatorConfig.host, emulatorConfig.functionsPort)
  apps.push(app)
  return {
    user: credential.user,
    authTime,
    db,
    employees: httpsCallable(functions, 'listWorkTimeEmployees'),
    openTeam: httpsCallable(functions, 'listOpenWorkTimeEntries'),
    shortcut: httpsCallable(functions, 'getWorkTimeShortcutContext'),
    createQr: httpsCallable(functions, 'createWorkTimeQrCode'),
    state: httpsCallable(functions, 'getOwnWorkTimeState'),
    start: httpsCallable(functions, 'startOwnWorkTime'),
    end: httpsCallable(functions, 'endOwnWorkTime'),
    history: httpsCallable(functions, 'listOwnWorkTimeHistory'),
    correct: httpsCallable(functions, 'correctWorkTimeEntry'),
    addMissing: httpsCallable(functions, 'addMissingWorkTimeEntry'),
    cancel: httpsCallable(functions, 'cancelWorkTimeEntry'),
    listTerminals: httpsCallable(functions, 'listWorkTimeQrTerminals'),
    createTerminalActivation: httpsCallable(functions, 'createWorkTimeQrTerminalActivation'),
    claimTerminalActivation: httpsCallable(functions, 'claimWorkTimeQrTerminalActivation'),
    approveTerminalActivation: httpsCallable(functions, 'approveWorkTimeQrTerminalActivation'),
    terminalActivationStatus: httpsCallable(functions, 'getWorkTimeQrTerminalActivationStatus'),
    renameTerminal: httpsCallable(functions, 'renameWorkTimeQrTerminal'),
    revokeTerminal: httpsCallable(functions, 'revokeWorkTimeQrTerminal'),
    deleteTerminal: httpsCallable(functions, 'deleteWorkTimeQrTerminal')
  }
}

const createTerminalClient = async ({ customToken, installationSecret }) => {
  appCounter += 1
  const app = initializeApp({ apiKey: 'demo-api-key', projectId: emulatorConfig.projectId, authDomain: `${emulatorConfig.projectId}.firebaseapp.com`, appId: `work-time-terminal-${appCounter}` }, `work-time-terminal-${appCounter}`)
  const auth = getAuth(app)
  connectAuthEmulator(auth, `http://${emulatorConfig.host}:${emulatorConfig.authPort}`, { disableWarnings: true })
  await signInWithCustomToken(auth, customToken)
  const db = getFirestore(app)
  connectFirestoreEmulator(db, emulatorConfig.host, emulatorConfig.firestorePort)
  const functions = getFunctions(app, 'europe-west1')
  connectFunctionsEmulator(functions, emulatorConfig.host, emulatorConfig.functionsPort)
  apps.push(app)
  return {
    user: auth.currentUser,
    db,
    context: data => httpsCallable(functions, 'getWorkTimeQrTerminalContext')({ installationSecret, ...data }),
    createQr: data => httpsCallable(functions, 'createWorkTimeTerminalQrCode')({ installationSecret, ...data }),
    start: data => httpsCallable(functions, 'startOwnWorkTime')(data),
    employees: data => httpsCallable(functions, 'listWorkTimeEmployees')(data),
    backup: data => httpsCallable(functions, 'createRestaurantBackup')(data),
    platform: data => httpsCallable(functions, 'listPlatformRestaurants')(data)
  }
}

const seed = async documents => rulesEnv.withSecurityRulesDisabled(async context => {
  await Promise.all(documents.map(([path, data]) => setDoc(doc(context.firestore(), path), data)))
})

const seedEmployee = async (
  client,
  employeeId,
  {
    permission = true,
    teamPermission = false,
    correctionPermission = false,
    displayQrPermission = false,
    registerWithoutQrPermission = true,
    manageTerminalsPermission = false,
    status = 'active',
    active = true,
    archived = false
  } = {}
) => {
  const now = Timestamp.now()
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'Test', ownerAuthUid: 'owner', status: 'active', createdAt: now, updatedAt: now }],
    [`users/${restaurantId}/employees/${employeeId}`, { id: employeeId, imie: 'Test', nazwisko: employeeId, aktywny: active, archived, permissionProfileId: `${employeeId}-profile` }],
    [`users/${restaurantId}/scheduleEmployees/${employeeId}`, { id: employeeId, employeeId, imie: 'Test', nazwisko: employeeId, aktywny: active, archived, deletionPending: false, positionIds: [], competencyStars: [], employeeGroupIds: [], schemaVersion: 1 }],
    [`users/${restaurantId}/permissionProfiles/${employeeId}-profile`, { nazwa: 'Czas pracy', uprawnienia: { can_use_work_time: permission, can_manage_team_work_time: teamPermission, can_correct_work_time: correctionPermission, can_display_work_time_qr: displayQrPermission, can_register_work_time_without_qr: registerWithoutQrPermission, can_manage_work_time_qr_terminals: manageTerminalsPermission } }],
    [`restaurants/${restaurantId}/members/${client.user.uid}`, { authUid: client.user.uid, restaurantId, employeeId, permissionProfileId: `${employeeId}-profile`, role: 'employee', status: 'active' }],
    [`restaurants/${restaurantId}/members/${client.user.uid}/deviceSessions/${client.authTime}`, { authUid: client.user.uid, authTime: client.authTime, restaurantId, employeeId, deviceId: `${employeeId}-device`, status }]
  ])
}

const seedScheduleEmployee = async (
  employeeId,
  { active = true, archived = false, firstName = 'Osoba', lastName = employeeId } = {}
) => seed([[
  `users/${restaurantId}/scheduleEmployees/${employeeId}`,
  {
    id: employeeId,
    employeeId,
    imie: firstName,
    nazwisko: lastName,
    aktywny: active,
    archived,
    deletionPending: false,
    positionIds: [],
    competencyStars: [],
    employeeGroupIds: [],
    schemaVersion: 1,
    email: 'pole-nie-powinno-trafić-do-odpowiedzi@example.test',
    permissionProfileId: 'private-profile'
  }
]])

const callData = promise => promise.then(result => result.data)
const requestId = suffix => `work_time_request_${suffix}_123456789`
const rejectsWithCode = code => error => {
  assert.equal(error?.code, `functions/${code}`)
  return true
}

before(async () => {
  rulesEnv = await initializeTestEnvironment({ projectId: emulatorConfig.projectId, firestore: { host: emulatorConfig.host, port: emulatorConfig.firestorePort, rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') } })
  await waitForWorkTimeCallableRegistration()
})
beforeEach(async () => { await rulesEnv.clearFirestore(); await clearAuthEmulator() })
after(async () => { await Promise.all(apps.map(app => deleteApp(app))); await rulesEnv.cleanup() })

test('rozpoczęcie, odtworzenie stanu, zakończenie i historia używają czasu backendu', async () => {
  const client = await createVerifiedClient('basic')
  await seedEmployee(client, 'employee-basic')
  const started = await callData(client.start({
    restaurantId,
    requestId: requestId('start'),
    startedAtMillis: 0
  }))
  assert.equal(started.entry.isOpen, true)
  assert.equal(started.entry.employeeId, 'employee-basic')
  assert.equal(started.entry.restaurantTimeZone, 'Europe/Warsaw')
  const state = await callData(client.state({ restaurantId }))
  assert.equal(state.openEntry.id, started.entry.id)
  const ended = await callData(client.end({ restaurantId, requestId: requestId('end'), entryId: started.entry.id }))
  assert.equal(ended.entry.isOpen, false)
  assert.ok(ended.entry.endedAtMillis >= ended.entry.startedAtMillis)
  const finalState = await callData(client.state({ restaurantId }))
  assert.equal(finalState.openEntry, null)
  const history = await callData(client.history({ restaurantId, pageSize: 10 }))
  assert.equal(history.entries.length, 1)
  assert.equal(history.entries[0].id, started.entry.id)
  await assert.rejects(
    () => client.state({ restaurantId, employeeId: 'other-employee' }),
    rejectsWithCode('permission-denied')
  )
})

test('lista Aktualnie w pracy jest wspólnym źródłem liczby i nie ujawnia prywatnych pól', async () => {
  const manager = await createVerifiedClient('open-team-manager')
  await seedEmployee(manager, 'open-team-manager', { teamPermission: true })
  await seedScheduleEmployee('open-team-active', {
    firstName: 'Anna', lastName: 'Żuraw'
  })
  await seedScheduleEmployee('open-team-inactive', {
    active: false, archived: true, firstName: 'Beata', lastName: 'Ącki'
  })
  await seedScheduleEmployee('open-team-cancelled')
  const startedAt = Timestamp.fromMillis(Date.now() - 2 * 60 * 60 * 1000)
  const cancelledAt = Timestamp.fromMillis(Date.now() - 60 * 60 * 1000)
  await seed([
    [`restaurants/${restaurantId}/workTimeEmployees/open-team-active`, { employeeId: 'open-team-active', openEntryId: 'open-active-entry' }],
    [`restaurants/${restaurantId}/workTimeEmployees/open-team-active/entries/open-active-entry`, { schemaVersion: 1, restaurantId, employeeId: 'open-team-active', startedAt, effectiveStartedAt: startedAt, endedAt: null, effectiveEndedAt: null, revision: 2, source: 'self_device' }],
    [`restaurants/${restaurantId}/workTimeEmployees/open-team-inactive`, { employeeId: 'open-team-inactive', openEntryId: 'open-inactive-entry' }],
    [`restaurants/${restaurantId}/workTimeEmployees/open-team-inactive/entries/open-inactive-entry`, { schemaVersion: 1, restaurantId, employeeId: 'open-team-inactive', startedAt, effectiveStartedAt: startedAt, endedAt: null, effectiveEndedAt: null, revision: 0, source: 'self_device' }],
    [`restaurants/${restaurantId}/workTimeEmployees/open-team-cancelled`, { employeeId: 'open-team-cancelled', openEntryId: 'open-cancelled-entry' }],
    [`restaurants/${restaurantId}/workTimeEmployees/open-team-cancelled/entries/open-cancelled-entry`, { schemaVersion: 1, restaurantId, employeeId: 'open-team-cancelled', startedAt, effectiveStartedAt: startedAt, endedAt: null, effectiveEndedAt: null, revision: 1, cancellation: { cancelledAt }, source: 'self_device' }]
  ])

  const result = await callData(manager.openTeam({ restaurantId }))
  assert.equal(result.count, 2)
  assert.equal(result.entries.length, result.count)
  assert.ok(Number.isFinite(result.calculatedAtMillis))
  assert.deepEqual(result.entries.map(item => item.employee.id).sort(), [
    'open-team-active', 'open-team-inactive'
  ])
  const inactive = result.entries.find(item => item.employee.id === 'open-team-inactive')
  assert.equal(inactive.employee.archived, true)
  assert.equal(inactive.entry.revision, 0)
  assert.equal('email' in inactive.employee, false)
  assert.equal('permissionProfileId' in inactive.employee, false)

  const ended = await callData(manager.end({
    restaurantId,
    employeeId: 'open-team-active',
    entryId: 'open-active-entry',
    expectedRevision: 2,
    requestId: requestId('open-team-manager-end')
  }))
  assert.equal(ended.entry.isOpen, false)
  const afterEnd = await callData(manager.openTeam({ restaurantId }))
  assert.equal(afterEnd.count, 1)
  assert.equal(afterEnd.entries[0].employee.id, 'open-team-inactive')

  await assert.rejects(() => manager.correct({
    restaurantId,
    employeeId: 'open-team-inactive',
    entryId: 'open-inactive-entry',
    expectedRevision: 0,
    requestId: requestId('open-team-correction-denied'),
    startedAtMillis: startedAt.toMillis(),
    endedAtMillis: Date.now(),
    reason: 'Próba korekty bez uprawnienia.'
  }), rejectsWithCode('permission-denied'))

  const ordinary = await createVerifiedClient('open-team-denied')
  await seedEmployee(ordinary, 'open-team-denied')
  await assert.rejects(
    () => ordinary.openTeam({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
  await assert.rejects(
    () => manager.openTeam({ restaurantId: 'foreign-restaurant' }),
    rejectsWithCode('permission-denied')
  )
})

test('zakończenie z listy chroni rewizję, a korekta i zamknięcie są atomowe z audytem', async () => {
  const manager = await createVerifiedClient('open-team-correction-manager')
  await seedEmployee(manager, 'open-team-correction-manager', {
    teamPermission: true,
    correctionPermission: true
  })
  await seedScheduleEmployee('open-team-correction-target')
  const opened = await callData(manager.start({
    restaurantId,
    employeeId: 'open-team-correction-target',
    requestId: requestId('open-team-correction-start')
  }))
  const correctedStart = opened.entry.startedAtMillis - 30 * 60 * 1000

  await assert.rejects(() => manager.end({
    restaurantId,
    employeeId: 'open-team-correction-target',
    entryId: opened.entry.id,
    expectedRevision: 7,
    requestId: requestId('open-team-stale-revision')
  }), rejectsWithCode('aborted'))

  const completed = await callData(manager.correct({
    restaurantId,
    employeeId: 'open-team-correction-target',
    entryId: opened.entry.id,
    expectedRevision: opened.entry.revision,
    requestId: requestId('open-team-correct-and-end'),
    startedAtMillis: correctedStart,
    endedAtMillis: Date.now() - 1_000,
    description: 'Zamknięcie po korekcie.',
    reason: 'Skorygowano zapomniane zakończenie.'
  }))
  assert.equal(completed.entry.isOpen, false)
  assert.equal(completed.entry.corrections[0].kind, 'complete_open_entry')
  assert.equal(completed.entry.corrections[0].author.employeeId, 'open-team-correction-manager')
  const list = await callData(manager.openTeam({ restaurantId }))
  assert.equal(list.entries.some(item => item.employee.id === 'open-team-correction-target'), false)
  const state = await callData(manager.state({
    restaurantId,
    employeeId: 'open-team-correction-target'
  }))
  assert.equal(state.openEntry, null)
})

test('ponowienie i równoległe rozpoczęcie nie tworzą drugiej otwartej obecności', async () => {
  const client = await createVerifiedClient('idempotent')
  await seedEmployee(client, 'employee-idempotent')
  const sameId = requestId('same-start')
  const first = await callData(client.start({ restaurantId, requestId: sameId }))
  const repeated = await callData(client.start({ restaurantId, requestId: sameId }))
  assert.equal(repeated.entry.id, first.entry.id)
  assert.equal(repeated.repeated, true)
  await callData(client.end({
    restaurantId,
    requestId: requestId('same-end'),
    entryId: first.entry.id
  }))
  const results = await Promise.allSettled([
    client.start({ restaurantId, requestId: requestId('parallel-a') }),
    client.start({ restaurantId, requestId: requestId('parallel-b') })
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.filter(result => result.status === 'rejected').length, 1)
  const history = await callData(client.history({ restaurantId, pageSize: 10 }))
  assert.equal(history.entries.length, 2)
  assert.equal(history.entries.filter(entry => entry.isOpen).length, 1)
  const firstPage = await callData(client.history({ restaurantId, pageSize: 1 }))
  assert.equal(firstPage.entries.length, 1)
  assert.ok(firstPage.nextCursor)
  const secondPage = await callData(client.history({
    restaurantId,
    pageSize: 1,
    cursor: firstPage.nextCursor
  }))
  assert.equal(secondPage.entries.length, 1)
  assert.notEqual(secondPage.entries[0].id, firstPage.entries[0].id)
})

test('stare żądanie zakończenia nie zamyka późniejszej obecności', async () => {
  const client = await createVerifiedClient('stale')
  await seedEmployee(client, 'employee-stale')
  const first = await callData(client.start({ restaurantId, requestId: requestId('first-start') }))
  const oldEndId = requestId('first-end')
  await callData(client.end({ restaurantId, requestId: oldEndId, entryId: first.entry.id }))
  const second = await callData(client.start({ restaurantId, requestId: requestId('second-start') }))
  const replay = await callData(client.end({ restaurantId, requestId: oldEndId, entryId: first.entry.id }))
  assert.equal(replay.entry.id, first.entry.id)
  const state = await callData(client.state({ restaurantId }))
  assert.equal(state.openEntry.id, second.entry.id)
})

test('backend odrzuca brak uprawnienia, cofnięte urządzenie i obcą restaurację', async () => {
  const client = await createVerifiedClient('access')
  await seedEmployee(client, 'employee-access', { permission: false })
  await assert.rejects(
    () => client.state({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(context.firestore(), `users/${restaurantId}/permissionProfiles/employee-access-profile`), { 'uprawnienia.can_use_work_time': true }))
  await assertSucceeds(getDoc(doc(client.db, `restaurants/${restaurantId}/workTimeEmployees/employee-access`)))
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(context.firestore(), `restaurants/${restaurantId}/members/${client.user.uid}/deviceSessions/${client.authTime}`), { status: 'disconnected' }))
  await assert.rejects(
    () => client.state({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
  await assert.rejects(
    () => client.state({ restaurantId: 'foreign-restaurant' }),
    rejectsWithCode('permission-denied')
  )
})

test('QR i zaufanie PIN egzekwują cztery kombinacje uprawnień po stronie backendu', async () => {
  const displayOnly = await createVerifiedClient('qr-display-only')
  await seedEmployee(displayOnly, 'qr-display-only', {
    displayQrPermission: true,
    registerWithoutQrPermission: false
  })
  const noExtraPermissions = await createVerifiedClient('qr-required')
  await seedEmployee(noExtraPermissions, 'qr-required', {
    registerWithoutQrPermission: false
  })
  const pinOnly = await createVerifiedClient('qr-pin-only')
  await seedEmployee(pinOnly, 'qr-pin-only', {
    registerWithoutQrPermission: true
  })
  const both = await createVerifiedClient('qr-both')
  await seedEmployee(both, 'qr-both', {
    displayQrPermission: true,
    registerWithoutQrPermission: true
  })

  const displayContext = await callData(displayOnly.shortcut({ restaurantId }))
  assert.equal(displayContext.canDisplayWorkTimeQr, true)
  assert.equal(displayContext.canRegisterWorkTimeWithoutQr, false)
  const pinContext = await callData(pinOnly.shortcut({ restaurantId }))
  assert.equal(pinContext.canDisplayWorkTimeQr, false)
  assert.equal(pinContext.canRegisterWorkTimeWithoutQr, true)
  const bothContext = await callData(both.shortcut({ restaurantId }))
  assert.equal(bothContext.canDisplayWorkTimeQr, true)
  assert.equal(bothContext.canRegisterWorkTimeWithoutQr, true)

  await assert.rejects(
    () => noExtraPermissions.createQr({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
  await assert.rejects(
    () => pinOnly.createQr({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
  await assert.rejects(
    () => noExtraPermissions.start({
      restaurantId,
      requestId: requestId('qr-required-direct')
    }),
    rejectsWithCode('failed-precondition')
  )

  const firstQr = await callData(displayOnly.createQr({ restaurantId }))
  assert.match(firstQr.qrCredential, /^gm-work-time:1:/)
  assert.equal('employeeId' in firstQr, false)
  assert.equal('authUid' in firstQr, false)
  const firstSecret = firstQr.qrCredential.split(':').at(-1)
  const firstTokenId = (await import('node:crypto'))
    .createHash('sha256').update(firstSecret, 'utf8').digest('hex')
  await assertFails(getDoc(doc(
    noExtraPermissions.db,
    `restaurants/${restaurantId}/workTimeQrTokens/${firstTokenId}`
  )))

  const qrRequestId = requestId('qr-required-valid')
  const qrStarted = await callData(noExtraPermissions.start({
    restaurantId,
    requestId: qrRequestId,
    qrCredential: firstQr.qrCredential
  }))
  assert.equal(qrStarted.entry.isOpen, true)
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `restaurants/${restaurantId}/workTimeQrTokens/${firstTokenId}`
  ), { expiresAt: Timestamp.fromMillis(Date.now() - 1_000) }))
  const repeated = await callData(noExtraPermissions.start({
    restaurantId,
    requestId: qrRequestId,
    qrCredential: firstQr.qrCredential
  }))
  assert.equal(repeated.repeated, true)
  assert.equal(repeated.entry.id, qrStarted.entry.id)

  const expiredTarget = await createVerifiedClient('qr-expired')
  await seedEmployee(expiredTarget, 'qr-expired', {
    registerWithoutQrPermission: false
  })
  await assert.rejects(
    () => expiredTarget.start({
      restaurantId,
      requestId: requestId('qr-expired-start'),
      qrCredential: firstQr.qrCredential
    }),
    rejectsWithCode('failed-precondition')
  )

  const sharedQr = await callData(displayOnly.createQr({ restaurantId }))
  const displayStarted = await callData(displayOnly.start({
    restaurantId,
    requestId: requestId('qr-display-self'),
    qrCredential: sharedQr.qrCredential
  }))
  assert.equal(displayStarted.entry.isOpen, true)
  const sharedTarget = await createVerifiedClient('qr-shared-target')
  await seedEmployee(sharedTarget, 'qr-shared-target', {
    registerWithoutQrPermission: false
  })
  const sharedStarted = await callData(sharedTarget.start({
    restaurantId,
    requestId: requestId('qr-shared-start'),
    qrCredential: sharedQr.qrCredential
  }))
  assert.equal(sharedStarted.entry.isOpen, true)

  const directPinStart = await callData(pinOnly.start({
    restaurantId,
    requestId: requestId('pin-without-qr')
  }))
  assert.equal(directPinStart.entry.isOpen, true)
  const bothStart = await callData(both.start({
    restaurantId,
    requestId: requestId('both-without-qr')
  }))
  assert.equal(bothStart.entry.isOpen, true)
  const bothQr = await callData(both.createQr({ restaurantId }))
  assert.ok(bothQr.expiresAtMillis > bothQr.issuedAtMillis)

  const foreignCredential = sharedQr.qrCredential.replace(
    `:${restaurantId}:`,
    ':foreign-restaurant:'
  )
  await assert.rejects(
    () => expiredTarget.start({
      restaurantId,
      requestId: requestId('qr-foreign-start'),
      qrCredential: foreignCredential
    }),
    rejectsWithCode('permission-denied')
  )

  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `users/${restaurantId}/permissionProfiles/qr-display-only-profile`
  ), { 'uprawnienia.can_display_work_time_qr': false }))
  const revokedIssuerTarget = await createVerifiedClient('qr-revoked-issuer')
  await seedEmployee(revokedIssuerTarget, 'qr-revoked-issuer', {
    registerWithoutQrPermission: false
  })
  await assert.rejects(
    () => revokedIssuerTarget.start({
      restaurantId,
      requestId: requestId('qr-revoked-issuer-start'),
      qrCredential: sharedQr.qrCredential
    }),
    rejectsWithCode('failed-precondition')
  )
})

test('manager z osobnym prawem zarządza terminalami, a odebranie prawa działa w tej samej sesji', async () => {
  const manager = await createVerifiedClient('terminal-manager')
  const denied = await createVerifiedClient('terminal-manager-denied')
  await seedEmployee(manager, 'terminal-manager', {
    manageTerminalsPermission: true,
    displayQrPermission: false,
    teamPermission: false,
    correctionPermission: false
  })
  await seedEmployee(denied, 'terminal-manager-denied', {
    manageTerminalsPermission: false
  })

  const initial = await callData(manager.listTerminals({ restaurantId }))
  assert.deepEqual(initial.terminals, [])
  const activation = await callData(manager.createTerminalActivation({
    restaurantId,
    name: 'Terminal managera'
  }))
  assert.ok(activation.activationId)
  await assert.rejects(
    () => denied.listTerminals({ restaurantId }),
    rejectsWithCode('permission-denied')
  )

  const foreignRestaurantId = 'foreign-terminal-manager'
  await seed([[
    `restaurants/${foreignRestaurantId}`,
    { id: foreignRestaurantId, name: 'Obca', ownerAuthUid: 'foreign-owner', status: 'active' }
  ]])
  await assert.rejects(
    () => manager.listTerminals({ restaurantId: foreignRestaurantId }),
    rejectsWithCode('permission-denied')
  )

  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `users/${restaurantId}/permissionProfiles/terminal-manager-profile`
  ), { 'uprawnienia.can_manage_work_time_qr_terminals': false }))
  await assert.rejects(
    () => manager.listTerminals({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
})

test('terminal QR wymaga jednorazowego kodu i zgody osoby uprawnionej, a blokada unieważnia wydany QR', async () => {
  const owner = await createVerifiedClient('terminal-owner')
  const ownerAuthUid = owner.user.uid
  const now = Timestamp.now()
  const worker = await createVerifiedClient('terminal-worker')
  await seedEmployee(worker, 'terminal-worker', { registerWithoutQrPermission: false })
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'Terminalowa', ownerAuthUid: owner.user.uid, status: 'active', createdAt: now, updatedAt: now }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, { authUid: owner.user.uid, restaurantId, role: 'owner', status: 'active' }]
  ])

  const activation = await callData(owner.createTerminalActivation({
    restaurantId,
    name: 'Tablet przy wejściu'
  }))
  assert.match(activation.activationCode, /^[a-f0-9]{24}\.[A-Z2-9]{20}$/)
  const installationSecret = 'terminal_installation_secret_1234567890ABCDEFG'

  const claimed = await callData(owner.claimTerminalActivation({
    activationCode: activation.activationCode,
    installationSecret
  }))
  assert.ok(claimed.expiresAtMillis > Date.now())
  await assert.rejects(
    () => owner.claimTerminalActivation({
      activationCode: activation.activationCode,
      installationSecret: 'different_installation_secret_1234567890ABCDEF'
    }),
    rejectsWithCode('already-exists')
  )
  const waiting = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(waiting.terminals.length, 0)
  assert.equal(waiting.pendingActivations[0].status, 'awaiting_approval')

  const firstApproval = await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: activation.activationId
  }))
  assert.equal(firstApproval.status, 'active')
  // Symulacja przerwania po utworzeniu konta Auth, ale przed zatwierdzonym
  // zapisem Firestore. Ponowienie musi wykorzystać istniejące konto i dokończyć
  // tę samą aktywację.
  await rulesEnv.withSecurityRulesDisabled(async context => {
    await Promise.all([
      deleteDoc(doc(
        context.firestore(),
        `restaurants/${restaurantId}/workTimeQrTerminals/${firstApproval.terminalId}`
      )),
      updateDoc(doc(
        context.firestore(),
        `workTimeTerminalActivations/${activation.activationId}`
      ), {
        status: 'awaiting_approval',
        approvedAt: deleteField(),
        approvedByAuthUid: deleteField(),
        authUid: deleteField()
      })
    ])
  })
  const recoveredApproval = await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: activation.activationId
  }))
  assert.equal(recoveredApproval.status, 'active')
  const repeatedApproval = await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: activation.activationId
  }))
  assert.equal(repeatedApproval.status, 'active')
  assert.equal(repeatedApproval.repeated, true)
  const approved = await callData(owner.terminalActivationStatus({
    activationId: activation.activationId,
    installationSecret
  }))
  assert.equal(approved.status, 'approved')
  assert.ok(approved.customToken)

  // Dokument zapisany przez wersję sprzed jawnego protokołu nie miał tego pola.
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `restaurants/${restaurantId}/workTimeQrTerminals/${approved.terminalId}`
  ), { activatedProtocolVersion: deleteField() }))

  const terminal = await createTerminalClient({
    customToken: approved.customToken,
    installationSecret
  })
  const activeTerminalAuthUid = terminal.user.uid
  assert.equal(owner.user.uid, ownerAuthUid)
  const ownerSessionAfterTerminalLogin = await callData(
    owner.listTerminals({ restaurantId })
  )
  assert.equal(ownerSessionAfterTerminalLogin.terminals.length, 1)
  const context = await callData(terminal.context({}))
  assert.equal(context.terminalName, 'Tablet przy wejściu')
  assert.equal(context.restaurantName, 'Terminalowa')
  assert.equal(context.protocolVersion, 1)

  const updatedClientContext = await callData(terminal.context({ protocolVersion: 1 }))
  assert.equal(updatedClientContext.terminalId, approved.terminalId)
  assert.equal(updatedClientContext.protocolVersion, 1)
  assert.equal(terminal.user.uid, activeTerminalAuthUid)
  await assert.rejects(
    () => terminal.context({ protocolVersion: 2 }),
    rejectsWithCode('failed-precondition')
  )

  const lastSeenAfterContext = await rulesEnv.withSecurityRulesDisabled(async context => {
    const snapshot = await getDoc(doc(
      context.firestore(),
      `restaurants/${restaurantId}/workTimeQrTerminals/${approved.terminalId}`
    ))
    return snapshot.data().lastSeenAt.toMillis()
  })

  const terminalQr = await callData(terminal.createQr({}))
  assert.match(terminalQr.qrCredential, /^gm-work-time:1:/)
  const secondTerminalQr = await callData(terminal.createQr({}))
  assert.notEqual(secondTerminalQr.qrCredential, terminalQr.qrCredential)
  const lastSeenAfterImmediateRefreshes = await rulesEnv.withSecurityRulesDisabled(async context => {
    const snapshot = await getDoc(doc(
      context.firestore(),
      `restaurants/${restaurantId}/workTimeQrTerminals/${approved.terminalId}`
    ))
    return snapshot.data().lastSeenAt.toMillis()
  })
  assert.equal(lastSeenAfterImmediateRefreshes, lastSeenAfterContext)
  const started = await callData(worker.start({
    restaurantId,
    requestId: requestId('terminal-qr-start'),
    qrCredential: terminalQr.qrCredential
  }))
  assert.equal(started.entry.isOpen, true)

  await assert.rejects(
    () => terminal.start({ restaurantId, requestId: requestId('terminal-forbidden-start') }),
    rejectsWithCode('unauthenticated')
  )
  await assert.rejects(
    () => terminal.employees({ restaurantId }),
    rejectsWithCode('unauthenticated')
  )
  await assert.rejects(() => terminal.backup({ restaurantId }), error => (
    ['functions/unauthenticated', 'functions/permission-denied'].includes(error?.code)
  ))
  await assert.rejects(() => terminal.platform({}), error => (
    ['functions/unauthenticated', 'functions/permission-denied'].includes(error?.code)
  ))
  await assertFails(getDocs(collection(terminal.db, `users/${restaurantId}/employees`)))
  await assertFails(getDocs(collection(terminal.db, `restaurants/${restaurantId}/workTimeEmployees`)))
  await assertFails(getDoc(doc(terminal.db, `restaurants/${restaurantId}/workTimeQrTerminals/${approved.terminalId}`)))
  await assertFails(setDoc(doc(terminal.db, `accounts/${terminal.user.uid}`), {
    authUid: terminal.user.uid,
    email: null,
    displayName: 'Terminal',
    status: 'active',
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now()
  }))

  await callData(owner.renameTerminal({ restaurantId, terminalId: approved.terminalId, name: 'Tablet bar' }))
  const renamed = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(renamed.terminals[0].name, 'Tablet bar')
  await callData(owner.revokeTerminal({ restaurantId, terminalId: approved.terminalId }))

  await assert.rejects(
    () => terminal.createQr({}),
    error => ['functions/permission-denied', 'functions/unauthenticated'].includes(error?.code)
  )
  const secondWorker = await createVerifiedClient('terminal-worker-after-revoke')
  await seedEmployee(secondWorker, 'terminal-worker-after-revoke', { registerWithoutQrPermission: false })
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'Terminalowa', ownerAuthUid: owner.user.uid, status: 'active', createdAt: now, updatedAt: now }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, { authUid: owner.user.uid, restaurantId, role: 'owner', status: 'active' }]
  ])
  await assert.rejects(
    () => secondWorker.start({
      restaurantId,
      requestId: requestId('revoked-terminal-qr'),
      qrCredential: terminalQr.qrCredential
    }),
    rejectsWithCode('failed-precondition')
  )
  const ownerStillWorks = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(ownerStillWorks.terminals[0].status, 'revoked')
  const workerStillWorks = await callData(worker.state({ restaurantId }))
  assert.equal(workerStillWorks.openEntry.id, started.entry.id)

  const reactivation = await callData(owner.createTerminalActivation({
    restaurantId,
    terminalId: approved.terminalId,
    name: 'Tablet bar'
  }))
  const newInstallationSecret = 'reactivated_terminal_installation_secret_123456'
  await callData(owner.claimTerminalActivation({
    activationCode: reactivation.activationCode,
    installationSecret: newInstallationSecret
  }))
  await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: reactivation.activationId
  }))
  const reapproved = await callData(owner.terminalActivationStatus({
    activationId: reactivation.activationId,
    installationSecret: newInstallationSecret
  }))
  const reactivatedTerminal = await createTerminalClient({
    customToken: reapproved.customToken,
    installationSecret: newInstallationSecret
  })
  const reactivatedContext = await callData(reactivatedTerminal.context({}))
  assert.equal(reactivatedContext.terminalName, 'Tablet bar')
  await assert.rejects(
    () => terminal.createQr({}),
    error => ['functions/permission-denied', 'functions/unauthenticated'].includes(error?.code)
  )

  const survivorActivation = await callData(owner.createTerminalActivation({
    restaurantId,
    name: 'Terminal pozostający'
  }))
  const survivorSecret = 'surviving_terminal_installation_secret_123456789'
  await callData(owner.claimTerminalActivation({
    activationCode: survivorActivation.activationCode,
    installationSecret: survivorSecret
  }))
  await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: survivorActivation.activationId
  }))
  const survivorStatus = await callData(owner.terminalActivationStatus({
    activationId: survivorActivation.activationId,
    installationSecret: survivorSecret
  }))
  const survivorTerminal = await createTerminalClient({
    customToken: survivorStatus.customToken,
    installationSecret: survivorSecret
  })

  const qrBeforeDeletion = await callData(reactivatedTerminal.createQr({}))
  const deletion = await callData(owner.deleteTerminal({
    restaurantId,
    terminalId: approved.terminalId
  }))
  assert.equal(deletion.status, 'deleted')
  const afterDeletion = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(afterDeletion.terminals.some(item => item.id === approved.terminalId), false)
  await assert.rejects(
    () => reactivatedTerminal.context({}),
    error => ['functions/permission-denied', 'functions/unauthenticated'].includes(error?.code)
  )
  await assert.rejects(
    () => secondWorker.start({
      restaurantId,
      requestId: requestId('deleted-terminal-qr'),
      qrCredential: qrBeforeDeletion.qrCredential
    }),
    rejectsWithCode('failed-precondition')
  )
  await assert.rejects(
    () => owner.createTerminalActivation({
      restaurantId,
      terminalId: approved.terminalId,
      name: 'Nie wolno reaktywować'
    }),
    rejectsWithCode('failed-precondition')
  )
  const repeatedDeletion = await callData(owner.deleteTerminal({
    restaurantId,
    terminalId: approved.terminalId
  }))
  assert.equal(repeatedDeletion.repeated, true)

  const replacement = await callData(owner.createTerminalActivation({
    restaurantId,
    name: 'Tablet bar — nowy terminal'
  }))
  assert.notEqual(replacement.terminalId, approved.terminalId)
  await callData(owner.claimTerminalActivation({
    activationCode: replacement.activationCode,
    installationSecret: newInstallationSecret
  }))
  await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: replacement.activationId
  }))
  const replacementStatus = await callData(owner.terminalActivationStatus({
    activationId: replacement.activationId,
    installationSecret: newInstallationSecret
  }))
  const replacementTerminal = await createTerminalClient({
    customToken: replacementStatus.customToken,
    installationSecret: newInstallationSecret
  })
  assert.equal((await callData(replacementTerminal.context({}))).terminalId, replacement.terminalId)

  await callData(owner.revokeTerminal({
    restaurantId,
    terminalId: replacement.terminalId
  }))
  await callData(owner.deleteTerminal({
    restaurantId,
    terminalId: replacement.terminalId
  }))
  const afterBlockedDeletion = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(afterBlockedDeletion.terminals.some(item => item.id === replacement.terminalId), false)
  assert.equal((await callData(survivorTerminal.context({}))).terminalId, survivorActivation.terminalId)
  assert.match((await callData(survivorTerminal.createQr({}))).qrCredential, /^gm-work-time:1:/)
})

test('usunięcie oczekującego terminala unieważnia kod i nie pozwala dokończyć aktywacji', async () => {
  const owner = await createVerifiedClient('terminal-pending-delete')
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'Terminalowa', ownerAuthUid: owner.user.uid, status: 'active' }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, { authUid: owner.user.uid, restaurantId, role: 'owner', status: 'active' }]
  ])
  const activation = await callData(owner.createTerminalActivation({ restaurantId, name: 'Oczekujący' }))
  const installationSecret = 'pending_terminal_installation_secret_1234567890'
  await callData(owner.claimTerminalActivation({
    activationCode: activation.activationCode,
    installationSecret
  }))
  const pending = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(pending.pendingActivations[0].terminalId, activation.terminalId)

  await callData(owner.deleteTerminal({ restaurantId, terminalId: activation.terminalId }))
  await assert.rejects(
    () => owner.approveTerminalActivation({ restaurantId, activationId: activation.activationId }),
    rejectsWithCode('failed-precondition')
  )
  const status = await callData(owner.terminalActivationStatus({
    activationId: activation.activationId,
    installationSecret
  }))
  assert.equal(status.status, 'cancelled')
  assert.equal('customToken' in status, false)
  const listed = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(listed.pendingActivations.length, 0)
  assert.equal(listed.terminals.length, 0)
})

test('równoległe zatwierdzanie, reaktywacja i wystawianie QR nie odwracają usunięcia terminala', async () => {
  const owner = await createVerifiedClient('terminal-delete-races-owner')
  const worker = await createVerifiedClient('terminal-delete-races-worker')
  await seedEmployee(worker, 'terminal-delete-races-worker', { registerWithoutQrPermission: false })
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'Terminalowa', ownerAuthUid: owner.user.uid, status: 'active' }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, { authUid: owner.user.uid, restaurantId, role: 'owner', status: 'active' }]
  ])

  const pending = await callData(owner.createTerminalActivation({ restaurantId, name: 'Wyścig akceptacji' }))
  const pendingSecret = 'parallel_delete_pending_installation_secret_12345'
  await callData(owner.claimTerminalActivation({
    activationCode: pending.activationCode,
    installationSecret: pendingSecret
  }))
  await Promise.allSettled([
    owner.approveTerminalActivation({ restaurantId, activationId: pending.activationId }),
    owner.deleteTerminal({ restaurantId, terminalId: pending.terminalId })
  ])
  await callData(owner.deleteTerminal({ restaurantId, terminalId: pending.terminalId }))
  const pendingStatus = await callData(owner.terminalActivationStatus({
    activationId: pending.activationId,
    installationSecret: pendingSecret
  }))
  assert.ok(['cancelled', 'revoked'].includes(pendingStatus.status))
  assert.equal('customToken' in pendingStatus, false)
  await assert.rejects(
    () => owner.createTerminalActivation({
      restaurantId,
      terminalId: pending.terminalId,
      name: 'Zakazana reaktywacja'
    }),
    rejectsWithCode('failed-precondition')
  )

  const active = await callData(owner.createTerminalActivation({ restaurantId, name: 'Wyścig QR' }))
  const activeSecret = 'parallel_delete_active_installation_secret_123456'
  await callData(owner.claimTerminalActivation({
    activationCode: active.activationCode,
    installationSecret: activeSecret
  }))
  await callData(owner.approveTerminalActivation({ restaurantId, activationId: active.activationId }))
  const activeStatus = await callData(owner.terminalActivationStatus({
    activationId: active.activationId,
    installationSecret: activeSecret
  }))
  const terminal = await createTerminalClient({
    customToken: activeStatus.customToken,
    installationSecret: activeSecret
  })
  const race = await Promise.allSettled([
    terminal.createQr({}),
    owner.deleteTerminal({ restaurantId, terminalId: active.terminalId })
  ])
  await callData(owner.deleteTerminal({ restaurantId, terminalId: active.terminalId }))
  await assert.rejects(
    () => terminal.context({}),
    error => ['functions/permission-denied', 'functions/unauthenticated'].includes(error?.code)
  )
  const issuedQr = race[0].status === 'fulfilled' ? race[0].value?.data : null
  if (issuedQr?.qrCredential) {
    await assert.rejects(
      () => worker.start({
        restaurantId,
        requestId: requestId('parallel-deleted-terminal-qr'),
        qrCredential: issuedQr.qrCredential
      }),
      rejectsWithCode('failed-precondition')
    )
  }
})

test('terminal odrzuca wygasły kod, obcą restaurację i równoległe przejęcie', async () => {
  const owner = await createVerifiedClient('terminal-owner-security')
  const foreignOwner = await createVerifiedClient('terminal-foreign-owner')
  const now = Timestamp.now()
  const foreignRestaurantId = 'foreign-terminal-restaurant'
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'A', ownerAuthUid: owner.user.uid, status: 'active' }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, { authUid: owner.user.uid, restaurantId, role: 'owner', status: 'active' }],
    [`restaurants/${foreignRestaurantId}`, { id: foreignRestaurantId, name: 'B', ownerAuthUid: foreignOwner.user.uid, status: 'active' }],
    [`restaurants/${foreignRestaurantId}/members/${foreignOwner.user.uid}`, { authUid: foreignOwner.user.uid, restaurantId: foreignRestaurantId, role: 'owner', status: 'active' }]
  ])
  const activation = await callData(owner.createTerminalActivation({ restaurantId, name: 'Terminal A' }))
  const firstSecret = 'parallel_installation_secret_1234567890ABCDEFGH'
  const secondSecret = 'parallel_installation_secret_ABCDEFGHIJ12345678'
  const results = await Promise.allSettled([
    owner.claimTerminalActivation({ activationCode: activation.activationCode, installationSecret: firstSecret }),
    owner.claimTerminalActivation({ activationCode: activation.activationCode, installationSecret: secondSecret })
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.filter(result => result.status === 'rejected').length, 1)
  const winningSecret = results[0].status === 'fulfilled' ? firstSecret : secondSecret
  const retriedClaim = await callData(owner.claimTerminalActivation({
    activationCode: activation.activationCode,
    installationSecret: winningSecret
  }))
  assert.equal(retriedClaim.status, 'awaiting_approval')
  await assert.rejects(
    () => foreignOwner.approveTerminalActivation({ restaurantId: foreignRestaurantId, activationId: activation.activationId }),
    rejectsWithCode('failed-precondition')
  )

  const expired = await callData(owner.createTerminalActivation({ restaurantId, name: 'Wygasły' }))
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(), `workTimeTerminalActivations/${expired.activationId}`
  ), { expiresAt: Timestamp.fromMillis(now.toMillis() - 1) }))
  await assert.rejects(
    () => owner.claimTerminalActivation({ activationCode: expired.activationCode, installationSecret: firstSecret }),
    rejectsWithCode('failed-precondition')
  )
  const afterExpiration = await callData(owner.listTerminals({ restaurantId }))
  assert.equal(
    afterExpiration.pendingActivations.some(item => item.id === expired.activationId),
    false
  )

  const expiredLogin = await callData(owner.createTerminalActivation({
    restaurantId,
    name: 'Wygasłe logowanie'
  }))
  await callData(owner.claimTerminalActivation({
    activationCode: expiredLogin.activationCode,
    installationSecret: firstSecret
  }))
  await callData(owner.approveTerminalActivation({
    restaurantId,
    activationId: expiredLogin.activationId
  }))
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `workTimeTerminalActivations/${expiredLogin.activationId}`
  ), { expiresAt: Timestamp.fromMillis(Date.now() - 1) }))
  const expiredLoginStatus = await callData(owner.terminalActivationStatus({
    activationId: expiredLogin.activationId,
    installationSecret: firstSecret
  }))
  assert.equal(expiredLoginStatus.status, 'expired')
  assert.equal('customToken' in expiredLoginStatus, false)
})

test('reguły pozwalają czytać własny rejestr, ale blokują cudzy i wszystkie zapisy klienta', async () => {
  const client = await createVerifiedClient('rules')
  await seedEmployee(client, 'employee-rules')
  await seed([
    [`restaurants/${restaurantId}/workTimeEmployees/employee-rules`, { employeeId: 'employee-rules', openEntryId: null }],
    [`restaurants/${restaurantId}/workTimeEmployees/other`, { employeeId: 'other', openEntryId: null }],
    [`restaurants/${restaurantId}/workTimeEmployees/employee-rules/entries/entry-own`, { employeeId: 'employee-rules', startedAt: Timestamp.now(), endedAt: null }],
    [`restaurants/${restaurantId}/workTimeEmployees/other/entries/entry-other`, { employeeId: 'other', startedAt: Timestamp.now(), endedAt: null }]
  ])
  await assertSucceeds(getDoc(doc(client.db, `restaurants/${restaurantId}/workTimeEmployees/employee-rules`)))
  await assertSucceeds(getDocs(collection(client.db, `restaurants/${restaurantId}/workTimeEmployees/employee-rules/entries`)))
  await assertFails(getDocs(collection(client.db, `restaurants/${restaurantId}/workTimeEmployees`)))
  await assertFails(getDoc(doc(client.db, `restaurants/${restaurantId}/workTimeEmployees/other`)))
  await assertFails(getDocs(collection(client.db, `restaurants/${restaurantId}/workTimeEmployees/other/entries`)))
  await assertFails(setDoc(doc(client.db, `restaurants/${restaurantId}/workTimeEmployees/employee-rules/entries/spoofed`), { startedAt: Timestamp.fromMillis(0), employeeId: 'employee-rules' }))
})

test('reguły udostępniają cudzy rejestr tylko osobie z uprawnieniem zespołowym', async () => {
  const manager = await createVerifiedClient('team-rules-manager')
  const regular = await createVerifiedClient('team-rules-regular')
  await seedEmployee(manager, 'team-rules-manager', { teamPermission: true })
  await seedEmployee(regular, 'team-rules-regular')
  await seed([
    [`restaurants/${restaurantId}/workTimeEmployees/team-rules-target`, {
      employeeId: 'team-rules-target',
      openEntryId: null
    }],
    [`restaurants/${restaurantId}/workTimeEmployees/team-rules-target/entries/team-entry`, {
      employeeId: 'team-rules-target',
      startedAt: Timestamp.now(),
      endedAt: null
    }]
  ])

  const targetState = doc(
    manager.db,
    `restaurants/${restaurantId}/workTimeEmployees/team-rules-target`
  )
  const targetEntries = collection(
    manager.db,
    `restaurants/${restaurantId}/workTimeEmployees/team-rules-target/entries`
  )
  await assertSucceeds(getDoc(targetState))
  await assertSucceeds(getDocs(targetEntries))
  await assertFails(getDocs(collection(
    manager.db,
    `restaurants/${restaurantId}/workTimeEmployees`
  )))
  await assertFails(setDoc(doc(targetEntries, 'spoofed-entry'), {
    employeeId: 'team-rules-target',
    startedAt: Timestamp.now()
  }))

  await assertFails(getDoc(doc(
    regular.db,
    `restaurants/${restaurantId}/workTimeEmployees/team-rules-target`
  )))
  await assertFails(getDocs(collection(
    regular.db,
    `restaurants/${restaurantId}/workTimeEmployees/team-rules-target/entries`
  )))
})

test('właściciel widzi informację o wymaganym profilu, bez fikcyjnej obecności', async () => {
  const owner = await createVerifiedClient('owner')
  const now = Timestamp.now()
  await seed([
    [`restaurants/${restaurantId}`, { id: restaurantId, name: 'Test', ownerAuthUid: owner.user.uid, status: 'active', createdAt: now, updatedAt: now }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, { authUid: owner.user.uid, restaurantId, role: 'owner', status: 'active' }]
  ])
  const state = await callData(owner.state({ restaurantId }))
  assert.equal(state.requiresEmployeeProfile, true)
  assert.equal(state.openEntry, null)
  await assert.rejects(
    () => owner.start({ restaurantId, requestId: requestId('owner-start') }),
    rejectsWithCode('invalid-argument')
  )
})

test('manager obecności działa bez zarządzania zespołem i zapisuje osobnych autorów zdarzeń', async () => {
  const manager = await createVerifiedClient('team-manager')
  const owner = await createVerifiedClient('team-owner')
  await seedEmployee(manager, 'manager-employee', { teamPermission: true })
  await seedScheduleEmployee('employee-without-account', {
    firstName: 'Anna',
    lastName: 'Bez konta'
  })
  await seed([[
    `restaurants/${restaurantId}/members/${owner.user.uid}`,
    {
      authUid: owner.user.uid,
      restaurantId,
      employeeId: null,
      permissionProfileId: null,
      role: 'owner',
      status: 'active'
    }
  ]])

  const employees = await callData(manager.employees({ restaurantId }))
  const target = employees.employees.find(item => item.id === 'employee-without-account')
  assert.deepEqual(Object.keys(target).sort(), [
    'aktywny',
    'archived',
    'deletionPending',
    'id',
    'imie',
    'nazwisko'
  ])
  assert.equal(target.nazwisko, 'Bez konta')

  const started = await callData(manager.start({
    restaurantId,
    employeeId: target.id,
    description: 'Zmiana przyjęta przez managera.',
    requestId: requestId('managed-start')
  }))
  assert.equal(started.entry.source, 'authorized_person')
  assert.equal(started.entry.startedBy.employeeId, 'manager-employee')
  assert.equal(started.entry.startedBy.reason, null)
  assert.equal(started.entry.description, 'Zmiana przyjęta przez managera.')
  assert.equal('authUid' in started.entry.startedBy, false)

  const ended = await callData(owner.end({
    restaurantId,
    employeeId: target.id,
    entryId: started.entry.id,
    requestId: requestId('managed-end')
  }))
  assert.equal(ended.entry.startedBy.employeeId, 'manager-employee')
  assert.equal(ended.entry.endedBy.actorType, 'owner')
  assert.equal(ended.entry.endedBy.employeeId, null)
  assert.equal(ended.entry.endedBy.reason, null)

  await rulesEnv.withSecurityRulesDisabled(async context => {
    const stored = await getDoc(doc(
      context.firestore(),
      `restaurants/${restaurantId}/workTimeEmployees/${target.id}/entries/${started.entry.id}`
    ))
    assert.equal(stored.data().employeeId, target.id)
    assert.equal(stored.data().startedBy.authUid, manager.user.uid)
    assert.equal(stored.data().endedBy.authUid, owner.user.uid)
  })

  const history = await callData(manager.history({
    restaurantId,
    employeeId: target.id
  }))
  assert.equal(history.entries.length, 1)
  assert.equal(history.entries[0].startedBy.displayName, 'Test manager-employee')
  assert.equal(history.entries[0].endedBy.displayName, 'Właściciel')

  await seedScheduleEmployee('legacy-reason-target')
  const legacy = await callData(manager.start({
    restaurantId,
    employeeId: 'legacy-reason-target',
    reason: 'Starszy klient zapisał powód.',
    requestId: requestId('legacy-reason-start')
  }))
  assert.equal(legacy.entry.startedBy.reason, 'Starszy klient zapisał powód.')
  assert.equal(legacy.entry.description, 'Starszy klient zapisał powód.')
})

test('brak uprawnienia zespołowego, obca restauracja i cofnięcie uprawnienia blokują operacje na innych osobach', async () => {
  const employee = await createVerifiedClient('team-denied')
  await seedEmployee(employee, 'employee-denied')
  await seedScheduleEmployee('other-employee')

  await assert.rejects(
    () => employee.employees({ restaurantId }),
    rejectsWithCode('permission-denied')
  )
  await assert.rejects(
    () => employee.state({ restaurantId, employeeId: 'other-employee' }),
    rejectsWithCode('permission-denied')
  )

  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `users/${restaurantId}/permissionProfiles/employee-denied-profile`
  ), {
    'uprawnienia.can_manage_team_work_time': true
  }))
  await callData(employee.state({ restaurantId, employeeId: 'other-employee' }))

  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `users/${restaurantId}/permissionProfiles/employee-denied-profile`
  ), {
    'uprawnienia.can_manage_team_work_time': false
  }))
  await assert.rejects(
    () => employee.state({ restaurantId, employeeId: 'other-employee' }),
    rejectsWithCode('permission-denied')
  )
  await assert.rejects(
    () => employee.employees({ restaurantId: 'foreign-restaurant' }),
    rejectsWithCode('permission-denied')
  )
})

test('równoległe rozpoczęcie własne i przez managera nie tworzy dwóch obecności', async () => {
  const employee = await createVerifiedClient('parallel-self')
  const manager = await createVerifiedClient('parallel-manager')
  await seedEmployee(employee, 'parallel-target')
  await seedEmployee(manager, 'parallel-manager', { teamPermission: true })

  const results = await Promise.allSettled([
    employee.start({
      restaurantId,
      requestId: requestId('parallel-self-start')
    }),
    manager.start({
      restaurantId,
      employeeId: 'parallel-target',
      reason: 'Rozpoczęcie zapisane przez managera.',
      requestId: requestId('parallel-managed-start')
    })
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.filter(result => result.status === 'rejected').length, 1)
  const history = await callData(manager.history({
    restaurantId,
    employeeId: 'parallel-target'
  }))
  assert.equal(history.entries.length, 1)
  assert.equal(history.entries[0].isOpen, true)
})

test('nieaktywnej osobie nie można rozpocząć pracy, ale można zakończyć jej otwarty wpis', async () => {
  const manager = await createVerifiedClient('inactive-manager')
  await seedEmployee(manager, 'inactive-manager', { teamPermission: true })
  await seedScheduleEmployee('inactive-target', { active: false })

  await assert.rejects(
    () => manager.start({
      restaurantId,
      employeeId: 'inactive-target',
      reason: 'Próba rozpoczęcia za nieaktywną osobę.',
      requestId: requestId('inactive-start')
    }),
    rejectsWithCode('failed-precondition')
  )

  const entryId = 'inactive-open-entry'
  const startedAt = Timestamp.fromMillis(Date.now() - 3_600_000)
  await seed([
    [`restaurants/${restaurantId}/workTimeEmployees/inactive-target`, {
      schemaVersion: 1,
      restaurantId,
      employeeId: 'inactive-target',
      openEntryId: entryId
    }],
    [`restaurants/${restaurantId}/workTimeEmployees/inactive-target/entries/${entryId}`, {
      schemaVersion: 1,
      restaurantId,
      employeeId: 'inactive-target',
      startedAt,
      endedAt: null,
      durationMilliseconds: null,
      restaurantTimeZone: 'Europe/Warsaw',
      source: 'self_device'
    }]
  ])
  const state = await callData(manager.state({
    restaurantId,
    employeeId: 'inactive-target'
  }))
  assert.equal(state.openEntry.id, entryId)
  const ended = await callData(manager.end({
    restaurantId,
    employeeId: 'inactive-target',
    entryId,
    reason: 'Zamknięcie pozostawionej obecności.',
    requestId: requestId('inactive-end')
  }))
  assert.equal(ended.entry.isOpen, false)
})

test('historia zachowuje kilka obecności dnia, północ i zmianę czasu bez grupowania', async () => {
  const client = await createVerifiedClient('history')
  await seedEmployee(client, 'employee-history')
  const base = `restaurants/${restaurantId}/workTimeEmployees/employee-history`
  await seed([
    [base, { schemaVersion: 1, restaurantId, employeeId: 'employee-history', openEntryId: null }],
    [`${base}/entries/entry-a`, {
      schemaVersion: 1, restaurantId, employeeId: 'employee-history',
      startedAt: Timestamp.fromMillis(Date.UTC(2026, 2, 29, 0, 30)),
      endedAt: Timestamp.fromMillis(Date.UTC(2026, 2, 29, 1, 30)),
      durationMilliseconds: 3_600_000, restaurantTimeZone: 'Europe/Warsaw', source: 'self_device'
    }],
    [`${base}/entries/entry-b`, {
      schemaVersion: 1, restaurantId, employeeId: 'employee-history',
      startedAt: Timestamp.fromMillis(Date.UTC(2026, 11, 7, 22, 30)),
      endedAt: Timestamp.fromMillis(Date.UTC(2026, 11, 8, 0, 30)),
      durationMilliseconds: 7_200_000, restaurantTimeZone: 'Europe/Warsaw', source: 'self_device'
    }],
    [`${base}/entries/entry-c`, {
      schemaVersion: 1, restaurantId, employeeId: 'employee-history',
      startedAt: Timestamp.fromMillis(Date.UTC(2026, 11, 8, 8, 0)),
      endedAt: Timestamp.fromMillis(Date.UTC(2026, 11, 8, 10, 0)),
      durationMilliseconds: 7_200_000, restaurantTimeZone: 'Europe/Warsaw', source: 'self_device'
    }]
  ])
  const history = await callData(client.history({ restaurantId, pageSize: 10 }))
  assert.deepEqual(history.entries.map(entry => entry.id), ['entry-c', 'entry-b', 'entry-a'])
  assert.deepEqual(history.entries.map(entry => entry.durationMilliseconds), [7_200_000, 7_200_000, 3_600_000])
  assert.equal(history.entries[0].startedBy, null)
  assert.equal(history.entries[0].endedBy, null)
})

test('korekta zachowuje pierwotne godziny, zapisuje audyt i wymaga osobnego uprawnienia', async () => {
  const manager = await createVerifiedClient('correction-manager')
  await seedEmployee(manager, 'correction-manager', {
    teamPermission: true,
    correctionPermission: false
  })
  await seedScheduleEmployee('correction-target')
  const entryPath = `restaurants/${restaurantId}/workTimeEmployees/correction-target/entries/correction-entry`
  const originalStart = Timestamp.fromMillis(Date.UTC(2026, 10, 5, 9, 0))
  const originalEnd = Timestamp.fromMillis(Date.UTC(2026, 10, 5, 17, 0))
  await seed([
    [`restaurants/${restaurantId}/workTimeEmployees/correction-target`, {
      employeeId: 'correction-target', openEntryId: null
    }],
    [entryPath, {
      schemaVersion: 1, restaurantId, employeeId: 'correction-target',
      startedAt: originalStart, endedAt: originalEnd,
      durationMilliseconds: 8 * 60 * 60 * 1000,
      restaurantTimeZone: 'Europe/Warsaw', source: 'self_device', revision: 0
    }]
  ])

  const payload = {
    restaurantId,
    employeeId: 'correction-target',
    entryId: 'correction-entry',
    requestId: requestId('correction-denied'),
    expectedRevision: 0,
    startedAtMillis: Date.UTC(2026, 10, 5, 8, 30),
    endedAtMillis: Date.UTC(2026, 10, 5, 16, 30),
    reason: 'Korekta po sprawdzeniu ewidencji.'
  }
  await assert.rejects(() => manager.correct(payload), rejectsWithCode('permission-denied'))
  await rulesEnv.withSecurityRulesDisabled(async context => updateDoc(doc(
    context.firestore(),
    `users/${restaurantId}/permissionProfiles/correction-manager-profile`
  ), { 'uprawnienia.can_correct_work_time': true }))

  await assert.rejects(() => manager.correct({
    ...payload,
    restaurantId: 'foreign-restaurant',
    requestId: requestId('correction-foreign-restaurant')
  }), rejectsWithCode('permission-denied'))

  const corrected = await callData(manager.correct({
    ...payload,
    requestId: requestId('correction-success')
  }))
  assert.equal(corrected.entry.registeredStartedAtMillis, originalStart.toMillis())
  assert.equal(corrected.entry.registeredEndedAtMillis, originalEnd.toMillis())
  assert.equal(corrected.entry.effectiveStartedAtMillis, payload.startedAtMillis)
  assert.equal(corrected.entry.effectiveEndedAtMillis, payload.endedAtMillis)
  assert.equal(corrected.entry.revision, 1)

  const descriptionOnly = await callData(manager.correct({
    restaurantId,
    employeeId: 'correction-target',
    entryId: 'correction-entry',
    requestId: requestId('correction-description-only'),
    expectedRevision: 1,
    startedAtMillis: payload.startedAtMillis,
    endedAtMillis: payload.endedAtMillis,
    description: 'Opis bez zmiany godzin.'
  }))
  assert.equal(descriptionOnly.entry.description, 'Opis bez zmiany godzin.')
  assert.equal(descriptionOnly.entry.corrections[0].kind, 'description_update')
  assert.equal(descriptionOnly.entry.revision, 2)

  await assert.rejects(() => manager.correct({
    ...payload,
    requestId: requestId('correction-no-op'),
    expectedRevision: 2,
    description: 'Opis bez zmiany godzin.'
  }), rejectsWithCode('failed-precondition'))

  await rulesEnv.withSecurityRulesDisabled(async context => {
    const stored = await getDoc(doc(context.firestore(), entryPath))
    assert.equal(stored.data().startedAt.toMillis(), originalStart.toMillis())
    assert.equal(stored.data().endedAt.toMillis(), originalEnd.toMillis())
    const audits = await getDocs(collection(context.firestore(), `${entryPath}/corrections`))
    assert.equal(audits.size, 2)
    const firstCorrection = audits.docs.find(item => item.data().revision === 1)
    assert.equal(firstCorrection.data().before.startedAt.toMillis(), originalStart.toMillis())
    assert.ok(audits.docs.some(item => item.data().revision === 1))
    assert.ok(audits.docs.some(item => item.data().kind === 'description_update'))
  })
  await assertFails(setDoc(doc(manager.db, `${entryPath}/corrections/spoofed`), {
    reason: 'fałszywy audyt'
  }))
})

test('ręcznie dodana obecność nie udaje rejestracji urządzenia i nie może się nakładać', async () => {
  const manager = await createVerifiedClient('manual-manager')
  await seedEmployee(manager, 'manual-manager', {
    teamPermission: true,
    correctionPermission: true
  })
  await seedScheduleEmployee('manual-target')
  const start = Date.UTC(2026, 9, 10, 8, 0)
  const end = Date.UTC(2026, 9, 10, 12, 0)
  const added = await callData(manager.addMissing({
    restaurantId,
    employeeId: 'manual-target',
    requestId: requestId('manual-add'),
    startedAtMillis: start,
    endedAtMillis: end,
    description: 'Pominięta obecność.'
  }))
  assert.equal(added.entry.isManual, true)
  assert.equal(added.entry.registeredStartedAtMillis, null)
  assert.equal(added.entry.startedBy, null)
  assert.equal(added.entry.description, 'Pominięta obecność.')
  assert.equal(added.entry.corrections[0].reason, '')
  assert.equal(added.entry.corrections[0].kind, 'manual_entry')

  const repeated = await callData(manager.addMissing({
    restaurantId,
    employeeId: 'manual-target',
    requestId: requestId('manual-add'),
    startedAtMillis: start,
    endedAtMillis: end,
    description: 'Pominięta obecność.'
  }))
  assert.equal(repeated.repeated, true)
  assert.equal(repeated.entry.id, added.entry.id)
  await assert.rejects(() => manager.addMissing({
    restaurantId,
    employeeId: 'manual-target',
    requestId: requestId('manual-overlap'),
    startedAtMillis: start + 60 * 60 * 1000,
    endedAtMillis: end + 60 * 60 * 1000,
    reason: 'Próba nakładającego się wpisu.'
  }), rejectsWithCode('failed-precondition'))
  await assert.rejects(() => manager.addMissing({
    restaurantId,
    employeeId: 'manual-target',
    requestId: requestId('manual-zero-duration'),
    startedAtMillis: start,
    endedAtMillis: start,
    reason: 'Nieprawidlowy przedzial bez czasu trwania.'
  }), rejectsWithCode('invalid-argument'))
  await assert.rejects(() => manager.addMissing({
    restaurantId,
    employeeId: 'manual-target',
    requestId: requestId('manual-future'),
    startedAtMillis: Date.now() + 60 * 60 * 1000,
    endedAtMillis: Date.now() + 2 * 60 * 60 * 1000,
    reason: 'Proba dodania przyszlej obecnosci.'
  }), rejectsWithCode('invalid-argument'))

  await rulesEnv.withSecurityRulesDisabled(async context => {
    const entries = await getDocs(collection(
      context.firestore(),
      `restaurants/${restaurantId}/workTimeEmployees/manual-target/entries`
    ))
    assert.equal(entries.size, 1)
  })
})

test('otwarta obecność pozwala skorygować wejście i sam opis bez jej zamykania', async () => {
  const manager = await createVerifiedClient('open-edit-manager')
  await seedEmployee(manager, 'open-edit-manager', {
    teamPermission: true,
    correctionPermission: true
  })
  await seedScheduleEmployee('open-edit-target')
  const opened = await callData(manager.start({
    restaurantId,
    employeeId: 'open-edit-target',
    description: 'Pierwotny opis.',
    requestId: requestId('open-edit-start')
  }))
  const shiftedStart = opened.entry.effectiveStartedAtMillis - 30 * 60 * 1000
  const corrected = await callData(manager.correct({
    restaurantId,
    employeeId: 'open-edit-target',
    entryId: opened.entry.id,
    expectedRevision: 0,
    requestId: requestId('open-edit-time'),
    startedAtMillis: shiftedStart,
    endedAtMillis: null,
    description: 'Opis po korekcie.',
    reason: 'Skorygowano faktyczną godzinę wejścia.'
  }))
  assert.equal(corrected.entry.isOpen, true)
  assert.equal(corrected.entry.effectiveStartedAtMillis, shiftedStart)
  assert.equal(corrected.entry.description, 'Opis po korekcie.')
  const state = await callData(manager.state({
    restaurantId,
    employeeId: 'open-edit-target'
  }))
  assert.equal(state.openEntry.id, opened.entry.id)
  assert.equal(state.openEntry.effectiveStartedAtMillis, shiftedStart)
  assert.ok(Number.isFinite(state.calculatedAtMillis))

  const descriptionOnly = await callData(manager.correct({
    restaurantId,
    employeeId: 'open-edit-target',
    entryId: opened.entry.id,
    expectedRevision: 1,
    requestId: requestId('open-edit-description'),
    startedAtMillis: shiftedStart,
    endedAtMillis: null,
    description: 'Tylko nowy opis.'
  }))
  assert.equal(descriptionOnly.entry.isOpen, true)
  assert.equal(descriptionOnly.entry.corrections[0].kind, 'description_update')

  await assert.rejects(() => manager.correct({
    restaurantId,
    employeeId: 'open-edit-target',
    entryId: opened.entry.id,
    expectedRevision: 2,
    requestId: requestId('open-edit-future-end'),
    startedAtMillis: shiftedStart,
    endedAtMillis: Date.now() + 60 * 60 * 1000,
    reason: 'Próba ustawienia przyszłego zakończenia.'
  }), rejectsWithCode('invalid-argument'))

  const completed = await callData(manager.correct({
    restaurantId,
    employeeId: 'open-edit-target',
    entryId: opened.entry.id,
    expectedRevision: 2,
    requestId: requestId('open-edit-complete'),
    startedAtMillis: shiftedStart,
    endedAtMillis: Date.now() - 60_000,
    description: 'Zakończona po korekcie.',
    reason: 'Uzupełniono prawidłową godzinę wyjścia.'
  }))
  assert.equal(completed.entry.isOpen, false)
  const completedState = await callData(manager.state({
    restaurantId,
    employeeId: 'open-edit-target'
  }))
  assert.equal(completedState.openEntry, null)
})

test('rewizja i transakcja chronią korektę przed równoległym nadpisaniem i zwykłym zakończeniem', async () => {
  const manager = await createVerifiedClient('revision-manager')
  await seedEmployee(manager, 'revision-manager', {
    teamPermission: true,
    correctionPermission: true
  })
  await seedScheduleEmployee('revision-target')
  const entryId = 'revision-open-entry'
  const startedAt = Timestamp.fromMillis(Date.now() - 3 * 60 * 60 * 1000)
  await seed([
    [`restaurants/${restaurantId}/workTimeEmployees/revision-target`, {
      employeeId: 'revision-target', openEntryId: entryId
    }],
    [`restaurants/${restaurantId}/workTimeEmployees/revision-target/entries/${entryId}`, {
      schemaVersion: 1, restaurantId, employeeId: 'revision-target',
      startedAt, endedAt: null, effectiveStartedAt: startedAt,
      effectiveEndedAt: null, restaurantTimeZone: 'Europe/Warsaw',
      source: 'self_device', revision: 0
    }]
  ])
  const common = {
    restaurantId,
    employeeId: 'revision-target',
    entryId,
    expectedRevision: 0,
    startedAtMillis: startedAt.toMillis(),
    endedAtMillis: Date.now() - 60 * 60 * 1000,
    reason: 'Uzupełnienie zapomnianego zakończenia.'
  }
  const results = await Promise.allSettled([
    manager.correct({ ...common, requestId: requestId('revision-a') }),
    manager.correct({ ...common, requestId: requestId('revision-b'), endedAtMillis: common.endedAtMillis + 60_000 })
  ])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.filter(result => result.status === 'rejected').length, 1)
  await assert.rejects(() => manager.end({
    restaurantId,
    employeeId: 'revision-target',
    entryId,
    requestId: requestId('end-after-correction'),
    reason: 'Spóźniona próba zwykłego zakończenia.'
  }), rejectsWithCode('failed-precondition'))
  const state = await callData(manager.state({
    restaurantId,
    employeeId: 'revision-target'
  }))
  assert.equal(state.openEntry, null)
})

test('anulowanie zachowuje audyt, wyklucza wpis z sumy i chroni operacje równoległe', async () => {
  const manager = await createVerifiedClient('cancel-manager')
  await seedEmployee(manager, 'cancel-manager', {
    teamPermission: true,
    correctionPermission: true
  })
  await seedScheduleEmployee('cancel-target')
  const firstStart = Date.now() - 12 * 60 * 60 * 1000
  const firstEnd = firstStart + 2 * 60 * 60 * 1000
  const secondStart = firstEnd + 60 * 60 * 1000
  const secondEnd = secondStart + 2 * 60 * 60 * 1000
  const cancelledEntry = await callData(manager.addMissing({
    restaurantId,
    employeeId: 'cancel-target',
    requestId: requestId('cancel-manual-first'),
    startedAtMillis: firstStart,
    endedAtMillis: firstEnd,
    description: 'Wpis do anulowania.'
  }))
  await callData(manager.addMissing({
    restaurantId,
    employeeId: 'cancel-target',
    requestId: requestId('cancel-manual-second'),
    startedAtMillis: secondStart,
    endedAtMillis: secondEnd
  }))
  const cancelPayload = {
    restaurantId,
    employeeId: 'cancel-target',
    entryId: cancelledEntry.entry.id,
    expectedRevision: cancelledEntry.entry.revision,
    requestId: requestId('cancel-closed'),
    reason: 'Wpis utworzony omyłkowo.'
  }
  const cancelled = await callData(manager.cancel(cancelPayload))
  assert.equal(cancelled.entry.isCancelled, true)
  assert.equal(cancelled.entry.cancellation.reason, 'Wpis utworzony omyłkowo.')
  assert.equal(cancelled.entry.corrections[0].kind, 'cancel_entry')
  const repeated = await callData(manager.cancel(cancelPayload))
  assert.equal(repeated.repeated, true)
  assert.equal(repeated.entry.isCancelled, true)

  const range = {
    rangeStartMillis: firstStart - 60_000,
    rangeEndMillis: secondEnd + 60_000
  }
  const ordinary = await callData(manager.history({
    restaurantId,
    employeeId: 'cancel-target',
    ...range,
    includeCancelled: false,
    pageSize: 1
  }))
  assert.equal(ordinary.entries.length, 1)
  assert.equal(ordinary.entries[0].isCancelled, false)
  assert.equal(ordinary.summary.matchingEntryCount, 2)
  assert.equal(ordinary.summary.totalMilliseconds, 2 * 60 * 60 * 1000)
  assert.ok(ordinary.nextCursor)

  const withCancelled = await callData(manager.history({
    restaurantId,
    employeeId: 'cancel-target',
    ...range,
    includeCancelled: true,
    pageSize: 1
  }))
  assert.equal(withCancelled.summary.matchingEntryCount, 2)
  assert.equal(withCancelled.summary.totalMilliseconds, ordinary.summary.totalMilliseconds)
  assert.ok(withCancelled.nextCursor)
  const cancelledPage = await callData(manager.history({
    restaurantId,
    employeeId: 'cancel-target',
    ...range,
    includeCancelled: true,
    pageSize: 1,
    cursor: withCancelled.nextCursor
  }))
  assert.equal(cancelledPage.entries[0].isCancelled, true)
  await assert.rejects(() => manager.correct({
    restaurantId,
    employeeId: 'cancel-target',
    entryId: cancelledEntry.entry.id,
    expectedRevision: cancelled.entry.revision,
    requestId: requestId('correct-cancelled'),
    startedAtMillis: firstStart,
    endedAtMillis: firstEnd,
    description: 'Niedozwolona zmiana.'
  }), rejectsWithCode('failed-precondition'))

  await seedScheduleEmployee('cancel-open-target')
  const opened = await callData(manager.start({
    restaurantId,
    employeeId: 'cancel-open-target',
    requestId: requestId('cancel-open-start')
  }))
  await callData(manager.cancel({
    restaurantId,
    employeeId: 'cancel-open-target',
    entryId: opened.entry.id,
    expectedRevision: opened.entry.revision,
    requestId: requestId('cancel-open'),
    reason: 'Otwarcie zapisano dla złej osoby.'
  }))
  const stateAfterCancel = await callData(manager.state({
    restaurantId,
    employeeId: 'cancel-open-target'
  }))
  assert.equal(stateAfterCancel.openEntry, null)
  await assert.rejects(() => manager.end({
    restaurantId,
    employeeId: 'cancel-open-target',
    entryId: opened.entry.id,
    requestId: requestId('end-cancelled')
  }), rejectsWithCode('failed-precondition'))

  await seedScheduleEmployee('cancel-race-target')
  const raceEntry = await callData(manager.start({
    restaurantId,
    employeeId: 'cancel-race-target',
    requestId: requestId('cancel-race-start')
  }))
  const race = await Promise.allSettled([
    manager.cancel({
      restaurantId,
      employeeId: 'cancel-race-target',
      entryId: raceEntry.entry.id,
      expectedRevision: raceEntry.entry.revision,
      requestId: requestId('cancel-race-cancel'),
      reason: 'Równoległa próba anulowania.'
    }),
    manager.end({
      restaurantId,
      employeeId: 'cancel-race-target',
      entryId: raceEntry.entry.id,
      requestId: requestId('cancel-race-end')
    })
  ])
  assert.equal(race.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(race.filter(result => result.status === 'rejected').length, 1)

  const noCorrection = await createVerifiedClient('cancel-denied')
  await seedEmployee(noCorrection, 'cancel-denied', { teamPermission: true })
  await assert.rejects(() => noCorrection.cancel({
    ...cancelPayload,
    requestId: requestId('cancel-denied-permission')
  }), rejectsWithCode('permission-denied'))
  await assert.rejects(() => manager.cancel({
    ...cancelPayload,
    restaurantId: 'foreign-restaurant',
    requestId: requestId('cancel-foreign')
  }), rejectsWithCode('permission-denied'))
})

test('filtr używa obowiązujących godzin, liczy przecięcie całego zakresu niezależnie od stron', async () => {
  const manager = await createVerifiedClient('summary-manager')
  await seedEmployee(manager, 'summary-manager', {
    teamPermission: true,
    correctionPermission: true
  })
  await seedScheduleEmployee('summary-target')
  const base = `restaurants/${restaurantId}/workTimeEmployees/summary-target`
  const rangeStart = Date.UTC(2026, 10, 1, 0, 0)
  const rangeEnd = Date.UTC(2026, 10, 2, 0, 0)
  await seed([
    [base, { employeeId: 'summary-target', openEntryId: null }],
    [`${base}/entries/before-range`, {
      employeeId: 'summary-target',
      startedAt: Timestamp.fromMillis(rangeStart - 2 * 60 * 60 * 1000),
      endedAt: Timestamp.fromMillis(rangeStart + 2 * 60 * 60 * 1000),
      restaurantTimeZone: 'Europe/Warsaw', source: 'self_device'
    }],
    [`${base}/entries/inside-range`, {
      employeeId: 'summary-target',
      startedAt: Timestamp.fromMillis(rangeStart + 3 * 60 * 60 * 1000),
      endedAt: Timestamp.fromMillis(rangeStart + 7 * 60 * 60 * 1000),
      restaurantTimeZone: 'Europe/Warsaw', source: 'self_device'
    }],
    [`${base}/entries/outside-range`, {
      employeeId: 'summary-target',
      startedAt: Timestamp.fromMillis(rangeEnd),
      endedAt: Timestamp.fromMillis(rangeEnd + 60 * 60 * 1000),
      restaurantTimeZone: 'Europe/Warsaw', source: 'self_device'
    }]
  ])
  const firstPage = await callData(manager.history({
    restaurantId,
    employeeId: 'summary-target',
    rangeStartMillis: rangeStart,
    rangeEndMillis: rangeEnd,
    pageSize: 1
  }))
  assert.equal(firstPage.entries.length, 1)
  assert.ok(firstPage.nextCursor)
  assert.equal(firstPage.summary.matchingEntryCount, 2)
  assert.equal(firstPage.summary.totalMilliseconds, 6 * 60 * 60 * 1000)
  const secondPage = await callData(manager.history({
    restaurantId,
    employeeId: 'summary-target',
    rangeStartMillis: rangeStart,
    rangeEndMillis: rangeEnd,
    pageSize: 1,
    cursor: firstPage.nextCursor
  }))
  assert.equal(secondPage.entries.length, 1)
  assert.equal(secondPage.summary.totalMilliseconds, firstPage.summary.totalMilliseconds)
  assert.equal(secondPage.entries[0].id, 'before-range')

  await callData(manager.correct({
    restaurantId,
    employeeId: 'summary-target',
    entryId: 'outside-range',
    requestId: requestId('summary-move-into-range'),
    expectedRevision: 0,
    startedAtMillis: rangeStart + 8 * 60 * 60 * 1000,
    endedAtMillis: rangeStart + 9 * 60 * 60 * 1000,
    reason: 'Korekta daty po sprawdzeniu ewidencji.'
  }))
  const afterCorrection = await callData(manager.history({
    restaurantId,
    employeeId: 'summary-target',
    rangeStartMillis: rangeStart,
    rangeEndMillis: rangeEnd,
    pageSize: 10
  }))
  assert.equal(afterCorrection.summary.matchingEntryCount, 3)
  assert.equal(afterCorrection.summary.totalMilliseconds, 7 * 60 * 60 * 1000)
  assert.ok(afterCorrection.entries.some(entry => entry.id === 'outside-range'))
})

test('otwarta obecność jest sumowana do czasu serwera i zwraca punkt odniesienia dla licznika', async () => {
  const manager = await createVerifiedClient('live-summary-manager')
  await seedEmployee(manager, 'live-summary-manager', { teamPermission: true })
  await seedScheduleEmployee('live-summary-target')
  const calculatedNear = Date.now()
  const startedAtMillis = calculatedNear - 60 * 60 * 1000
  const entryId = 'live-open-entry'
  const base = `restaurants/${restaurantId}/workTimeEmployees/live-summary-target`
  await seed([
    [base, { employeeId: 'live-summary-target', openEntryId: entryId }],
    [`${base}/entries/${entryId}`, {
      schemaVersion: 1,
      restaurantId,
      employeeId: 'live-summary-target',
      startedAt: Timestamp.fromMillis(startedAtMillis),
      endedAt: null,
      restaurantTimeZone: 'Europe/Warsaw',
      source: 'self_device',
      revision: 0
    }]
  ])

  const history = await callData(manager.history({
    restaurantId,
    employeeId: 'live-summary-target',
    rangeStartMillis: calculatedNear - 2 * 60 * 60 * 1000,
    rangeEndMillis: calculatedNear + 60 * 60 * 1000,
    pageSize: 10
  }))
  assert.equal(history.summary.matchingEntryCount, 1)
  assert.ok(history.summary.runningMilliseconds >= 60 * 60 * 1000)
  assert.ok(history.summary.calculatedAtMillis >= calculatedNear)
  assert.ok(history.summary.totalMilliseconds >= 60 * 60 * 1000)
  assert.ok(history.summary.totalMilliseconds < 60 * 60 * 1000 + 30_000)
})

test('aktywne przywracanie blokuje nowe operacje, ale nie zmienia rejestru', async () => {
  const client = await createVerifiedClient('restore-lock')
  await seedEmployee(client, 'employee-restore-lock')
  await seed([[`restaurants/${restaurantId}/backupControl/restore`, {
    operationId: 'restore-operation',
    phase: 'restore',
    status: 'applying',
    expiresAt: Timestamp.fromMillis(Date.now() + 60_000)
  }]])
  await assert.rejects(
    () => client.start({ restaurantId, requestId: requestId('locked-start') }),
    rejectsWithCode('failed-precondition')
  )
  let entries
  await rulesEnv.withSecurityRulesDisabled(async context => {
    entries = await getDocs(collection(context.firestore(), `restaurants/${restaurantId}/workTimeEmployees/employee-restore-lock/entries`))
  })
  assert.equal(entries.empty, true)
})
