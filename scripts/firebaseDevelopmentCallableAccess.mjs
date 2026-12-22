import { assertDevelopmentFirebaseProject } from '../src/utils/firebaseProjectPolicy.js'

export const DEVELOPMENT_FUNCTIONS_REGION = 'europe-west1'
export const DEVELOPMENT_CALLABLE_PREFLIGHT_ORIGIN =
  'https://callable-access-check.invalid'

export const DEVELOPMENT_FIREBASE_MANAGED_CALLABLES = Object.freeze([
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
  'createWorkTimeTerminalQrCode'
])

export const DEVELOPMENT_PILOT_CALLABLES = Object.freeze([
  'getRestaurantBackupOperation'
])

export const DEVELOPMENT_ALL_CALLABLES = Object.freeze([
  ...DEVELOPMENT_FIREBASE_MANAGED_CALLABLES,
  ...DEVELOPMENT_PILOT_CALLABLES
])

const targetProject = projectId => assertDevelopmentFirebaseProject(projectId, {
  operation: 'Kontrola dostępu do callable w Firebase Development'
})

export const buildFunctionDescribeArguments = ({ projectId, functionName }) => [
  'functions', 'describe', functionName,
  '--gen2',
  '--region', DEVELOPMENT_FUNCTIONS_REGION,
  '--project', targetProject(projectId),
  '--format=json'
]

export const resolveCallableService = ({ description, functionName }) => {
  if (description?.state !== 'ACTIVE') {
    throw new Error(
      `${functionName}: funkcja nie ma stanu ACTIVE ` +
      `(${description?.state || 'UNKNOWN'}).`
    )
  }
  const servicePath = String(description?.serviceConfig?.service || '').trim()
  const serviceName = servicePath.split('/').filter(Boolean).at(-1) || ''
  if (!serviceName) {
    throw new Error(`${functionName}: brak powiązanej usługi Cloud Run.`)
  }
  return { serviceName, servicePath }
}

export const buildAddPublicInvokerArguments = ({
  projectId,
  serviceName
}) => [
  'run', 'services', 'add-iam-policy-binding', serviceName,
  '--region', DEVELOPMENT_FUNCTIONS_REGION,
  '--project', targetProject(projectId),
  '--member=allUsers',
  '--role=roles/run.invoker',
  '--quiet'
]

export const buildGetRunIamPolicyArguments = ({ projectId, serviceName }) => [
  'run', 'services', 'get-iam-policy', serviceName,
  '--region', DEVELOPMENT_FUNCTIONS_REGION,
  '--project', targetProject(projectId),
  '--format=json'
]

export const assertPublicRunInvoker = ({ policy, functionName }) => {
  const bindings = Array.isArray(policy?.bindings) ? policy.bindings : []
  const publicInvoker = bindings.some(binding => (
    binding?.role === 'roles/run.invoker' &&
    Array.isArray(binding?.members) &&
    binding.members.includes('allUsers')
  ))
  if (!publicInvoker) {
    throw new Error(
      `${functionName}: brak allUsers w roles/run.invoker usługi Cloud Run.`
    )
  }
  return true
}

export const buildCallableClientUrl = ({ projectId, functionName }) => (
  `https://${DEVELOPMENT_FUNCTIONS_REGION}-${targetProject(projectId)}` +
  `.cloudfunctions.net/${functionName}`
)

const headerValue = (headers, name) => {
  if (typeof headers?.get === 'function') return headers.get(name)
  const normalizedName = name.toLowerCase()
  return Object.entries(headers || {}).find(([key]) => (
    key.toLowerCase() === normalizedName
  ))?.[1] || null
}

export const assertCallablePreflight = ({
  functionName,
  status,
  headers,
  origin = DEVELOPMENT_CALLABLE_PREFLIGHT_ORIGIN
}) => {
  if (status < 200 || status >= 300) {
    throw new Error(
      `${functionName}: preflight callable zwrócił HTTP ${status}.`
    )
  }
  const allowOrigin = String(
    headerValue(headers, 'access-control-allow-origin') || ''
  ).trim()
  if (allowOrigin !== '*' && allowOrigin !== origin) {
    throw new Error(
      `${functionName}: preflight nie zwrócił prawidłowego nagłówka CORS.`
    )
  }
  return true
}
