import { getApps, initializeApp } from 'firebase/app'
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  setPersistence,
  signInWithCustomToken,
  signOut
} from 'firebase/auth'
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions'
import {
  emulatorConfig,
  firebaseConfig,
  functions as primaryFunctions,
  useFirebaseEmulators
} from '../firebase.js'

const TIMEOUT = 30000
export const TERMINAL_PROTOCOL_VERSION = 1
const withTerminalProtocol = data => ({
  ...data,
  protocolVersion: TERMINAL_PROTOCOL_VERSION
})
const ownerCallable = name => httpsCallable(primaryFunctions, name, { timeout: TIMEOUT })
const ownerCalls = Object.freeze({
  list: ownerCallable('listWorkTimeQrTerminals'),
  create: ownerCallable('createWorkTimeQrTerminalActivation'),
  approve: ownerCallable('approveWorkTimeQrTerminalActivation'),
  rename: ownerCallable('renameWorkTimeQrTerminal'),
  revoke: ownerCallable('revokeWorkTimeQrTerminal'),
  delete: ownerCallable('deleteWorkTimeQrTerminal')
})
const call = async (callable, data) => (await callable(data)).data

export const listWorkTimeQrTerminals = restaurantId => call(
  ownerCalls.list,
  withTerminalProtocol({ restaurantId })
)
export const createWorkTimeQrTerminalActivation = data => call(
  ownerCalls.create,
  withTerminalProtocol(data)
)
export const approveWorkTimeQrTerminalActivation = data => call(
  ownerCalls.approve,
  withTerminalProtocol(data)
)
export const renameWorkTimeQrTerminal = data => call(
  ownerCalls.rename,
  withTerminalProtocol(data)
)
export const revokeWorkTimeQrTerminal = data => call(
  ownerCalls.revoke,
  withTerminalProtocol(data)
)
export const deleteWorkTimeQrTerminal = data => call(
  ownerCalls.delete,
  withTerminalProtocol(data)
)

const TERMINAL_APP_NAME = 'work-time-qr-terminal'
const INSTALLATION_SECRET_KEY = 'gm.workTimeTerminal.installationSecret.v1'
const ACTIVATION_STATE_KEY = 'gm.workTimeTerminal.activation.v1'

const terminalApp = getApps().find(app => app.name === TERMINAL_APP_NAME) ||
  initializeApp(firebaseConfig, TERMINAL_APP_NAME)
export const terminalAuth = getAuth(terminalApp)
export const terminalFunctions = getFunctions(terminalApp, 'europe-west1')
if (useFirebaseEmulators) {
  connectAuthEmulator(
    terminalAuth,
    `http://${emulatorConfig.host}:${emulatorConfig.authPort}`,
    { disableWarnings: true }
  )
  connectFunctionsEmulator(
    terminalFunctions,
    emulatorConfig.host,
    emulatorConfig.functionsPort
  )
}
export const terminalAuthReady = setPersistence(terminalAuth, browserLocalPersistence)

const terminalCallable = name => httpsCallable(terminalFunctions, name, { timeout: TIMEOUT })
const terminalCalls = Object.freeze({
  claim: terminalCallable('claimWorkTimeQrTerminalActivation'),
  status: terminalCallable('getWorkTimeQrTerminalActivationStatus'),
  context: terminalCallable('getWorkTimeQrTerminalContext'),
  qr: terminalCallable('createWorkTimeTerminalQrCode')
})

const randomSecret = () => {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export const getTerminalInstallationSecret = () => {
  let secret = localStorage.getItem(INSTALLATION_SECRET_KEY) || ''
  if (!/^[a-zA-Z0-9_-]{32,96}$/.test(secret)) {
    secret = randomSecret()
    localStorage.setItem(INSTALLATION_SECRET_KEY, secret)
  }
  return secret
}

export const getPendingTerminalActivation = () => {
  try { return JSON.parse(sessionStorage.getItem(ACTIVATION_STATE_KEY) || 'null') } catch { return null }
}
const setPendingTerminalActivation = value => {
  if (value) sessionStorage.setItem(ACTIVATION_STATE_KEY, JSON.stringify(value))
  else sessionStorage.removeItem(ACTIVATION_STATE_KEY)
}
export const clearPendingTerminalActivation = () => setPendingTerminalActivation(null)

export const claimTerminalActivation = async activationCode => {
  const result = await call(terminalCalls.claim, {
    activationCode,
    installationSecret: getTerminalInstallationSecret(),
    protocolVersion: TERMINAL_PROTOCOL_VERSION
  })
  setPendingTerminalActivation({
    activationId: result.activationId,
    expiresAtMillis: Number(result.expiresAtMillis) || null
  })
  return result
}

export const checkTerminalActivation = async activationId => {
  const result = await call(terminalCalls.status, {
    activationId,
    installationSecret: getTerminalInstallationSecret(),
    protocolVersion: TERMINAL_PROTOCOL_VERSION
  })
  if (result.status === 'approved' && result.customToken) {
    await terminalAuthReady
    await signInWithCustomToken(terminalAuth, result.customToken)
    setPendingTerminalActivation(null)
  } else if (result.status !== 'expired' && result.status !== 'revoked') {
    setPendingTerminalActivation({
      activationId,
      expiresAtMillis: Number(result.expiresAtMillis) || null
    })
  }
  return result
}

export const waitForTerminalAuth = async () => {
  await terminalAuthReady
  if (terminalAuth.currentUser) return terminalAuth.currentUser
  return new Promise(resolve => {
    const unsubscribe = onAuthStateChanged(terminalAuth, user => {
      unsubscribe()
      resolve(user)
    })
  })
}

const terminalData = data => ({
  ...data,
  installationSecret: getTerminalInstallationSecret(),
  protocolVersion: TERMINAL_PROTOCOL_VERSION
})
export const getTerminalContext = () => call(terminalCalls.context, terminalData({}))
export const createTerminalQrCode = () => call(terminalCalls.qr, terminalData({}))
export const clearTerminalSession = async () => {
  setPendingTerminalActivation(null)
  await signOut(terminalAuth)
}
