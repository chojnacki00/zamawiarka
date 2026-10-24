import assert from 'node:assert/strict'
import test from 'node:test'

import {
  classifyBackupOperation,
  classifyBackupOperationStatus,
  isBackupAuthorizationFresh
} from '../src/utils/backupOperationState.js'

test('normalne etapy przywracania nie są oznaczane jako wymagające odzyskania', () => {
  for (const status of [
    'running',
    'snapshotting',
    'snapshot_complete',
    'applying',
    'verifying',
    'rolling_back',
    'verifying_rollback'
  ]) {
    assert.equal(classifyBackupOperationStatus(status), 'in-progress', status)
  }

  assert.equal(classifyBackupOperationStatus('completed'), 'completed')
  assert.equal(classifyBackupOperationStatus('rolled_back'), 'rolled-back')
  assert.equal(classifyBackupOperationStatus('previewed'), 'not-started')
})

test('wyłącznie potwierdzone stany awarii wymagają odzyskania', () => {
  assert.equal(classifyBackupOperationStatus('failed'), 'recovery-required')
  assert.equal(classifyBackupOperationStatus('rollback_failed'), 'recovery-required')
  assert.equal(classifyBackupOperationStatus('unexpected-status'), 'unknown')
  assert.equal(classifyBackupOperationStatus(''), 'unknown')
})

test('decyzja backendu odróżnia aktywną i porzuconą operację o tym samym statusie', () => {
  assert.equal(classifyBackupOperation({
    status: 'applying',
    recoveryAvailable: false,
    recoveryState: 'restore-in-progress'
  }), 'in-progress')
  assert.equal(classifyBackupOperation({
    status: 'applying',
    recoveryAvailable: true,
    recoveryState: 'abandoned-restore'
  }), 'recovery-required')
  assert.equal(classifyBackupOperation({
    status: 'rolling_back',
    recoveryAvailable: false,
    recoveryState: 'recovery-in-progress'
  }), 'in-progress')
  assert.equal(classifyBackupOperation({
    status: 'rolling_back',
    recoveryAvailable: true,
    recoveryState: 'abandoned-recovery'
  }), 'recovery-required')
})

test('potwierdzenie tożsamości jest używane tylko do rzeczywistego czasu wygaśnięcia', () => {
  const now = 1_000_000

  assert.equal(isBackupAuthorizationFresh(now + 1, now), true)
  assert.equal(isBackupAuthorizationFresh(now, now), false)
  assert.equal(isBackupAuthorizationFresh(now - 1, now), false)
  assert.equal(isBackupAuthorizationFresh(0, now), false)
  assert.equal(isBackupAuthorizationFresh(undefined, now), false)
})
