export const DEVELOPMENT_FIREBASE_PROJECT_ID =
  'project-479adea6-3e19-4075-af7'

export const MAIN_FIREBASE_PROJECT_ID = 'gasteomanager---test'
export const LEGACY_PRODUCTION_FIREBASE_PROJECT_ID = 'gastromanager-ddcc9'
export const FIREBASE_EMULATOR_PROJECT_ID = 'demo-gastromanager'

export const PROTECTED_FIREBASE_PROJECT_IDS = Object.freeze([
  MAIN_FIREBASE_PROJECT_ID,
  LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
])

const normalizeProjectId = value => String(value || '').trim()

export const isProtectedFirebaseProject = projectId => (
  PROTECTED_FIREBASE_PROJECT_IDS.includes(normalizeProjectId(projectId))
)

export const assertDevelopmentFirebaseProject = (projectId, {
  operation = 'Operacja rozwojowa'
} = {}) => {
  const normalizedProjectId = normalizeProjectId(projectId)
  if (isProtectedFirebaseProject(normalizedProjectId)) {
    throw new Error(
      `${operation} jest zabroniona dla chronionego projektu ${normalizedProjectId}.`
    )
  }
  if (normalizedProjectId !== DEVELOPMENT_FIREBASE_PROJECT_ID) {
    throw new Error(
      `${operation} jest dozwolona wyłącznie dla projektu rozwojowego ` +
      `${DEVELOPMENT_FIREBASE_PROJECT_ID}.`
    )
  }
  return normalizedProjectId
}
