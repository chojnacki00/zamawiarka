import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildRestaurantHydrationDiagnostic,
  isRestaurantContextCurrent,
  isRestaurantDataLoadCurrent,
  isRestaurantDataReadyForWrite,
  isRestaurantSnapshotCurrent,
  normalizeRestaurantList,
  persistRestaurantDataWhenReady,
  persistRestaurantListChange,
  persistRestaurantProductChange,
  serializeRestaurantList
} from '../src/utils/restaurantDataContext.js'

test('listener przyjmuje dane wyłącznie z aktualnej restauracji', () => {
  assert.equal(
    isRestaurantContextCurrent('restaurant-a', 'restaurant-a'),
    true
  )
  assert.equal(
    isRestaurantContextCurrent('restaurant-a', 'restaurant-b'),
    false
  )
  assert.equal(isRestaurantContextCurrent('restaurant-a', null), false)
})

test('spóźniona odpowiedź poprzedniego konta w tej samej restauracji jest ignorowana', () => {
  const restaurantId = 'restaurant-a'

  assert.equal(isRestaurantDataLoadCurrent({
    loadRevision: 1,
    currentLoadRevision: 2,
    loadRestaurantId: restaurantId,
    currentRestaurantId: restaurantId,
    loadAuthUid: 'previous-user',
    currentAuthUid: 'current-user'
  }), false)

  assert.equal(isRestaurantDataLoadCurrent({
    loadRevision: 2,
    currentLoadRevision: 2,
    loadRestaurantId: restaurantId,
    currentRestaurantId: restaurantId,
    loadAuthUid: 'previous-user',
    currentAuthUid: 'current-user'
  }), false)

  assert.equal(isRestaurantDataLoadCurrent({
    loadRevision: 2,
    currentLoadRevision: 2,
    loadRestaurantId: restaurantId,
    currentRestaurantId: restaurantId,
    loadAuthUid: 'current-user',
    currentAuthUid: 'current-user'
  }), true)
})

test('odrzucony zapis przywraca poprzednią listę lokalną', async () => {
  const previousValue = [{ id: 'supplier-1', name: 'Hurtownia testowa' }]
  let localValue = previousValue

  await assert.rejects(
    persistRestaurantListChange({
      previousValue,
      nextValue: [],
      applyValue: value => { localValue = value },
      persistValue: async () => {
        throw new Error('permission-denied')
      }
    }),
    /permission-denied/
  )

  assert.deepEqual(localValue, previousValue)
})

test('udany zapis pozostawia nową listę lokalną', async () => {
  const previousValue = []
  const nextValue = [{ id: 'supplier-1', name: 'Nowa hurtownia' }]
  let localValue = previousValue

  await persistRestaurantListChange({
    previousValue,
    nextValue,
    applyValue: value => { localValue = value },
    persistValue: async () => true
  })

  assert.deepEqual(localValue, nextValue)
})

test('opóźniony odczyt blokuje każdy zapis przed zakończeniem hydracji', async () => {
  let writes = 0
  let status = 'loading'
  let loadedRestaurantId = null
  let finishRead
  const delayedRead = new Promise(resolve => { finishRead = resolve })
    .then(state => {
      status = 'ready'
      loadedRestaurantId = 'restaurant-a'
      return state
    })

  await assert.rejects(
    persistRestaurantDataWhenReady({
      status,
      loadedRestaurantId,
      currentRestaurantId: 'restaurant-a',
      persistValue: async () => { writes += 1 }
    }),
    /Zapis został zablokowany/
  )

  assert.equal(writes, 0)

  finishRead({ suppliers: [{ id: 'supplier-1' }] })
  await delayedRead

  await persistRestaurantDataWhenReady({
    status,
    loadedRestaurantId,
    currentRestaurantId: 'restaurant-a',
    persistValue: async () => { writes += 1 }
  })

  assert.equal(writes, 1)
})

test('błąd odczytu nie może uruchomić zapisu', async () => {
  let writes = 0

  await assert.rejects(
    persistRestaurantDataWhenReady({
      status: 'error',
      loadedRestaurantId: null,
      currentRestaurantId: 'restaurant-a',
      persistValue: async () => { writes += 1 }
    }),
    /Zapis został zablokowany/
  )

  assert.equal(writes, 0)
})

test('brak dokumentu nie jest traktowany jako poprawnie załadowany stan', () => {
  assert.equal(isRestaurantDataReadyForWrite({
    status: 'missing',
    loadedRestaurantId: null,
    currentRestaurantId: 'restaurant-a'
  }), false)
})

test('spóźniony kontekst poprzedniej restauracji nie może zapisać danych', async () => {
  let writes = 0

  await assert.rejects(
    persistRestaurantDataWhenReady({
      status: 'ready',
      loadedRestaurantId: 'restaurant-a',
      currentRestaurantId: 'restaurant-b',
      persistValue: async () => { writes += 1 }
    }),
    /Zapis został zablokowany/
  )

  assert.equal(writes, 0)
})

test('spóźniony snapshot poprzedniej restauracji nie zmienia stanu ani nie planuje zapisu', () => {
  let localValue = [{ id: 'supplier-b' }]
  let scheduledWrites = 0

  if (isRestaurantSnapshotCurrent({
    status: 'ready',
    listenerRestaurantId: 'restaurant-a',
    loadedRestaurantId: 'restaurant-b',
    currentRestaurantId: 'restaurant-b'
  })) {
    localValue = [{ id: 'supplier-a' }]
    scheduledWrites += 1
  }

  assert.deepEqual(localValue, [{ id: 'supplier-b' }])
  assert.equal(scheduledWrites, 0)
})

test('całkowicie pusty stan przed pierwszym odczytem nadal nie może zostać zapisany', async () => {
  const emptyState = {
    suppliers: [],
    warehouses: [],
    units: [],
    categories: []
  }
  let persistedState = null

  await assert.rejects(
    persistRestaurantDataWhenReady({
      status: 'idle',
      loadedRestaurantId: null,
      currentRestaurantId: 'restaurant-a',
      persistValue: async () => { persistedState = emptyState }
    }),
    /Zapis został zablokowany/
  )

  assert.equal(persistedState, null)
})

test('po hydracji zapis aktualnej restauracji jest dozwolony', async () => {
  let writes = 0

  await persistRestaurantDataWhenReady({
    status: 'ready',
    loadedRestaurantId: 'restaurant-a',
    currentRestaurantId: 'restaurant-a',
    persistValue: async () => { writes += 1 }
  })

  assert.equal(writes, 1)
})

test('pierwszy towar zapisuje się przy poprawnie wczytanym, pustym app/state i pozostaje po ponownym odczycie', async () => {
  const firestoreProducts = new Map()
  const visibleProducts = []
  const product = {
    id: 'product-1',
    name: 'Pierwszy towar',
    netPrice: undefined,
    vat: undefined
  }

  await persistRestaurantProductChange({
    status: 'ready',
    loadedRestaurantId: 'restaurant-a',
    currentRestaurantId: 'restaurant-a',
    product,
    persistProduct: async nextProduct => {
      firestoreProducts.set(String(nextProduct.id), structuredClone(nextProduct))
    },
    applyProduct: nextProduct => visibleProducts.push(nextProduct)
  })

  assert.deepEqual(visibleProducts, [product])
  const productsAfterRefresh = [...firestoreProducts.values()]
  assert.deepEqual(productsAfterRefresh, [product])
})

test('zapis towaru pozostaje zablokowany podczas ładowania, po błędzie i po zmianie restauracji', async () => {
  const blockedContexts = [
    ['loading', null, 'restaurant-a'],
    ['error', null, 'restaurant-a'],
    ['ready', 'restaurant-a', 'restaurant-b']
  ]

  for (const [status, loadedRestaurantId, currentRestaurantId] of blockedContexts) {
    let writes = 0
    let localUpdates = 0

    await assert.rejects(
      persistRestaurantProductChange({
        status,
        loadedRestaurantId,
        currentRestaurantId,
        product: { id: 'product-1' },
        persistProduct: async () => { writes += 1 },
        applyProduct: () => { localUpdates += 1 }
      }),
      /Zapis został zablokowany/
    )

    assert.equal(writes, 0)
    assert.equal(localUpdates, 0)
  }
})

test('legacy hurtownia jest czytelna w UI bez automatycznej migracji', () => {
  const normalized = normalizeRestaurantList(
    'suppliers',
    ['Hurtownia testowa']
  )

  assert.equal(normalized.length, 1)
  assert.equal(normalized[0].name, 'Hurtownia testowa')
  assert.match(normalized[0].id, /^legacy-suppliers-/)
  assert.deepEqual(
    serializeRestaurantList('suppliers', normalized),
    ['Hurtownia testowa']
  )
})

test('świadomie edytowana pozycja legacy jest zapisywana jako obiekt', () => {
  const [legacySupplier] = normalizeRestaurantList(
    'suppliers',
    ['Hurtownia testowa']
  )
  const editedSupplier = {
    ...legacySupplier,
    name: 'Hurtownia po zmianie'
  }

  assert.deepEqual(
    serializeRestaurantList('suppliers', [editedSupplier]),
    [{
      id: legacySupplier.id,
      name: 'Hurtownia po zmianie'
    }]
  )
})

test('usunięcie ostatniej pozycji legacy zapisuje wyłącznie pustą listę', () => {
  assert.deepEqual(serializeRestaurantList('suppliers', []), [])
})

test('diagnostyka hydracji działa tylko w dev:test i nie przyjmuje sekretów', () => {
  assert.equal(buildRestaurantHydrationDiagnostic({
    mode: 'production',
    event: 'ready',
    authUid: 'auth-1',
    restaurantId: 'restaurant-a'
  }), null)

  assert.deepEqual(buildRestaurantHydrationDiagnostic({
    mode: 'test',
    event: 'ready',
    authUid: 'auth-1',
    restaurantId: 'restaurant-a',
    status: 'ready'
  }), {
    event: 'ready',
    authUid: 'auth-1',
    restaurantId: 'restaurant-a',
    path: 'users/restaurant-a/app/state',
    status: 'ready',
    reason: null
  })
})
