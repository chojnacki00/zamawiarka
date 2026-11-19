import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'
import {
  buildFirebaseTestConfig,
  REQUIRED_TEST_FIREBASE_ENV_VARIABLES,
  TEST_FIREBASE_PROJECT_ID
} from '../src/utils/firebaseRuntimeConfig.js'

export const DEVELOPMENT_PUBLIC_APP_URL =
  'https://project-479adea6-3e19-4075-af7.web.app'
export const MAIN_PUBLIC_APP_HOSTNAME = 'gastromanager-app.web.app'

const normalize = value => String(value || '').trim().replace(/\/+$/, '')

export const assertDevelopmentPublicAppUrl = value => {
  const normalized = normalize(value)
  if (!normalized) {
    throw new Error(
      'Brak VITE_PUBLIC_APP_URL dla projektu rozwojowego.'
    )
  }
  let parsed
  try {
    parsed = new URL(normalized)
  } catch {
    throw new Error('VITE_PUBLIC_APP_URL nie jest prawidłowym adresem HTTPS.')
  }
  if (parsed.hostname === MAIN_PUBLIC_APP_HOSTNAME) {
    throw new Error(
      'Build development nie może używać domeny aplikacji głównej ' +
      `${MAIN_PUBLIC_APP_HOSTNAME}.`
    )
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.origin !== DEVELOPMENT_PUBLIC_APP_URL ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(
      `Build development wymaga VITE_PUBLIC_APP_URL=${DEVELOPMENT_PUBLIC_APP_URL}.`
    )
  }
  return DEVELOPMENT_PUBLIC_APP_URL
}

export const resolveDevelopmentPublicAppUrl = ({
  environment = {},
  processEnvironment = process.env
} = {}) => assertDevelopmentPublicAppUrl(
  normalize(processEnvironment.VITE_PUBLIC_APP_URL) ||
  normalize(environment.VITE_PUBLIC_APP_URL)
)

export const loadAndValidateFirebaseTestConfig = async ({
  cwd = process.cwd()
} = {}) => {
  const envPath = resolve(cwd, '.env.test.local')
  let localEnvironmentSource = ''
  try {
    localEnvironmentSource = await readFile(envPath, 'utf8')
  } catch {
    throw new Error(
      'Brak lokalnego pliku .env.test.local z konfiguracją projektu testowego.'
    )
  }

  const localVariableNames = new Set(
    localEnvironmentSource
      .split(/\r?\n/)
      .map(line => line.match(/^\s*([A-Z0-9_]+)\s*=/)?.[1])
      .filter(Boolean)
  )
  const missingLocalVariables = REQUIRED_TEST_FIREBASE_ENV_VARIABLES
    .filter(variable => !localVariableNames.has(variable))
  if (missingLocalVariables.length) {
    throw new Error(
      'Plik .env.test.local nie zawiera wszystkich wymaganych zmiennych: ' +
      `${missingLocalVariables.join(', ')}.`
    )
  }

  const environment = loadEnv('test', cwd, '')
  if (environment.VITE_USE_FIREBASE_TEST_PROJECT !== 'true') {
    throw new Error(
      'Plik .env.test.local musi zawierać VITE_USE_FIREBASE_TEST_PROJECT=true.'
    )
  }

  const firebaseConfig = buildFirebaseTestConfig(environment)
  if (firebaseConfig.projectId !== TEST_FIREBASE_PROJECT_ID) {
    throw new Error('Nie potwierdzono właściwego projektu testowego.')
  }
  resolveDevelopmentPublicAppUrl({ environment })
  return firebaseConfig
}
