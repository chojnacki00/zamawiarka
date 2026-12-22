import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url))

const readFunctionEndpoints = projectId => {
  const probe = `
    process.env.GCLOUD_PROJECT = ${JSON.stringify(projectId)}
    const functions = require('./functions/index.js')
    const { functionFromEndpoint } = require('./node_modules/firebase-tools/lib/gcp/cloudfunctionsv2.js')
    const operation = functions.getRestaurantBackupOperation.__endpoint
    const deployedOperation = functionFromEndpoint({
      ...operation,
      serviceAccount: operation.serviceAccountEmail,
      platform: 'gcfv2',
      id: 'getRestaurantBackupOperation',
      project: ${JSON.stringify(projectId)},
      region: 'europe-west1',
      runtime: 'nodejs22',
      entryPoint: 'getRestaurantBackupOperation'
    })
    const terminalAuthFunctions = [
      'approveWorkTimeQrTerminalActivation',
      'getWorkTimeQrTerminalActivationStatus',
      'revokeWorkTimeQrTerminal',
      'deleteWorkTimeQrTerminal'
    ].map(id => ({ id, endpoint: functions[id].__endpoint }))
    process.stdout.write(JSON.stringify({
      operation,
      activeOperation: functions.getActiveRestaurantBackupOperation.__endpoint,
      terminalAuthFunctions: terminalAuthFunctions.map(({ id, endpoint }) => ({
        id,
        serviceAccountEmail: endpoint.serviceAccountEmail,
        deployedServiceAccount: functionFromEndpoint({
          ...endpoint,
          serviceAccount: endpoint.serviceAccountEmail,
          platform: 'gcfv2',
          id,
          project: ${JSON.stringify(projectId)},
          region: 'europe-west1',
          runtime: 'nodejs22',
          entryPoint: id
        }).serviceConfig.serviceAccountEmail
      })),
      standardTerminalFunctions: [
        'listWorkTimeQrTerminals',
        'createWorkTimeQrTerminalActivation',
        'claimWorkTimeQrTerminalActivation',
        'renameWorkTimeQrTerminal',
        'getWorkTimeQrTerminalContext',
        'createWorkTimeTerminalQrCode'
      ].map(id => ({
        id,
        serviceAccountEmail: functions[id].__endpoint.serviceAccountEmail
      })),
      firestoreTriggers: [
        functions.deliverNotificationEvent,
        functions.cleanupNotificationsAfterDeviceRemoval,
        functions.cleanupNotificationsAfterMembershipRemoval,
        functions.cleanupNotificationsAfterMembershipBlocked
      ].map(fn => ({
        runtimeRegion: fn.__endpoint.region,
        triggerRegion: fn.__endpoint.eventTrigger.region || null
      })),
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

test('pilotażowy odczyt operacji kopii zachowuje dedykowane konto runtime', () => {
  const endpoints = readFunctionEndpoints('gasteomanager---test')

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

test('tylko operacje Admin Auth terminali deklarują dedykowany runtime', () => {
  const projectId = 'project-479adea6-3e19-4075-af7'
  const endpoints = readFunctionEndpoints(projectId)

  assert.deepEqual(
    endpoints.terminalAuthFunctions.map(value => value.id),
    [
      'approveWorkTimeQrTerminalActivation',
      'getWorkTimeQrTerminalActivationStatus',
      'revokeWorkTimeQrTerminal',
      'deleteWorkTimeQrTerminal'
    ]
  )
  endpoints.terminalAuthFunctions.forEach(value => {
    assert.equal(value.serviceAccountEmail, 'gm-terminal-auth-runtime@')
    assert.equal(
      value.deployedServiceAccount,
      `gm-terminal-auth-runtime@${projectId}.iam.gserviceaccount.com`
    )
  })
  endpoints.standardTerminalFunctions.forEach(value => {
    assert.equal(value.serviceAccountEmail, null, value.id)
  })
})

test('konto runtime pilota jest rozwijane w obrębie projektu rozwojowego', () => {
  const projectId = 'project-479adea6-3e19-4075-af7'
  const endpoints = readFunctionEndpoints(projectId)
  assert.equal(
    endpoints.deployedServiceAccount,
    `gm-backup-runtime@${projectId}.iam.gserviceaccount.com`
  )
  assert.equal(endpoints.firebaseCliBuildServiceAccount, null)
})

test('Firestore triggery pozostawiają Eventarc w regionie bazy', () => {
  const endpoints = readFunctionEndpoints('project-479adea6-3e19-4075-af7')
  assert.equal(endpoints.firestoreTriggers.length, 4)
  endpoints.firestoreTriggers.forEach(trigger => {
    assert.deepEqual(trigger.runtimeRegion, ['europe-west1'])
    assert.equal(
      trigger.triggerRegion,
      null,
      'Firebase CLI ma ustalić triggerRegion z lokalizacji Firestore.'
    )
  })
})
