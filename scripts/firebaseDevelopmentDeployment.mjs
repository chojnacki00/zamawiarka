import { assertDevelopmentFirebaseProject } from '../src/utils/firebaseProjectPolicy.js'

export const DEVELOPMENT_FIREBASE_FUNCTIONS = Object.freeze([
  'getPlatformAdminContext',
  'listPlatformRestaurants',
  'createPlatformRestaurant',
  'resendRestaurantOwnerInvitation',
  'getRestaurantOwnerInvitation',
  'acceptRestaurantOwnerInvitation',
  'setPlatformRestaurantStatus',
  'createRestaurantBackup',
  'previewRestaurantBackup',
  'restoreRestaurantBackup',
  'recoverRestaurantBackup',
  'getActiveRestaurantBackupOperation',
  'cleanupCompletedBackupOperations',
  'saveEmployeeAvailability',
  'getOwnWorkTimeState',
  'getWorkTimeShortcutContext',
  'createWorkTimeQrCode',
  'listWorkTimeEmployees',
  'listOpenWorkTimeEntries',
  'startOwnWorkTime',
  'endOwnWorkTime',
  'listOwnWorkTimeHistory',
  'correctWorkTimeEntry',
  'addMissingWorkTimeEntry',
  'cancelWorkTimeEntry',
  'listWorkTimeQrTerminals',
  'createWorkTimeQrTerminalActivation',
  'claimWorkTimeQrTerminalActivation',
  'approveWorkTimeQrTerminalActivation',
  'getWorkTimeQrTerminalActivationStatus',
  'renameWorkTimeQrTerminal',
  'revokeWorkTimeQrTerminal',
  'deleteWorkTimeQrTerminal',
  'getWorkTimeQrTerminalContext',
  'createWorkTimeTerminalQrCode',
  'deliverNotificationEvent',
  'cleanupNotificationsAfterDeviceRemoval',
  'cleanupNotificationsAfterMembershipRemoval',
  'cleanupNotificationsAfterMembershipBlocked'
])

export const assertDevelopmentDeploymentTarget = projectId => (
  assertDevelopmentFirebaseProject(projectId, {
    operation: 'Wdrożenie Firebase Development'
  })
)

export const buildDevelopmentFunctionsListArguments = projectId => [
  'functions:list',
  '--project',
  assertDevelopmentDeploymentTarget(projectId),
  '--json'
]

export const assertDevelopmentFunctionsActive = (
  response,
  expectedFunctions = DEVELOPMENT_FIREBASE_FUNCTIONS
) => {
  const endpoints = Array.isArray(response)
    ? response
    : Array.isArray(response?.result)
      ? response.result
      : null
  if (!endpoints) {
    throw new Error('Nie udało się odczytać wyniku functions:list.')
  }
  const byId = new Map(endpoints.map(endpoint => [endpoint?.id, endpoint]))
  const missing = expectedFunctions.filter(name => !byId.has(name))
  const failed = expectedFunctions
    .map(name => byId.get(name))
    .filter(endpoint => endpoint && endpoint.state !== 'ACTIVE')
    .map(endpoint => `${endpoint.id}: ${endpoint.state || 'UNKNOWN'}`)
  if (missing.length || failed.length) {
    const details = [
      missing.length ? `brak: ${missing.join(', ')}` : '',
      failed.length ? `nieaktywne: ${failed.join(', ')}` : ''
    ].filter(Boolean).join('; ')
    throw new Error(`Wdrożenie Functions nie osiągnęło stanu ACTIVE (${details}).`)
  }
  return true
}

export const buildDevelopmentDeployArguments = ({ projectId, scope }) => {
  const target = assertDevelopmentDeploymentTarget(projectId)
  const only = scope === 'hosting'
    ? 'hosting'
    : scope === 'indexes'
      ? 'firestore:indexes'
      : scope === 'functions'
        ? DEVELOPMENT_FIREBASE_FUNCTIONS
            .map(name => `functions:${name}`)
            .join(',')
        : ''
  if (!only) {
    throw new Error('Dozwolone zakresy development: hosting, indexes, functions.')
  }
  return [
    'deploy', '--only', only,
    '--project', target,
    '--non-interactive'
  ]
}
