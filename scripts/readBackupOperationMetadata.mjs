import process from 'node:process'
import {
  initializeFirebaseAdminFirestore
} from './firebaseAdminClient.mjs'

const parseArgs = argv => {
  const result = {}
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--project') result.projectId = argv[index += 1]
    else if (argument === '--restaurant') result.restaurantId = argv[index += 1]
    else throw new Error(`Nieznany argument: ${argument}`)
  }
  return result
}

const toSafeValue = value => {
  if (value?.toDate instanceof Function) return value.toDate().toISOString()
  return value ?? null
}

const selectFields = (data, fields) => Object.fromEntries(
  fields.map(field => [field, toSafeValue(data?.[field])])
)

const { projectId, restaurantId } = parseArgs(process.argv.slice(2))
if (!projectId || !restaurantId) {
  throw new Error('Wymagane są --project i --restaurant.')
}
if (projectId === 'gastromanager-ddcc9') {
  throw new Error('Projekt produkcyjny jest zablokowany dla tej diagnostyki.')
}

const client = initializeFirebaseAdminFirestore({
  projectId,
  appName: `backup-readonly-${Date.now()}`
})

try {
  const restaurantRef = client.db.collection('restaurants').doc(restaurantId)
  const lockSnapshot = await restaurantRef.collection('backupControl')
    .doc('restore').get()
  if (!lockSnapshot.exists) {
    console.log(JSON.stringify({ lockExists: false }, null, 2))
    process.exitCode = 2
  } else {
    const lock = lockSnapshot.data() || {}
    const operationId = String(lock.operationId || '').trim()
    const operationRef = restaurantRef.collection('backupOperations')
      .doc(operationId)
    const [operationSnapshot, beforeCountSnapshot] = await Promise.all([
      operationRef.get(),
      operationRef.collection('beforeDocuments').count().get()
    ])
    const operation = operationSnapshot.data() || {}
    console.log(JSON.stringify({
      lockExists: true,
      operationExists: operationSnapshot.exists,
      operationId,
      lock: selectFields(lock, [
        'status',
        'phase',
        'expiresAt',
        'recoveryLeaseUntil',
        'employeeAccessResetInProgress',
        'employeeAccessResetStarted',
        'createdAt',
        'updatedAt'
      ]),
      operation: selectFields(operation, [
        'status',
        'currentModule',
        'completedBatches',
        'completedWrites',
        'snapshotCursor',
        'snapshotProgress',
        'snapshotCount',
        'rollbackCursor',
        'rollbackProgress',
        'rollbackCount',
        'rollbackVerifyCursor',
        'rollbackVerified',
        'failureCode',
        'failureMessage',
        'rollbackFailureCode',
        'rollbackFailureMessage',
        'employeeAccessResetRequired',
        'employeeAccessResetInProgress',
        'employeeAccessResetStarted',
        'employeeAccessResetStatus',
        'employeeAccessResetPreparationProgress',
        'employeeAccessResetProgress',
        'createdAt',
        'updatedAt'
      ]),
      beforeDocumentsCount:
        beforeCountSnapshot.data().count
    }, null, 2))
  }
} finally {
  await client.close()
}
