import {
  after,
  before,
  beforeEach,
  test
} from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  assertSucceeds,
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch
} from 'firebase/firestore'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }

let testEnv
const AUTH_TIME = 1700000000
const now = () => Timestamp.now()

const context = ({ uid = 'manager-auth', email = 'manager@example.com' } = {}) => (
  testEnv.authenticatedContext(uid, {
    email,
    email_verified: true,
    auth_time: AUTH_TIME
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

const assertDeniedWithoutExpressionLimit = async (operation, label) => {
  try {
    await operation
    throw new Error(`${label}: operacja nie została odrzucona.`)
  } catch (error) {
    if (!String(error?.code || '').includes('permission-denied')) throw error
    if (/maximum of 1000 expressions/i.test(error?.message || '')) {
      throw new Error(`${label}: odmowa wyczerpała limit wyrażeń reguł.`)
    }
  }
}

const seedManager = async permissions => seed([
  ['restaurants/restaurant-a', {
    id: 'restaurant-a',
    name: 'Restauracja A',
    ownerAuthUid: 'owner-auth',
    status: 'active'
  }],
  ['users/restaurant-a/employees/manager-employee', {
    id: 'manager-employee',
    imie: 'Manager',
    nazwisko: 'Testowy',
    aktywny: true,
    permissionProfileId: 'manager-profile'
  }],
  ['users/restaurant-a/permissionProfiles/manager-profile', {
    nazwa: 'Manager',
    uprawnienia: permissions
  }],
  ['restaurants/restaurant-a/members/manager-auth', {
    authUid: 'manager-auth',
    restaurantId: 'restaurant-a',
    employeeId: 'manager-employee',
    permissionProfileId: 'manager-profile',
    role: 'employee',
    status: 'active',
    createdAt: now(),
    acceptedAt: now()
  }],
  [`restaurants/restaurant-a/members/manager-auth/deviceSessions/${AUTH_TIME}`, {
    deviceId: 'manager-device',
    restaurantId: 'restaurant-a',
    employeeId: 'manager-employee',
    authUid: 'manager-auth',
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

const employeeData = ({
  id,
  permissionProfileId = null,
  prepared = false,
  updatedAt = now()
}) => ({
  id,
  imie: 'Pracownik',
  nazwisko: 'Testowy',
  aktywny: true,
  archived: false,
  deletionPending: false,
  permissionProfileId,
  positionAssignments: [{
    positionId: 'position-1',
    competencyStars: 3,
    hourlyRateOverride: 80
  }],
  employeeGroupIds: [],
  employmentProfileId: null,
  employmentPercentage: null,
  updatedAt,
  ...(prepared
    ? {
        schedulePositionIds: ['position-1'],
        scheduleCompetencyStars: [3]
      }
    : {})
})
const projectionData = ({ id, updatedAt }) => ({
  id,
  employeeId: id,
  imie: 'Pracownik',
  nazwisko: 'Testowy',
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
})

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: emulatorConfig.projectId,
    firestore: {
      host: emulatorConfig.host,
      port: emulatorConfig.firestorePort,
      rules: await readFile(
        new URL('../firestore.a2-transition.rules', import.meta.url),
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

test('reguły przejściowe utrzymują odczyt starego klienta Grafiku', async () => {
  await seedManager({
    can_view_schedule: true,
    can_manage_schedule: true
  })
  await seed([['users/restaurant-a/employees/target', employeeData({
    id: 'target'
  })]])

  await assertSucceeds(getDoc(doc(
    context().firestore(),
    'users/restaurant-a/employees/target'
  )))
})

test('stary zapis działa tylko przed przygotowaniem projekcji, a A1 pozostaje chronione', async () => {
  await seedManager({ can_manage_employees: true })
  await seed([['users/restaurant-a/permissionProfiles/strong-profile', {
    nazwa: 'Silny profil',
    uprawnienia: {
      can_manage_employees: true,
      can_manage_roles: true
    }
  }]])
  const db = context().firestore()
  const legacyRef = doc(db, 'users/restaurant-a/employees/legacy-target')
  const preparedRef = doc(db, 'users/restaurant-a/employees/prepared-target')
  const projectionRef = doc(
    db,
    'users/restaurant-a/scheduleEmployees/prepared-target'
  )

  await assertSucceeds(setDoc(legacyRef, employeeData({
    id: 'legacy-target'
  })))
  await assertDeniedWithoutExpressionLimit(setDoc(
    doc(db, 'users/restaurant-a/employees/escalation-target'),
    employeeData({
      id: 'escalation-target',
      permissionProfileId: 'strong-profile'
    })
  ), 'nadanie silniejszego profilu')

  const updatedAt = now()
  const createBatch = writeBatch(db)
  createBatch.set(preparedRef, employeeData({
    id: 'prepared-target',
    prepared: true,
    updatedAt
  }))
  createBatch.set(projectionRef, projectionData({
    id: 'prepared-target',
    updatedAt
  }))
  await assertSucceeds(createBatch.commit())

  await assertDeniedWithoutExpressionLimit(
    updateDoc(preparedRef, { imie: 'Niespójne' }),
    'niespójna aktualizacja przygotowanego pracownika'
  )
  await assertDeniedWithoutExpressionLimit(
    deleteDoc(preparedRef),
    'jednostronne usunięcie przygotowanego pracownika'
  )
})
