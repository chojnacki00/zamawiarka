import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import {
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp } from 'firebase/app'
import {
  applyActionCode,
  ActionCodeOperation,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  verifyBeforeUpdateEmail
} from 'firebase/auth'
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  where
} from 'firebase/firestore'
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable
} from 'firebase/functions'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }
import { completeLegacyOwnerBootstrap } from '../src/services/legacyOwnerBootstrap.js'
import {
  assertEmailMatchesPublicInvitation,
  createIdentityInvitationBundle,
  hashIdentityValue
} from '../src/utils/identityInvitations.js'
import {
  hardDeleteEmployeeFromRestaurant
} from '../src/services/employeeHardDelete.js'
import { resolveAccessContext } from '../src/utils/accessControl.js'
import {
  normalizeRestaurantList,
  serializeRestaurantList
} from '../src/utils/restaurantDataContext.js'
import {
  completeEmailAction,
  EMAIL_ACTION_MODES,
  inspectEmailAction
} from '../src/utils/emailActionHandler.js'
import {
  createScheduleListenerSlot,
  shouldIgnoreScheduleListenerError
} from '../src/utils/scheduleAvailabilityAccess.js'

let rulesEnv
let appCounter = 0
const apps = []

const createEmulatedClient = () => {
  appCounter += 1
  const app = initializeApp({
    apiKey: 'demo-api-key',
    projectId: emulatorConfig.projectId,
    authDomain: `${emulatorConfig.projectId}.firebaseapp.com`,
    appId: `demo-app-${appCounter}`
  }, `employee-auth-test-${appCounter}`)
  const auth = getAuth(app)
  const db = getFirestore(app)
  connectAuthEmulator(
    auth,
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}`,
    { disableWarnings: true }
  )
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
    saveEmployeeAvailability: httpsCallable(
      functions,
      'saveEmployeeAvailability'
    )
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

const getOobCode = async ({ requestType, email }) => {
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      `/emulator/v1/projects/${emulatorConfig.projectId}/oobCodes`
  )
  assert.equal(response.ok, true)
  const payload = await response.json()
  const record = payload.oobCodes.find(code => (
    code.requestType === requestType &&
    (!email || [code.email, code.newEmail].includes(email))
  ))
  assert.ok(record?.oobCode)
  return record
}

const getVerificationCode = async email => (
  await getOobCode({ requestType: 'VERIFY_EMAIL', email })
).oobCode

const getEmailChangeCode = async newEmail => (
  await getOobCode({ requestType: 'VERIFY_AND_CHANGE_EMAIL', email: newEmail })
).oobCode

const changeEmailThroughAuthEmulatorRest = async ({ auth, user, newEmail }) => {
  const idToken = await user.getIdToken()
  const response = await fetch(
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}` +
      '/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken, email: newEmail, returnSecureToken: true })
    }
  )
  assert.equal(response.ok, true)
  await user.reload()
  await user.getIdToken(true)
  assert.equal(auth.currentUser?.email, newEmail)
}

const seed = async documents => {
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    const db = adminContext.firestore()
    await Promise.all(documents.map(([path, data]) => (
      setDoc(doc(db, path), data)
    )))
  })
}

const readAsAdmin = async paths => {
  let snapshots = []
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    const adminDb = adminContext.firestore()
    snapshots = await Promise.all(
      paths.map(path => getDoc(doc(adminDb, path)))
    )
  })
  return snapshots
}

const createVerifiedClient = async ({
  email,
  password = 'Testowe-haslo-123'
}) => {
  const client = createEmulatedClient()
  const { auth, db } = client
  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    password
  )
  await sendEmailVerification(credential.user)
  await applyActionCode(auth, await getVerificationCode(email))
  await credential.user.reload()
  await credential.user.getIdToken(true)
  assert.equal(credential.user.emailVerified, true)
  return { ...client, user: credential.user, password }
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

test('Auth Emulator tworzy konto e-mail/hasło i odtwarza sesję', async () => {
  const email = 'employee@example.test'
  const password = 'Testowe-haslo-123'
  const { auth } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    password
  )

  assert.ok(credential.user.uid)
  assert.equal(credential.user.emailVerified, false)
  await signOut(auth)

  const signedIn = await signInWithEmailAndPassword(auth, email, password)
  assert.equal(signedIn.user.uid, credential.user.uid)
})

test('weryfikacja e-maila z Emulatora zmienia token Auth', async () => {
  const email = 'verified@example.test'
  const { auth } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    'Testowe-haslo-123'
  )

  await sendEmailVerification(credential.user)
  const code = await getVerificationCode(email)
  await applyActionCode(auth, code)
  await credential.user.reload()
  const token = await credential.user.getIdTokenResult(true)

  assert.equal(credential.user.emailVerified, true)
  assert.equal(token.claims.email_verified, true)
})

test('własny handler potwierdza kod verifyEmail i odrzuca ponowne użycie', async () => {
  const email = 'custom-handler@example.test'
  const { auth } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    'Testowe-haslo-123'
  )

  await sendEmailVerification(credential.user)
  const action = await inspectEmailAction({
    authInstance: auth,
    query: {
      mode: 'verifyEmail',
      oobCode: await getVerificationCode(email),
      apiKey: 'demo-api-key'
    },
    expectedApiKey: auth.app.options.apiKey
  })
  const unchangedUid = credential.user.uid

  await completeEmailAction({
    authInstance: auth,
    action
  })
  await credential.user.reload()
  await credential.user.getIdToken(true)

  assert.equal(credential.user.emailVerified, true)
  assert.equal(credential.user.uid, unchangedUid)

  await assert.rejects(inspectEmailAction({
    authInstance: auth,
    query: {
      mode: EMAIL_ACTION_MODES.VERIFY_EMAIL,
      oobCode: action.oobCode,
      apiKey: 'demo-api-key'
    },
    expectedApiKey: auth.app.options.apiKey
  }))
})

test('własny handler resetuje hasło dopiero po świadomym zatwierdzeniu', async () => {
  const email = 'password-reset@example.test'
  const oldPassword = 'Old-password-123'
  const newPassword = 'New-password-456'
  const { auth } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(auth, email, oldPassword)
  const unchangedUid = credential.user.uid

  await sendPasswordResetEmail(auth, email)
  const resetCode = (await getOobCode({
    requestType: 'PASSWORD_RESET',
    email
  })).oobCode
  const action = await inspectEmailAction({
    authInstance: auth,
    query: {
      mode: EMAIL_ACTION_MODES.RESET_PASSWORD,
      oobCode: resetCode,
      apiKey: 'demo-api-key',
      continueUrl: 'https://attacker.invalid/'
    },
    expectedApiKey: auth.app.options.apiKey
  })

  await assert.rejects(completeEmailAction({
    authInstance: auth,
    action,
    newPassword,
    passwordConfirmation: 'Different-password-456'
  }), error => error?.code === 'email-action/password-mismatch')

  await signOut(auth)
  const beforeConfirmation = await signInWithEmailAndPassword(auth, email, oldPassword)
  assert.equal(beforeConfirmation.user.uid, unchangedUid)
  await signOut(auth)

  await completeEmailAction({
    authInstance: auth,
    action,
    newPassword,
    passwordConfirmation: newPassword
  })

  await assert.rejects(
    signInWithEmailAndPassword(auth, email, oldPassword),
    error => ['auth/invalid-credential', 'auth/wrong-password'].includes(error?.code)
  )
  const afterReset = await signInWithEmailAndPassword(auth, email, newPassword)
  assert.equal(afterReset.user.uid, unchangedUid)
  await signOut(auth)

  await assert.rejects(inspectEmailAction({
    authInstance: auth,
    query: {
      mode: EMAIL_ACTION_MODES.RESET_PASSWORD,
      oobCode: resetCode,
      apiKey: 'demo-api-key'
    },
    expectedApiKey: auth.app.options.apiKey
  }), error => [
    'auth/expired-action-code',
    'auth/invalid-action-code'
  ].includes(error?.code))
})

test('rzeczywisty bootstrap pracownika czyta i zmienia wspólny legacy app/state restauracji', async () => {
  const restaurantId = 'restaurant-shared'
  const employeeId = 'employee-julia'
  const profileId = 'profile-full'
  const owner = await createVerifiedClient({
    email: 'shared-owner@example.test'
  })
  const employee = await createVerifiedClient({
    email: 'shared-employee@example.test'
  })
  const authTime = Number(
    (await employee.user.getIdTokenResult()).claims.auth_time
  )
  const employeeMembership = {
    authUid: employee.user.uid,
    restaurantId,
    employeeId,
    permissionProfileId: profileId,
    invitationId: 'seed-invitation',
    role: 'employee',
    status: 'active',
    createdAt: Timestamp.now(),
    acceptedAt: Timestamp.now()
  }

  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Wspólna restauracja',
      ownerAuthUid: owner.user.uid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, {
      authUid: owner.user.uid,
      restaurantId,
      employeeId: null,
      permissionProfileId: null,
      invitationId: null,
      role: 'owner',
      status: 'active',
      createdAt: Timestamp.now(),
      acceptedAt: Timestamp.now()
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}`, employeeMembership],
    [`restaurants/${restaurantId}/members/${employee.user.uid}/deviceSessions/${authTime}`, {
      deviceId: 'device-shared-employee-0001',
      restaurantId,
      employeeId,
      authUid: employee.user.uid,
      deviceName: 'Telefon Julii',
      platform: 'Emulator',
      authTime,
      status: 'active',
      addedAt: Timestamp.now(),
      lastActiveAt: Timestamp.now(),
      approvedAt: Timestamp.now(),
      approvedByAuthUid: owner.user.uid,
      invitationId: 'seed-invitation',
      disconnectedAt: null,
      disconnectedByAuthUid: null
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      imie: 'Julia',
      nazwisko: 'Testowa',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`users/${restaurantId}/permissionProfiles/${profileId}`, {
      nazwa: 'Pełny dostęp Zamawiarki',
      uprawnienia: {
        can_view_zamawiarka: true,
        can_edit_products: true
      }
    }],
    [`users/${restaurantId}/app/state`, {
      initialized: true,
      suppliers: ['Hurtownia legacy'],
      warehouses: ['Magazyn legacy'],
      units: ['kg'],
      fcSettings: { target: 31 }
    }]
  ])

  let membershipContextReady = false
  const beforeContext = resolveAccessContext({
    firebaseAuthUid: employee.user.uid,
    hasActiveAccountContext: membershipContextReady,
    membership: employeeMembership
  })
  assert.equal(beforeContext.restaurantId, null)

  const memberSnapshot = await getDoc(doc(
    employee.db,
    `restaurants/${restaurantId}/members/${employee.user.uid}`
  ))
  const sessionSnapshot = await getDoc(doc(
    employee.db,
    `restaurants/${restaurantId}/members/${employee.user.uid}/deviceSessions/${authTime}`
  ))
  const restaurantSnapshot = await getDoc(doc(
    employee.db,
    `restaurants/${restaurantId}`
  ))
  const employeeSnapshot = await getDoc(doc(
    employee.db,
    `users/${restaurantId}/employees/${employeeId}`
  ))
  const profileSnapshot = await getDoc(doc(
    employee.db,
    `users/${restaurantId}/permissionProfiles/${profileId}`
  ))

  assert.equal(memberSnapshot.exists(), true)
  assert.equal(sessionSnapshot.data().status, 'active')
  assert.equal(restaurantSnapshot.data().id, restaurantId)
  assert.equal(employeeSnapshot.data().imie, 'Julia')
  assert.equal(profileSnapshot.data().uprawnienia.can_edit_products, true)

  membershipContextReady = true
  const resolvedContext = resolveAccessContext({
    firebaseAuthUid: employee.user.uid,
    hasActiveAccountContext: membershipContextReady,
    membership: { id: memberSnapshot.id, ...memberSnapshot.data() },
    employee: { id: employeeSnapshot.id, ...employeeSnapshot.data() },
    permissions: profileSnapshot.data().uprawnienia
  })
  assert.equal(resolvedContext.restaurantId, restaurantId)
  assert.notEqual(resolvedContext.restaurantId, employee.user.uid)

  const sharedPath = `users/${resolvedContext.restaurantId}/app/state`
  const employeeState = await getDoc(doc(employee.db, sharedPath))
  const ownerState = await getDoc(doc(owner.db, sharedPath))
  assert.deepEqual(employeeState.data(), ownerState.data())

  await updateDoc(doc(owner.db, sharedPath), {
    suppliers: ['Hurtownia legacy', 'Hurtownia właściciela']
  })
  const employeeAfterOwnerWrite = await getDoc(doc(employee.db, sharedPath))
  assert.deepEqual(employeeAfterOwnerWrite.data().suppliers, [
    'Hurtownia legacy',
    'Hurtownia właściciela'
  ])

  let hydratedSuppliers = normalizeRestaurantList(
    'suppliers',
    employeeAfterOwnerWrite.data().suppliers
  )
  assert.equal(hydratedSuppliers[0].name, 'Hurtownia legacy')
  assert.equal(hydratedSuppliers[1].name, 'Hurtownia właściciela')

  hydratedSuppliers.push({ id: 'supplier-new', name: 'Nowa hurtownia' })
  await updateDoc(doc(employee.db, sharedPath), {
    suppliers: serializeRestaurantList('suppliers', hydratedSuppliers)
  })
  let ownerAfter = await getDoc(doc(owner.db, sharedPath))
  assert.deepEqual(ownerAfter.data().suppliers, [
    'Hurtownia legacy',
    'Hurtownia właściciela',
    { id: 'supplier-new', name: 'Nowa hurtownia' }
  ])

  hydratedSuppliers[0] = {
    ...hydratedSuppliers[0],
    name: 'Hurtownia po edycji'
  }
  await updateDoc(doc(employee.db, sharedPath), {
    suppliers: serializeRestaurantList('suppliers', hydratedSuppliers)
  })
  ownerAfter = await getDoc(doc(owner.db, sharedPath))
  assert.equal(ownerAfter.data().suppliers[0].name, 'Hurtownia po edycji')

  await updateDoc(doc(employee.db, sharedPath), { suppliers: [] })
  ownerAfter = await getDoc(doc(owner.db, sharedPath))
  assert.deepEqual(ownerAfter.data().suppliers, [])
  assert.deepEqual(ownerAfter.data().warehouses, ['Magazyn legacy'])
  assert.deepEqual(ownerAfter.data().units, ['kg'])
  assert.deepEqual(ownerAfter.data().fcSettings, { target: 31 })

  await assert.rejects(
    getDoc(doc(employee.db, `users/${employee.user.uid}/app/state`)),
    error => String(error?.code || '').includes('permission-denied')
  )

  await seed([[`users/${restaurantId}/permissionProfiles/${profileId}`, {
    nazwa: 'Tylko odczyt',
    uprawnienia: { can_view_zamawiarka: true }
  }]])
  await assert.rejects(
    updateDoc(doc(employee.db, sharedPath), {
      suppliers: ['Niedozwolona zmiana']
    }),
    error => String(error?.code || '').includes('permission-denied')
  )
})

test('rzeczywiste konto pracownika zapisuje własną dyspozycję i reaguje na zmianę uprawnień', async () => {
  const restaurantId = 'restaurant-availability'
  const employeeId = 'employee-julia'
  const otherEmployeeId = 'employee-marzena'
  const profileId = 'profile-schedule'
  const openDate = '2026-09-20'
  const closedDate = '2026-09-21'
  const owner = await createVerifiedClient({
    email: 'availability-owner@example.test'
  })
  const employee = await createVerifiedClient({
    email: 'availability-employee@example.test'
  })
  const authTime = Number(
    (await employee.user.getIdTokenResult()).claims.auth_time
  )

  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja dyspozycji',
      ownerAuthUid: owner.user.uid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, {
      authUid: owner.user.uid,
      restaurantId,
      employeeId: null,
      permissionProfileId: null,
      invitationId: null,
      role: 'owner',
      status: 'active',
      createdAt: Timestamp.now(),
      acceptedAt: Timestamp.now()
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}`, {
      authUid: employee.user.uid,
      restaurantId,
      employeeId,
      permissionProfileId: profileId,
      invitationId: 'seed-invitation',
      role: 'employee',
      status: 'active',
      createdAt: Timestamp.now(),
      acceptedAt: Timestamp.now()
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}/deviceSessions/${authTime}`, {
      deviceId: 'device-availability-julia',
      restaurantId,
      employeeId,
      authUid: employee.user.uid,
      deviceName: 'Telefon Julii',
      platform: 'Auth Emulator',
      authTime,
      status: 'active',
      addedAt: Timestamp.now(),
      lastActiveAt: Timestamp.now(),
      approvedAt: Timestamp.now(),
      approvedByAuthUid: owner.user.uid,
      invitationId: 'seed-invitation',
      disconnectedAt: null,
      disconnectedByAuthUid: null
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      imie: 'Julia',
      nazwisko: 'Testowa',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`users/${restaurantId}/employees/${otherEmployeeId}`, {
      imie: 'Marzena',
      nazwisko: 'Testowa',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`users/${restaurantId}/scheduleEmployees/${employeeId}`, {
      id: employeeId,
      employeeId,
      imie: 'Julia',
      nazwisko: 'Testowa',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: null,
      schemaVersion: 1,
      updatedAt: Timestamp.now()
    }],
    [`users/${restaurantId}/scheduleEmployees/${otherEmployeeId}`, {
      id: otherEmployeeId,
      employeeId: otherEmployeeId,
      imie: 'Marzena',
      nazwisko: 'Testowa',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: null,
      schemaVersion: 1,
      updatedAt: Timestamp.now()
    }],
    [`users/${restaurantId}/permissionProfiles/${profileId}`, {
      nazwa: 'Grafik',
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true
      }
    }],
    [`users/${restaurantId}/scheduleDemandModels/model-1`, {
      name: 'Model managera'
    }],
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-open`, {
      id: 'period-open',
      name: 'Otwarty okres',
      status: 'open',
      dateFrom: openDate,
      dateTo: openDate,
      blockedDates: [],
      demandModelId: 'model-1'
    }],
    [`users/${restaurantId}/grafik_okresy_dyspozycji/period-closed`, {
      id: 'period-closed',
      name: 'Zamknięty okres',
      status: 'closed',
      dateFrom: closedDate,
      dateTo: closedDate,
      blockedDates: [],
      demandModelId: 'model-1'
    }],
    [`users/${restaurantId}/dyspozycje_dni/${openDate}`, {
      date: openDate,
      availabilityStatus: 'open',
      availabilityClosesAt: Timestamp.fromMillis(Date.now() + 3600000),
      availabilityDisabled: false,
      sourcePeriodId: 'period-open',
      demandModelId: 'model-1',
      demandModelSnapshot: {
        id: 'model-1',
        name: 'Model managera',
        days: { sunday: [] }
      }
    }],
    [`users/${restaurantId}/dyspozycje_dni/${closedDate}`, {
      date: closedDate,
      availabilityStatus: 'closed',
      availabilityClosesAt: Timestamp.fromMillis(Date.now() + 3600000),
      availabilityDisabled: false,
      sourcePeriodId: 'period-closed',
      demandModelId: 'model-1',
      demandModelSnapshot: {
        id: 'model-1',
        name: 'Model managera',
        days: { monday: [] }
      }
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc/${otherEmployeeId}_${openDate}`, {
      employeeId: otherEmployeeId,
      date: openDate,
      type: 'full'
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc/${employeeId}_2026-08-01`, {
      employeeId,
      date: '2026-08-01',
      type: 'preferred_off',
      note: 'Historia'
    }]
  ])

  const availabilityCollection = collection(
    employee.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc`
  )
  const scheduleEmployeesCollection = collection(
    employee.db,
    `users/${restaurantId}/scheduleEmployees`
  )
  const modelsCollection = collection(
    employee.db,
    `users/${restaurantId}/scheduleDemandModels`
  )
  const profileRef = doc(
    employee.db,
    `users/${restaurantId}/permissionProfiles/${profileId}`
  )
  let resolvePermissionChange = null
  const waitForPermission = expected => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      resolvePermissionChange = null
      reject(new Error(
        `Listener profilu nie przekazał can_manage_schedule=${expected}.`
      ))
    }, 5000)

    resolvePermissionChange = permissions => {
      if (
        (permissions?.can_manage_schedule === true) === expected
      ) {
        clearTimeout(timeout)
        resolvePermissionChange = null
        resolve()
      }
    }
  })
  const initialPermission = waitForPermission(true)
  const unsubscribeProfile = onSnapshot(profileRef, snapshot => {
    resolvePermissionChange?.(snapshot.data()?.uprawnienia || {})
  })

  try {
    await initialPermission
    await getDocs(scheduleEmployeesCollection)
    await getDocs(modelsCollection)

    const revoked = waitForPermission(false)
    await updateDoc(doc(
      owner.db,
      `users/${restaurantId}/permissionProfiles/${profileId}`
    ), {
      uprawnienia: { can_view_schedule: true }
    })
    await revoked

    await assert.rejects(
      getDocs(scheduleEmployeesCollection),
      error => String(error?.code || '').includes('permission-denied')
    )
    await assert.rejects(
      getDocs(modelsCollection),
      error => String(error?.code || '').includes('permission-denied')
    )
    await assert.rejects(
      getDocs(availabilityCollection),
      error => String(error?.code || '').includes('permission-denied')
    )

    const ownQuery = query(
      availabilityCollection,
      where('employeeId', '==', employeeId)
    )
    assert.equal((await getDocs(ownQuery)).size, 1)
    await assert.rejects(getDoc(doc(
      employee.db,
      `users/${restaurantId}/grafik_dyspozycyjnosc/${otherEmployeeId}_${openDate}`
    )), error => String(error?.code || '').includes('permission-denied'))

    const openAvailabilityRef = doc(
      employee.db,
      `users/${restaurantId}/grafik_dyspozycyjnosc/${employeeId}_${openDate}`
    )
    await employee.saveEmployeeAvailability({
      restaurantId,
      entries: [{
        date: openDate,
        type: 'preferred_off',
        timeFrom: null,
        timeTo: null,
        note: 'Prośba'
      }]
    })
    assert.equal((await getDoc(openAvailabilityRef)).data().note, 'Prośba')
    assert.equal((await getDocs(ownQuery)).size, 2)

    await assert.rejects(
      employee.saveEmployeeAvailability({
        restaurantId,
        entries: [{
          date: closedDate,
          type: 'unavailable',
          timeFrom: null,
          timeTo: null,
          note: ''
        }]
      }),
      error => String(error?.code || '').includes('failed-precondition')
    )

    const granted = waitForPermission(true)
    await updateDoc(doc(
      owner.db,
      `users/${restaurantId}/permissionProfiles/${profileId}`
    ), {
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true
      }
    })
    await granted
    assert.equal((await getDocs(scheduleEmployeesCollection)).size, 2)
    assert.equal((await getDocs(modelsCollection)).size, 1)
    assert.equal((await getDocs(availabilityCollection)).size, 3)
  } finally {
    unsubscribeProfile()
  }
})

test('aktywacja zachowuje zaproszenie po utworzeniu niezweryfikowanego konta i kończy się atomowo', async () => {
  const rawToken = 'testowy-token-aktywacji-pracownika'
  const email = 'activation-resume@example.test'
  const password = 'Testowe-haslo-123'
  const [tokenHash, emailHash] = await Promise.all([
    hashIdentityValue(rawToken, { cryptoImpl: webcrypto }),
    hashIdentityValue(email, { cryptoImpl: webcrypto })
  ])
  const slotId = 'restaurant-a__employee-resume__ACCOUNT_ACTIVATION'
  const expiresAt = Timestamp.fromMillis(Date.now() + 60 * 60 * 1000)

  await seed([
    ['users/restaurant-a/employees/employee-resume', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }],
    [`identityInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      slotId,
      purpose: 'ACCOUNT_ACTIVATION',
      restaurantId: 'restaurant-a',
      employeeId: 'employee-resume',
      permissionProfileId: 'profile-1',
      permissionAssignmentVersion: 1,
      emailNormalized: email,
      emailHash,
      targetAuthUid: null,
      status: 'pending',
      createdByAuthUid: 'owner-auth',
      createdAt: Timestamp.now(),
      expiresAt
    }],
    [`activationInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      purpose: 'ACCOUNT_ACTIVATION',
      restaurantNameSnapshot: 'Restauracja testowa',
      maskedEmail: 'a***@example.test',
      emailHash,
      status: 'pending',
      createdAt: Timestamp.now(),
      expiresAt
    }],
    [`restaurants/restaurant-a/identityInvitationSlots/${slotId}`, {
      id: slotId,
      tokenHash,
      restaurantId: 'restaurant-a',
      employeeId: 'employee-resume',
      purpose: 'ACCOUNT_ACTIVATION',
      createdAt: Timestamp.now(),
      expiresAt
    }]
  ])

  const { auth, db } = createEmulatedClient()
  const publicRef = doc(db, `activationInvitations/${tokenHash}`)
  const privateRef = doc(db, `identityInvitations/${tokenHash}`)
  const anonymousPreview = await getDoc(publicRef)
  assert.equal(anonymousPreview.exists(), true)
  await assertEmailMatchesPublicInvitation({
    email,
    invitation: anonymousPreview.data(),
    cryptoImpl: webcrypto
  })

  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    password
  )
  assert.equal(credential.user.emailVerified, false)
  assert.equal((await getDoc(publicRef)).exists(), true)
  await assert.rejects(getDoc(privateRef), error => (
    error?.code === 'permission-denied'
  ))

  const memberRef = doc(
    db,
    `restaurants/restaurant-a/members/${credential.user.uid}`
  )
  const [memberBefore, privateBefore, publicBefore, slotBefore] = await readAsAdmin([
    `restaurants/restaurant-a/members/${credential.user.uid}`,
    `identityInvitations/${tokenHash}`,
    `activationInvitations/${tokenHash}`,
    `restaurants/restaurant-a/identityInvitationSlots/${slotId}`
  ])
  assert.equal(memberBefore.exists(), false)
  assert.equal(privateBefore.exists(), true)
  assert.equal(publicBefore.exists(), true)
  assert.equal(slotBefore.exists(), true)

  await signOut(auth)
  const resumed = await signInWithEmailAndPassword(auth, email, password)
  assert.equal(resumed.user.emailVerified, false)
  assert.equal((await getDoc(publicRef)).exists(), true)

  await sendEmailVerification(resumed.user)
  // Link z wiadomości może otworzyć się w Safari, podczas gdy właściwa sesja
  // aktywacji pozostaje w osobnej instalacji PWA.
  const verificationBrowser = createEmulatedClient()
  await applyActionCode(
    verificationBrowser.auth,
    await getVerificationCode(email)
  )
  await resumed.user.reload()
  await resumed.user.getIdToken(true)
  assert.equal(resumed.user.emailVerified, true)

  const authTime = Number(
    (await resumed.user.getIdTokenResult()).claims.auth_time
  )
  const sessionRef = doc(
    memberRef,
    'deviceSessions',
    String(authTime)
  )
  const slotRef = doc(
    db,
    `restaurants/restaurant-a/identityInvitationSlots/${slotId}`
  )

  const rejectedBatch = writeBatch(db)
  rejectedBatch.set(memberRef, {
    authUid: resumed.user.uid,
    restaurantId: 'restaurant-a',
    employeeId: 'employee-resume',
    permissionProfileId: 'profile-1',
    invitationId: tokenHash,
    role: 'employee',
    status: 'active',
    createdAt: serverTimestamp(),
    acceptedAt: serverTimestamp()
  })
  rejectedBatch.set(sessionRef, {
    deviceId: 'device-auth-emulator-resume',
    restaurantId: 'restaurant-a',
    employeeId: 'employee-resume',
    authUid: resumed.user.uid,
    deviceName: '',
    platform: 'Auth Emulator',
    authTime,
    status: 'active',
    addedAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    approvedAt: serverTimestamp(),
    approvedByAuthUid: 'owner-auth',
    invitationId: tokenHash,
    disconnectedAt: null,
    disconnectedByAuthUid: null
  })
  rejectedBatch.delete(privateRef)
  rejectedBatch.delete(publicRef)
  rejectedBatch.delete(slotRef)
  await assert.rejects(rejectedBatch.commit(), error => (
    String(error?.code || '').includes('permission-denied')
  ))
  const [privateAfterFailure, publicAfterFailure, slotAfterFailure] =
    await readAsAdmin([
      `identityInvitations/${tokenHash}`,
      `activationInvitations/${tokenHash}`,
      `restaurants/restaurant-a/identityInvitationSlots/${slotId}`
    ])
  assert.equal(privateAfterFailure.exists(), true)
  assert.equal(publicAfterFailure.exists(), true)
  assert.equal(slotAfterFailure.exists(), true)

  await runTransaction(db, async transaction => {
    const [privateInvitation, publicInvitation, slot, member, session] = await Promise.all([
      transaction.get(privateRef),
      transaction.get(publicRef),
      transaction.get(slotRef),
      transaction.get(memberRef),
      transaction.get(sessionRef)
    ])
    assert.equal(privateInvitation.exists(), true)
    assert.equal(publicInvitation.exists(), true)
    assert.equal(slot.exists(), true)
    assert.equal(member.exists(), false)
    assert.equal(session.exists(), false)

    transaction.set(memberRef, {
      authUid: resumed.user.uid,
      restaurantId: 'restaurant-a',
      employeeId: 'employee-resume',
      permissionProfileId: 'profile-1',
      invitationId: tokenHash,
      role: 'employee',
      status: 'active',
      createdAt: serverTimestamp(),
      acceptedAt: serverTimestamp()
    })
    transaction.set(sessionRef, {
      deviceId: 'device-auth-emulator-resume',
      restaurantId: 'restaurant-a',
      employeeId: 'employee-resume',
      authUid: resumed.user.uid,
      deviceName: 'Telefon testowy',
      platform: 'Auth Emulator',
      authTime,
      status: 'active',
      addedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
      approvedAt: serverTimestamp(),
      approvedByAuthUid: 'owner-auth',
      invitationId: tokenHash,
      disconnectedAt: null,
      disconnectedByAuthUid: null
    })
    transaction.delete(privateRef)
    transaction.delete(publicRef)
    transaction.delete(slotRef)
  })

  const [memberAfter, privateAfter, publicAfter, slotAfter] = await readAsAdmin([
    `restaurants/restaurant-a/members/${resumed.user.uid}`,
    `identityInvitations/${tokenHash}`,
    `activationInvitations/${tokenHash}`,
    `restaurants/restaurant-a/identityInvitationSlots/${slotId}`
  ])
  assert.equal(memberAfter.exists(), true)
  assert.equal(privateAfter.exists(), false)
  assert.equal(publicAfter.exists(), false)
  assert.equal(slotAfter.exists(), false)
  assert.equal((await getDoc(sessionRef)).exists(), true)
})

test('zweryfikowany stary właściciel atomowo tworzy konto, restaurację i członkostwo', async () => {
  const { db, user } = await createVerifiedClient({
    email: 'legacy-owner@example.test'
  })
  await seed([[`users/${user.uid}/app/state`, { initialized: true }]])

  const result = await completeLegacyOwnerBootstrap({
    db,
    user,
    restaurantName: 'Restauracja emulatorowa'
  })
  assert.equal(result.bootstrapped, true)

  const [account, restaurant, member] = await readAsAdmin([
    `accounts/${user.uid}`,
    `restaurants/${user.uid}`,
    `restaurants/${user.uid}/members/${user.uid}`
  ])
  assert.equal(account.exists(), true)
  assert.equal(restaurant.exists(), true)
  assert.equal(member.exists(), true)
  assert.equal(account.data().authUid, user.uid)
  assert.equal(restaurant.data().ownerAuthUid, user.uid)
  assert.equal(member.data().role, 'owner')
  assert.equal(member.data().status, 'active')
  assert.equal(member.data().employeeId, null)
  assert.equal(member.data().permissionProfileId, null)
  assert.equal(member.data().invitationId, null)

  const marker = await getDoc(doc(db, `users/${user.uid}/app/state`))
  assert.equal(marker.data().initialized, true)
  const missingProduct = await getDoc(doc(
    db,
    `users/${user.uid}/towary/brak-testowego-produktu`
  ))
  assert.equal(missingProduct.exists(), false)
})

test('konto bez markera legacy nie uruchamia bootstrapu właściciela', async () => {
  const { db, user } = await createVerifiedClient({
    email: 'no-marker@example.test'
  })
  const result = await completeLegacyOwnerBootstrap({
    db,
    user,
    restaurantName: 'Niedozwolona restauracja'
  })
  assert.deepEqual(result, {
    bootstrapped: false,
    reason: 'marker-missing'
  })

  const [account, restaurant, member] = await readAsAdmin([
    `accounts/${user.uid}`,
    `restaurants/${user.uid}`,
    `restaurants/${user.uid}/members/${user.uid}`
  ])
  assert.equal(account.exists(), false)
  assert.equal(restaurant.exists(), false)
  assert.equal(member.exists(), false)
})

test('istniejące konto i marker są bezpiecznie uzupełniane o restaurację i właściciela', async () => {
  const { db, user } = await createVerifiedClient({
    email: 'partial-owner@example.test'
  })
  await setDoc(doc(db, `accounts/${user.uid}`), {
    authUid: user.uid,
    email: user.email,
    displayName: '',
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  })
  await seed([[`users/${user.uid}/app/state`, { initialized: true }]])

  const result = await completeLegacyOwnerBootstrap({
    db,
    user,
    restaurantName: 'Dokończona restauracja'
  })
  assert.equal(result.bootstrapped, true)

  const [account, restaurant, member] = await readAsAdmin([
    `accounts/${user.uid}`,
    `restaurants/${user.uid}`,
    `restaurants/${user.uid}/members/${user.uid}`
  ])
  assert.equal(account.exists(), true)
  assert.equal(restaurant.exists(), true)
  assert.equal(member.exists(), true)
})

test('częściowe konto bez markera nie może uzyskać restauracji ani członkostwa', async () => {
  const { db, user } = await createVerifiedClient({
    email: 'partial-no-marker@example.test'
  })
  await setDoc(doc(db, `accounts/${user.uid}`), {
    authUid: user.uid,
    email: user.email,
    displayName: '',
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  })

  const result = await completeLegacyOwnerBootstrap({
    db,
    user,
    restaurantName: 'Niedozwolona restauracja'
  })
  assert.equal(result.bootstrapped, false)

  const [, restaurant, member] = await readAsAdmin([
    `accounts/${user.uid}`,
    `restaurants/${user.uid}`,
    `restaurants/${user.uid}/members/${user.uid}`
  ])
  assert.equal(restaurant.exists(), false)
  assert.equal(member.exists(), false)
})

test('ponowny bootstrap właściciela jest idempotentny', async () => {
  const { db, user } = await createVerifiedClient({
    email: 'idempotent-owner@example.test'
  })
  await seed([[`users/${user.uid}/app/state`, { initialized: true }]])
  const options = {
    db,
    user,
    restaurantName: 'Stała restauracja'
  }

  await completeLegacyOwnerBootstrap(options)
  const before = await readAsAdmin([
    `accounts/${user.uid}`,
    `restaurants/${user.uid}`,
    `restaurants/${user.uid}/members/${user.uid}`
  ])
  await completeLegacyOwnerBootstrap(options)
  const after = await readAsAdmin([
    `accounts/${user.uid}`,
    `restaurants/${user.uid}`,
    `restaurants/${user.uid}/members/${user.uid}`
  ])

  assert.deepEqual(
    after.map(snapshot => snapshot.data()),
    before.map(snapshot => snapshot.data())
  )
})

test('dwa równoległe bootstrapy kończą się jednym spójnym zestawem dokumentów', async () => {
  const email = 'parallel-owner@example.test'
  const first = await createVerifiedClient({ email })
  const second = createEmulatedClient()
  await signInWithEmailAndPassword(second.auth, email, first.password)
  await seed([[`users/${first.user.uid}/app/state`, { initialized: true }]])

  const results = await Promise.all([
    completeLegacyOwnerBootstrap({
      db: first.db,
      user: first.user,
      restaurantName: 'Równoległa restauracja'
    }),
    completeLegacyOwnerBootstrap({
      db: second.db,
      user: second.auth.currentUser,
      restaurantName: 'Równoległa restauracja'
    })
  ])
  assert.deepEqual(results.map(result => result.bootstrapped), [true, true])

  const [account, restaurant, member] = await readAsAdmin([
    `accounts/${first.user.uid}`,
    `restaurants/${first.user.uid}`,
    `restaurants/${first.user.uid}/members/${first.user.uid}`
  ])
  assert.equal(account.exists(), true)
  assert.equal(restaurant.exists(), true)
  assert.equal(member.exists(), true)
  assert.equal(member.data().employeeId, null)
  assert.equal(member.data().permissionProfileId, null)
})

test('ponowne uwierzytelnienie wysyła zmianę e-maila, ale stosuje ją dopiero po kodzie', async () => {
  const oldEmail = 'owner-old@example.test'
  const newEmail = 'owner-new@example.test'
  const password = 'Testowe-haslo-123'
  const { auth, db } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    oldEmail,
    password
  )
  const unchangedUid = credential.user.uid

  await reauthenticateWithCredential(
    credential.user,
    EmailAuthProvider.credential(oldEmail, password)
  )
  auth.languageCode = 'pl'
  await verifyBeforeUpdateEmail(credential.user, newEmail, {
    url: 'http://localhost:5173/konto'
  })

  assert.equal(credential.user.email, oldEmail)
  assert.equal(credential.user.emailVerified, false)
  const code = await getEmailChangeCode(newEmail)
  const action = await inspectEmailAction({
    authInstance: auth,
    query: {
      mode: EMAIL_ACTION_MODES.VERIFY_AND_CHANGE_EMAIL,
      oobCode: code,
      apiKey: 'demo-api-key'
    },
    expectedApiKey: auth.app.options.apiKey
  })
  assert.equal(action.operation, ActionCodeOperation.VERIFY_AND_CHANGE_EMAIL)
  assert.equal(credential.user.email, oldEmail)

  await completeEmailAction({ authInstance: auth, action })
  await credential.user.reload()
  await credential.user.getIdToken(true)

  assert.equal(credential.user.email, newEmail)
  assert.equal(credential.user.emailVerified, true)
  assert.equal(credential.user.uid, unchangedUid)

  await seed([[`users/${unchangedUid}/app/state`, { initialized: true }]])
  await completeLegacyOwnerBootstrap({
    db,
    user: credential.user,
    restaurantName: 'Restauracja testowa'
  })

  assert.equal((await getDoc(doc(db, `accounts/${unchangedUid}`))).data().email, newEmail)
  assert.equal((await getDoc(doc(db, `restaurants/${unchangedUid}`))).exists(), true)
})

test('recoverEmail nie działa automatycznie i świadomie przywraca adres bez zmiany UID', async () => {
  const oldEmail = 'recover-old@example.test'
  const newEmail = 'recover-new@example.test'
  const { auth } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    oldEmail,
    'Testowe-haslo-123'
  )
  const unchangedUid = credential.user.uid

  // Emulator nie generuje RECOVER_EMAIL po VERIFY_AND_CHANGE_EMAIL. Jego
  // wspierany endpoint zmiany adresu generuje jednak prawdziwy kod odzyskania,
  // więc nadal testujemy handler rzeczywistym, jednorazowym oobCode Emulatora.
  await changeEmailThroughAuthEmulatorRest({
    auth,
    user: credential.user,
    newEmail
  })
  const recoverCode = (await getOobCode({ requestType: 'RECOVER_EMAIL' })).oobCode
  const recoverAction = await inspectEmailAction({
    authInstance: auth,
    query: {
      mode: EMAIL_ACTION_MODES.RECOVER_EMAIL,
      oobCode: recoverCode,
      apiKey: 'demo-api-key'
    },
    expectedApiKey: auth.app.options.apiKey
  })

  await credential.user.reload()
  assert.equal(credential.user.email, newEmail)
  await completeEmailAction({ authInstance: auth, action: recoverAction })
  await credential.user.reload()
  await credential.user.getIdToken(true)
  assert.equal(credential.user.email, oldEmail)
  assert.equal(credential.user.uid, unchangedUid)
})

test('złe obecne hasło nie wysyła kodu zmiany e-maila', async () => {
  const oldEmail = 'wrong-password@example.test'
  const newEmail = 'unused-new@example.test'
  const { auth } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    oldEmail,
    'Testowe-haslo-123'
  )

  await assert.rejects(reauthenticateWithCredential(
    credential.user,
    EmailAuthProvider.credential(oldEmail, 'Bledne-haslo-123')
  ), error => [
    'auth/invalid-credential',
    'auth/wrong-password'
  ].includes(error?.code))
  await assert.rejects(getEmailChangeCode(newEmail))
  assert.equal(credential.user.email, oldEmail)
})

test('nie można zmienić e-maila na adres zajęty przez inne konto', async () => {
  const occupiedEmail = 'occupied@example.test'
  const password = 'Testowe-haslo-123'
  const firstClient = createEmulatedClient()
  const secondClient = createEmulatedClient()
  await createUserWithEmailAndPassword(
    secondClient.auth,
    occupiedEmail,
    password
  )
  const credential = await createUserWithEmailAndPassword(
    firstClient.auth,
    'owner-source@example.test',
    password
  )

  await reauthenticateWithCredential(
    credential.user,
    EmailAuthProvider.credential(credential.user.email, password)
  )
  await assert.rejects(
    verifyBeforeUpdateEmail(credential.user, occupiedEmail),
    error => error?.code === 'auth/email-already-in-use'
  )
  assert.equal(credential.user.email, 'owner-source@example.test')
})

test('zweryfikowane konto przyjmuje zaproszenie atomowo w Auth i Firestore Emulatorze', async () => {
  const email = 'invited@example.test'
  const { auth, db } = createEmulatedClient()
  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    'Testowe-haslo-123'
  )
  await sendEmailVerification(credential.user)
  await applyActionCode(auth, await getVerificationCode(email))
  await credential.user.reload()
  await credential.user.getIdToken(true)
  const authTime = Number(
    (await credential.user.getIdTokenResult()).claims.auth_time
  )
  const tokenHash = 'a'.repeat(64)
  const slotId = 'restaurant-a__employee-1__ACCOUNT_ACTIVATION'
  const expiresAt = Timestamp.fromMillis(Date.now() + 60 * 60 * 1000)

  await seed([
    ['users/restaurant-a/employees/employee-1', {
      aktywny: true,
      permissionProfileId: 'profile-1'
    }],
    [`identityInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      slotId,
      purpose: 'ACCOUNT_ACTIVATION',
      restaurantId: 'restaurant-a',
      employeeId: 'employee-1',
      permissionProfileId: 'profile-1',
      permissionAssignmentVersion: 1,
      emailNormalized: email,
      emailHash: 'e'.repeat(64),
      targetAuthUid: null,
      status: 'pending',
      createdByAuthUid: 'owner-auth',
      createdAt: Timestamp.now(),
      expiresAt
    }],
    [`activationInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      purpose: 'ACCOUNT_ACTIVATION',
      restaurantNameSnapshot: 'Restauracja testowa',
      maskedEmail: 'i***@example.test',
      emailHash: 'e'.repeat(64),
      status: 'pending',
      createdAt: Timestamp.now(),
      expiresAt
    }],
    [`restaurants/restaurant-a/identityInvitationSlots/${slotId}`, {
      id: slotId,
      tokenHash,
      restaurantId: 'restaurant-a',
      employeeId: 'employee-1',
      purpose: 'ACCOUNT_ACTIVATION',
      createdAt: Timestamp.now(),
      expiresAt
    }]
  ])

  const memberRef = doc(
    db,
    `restaurants/restaurant-a/members/${credential.user.uid}`
  )
  const invitationRef = doc(db, `identityInvitations/${tokenHash}`)
  const publicRef = doc(db, `activationInvitations/${tokenHash}`)
  const slotRef = doc(
    db,
    `restaurants/restaurant-a/identityInvitationSlots/${slotId}`
  )
  const deviceRef = doc(
    db,
    `restaurants/restaurant-a/members/${credential.user.uid}/deviceSessions/${authTime}`
  )
  await runTransaction(db, async transaction => {
    const [invitation] = await Promise.all([
      transaction.get(invitationRef),
      transaction.get(publicRef),
      transaction.get(slotRef),
      transaction.get(memberRef),
      transaction.get(deviceRef)
    ])
    assert.equal(invitation.exists(), true)
    transaction.set(memberRef, {
      authUid: credential.user.uid,
      restaurantId: 'restaurant-a',
      employeeId: 'employee-1',
      permissionProfileId: 'profile-1',
      invitationId: tokenHash,
      role: 'employee',
      status: 'active',
      createdAt: serverTimestamp(),
      acceptedAt: serverTimestamp()
    })
    transaction.set(deviceRef, {
      deviceId: 'device-auth-emulator-0001',
      restaurantId: 'restaurant-a',
      employeeId: 'employee-1',
      authUid: credential.user.uid,
      deviceName: 'Telefon testowy',
      platform: 'Auth Emulator',
      authTime,
      status: 'active',
      addedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
      approvedAt: serverTimestamp(),
      approvedByAuthUid: 'owner-auth',
      invitationId: tokenHash,
      disconnectedAt: null,
      disconnectedByAuthUid: null
    })
    transaction.delete(invitationRef)
    transaction.delete(publicRef)
    transaction.delete(slotRef)
  })

  assert.equal((await getDoc(memberRef)).exists(), true)
  await rulesEnv.withSecurityRulesDisabled(async adminContext => {
    assert.equal((await getDoc(doc(
      adminContext.firestore(),
      `identityInvitations/${tokenHash}`
    ))).exists(), false)
  })
  assert.notEqual(credential.user.uid, 'restaurant-a')
})

test('listenery Grafiku kończą pięć cykli odebrania uprawnienia bez raportowania', async () => {
  const restaurantId = 'restaurant-listener-cycles'
  const employeeId = 'employee-manager'
  const otherEmployeeId = 'employee-other'
  const profileId = 'profile-schedule-cycles'
  const dateKey = '2026-09-20'
  const owner = await createVerifiedClient({
    email: 'listener-owner@example.test'
  })
  const employee = await createVerifiedClient({
    email: 'listener-employee@example.test'
  })
  const authTime = Number(
    (await employee.user.getIdTokenResult()).claims.auth_time
  )

  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja listenerow',
      ownerAuthUid: owner.user.uid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, {
      authUid: owner.user.uid,
      restaurantId,
      employeeId: null,
      permissionProfileId: null,
      invitationId: null,
      role: 'owner',
      status: 'active',
      createdAt: Timestamp.now(),
      acceptedAt: Timestamp.now()
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}`, {
      authUid: employee.user.uid,
      restaurantId,
      employeeId,
      permissionProfileId: profileId,
      invitationId: 'seed-listener-cycles',
      role: 'employee',
      status: 'active',
      createdAt: Timestamp.now(),
      acceptedAt: Timestamp.now()
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}/deviceSessions/${authTime}`, {
      deviceId: 'device-listener-cycles',
      restaurantId,
      employeeId,
      authUid: employee.user.uid,
      deviceName: 'Telefon testowy',
      platform: 'Auth Emulator',
      authTime,
      status: 'active',
      addedAt: Timestamp.now(),
      lastActiveAt: Timestamp.now(),
      approvedAt: Timestamp.now(),
      approvedByAuthUid: owner.user.uid,
      invitationId: 'seed-listener-cycles',
      disconnectedAt: null,
      disconnectedByAuthUid: null
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      imie: 'Manager',
      nazwisko: 'Testowy',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`users/${restaurantId}/employees/${otherEmployeeId}`, {
      imie: 'Pracownik',
      nazwisko: 'Testowy',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`users/${restaurantId}/scheduleEmployees/${otherEmployeeId}`, {
      id: otherEmployeeId,
      employeeId: otherEmployeeId,
      imie: 'Pracownik',
      nazwisko: 'Testowy',
      aktywny: true,
      archived: false,
      deletionPending: false,
      positionIds: [],
      competencyStars: [],
      employeeGroupIds: [],
      employmentProfileId: null,
      employmentPercentage: null,
      schemaVersion: 1,
      updatedAt: Timestamp.now()
    }],
    [`users/${restaurantId}/permissionProfiles/${profileId}`, {
      nazwa: 'Manager grafiku',
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true
      }
    }],
    [`users/${restaurantId}/scheduleDemandModels/model-1`, {
      name: 'Model testowy'
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc/${otherEmployeeId}_${dateKey}`, {
      employeeId: otherEmployeeId,
      date: dateKey,
      type: 'full'
    }]
  ])

  const profileRef = doc(
    employee.db,
    `users/${restaurantId}/permissionProfiles/${profileId}`
  )
  const ownerProfileRef = doc(
    owner.db,
    `users/${restaurantId}/permissionProfiles/${profileId}`
  )
  const availabilityCollection = collection(
    employee.db,
    `users/${restaurantId}/grafik_dyspozycyjnosc`
  )
  const listenerQueries = {
    'schedule-employees': collection(
      employee.db,
      `users/${restaurantId}/scheduleEmployees`
    ),
    'demand-models': collection(
      employee.db,
      `users/${restaurantId}/scheduleDemandModels`
    ),
    'employee-availability': query(
      availabilityCollection,
      where('employeeId', '==', otherEmployeeId)
    ),
    'team-availability': query(
      availabilityCollection,
      where('date', '==', dateKey)
    ),
    'month-availability': query(
      availabilityCollection,
      where('date', '>=', '2026-09-01'),
      where('date', '<=', '2026-09-30')
    )
  }
  const slots = new Map(Object.keys(listenerQueries).map(kind => [
    kind,
    createScheduleListenerSlot(kind)
  ]))
  const unsubscribeCalls = Object.fromEntries(
    Object.keys(listenerQueries).map(kind => [kind, 0])
  )
  let reportedErrors = 0

  const withTimeout = (promise, label) => new Promise(
    (resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(
        `Nie zakonczono listenera ${label}.`
      )), 5000)

      promise.then(result => {
        clearTimeout(timeout)
        resolve(result)
      }, error => {
        clearTimeout(timeout)
        reject(error)
      })
    }
  )

  const startListener = (kind, queryRef) => {
    const slot = slots.get(kind)
    const listener = slot.begin()
    let resolveInitial
    let resolveError
    const initial = new Promise(resolve => {
      resolveInitial = resolve
    })
    const errorResult = new Promise(resolve => {
      resolveError = resolve
    })
    const unsubscribe = onSnapshot(
      queryRef,
      () => {
        if (!slot.isCurrent(listener)) return
        slot.markSnapshotDelivered(listener)
        resolveInitial()
      },
      error => {
        const ignored = shouldIgnoreScheduleListenerError({
          listener,
          isCurrentListener: slot.isCurrent,
          managerAccessRequired: true,
          managerAccessAtStart: true,
          error
        })

        if (!ignored) reportedErrors += 1
        slot.finish(listener)
        resolveError({ ignored, code: error.code })
      }
    )
    slot.attach(listener, () => {
      unsubscribeCalls[kind] += 1
      unsubscribe()
    })
    return { initial, errorResult }
  }

  for (let cycle = 0; cycle < 5; cycle += 1) {
    const listeners = Object.fromEntries(
      Object.entries(listenerQueries).map(([kind, queryRef]) => [
        kind,
        startListener(kind, queryRef)
      ])
    )

    await Promise.all(Object.entries(listeners).map(([kind, state]) => (
      withTimeout(state.initial, `${kind}:start:${cycle}`)
    )))

    slots.forEach(slot => {
      assert.equal(slot.getStats().activeCount, 1)
    })

    await updateDoc(ownerProfileRef, {
      uprawnienia: { can_view_schedule: true }
    })
    await Promise.all([
      updateDoc(doc(
        owner.db,
        `users/${restaurantId}/scheduleDemandModels/model-1`
      ), {
        name: `Model po odebraniu ${cycle}`
      }),
      updateDoc(doc(
        owner.db,
        `users/${restaurantId}/grafik_dyspozycyjnosc/${otherEmployeeId}_${dateKey}`
      ), {
        note: `Zmiana po odebraniu ${cycle}`
      })
    ])
    await rulesEnv.withSecurityRulesDisabled(async adminContext => {
      await updateDoc(doc(
        adminContext.firestore(),
        `users/${restaurantId}/scheduleEmployees/${otherEmployeeId}`
      ), {
        nazwisko: `Testowy ${cycle}`,
        updatedAt: Timestamp.now()
      })
    })

    const errors = await Promise.all(
      Object.entries(listeners).map(([kind, state]) => (
        withTimeout(state.errorResult, `${kind}:error:${cycle}`)
      ))
    )
    errors.forEach(result => {
      assert.equal(result.ignored, true)
      assert.match(String(result.code), /permission-denied/)
    })
    slots.forEach(slot => {
      assert.equal(slot.getStats().activeCount, 0)
    })

    await updateDoc(ownerProfileRef, {
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true
      }
    })
    const grantedSnapshot = await getDocFromServer(profileRef)
    assert.equal(
      grantedSnapshot.data()?.uprawnienia?.can_manage_schedule,
      true
    )
  }

  assert.equal(reportedErrors, 0)
  assert.deepEqual(unsubscribeCalls, {
    'schedule-employees': 5,
    'demand-models': 5,
    'employee-availability': 5,
    'team-availability': 5,
    'month-availability': 5
  })
})

test('fizyczne usunięcie pracownika zachowuje historię i inne restauracje', async () => {
  const restaurantId = 'restaurant-delete-a'
  const otherRestaurantId = 'restaurant-delete-b'
  const employeeId = 'employee-delete'
  const owner = await createVerifiedClient({
    email: 'delete-owner@example.test'
  })
  const employee = await createVerifiedClient({
    email: 'delete-employee@example.test'
  })
  const authTime = Number(
    (await employee.user.getIdTokenResult()).claims.auth_time
  )
  const tokenHash = 'f'.repeat(64)
  const slotId = `${restaurantId}__${employeeId}`
  const now = Timestamp.now()

  await seed([
    [`accounts/${employee.user.uid}`, {
      authUid: employee.user.uid,
      email: employee.user.email,
      status: 'active',
      createdAt: now,
      updatedAt: now
    }],
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja A',
      ownerAuthUid: owner.user.uid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, {
      authUid: owner.user.uid,
      restaurantId,
      employeeId: null,
      permissionProfileId: null,
      invitationId: null,
      role: 'owner',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}`, {
      authUid: employee.user.uid,
      restaurantId,
      employeeId,
      permissionProfileId: null,
      invitationId: 'old-invitation',
      role: 'employee',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`restaurants/${restaurantId}/members/${employee.user.uid}/deviceSessions/${authTime}`, {
      restaurantId,
      employeeId,
      authUid: employee.user.uid,
      authTime,
      status: 'active'
    }],
    [`restaurants/${otherRestaurantId}`, {
      id: otherRestaurantId,
      name: 'Restauracja B',
      ownerAuthUid: 'other-owner',
      status: 'active'
    }],
    [`restaurants/${otherRestaurantId}/members/${employee.user.uid}`, {
      authUid: employee.user.uid,
      restaurantId: otherRestaurantId,
      employeeId: 'employee-other',
      permissionProfileId: null,
      invitationId: 'other-invitation',
      role: 'employee',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      id: employeeId,
      imie: 'Kasia',
      nazwisko: 'Test',
      email: employee.user.email,
      aktywny: true,
      permissionProfileId: null,
      positionAssignments: [{ positionId: 'position-1', level: 5 }],
      employeeGroupIds: ['group-1']
    }],
    [`users/${otherRestaurantId}/employees/employee-other`, {
      id: 'employee-other',
      imie: 'Kasia',
      nazwisko: 'Inna restauracja',
      aktywny: true
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc/${employeeId}_2026-09-01`, {
      employeeId,
      date: '2026-09-01',
      availability: 'all_day'
    }],
    [`identityInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      slotId,
      purpose: 'DEVICE_ENROLLMENT',
      restaurantId,
      employeeId,
      permissionProfileId: null,
      permissionAssignmentVersion: 1,
      emailNormalized: employee.user.email,
      emailHash: 'a'.repeat(64),
      targetAuthUid: employee.user.uid,
      status: 'pending',
      createdByAuthUid: owner.user.uid,
      createdAt: now,
      expiresAt: Timestamp.fromMillis(now.toMillis() + 86400000)
    }],
    [`activationInvitations/${tokenHash}`, {
      id: tokenHash,
      tokenHash,
      purpose: 'DEVICE_ENROLLMENT',
      restaurantNameSnapshot: 'Restauracja A',
      maskedEmail: 'd***@example.test',
      emailHash: 'a'.repeat(64),
      status: 'pending',
      createdAt: now,
      expiresAt: Timestamp.fromMillis(now.toMillis() + 86400000)
    }],
    [`restaurants/${restaurantId}/identityInvitationSlots/${slotId}`, {
      id: slotId,
      tokenHash,
      restaurantId,
      employeeId,
      purpose: 'DEVICE_ENROLLMENT',
      createdAt: now,
      expiresAt: Timestamp.fromMillis(now.toMillis() + 86400000)
    }],
    [`users/${restaurantId}/grafiki/schedule-1`, {
      id: 'schedule-1',
      createdByEmployeeId: employeeId,
      publishedByEmployeeId: employeeId,
      lastPublishedByEmployeeId: employeeId,
      continuity: {
        warningAcknowledgedBy: employeeId,
        previousDate: '2026-08-31'
      }
    }],
    [`users/${restaurantId}/grafik_dni/2026-09-01`, {
      id: '2026-09-01',
      date: '2026-09-01',
      scheduleId: 'schedule-1',
      workingShifts: [{
        id: 'working-1',
        employeeId,
        employeeNameSnapshot: null,
        from: '09:00',
        to: '17:00',
        positionId: 'position-1'
      }],
      publishedShifts: [{
        id: 'published-1',
        employeeId,
        employeeNameSnapshot: null,
        from: '09:00',
        to: '17:00',
        positionId: 'position-1'
      }]
    }],
    [`users/${restaurantId}/grafik_dni/2026-09-22`, {
      id: '2026-09-22',
      date: '2026-09-22',
      scheduleId: 'schedule-current',
      workingShifts: [{
        id: 'working-current',
        employeeId,
        employeeNameSnapshot: null,
        from: '10:00',
        to: '18:00',
        positionId: 'position-1'
      }],
      publishedShifts: []
    }],
    [`users/${restaurantId}/grafik_dni/2026-10-01`, {
      id: '2026-10-01',
      date: '2026-10-01',
      scheduleId: 'schedule-future',
      workingShifts: [{
        id: 'working-future',
        employeeId,
        employeeNameSnapshot: null,
        from: '11:00',
        to: '19:00',
        positionId: 'position-1'
      }],
      publishedShifts: []
    }],
    [`users/${restaurantId}/grafik_opublikowane_dni/2026-09-01`, {
      id: '2026-09-01',
      date: '2026-09-01',
      scheduleId: 'schedule-1',
      publishedRevision: 1,
      employeeIds: [employeeId],
      shifts: [{
        id: 'public-1',
        shiftGroupId: null,
        employeeId,
        employeeNameSnapshot: null,
        positionId: 'position-1',
        positionNameSnapshot: 'Pizzer',
        from: '09:00',
        to: '17:00',
        shiftType: 'REGULAR'
      }],
      schemaVersion: 1,
      publishedAt: now,
      updatedAt: now
    }]
  ])

  const schedulePaths = [
    `users/${restaurantId}/grafiki/schedule-1`,
    `users/${restaurantId}/grafik_dni/2026-09-01`,
    `users/${restaurantId}/grafik_dni/2026-09-22`,
    `users/${restaurantId}/grafik_dni/2026-10-01`,
    `users/${restaurantId}/grafik_opublikowane_dni/2026-09-01`
  ]
  const scheduleDataBeforeRemoval = (
    await readAsAdmin(schedulePaths)
  ).map(snapshot => snapshot.data())

  const result = await hardDeleteEmployeeFromRestaurant({
    firestore: owner.db,
    restaurantId,
    employeeId
  })
  assert.equal(result.removedDevices, 1)
  assert.equal(result.removedInvitations, 1)
  assert.equal(result.currentData.availability, 1)

  const removedPaths = [
    `users/${restaurantId}/employees/${employeeId}`,
    `restaurants/${restaurantId}/members/${employee.user.uid}`,
    `restaurants/${restaurantId}/members/${employee.user.uid}/deviceSessions/${authTime}`,
    `identityInvitations/${tokenHash}`,
    `activationInvitations/${tokenHash}`,
    `restaurants/${restaurantId}/identityInvitationSlots/${slotId}`,
    `users/${restaurantId}/grafik_dyspozycyjnosc/${employeeId}_2026-09-01`
  ]
  const removedSnapshots = await readAsAdmin(removedPaths)
  removedSnapshots.forEach(snapshot => assert.equal(snapshot.exists(), false))

  const preservedSnapshots = await readAsAdmin([
    `accounts/${employee.user.uid}`,
    `restaurants/${otherRestaurantId}/members/${employee.user.uid}`,
    `users/${otherRestaurantId}/employees/employee-other`,
    ...schedulePaths
  ])
  preservedSnapshots.forEach(snapshot => assert.equal(snapshot.exists(), true))
  const scheduleDataAfterRemoval = preservedSnapshots
    .slice(3)
    .map(snapshot => snapshot.data())
  assert.deepEqual(scheduleDataAfterRemoval, scheduleDataBeforeRemoval)

  await hardDeleteEmployeeFromRestaurant({
    firestore: owner.db,
    restaurantId,
    employeeId
  })

  const newEmployeeId = 'employee-delete-new'
  await seed([[`users/${restaurantId}/employees/${newEmployeeId}`, {
    id: newEmployeeId,
    imie: 'Kasia',
    nazwisko: 'Ponownie',
    email: employee.user.email,
    aktywny: true,
    permissionProfileId: null
  }]])
  assert.notEqual(newEmployeeId, employeeId)
  const [newEmployeeSnapshot] = await readAsAdmin([
    `users/${restaurantId}/employees/${newEmployeeId}`
  ])
  assert.equal(newEmployeeSnapshot.exists(), true)
  assert.equal(newEmployeeSnapshot.data().positionAssignments, undefined)
  assert.equal(newEmployeeSnapshot.data().employeeGroupIds, undefined)
  assert.equal(newEmployeeSnapshot.data().employmentProfileId, undefined)
  const createdAt = Timestamp.now()
  const invitation = await createIdentityInvitationBundle({
    restaurantId,
    restaurantName: 'Restauracja A',
    employeeId: newEmployeeId,
    permissionProfileId: null,
    email: employee.user.email,
    purpose: 'ACCOUNT_ACTIVATION',
    targetAuthUid: null,
    createdByAuthUid: owner.user.uid,
    createdAt,
    expiresAt: Timestamp.fromMillis(
      createdAt.toMillis() + (7 * 24 * 60 * 60 * 1000)
    )
  })
  await runTransaction(owner.db, async transaction => {
    transaction.set(
      doc(owner.db, `identityInvitations/${invitation.tokenHash}`),
      invitation.privateInvitation
    )
    transaction.set(
      doc(owner.db, `activationInvitations/${invitation.tokenHash}`),
      invitation.publicInvitation
    )
    transaction.set(
      doc(owner.db, `restaurants/${restaurantId}/identityInvitationSlots/${invitation.slotId}`),
      invitation.slot
    )
  })
  assert.equal(
    (await getDoc(doc(
      owner.db,
      `identityInvitations/${invitation.tokenHash}`
    ))).exists(),
    true
  )
})

test('fizyczne usunięcie działa dla pracownika bez konta', async () => {
  const restaurantId = 'restaurant-delete-no-account'
  const employeeId = 'employee-no-account'
  const owner = await createVerifiedClient({
    email: 'delete-no-account-owner@example.test'
  })
  const now = Timestamp.now()
  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja bez konta',
      ownerAuthUid: owner.user.uid,
      status: 'active'
    }],
    [`restaurants/${restaurantId}/members/${owner.user.uid}`, {
      authUid: owner.user.uid,
      restaurantId,
      employeeId: null,
      permissionProfileId: null,
      invitationId: null,
      role: 'owner',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`users/${restaurantId}/employees/${employeeId}`, {
      id: employeeId,
      imie: 'Nowy',
      nazwisko: 'Bez konta',
      aktywny: true
    }]
  ])

  await hardDeleteEmployeeFromRestaurant({
    firestore: owner.db,
    restaurantId,
    employeeId
  })
  const [employeeSnapshot] = await readAsAdmin([
    `users/${restaurantId}/employees/${employeeId}`
  ])
  assert.equal(employeeSnapshot.exists(), false)
})

test('manager zespołu usuwa pracownika bez uprawnienia do grafiku', async () => {
  const restaurantId = 'restaurant-delete-manager'
  const managerEmployeeId = 'employee-manager'
  const targetEmployeeId = 'employee-target'
  const managerProfileId = 'profile-team-manager'
  const manager = await createVerifiedClient({
    email: 'delete-team-manager@example.test'
  })
  const managerAuthTime = Number(
    (await manager.user.getIdTokenResult()).claims.auth_time
  )
  const now = Timestamp.now()

  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja managera zespołu',
      ownerAuthUid: 'owner-delete-manager',
      status: 'active'
    }],
    [`users/${restaurantId}/permissionProfiles/${managerProfileId}`, {
      nazwa: 'Manager zespołu',
      uprawnienia: {
        can_manage_employees: true,
        can_view_schedule: false,
        can_manage_schedule: false
      }
    }],
    [`users/${restaurantId}/employees/${managerEmployeeId}`, {
      id: managerEmployeeId,
      imie: 'Manager',
      nazwisko: 'Zespołu',
      aktywny: true,
      permissionProfileId: managerProfileId
    }],
    [`restaurants/${restaurantId}/members/${manager.user.uid}`, {
      authUid: manager.user.uid,
      restaurantId,
      employeeId: managerEmployeeId,
      permissionProfileId: managerProfileId,
      invitationId: 'manager-invitation',
      role: 'employee',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`restaurants/${restaurantId}/members/${manager.user.uid}/deviceSessions/${managerAuthTime}`, {
      restaurantId,
      employeeId: managerEmployeeId,
      authUid: manager.user.uid,
      authTime: managerAuthTime,
      status: 'active'
    }],
    [`users/${restaurantId}/employees/${targetEmployeeId}`, {
      id: targetEmployeeId,
      imie: 'Cel',
      nazwisko: 'Usunięcia',
      aktywny: true,
      permissionProfileId: null
    }],
    [`restaurants/${restaurantId}/members/target-auth`, {
      authUid: 'target-auth',
      restaurantId,
      employeeId: targetEmployeeId,
      permissionProfileId: null,
      invitationId: 'target-invitation',
      role: 'employee',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`restaurants/${restaurantId}/members/target-auth/deviceSessions/123`, {
      restaurantId,
      employeeId: targetEmployeeId,
      authUid: 'target-auth',
      authTime: 123,
      status: 'active'
    }],
    [`users/${restaurantId}/grafik_dyspozycyjnosc/${targetEmployeeId}_2026-10-01`, {
      employeeId: targetEmployeeId,
      date: '2026-10-01',
      type: 'full'
    }]
  ])

  await hardDeleteEmployeeFromRestaurant({
    firestore: manager.db,
    restaurantId,
    employeeId: targetEmployeeId
  })

  const removed = await readAsAdmin([
    `users/${restaurantId}/employees/${targetEmployeeId}`,
    `restaurants/${restaurantId}/members/target-auth`,
    `restaurants/${restaurantId}/members/target-auth/deviceSessions/123`,
    `users/${restaurantId}/grafik_dyspozycyjnosc/${targetEmployeeId}_2026-10-01`
  ])
  removed.forEach(snapshot => assert.equal(snapshot.exists(), false))
})

test('manager bez zarządzania zespołem nie usuwa pracownika', async () => {
  const restaurantId = 'restaurant-delete-denied'
  const managerEmployeeId = 'employee-manager-denied'
  const targetEmployeeId = 'employee-target-denied'
  const profileId = 'profile-without-team-management'
  const manager = await createVerifiedClient({
    email: 'delete-denied-manager@example.test'
  })
  const managerAuthTime = Number(
    (await manager.user.getIdTokenResult()).claims.auth_time
  )
  const now = Timestamp.now()

  await seed([
    [`restaurants/${restaurantId}`, {
      id: restaurantId,
      name: 'Restauracja bez uprawnienia',
      ownerAuthUid: 'owner-delete-denied',
      status: 'active'
    }],
    [`users/${restaurantId}/permissionProfiles/${profileId}`, {
      nazwa: 'Brak zarządzania zespołem',
      uprawnienia: {
        can_view_schedule: true,
        can_manage_schedule: true,
        can_manage_employees: false
      }
    }],
    [`users/${restaurantId}/employees/${managerEmployeeId}`, {
      id: managerEmployeeId,
      imie: 'Manager',
      nazwisko: 'Bez uprawnienia',
      aktywny: true,
      permissionProfileId: profileId
    }],
    [`restaurants/${restaurantId}/members/${manager.user.uid}`, {
      authUid: manager.user.uid,
      restaurantId,
      employeeId: managerEmployeeId,
      permissionProfileId: profileId,
      invitationId: 'manager-denied-invitation',
      role: 'employee',
      status: 'active',
      createdAt: now,
      acceptedAt: now
    }],
    [`restaurants/${restaurantId}/members/${manager.user.uid}/deviceSessions/${managerAuthTime}`, {
      restaurantId,
      employeeId: managerEmployeeId,
      authUid: manager.user.uid,
      authTime: managerAuthTime,
      status: 'active'
    }],
    [`users/${restaurantId}/employees/${targetEmployeeId}`, {
      id: targetEmployeeId,
      imie: 'Cel',
      nazwisko: 'Chroniony',
      aktywny: true,
      permissionProfileId: null
    }]
  ])

  await assert.rejects(hardDeleteEmployeeFromRestaurant({
    firestore: manager.db,
    restaurantId,
    employeeId: targetEmployeeId
  }), error => error?.code === 'permission-denied')

  const [target] = await readAsAdmin([
    `users/${restaurantId}/employees/${targetEmployeeId}`
  ])
  assert.equal(target.exists(), true)
  assert.equal(target.data().aktywny, true)
})
