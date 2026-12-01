import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyAvailabilityPeriodDeletion,
  buildAvailabilityEntryCleanup,
  buildAvailabilityPeriodDeletePlan,
  buildEmployeeAvailabilityWrite,
  buildManagerAvailabilityRemoval,
  buildManagerAvailabilityWrite,
  canEditAvailabilityDate,
  findAvailabilityPeriodForDate,
  getAvailabilityDocumentId,
  getAvailabilityEntriesForDate,
  getAvailabilityEntry,
  getManagerAvailabilityRemovalDateKeys,
  isDateInAvailabilityPeriod,
  removeAvailabilityEntry
} from '../src/utils/scheduleAvailability.js'
import { getScheduleRangeConflicts } from '../src/utils/scheduleCreationValidation.js'

const period = (overrides = {}) => ({
  id: 'period-1',
  dateFrom: '2027-01-02',
  dateTo: '2027-01-31',
  status: 'open',
  blockedDates: [],
  ...overrides
})

const entry = (overrides = {}) => ({
  id: 'employee-1_2027-01-15',
  employeeId: 'employee-1',
  date: '2027-01-15',
  periodId: 'period-1',
  employeeEntry: { type: 'partial' },
  ...overrides
})

const isEffectivelyOpen = item => item.status === 'open'

test('ID dyspozycji zależy wyłącznie od pracownika i daty', () => {
  assert.equal(
    getAvailabilityDocumentId('employee-1', '2027-01-15'),
    'employee-1_2027-01-15'
  )
})

test('wpis managera korzysta z tego samego ID i zachowuje wpis pracownika', () => {
  const employeeEntry = {
    type: 'preferred_off',
    note: 'Prośba pracownika'
  }
  const enteredAt = 'timestamp-testowy'
  const write = buildManagerAvailabilityWrite({
    employeeId: 'employee-1',
    dateKey: '2027-01-15',
    periodId: null,
    type: 'partial',
    timeFrom: '10:00',
    timeTo: '16:00',
    note: '  Zmiana managera  ',
    editorId: 'manager-1',
    editorName: 'Anna Manager',
    enteredAt,
    employeeEntry
  })

  assert.equal(write.documentId, 'employee-1_2027-01-15')
  assert.equal(write.data.periodId, null)
  assert.equal(write.data.effectiveSource, 'manager')
  assert.equal(write.data.note, 'Zmiana managera')
  assert.equal(write.data.managerEntry.timeFrom, '10:00')
  assert.equal(write.data.managerEntry.timeTo, '16:00')
  assert.strictEqual(write.data.employeeEntry, employeeEntry)
})

test('wpis pracownika zachowuje nadrzędną dyspozycję managera', () => {
  const managerEntry = {
    periodId: 'old-period',
    type: 'unavailable',
    enteredByName: 'Manager'
  }
  const write = buildEmployeeAvailabilityWrite({
    employeeId: 'employee-1',
    dateKey: '2027-01-15',
    periodId: 'new-period',
    type: 'full',
    editorName: 'Pracownik',
    enteredAt: 'timestamp-testowy',
    managerEntry
  })

  assert.equal(write.action, 'set')
  assert.equal(write.data.effectiveSource, 'manager')
  assert.equal(write.data.type, 'unavailable')
  assert.equal(write.data.employeeEntry.type, 'full')
  assert.equal(write.data.employeeEntry.periodId, 'new-period')
  assert.strictEqual(write.data.managerEntry, managerEntry)
})

test('pełna dyspozycja bez notatki usuwa własny zapis pracownika', () => {
  const write = buildEmployeeAvailabilityWrite({
    employeeId: 'employee-1',
    dateKey: '2027-01-15',
    periodId: 'new-period',
    type: 'full',
    editorName: 'Pracownik',
    enteredAt: 'timestamp-testowy'
  })

  assert.deepEqual(write, {
    documentId: 'employee-1_2027-01-15',
    action: 'delete',
    data: null
  })
})

test('czyszczenie jednej warstwy przywraca drugą jako obowiązującą', () => {
  const deletedField = Symbol('deleted-field')
  const employeeEntry = {
    periodId: 'period-employee',
    type: 'partial',
    timeFrom: '10:00',
    timeTo: '18:00',
    note: 'wpis pracownika'
  }
  const managerEntry = {
    periodId: 'period-manager',
    type: 'unavailable',
    note: 'poprawka managera'
  }
  const entry = { employeeEntry, managerEntry }

  const withoutEmployee = buildAvailabilityEntryCleanup({
    entry,
    clearEmployeeEntries: true,
    deletedField,
    updatedAt: 'timestamp-testowy'
  })
  assert.equal(withoutEmployee.type, 'update')
  assert.equal(withoutEmployee.data.effectiveSource, 'manager')
  assert.equal(withoutEmployee.data.type, 'unavailable')
  assert.strictEqual(withoutEmployee.data.employeeEntry, deletedField)

  const withoutManager = buildAvailabilityEntryCleanup({
    entry,
    clearManagerEntries: true,
    deletedField,
    updatedAt: 'timestamp-testowy'
  })
  assert.equal(withoutManager.type, 'update')
  assert.equal(withoutManager.data.effectiveSource, 'employee')
  assert.equal(withoutManager.data.type, 'partial')
  assert.equal(withoutManager.data.timeFrom, '10:00')
  assert.strictEqual(withoutManager.data.managerEntry, deletedField)
})

test('czyszczenie obu warstw usuwa dokument dyspozycji', () => {
  assert.deepEqual(buildAvailabilityEntryCleanup({
    entry: {
      employeeEntry: { type: 'full' },
      managerEntry: { type: 'unavailable' }
    },
    clearEmployeeEntries: true,
    clearManagerEntries: true
  }), { type: 'delete' })
})

test('usunięcie wpisu managera przywraca pełny wpis pracownika', () => {
  const employeeEntry = {
    periodId: 'period-employee',
    type: 'partial',
    timeFrom: '09:00',
    timeTo: '15:30',
    note: 'Wpis pracownika'
  }
  const removal = buildManagerAvailabilityRemoval({
    entry: {
      employeeId: 'employee-1',
      date: '2027-01-15',
      periodId: 'period-manager',
      type: 'unavailable',
      effectiveSource: 'manager',
      employeeEntry,
      managerEntry: { type: 'unavailable' }
    },
    updatedAt: 'timestamp-testowy'
  })

  assert.equal(removal.type, 'set')
  assert.deepEqual(removal.data, {
    employeeId: 'employee-1',
    date: '2027-01-15',
    periodId: 'period-employee',
    type: 'partial',
    timeFrom: '09:00',
    timeTo: '15:30',
    note: 'Wpis pracownika',
    effectiveSource: 'employee',
    employeeEntry,
    updatedAt: 'timestamp-testowy'
  })
})

test('usunięcie wpisu managera usuwa dokument bez wpisu pracownika i pomija puste dni', () => {
  assert.deepEqual(buildManagerAvailabilityRemoval({
    entry: {
      employeeId: 'employee-1',
      date: '2027-01-16',
      managerEntry: { type: 'unavailable' }
    },
    updatedAt: 'timestamp-testowy'
  }), { type: 'delete' })

  assert.equal(buildManagerAvailabilityRemoval({
    entry: {
      employeeId: 'employee-1',
      date: '2027-01-17',
      employeeEntry: { type: 'preferred_off' }
    },
    updatedAt: 'timestamp-testowy'
  }), null)
})

test('wielodniowy wybór obejmuje wyłącznie zaznaczone dni z wpisem managera', () => {
  assert.deepEqual(getManagerAvailabilityRemovalDateKeys({
    dateKeys: [
      '2027-01-17',
      '2027-01-15',
      '2027-01-16',
      '2027-01-15'
    ],
    recordsByDate: {
      '2027-01-15': { managerEntry: { type: 'unavailable' } },
      '2027-01-16': { employeeEntry: { type: 'preferred_off' } },
      '2027-01-17': { managerEntry: { type: 'partial' } },
      '2027-01-18': { managerEntry: { type: 'unavailable' } }
    }
  }), ['2027-01-15', '2027-01-17'])
})

test('usunięcie pustego okresu usuwa wyłącznie okres', () => {
  const state = applyAvailabilityPeriodDeletion({
    periods: [period()],
    availabilityEntries: [],
    versionDocuments: [],
    schedules: []
  }, 'period-1')

  assert.deepEqual(state.periods, [])
  assert.deepEqual(state.availabilityEntries, [])
  assert.deepEqual(state.versionDocuments, [])
  assert.deepEqual(state.schedules, [])
  assert.deepEqual(buildAvailabilityPeriodDeletePlan('period-1'), [{
    collectionName: 'grafik_okresy_dyspozycji',
    documentId: 'period-1'
  }])
})

test('usunięcie okresu zachowuje dyspozycje, wersje i grafik', () => {
  const availabilityEntries = [entry()]
  const versionDocuments = [{ date: '2027-01-15', version: 4 }]
  const schedules = [{ id: 'schedule-1' }]
  const state = applyAvailabilityPeriodDeletion({
    periods: [period()],
    availabilityEntries,
    versionDocuments,
    schedules
  }, 'period-1')

  assert.deepEqual(state.periods, [])
  assert.strictEqual(state.availabilityEntries, availabilityEntries)
  assert.strictEqual(state.versionDocuments, versionDocuments)
  assert.strictEqual(state.schedules, schedules)
  assert.equal(state.availabilityEntries[0].periodId, 'period-1')
})

test('wpis managera spoza okresu pozostaje widoczny niezależnie od okresów', () => {
  const managerEntry = entry({
    id: 'employee-1_2027-01-01',
    date: '2027-01-01',
    periodId: null,
    employeeEntry: undefined,
    managerEntry: { type: 'unavailable' }
  })
  const entries = [managerEntry]

  assert.strictEqual(getAvailabilityEntry({
    entries,
    employeeId: 'employee-1',
    dateKey: '2027-01-01'
  }), managerEntry)

  const state = applyAvailabilityPeriodDeletion({
    periods: [period()],
    availabilityEntries: entries
  }, 'period-1')

  assert.strictEqual(state.availabilityEntries[0], managerEntry)
})

test('wpis managera w zakresie nowego okresu jest widoczny bez przepisywania', () => {
  const managerEntry = entry({
    periodId: null,
    employeeEntry: undefined,
    managerEntry: { type: 'preferred_off' }
  })

  assert.equal(isDateInAvailabilityPeriod(period(), managerEntry.date), true)
  assert.strictEqual(getAvailabilityEntriesForDate(
    [managerEntry],
    '2027-01-15'
  )[0], managerEntry)
  assert.equal(managerEntry.periodId, null)
})

test('zamknięcie okresu zachowuje wpis, ale blokuje edycję pracownika', () => {
  const entries = [entry()]
  const closedPeriod = period({ status: 'closed' })

  assert.strictEqual(getAvailabilityEntry({
    entries,
    employeeId: 'employee-1',
    dateKey: '2027-01-15'
  }), entries[0])
  assert.equal(canEditAvailabilityDate({
    periods: [closedPeriod],
    dateKey: '2027-01-15',
    isEffectivelyOpen
  }), false)
})

test('usunięcie okresu zachowuje wpis i blokuje edycję pracownika', () => {
  const entries = [entry()]
  const state = applyAvailabilityPeriodDeletion({
    periods: [period()],
    availabilityEntries: entries
  }, 'period-1')

  assert.strictEqual(state.availabilityEntries, entries)
  assert.equal(canEditAvailabilityDate({
    periods: state.periods,
    dateKey: '2027-01-15',
    isEffectivelyOpen
  }), false)
})

test('manager może edytować datę bez okresu', () => {
  assert.equal(canEditAvailabilityDate({
    periods: [],
    dateKey: '2027-01-15',
    isManager: true,
    isEffectivelyOpen
  }), true)
})

test('nowy otwarty okres ponownie udostępnia zachowaną dyspozycję', () => {
  const preservedEntry = entry({ periodId: 'deleted-period' })
  const newPeriod = period({ id: 'period-2' })

  assert.strictEqual(getAvailabilityEntry({
    entries: [preservedEntry],
    employeeId: 'employee-1',
    dateKey: '2027-01-15'
  }), preservedEntry)
  assert.equal(canEditAvailabilityDate({
    periods: [newPeriod],
    dateKey: '2027-01-15',
    isEffectivelyOpen
  }), true)
})

test('ręczne usunięcie dyspozycji usuwa tylko wskazanego pracownika i dzień', () => {
  const entries = [
    entry(),
    entry({
      id: 'employee-2_2027-01-15',
      employeeId: 'employee-2'
    }),
    entry({
      id: 'employee-1_2027-01-16',
      date: '2027-01-16'
    })
  ]

  const result = removeAvailabilityEntry({
    entries,
    employeeId: 'employee-1',
    dateKey: '2027-01-15'
  })

  assert.deepEqual(result.map(item => item.id), [
    'employee-2_2027-01-15',
    'employee-1_2027-01-16'
  ])
})

test('dyspozycja bez periodId jest poprawnie odczytywana', () => {
  const item = entry({ periodId: undefined })

  assert.strictEqual(getAvailabilityEntry({
    entries: [item],
    employeeId: 'employee-1',
    dateKey: '2027-01-15'
  }), item)
})

test('pierwszy i ostatni dzień należą do okresu', () => {
  assert.equal(isDateInAvailabilityPeriod(period(), '2027-01-02'), true)
  assert.equal(isDateInAvailabilityPeriod(period(), '2027-01-31'), true)
  assert.equal(findAvailabilityPeriodForDate({
    periods: [period()],
    dateKey: '2027-01-31'
  })?.id, 'period-1')
})

test('otwarcie okresu nachodzącego na grafik nadal jest konfliktem', () => {
  assert.equal(getScheduleRangeConflicts({
    schedules: [{
      id: 'schedule-1',
      dateFrom: '2027-01-10',
      dateTo: '2027-01-20'
    }],
    dateFrom: '2027-01-02',
    dateTo: '2027-01-31'
  }).length, 1)
})
