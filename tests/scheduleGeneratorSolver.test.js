import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIGNMENT_SOURCES
} from '../src/utils/scheduleAssignments.js'
import {
  LIMITATION_CODES,
  REASON_CODES,
  SOLVER_REASON_CODES,
  createGeneratorInputFixture,
  generateScheduleProposal
} from '../src/domain/scheduleGenerator/index.js'

const positionAssignment = (positionId, competencyStars) => ({
  positionId,
  competencyStars
})

const employee = (
  id,
  positionAssignments,
  overrides = {}
) => ({
  id,
  fullNameSnapshot: id,
  active: true,
  positionAssignments,
  employmentProfileId: null,
  employmentPercentage: 100,
  effectiveEmploymentRules: null,
  individualScheduleSettings: {},
  ...overrides
})

const vacancy = (id, positionId, overrides = {}) => ({
  id,
  shiftGroupId: `group-${id}`,
  positionId,
  positionNameSnapshot: positionId,
  from: '09:00',
  to: '17:00',
  employeeId: null,
  employeeNameSnapshot: null,
  assignmentSource: null,
  decision: null,
  warnings: [],
  ...overrides
})

const day = (date, shifts) => ({ id: date, date, shifts })

const solverInput = (overrides = {}) => createGeneratorInputFixture({
  schedule: {
    id: 'solver-schedule',
    dateFrom: '2026-09-07',
    dateTo: '2026-09-07',
    workingRevision: 7
  },
  days: [day('2026-09-07', [vacancy('vacancy-1', 'cook')])],
  employees: [employee('employee-1', [positionAssignment('cook', 5)])],
  positions: [
    { id: 'cook', name: 'Kucharz', active: true },
    { id: 'pizza', name: 'Pizzer', active: true }
  ],
  history: {
    isContinuous: true,
    dateFrom: '2026-09-01',
    dateTo: '2026-09-06',
    days: []
  },
  ...overrides
})

const assignmentFor = (result, shiftId) => result.assignments.find(item => (
  item.shiftId === shiftId
))

test('Paweł i Roman trafiają na najlepiej dopasowane stanowiska', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('cook-shift', 'cook'),
      vacancy('pizza-shift', 'pizza')
    ])],
    employees: [
      employee('pawel', [
        positionAssignment('cook', 5),
        positionAssignment('pizza', 4)
      ]),
      employee('roman', [
        positionAssignment('cook', 4),
        positionAssignment('pizza', 5)
      ])
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'cook-shift').employeeId, 'pawel')
  assert.equal(assignmentFor(result, 'pizza-shift').employeeId, 'roman')
})

test('niedostępność Romana przesuwa Pawła na pizzera', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('cook-shift', 'cook'),
      vacancy('pizza-shift', 'pizza')
    ])],
    employees: [
      employee('pawel', [
        positionAssignment('cook', 5),
        positionAssignment('pizza', 4)
      ]),
      employee('roman', [positionAssignment('pizza', 5)]),
      employee('adam', [positionAssignment('cook', 3)])
    ],
    availabilityByDate: {
      '2026-09-07': {
        roman: { type: 'unavailable', source: 'employee' }
      }
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'cook-shift').employeeId, 'adam')
  assert.equal(assignmentFor(result, 'pizza-shift').employeeId, 'pawel')
})

test('wszechstronny Sebastian jest używany tam, gdzie zwiększa pełną obsadę', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('cook-shift', 'cook'),
      vacancy('pizza-shift', 'pizza')
    ])],
    employees: [
      employee('sebastian', [
        positionAssignment('cook', 5),
        positionAssignment('pizza', 5)
      ]),
      employee('anna', [positionAssignment('cook', 4)])
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'cook-shift').employeeId, 'anna')
  assert.equal(assignmentFor(result, 'pizza-shift').employeeId, 'sebastian')
})

test('dostępny kandydat 3★ wygrywa z kandydatem 5★ proszącym o wolne', () => {
  const input = solverInput({
    employees: [
      employee('available-3', [positionAssignment('cook', 3)]),
      employee('off-5', [positionAssignment('cook', 5)])
    ],
    availabilityByDate: {
      '2026-09-07': {
        'off-5': { type: 'preferred_off', source: 'employee' }
      }
    }
  })

  assert.equal(
    generateScheduleProposal(input).assignments[0].employeeId,
    'available-3'
  )
})

test('kandydat 5★ proszący o wolne wygrywa z dostępnym rezerwowym 1★', () => {
  const input = solverInput({
    employees: [
      employee('available-reserve-1', [positionAssignment('cook', 1)]),
      employee('off-5', [positionAssignment('cook', 5)])
    ],
    availabilityByDate: {
      '2026-09-07': {
        'off-5': { type: 'preferred_off', source: 'employee' }
      }
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments[0].employeeId, 'off-5')
  assert.ok(result.assignments[0].warnings.some(item => (
    item.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
  )))
  assert.equal(result.diagnostics.tieBreakTrace[0].reserveAssignments, 0)
})

test('kandydat 5★ proszący o wolne może wygrać z rezerwowym 1★ globalnie', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('cook-shift', 'cook'),
      vacancy('pizza-shift', 'pizza')
    ])],
    employees: [
      employee('expert-off', [positionAssignment('cook', 5)]),
      employee('reserve', [
        positionAssignment('cook', 1),
        positionAssignment('pizza', 5)
      ])
    ],
    availabilityByDate: {
      '2026-09-07': {
        'expert-off': { type: 'preferred_off', source: 'employee' }
      }
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'cook-shift').employeeId, 'expert-off')
  assert.equal(assignmentFor(result, 'pizza-shift').employeeId, 'reserve')
  assert.ok(assignmentFor(result, 'cook-shift').warnings.some(item => (
    item.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
  )))
})

test('przydział MANUAL pozostaje chroniony i niezmieniony', () => {
  const manual = vacancy('manual-shift', 'cook', {
    employeeId: 'manual-worker',
    employeeNameSnapshot: 'Pracownik ręczny',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL,
    decision: { godModeAccepted: true }
  })
  const input = solverInput({
    days: [day('2026-09-07', [manual])],
    employees: [employee('manual-worker', [positionAssignment('cook', 5)])]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments.length, 0)
  assert.deepEqual(result.protectedAssignments[0], {
    dayId: '2026-09-07',
    date: '2026-09-07',
    shiftId: 'manual-shift',
    employeeId: 'manual-worker',
    employeeNameSnapshot: 'Pracownik ręczny',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL,
    origin: null
  })
})

test('istniejące AUTO zostaje usunięte i przeliczone', () => {
  const input = solverInput({
    days: [day('2026-09-07', [vacancy('auto-shift', 'cook', {
      employeeId: 'old-worker',
      employeeNameSnapshot: 'old-worker',
      assignmentSource: ASSIGNMENT_SOURCES.AUTO
    })])],
    employees: [
      employee('old-worker', [positionAssignment('cook', 5)], {
        active: false
      }),
      employee('new-worker', [positionAssignment('cook', 4)])
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments[0].employeeId, 'new-worker')
  assert.equal(result.assignments[0].assignmentSource, ASSIGNMENT_SOURCES.AUTO)
})

test('dwie nienakładające się zmiany jednego dnia mogą przypaść jednej osobie', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('morning', 'cook', { from: '08:00', to: '12:00' }),
      vacancy('evening', 'cook', { from: '13:00', to: '17:00' })
    ])]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments.length, 2)
  assert.deepEqual(
    new Set(result.assignments.map(item => item.employeeId)),
    new Set(['employee-1'])
  )
})

test('nakładające się zmiany nie są przypisywane jednej osobie', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('first', 'cook', { from: '08:00', to: '14:00' }),
      vacancy('second', 'cook', { from: '12:00', to: '18:00' })
    ])]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments.length, 1)
  assert.equal(result.unfilled.length, 1)
  assert.ok(result.unfilled[0].hardRuleFailures.some(item => (
    item.code === REASON_CODES.SHIFT_OVERLAP
  )))
})

const inputForRuleMode = mode => {
  const rules = {
    targetHours: { applies: false, amount: 40, unit: 'week' },
    targetTolerance: { applies: false, minusHours: 0, plusHours: 0 },
    settlementPeriod: { applies: true, amount: 1, unit: 'month' },
    maximumDailyHours: { applies: true, hours: 8 },
    maximumWeeklyHours: { applies: false, hours: 40 },
    minimumRest: { applies: false, hours: 11 },
    minimumWeeklyRest: { applies: false, hours: 35 },
    maximumConsecutiveDays: { applies: false, days: 6 },
    weekendRotation: { applies: false },
    breaks: []
  }
  const base = solverInput()
  return solverInput({
    days: [day('2026-09-07', [
      vacancy('manual', 'cook', {
        from: '06:00',
        to: '14:00',
        employeeId: 'employee-1',
        employeeNameSnapshot: 'employee-1',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      }),
      vacancy('candidate', 'cook', { from: '15:00', to: '23:00' })
    ])],
    employees: [employee('employee-1', [positionAssignment('cook', 5)], {
      employmentProfileId: 'profile-1',
      effectiveEmploymentRules: rules
    })],
    generatorSettings: {
      ...base.generatorSettings,
      profileRules: {
        ...base.generatorSettings.profileRules,
        maximumDailyHours: { mode },
        minimumRest: { mode: 'off' }
      }
    }
  })
}

test('hard, suggestion i off sterują wynikiem automatycznego solvera', () => {
  const hard = generateScheduleProposal(inputForRuleMode('hard'))
  const suggestion = generateScheduleProposal(inputForRuleMode('suggestion'))
  const off = generateScheduleProposal(inputForRuleMode('off'))

  assert.equal(hard.assignments.length, 0)
  assert.equal(suggestion.assignments.length, 1)
  assert.ok(suggestion.assignments[0].warnings.some(item => (
    item.code === REASON_CODES.MAXIMUM_DAILY_HOURS
  )))
  assert.equal(off.assignments.length, 1)
  assert.equal(off.assignments[0].warnings.length, 0)
})

test('różne profile tworzą osobne okresy rozliczeniowe pracowników', () => {
  const input = solverInput({
    schedule: {
      id: 'periods',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-08',
      workingRevision: 1
    },
    days: [
      day('2026-09-07', [vacancy('week-shift', 'cook')]),
      day('2026-09-08', [vacancy('month-shift', 'pizza')])
    ],
    employees: [
      employee('weekly', [positionAssignment('cook', 5)], {
        employmentProfileId: 'weekly-profile',
        effectiveEmploymentRules: {
          settlementPeriod: {
            applies: true,
            amount: 1,
            unit: 'week',
            startDate: null
          }
        }
      }),
      employee('monthly', [positionAssignment('pizza', 5)], {
        employmentProfileId: 'monthly-profile',
        effectiveEmploymentRules: {
          settlementPeriod: {
            applies: true,
            amount: 2,
            unit: 'month',
            startDate: '2026-09-01'
          }
        }
      })
    ]
  })

  const result = generateScheduleProposal(input)
  const weekly = result.employeeSummaries.find(item => item.employeeId === 'weekly')
  const monthly = result.employeeSummaries.find(item => item.employeeId === 'monthly')
  assert.equal(weekly.settlementPeriods[0].periodDateTo, '2026-09-13')
  assert.equal(monthly.settlementPeriods[0].periodDateTo, '2026-10-31')
})

test('pełne dane celu godzinowego kierują zmianę do bardziej niedociążonej osoby', () => {
  const rules = {
    targetHours: { applies: true, amount: 40, unit: 'week' },
    targetTolerance: { applies: true, minusHours: 0, plusHours: 0 },
    settlementPeriod: { applies: true, amount: 1, unit: 'month' },
    maximumDailyHours: { applies: false, hours: 24 },
    maximumWeeklyHours: { applies: false, hours: 80 },
    minimumRest: { applies: false, hours: 0 },
    minimumWeeklyRest: { applies: false, hours: 0 },
    maximumConsecutiveDays: { applies: false, days: 7 },
    weekendRotation: { applies: false },
    breaks: []
  }
  const manual = date => day(date, [vacancy(`manual-${date}`, 'cook', {
    employeeId: 'loaded',
    employeeNameSnapshot: 'loaded',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL
  })])
  const input = solverInput({
    schedule: {
      id: 'target-hours',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: [
      manual('2026-09-07'),
      manual('2026-09-08'),
      manual('2026-09-09'),
      manual('2026-09-10'),
      day('2026-09-11', [vacancy('target-vacancy', 'cook')])
    ],
    employees: [
      employee('loaded', [positionAssignment('cook', 5)], {
        employmentProfileId: 'weekly',
        effectiveEmploymentRules: rules
      }),
      employee('underloaded', [positionAssignment('cook', 5)], {
        employmentProfileId: 'weekly',
        effectiveEmploymentRules: rules
      })
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments[0].employeeId, 'underloaded')
})

test('grafik przed początkiem cyklu zwraca ograniczenie z profilem', () => {
  const input = solverInput({
    employees: [employee('future', [positionAssignment('cook', 5)], {
      employmentProfileId: 'future-profile',
      effectiveEmploymentRules: {
        id: 'future-profile',
        name: 'Profil przyszły',
        settlementPeriod: {
          applies: true,
          amount: 2,
          unit: 'week',
          startDate: '2026-10-01'
        }
      }
    })]
  })

  const result = generateScheduleProposal(input)
  assert.ok(result.limitations.some(item => (
    item.code === LIMITATION_CODES.SETTLEMENT_PERIOD_RANGE_BEFORE_START &&
    item.profileId === 'future-profile'
  )))
})

test('brak pełnej obsady pozostawia stabilne wyjaśnienie wakatu', () => {
  const input = solverInput({ employees: [] })
  const result = generateScheduleProposal(input)
  assert.equal(result.unfilled[0].reasonCode, SOLVER_REASON_CODES.NO_ELIGIBLE_CANDIDATE)
  assert.match(result.unfilled[0].explanation, /Żaden pracownik/)
})

test('brak ciągłości tworzy jedno zbiorcze ostrzeżenie', () => {
  const input = solverInput({
    history: {
      isContinuous: false,
      dateFrom: null,
      dateTo: null,
      days: []
    }
  })
  const result = generateScheduleProposal(input)
  assert.equal(result.warnings.filter(item => (
    item.code === REASON_CODES.HISTORY_CONTINUITY_MISSING
  )).length, 1)
})

test('identyczne dane zawsze dają identyczny wynik', () => {
  const input = solverInput()
  assert.deepEqual(
    generateScheduleProposal(input),
    generateScheduleProposal(input)
  )
})

test('kolejność pracowników i wakatów nie zmienia wyniku', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('b', 'pizza'),
      vacancy('a', 'cook')
    ])],
    employees: [
      employee('b-worker', [positionAssignment('pizza', 5)]),
      employee('a-worker', [positionAssignment('cook', 5)])
    ]
  })
  const shuffled = structuredClone(input)
  shuffled.days[0].shifts.reverse()
  shuffled.employees.reverse()

  assert.deepEqual(
    generateScheduleProposal(input),
    generateScheduleProposal(shuffled)
  )
})

test('solver nie modyfikuje wejścia', () => {
  const input = solverInput()
  const before = structuredClone(input)
  generateScheduleProposal(input)
  assert.deepEqual(input, before)
})

test('limit wyszukiwania zwraca najlepszy znaleziony poprawny stan', () => {
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('first', 'cook'),
      vacancy('second', 'pizza')
    ])],
    employees: [employee('multi', [
      positionAssignment('cook', 5),
      positionAssignment('pizza', 5)
    ])],
    engine: { maxNodes: 1, beamWidth: 1 }
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.status, 'partial')
  assert.equal(result.assignments.length, 1)
  assert.equal(result.unfilled.length, 1)
  assert.equal(result.unfilled[0].reasonCode, SOLVER_REASON_CODES.SEARCH_LIMIT_REACHED)
  assert.equal(result.diagnostics.searchLimitReached, true)
})
