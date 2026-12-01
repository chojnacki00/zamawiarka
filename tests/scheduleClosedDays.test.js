import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import {
  assertClosedScheduleDaysHaveNoShifts,
  doesScheduleShiftOverlapClosedDate,
  filterDemandDayForClosedDates,
  formatScheduleClosedDatesSummary,
  normalizeScheduleClosedDateKeys
} from '../src/utils/scheduleClosedDays.js'
import {
  validateSchedulePeriodDemandCoverage
} from '../src/utils/schedulePeriodDemandLifecycle.js'
import {
  buildClosedDemandDaySnapshot
} from '../src/utils/schedulePlanningContext.js'
import {
  buildPublicScheduleDay
} from '../src/utils/schedulePublicProjection.js'
import { buildSchedulePdfModel } from '../src/utils/schedulePdf.js'
import {
  buildGeneratorApplicationPlan
} from '../src/utils/scheduleGeneratorApplication.js'

const require = createRequire(import.meta.url)
const { sanitizeModuleDocument } = require('../functions/backupDomain.js')

test('normalizuje wyłącznie zamknięte daty należące do grafiku', () => {
  assert.deepEqual(normalizeScheduleClosedDateKeys({
    dateFrom: '2026-12-01',
    dateTo: '2026-12-03',
    dateKeys: ['2026-12-03', '2026-11-30', '2026-12-01', '2026-12-03']
  }), ['2026-12-01', '2026-12-03'])
})

test('podsumowuje pusty wybór oraz ciągłe i rozdzielone zakresy zamknięcia', () => {
  assert.equal(formatScheduleClosedDatesSummary([]), 'Nie wybrano dni')
  assert.equal(formatScheduleClosedDatesSummary([
    '2027-01-04',
    '2027-01-05',
    '2027-01-06',
    '2027-01-07'
  ]), 'Wybrano 4 dni: 4–7 stycznia 2027')
  assert.equal(formatScheduleClosedDatesSummary([
    '2027-01-31',
    '2027-02-01',
    '2027-02-03'
  ]), 'Wybrano 3 dni: 31 stycznia–1 lutego 2027, 3 lutego 2027')
})

test('zamknięta doba blokuje nocną zmianę z poprzedniego dnia, ale nie zmianę kończącą się o północy', () => {
  assert.equal(doesScheduleShiftOverlapClosedDate({
    date: '2026-12-04',
    from: '18:00',
    to: '00:00',
    closedDateKeys: ['2026-12-05']
  }), false)
  assert.equal(doesScheduleShiftOverlapClosedDate({
    date: '2026-12-04',
    from: '18:00',
    to: '02:00',
    closedDateKeys: ['2026-12-05']
  }), true)
  assert.equal(doesScheduleShiftOverlapClosedDate({
    date: '2026-12-05',
    from: '22:00',
    to: '02:00',
    closedDateKeys: ['2026-12-05']
  }), true)
})

test('usuwa z zapotrzebowania zmiany nachodzące na zamknięty dzień', () => {
  const result = filterDemandDayForClosedDates({
    day: {
      date: '2026-12-04',
      slotsCount: 3,
      shiftGroups: [
        { id: 'day', from: '10:00', to: '18:00', slotsCount: 1 },
        { id: 'night', from: '20:00', to: '02:00', slotsCount: 2 }
      ]
    },
    closedDateKeys: ['2026-12-05']
  })

  assert.equal(result.slotsCount, 1)
  assert.deepEqual(result.shiftGroups.map(group => group.id), ['day'])
})

test('pomija zamknięte daty przy kontroli zapotrzebowania okresu', () => {
  const coverage = validateSchedulePeriodDemandCoverage({
    dateFrom: '2026-12-01',
    dateTo: '2026-12-02',
    periods: [],
    availabilityDays: [],
    ignoredDateKeys: ['2026-12-02']
  })

  assert.deepEqual(coverage.missingPeriodDates, ['2026-12-01'])
})

test('tworzy pusty zapis zapotrzebowania dla zamkniętego dnia', () => {
  assert.deepEqual(buildClosedDemandDaySnapshot('2026-12-02'), {
    date: '2026-12-02',
    modelId: null,
    modelName: 'Lokal nieczynny',
    modelVersionSnapshot: null,
    isClosed: true,
    slotsCount: 0,
    shiftGroups: []
  })
})

test('walidacja odrzuca zmianę w zamkniętym dniu', () => {
  assert.throws(() => assertClosedScheduleDaysHaveNoShifts([{
    date: '2026-12-05',
    isClosed: true,
    workingShifts: [{ id: 'shift', from: '10:00', to: '18:00' }]
  }]), /Lokal nieczynny/)
})

test('zastosowanie propozycji generatora nie może dodać pracy w zamkniętym dniu', () => {
  assert.throws(() => buildGeneratorApplicationPlan({
    sourceDays: [{
      id: '2026-12-05',
      date: '2026-12-05',
      isClosed: true,
      workingShifts: []
    }],
    proposalDays: [{
      id: '2026-12-05',
      date: '2026-12-05',
      isClosed: true,
      workingShifts: [{
        id: 'forbidden',
        positionId: 'waiter',
        from: '10:00',
        to: '18:00',
        employeeId: 'employee-1'
      }]
    }]
  }), /Lokal nieczynny/)
})

test('publikacja i PDF zachowują oznaczenie zamkniętego dnia', () => {
  const publicDay = buildPublicScheduleDay({
    day: {
      id: '2026-12-05',
      date: '2026-12-05',
      scheduleId: 'schedule-1',
      isClosed: true,
      publishedRevision: 1,
      publishedShifts: []
    },
    publishedAt: null
  })
  assert.equal(publicDay.isClosed, true)
  assert.deepEqual(publicDay.shifts, [])

  const model = buildSchedulePdfModel({
    schedule: {
      id: 'schedule-1',
      name: 'Grafik',
      dateFrom: '2026-12-05',
      dateTo: '2026-12-05'
    },
    days: [{
      id: '2026-12-05',
      date: '2026-12-05',
      isClosed: true,
      workingShifts: []
    }],
    employees: [],
    positions: [],
    groups: [],
    dateFrom: '2026-12-05',
    dateTo: '2026-12-05'
  })
  assert.equal(model.days[0].isClosed, true)
  assert.equal(model.hasVacancies, false)
})

test('starszy grafik bez pól zamknięcia pozostaje zwykłym otwartym grafikiem', () => {
  assert.deepEqual(normalizeScheduleClosedDateKeys({
    dateFrom: '2026-12-01',
    dateTo: '2026-12-02'
  }), [])

  const publicDay = buildPublicScheduleDay({
    day: {
      id: '2026-12-01',
      date: '2026-12-01',
      scheduleId: 'legacy-schedule',
      publishedRevision: 1,
      publishedShifts: []
    },
    publishedAt: null
  })
  assert.equal(publicDay.isClosed, false)

  const model = buildSchedulePdfModel({
    schedule: {
      id: 'legacy-schedule',
      name: 'Starszy grafik',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01'
    },
    days: [{
      id: '2026-12-01',
      date: '2026-12-01',
      workingShifts: []
    }],
    employees: [],
    positions: [],
    groups: [],
    dateFrom: '2026-12-01',
    dateTo: '2026-12-01'
  })
  assert.equal(model.days[0].isClosed, false)
})

test('backup zachowuje znacznik dnia i listę zamkniętych dat', () => {
  assert.deepEqual(sanitizeModuleDocument('schedules', {
    closedDateKeys: ['2026-12-05']
  }), { closedDateKeys: ['2026-12-05'] })
  assert.deepEqual(sanitizeModuleDocument('scheduleDays', {
    date: '2026-12-05',
    isClosed: true,
    workingShifts: []
  }), {
    date: '2026-12-05',
    isClosed: true,
    workingShifts: []
  })
})

test('kreator, widoki grafiku i PDF pokazują oraz zapisują zamknięte dni', async () => {
  const [creationView, workspaceView, calendarView, pdfExport, store] = await Promise.all([
    readFile(new URL('../src/views/grafik/GrafikTworzenieView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/grafik/GrafikRoboczyView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/grafik/GrafikKalendarzZmianView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/schedulePdfExport.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/scheduleDraftsStore.js', import.meta.url), 'utf8')
  ])

  assert.match(creationView, /Lokal nieczynny/)
  assert.doesNotMatch(creationView, /schedule-closed-day-option/)
  assert.match(creationView, /showClosedDatesModal/)
  assert.match(creationView, /Wyczyść wybór/)
  assert.match(creationView, /closedDateKeys: closedDateKeys\.value/)
  assert.match(workspaceView, /day\.isClosed/)
  assert.match(calendarView, /published-closed-label/)
  assert.match(pdfExport, /Lokal nieczynny/)
  assert.match(store, /isClosed: day\.isClosed === true/)
  assert.match(store, /assertScheduleShiftAllowed/)
})
