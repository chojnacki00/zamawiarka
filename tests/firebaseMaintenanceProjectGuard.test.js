import assert from 'node:assert/strict'
import test from 'node:test'
import { parseArguments as parseBackfillArguments } from '../scripts/backfillScheduleEmployees.mjs'
import {
  DEVELOPMENT_FIREBASE_PROJECT_ID,
  LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
  MAIN_FIREBASE_PROJECT_ID
} from '../src/utils/firebaseProjectPolicy.js'

test('backfill A2 działa wyłącznie dla projektu rozwojowego', () => {
  const options = parseBackfillArguments([
    '--project', DEVELOPMENT_FIREBASE_PROJECT_ID,
    '--restaurant', 'restaurant-a'
  ])
  assert.equal(options.projectId, DEVELOPMENT_FIREBASE_PROJECT_ID)
  assert.equal(options.apply, false)

  for (const projectId of [
    MAIN_FIREBASE_PROJECT_ID,
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
  ]) {
    assert.throws(() => parseBackfillArguments([
      '--project', projectId,
      '--restaurant', 'restaurant-a'
    ]), /chronionego projektu/)
  }
})
