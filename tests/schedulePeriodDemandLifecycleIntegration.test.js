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

test('edycja okresu zapisuje dni dopiero główną akcją i pozwala bezpiecznie odrzucić zmiany', async () => {
  const [storeSource, viewSource] = await Promise.all([
    readSource('src/stores/scheduleAvailabilityPeriodsStore.js'),
    readSource('src/views/grafik/GrafikOkresyDyspozycjiView.vue')
  ])
  const updateSettingsSource = storeSource.slice(
    storeSource.indexOf('const updatePeriodAvailabilitySettings ='),
    storeSource.indexOf('const updatePeriodAvailabilitySettingsAndClose =')
  )
  const updateAndCloseSource = storeSource.slice(
    storeSource.indexOf('const updatePeriodAvailabilitySettingsAndClose ='),
    storeSource.indexOf('const reopenPeriod =')
  )
  const blockedDatesPermissionSource = viewSource.slice(
    viewSource.indexOf('const canEditBlockedDates ='),
    viewSource.indexOf('const datePickerTitle =')
  )
  const confirmBlockedDatesSource = viewSource.slice(
    viewSource.indexOf('const confirmBlockedDates ='),
    viewSource.indexOf('const openCurrentPeriod =')
  )
  const closeFormSource = viewSource.slice(
    viewSource.indexOf('const closeCreateModal ='),
    viewSource.indexOf('const closeScheduleConflictModal =')
  )
  const saveChangesSource = viewSource.slice(
    viewSource.indexOf('const saveExistingPeriodChanges ='),
    viewSource.indexOf('const reopenCurrentPeriod =')
  )
  const reopenSource = storeSource.slice(
    storeSource.indexOf('const reopenPeriod ='),
    storeSource.indexOf('const clearSensitiveData =')
  )

  assert.match(updateSettingsSource, /requirePermission\('can_manage_schedule'\)/)
  assert.match(updateSettingsSource, /hasAvailabilityPeriodBeenOpened\(period\)/)
  assert.match(updateSettingsSource, /isPeriodEffectivelyOpen\(period\)[\s\S]*\? 'open'[\s\S]*: 'closed'/)
  assert.match(updateSettingsSource, /await batch\.commit\(\)/)
  assert.doesNotMatch(
    updateSettingsSource,
    /grafik_dyspozycyjnosc|demandModelSnapshot|grafiki\//
  )
  assert.match(updateAndCloseSource, /requirePermission\('can_manage_schedule'\)/)
  assert.match(updateAndCloseSource, /isPeriodEffectivelyOpen\(period\)/)
  assert.match(updateAndCloseSource, /status: 'closed'/)
  assert.match(updateAndCloseSource, /closesAt: newClosesAt/)
  assert.match(updateAndCloseSource, /blockedDates: normalizedBlockedDates/)
  assert.match(updateAndCloseSource, /availabilityStatus: 'closed'/)
  assert.equal(
    (updateAndCloseSource.match(/await batch\.commit\(\)/g) || []).length,
    1
  )
  assert.doesNotMatch(
    updateAndCloseSource,
    /await (?:updatePeriodAvailabilitySettings|closePeriod)\(/
  )
  assert.match(blockedDatesPermissionSource, /editingPeriodStatus\.value === 'draft'/)
  assert.match(
    blockedDatesPermissionSource,
    /hasAvailabilityPeriodBeenOpened\(editingPeriod\.value\)/
  )
  assert.match(confirmBlockedDatesSource, /newPeriodBlockedDates\.value\s*=\s*selectedBlockedDates/)
  assert.doesNotMatch(confirmBlockedDatesSource, /periodsStore\.update|await /)
  assert.doesNotMatch(confirmBlockedDatesSource, /selectedBlockedDates\.length/)
  assert.match(saveChangesSource, /periodsStore\.updatePeriodAvailabilitySettings/)
  assert.match(saveChangesSource, /captureInitialPeriodFormState\(\)/)
  assert.match(saveChangesSource, /captureInitialPeriodFormState\(\)[\s\S]*closeCreateModal\(\)/)
  assert.match(closeFormSource, /hasUnsavedPeriodChanges\.value/)
  assert.match(closeFormSource, /showDiscardChangesConfirmation\.value = true/)
  assert.doesNotMatch(
    closeFormSource,
    /periodsStore\.(?:update|add|reopen|extend)|updateDoc|writeBatch/
  )
  assert.match(reopenSource, /blockedDates = null/)
  assert.match(reopenSource, /blockedDates: normalizedBlockedDates/)
  assert.match(viewSource, /'Zapisz zmiany'/)
  assert.match(viewSource, />\s*Wyjdź\s*</)
  assert.match(viewSource, /'Zapisz i otwórz ponownie'/)
  assert.match(viewSource, /'Zapisz i wstrzymaj'/)
  assert.match(viewSource, /periodsStore\.updatePeriodAvailabilitySettingsAndClose/)
  assert.match(viewSource, /<Teleport to="body">[\s\S]*:open="showDiscardChangesConfirmation"/)
  assert.match(viewSource, /confirm-label="Odrzuć zmiany"/)
  assert.match(viewSource, /cancel-label="Kontynuuj edycję"/)
  assert.match(viewSource, /v-if="hasUnsavedPeriodChanges"[\s\S]*Zapisz zmiany/)
  assert.match(viewSource, /: 'Zapisz'/)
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
