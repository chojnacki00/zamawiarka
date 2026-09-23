import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDemandModelSnapshot,
  buildOpenedPeriodDaySnapshots,
  buildPeriodDeletionPreview,
  findAvailabilityPeriodRangeConflicts,
  findDemandModelPeriodDependencies,
  getAllPeriodDeletionOptions,
  getAvailabilityEntryAfterPeriodDeletion,
  getDefaultPeriodDeletionOptions,
  getDemandModelFromDaySnapshot,
  hasAvailabilityPeriodBeenOpened,
  validateSchedulePeriodDemandCoverage
} from '../src/utils/schedulePeriodDemandLifecycle.js'

const model = (overrides = {}) => ({
  id: 'model-1',
  name: 'Standard',
  active: true,
  version: 4,
  days: {
    monday: [{
      id: 'vacancy-1',
      positionId: 'position-1',
      from: '08:00',
      to: '16:00',
      requiredPeople: 2
    }]
  },
  ...overrides
})

const period = (overrides = {}) => ({
  id: 'period-1',
  name: 'Październik',
  dateFrom: '2026-10-05',
  dateTo: '2026-10-06',
  status: 'closed',
  demandModelId: 'model-1',
  periodRevision: 1,
  ...overrides
})

test('pierwsze otwarcie materializuje pełny i niezależny snapshot każdego dnia', () => {
  const sourceModel = model()
  const days = buildOpenedPeriodDaySnapshots({
    period: period({ status: 'draft', periodRevision: undefined }),
    demandModel: sourceModel,
    positions: [{
      id: 'position-1',
      nazwa: 'Kuchnia',
      scheduleColor: '#ef4444'
    }]
  })

  assert.equal(days.length, 2)
  assert.equal(days[0].periodId, 'period-1')
  assert.equal(days[0].periodRevision, 1)
  assert.equal(days[0].demandModelSnapshotSchemaVersion, 1)
  assert.equal(
    days[0].demandModelSnapshot.days.monday[0].positionNameSnapshot,
    'Kuchnia'
  )

  sourceModel.days.monday[0].from = '12:00'
  assert.equal(days[0].demandModelSnapshot.days.monday[0].from, '08:00')
})

test('snapshot modelu odrzuca niekompletny szablon', () => {
  assert.throws(
    () => buildDemandModelSnapshot({ id: 'model-1' }),
    /niekompletny/
  )
})

test('używany model jest blokowany przez okres w dowolnym statusie', () => {
  const dependencies = findDemandModelPeriodDependencies({
    modelId: 'model-1',
    periods: [
      period({ id: 'draft', status: 'draft' }),
      period({ id: 'open', status: 'open' }),
      period({ id: 'closed', status: 'closed' }),
      period({ id: 'other', demandModelId: 'model-2' })
    ]
  })

  assert.deepEqual(dependencies.map(item => item.id), [
    'draft',
    'open',
    'closed'
  ])
})

test('usunięcie nigdy nieotwartego szkicu zwalnia zależność modelu', () => {
  const periods = [
    period({
      id: 'draft',
      status: 'draft',
      periodRevision: null,
      firstOpenedAt: null
    })
  ]

  assert.equal(findDemandModelPeriodDependencies({
    modelId: 'model-1',
    periods
  }).length, 1)
  assert.equal(findDemandModelPeriodDependencies({
    modelId: 'model-1',
    periods: periods.filter(item => item.id !== 'draft')
  }).length, 0)
})

test('okresy nie mogą nakładać się niezależnie od statusu, ale mogą być sąsiadujące', () => {
  const periods = [
    period({ id: 'draft', dateFrom: '2026-10-01', dateTo: '2026-10-05', status: 'draft' }),
    period({ id: 'open', dateFrom: '2026-10-06', dateTo: '2026-10-10', status: 'open' }),
    period({ id: 'closed', dateFrom: '2026-10-11', dateTo: '2026-10-15', status: 'closed' })
  ]

  assert.deepEqual(findAvailabilityPeriodRangeConflicts({
    periods,
    dateFrom: '2026-10-05',
    dateTo: '2026-10-11'
  }).map(item => item.id), ['draft', 'open', 'closed'])

  assert.deepEqual(findAvailabilityPeriodRangeConflicts({
    periods,
    dateFrom: '2026-10-16',
    dateTo: '2026-10-20'
  }), [])

  assert.deepEqual(findAvailabilityPeriodRangeConflicts({
    periods,
    dateFrom: '2026-10-01',
    dateTo: '2026-10-05',
    excludedPeriodId: 'draft'
  }), [])
})

test('trwałe pola okresu rozróżniają nigdy nieotwarty szkic od wcześniejszego otwarcia', () => {
  assert.equal(hasAvailabilityPeriodBeenOpened(period({
    status: 'draft',
    periodRevision: null,
    firstOpenedAt: null,
    openedAt: null,
    demandModelSnapshot: null
  })), false)
  assert.equal(hasAvailabilityPeriodBeenOpened(period({
    status: 'closed',
    periodRevision: null
  })), true)
  assert.equal(hasAvailabilityPeriodBeenOpened(period({
    status: 'draft',
    periodRevision: 1
  })), true)
  assert.equal(hasAvailabilityPeriodBeenOpened(period({
    status: 'draft',
    firstOpenedAt: { seconds: 1 }
  })), true)
})

test('podgląd usuwania rozdziela wpisy pracownika, managera i poprawki', () => {
  const preview = buildPeriodDeletionPreview({
    period: period(),
    daySnapshots: [
      { date: '2026-10-05', periodId: 'period-1' },
      { date: '2026-10-06', sourcePeriodId: 'period-1' },
      { date: '2026-10-05', periodId: 'other' }
    ],
    availabilityEntries: [
      { date: '2026-10-05', employeeEntry: { type: 'full' } },
      { date: '2026-10-05', managerEntry: { type: 'unavailable' } },
      {
        date: '2026-10-06',
        employeeEntry: { type: 'full' },
        managerEntry: { type: 'partial' }
      },
      { date: '2026-11-01', employeeEntry: { type: 'full' } }
    ]
  })

  assert.deepEqual(preview.counts, {
    period: 1,
    daySnapshots: 2,
    employeeEntries: 2,
    managerEntries: 1,
    managerCorrections: 1
  })
})

test('modal usuwania ma bezpieczne wartości domyślne i akcję zaznacz wszystko', () => {
  assert.deepEqual(getDefaultPeriodDeletionOptions(), {
    employeeEntries: true,
    managerEntries: false,
    managerCorrections: false
  })
  assert.deepEqual(getAllPeriodDeletionOptions(), {
    employeeEntries: true,
    managerEntries: true,
    managerCorrections: true
  })
})

test('opcjonalne kategorie usuwania działają niezależnie', () => {
  const correction = {
    employeeEntry: { type: 'full', note: 'pracownik' },
    managerEntry: { type: 'partial', timeFrom: '10:00', timeTo: '14:00' }
  }

  assert.equal(getAvailabilityEntryAfterPeriodDeletion({
    entry: correction,
    removeEmployeeEntries: false,
    removeManagerCorrections: true
  }).data.effectiveSource, 'employee')

  assert.equal(getAvailabilityEntryAfterPeriodDeletion({
    entry: correction,
    removeEmployeeEntries: true,
    removeManagerCorrections: false
  }).data.effectiveSource, 'manager')

  assert.equal(getAvailabilityEntryAfterPeriodDeletion({
    entry: correction,
    removeEmployeeEntries: true,
    removeManagerCorrections: true
  }).action, 'delete')
})

test('kreator akceptuje kilka zamkniętych okresów z kompletnymi snapshotami', () => {
  const firstPeriod = period({ dateFrom: '2026-10-05', dateTo: '2026-10-05' })
  const secondPeriod = period({
    id: 'period-2',
    dateFrom: '2026-10-06',
    dateTo: '2026-10-06',
    periodRevision: 3
  })
  const firstDay = buildOpenedPeriodDaySnapshots({
    period: firstPeriod,
    demandModel: model(),
    periodRevision: 1
  })[0]
  const secondDay = buildOpenedPeriodDaySnapshots({
    period: secondPeriod,
    demandModel: model(),
    periodRevision: 3
  })[0]

  const result = validateSchedulePeriodDemandCoverage({
    dateFrom: '2026-10-05',
    dateTo: '2026-10-06',
    periods: [firstPeriod, secondPeriod],
    availabilityDays: [firstDay, secondDay]
  })

  assert.equal(result.isValid, true)
})

test('kreator rozróżnia brak, szkic, otwarty okres i niespójny snapshot', () => {
  const openPeriod = period({
    id: 'open',
    dateFrom: '2026-10-06',
    dateTo: '2026-10-06',
    status: 'open',
    closesAt: { toMillis: () => Date.UTC(2026, 9, 20) }
  })
  const result = validateSchedulePeriodDemandCoverage({
    dateFrom: '2026-10-04',
    dateTo: '2026-10-07',
    periods: [
      period({
        id: 'draft',
        dateFrom: '2026-10-05',
        dateTo: '2026-10-05',
        status: 'draft',
        periodRevision: null
      }),
      openPeriod,
      period({
        id: 'closed',
        dateFrom: '2026-10-07',
        dateTo: '2026-10-07'
      })
    ],
    availabilityDays: [{
      date: '2026-10-07',
      periodId: 'wrong',
      periodRevision: 1,
      demandModelId: 'model-1',
      demandModelSnapshotSchemaVersion: 1,
      demandModelSnapshot: model()
    }],
    nowMs: Date.UTC(2026, 9, 1)
  })

  assert.deepEqual(result.missingPeriodDates, ['2026-10-04'])
  assert.deepEqual(result.unopenedPeriodDates, ['2026-10-05'])
  assert.deepEqual(result.openPeriodDates, ['2026-10-06'])
  assert.deepEqual(result.inconsistentSnapshotDates, ['2026-10-07'])
})

test('kreator odrzuca brak snapshotu zamiast sięgać po żywy szablon', () => {
  const result = validateSchedulePeriodDemandCoverage({
    dateFrom: '2026-10-05',
    dateTo: '2026-10-05',
    periods: [period({ dateTo: '2026-10-05' })],
    availabilityDays: [{
      date: '2026-10-05',
      demandModelId: 'model-1',
      periodId: 'period-1',
      periodRevision: 1
    }]
  })

  assert.deepEqual(result.missingSnapshotDates, ['2026-10-05'])
})

test('model dla grafiku jest odtwarzany wyłącznie ze snapshotu dnia', () => {
  const [day] = buildOpenedPeriodDaySnapshots({
    period: period({ dateTo: '2026-10-05' }),
    demandModel: model()
  })
  const restored = getDemandModelFromDaySnapshot(day)

  assert.equal(restored.id, 'model-1')
  assert.equal(restored.days.monday[0].requiredPeople, 2)
})

test('usunięcie okresu i żywego modelu nie zmienia przygotowanego grafiku', () => {
  const sourceModel = model()
  const sourcePeriod = period({ dateTo: '2026-10-05' })
  const [day] = buildOpenedPeriodDaySnapshots({
    period: sourcePeriod,
    demandModel: sourceModel
  })
  const scheduleSnapshot = {
    demand: getDemandModelFromDaySnapshot(day),
    workingShifts: [{ id: 'shift-1', employeeId: 'employee-1' }]
  }

  sourceModel.days = {}
  sourcePeriod.demandModelId = null

  assert.equal(scheduleSnapshot.demand.days.monday[0].from, '08:00')
  assert.deepEqual(scheduleSnapshot.workingShifts, [{
    id: 'shift-1',
    employeeId: 'employee-1'
  }])
})
