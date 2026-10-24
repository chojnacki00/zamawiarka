const ACTIVE_OPERATION_STATUSES = new Set([
  'running',
  'snapshotting',
  'snapshot_complete',
  'applying',
  'verifying',
  'rolling_back',
  'verifying_rollback'
])

const RECOVERY_REQUIRED_STATUSES = new Set([
  'failed',
  'rollback_failed'
])

export const classifyBackupOperationStatus = status => {
  const normalizedStatus = String(status || '').trim()
  if (normalizedStatus === 'completed') return 'completed'
  if (normalizedStatus === 'rolled_back') return 'rolled-back'
  if (normalizedStatus === 'previewed') return 'not-started'
  if (RECOVERY_REQUIRED_STATUSES.has(normalizedStatus)) return 'recovery-required'
  if (ACTIVE_OPERATION_STATUSES.has(normalizedStatus)) return 'in-progress'
  return 'unknown'
}

export const classifyBackupOperation = operation => {
  const statusKind = classifyBackupOperationStatus(operation?.status)
  if (['completed', 'rolled-back', 'not-started'].includes(statusKind)) {
    return statusKind
  }
  if (operation?.recoveryAvailable === true) return 'recovery-required'
  if (operation?.recoveryAvailable === false) return 'in-progress'
  return statusKind
}

export const isBackupAuthorizationFresh = (
  expiresAt,
  now = Date.now()
) => Number.isFinite(Number(expiresAt)) && Number(expiresAt) > Number(now)
