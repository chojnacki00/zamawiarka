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
  assert.match(source, /Przypisanie modelu zapotrzeb\./)
  assert.doesNotMatch(source, /Snapshoty modeli dni/)
  assert.match(source, /Dyspozycje pracowników/)
  assert.match(source, /Dyspozycje managera/)
  assert.match(source, /Poprawki managera/)
  assert.match(source, /Zaznacz wszystko/)
})

test('usuwanie wybiera jeden modal na podstawie trwałego stanu okresu', async () => {
  const [viewSource, storeSource] = await Promise.all([
    readSource('src/views/grafik/GrafikOkresyDyspozycjiView.vue'),
    readSource('src/stores/scheduleAvailabilityPeriodsStore.js')
  ])
  const openModalSource = viewSource.slice(
    viewSource.indexOf('const openDeleteModal ='),
    viewSource.indexOf('const closeDeleteModal =')
  )
  const simpleDeletionSource = storeSource.slice(
    storeSource.indexOf('const deleteNeverOpenedDraft ='),
    storeSource.indexOf('const deletePeriod =')
  )
  const closeModalSource = viewSource.slice(
    viewSource.indexOf('const closeDeleteModal ='),
    viewSource.indexOf('const selectAllPeriodDeletionOptions =')
  )
  const confirmDeletionSource = viewSource.slice(
    viewSource.indexOf('const confirmDeletePeriod ='),
    viewSource.indexOf('const openDatePicker =')
  )

  assert.match(openModalSource, /hasAvailabilityPeriodBeenOpened/)
  assert.match(openModalSource, /periodDeletionMode\.value === 'draft'/)
  assert.ok(
    openModalSource.indexOf('await periodsStore.getPeriodDeletionPreview') <
      openModalSource.indexOf('showDeleteModal.value = true',
        openModalSource.indexOf('await periodsStore.getPeriodDeletionPreview')),
    'Modal okresu otwartego wcześniej ma pojawić się dopiero po pobraniu podglądu.'
  )
  assert.match(simpleDeletionSource, /hasAvailabilityPeriodBeenOpened/)
  assert.match(simpleDeletionSource, /deleteDoc/)
  assert.doesNotMatch(
    simpleDeletionSource,
    /dyspozycje_dni|grafik_dyspozycyjnosc|commitCleanupOperations/
  )
  assert.doesNotMatch(closeModalSource, /periodsStore\.delete/)
  assert.match(confirmDeletionSource, /periodDeletionSubmitting\.value/)
  assert.match(confirmDeletionSource, /resetDeleteModal\(\)/)
  assert.match(viewSource, /v-if="!isPeriodEffectivelyOpen\(period\)"/)
})

test('podsumowanie używa nietechnicznej nazwy przypisania modelu', async () => {
  const source = await readSource(
    'src/views/grafik/GrafikOkresyDyspozycjiView.vue'
  )
  const template = source.slice(0, source.indexOf('<script setup>'))
  const deletionInterface = template.slice(
    template.indexOf('v-if="showDeleteModal"'),
    template.indexOf('</main>')
  )
  const visibleDeletionCopy = deletionInterface.replace(/\{\{[\s\S]*?\}\}/g, '')

  assert.equal(
    deletionInterface.match(/Przypisanie modelu zapotrzeb\./g)?.length,
    2
  )
  assert.doesNotMatch(
    visibleDeletionCopy,
    /snapshot|periodId|rewizja|dokument dnia/i
  )
})

test('model używany przez okres ma blokujący modal i odnośnik do okresów', async () => {
  const source = await readSource('src/views/grafik/GrafikSzablonyView.vue')

  assert.match(source, /modelDeleteDependencies\.length/)
  assert.match(source, /Przejdź do okresów dyspozycji/)
  assert.match(source, /period\.dateFrom/)
  assert.match(source, /getPeriodStatusLabel/)
})

test('samodzielne czyszczenie usuwa tylko wpisy dyspozycji', async () => {
  const storeSource = await readSource(
    'src/stores/scheduleAvailabilityPeriodsStore.js'
  )
  const viewSource = await readSource(
    'src/views/grafik/GrafikDyspozycyjnoscView.vue'
  )

  const cleanupSource = storeSource.slice(
    storeSource.indexOf('const clearAvailabilityDataRange ='),
    storeSource.indexOf('const openPeriod =')
  )
  const deletePeriodSource = storeSource.slice(
    storeSource.indexOf('const deletePeriod ='),
    storeSource.indexOf('const clearAvailabilityDataRange =')
  )

  assert.match(storeSource, /clearAvailabilityDataRange/)
  assert.match(viewSource, /Wyczyść dyspozycje/)
  assert.match(viewSource, /Wpisy pracowników/)
  assert.match(viewSource, /Wpisy i poprawki managera/)
  assert.doesNotMatch(viewSource, /Modele przypisane do dni/)
  assert.doesNotMatch(cleanupSource, /dyspozycje_dni/)
  assert.doesNotMatch(cleanupSource, /clearDemandModels/)
  assert.doesNotMatch(cleanupSource, /demandModelSnapshot/)
  assert.match(deletePeriodSource, /dyspozycje_dni/)
  assert.match(deletePeriodSource, /preview\.daySnapshots/)
  assert.match(deletePeriodSource, /removeEmployeeEntries = true/)
})
