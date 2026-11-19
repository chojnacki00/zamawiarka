import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { initializeFirebaseAdminFirestore } from './firebaseAdminClient.mjs'

const requireFromFunctions = createRequire(
  new URL('../functions/package.json', import.meta.url)
)
const {
  buildInitialRestaurantAppState
} = requireFromFunctions('./restaurantInitialState.js')

const PRODUCTION_PROJECT_ID = 'gastromanager-ddcc9'
const PROTECTED_PROJECT_IDS = new Set(['gasteomanager---test'])

export const parseRestaurantStartupRepairArguments = argv => {
  const valueOf = name => {
    const inline = argv.find(value => value.startsWith(`${name}=`))
    if (inline) return inline.slice(name.length + 1)
    const index = argv.indexOf(name)
    return index >= 0 ? argv[index + 1] : ''
  }
  const options = {
    projectId: String(valueOf('--project') || '').trim(),
    restaurantId: String(valueOf('--restaurant') || '').trim(),
    confirmProject: String(valueOf('--confirm-project') || '').trim(),
    apply: argv.includes('--apply'),
    allowProtectedProject: argv.includes('--allow-protected-project')
  }
  if (!options.projectId || !options.restaurantId) {
    throw new Error(
      'Podaj jawnie --project i --restaurant. Domyślnie wykonywany jest dry-run.'
    )
  }
  if (options.projectId === PRODUCTION_PROJECT_ID) {
    throw new Error('Ten skrypt nie może zostać uruchomiony dla projektu produkcyjnego.')
  }
  if (options.apply && options.confirmProject !== options.projectId) {
    throw new Error('Zapis wymaga zgodnych --project i --confirm-project.')
  }
  if (
    options.apply &&
    PROTECTED_PROJECT_IDS.has(options.projectId) &&
    !options.allowProtectedProject
  ) {
    throw new Error(
      'Projekt testowy wymaga --allow-protected-project. Najpierw wykonaj dry-run.'
    )
  }
  return options
}

export const runRestaurantStartupRepair = async ({ options, adminClient }) => {
  const restaurantRef = adminClient.db.collection('restaurants')
    .doc(options.restaurantId)
  const appStateRef = adminClient.db.collection('users')
    .doc(options.restaurantId).collection('app').doc('state')
  const [restaurantSnapshot, appStateSnapshot] = await Promise.all([
    restaurantRef.get(),
    appStateRef.get()
  ])

  if (!restaurantSnapshot.exists) {
    throw new Error('Nie znaleziono wskazanej restauracji.')
  }
  const restaurant = restaurantSnapshot.data() || {}
  if (
    restaurant.status !== 'active' ||
    !String(restaurant.ownerAuthUid || '').trim()
  ) {
    throw new Error(
      'Naprawa wymaga aktywnej restauracji z przypisanym właścicielem.'
    )
  }

  const result = {
    mode: options.apply ? 'apply' : 'dry-run',
    projectId: options.projectId,
    restaurantId: options.restaurantId,
    restaurantActive: true,
    ownerAssigned: true,
    stateAlreadyExists: appStateSnapshot.exists,
    stateCreated: false
  }
  if (!options.apply || appStateSnapshot.exists) return result

  await adminClient.db.runTransaction(async transaction => {
    const [currentRestaurant, currentAppState] = await Promise.all([
      transaction.get(restaurantRef),
      transaction.get(appStateRef)
    ])
    const currentData = currentRestaurant.data() || {}
    if (
      !currentRestaurant.exists ||
      currentData.status !== 'active' ||
      !String(currentData.ownerAuthUid || '').trim()
    ) {
      throw new Error('Stan restauracji zmienił się przed naprawą.')
    }
    if (currentAppState.exists) {
      throw new Error(
        'Dane startowe powstały przed zapisem. Nie wykonano żadnej zmiany.'
      )
    }
    transaction.create(appStateRef, buildInitialRestaurantAppState())
  })

  return { ...result, stateCreated: true }
}

const main = async argv => {
  const options = parseRestaurantStartupRepairArguments(argv)
  const adminClient = initializeFirebaseAdminFirestore({
    projectId: options.projectId,
    appName: `restaurant-startup-repair-${Date.now()}`
  })
  try {
    const result = await runRestaurantStartupRepair({ options, adminClient })
    console.info(JSON.stringify(result, null, 2))
  } finally {
    await adminClient.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error?.message || 'Nie udało się sprawdzić danych startowych.')
    process.exitCode = 1
  })
}
