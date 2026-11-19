import {
  DEVELOPMENT_FIREBASE_PROJECT_ID,
  assertDevelopmentFirebaseProject
} from '../src/utils/firebaseProjectPolicy.js'

export const assertTestDeploymentTarget = projectId => (
  assertDevelopmentFirebaseProject(projectId, {
    operation: 'Wdrożenie rozwojowe'
  })
)

export const buildTestRulesDeployArguments = projectId => {
  const target = assertTestDeploymentTarget(projectId)
  const args = [
    'deploy',
    '--only',
    'firestore:rules',
    '--project',
    target,
    '--non-interactive'
  ]
  if (args.includes('hosting') || args.includes('functions')) {
    throw new Error('Niedozwolony zakres wdrożenia Firebase.')
  }
  return args
}

export const buildTestAccessCheckArguments = projectId => {
  const target = assertTestDeploymentTarget(projectId)
  return ['apps:list', 'WEB', '--project', target, '--json']
}

export { DEVELOPMENT_FIREBASE_PROJECT_ID }
