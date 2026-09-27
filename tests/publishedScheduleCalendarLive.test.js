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
    /onUnmounted\(\(\) => \{\s*calendarStore\.stopLiveListeners\(\)/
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
