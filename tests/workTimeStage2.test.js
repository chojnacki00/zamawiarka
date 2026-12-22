import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import {
  buildWorkTimeHistoryRange,
  formatWorkTimeDateTime,
  formatWorkTimeDuration,
  getCurrentWorkTimeMonthRange,
  getWorkTimeMonthEndDate,
  localDateTimeToMillis,
  normalizeWorkTimeClockInput,
  workTimeEntrySpansLocalDates
} from '../src/utils/workTime.js'

const requireFromFunctions = createRequire(new URL('../functions/package.json', import.meta.url))
const { MODULE_DEFINITIONS } = requireFromFunctions('./backupDomain.js')

test('czas faktyczny nie jest zaokrąglany', () => {
  assert.equal(formatWorkTimeDuration(3_661_999), '1 godz. 01 min 01 s')
  assert.equal(formatWorkTimeDuration(0), '0 godz. 00 min 00 s')
})

test('prezentacja używa strefy restauracji i uwzględnia zmianę czasu', () => {
  const before = formatWorkTimeDateTime(Date.UTC(2026, 2, 29, 0, 30), 'Europe/Warsaw')
  const after = formatWorkTimeDateTime(Date.UTC(2026, 2, 29, 1, 30), 'Europe/Warsaw')
  assert.match(before, /01:30:00/)
  assert.match(after, /03:30:00/)
})

test('praca przez północ jest rozpoznawana według strefy restauracji', () => {
  assert.equal(workTimeEntrySpansLocalDates({
    startedAtMillis: Date.UTC(2026, 11, 7, 22, 30),
    endedAtMillis: Date.UTC(2026, 11, 8, 0, 30),
    restaurantTimeZone: 'Europe/Warsaw'
  }), true)
})

test('backup v3 nie obejmuje ani nie usuwa kolekcji Czasu pracy', () => {
  const collections = Object.values(MODULE_DEFINITIONS)
    .map(definition => definition.collection)
    .filter(Boolean)
  assert.equal(collections.some(name => /workTime/i.test(name)), false)
})

test('interfejs wymaga potwierdzenia i oferuje audytowane korekty', async () => {
  const registration = await readFile(new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url), 'utf8')
  const history = await readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8')
  assert.match(registration, /AppConfirmationDialog/)
  assert.match(registration, /Rozpocznij pracę/)
  assert.match(registration, /Zakończ pracę/)
  assert.match(history, /WorkTimeEntryEditor/)
  assert.match(history, /Pokaż szczegóły wpisu/)
  assert.match(history, /Potwierdź zapis/)
  assert.match(history, /aria-label="Anuluj wpis"/)
  assert.doesNotMatch(history, /Pokaż anulowane/)
  assert.match(history, /Pokaż starsze wpisy/)
})

test('utrata uprawnienia i zmiana sesji czyszczą stan Czasu pracy', async () => {
  const cleanup = await readFile(new URL('../src/utils/businessSessionCleanup.js', import.meta.url), 'utf8')
  const store = await readFile(new URL('../src/stores/workTimeStore.js', import.meta.url), 'utf8')
  assert.match(cleanup, /useWorkTimeStore\(\)\.clearSensitiveData\(\)/)
  assert.match(cleanup, /can_use_work_time/)
  assert.match(store, /currentContextKey\(\) !== contextKey/)
  assert.match(store, /if \(isAccessError\(error\)\) clearSensitiveData\(\)/)
})

test('callable Czasu pracy są na listach wdrożenia i transportu', async () => {
  const deployment = await import('../scripts/firebaseDevelopmentDeployment.mjs')
  const transport = await import('../scripts/firebaseDevelopmentCallableAccess.mjs')
  const names = [
    'listWorkTimeEmployees',
    'getOwnWorkTimeState',
    'startOwnWorkTime',
    'endOwnWorkTime',
    'listOwnWorkTimeHistory',
    'correctWorkTimeEntry',
    'addMissingWorkTimeEntry',
    'cancelWorkTimeEntry'
  ]
  names.forEach(name => {
    assert.ok(deployment.DEVELOPMENT_FIREBASE_FUNCTIONS.includes(name))
    assert.ok(transport.DEVELOPMENT_FIREBASE_MANAGED_CALLABLES.includes(name))
  })
})

test('filtr miesiąca respektuje strefę, zmianę czasu i zapis 1630', () => {
  assert.equal(normalizeWorkTimeClockInput('1630'), '16:30')
  assert.equal(normalizeWorkTimeClockInput('24:00'), '24:00')
  const spring = localDateTimeToMillis({
    date: '2026-03-29',
    time: '03:30',
    timeZone: 'Europe/Warsaw'
  })
  assert.equal(new Date(spring).toISOString(), '2026-03-29T01:30:00.000Z')
  assert.equal(localDateTimeToMillis({
    date: '2026-03-29',
    time: '02:30',
    timeZone: 'Europe/Warsaw'
  }), null)
  const month = getCurrentWorkTimeMonthRange(
    'Europe/Warsaw',
    Date.UTC(2026, 2, 15, 12)
  )
  assert.equal(month.dateFrom, '2026-03-01')
  assert.equal(month.dateTo, '2026-03-31')
  assert.equal(month.timeTo, '23:59')
  assert.equal(month.includeCancelled, true)
  assert.equal(getWorkTimeMonthEndDate('2028-02-10'), '2028-02-29')
  assert.equal(getWorkTimeMonthEndDate('2027-02-10'), '2027-02-28')
  assert.equal(new Date(month.rangeEndMillis).toISOString(), '2026-03-31T22:00:00.000Z')

  const endMinute = buildWorkTimeHistoryRange({
    dateFrom: '2026-12-31',
    timeFrom: '23:00',
    dateTo: '2026-12-31',
    timeTo: '23:59',
    timeZone: 'Europe/Warsaw'
  })
  assert.equal(new Date(endMinute.rangeEndMillis).toISOString(), '2026-12-31T23:00:00.000Z')
  assert.ok(Date.UTC(2026, 11, 31, 22, 59, 59, 999) < endMinute.rangeEndMillis)
})
