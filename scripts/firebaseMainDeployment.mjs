import { MAIN_FIREBASE_PROJECT_ID } from '../src/utils/firebaseProjectPolicy.js'

export const assertMainHostingDeploymentTarget = projectId => {
  const normalizedProjectId = String(projectId || '').trim()
  if (normalizedProjectId !== MAIN_FIREBASE_PROJECT_ID) {
    throw new Error(
      `Publikacja aplikacji głównej wymaga jawnego projektu ${MAIN_FIREBASE_PROJECT_ID}.`
    )
  }
  return normalizedProjectId
}

export const buildMainHostingDeployArguments = projectId => [
  'deploy',
  '--config',
  'firebase.hosting.gastromanager-app.json',
  '--only',
  'hosting:gastromanager-app',
  '--project',
  assertMainHostingDeploymentTarget(projectId),
  '--non-interactive'
]
