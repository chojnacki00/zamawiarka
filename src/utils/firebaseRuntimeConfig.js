import { shouldUseFirebaseEmulators } from './firebaseEmulatorMode.js'
import {
  DEVELOPMENT_FIREBASE_PROJECT_ID,
  LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
  MAIN_FIREBASE_PROJECT_ID,
  PROTECTED_FIREBASE_PROJECT_IDS,
  isProtectedFirebaseProject
} from './firebaseProjectPolicy.js'

// Nazwy zachowane dla zgodności istniejących modułów. Tryb "test" oznacza
// od teraz wyłącznie odseparowany projekt rozwojowy.
export const PRODUCTION_FIREBASE_PROJECT_ID = LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
export const TEST_FIREBASE_PROJECT_ID = DEVELOPMENT_FIREBASE_PROJECT_ID
export {
  DEVELOPMENT_FIREBASE_PROJECT_ID,
  LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
  MAIN_FIREBASE_PROJECT_ID,
  PROTECTED_FIREBASE_PROJECT_IDS
}

const TEST_MODE = 'test'
const MAIN_MODE = 'main'
const TEST_FLAG = 'VITE_USE_FIREBASE_TEST_PROJECT'
const TEST_HOSTING_BUILD_FLAG = 'VITE_ALLOW_FIREBASE_TEST_HOSTING_BUILD'
const MAIN_FLAG = 'VITE_USE_FIREBASE_MAIN_PROJECT'
const MAIN_HOSTING_BUILD_FLAG = 'VITE_ALLOW_FIREBASE_MAIN_HOSTING_BUILD'
const REQUIRED_FIREBASE_CONFIG = Object.freeze({
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID'
})

export const REQUIRED_TEST_FIREBASE_ENV_VARIABLES = Object.freeze([
  TEST_FLAG,
  'VITE_PUBLIC_APP_URL',
  ...Object.values(REQUIRED_FIREBASE_CONFIG)
])

export const REQUIRED_MAIN_FIREBASE_ENV_VARIABLES = Object.freeze([
  MAIN_FLAG,
  ...Object.values(REQUIRED_FIREBASE_CONFIG)
])

const normalize = value => String(value || '').trim()

const buildFirebaseConfig = (environment, label) => {
  const config = Object.fromEntries(
    Object.entries(REQUIRED_FIREBASE_CONFIG).map(([key, variable]) => [
      key,
      normalize(environment[variable])
    ])
  )
  const missingVariables = Object.entries(REQUIRED_FIREBASE_CONFIG)
    .filter(([key]) => !config[key])
    .map(([, variable]) => variable)
  if (missingVariables.length) {
    throw new Error(`Brak konfiguracji ${label}: ${missingVariables.join(', ')}.`)
  }
  const measurementId = normalize(environment.VITE_FIREBASE_MEASUREMENT_ID)
  if (measurementId) config.measurementId = measurementId
  return config
}

export const buildFirebaseTestConfig = (environment = {}) => {
  const config = buildFirebaseConfig(environment, 'projektu rozwojowego')
  if (isProtectedFirebaseProject(config.projectId)) {
    throw new Error('Tryb rozwojowy nie może korzystać z chronionego projektu.')
  }
  if (config.projectId !== TEST_FIREBASE_PROJECT_ID) {
    throw new Error(
      `Tryb rozwojowy wymaga projectId ${TEST_FIREBASE_PROJECT_ID}.`
    )
  }
  return config
}

export const buildFirebaseMainConfig = (environment = {}) => {
  const config = buildFirebaseConfig(environment, 'aplikacji głównej')
  if (config.projectId !== MAIN_FIREBASE_PROJECT_ID) {
    throw new Error(
      `Build aplikacji głównej wymaga projectId ${MAIN_FIREBASE_PROJECT_ID}.`
    )
  }
  return config
}

export const resolveFirebaseRuntimeConfig = ({
  environment = {},
  productionConfig,
  emulatorConfig
} = {}) => {
  const emulatorRequested = environment.VITE_USE_FIREBASE_EMULATORS === 'true'
  const testProjectRequested = environment[TEST_FLAG] === 'true'
  const mainProjectRequested = environment[MAIN_FLAG] === 'true'
  const useFirebaseEmulators = shouldUseFirebaseEmulators(environment)

  if (
    Number(emulatorRequested) +
    Number(testProjectRequested) +
    Number(mainProjectRequested) > 1
  ) {
    throw new Error(
      'Nie można jednocześnie korzystać z Emulatorów i prawdziwych projektów Firebase.'
    )
  }

  if (testProjectRequested) {
    const isExplicitTestHostingBuild =
      environment.PROD === true &&
      environment.MODE === TEST_MODE &&
      environment[TEST_HOSTING_BUILD_FLAG] === 'true'
    if (
      environment.MODE !== TEST_MODE ||
      (environment.DEV !== true && !isExplicitTestHostingBuild)
    ) {
      throw new Error(
        'Projekt rozwojowy jest dostępny wyłącznie przez lokalny tryb dev:test albo jawny build rozwojowego Hostingu.'
      )
    }
    return {
      firebaseConfig: buildFirebaseTestConfig(environment),
      useFirebaseEmulators: false,
      useFirebaseTestProject: true,
      useFirebaseMainProject: false
    }
  }

  if (mainProjectRequested) {
    const isExplicitMainHostingBuild =
      environment.PROD === true &&
      environment.MODE === MAIN_MODE &&
      environment[MAIN_HOSTING_BUILD_FLAG] === 'true'
    if (!isExplicitMainHostingBuild) {
      throw new Error(
        'Projekt aplikacji głównej jest dostępny wyłącznie przez jawny build głównego Hostingu.'
      )
    }
    return {
      firebaseConfig: buildFirebaseMainConfig(environment),
      useFirebaseEmulators: false,
      useFirebaseTestProject: false,
      useFirebaseMainProject: true
    }
  }

  if (environment.MODE === TEST_MODE) {
    throw new Error(`Tryb dev:test wymaga flagi ${TEST_FLAG}=true.`)
  }
  if (environment.MODE === MAIN_MODE) {
    throw new Error(`Tryb main wymaga flagi ${MAIN_FLAG}=true.`)
  }

  if (useFirebaseEmulators) {
    return {
      firebaseConfig: {
        apiKey: 'demo-api-key',
        authDomain: `${emulatorConfig.projectId}.firebaseapp.com`,
        projectId: emulatorConfig.projectId,
        storageBucket: `${emulatorConfig.projectId}.appspot.com`,
        messagingSenderId: '000000000000',
        appId: '1:000000000000:web:demo'
      },
      useFirebaseEmulators: true,
      useFirebaseTestProject: false,
      useFirebaseMainProject: false
    }
  }

  if (productionConfig?.projectId !== PRODUCTION_FIREBASE_PROJECT_ID) {
    throw new Error('Nieprawidłowa konfiguracja starej produkcji.')
  }

  return {
    firebaseConfig: productionConfig,
    useFirebaseEmulators: false,
    useFirebaseTestProject: false,
    useFirebaseMainProject: false
  }
}
