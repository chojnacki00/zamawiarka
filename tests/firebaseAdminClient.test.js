import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  initializeFirebaseAdminFirestore,
  loadFirebaseAdminSdk
} from '../scripts/firebaseAdminClient.mjs'

test('lokalny skrypt ładuje modularny firebase-admin i inicjalizuje Firestore', async () => {
  const sdk = loadFirebaseAdminSdk()
  assert.equal(typeof sdk.initializeApp, 'function')
  assert.equal(typeof sdk.getFirestore, 'function')
  assert.equal(typeof sdk.FieldValue?.delete, 'function')
  assert.equal(typeof sdk.Timestamp?.now, 'function')

  const client = initializeFirebaseAdminFirestore({
    projectId: 'demo-gastromanager',
    appName: `schedule-employees-test-${Date.now()}`
  })
  try {
    assert.equal(client.app.options.projectId, 'demo-gastromanager')
    assert.equal(typeof client.db.collection, 'function')
    assert.equal(typeof client.Timestamp.now, 'function')
    assert.equal(typeof client.FieldValue.delete, 'function')
    assert.equal(
      client.db.collection('users').doc('restaurant-a').path,
      'users/restaurant-a'
    )
  } finally {
    await client.close()
  }
})

test('inicjalizacja wymaga jawnego identyfikatora projektu', () => {
  assert.throws(
    () => initializeFirebaseAdminFirestore({ projectId: '' }),
    /jawnego projectId/
  )
})
