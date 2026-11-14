import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))

const readFunctionEndpoints = () => {
  const probe = `
    process.env.GCLOUD_PROJECT = 'gasteomanager---test'
    const functions = require('./functions/index.js')
    const { functionFromEndpoint } = require('./node_modules/firebase-tools/lib/gcp/cloudfunctionsv2.js')
    const operation = functions.getRestaurantBackupOperation.__endpoint
    const deployedOperation = functionFromEndpoint({
      ...operation,
      serviceAccount: operation.serviceAccountEmail,
      platform: 'gcfv2',
      id: 'getRestaurantBackupOperation',
      project: 'gasteomanager---test',
      region: 'europe-west1',
      runtime: 'nodejs22',
      entryPoint: 'getRestaurantBackupOperation'
    })
    process.stdout.write(JSON.stringify({
      operation,
      activeOperation: functions.getActiveRestaurantBackupOperation.__endpoint,
      deployedServiceAccount: deployedOperation.serviceConfig.serviceAccountEmail,
      firebaseCliBuildServiceAccount:
        deployedOperation.buildConfig.serviceAccount || null
    }))
    process.exit(0)
  `
  return JSON.parse(execFileSync(process.execPath, ['-e', probe], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    timeout: 60_000
  }))
}

test('tylko pilotażowy odczyt operacji kopii deklaruje dedykowane konto runtime', () => {
  const endpoints = readFunctionEndpoints()

  assert.equal(
    endpoints.operation.serviceAccountEmail,
    'gm-backup-runtime@'
  )
  assert.deepEqual(endpoints.operation.callableTrigger, {})
  assert.equal(
    endpoints.deployedServiceAccount,
    'gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com'
  )
  assert.equal(endpoints.firebaseCliBuildServiceAccount, null)

  assert.equal(endpoints.activeOperation.serviceAccountEmail, null)
  assert.deepEqual(endpoints.activeOperation.callableTrigger, {})
})
