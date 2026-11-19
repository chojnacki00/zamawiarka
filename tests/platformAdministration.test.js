import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  parsePlatformAdminArguments,
  runPlatformAdminChange
} from '../scripts/managePlatformAdmin.mjs'
import {
  parseRestaurantStartupRepairArguments,
  runRestaurantStartupRepair
} from '../scripts/repairRestaurantStartupState.mjs'

test('pierwszy administrator wymaga jawnego projektu, UID i osobnego potwierdzenia zapisu', () => {
  const dryRun = parsePlatformAdminArguments([
    '--project', 'demo-gastromanager',
    '--uid', 'admin-uid'
  ])
  assert.equal(dryRun.apply, false)
  assert.equal(dryRun.projectId, 'demo-gastromanager')

  assert.throws(() => parsePlatformAdminArguments([
    '--project', 'gasteomanager---test',
    '--uid', 'admin-uid',
    '--apply',
    '--confirm-project', 'gasteomanager---test'
  ]), /allow-protected-project/)
  assert.throws(() => parsePlatformAdminArguments([
    '--project', 'demo-gastromanager',
    '--uid', 'admin-uid',
    '--apply',
    '--confirm-project', 'inny-projekt'
  ]), /zgodnych/)
})

test('dry-run nadania administratora nie wykonuje zapisu i nie zwraca UID', async () => {
  let writes = 0
  const adminClient = {
    db: {
      collection: name => {
        assert.equal(name, 'platformAdmins')
        return {
          doc: () => ({
            get: async () => ({ exists: false, data: () => null }),
            set: async () => { writes += 1 }
          })
        }
      }
    },
    FieldValue: { serverTimestamp: () => 'server-time' }
  }
  const result = await runPlatformAdminChange({
    options: {
      projectId: 'demo-gastromanager',
      uid: 'admin-uid',
      apply: false,
      revoke: false
    },
    adminClient
  })
  assert.equal(writes, 0)
  assert.equal(Object.hasOwn(result, 'uid'), false)
  assert.equal(result.mode, 'dry-run')
})

test('panel administratora korzysta wyłącznie z callable i nie pobiera danych biznesowych restauracji', async () => {
  const [service, view, router, activation, store, app] = await Promise.all([
    readFile('src/services/platformAdministration.js', 'utf8'),
    readFile('src/views/PlatformAdminView.vue', 'utf8'),
    readFile('src/router.js', 'utf8'),
    readFile('src/views/RestaurantOwnerActivationView.vue', 'utf8'),
    readFile('src/stores/platformAdminStore.js', 'utf8'),
    readFile('src/App.vue', 'utf8')
  ])
  assert.match(service, /httpsCallable/)
  assert.doesNotMatch(service, /getFirestore|collection\(|doc\(/)
  assert.doesNotMatch(view, /users\//)
  assert.doesNotMatch(store, /platformAdmins|collection\(|doc\(/)
  assert.match(router, /\/administracja/)
  assert.match(router, /platformAdminStore\.isPlatformAdmin[\s\S]*next\('\/administracja'\)/)
  assert.match(app, /platformAdminStore\.isPlatformAdmin[\s\S]*resetCompanyDataState\(\)/)
  assert.match(app, /initializeForUser\(null, \{ force: true \}\)/)
  assert.match(router, /\/aktywacja-wlasciciela/)
  assert.match(activation, /createUserWithEmailAndPassword/)
  assert.match(activation, /signInWithEmailAndPassword/)
  assert.match(activation, /acceptRestaurantOwnerInvitation/)
})

test('aktywacja właściciela pokazuje jeden stan oczekiwania i jawny wynik', async () => {
  const activation = await readFile(
    'src/views/RestaurantOwnerActivationView.vue',
    'utf8'
  )

  assert.match(activation, /BackupOperationProgressOverlay/)
  assert.match(activation, /loading \|\| activationInProgress/)
  assert.match(activation, /Sprawdzamy zaproszenie…/)
  assert.match(activation, /:disabled="busy \|\| activationInProgress"/)
  assert.match(activation, /Dostęp został aktywowany/)
  assert.match(activation, /Przejdź do aplikacji/)
  assert.match(activation, /<PasswordRequirements :password="password"/)
  assert.match(activation, /passwordMeetsRequirements\(password\)/)
  assert.match(activation, /activationFailed \? 'Spróbuj ponownie'/)
  assert.match(activation, /const goToApplication = \(\) => router\.replace\('\/'\)/)
})

test('blokowanie restauracji korzysta z modala i nie pozwala powtórzyć operacji', async () => {
  const view = await readFile('src/views/PlatformAdminView.vue', 'utf8')

  assert.doesNotMatch(view, /window\.confirm/)
  assert.match(view, /v-if="statusConfirmation"/)
  assert.match(view, /role="alertdialog"/)
  assert.match(view, /statusConfirmation\.restaurant\.name/)
  assert.match(view, /Indywidualnie odebrany dostęp nie zostanie przywrócony/)
  assert.match(view, /if \(!statusConfirmation\.value \|\| statusChangePending\.value\) return/)
  assert.match(view, /Blokowanie…/)
  assert.match(view, /Odblokowywanie…/)
  assert.match(view, /statusConfirmationError/)
  assert.match(view, /getPlatformAdministrationErrorMessage\(error\)/)
})

test('blokada restauracji jest egzekwowana w regułach, backupie, dyspozycjach i push', async () => {
  const [rules, backup, availability, functions] = await Promise.all([
    readFile('firestore.rules', 'utf8'),
    readFile('functions/backupService.js', 'utf8'),
    readFile('functions/employeeAvailability.js', 'utf8'),
    readFile('functions/index.js', 'utf8')
  ])
  assert.match(rules, /function restaurantIsActive/)
  assert.match(rules, /restaurantIsActive\(restaurantId\)[\s\S]*activeMembershipMatches/)
  assert.match(backup, /restaurant\/suspended/)
  assert.match(availability, /restaurant-suspended/)
  assert.match(functions, /suppressed_restaurant_inactive/)
})

test('nowa restauracja otrzymuje atomowo pusty stan, a panel pokazuje czytelne statusy', async () => {
  const [backend, initialState, view, activation, globalTheme] = await Promise.all([
    readFile('functions/platformAdministration.js', 'utf8'),
    readFile('functions/restaurantInitialState.js', 'utf8'),
    readFile('src/views/PlatformAdminView.vue', 'utf8'),
    readFile('src/views/RestaurantOwnerActivationView.vue', 'utf8'),
    readFile('src/vite-default.css', 'utf8')
  ])

  assert.match(backend, /transaction\.create\(appStateRef, buildInitialRestaurantAppState\(\)\)/)
  assert.match(backend, /if \(!appStateSnapshot\.exists\) \{[\s\S]*transaction\.create\(appStateRef/)
  assert.match(initialState, /initialized: true/)
  assert.match(initialState, /suppliers: \[\]/)
  assert.match(initialState, /fcSettings: \{[\s\S]*target: 30,[\s\S]*tolerance: 5/)
  assert.match(view, /Zalogowano jako/)
  assert.match(view, /Oczekuje na przyjęcie zaproszenia/)
  assert.match(view, /Właściciel: aktywny/)
  assert.match(view, /Link skopiowany/)
  assert.match(view, /invitationExpiresAt/)
  assert.match(activation, /white-space: normal/)
  assert.match(activation, /font-size: clamp\(25px, 7vw, 36px\)/)
  assert.match(globalTheme, /color-scheme: light/)
  assert.doesNotMatch(globalTheme, /prefers-color-scheme: dark/)
})

test('naprawa brakującego stanu jest domyślnie dry-run i nigdy nie nadpisuje danych', async () => {
  assert.throws(() => parseRestaurantStartupRepairArguments([
    '--project', 'gastromanager-ddcc9',
    '--restaurant', 'restaurant-a'
  ]), /produkcyjnego/)
  assert.throws(() => parseRestaurantStartupRepairArguments([
    '--project', 'gasteomanager---test',
    '--restaurant', 'restaurant-a',
    '--apply',
    '--confirm-project', 'gasteomanager---test'
  ]), /allow-protected-project/)

  const documents = new Map([
    ['restaurants/restaurant-a', {
      status: 'active',
      ownerAuthUid: 'owner-a'
    }]
  ])
  let createCount = 0
  const snapshot = path => ({
    exists: documents.has(path),
    data: () => documents.get(path)
  })
  const reference = path => ({
    path,
    get: async () => snapshot(path),
    collection: name => ({
      doc: id => reference(`${path}/${name}/${id}`)
    })
  })
  const db = {
    collection: name => ({ doc: id => reference(`${name}/${id}`) }),
    runTransaction: async callback => callback({
      get: async ref => snapshot(ref.path),
      create: (ref, data) => {
        if (documents.has(ref.path)) throw new Error('already-exists')
        createCount += 1
        documents.set(ref.path, structuredClone(data))
      }
    })
  }
  const baseOptions = {
    projectId: 'demo-gastromanager',
    restaurantId: 'restaurant-a',
    confirmProject: '',
    allowProtectedProject: false
  }

  const dryRun = await runRestaurantStartupRepair({
    options: { ...baseOptions, apply: false },
    adminClient: { db }
  })
  assert.equal(dryRun.stateCreated, false)
  assert.equal(documents.has('users/restaurant-a/app/state'), false)

  const applied = await runRestaurantStartupRepair({
    options: { ...baseOptions, apply: true },
    adminClient: { db }
  })
  assert.equal(applied.stateCreated, true)
  assert.equal(createCount, 1)
  assert.deepEqual(documents.get('users/restaurant-a/app/state').suppliers, [])

  documents.get('users/restaurant-a/app/state').suppliers.push({
    id: 'existing',
    name: 'Istniejące dane'
  })
  const repeated = await runRestaurantStartupRepair({
    options: { ...baseOptions, apply: true },
    adminClient: { db }
  })
  assert.equal(repeated.stateAlreadyExists, true)
  assert.equal(repeated.stateCreated, false)
  assert.equal(createCount, 1)
  assert.equal(
    documents.get('users/restaurant-a/app/state').suppliers[0].name,
    'Istniejące dane'
  )
})
