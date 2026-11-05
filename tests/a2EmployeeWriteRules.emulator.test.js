import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  initializeTestEnvironment
} from '@firebase/rules-unit-testing'
import {
  doc,
  Timestamp,
  writeBatch
} from 'firebase/firestore'
import emulatorConfig from '../firebase-emulators.json' with { type: 'json' }

const AUTH_TIME = 1700000000
const now = () => Timestamp.now()

const seed = async (testEnv, documents) => {
  await testEnv.withSecurityRulesDisabled(async adminContext => {
    const db = adminContext.firestore()
    const batch = writeBatch(db)
    documents.forEach(([path, data]) => batch.set(doc(db, path), data))
    await batch.commit()
  })
}

const ownerContext = testEnv => testEnv.authenticatedContext('owner-auth', {
  email: 'owner@example.com',
  email_verified: true,
  auth_time: AUTH_TIME
})
const managerContext = testEnv => testEnv.authenticatedContext('manager-auth', {
  email: 'manager@example.com',
  email_verified: true,
  auth_time: AUTH_TIME
})

const seedOwner = testEnv => seed(testEnv, [
  ['restaurants/restaurant-a', {
    id: 'restaurant-a',
    name: 'Restauracja A',
    ownerAuthUid: 'owner-auth',
    status: 'active'
  }],
  ['restaurants/restaurant-a/members/owner-auth', {
    authUid: 'owner-auth',
    restaurantId: 'restaurant-a',
    employeeId: null,
    permissionProfileId: null,
    role: 'owner',
    status: 'active',
    createdAt: now(),
    acceptedAt: now()
  }]
])

const seedManager = testEnv => seed(testEnv, [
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
    nazwa: 'Manager zespołu',
    uprawnienia: { can_manage_employees: true }
  }],
  ['users/restaurant-a/permissionProfiles/allowed-profile', {
    nazwa: 'Profil podstawowy',
    uprawnienia: {}
  }],
  ['users/restaurant-a/permissionProfiles/strong-profile', {
    nazwa: 'Profil niedozwolony',
    uprawnienia: {
      can_manage_employees: true,
      can_manage_roles: true
    }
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

const buildEmployee = ({
  id,
  permissionProfileId = null,
  count = 16,
  updatedAt = now(),
  imie = 'Pracownik'
}) => ({
  id,
  imie,
  nazwisko: 'Graniczny',
  aktywny: true,
  archived: false,
  deletionPending: false,
  permissionProfileId,
  positionAssignments: Array.from({ length: count }, (_, index) => ({
    positionId: `position-${index}`,
    competencyStars: (index % 5) + 1,
    hourlyRateOverride: 100 + index
  })),
  schedulePositionIds: Array.from(
    { length: count },
    (_, index) => `position-${index}`
  ),
  scheduleCompetencyStars: Array.from(
    { length: count },
    (_, index) => (index % 5) + 1
  ),
  employeeGroupIds: Array.from(
    { length: count },
    (_, index) => `group-${index}`
  ),
  employmentProfileId: null,
  employmentPercentage: null,
  updatedAt
})

const buildProjection = employee => ({
  id: employee.id,
  employeeId: employee.id,
  imie: employee.imie,
  nazwisko: employee.nazwisko,
  aktywny: employee.aktywny,
  archived: employee.archived,
  deletionPending: employee.deletionPending,
  positionIds: employee.schedulePositionIds,
  competencyStars: employee.scheduleCompetencyStars,
  employeeGroupIds: employee.employeeGroupIds,
  employmentProfileId: employee.employmentProfileId,
  employmentPercentage: employee.employmentPercentage,
  schemaVersion: 1,
  updatedAt: employee.updatedAt
})

const commitEmployeePair = async ({ db, employee, update = false }) => {
  const batch = writeBatch(db)
  const employeeRef = doc(
    db,
    `users/restaurant-a/employees/${employee.id}`
  )
  const projectionRef = doc(
    db,
    `users/restaurant-a/scheduleEmployees/${employee.id}`
  )
  if (update) {
    batch.set(employeeRef, employee, { merge: false })
    batch.set(projectionRef, buildProjection(employee), { merge: false })
  } else {
    batch.set(employeeRef, employee)
    batch.set(projectionRef, buildProjection(employee))
  }
  await batch.commit()
}

const assertDeniedWithoutExpressionLimit = async (operation, label) => {
  try {
    await operation
    assert.fail(`${label}: operacja nie została odrzucona.`)
  } catch (error) {
    if (error?.code !== 'permission-denied') throw error
    assert.doesNotMatch(
      error.message || '',
      /maximum of 1000 expressions/i,
      `${label}: odmowa nie może wynikać z limitu wyrażeń.`
    )
  }
}

const verifyRulesVariant = async ruleFile => {
  const testEnv = await initializeTestEnvironment({
    projectId: emulatorConfig.projectId,
    firestore: {
      host: emulatorConfig.host,
      port: emulatorConfig.firestorePort,
      rules: await readFile(new URL(`../${ruleFile}`, import.meta.url), 'utf8')
    }
  })
  try {
    await testEnv.clearFirestore()
    await seedOwner(testEnv)
    const ownerDb = ownerContext(testEnv).firestore()
    const ownerEmployee = buildEmployee({ id: 'owner-created' })
    await commitEmployeePair({ db: ownerDb, employee: ownerEmployee })
    await commitEmployeePair({
      db: ownerDb,
      employee: {
        ...ownerEmployee,
        imie: 'Właściciel zmienił',
        updatedAt: Timestamp.fromMillis(ownerEmployee.updatedAt.toMillis() + 1)
      },
      update: true
    })

    await testEnv.clearFirestore()
    await seedManager(testEnv)
    const managerDb = managerContext(testEnv).firestore()
    const managerEmployee = buildEmployee({
      id: 'manager-created',
      permissionProfileId: 'allowed-profile'
    })
    await commitEmployeePair({ db: managerDb, employee: managerEmployee })
    await commitEmployeePair({
      db: managerDb,
      employee: {
        ...managerEmployee,
        imie: 'Manager zmienił',
        updatedAt: Timestamp.fromMillis(managerEmployee.updatedAt.toMillis() + 1)
      },
      update: true
    })

    await seed(testEnv, [[
      'restaurants/restaurant-a/members/target-auth',
      {
        authUid: 'target-auth',
        restaurantId: 'restaurant-a',
        employeeId: 'manager-created',
        permissionProfileId: 'allowed-profile',
        role: 'employee',
        status: 'active',
        invitationId: 'target-invitation',
        createdAt: now(),
        acceptedAt: now()
      }
    ]])

    const atomicEscalationTime = Timestamp.fromMillis(
      managerEmployee.updatedAt.toMillis() + 2
    )
    const atomicEscalationEmployee = {
      ...managerEmployee,
      permissionProfileId: 'strong-profile',
      updatedAt: atomicEscalationTime
    }
    const atomicEscalationBatch = writeBatch(managerDb)
    atomicEscalationBatch.set(
      doc(managerDb, 'users/restaurant-a/employees/manager-created'),
      atomicEscalationEmployee,
      { merge: false }
    )
    atomicEscalationBatch.set(
      doc(managerDb, 'users/restaurant-a/scheduleEmployees/manager-created'),
      buildProjection(atomicEscalationEmployee),
      { merge: false }
    )
    atomicEscalationBatch.update(
      doc(managerDb, 'restaurants/restaurant-a/members/target-auth'),
      { permissionProfileId: 'strong-profile' }
    )
    await assertDeniedWithoutExpressionLimit(
      atomicEscalationBatch.commit(),
      `${ruleFile}: atomowa eskalacja pracownika i członkostwa przy limicie 16+16`
    )

    const escalationEmployee = buildEmployee({
      id: 'escalation-target',
      permissionProfileId: 'strong-profile'
    })
    await assertDeniedWithoutExpressionLimit(
      commitEmployeePair({ db: managerDb, employee: escalationEmployee }),
      `${ruleFile}: eskalacja A1`
    )

    const mismatchTime = Timestamp.fromMillis(
      managerEmployee.updatedAt.toMillis() + 2
    )
    const mismatchBatch = writeBatch(managerDb)
    mismatchBatch.set(
      doc(managerDb, 'users/restaurant-a/employees/manager-created'),
      {
        ...managerEmployee,
        imie: 'Niezgodny pracownik',
        updatedAt: mismatchTime
      },
      { merge: false }
    )
    mismatchBatch.set(
      doc(managerDb, 'users/restaurant-a/scheduleEmployees/manager-created'),
      {
        ...buildProjection(managerEmployee),
        imie: 'Inna projekcja',
        updatedAt: mismatchTime
      },
      { merge: false }
    )
    await assertDeniedWithoutExpressionLimit(
      mismatchBatch.commit(),
      `${ruleFile}: niespójna projekcja`
    )

    const invalidTypeTime = Timestamp.fromMillis(
      managerEmployee.updatedAt.toMillis() + 3
    )
    const invalidTypeEmployee = {
      ...managerEmployee,
      schedulePositionIds: [123],
      scheduleCompetencyStars: [3],
      employeeGroupIds: ['group-1'],
      updatedAt: invalidTypeTime
    }
    const invalidTypeBatch = writeBatch(managerDb)
    invalidTypeBatch.set(
      doc(managerDb, 'users/restaurant-a/employees/manager-created'),
      invalidTypeEmployee,
      { merge: false }
    )
    invalidTypeBatch.set(
      doc(managerDb, 'users/restaurant-a/scheduleEmployees/manager-created'),
      {
        ...buildProjection(invalidTypeEmployee),
        positionIds: [123]
      },
      { merge: false }
    )
    await assertDeniedWithoutExpressionLimit(
      invalidTypeBatch.commit(),
      `${ruleFile}: identyfikator stanowiska niebędący tekstem`
    )

    const tooManyAssignments = buildEmployee({
      id: 'too-many-assignments',
      permissionProfileId: 'allowed-profile',
      count: 17
    })
    await assertDeniedWithoutExpressionLimit(
      commitEmployeePair({ db: managerDb, employee: tooManyAssignments }),
      `${ruleFile}: więcej niż 16 stanowisk i grup`
    )
  } finally {
    await testEnv.cleanup()
  }
}

test('końcowe reguły obsługują legalne 16 stanowisk i 16 grup', async () => {
  await verifyRulesVariant('firestore.rules')
})

test('przejściowe reguły obsługują legalne 16 stanowisk i 16 grup', async () => {
  await verifyRulesVariant('firestore.a2-transition.rules')
})
