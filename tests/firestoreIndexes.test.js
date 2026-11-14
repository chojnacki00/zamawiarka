import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

const indexes = JSON.parse(await readFile('firestore.indexes.json', 'utf8'))

const hasCollectionGroupEqualityIndex = (collectionGroup, fieldPath) => {
  const fieldOverride = (indexes.fieldOverrides || []).find(item => (
    item.collectionGroup === collectionGroup && item.fieldPath === fieldPath
  ))
  return (fieldOverride?.indexes || []).some(index => (
    index.queryScope === 'COLLECTION_GROUP' && index.order === 'ASCENDING'
  ))
}

test('zapytania resetu dostępu mają indeksy grup kolekcji po restaurantId', () => {
  assert.equal(
    hasCollectionGroupEqualityIndex('deviceSessions', 'restaurantId'),
    true
  )
  assert.equal(
    hasCollectionGroupEqualityIndex(
      'notificationSubscriptions',
      'restaurantId'
    ),
    true
  )
})
