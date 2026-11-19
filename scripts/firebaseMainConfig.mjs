import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { loadEnv } from 'vite'
import {
  buildFirebaseMainConfig,
  MAIN_FIREBASE_PROJECT_ID,
  REQUIRED_MAIN_FIREBASE_ENV_VARIABLES
} from '../src/utils/firebaseRuntimeConfig.js'

export const loadAndValidateFirebaseMainConfig = async ({
  cwd = process.cwd()
} = {}) => {
  const envPath = resolve(cwd, '.env.main.local')
  let localEnvironmentSource = ''
  try {
    localEnvironmentSource = await readFile(envPath, 'utf8')
  } catch {
    throw new Error(
      'Brak lokalnego pliku .env.main.local z konfiguracją aplikacji głównej.'
    )
  }
  const localVariableNames = new Set(
    localEnvironmentSource
      .split(/\r?\n/)
      .map(line => line.match(/^\s*([A-Z0-9_]+)\s*=/)?.[1])
      .filter(Boolean)
  )
  const missingLocalVariables = REQUIRED_MAIN_FIREBASE_ENV_VARIABLES
    .filter(variable => !localVariableNames.has(variable))
  if (missingLocalVariables.length) {
    throw new Error(
      'Plik .env.main.local nie zawiera wszystkich wymaganych zmiennych: ' +
      `${missingLocalVariables.join(', ')}.`
    )
  }
  const environment = loadEnv('main', cwd, '')
  if (environment.VITE_USE_FIREBASE_MAIN_PROJECT !== 'true') {
    throw new Error(
      'Plik .env.main.local musi zawierać VITE_USE_FIREBASE_MAIN_PROJECT=true.'
    )
  }
  const firebaseConfig = buildFirebaseMainConfig(environment)
  if (firebaseConfig.projectId !== MAIN_FIREBASE_PROJECT_ID) {
    throw new Error('Nie potwierdzono projektu aplikacji głównej.')
  }
  return firebaseConfig
}
