import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildLegacyAccessCleanupSummary,
  parseLegacyAccessCleanupArguments,
  runLegacyAccessCleanup
} from '../scripts/cleanupLegacyEmployeeAccess.mjs'
import {
  DEVELOPMENT_FIREBASE_PROJECT_ID,
  LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
  MAIN_FIREBASE_PROJECT_ID
} from '../src/utils/firebaseProjectPolicy.js'

const snapshot = data => ({ data: () => data })

test('skrypt wymaga development i odrzuca oba projekty chronione', () => {
  assert.throws(
    () => parseLegacyAccessCleanupArguments([]),
    /--project oraz --restaurant/
  )
  for (const projectId of [
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
    MAIN_FIREBASE_PROJECT_ID
  ]) {
    assert.throws(
      () => parseLegacyAccessCleanupArguments([
        '--project', projectId,
        '--restaurant', 'restaurant-a'
      ]),
      /chronionego projektu/
    )
  }
  assert.throws(
    () => parseLegacyAccessCleanupArguments([
      '--project', DEVELOPMENT_FIREBASE_PROJECT_ID,
      '--restaurant', 'restaurant-a',
      '--apply'
    ]),
    /--confirm-project/
  )
})

test('podsumowanie zawiera wyłącznie liczby i nazwy typów zmian', () => {
  const summary = buildLegacyAccessCleanupSummary({
    employeeDocuments: [
      snapshot({ pin: 'sekret', pinHash: 'hash', imie: 'Dane' }),
      snapshot({ localPin: 'inny-sekret' }),
      snapshot({ aktywny: true })
    ],
    pairingCodeDocuments: [snapshot({ code: 'sekret' })],
    projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
    restaurantId: 'restaurant-a'
  })
  const serialized = JSON.stringify(summary)

  assert.equal(summary.employeesWithLegacyAccess, 2)
  assert.equal(summary.legacyFieldCounts.pin, 1)
  assert.equal(summary.legacyFieldCounts.pinHash, 1)
  assert.equal(summary.legacyFieldCounts.localPin, 1)
  assert.equal(summary.pairingCodeCount, 1)
  assert.doesNotMatch(serialized, /sekret|inny-sekret|Dane/)
})

test('dry-run nie tworzy żadnej partii zapisu', async () => {
  let batchCount = 0
  const employeeDocs = [snapshot({ pin: '1234' })]
  const pairingDocs = [snapshot({ companyUid: 'restaurant-a' })]
  const fakeDb = {
    collection: name => {
      if (name === 'users') {
        return {
          doc: () => ({
            collection: () => ({
              get: async () => ({ docs: employeeDocs })
            })
          })
        }
      }
      return {
        where: () => ({
          get: async () => ({ docs: pairingDocs })
        })
      }
    },
    batch: () => {
      batchCount += 1
      return { update() {}, delete() {}, commit: async () => {} }
    }
  }

  const result = await runLegacyAccessCleanup({
    options: {
      projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
      restaurantId: 'restaurant-a',
      apply: false,
      verify: false
    },
    adminClient: { db: fakeDb, FieldValue: { delete: () => null } }
  })

  assert.equal(result.plannedEmployeeUpdates, 1)
  assert.equal(result.plannedPairingCodeDeletes, 1)
  assert.equal(batchCount, 0)
})

test('apply usuwa wyłącznie stare pola dostępu i dokumenty kodów parowania', async () => {
  const commits = []
  const employeeRef = { path: 'users/restaurant-a/employees/employee-a' }
  const pairingRef = { path: 'pairing_codes/code-a' }
  const deleteMarker = Symbol('field-delete')
  const employeeDocs = [{
    ref: employeeRef,
    data: () => ({ pin: '1234', pinSalt: 'salt', imie: 'Bez zmian' })
  }]
  const pairingDocs = [{
    ref: pairingRef,
    data: () => ({ companyUid: 'restaurant-a', code: 'sekret' })
  }]
  const fakeDb = {
    collection: name => {
      if (name === 'users') {
        return {
          doc: () => ({
            collection: () => ({
              get: async () => ({ docs: employeeDocs })
            })
          })
        }
      }
      return {
        where: () => ({ get: async () => ({ docs: pairingDocs }) })
      }
    },
    batch: () => {
      const operations = []
      return {
        update: (ref, data) => operations.push({ type: 'update', ref, data }),
        delete: ref => operations.push({ type: 'delete', ref }),
        commit: async () => { commits.push(operations) }
      }
    }
  }

  const result = await runLegacyAccessCleanup({
    options: {
      projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
      restaurantId: 'restaurant-a',
      apply: true,
      verify: false
    },
    adminClient: {
      db: fakeDb,
      FieldValue: { delete: () => deleteMarker }
    }
  })

  assert.equal(result.appliedEmployeeUpdates, 1)
  assert.equal(result.appliedPairingCodeDeletes, 1)
  assert.equal(commits.length, 1)
  assert.deepEqual(commits[0], [
    {
      type: 'update',
      ref: employeeRef,
      data: { pin: deleteMarker, pinSalt: deleteMarker }
    },
    { type: 'delete', ref: pairingRef }
  ])
})

test('verify odrzuca stan, w którym pozostały stare dane dostępu', async () => {
  const fakeDb = {
    collection: name => {
      if (name === 'users') {
        return {
          doc: () => ({
            collection: () => ({
              get: async () => ({ docs: [snapshot({ pinHash: 'hash' })] })
            })
          })
        }
      }
      return {
        where: () => ({ get: async () => ({ docs: [] }) })
      }
    }
  }

  await assert.rejects(
    runLegacyAccessCleanup({
      options: {
        projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
        restaurantId: 'restaurant-a',
        apply: false,
        verify: true
      },
      adminClient: { db: fakeDb, FieldValue: { delete: () => null } }
    }),
    /pozostałości starego dostępu/
  )
})
