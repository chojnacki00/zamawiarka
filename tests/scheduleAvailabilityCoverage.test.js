import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluateAvailabilityDayCoverage,
  evaluateEmployeeCoverageChange,
  evaluatePeriodOpeningCoverageShortages,
  listCoverageShortages
} from '../src/utils/scheduleAvailabilityCoverage.js'

const dateKey = '2026-12-07'
const period = {
  id: 'period-1',
  name: 'Grudzień',
  demandModelId: 'model-1',
  blockedDates: []
}
const demandModel = {
  id: 'model-1',
  name: 'Sala',
  days: {
    monday: [{
      id: 'waiter-day',
      positionId: 'waiter',
      positionNameSnapshot: 'Kelner',
      from: '10:00',
      to: '22:00',
      requiredPeople: 2
    }]
  }
}
const employees = ['a', 'b', 'c'].map(id => ({
  id,
  imie: id.toUpperCase(),
  nazwisko: 'Test',
  aktywny: true,
  positionAssignments: [{
    positionId: 'waiter',
    competencyStars: 3
  }]
}))

const coverage = availabilityByEmployee => (
  evaluateAvailabilityDayCoverage({
    dateKey,
    period,
    demandModel,
    employees,
    availabilityByEmployee
  })
)

test('pierwsze ograniczenie jest dozwolone, a kolejne pogarszające obsadę blokowane', () => {
  const fullCoverage = coverage({})
  const afterFirst = coverage({ a: { type: 'unavailable' } })
  const afterSecond = coverage({
    a: { type: 'unavailable' },
    b: { type: 'unavailable' }
  })

  assert.equal(fullCoverage.matchedCount, 2)
  assert.equal(afterFirst.matchedCount, 2)
  assert.equal(evaluateEmployeeCoverageChange({
    availabilityType: 'unavailable',
    currentCoverage: fullCoverage,
    proposedCoverage: afterFirst
  }).blocked, false)
  assert.equal(afterSecond.matchedCount, 1)
  assert.equal(evaluateEmployeeCoverageChange({
    availabilityType: 'unavailable',
    currentCoverage: afterFirst,
    proposedCoverage: afterSecond
  }).blocked, true)
})

test('częściowe godziny blokują zapis tylko wtedy, gdy nie pokrywają zmiany i pogarszają obsadę', () => {
  const currentCoverage = coverage({ a: { type: 'unavailable' } })
  const covering = coverage({
    a: { type: 'unavailable' },
    b: { type: 'partial', timeFrom: '09:00', timeTo: '23:00' }
  })
  const notCovering = coverage({
    a: { type: 'unavailable' },
    b: { type: 'partial', timeFrom: '12:00', timeTo: '22:00' }
  })

  assert.equal(evaluateEmployeeCoverageChange({
    availabilityType: 'partial',
    currentCoverage,
    proposedCoverage: covering
  }).blocked, false)
  assert.equal(evaluateEmployeeCoverageChange({
    availabilityType: 'partial',
    currentCoverage,
    proposedCoverage: notCovering
  }).blocked, true)
})

test('prośba o wolne pozostaje dozwolona mimo wpływu na obsadę', () => {
  const currentCoverage = coverage({ a: { type: 'unavailable' } })
  const proposedCoverage = coverage({
    a: { type: 'unavailable' },
    b: { type: 'preferred_off' }
  })

  assert.equal(proposedCoverage.status, 'preferred')
  assert.equal(evaluateEmployeeCoverageChange({
    availabilityType: 'preferred_off',
    currentCoverage,
    proposedCoverage
  }).blocked, false)
})

test('poprawa dyspozycji jest możliwa także wtedy, gdy niedobór nadal pozostaje', () => {
  const currentCoverage = coverage({
    a: { type: 'unavailable' },
    b: { type: 'unavailable' },
    c: { type: 'unavailable' }
  })
  const proposedCoverage = coverage({
    a: { type: 'full' },
    b: { type: 'unavailable' },
    c: { type: 'unavailable' }
  })

  assert.equal(currentCoverage.shortageCount, 2)
  assert.equal(proposedCoverage.shortageCount, 1)
  assert.equal(evaluateEmployeeCoverageChange({
    availabilityType: 'full',
    currentCoverage,
    proposedCoverage
  }).blocked, false)
})

test('pracownik wielostanowiskowy jest liczony najwyżej raz w jednym dniu', () => {
  const model = {
    id: 'model-1',
    name: 'Lokal',
    days: {
      monday: [
        {
          id: 'kitchen',
          positionId: 'cook',
          positionNameSnapshot: 'Kucharz',
          from: '10:00',
          to: '18:00',
          requiredPeople: 1
        },
        {
          id: 'room',
          positionId: 'waiter',
          positionNameSnapshot: 'Kelner',
          from: '18:00',
          to: '22:00',
          requiredPeople: 1
        }
      ]
    }
  }
  const oneEmployee = [{
    id: 'multi',
    aktywny: true,
    positionAssignments: [
      { positionId: 'cook', competencyStars: 5 },
      { positionId: 'waiter', competencyStars: 5 }
    ]
  }]
  const result = evaluateAvailabilityDayCoverage({
    dateKey,
    period,
    demandModel: model,
    employees: oneEmployee,
    availabilityByEmployee: {}
  })

  assert.equal(result.matchedCount, 1)
  assert.equal(result.shortageCount, 1)
})

test('lista niedoborów grupuje brakujące osoby według daty, stanowiska i godzin', () => {
  const result = coverage({
    a: { type: 'unavailable' },
    b: { type: 'unavailable' }
  })

  assert.deepEqual(listCoverageShortages({
    dateKey,
    coverage: result
  }), [{
    date: dateKey,
    positionId: 'waiter',
    positionName: 'Kelner',
    from: '10:00',
    to: '22:00',
    missingCount: 1
  }])
})

test('ostrzeżenie przed otwarciem używa zachowanych wpisów i nowego modelu', () => {
  const shortages = evaluatePeriodOpeningCoverageShortages({
    period,
    openedDaySnapshots: [{
      date: dateKey,
      demandModelId: 'model-new',
      demandModelSnapshot: {
        ...demandModel,
        id: 'model-new',
        days: {
          monday: [{
            ...demandModel.days.monday[0],
            requiredPeople: 3
          }]
        }
      }
    }],
    employees,
    availabilityEntries: [{
      employeeId: 'a',
      date: dateKey,
      periodId: 'deleted-period',
      type: 'unavailable',
      effectiveSource: 'employee'
    }]
  })

  assert.deepEqual(shortages, [{
    date: dateKey,
    positionId: 'waiter',
    positionName: 'Kelner',
    from: '10:00',
    to: '22:00',
    missingCount: 1
  }])
})
