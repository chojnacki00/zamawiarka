import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describeSettlementPeriod,
  getNextSettlementPeriod,
  getPreviousSettlementPeriod,
  getSettlementPeriodContainingDate,
  isSettlementPeriodStartInFuture,
  isSettlementPeriodUnit,
  normalizeSettlementPeriodConfig,
  normalizeSettlementPeriodStartInput,
  resolveEmployeeSettlementPeriods,
  settlementPeriodRangeStartsBeforeFirstCycle,
  splitDateRangeBySettlementPeriods,
  updateSettlementPeriodConfiguration
} from '../src/domain/scheduleGenerator/settlementPeriods.js'
import {
  createDefaultEmploymentProfile
} from '../src/stores/scheduleEmploymentProfilesStore.js'

test('domyślny profil ma jednomiesięczny okres kalendarzowy', () => {
  assert.deepEqual(createDefaultEmploymentProfile().settlementPeriod, {
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: null
  })
})

test('jednostka day nie należy do modelu i jest normalizowana do month', () => {
  assert.equal(isSettlementPeriodUnit('day'), false)
  assert.deepEqual(normalizeSettlementPeriodConfig({
    applies: true,
    amount: 3,
    unit: 'day',
    startDate: '2026-09-12'
  }), {
    applies: true,
    amount: 3,
    unit: 'month',
    startDate: '2026-09-01'
  })
})

test('formularz miesiąca zapisuje pierwszy dzień wybranego miesiąca', () => {
  assert.equal(normalizeSettlementPeriodStartInput({
    unit: 'month',
    value: '2027-02'
  }), '2027-02-01')
  assert.equal(normalizeSettlementPeriodStartInput({
    unit: 'month',
    value: ''
  }), null)
  assert.deepEqual(normalizeSettlementPeriodConfig({
    applies: true,
    amount: 2,
    unit: 'month',
    startDate: '2027-02'
  }), {
    applies: true,
    amount: 2,
    unit: 'month',
    startDate: '2027-02-01'
  })
  assert.equal(normalizeSettlementPeriodStartInput({
    unit: 'month',
    value: '2012-04'
  }), '2012-04-01')
})

test('formularz tygodni zachowuje dokładnie wybrany dzień', () => {
  assert.equal(normalizeSettlementPeriodStartInput({
    unit: 'week',
    value: '2026-09-03'
  }), '2026-09-03')
  assert.equal(normalizeSettlementPeriodStartInput({
    unit: 'week',
    value: ''
  }), null)
})

test('przyszły początek cyklu wymaga potwierdzenia zapisu', () => {
  const weekly = {
    applies: true,
    amount: 2,
    unit: 'week',
    startDate: '2026-10-01'
  }
  assert.equal(
    isSettlementPeriodStartInFuture(weekly, '2026-09-30'),
    true
  )
  assert.equal(
    isSettlementPeriodStartInFuture(weekly, '2026-10-01'),
    false
  )
  assert.equal(
    isSettlementPeriodStartInFuture(weekly, '2026-10-02'),
    false
  )

  const monthly = {
    applies: true,
    amount: 2,
    unit: 'month',
    startDate: '2027-02-01'
  }
  assert.equal(
    isSettlementPeriodStartInFuture(monthly, '2027-01-31'),
    true
  )
  assert.equal(
    isSettlementPeriodStartInFuture(monthly, '2027-02-01'),
    false
  )
})

test('pojedynczy tydzień i miesiąc nie wymagają potwierdzenia przyszłego początku', () => {
  assert.equal(isSettlementPeriodStartInFuture({
    applies: true,
    amount: 1,
    unit: 'week',
    startDate: '2099-01-01'
  }, '2026-09-20'), false)
  assert.equal(isSettlementPeriodStartInFuture({
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: '2099-01-01'
  }, '2026-09-20'), false)
})

test('generator nie wylicza cykli wstecz przed zadeklarowanym początkiem', () => {
  const config = {
    applies: true,
    amount: 2,
    unit: 'week',
    startDate: '2026-10-01'
  }
  assert.equal(settlementPeriodRangeStartsBeforeFirstCycle({
    config,
    dateFrom: '2026-09-30'
  }), true)
  assert.equal(
    getSettlementPeriodContainingDate(config, '2026-09-30'),
    null
  )
  assert.deepEqual(splitDateRangeBySettlementPeriods({
    config,
    dateFrom: '2026-09-30',
    dateTo: '2026-10-10'
  }), [])
})

test('jeden miesiąc w styczniu obejmuje cały miesiąc kalendarzowy', () => {
  assert.deepEqual(getSettlementPeriodContainingDate({
    applies: true,
    amount: 1,
    unit: 'month'
  }, '2026-01-17'), {
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: null,
    dateFrom: '2026-01-01',
    dateTo: '2026-01-31'
  })
})

test('luty zwykłego roku kończy się 28 dnia', () => {
  const period = getSettlementPeriodContainingDate({
    applies: true,
    amount: 1,
    unit: 'month'
  }, '2025-02-14')
  assert.equal(period.dateTo, '2025-02-28')
})

test('luty roku przestępnego kończy się 29 dnia', () => {
  const period = getSettlementPeriodContainingDate({
    applies: true,
    amount: 1,
    unit: 'month'
  }, '2024-02-14')
  assert.equal(period.dateTo, '2024-02-29')
})

test('zakres od 20 września do 15 października dzieli się na dwa miesiące', () => {
  assert.deepEqual(splitDateRangeBySettlementPeriods({
    config: { applies: true, amount: 1, unit: 'month' },
    dateFrom: '2026-09-20',
    dateTo: '2026-10-15'
  }), [{
    dateFrom: '2026-09-20',
    dateTo: '2026-09-30',
    periodDateFrom: '2026-09-01',
    periodDateTo: '2026-09-30'
  }, {
    dateFrom: '2026-10-01',
    dateTo: '2026-10-15',
    periodDateFrom: '2026-10-01',
    periodDateTo: '2026-10-31'
  }])
})

test('trzymiesięczny cykl od września przechodzi przez zmianę roku', () => {
  const config = {
    applies: true,
    amount: 3,
    unit: 'month',
    startDate: '2026-09-01'
  }
  const current = getSettlementPeriodContainingDate(config, '2027-01-15')
  assert.equal(current.dateFrom, '2026-12-01')
  assert.equal(current.dateTo, '2027-02-28')
  assert.equal(
    getPreviousSettlementPeriod(config, '2027-01-15').dateFrom,
    '2026-09-01'
  )
  assert.equal(
    getNextSettlementPeriod(config, '2027-01-15').dateFrom,
    '2027-03-01'
  )
})

test('jeden tydzień zawsze trwa od poniedziałku do niedzieli', () => {
  const period = getSettlementPeriodContainingDate({
    applies: true,
    amount: 1,
    unit: 'week'
  }, '2026-09-16')
  assert.equal(period.dateFrom, '2026-09-14')
  assert.equal(period.dateTo, '2026-09-20')
})

test('dwa tygodnie zachowują dokładną datę początku managera', () => {
  const period = getSettlementPeriodContainingDate({
    applies: true,
    amount: 2,
    unit: 'week',
    startDate: '2026-09-03'
  }, '2026-09-16')
  assert.equal(period.dateFrom, '2026-09-03')
  assert.equal(period.dateTo, '2026-09-16')
})

test('trzy tygodnie tworzą kolejne okresy po 21 dni', () => {
  const config = {
    applies: true,
    amount: 3,
    unit: 'week',
    startDate: '2026-09-03'
  }
  const first = getSettlementPeriodContainingDate(config, '2026-09-23')
  const second = getNextSettlementPeriod(config, '2026-09-23')
  assert.equal(first.dateFrom, '2026-09-03')
  assert.equal(first.dateTo, '2026-09-23')
  assert.equal(second.dateFrom, '2026-09-24')
  assert.equal(second.dateTo, '2026-10-14')
})

test('brak początku kilku tygodni jest jawną decyzją brakującą', () => {
  const descriptor = describeSettlementPeriod({
    settlementPeriod: { applies: true, amount: 2, unit: 'week' }
  })
  assert.equal(descriptor.canResolveBoundary, false)
  assert.equal(descriptor.missingDecision, 'settlement_period_start')
})

test('brak początku kilku miesięcy jest jawną decyzją brakującą', () => {
  const descriptor = describeSettlementPeriod({
    settlementPeriod: { applies: true, amount: 3, unit: 'month' }
  })
  assert.equal(descriptor.canResolveBoundary, false)
  assert.equal(descriptor.missingDecision, 'settlement_period_start')
})

test('jeden tydzień nie wymaga ręcznego początku', () => {
  const descriptor = describeSettlementPeriod({
    settlementPeriod: { applies: true, amount: 1, unit: 'week' }
  })
  assert.equal(descriptor.canResolveBoundary, true)
  assert.equal(descriptor.missingDecision, null)
})

test('jeden miesiąc nie wymaga ręcznego początku', () => {
  const descriptor = describeSettlementPeriod({
    settlementPeriod: { applies: true, amount: 1, unit: 'month' }
  })
  assert.equal(descriptor.canResolveBoundary, true)
  assert.equal(descriptor.missingDecision, null)
})

test('zmiana jednostki albo długości czyści stary początek cyklu', () => {
  const source = {
    applies: true,
    amount: 3,
    unit: 'month',
    startDate: '2026-09-01'
  }
  assert.equal(updateSettlementPeriodConfiguration(
    source,
    { unit: 'week' }
  ).startDate, null)
  assert.equal(updateSettlementPeriodConfiguration(
    source,
    { amount: 2 }
  ).startDate, null)
})

test('różne profile w jednym wejściu otrzymują własne okresy', () => {
  const result = resolveEmployeeSettlementPeriods({
    dateFrom: '2026-09-20',
    dateTo: '2026-10-15',
    employees: [{
      id: 'julia',
      employmentProfileId: 'monthly',
      effectiveEmploymentRules: {
        name: 'Miesięczny',
        settlementPeriod: { applies: true, amount: 1, unit: 'month' }
      }
    }, {
      id: 'pawel',
      employmentProfileId: 'two-weeks',
      effectiveEmploymentRules: {
        name: 'Dwa tygodnie',
        settlementPeriod: {
          applies: true,
          amount: 2,
          unit: 'week',
          startDate: '2026-09-10'
        }
      }
    }, {
      id: 'roman',
      employmentProfileId: 'quarter',
      effectiveEmploymentRules: {
        name: 'Trzy miesiące',
        settlementPeriod: {
          applies: true,
          amount: 3,
          unit: 'month',
          startDate: '2026-09-01'
        }
      }
    }]
  })

  assert.equal(result[0].periods.length, 2)
  assert.equal(result[1].periods.length, 3)
  assert.equal(result[2].periods.length, 1)
  assert.deepEqual(result.map(item => item.profileId), [
    'monthly',
    'two-weeks',
    'quarter'
  ])
})

test('pracownik bez profilu nie otrzymuje pozornego okresu', () => {
  const [result] = resolveEmployeeSettlementPeriods({
    dateFrom: '2026-09-01',
    dateTo: '2026-09-30',
    employees: [{ id: 'employee-without-profile' }]
  })

  assert.equal(result.applies, false)
  assert.deepEqual(result.periods, [])
  assert.equal(result.missingDecision, null)
})
