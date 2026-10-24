import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatBackupRecordCount,
  getBackupChangeTotals
} from '../src/utils/backupPresentation.js'

test('liczba rekordów ma poprawną polską odmianę', () => {
  assert.equal(formatBackupRecordCount(0), '0 rekordów')
  assert.equal(formatBackupRecordCount(1), '1 rekord')
  assert.equal(formatBackupRecordCount(2), '2 rekordy')
  assert.equal(formatBackupRecordCount(4), '4 rekordy')
  assert.equal(formatBackupRecordCount(5), '5 rekordów')
  assert.equal(formatBackupRecordCount(12), '12 rekordów')
  assert.equal(formatBackupRecordCount(22), '22 rekordy')
  assert.equal(formatBackupRecordCount(24), '24 rekordy')
  assert.equal(formatBackupRecordCount(258), '258 rekordów')
})

test('podsumowanie zmian liczy wyłącznie automatycznie przywracane moduły', () => {
  assert.deepEqual(getBackupChangeTotals([
    {
      restorePolicy: 'automatic',
      added: ['one', 'two'],
      changed: ['three'],
      deleted: []
    },
    {
      restorePolicy: 'automatic',
      added: [],
      changed: ['four', 'five'],
      deleted: ['six']
    },
    {
      restorePolicy: 'manual',
      added: ['ignored'],
      changed: ['ignored'],
      deleted: ['ignored']
    }
  ]), { added: 2, changed: 3, deleted: 1 })
})
