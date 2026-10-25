import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildManagerAvailabilityFeedbackPresentation,
  evaluateManagerAvailabilityFeedback
} from '../src/utils/managerAvailabilityFeedback.js'
import {
  evaluateAvailabilityDayCoverage
} from '../src/utils/scheduleAvailabilityCoverage.js'

const dateKey = '2027-03-08'
const period = {
  id: 'period-1',
  name: 'Marzec',
  status: 'open',
  dateFrom: dateKey,
  dateTo: dateKey,
  demandModelId: 'model-1',
  blockedDates: []
}
const demandModel = {
  id: 'model-1',
  name: 'Obsada dnia',
  days: {
    monday: [
      {
        id: 'leader-shift',
        positionId: 'leader',
        from: '09:00',
        to: '17:00',
        requiredPeople: 1
      },
      {
        id: 'waiter-shift',
        positionId: 'waiter',
        from: '09:00',
        to: '17:00',
        requiredPeople: 1
      }
    ]
  }
}
const employees = [
  {
    id: 'leader-a',
    aktywny: true,
    positionAssignments: [
      { positionId: 'leader', competencyStars: 5 }
    ]
  },
  {
    id: 'waiter-a',
    aktywny: true,
    positionAssignments: [
      { positionId: 'waiter', competencyStars: 4 }
    ]
  },
  {
    id: 'waiter-b',
    aktywny: true,
    positionAssignments: [
      { positionId: 'waiter', competencyStars: 3 }
    ]
  }
]

const coverage = availabilityByEmployee => evaluateAvailabilityDayCoverage({
  dateKey,
  period,
  demandModel,
  employees,
  availabilityByEmployee,
  getPositionName: positionId => positionId === 'leader'
    ? 'Prowadzący zmianę'
    : 'Kelner'
})

test('istniejący niedobór niezwiązany z wpisem managera daje neutralną informację', () => {
  const currentCoverage = coverage({
    'leader-a': { type: 'unavailable' }
  })
  const proposedCoverage = coverage({
    'leader-a': { type: 'unavailable' },
    'waiter-a': { type: 'unavailable' }
  })
  const feedback = evaluateManagerAvailabilityFeedback({
    dateKey,
    dateLabel: '08.03.2027',
    currentCoverage,
    proposedCoverage
  })
  const presentation = buildManagerAvailabilityFeedbackPresentation([feedback])

  assert.equal(currentCoverage.shortageCount, 1)
  assert.equal(proposedCoverage.shortageCount, 1)
  assert.equal(feedback.type, 'info')
  assert.equal(feedback.shortages[0].positionName, 'Prowadzący zmianę')
  assert.equal(feedback.shortages[0].from, '09:00')
  assert.equal(feedback.shortages[0].to, '17:00')
  assert.equal(
    presentation.summary,
    'Tego dnia brakuje pracowników do pełnej obsady. Możesz zapisać tę dyspozycję — nie zwiększy ona istniejących braków.'
  )
  assert.equal(presentation.sections[0].title, 'Nieobsadzone:')
})

test('nowe pogorszenie obsady pozostaje ostrzeżeniem', () => {
  const feedback = evaluateManagerAvailabilityFeedback({
    dateKey,
    currentCoverage: coverage({}),
    proposedCoverage: coverage({
      'leader-a': { type: 'unavailable' }
    })
  })

  assert.equal(feedback.type, 'warning')
  assert.equal(feedback.currentShortageCount, 0)
  assert.equal(feedback.proposedShortageCount, 1)
})

test('poprawa z pozostającym niedoborem jest informacją, a pełna poprawa nie otwiera komunikatu', () => {
  const shortageTwo = coverage({
    'leader-a': { type: 'unavailable' },
    'waiter-a': { type: 'unavailable' },
    'waiter-b': { type: 'unavailable' }
  })
  const shortageOne = coverage({
    'leader-a': { type: 'unavailable' }
  })
  const complete = coverage({})

  assert.equal(evaluateManagerAvailabilityFeedback({
    dateKey,
    currentCoverage: shortageTwo,
    proposedCoverage: shortageOne
  }).type, 'info')
  assert.equal(evaluateManagerAvailabilityFeedback({
    dateKey,
    currentCoverage: shortageOne,
    proposedCoverage: complete
  }).type, 'none')
})

test('wielostanowiskowy pracownik jest oceniany przez wspólny algorytm dopasowania', () => {
  const multiPositionEmployees = [
    {
      id: 'multi',
      aktywny: true,
      positionAssignments: [
        { positionId: 'leader', competencyStars: 4 },
        { positionId: 'waiter', competencyStars: 4 }
      ]
    },
    {
      id: 'waiter',
      aktywny: true,
      positionAssignments: [
        { positionId: 'waiter', competencyStars: 3 }
      ]
    }
  ]
  const evaluate = availabilityByEmployee => evaluateAvailabilityDayCoverage({
    dateKey,
    period,
    demandModel,
    employees: multiPositionEmployees,
    availabilityByEmployee,
    getPositionName: id => id
  })
  const currentCoverage = evaluate({})
  const proposedCoverage = evaluate({
    waiter: { type: 'unavailable' }
  })

  assert.equal(currentCoverage.shortageCount, 0)
  assert.equal(proposedCoverage.shortageCount, 1)
  assert.equal(evaluateManagerAvailabilityFeedback({
    dateKey,
    currentCoverage,
    proposedCoverage
  }).type, 'warning')
})

test('zapis wielu dni zachowuje osobno nowe pogorszenia i wcześniejsze niedobory', () => {
  const presentation = buildManagerAvailabilityFeedbackPresentation([
    {
      type: 'warning',
      kind: 'shortage',
      dateKey: '2027-03-08',
      dateLabel: '08.03.2027',
      proposedShortageCount: 1,
      shortages: []
    },
    {
      type: 'info',
      kind: 'shortage',
      dateKey: '2027-03-09',
      dateLabel: '09.03.2027',
      proposedShortageCount: 2,
      shortages: []
    }
  ])

  assert.equal(presentation.type, 'warning')
  assert.deepEqual(
    presentation.sections.map(section => section.tone),
    ['warning', 'info']
  )
  assert.equal(presentation.sections[0].days[0].dateLabel, '08.03.2027')
  assert.equal(presentation.sections[1].days[0].dateLabel, '09.03.2027')
})

test('neutralna informacja dla kilku dni używa liczby mnogiej', () => {
  const presentation = buildManagerAvailabilityFeedbackPresentation([
    {
      type: 'info',
      kind: 'shortage',
      dateKey: '2027-03-08',
      dateLabel: '08.03.2027',
      proposedShortageCount: 1,
      shortages: []
    },
    {
      type: 'info',
      kind: 'shortage',
      dateKey: '2027-03-09',
      dateLabel: '09.03.2027',
      proposedShortageCount: 1,
      shortages: []
    }
  ])

  assert.equal(
    presentation.summary,
    'W wybranych dniach brakuje pracowników do pełnej obsady. Możesz zapisać te dyspozycje — nie zwiększą one istniejących braków.'
  )
  assert.equal(presentation.sections[0].title, 'Nieobsadzone:')
})
