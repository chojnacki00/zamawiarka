import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('szkic okresu nie materializuje dni, a pierwsze otwarcie robi to atomowo', async () => {
  const source = await readSource(
    'src/stores/scheduleAvailabilityPeriodsStore.js'
  )
  const addPeriodSource = source.slice(
    source.indexOf('const addPeriod ='),
    source.indexOf('const updatePeriod =')
  )
  const openPeriodSource = source.slice(
    source.indexOf('const openPeriod ='),
    source.indexOf('const closePeriod =')
  )

  assert.doesNotMatch(addPeriodSource, /dyspozycje_dni|addAvailabilityDaysToBatch/)
  assert.match(openPeriodSource, /buildOpenedPeriodDaySnapshots/)
  assert.match(openPeriodSource, /periodRevision/)
  assert.match(openPeriodSource, /openedDaySnapshots/)
  assert.match(openPeriodSource, /await batch\.commit\(\)/)
})

test('ponowne otwarcie i zmiana terminu nie zastępują snapshotów modelu', async () => {
  const source = await readSource(
    'src/stores/scheduleAvailabilityPeriodsStore.js'
  )
  const reopenSource = source.slice(
    source.indexOf('const reopenPeriod ='),
    source.indexOf('const clearSensitiveData =')
  )

  assert.doesNotMatch(reopenSource, /buildOpenedPeriodDaySnapshots/)
  assert.doesNotMatch(reopenSource, /scheduleDemandModels/)
  assert.doesNotMatch(reopenSource, /openedDaySnapshots/)
  assert.match(reopenSource, /period\.periodRevision/)
  assert.match(reopenSource, /period\.demandModelSnapshot/)
  assert.match(reopenSource, /starszy okres nie ma kompletnego snapshotu modelu/)
})

test('kreator grafiku nie pobiera żywego szablonu zapotrzebowania', async () => {
  const storeSource = await readSource('src/stores/scheduleDraftsStore.js')
  const viewSource = await readSource(
    'src/views/grafik/GrafikTworzenieView.vue'
  )

  assert.doesNotMatch(storeSource, /'scheduleDemandModels'/)
  assert.match(storeSource, /getDemandModelFromDaySnapshot/)
  assert.doesNotMatch(viewSource, /useScheduleDemandModelsStore/)
  assert.match(viewSource, /getDemandModelFromDaySnapshot/)
})

test('widok okresów wyjaśnia materializację i modal usuwania pokazuje kategorie', async () => {
  const source = await readSource(
    'src/views/grafik/GrafikOkresyDyspozycjiView.vue'
  )

  assert.match(source, /Każdemu dniowi zostanie przypisana aktualna wersja/)
  assert.match(source, /Snapshoty modeli dni/)
  assert.match(source, /Dyspozycje pracowników/)
  assert.match(source, /Dyspozycje managera/)
  assert.match(source, /Poprawki managera/)
  assert.match(source, /Zaznacz wszystko/)
})

test('model używany przez okres ma blokujący modal i odnośnik do okresów', async () => {
  const source = await readSource('src/views/grafik/GrafikSzablonyView.vue')

  assert.match(source, /modelDeleteDependencies\.length/)
  assert.match(source, /Przejdź do okresów dyspozycji/)
  assert.match(source, /period\.dateFrom/)
  assert.match(source, /getPeriodStatusLabel/)
})

test('samodzielna funkcja czyszczenia pozostaje dostępna', async () => {
  const storeSource = await readSource(
    'src/stores/scheduleAvailabilityPeriodsStore.js'
  )
  const viewSource = await readSource(
    'src/views/grafik/GrafikDyspozycyjnoscView.vue'
  )

  assert.match(storeSource, /clearAvailabilityDataRange/)
  assert.match(viewSource, /Wyczyść dane dyspozycji/)
})
