import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('kalendarz pracownika nasłuchuje wyłącznie publicznych nagłówków i dni', async () => {
  const storeSource = await readSource(
    'src/stores/publishedScheduleCalendarStore.js'
  )

  assert.match(storeSource, /const listenHeaders = async/)
  assert.match(storeSource, /const listenMonth = async/)
  assert.match(
    storeSource,
    /onSnapshot\([\s\S]*?'grafiki_opublikowane'/
  )
  assert.match(
    storeSource,
    /onSnapshot\([\s\S]*?'grafik_opublikowane_dni'/
  )
  assert.doesNotMatch(storeSource, /'grafik_dni'/)
})

test('każda nowa subskrypcja zatrzymuje poprzednią i ignoruje jej callbacki', async () => {
  const storeSource = await readSource(
    'src/stores/publishedScheduleCalendarStore.js'
  )

  assert.match(
    storeSource,
    /const listenHeaders = async[\s\S]*?stopHeadersListener\(\)[\s\S]*?generation !== headersListenerGeneration/
  )
  assert.match(
    storeSource,
    /const listenMonth = async[\s\S]*?stopMonthListener\(\)[\s\S]*?generation !== monthListenerGeneration/
  )
  assert.match(storeSource, /const stopLiveListeners = \(\) =>/)
})

test('widok uruchamia live update i odpina listenery przy odmontowaniu', async () => {
  const viewSource = await readSource(
    'src/views/grafik/GrafikKalendarzZmianView.vue'
  )

  assert.match(viewSource, /calendarStore\.listenHeaders\(/)
  assert.match(viewSource, /calendarStore\.listenMonth\(/)
  assert.match(
    viewSource,
    /onUnmounted\(\(\) => \{[\s\S]*?calendarStore\.stopLiveListeners\(\)/
  )
})

test('teksty publikowania zmian nie zawierają uszkodzonego kodowania', async () => {
  const viewSource = await readSource(
    'src/views/grafik/GrafikiListaView.vue'
  )
  const dialogSource = await readSource(
    'src/components/grafik/SchedulePublishChangesDialog.vue'
  )

  assert.match(viewSource, /Nieopublikowane zmiany/)
  assert.match(dialogSource, /Opublikować najnowsze zmiany\?/)
  assert.match(viewSource, /Pracownicy nadal\s+widzą poprzednią wersję\./)
  assert.doesNotMatch(viewSource, /[ÄĹĂ]|â†/)
  assert.doesNotMatch(dialogSource, /[ÄĹĂ]|â†/)
})

test('kliknięcie opublikowanego dnia otwiera jeden modal szczegółów bez zmiany trasy', async () => {
  const viewSource = await readSource(
    'src/views/grafik/GrafikKalendarzZmianView.vue'
  )

  assert.match(viewSource, /class="day-details-dialog"/)
  assert.match(viewSource, />Pełna obsada dnia</)
  assert.match(
    viewSource,
    /class="zamawiarka-menu-back day-details-header-back"[\s\S]*?aria-label="Wróć do mojej zmiany"[\s\S]*?@click="dayDetailsMode = 'employee'"/
  )
  assert.doesNotMatch(viewSource, /class="day-details-back"/)
  assert.match(viewSource, /\.day-details-header \{[\s\S]*?position: sticky;[\s\S]*?top: 0;/)
  assert.doesNotMatch(viewSource, /Szczegóły wybranego pracownika/)
  assert.match(viewSource, /fetchAuthorizedEmployeeAvailability/)
  assert.match(viewSource, /Wybrany pracownik nie ma zmiany\./)
  assert.match(viewSource, /Nie masz zmiany/)
  const selectHandler = viewSource.slice(
    viewSource.indexOf('const selectPublishedDay = async'),
    viewSource.indexOf('const closeDayDetails =')
  )
  assert.doesNotMatch(selectHandler, /router\.(?:push|replace)/)
})

test('pełna obsada korzysta tylko z publicznego dnia, a dyspozycja z autoryzowanego odczytu', async () => {
  const storeSource = await readSource(
    'src/stores/publishedScheduleCalendarStore.js'
  )
  const viewSource = await readSource(
    'src/views/grafik/GrafikKalendarzZmianView.vue'
  )

  assert.match(
    storeSource,
    /where\('employeeId', '==', employeeId\)[\s\S]*?where\('date', '==', dateKey\)/
  )
  assert.match(viewSource, /buildPublishedDayRoster\(\{\s*day: selectedPublicDay\.value/)
  assert.doesNotMatch(viewSource, /employee\.availability/)
})
