import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  DEVELOPMENT_FIREBASE_PROJECT_ID,
  LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
  MAIN_FIREBASE_PROJECT_ID,
  PRODUCTION_FIREBASE_PROJECT_ID,
  resolveFirebaseRuntimeConfig,
  TEST_FIREBASE_PROJECT_ID
} from '../src/utils/firebaseRuntimeConfig.js'
import {
  assertDevelopmentFirebaseProject,
  isProtectedFirebaseProject
} from '../src/utils/firebaseProjectPolicy.js'
import {
  assertTestDeploymentTarget,
  buildTestAccessCheckArguments,
  buildTestRulesDeployArguments
} from '../scripts/firebaseTestDeployment.mjs'
import {
  assertMainHostingDeploymentTarget,
  buildMainHostingDeployArguments
} from '../scripts/firebaseMainDeployment.mjs'
import {
  DEVELOPMENT_FIREBASE_FUNCTIONS,
  assertDevelopmentFunctionsActive,
  buildDevelopmentDeployArguments,
  buildDevelopmentFunctionsListArguments
} from '../scripts/firebaseDevelopmentDeployment.mjs'
import {
  DEVELOPMENT_ALL_CALLABLES,
  DEVELOPMENT_FIREBASE_MANAGED_CALLABLES,
  DEVELOPMENT_PILOT_CALLABLES,
  assertCallablePreflight,
  assertPublicRunInvoker,
  buildAddPublicInvokerArguments,
  buildCallableClientUrl,
  buildFunctionDescribeArguments,
  buildGetRunIamPolicyArguments,
  resolveCallableService
} from '../scripts/firebaseDevelopmentCallableAccess.mjs'
import {
  DEVELOPMENT_PUBLIC_APP_URL,
  assertDevelopmentPublicAppUrl,
  resolveDevelopmentPublicAppUrl
} from '../scripts/firebaseTestConfig.mjs'

const productionConfig = {
  apiKey: 'production-key',
  projectId: PRODUCTION_FIREBASE_PROJECT_ID
}
const emulatorConfig = { projectId: 'demo-gastromanager' }
const validTestEnvironment = {
  DEV: true,
  PROD: false,
  MODE: 'test',
  VITE_USE_FIREBASE_TEST_PROJECT: 'true',
  VITE_FIREBASE_API_KEY: 'development-key',
  VITE_FIREBASE_AUTH_DOMAIN: `${TEST_FIREBASE_PROJECT_ID}.firebaseapp.com`,
  VITE_FIREBASE_PROJECT_ID: TEST_FIREBASE_PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: `${TEST_FIREBASE_PROJECT_ID}.appspot.com`,
  VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789',
  VITE_FIREBASE_APP_ID: '1:123456789:web:development'
}
const validMainEnvironment = {
  DEV: false,
  PROD: true,
  MODE: 'main',
  VITE_USE_FIREBASE_MAIN_PROJECT: 'true',
  VITE_ALLOW_FIREBASE_MAIN_HOSTING_BUILD: 'true',
  VITE_FIREBASE_API_KEY: 'main-key',
  VITE_FIREBASE_AUTH_DOMAIN: `${MAIN_FIREBASE_PROJECT_ID}.firebaseapp.com`,
  VITE_FIREBASE_PROJECT_ID: MAIN_FIREBASE_PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: `${MAIN_FIREBASE_PROJECT_ID}.appspot.com`,
  VITE_FIREBASE_MESSAGING_SENDER_ID: '987654321',
  VITE_FIREBASE_APP_ID: '1:987654321:web:main'
}

test('dev:test korzysta wyłącznie z nowego projektu rozwojowego', () => {
  const result = resolveFirebaseRuntimeConfig({
    environment: validTestEnvironment,
    productionConfig,
    emulatorConfig
  })
  assert.equal(result.firebaseConfig.projectId, DEVELOPMENT_FIREBASE_PROJECT_ID)
  assert.equal(result.useFirebaseTestProject, true)
  assert.equal(result.useFirebaseMainProject, false)
})

test('tryb rozwojowy odrzuca oba chronione projekty i obcy projekt', () => {
  for (const projectId of [
    MAIN_FIREBASE_PROJECT_ID,
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID,
    'inny-projekt'
  ]) {
    assert.throws(() => resolveFirebaseRuntimeConfig({
      environment: {
        ...validTestEnvironment,
        VITE_FIREBASE_PROJECT_ID: projectId
      },
      productionConfig,
      emulatorConfig
    }), /chronionego projektu|wymaga projectId/)
  }
})

test('jawny build aplikacji głównej działa tylko dla gasteomanager---test', () => {
  const result = resolveFirebaseRuntimeConfig({
    environment: validMainEnvironment,
    productionConfig,
    emulatorConfig
  })
  assert.equal(result.firebaseConfig.projectId, MAIN_FIREBASE_PROJECT_ID)
  assert.equal(result.useFirebaseMainProject, true)
  assert.equal(result.useFirebaseTestProject, false)

  assert.throws(() => resolveFirebaseRuntimeConfig({
    environment: {
      ...validMainEnvironment,
      VITE_FIREBASE_PROJECT_ID: DEVELOPMENT_FIREBASE_PROJECT_ID
    },
    productionConfig,
    emulatorConfig
  }), /wymaga projectId/)
  assert.throws(() => resolveFirebaseRuntimeConfig({
    environment: {
      ...validMainEnvironment,
      VITE_ALLOW_FIREBASE_MAIN_HOSTING_BUILD: 'false'
    },
    productionConfig,
    emulatorConfig
  }), /jawny build/)
})

test('produkcyjny build nie może niejawnie włączyć projektu rozwojowego', () => {
  assert.throws(() => resolveFirebaseRuntimeConfig({
    environment: {
      ...validTestEnvironment,
      DEV: false,
      PROD: true,
      MODE: 'production'
    },
    productionConfig,
    emulatorConfig
  }), /wyłącznie przez lokalny tryb dev:test/)

  const result = resolveFirebaseRuntimeConfig({
    environment: {
      DEV: false,
      PROD: true,
      MODE: 'production',
      VITE_FIREBASE_PROJECT_ID: TEST_FIREBASE_PROJECT_ID
    },
    productionConfig,
    emulatorConfig
  })
  assert.equal(result.firebaseConfig, productionConfig)
})

test('jawny build rozwojowego Hostingu odrzuca projekty chronione', () => {
  const result = resolveFirebaseRuntimeConfig({
    environment: {
      ...validTestEnvironment,
      DEV: false,
      PROD: true,
      VITE_ALLOW_FIREBASE_TEST_HOSTING_BUILD: 'true'
    },
    productionConfig,
    emulatorConfig
  })
  assert.equal(result.firebaseConfig.projectId, TEST_FIREBASE_PROJECT_ID)

  assert.throws(() => resolveFirebaseRuntimeConfig({
    environment: {
      ...validTestEnvironment,
      DEV: false,
      PROD: true,
      VITE_ALLOW_FIREBASE_TEST_HOSTING_BUILD: 'true',
      VITE_FIREBASE_PROJECT_ID: MAIN_FIREBASE_PROJECT_ID
    },
    productionConfig,
    emulatorConfig
  }), /chronionego/)
})

test('emulator pozostaje przy demo-gastromanager', () => {
  const result = resolveFirebaseRuntimeConfig({
    environment: {
      DEV: true,
      PROD: false,
      MODE: 'emulator',
      VITE_USE_FIREBASE_EMULATORS: 'true'
    },
    productionConfig,
    emulatorConfig
  })
  assert.equal(result.firebaseConfig.projectId, 'demo-gastromanager')
  assert.equal(result.useFirebaseEmulators, true)

  assert.throws(() => resolveFirebaseRuntimeConfig({
    environment: {
      ...validTestEnvironment,
      VITE_USE_FIREBASE_EMULATORS: 'true'
    },
    productionConfig,
    emulatorConfig
  }), /Nie można jednocześnie/)
})

test('centralna polityka rozpoznaje dwa chronione projekty', () => {
  assert.equal(isProtectedFirebaseProject(MAIN_FIREBASE_PROJECT_ID), true)
  assert.equal(
    isProtectedFirebaseProject(LEGACY_PRODUCTION_FIREBASE_PROJECT_ID),
    true
  )
  assert.equal(isProtectedFirebaseProject(DEVELOPMENT_FIREBASE_PROJECT_ID), false)
  assert.equal(
    assertDevelopmentFirebaseProject(DEVELOPMENT_FIREBASE_PROJECT_ID),
    DEVELOPMENT_FIREBASE_PROJECT_ID
  )
  for (const projectId of [
    MAIN_FIREBASE_PROJECT_ID,
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
  ]) {
    assert.throws(
      () => assertDevelopmentFirebaseProject(projectId),
      /chronionego projektu/
    )
  }
})

test('testowy deploy reguł dopuszcza wyłącznie projekt rozwojowy', () => {
  assert.equal(
    assertTestDeploymentTarget(DEVELOPMENT_FIREBASE_PROJECT_ID),
    DEVELOPMENT_FIREBASE_PROJECT_ID
  )
  for (const projectId of [
    MAIN_FIREBASE_PROJECT_ID,
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
  ]) {
    assert.throws(
      () => assertTestDeploymentTarget(projectId),
      /chronionego projektu/
    )
  }
  assert.deepEqual(buildTestRulesDeployArguments(DEVELOPMENT_FIREBASE_PROJECT_ID), [
    'deploy', '--only', 'firestore:rules', '--project',
    DEVELOPMENT_FIREBASE_PROJECT_ID, '--non-interactive'
  ])
  assert.deepEqual(buildTestAccessCheckArguments(DEVELOPMENT_FIREBASE_PROJECT_ID), [
    'apps:list', 'WEB', '--project', DEVELOPMENT_FIREBASE_PROJECT_ID, '--json'
  ])
})

test('pozostałe deploye development są jawne i nie obejmują funkcji pilota', () => {
  assert.deepEqual(buildDevelopmentDeployArguments({
    projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
    scope: 'hosting'
  }), [
    'deploy', '--only', 'hosting', '--project',
    DEVELOPMENT_FIREBASE_PROJECT_ID, '--non-interactive'
  ])
  assert.deepEqual(buildDevelopmentDeployArguments({
    projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
    scope: 'indexes'
  }), [
    'deploy', '--only', 'firestore:indexes', '--project',
    DEVELOPMENT_FIREBASE_PROJECT_ID, '--non-interactive'
  ])
  assert.equal(
    DEVELOPMENT_FIREBASE_FUNCTIONS.includes('getRestaurantBackupOperation'),
    false
  )
  const functionsArgs = buildDevelopmentDeployArguments({
    projectId: DEVELOPMENT_FIREBASE_PROJECT_ID,
    scope: 'functions'
  })
  assert.match(functionsArgs[2], /functions:createRestaurantBackup/)
  assert.doesNotMatch(functionsArgs[2], /getRestaurantBackupOperation/)
  for (const projectId of [
    MAIN_FIREBASE_PROJECT_ID,
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
  ]) {
    assert.throws(() => buildDevelopmentDeployArguments({
      projectId,
      scope: 'hosting'
    }), /chronionego projektu/)
  }
})

test('zbiorczy deploy Functions wykrywa brakującą i nieaktywną funkcję', () => {
  const active = DEVELOPMENT_FIREBASE_FUNCTIONS.map(id => ({
    id,
    state: 'ACTIVE'
  }))
  assert.equal(assertDevelopmentFunctionsActive({ result: active }), true)
  assert.deepEqual(
    buildDevelopmentFunctionsListArguments(DEVELOPMENT_FIREBASE_PROJECT_ID),
    [
      'functions:list', '--project', DEVELOPMENT_FIREBASE_PROJECT_ID, '--json'
    ]
  )
  assert.throws(
    () => assertDevelopmentFunctionsActive({
      result: active.map(endpoint => endpoint.id === 'getPlatformAdminContext'
        ? { ...endpoint, state: 'FAILED' }
        : endpoint)
    }),
    /getPlatformAdminContext: FAILED/
  )
  assert.throws(
    () => assertDevelopmentFunctionsActive({
      result: active.filter(endpoint => endpoint.id !== 'saveEmployeeAvailability')
    }),
    /brak: saveEmployeeAvailability/
  )
})

test('kontrola callable obejmuje wyłącznie funkcje HTTP używane przez klienta', async () => {
  const functionsModule = await import('../functions/index.js')
  const exportedFunctions = functionsModule.default || functionsModule
  const callableExports = Object.entries(exportedFunctions)
    .filter(([, handler]) => handler?.__endpoint?.callableTrigger)
    .map(([name]) => name)
    .sort()

  assert.deepEqual(
    [...DEVELOPMENT_ALL_CALLABLES].sort(),
    callableExports
  )
  assert.deepEqual(DEVELOPMENT_PILOT_CALLABLES, [
    'getRestaurantBackupOperation'
  ])
  for (const functionName of [
    'cleanupCompletedBackupOperations',
    'deliverNotificationEvent',
    'cleanupNotificationsAfterDeviceRemoval',
    'cleanupNotificationsAfterMembershipRemoval',
    'cleanupNotificationsAfterMembershipBlocked'
  ]) {
    assert.equal(DEVELOPMENT_ALL_CALLABLES.includes(functionName), false)
  }
  assert.equal(
    DEVELOPMENT_FIREBASE_MANAGED_CALLABLES.includes(
      'getRestaurantBackupOperation'
    ),
    false
  )
})

test('ACTIVE bez publicznego invokera lub CORS nie zalicza kontroli callable', () => {
  const projectId = DEVELOPMENT_FIREBASE_PROJECT_ID
  const functionName = 'listPlatformRestaurants'
  assert.deepEqual(buildFunctionDescribeArguments({ projectId, functionName }), [
    'functions', 'describe', functionName,
    '--gen2', '--region', 'europe-west1',
    '--project', projectId, '--format=json'
  ])
  assert.deepEqual(resolveCallableService({
    functionName,
    description: {
      state: 'ACTIVE',
      serviceConfig: {
        service: `projects/test/locations/europe-west1/services/${functionName.toLowerCase()}`
      }
    }
  }), {
    serviceName: functionName.toLowerCase(),
    servicePath: `projects/test/locations/europe-west1/services/${functionName.toLowerCase()}`
  })
  assert.throws(() => resolveCallableService({
    functionName,
    description: { state: 'FAILED', serviceConfig: {} }
  }), /nie ma stanu ACTIVE/)
  assert.throws(() => resolveCallableService({
    functionName,
    description: { state: 'ACTIVE', serviceConfig: {} }
  }), /brak powiązanej usługi Cloud Run/)

  const validPolicy = {
    bindings: [{ role: 'roles/run.invoker', members: ['allUsers'] }]
  }
  assert.equal(assertPublicRunInvoker({
    policy: validPolicy,
    functionName
  }), true)
  assert.throws(() => assertPublicRunInvoker({
    policy: { bindings: null },
    functionName
  }), /brak allUsers/)
  assert.throws(() => assertPublicRunInvoker({
    policy: {
      bindings: [{
        role: 'roles/run.invoker',
        members: ['serviceAccount:internal@example.invalid']
      }]
    },
    functionName
  }), /brak allUsers/)

  assert.equal(assertCallablePreflight({
    functionName,
    status: 204,
    headers: { 'access-control-allow-origin': '*' }
  }), true)
  assert.throws(() => assertCallablePreflight({
    functionName,
    status: 403,
    headers: {}
  }), /HTTP 403/)
  assert.throws(() => assertCallablePreflight({
    functionName,
    status: 204,
    headers: {}
  }), /nagłówka CORS/)

  assert.deepEqual(buildAddPublicInvokerArguments({
    projectId,
    serviceName: 'listplatformrestaurants'
  }), [
    'run', 'services', 'add-iam-policy-binding',
    'listplatformrestaurants', '--region', 'europe-west1',
    '--project', projectId, '--member=allUsers',
    '--role=roles/run.invoker', '--quiet'
  ])
  assert.deepEqual(buildGetRunIamPolicyArguments({
    projectId,
    serviceName: 'listplatformrestaurants'
  }), [
    'run', 'services', 'get-iam-policy',
    'listplatformrestaurants', '--region', 'europe-west1',
    '--project', projectId, '--format=json'
  ])
  assert.equal(
    buildCallableClientUrl({ projectId, functionName }),
    `https://europe-west1-${projectId}.cloudfunctions.net/${functionName}`
  )
})

test('polecenia callable odrzucają oba chronione projekty', () => {
  for (const projectId of [
    MAIN_FIREBASE_PROJECT_ID,
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
  ]) {
    assert.throws(() => buildFunctionDescribeArguments({
      projectId,
      functionName: 'listPlatformRestaurants'
    }), /chronionego projektu/)
    assert.throws(() => buildAddPublicInvokerArguments({
      projectId,
      serviceName: 'listplatformrestaurants'
    }), /chronionego projektu/)
  }
})

test('indeksy zawierają COLLECTION_GROUP ASC dla members.authUid', async () => {
  const source = await readFile(
    new URL('../firestore.indexes.json', import.meta.url),
    'utf8'
  )
  const indexes = JSON.parse(source)
  const memberAuthUid = indexes.fieldOverrides.find(entry => (
    entry.collectionGroup === 'members' && entry.fieldPath === 'authUid'
  ))
  assert.deepEqual(memberAuthUid?.indexes, [{
    order: 'ASCENDING',
    queryScope: 'COLLECTION_GROUP'
  }])
})

test('publikacja główna ma osobny projekt, config i target Hostingu', () => {
  assert.equal(
    assertMainHostingDeploymentTarget(MAIN_FIREBASE_PROJECT_ID),
    MAIN_FIREBASE_PROJECT_ID
  )
  assert.throws(
    () => assertMainHostingDeploymentTarget(DEVELOPMENT_FIREBASE_PROJECT_ID),
    /wymaga jawnego projektu/
  )
  assert.deepEqual(buildMainHostingDeployArguments(MAIN_FIREBASE_PROJECT_ID), [
    'deploy', '--config', 'firebase.hosting.gastromanager-app.json',
    '--only', 'hosting:gastromanager-app', '--project',
    MAIN_FIREBASE_PROJECT_ID, '--non-interactive'
  ])
})

test('lokalne konfiguracje obu prawdziwych środowisk są ignorowane przez Git', async () => {
  const gitignore = await readFile(new URL('../.gitignore', import.meta.url), 'utf8')
  assert.match(gitignore, /^\.env\.test\.local$/m)
  assert.match(gitignore, /^\.env\.main\.local$/m)
})

test('szablony konfiguracji nie zawierają sekretów i wskazują właściwe projekty', async () => {
  const [development, main] = await Promise.all([
    readFile(new URL('../.env.test.example', import.meta.url), 'utf8'),
    readFile(new URL('../.env.main.example', import.meta.url), 'utf8')
  ])
  assert.match(development, /VITE_FIREBASE_PROJECT_ID=project-479adea6-3e19-4075-af7/)
  assert.match(development, /VITE_FIREBASE_API_KEY=\r?\n/)
  assert.match(
    development,
    /VITE_PUBLIC_APP_URL=https:\/\/project-479adea6-3e19-4075-af7\.web\.app/
  )
  assert.match(main, /VITE_FIREBASE_PROJECT_ID=gasteomanager---test/)
  assert.match(main, /VITE_PUBLIC_APP_URL=https:\/\/gastromanager-app\.web\.app/)
  assert.doesNotMatch(`${development}\n${main}`, /AIza[0-9A-Za-z_-]+/)
})

test('build development wymaga własnej domeny i odrzuca domenę aplikacji głównej', () => {
  assert.equal(
    assertDevelopmentPublicAppUrl(DEVELOPMENT_PUBLIC_APP_URL),
    DEVELOPMENT_PUBLIC_APP_URL
  )
  assert.equal(resolveDevelopmentPublicAppUrl({
    environment: { VITE_PUBLIC_APP_URL: `${DEVELOPMENT_PUBLIC_APP_URL}/` },
    processEnvironment: {}
  }), DEVELOPMENT_PUBLIC_APP_URL)
  assert.throws(() => assertDevelopmentPublicAppUrl(
    'https://gastromanager-app.web.app'
  ), /domeny aplikacji głównej/)
  assert.throws(() => assertDevelopmentPublicAppUrl(
    'https://inny-projekt.web.app'
  ), /wymaga VITE_PUBLIC_APP_URL/)
  assert.throws(() => resolveDevelopmentPublicAppUrl({
    environment: { VITE_PUBLIC_APP_URL: DEVELOPMENT_PUBLIC_APP_URL },
    processEnvironment: {
      VITE_PUBLIC_APP_URL: 'https://gastromanager-app.web.app'
    }
  }), /domeny aplikacji głównej/)
})

test('.firebaserc domyślnie wskazuje development, a główny Hosting ma jawny target', async () => {
  const [firebaseRcSource, hostingConfigSource] = await Promise.all([
    readFile(new URL('../.firebaserc', import.meta.url), 'utf8'),
    readFile(new URL('../firebase.hosting.gastromanager-app.json', import.meta.url), 'utf8')
  ])
  const firebaseRc = JSON.parse(firebaseRcSource)
  const hostingConfig = JSON.parse(hostingConfigSource)
  assert.equal(firebaseRc.projects.default, DEVELOPMENT_FIREBASE_PROJECT_ID)
  assert.equal(firebaseRc.projects.development, DEVELOPMENT_FIREBASE_PROJECT_ID)
  assert.equal(firebaseRc.projects.main, MAIN_FIREBASE_PROJECT_ID)
  assert.equal(
    firebaseRc.projects['legacy-production'],
    LEGACY_PRODUCTION_FIREBASE_PROJECT_ID
  )
  assert.deepEqual(
    firebaseRc.targets[MAIN_FIREBASE_PROJECT_ID].hosting['gastromanager-app'],
    ['gastromanager-app']
  )
  assert.equal(hostingConfig.hosting.target, 'gastromanager-app')
})
