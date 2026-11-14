import { createRequire } from 'node:module'

const requireFromFunctions = createRequire(
  new URL('../functions/package.json', import.meta.url)
)

export const loadFirebaseAdminSdk = () => {
  const { deleteApp, initializeApp } = requireFromFunctions('firebase-admin/app')
  const { FieldValue, getFirestore, Timestamp } = requireFromFunctions(
    'firebase-admin/firestore'
  )

  return {
    deleteApp,
    FieldValue,
    getFirestore,
    initializeApp,
    Timestamp
  }
}

export const initializeFirebaseAdminFirestore = ({
  projectId,
  appName = 'schedule-employees-backfill'
}) => {
  const normalizedProjectId = String(projectId || '').trim()
  if (!normalizedProjectId) {
    throw new Error('Inicjalizacja Firebase Admin wymaga jawnego projectId.')
  }

  const sdk = loadFirebaseAdminSdk()
  const app = sdk.initializeApp({ projectId: normalizedProjectId }, appName)
  const db = sdk.getFirestore(app)

  return {
    app,
    db,
    FieldValue: sdk.FieldValue,
    Timestamp: sdk.Timestamp,
    close: () => sdk.deleteApp(app)
  }
}
