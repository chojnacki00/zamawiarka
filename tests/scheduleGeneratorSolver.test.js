import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIGNMENT_SOURCES,
  SHIFT_ORIGINS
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

const octoberCompleteSearchInput = (overrides = {}) => {
  const base = createGeneratorInputFixture()
  const rules = {
    targetHours: { applies: true, amount: 40, unit: 'week' },
    targetTolerance: { applies: true, minusHours: 8, plusHours: 8 },
    maximumDailyHours: { applies: true, hours: 14 },
    maximumWeeklyHours: { applies: true, hours: 48 },
    minimumRest: { applies: true, hours: 11 },
    minimumWeeklyRest: { applies: true, hours: 35 },
    maximumConsecutiveDays: { applies: true, days: 6 },
    weekendRotation: { applies: false },
    breaks: []
  }
  const generatorEmployee = (id, positionAssignments) => employee(
    id,
    positionAssignments,
    {
      employmentProfileId: 'common-profile',
      effectiveEmploymentRules: rules
    }
  )
  const days = Array.from({ length: 31 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 9, index + 1))
      .toISOString().slice(0, 10)
    return day(date, [
      vacancy(`${date}-pizza`, 'pizza', { from: '10:00', to: '22:00' }),
      vacancy(`${date}-leader`, 'leader', { from: '09:00', to: '22:00' }),
      vacancy(`${date}-waiter-day`, 'waiter', { from: '09:00', to: '22:00' }),
      vacancy(`${date}-waiter-evening`, 'waiter', { from: '16:00', to: '22:00' })
    ])
  })

  return createGeneratorInputFixture({
    schedule: {
      id: 'october-2026',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-31',
      workingRevision: 1
    },
    days,
    employees: [
      generatorEmployee('pizza-a', [positionAssignment('pizza', 5)]),
      generatorEmployee('pizza-b', [positionAssignment('pizza', 5)]),
      generatorEmployee('waiter-a', [positionAssignment('waiter', 5)]),
      generatorEmployee('waiter-b', [positionAssignment('waiter', 5)]),
      generatorEmployee('waiter-c', [positionAssignment('waiter', 5)]),
      generatorEmployee('leader-a', [
        positionAssignment('leader', 5),
        positionAssignment('waiter', 3)
      ]),
      generatorEmployee('leader-b', [
        positionAssignment('leader', 4),
        positionAssignment('waiter', 5)
      ]),
      generatorEmployee('leader-c', [
        positionAssignment('leader', 3),
        positionAssignment('waiter', 4)
      ])
    ],
    positions: [
      { id: 'pizza', name: 'Pizzer', active: true },
      { id: 'leader', name: 'Prowadzący zmianę', active: true },
      { id: 'waiter', name: 'Kelner', active: true }
    ],
    generatorSettings: {
      ...base.generatorSettings,
      profileRules: Object.fromEntries(
        Object.keys(base.generatorSettings.profileRules).map(key => [
          key,
          { mode: key === 'minimumWeeklyRest' ? 'hard' : 'off' }
        ])
      ),
      competenceStars: { enabled: true, minimumAutomaticStars: 2 }
    },
    history: {
      isContinuous: true,
      dateFrom: '2026-09-24',
      dateTo: '2026-09-30',
      days: []
    },
    ...overrides
  })
}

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

const balancingRules = ({
  targetHours = 40,
  maximumWeeklyHours = 1
} = {}) => ({
  targetHours: { applies: true, amount: targetHours, unit: 'week' },
  targetTolerance: { applies: true, minusHours: 0, plusHours: 0 },
  maximumDailyHours: { applies: true, hours: 1 },
  maximumWeeklyHours: { applies: true, hours: maximumWeeklyHours },
  minimumRest: { applies: true, hours: 24 },
  minimumWeeklyRest: { applies: true, hours: 168 },
  maximumConsecutiveDays: { applies: true, days: 1 },
  weekendRotation: { applies: true, maximumConsecutiveWeekends: 1 },
  breaks: []
})

const allProfileRules = mode => ({
  targetHours: { mode },
  maximumDailyHours: { mode: 'off' },
  maximumWeeklyHours: { mode: 'off' },
  minimumRest: { mode: 'off' },
  minimumWeeklyRest: { mode: 'off' },
  maximumConsecutiveDays: { mode: 'off' },
  weekendRotation: { mode: 'off' },
  breaks: { mode: 'off' }
})

const scheduledHours = result => Object.fromEntries(
  result.employeeSummaries.map(summary => [
    summary.employeeId,
    summary.assignedHours
  ])
)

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

test('końcowa korekta częściowej propozycji nie pozostawia słabszej zamiany stanowisk po przycięciu wyszukiwania', () => {
  const base = createGeneratorInputFixture()
  const positions = ['a', 'b', 'c', 'd']
  const competencies = [
    [5, 5, 5],
    [5, 3, 3],
    [5, 3, 4]
  ]
  const input = solverInput({
    days: [day('2026-10-06', positions.map(positionId => (
      vacancy(positionId, positionId)
    )))],
    employees: competencies.map((stars, employeeIndex) => employee(
      `employee-${employeeIndex}`,
      stars.map((competencyStars, positionIndex) => positionAssignment(
        positions[positionIndex],
        competencyStars
      ))
    )),
    positions: positions.map(id => ({ id, name: id, active: true })),
    generatorSettings: {
      ...base.generatorSettings,
      profileRules: allProfileRules('off'),
      competenceStars: { enabled: true, minimumAutomaticStars: 2 }
    },
    engine: { beamWidth: 1, maxNodes: 1000 }
  })

  const result = generateScheduleProposal(input)

  assert.deepEqual(result.assignments.map(item => [
    item.shiftId,
    item.employeeId,
    item.competencyStars
  ]), [
    ['a', 'employee-1', 5],
    ['b', 'employee-0', 5],
    ['c', 'employee-2', 4]
  ])
  assert.equal(result.unfilled[0].shiftId, 'd')
  assert.equal(result.diagnostics.tieBreakTrace[0].competencyTotal, 14)
  assert.equal(result.diagnostics.localRoleSwapImprovements, 1)
})

test('wtorkowa zamiana Marzeny i Violi przechodzi twarde reguły i wybiera 5★ oraz 3★', () => {
  const base = createGeneratorInputFixture()
  const rules = {
    targetHours: { applies: true, amount: 40, unit: 'week' },
    targetTolerance: { applies: false, minusHours: 0, plusHours: 0 },
    maximumDailyHours: { applies: true, hours: 14 },
    maximumWeeklyHours: { applies: true, hours: 48 },
    minimumRest: { applies: true, hours: 11 },
    minimumWeeklyRest: { applies: true, hours: 35 },
    maximumConsecutiveDays: { applies: true, days: 6 },
    weekendRotation: { applies: false },
    breaks: []
  }
  const fixed = (id, positionId, employeeId, from, to) => vacancy(
    id,
    positionId,
    {
      from,
      to,
      employeeId,
      employeeNameSnapshot: employeeId,
      assignmentSource: ASSIGNMENT_SOURCES.MANUAL
    }
  )
  const input = createGeneratorInputFixture({
    schedule: {
      id: 'week-2026-10-05',
      dateFrom: '2026-10-05',
      dateTo: '2026-10-11',
      workingRevision: 1
    },
    days: [
      day('2026-10-05', [fixed('viola-mon', 'leader', 'viola', '09:00', '22:00')]),
      day('2026-10-06', [
        vacancy('leader-tue', 'leader', { from: '09:00', to: '22:00' }),
        vacancy('waiter-tue', 'waiter', { from: '10:00', to: '22:00' })
      ]),
      day('2026-10-07', [
        fixed('marzena-wed', 'cook', 'marzena', '09:00', '22:00'),
        fixed('viola-wed', 'leader', 'viola', '09:00', '22:00')
      ]),
      day('2026-10-08', []),
      day('2026-10-09', [
        fixed('marzena-fri', 'cook', 'marzena', '10:00', '22:00'),
        fixed('viola-fri', 'leader', 'viola', '12:00', '20:00')
      ]),
      day('2026-10-10', [
        fixed('marzena-sat', 'cook', 'marzena', '10:00', '19:00')
      ]),
      day('2026-10-11', [])
    ],
    employees: [
      employee('marzena', [
        positionAssignment('leader', 5),
        positionAssignment('waiter', 2),
        positionAssignment('cook', 5)
      ], { employmentProfileId: 'profile', effectiveEmploymentRules: rules }),
      employee('viola', [
        positionAssignment('leader', 5),
        positionAssignment('waiter', 3)
      ], { employmentProfileId: 'profile', effectiveEmploymentRules: rules })
    ],
    positions: [
      { id: 'leader', name: 'Prowadzący zmianę', active: true },
      { id: 'waiter', name: 'Kelner', active: true },
      { id: 'cook', name: 'Kucharz', active: true }
    ],
    availabilityByDate: {
      '2026-10-05': { marzena: { type: 'unavailable', source: 'employee' } },
      '2026-10-08': { viola: { type: 'unavailable', source: 'employee' } }
    },
    generatorSettings: {
      ...base.generatorSettings,
      profileRules: {
        targetHours: { mode: 'suggestion' },
        maximumDailyHours: { mode: 'hard' },
        maximumWeeklyHours: { mode: 'hard' },
        minimumRest: { mode: 'hard' },
        minimumWeeklyRest: { mode: 'hard' },
        maximumConsecutiveDays: { mode: 'hard' },
        weekendRotation: { mode: 'off' },
        breaks: { mode: 'off' }
      },
      competenceStars: { enabled: true, minimumAutomaticStars: 2 }
    },
    history: {
      isContinuous: true,
      dateFrom: '2026-09-28',
      dateTo: '2026-10-04',
      days: [day('2026-10-04', [
        fixed('marzena-sun-history', 'cook', 'marzena', '10:00', '22:00')
      ])]
    }
  })

  const result = generateScheduleProposal(input)

  assert.equal(assignmentFor(result, 'leader-tue').employeeId, 'marzena')
  assert.equal(assignmentFor(result, 'waiter-tue').employeeId, 'viola')
  assert.equal(assignmentFor(result, 'leader-tue').competencyStars, 5)
  assert.equal(assignmentFor(result, 'waiter-tue').competencyStars, 3)
  assert.deepEqual(Object.fromEntries(result.employeeSummaries.map(summary => [
    summary.employeeId,
    summary.targetPeriods.find(period => (
      period.dateFrom === '2026-10-05'
    ))?.assignedHours
  ])), { marzena: 47, viola: 46 })
  assert.equal(result.unfilled.length, 0)
  assert.equal(result.diagnostics.tieBreakTrace[0].competencyTotal, 8)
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

test('generator zachowuje ręcznie obsadzoną część i traktuje wolną część jako wakat', () => {
  const relation = {
    requirementId: 'split-shift',
    requirementFrom: '09:00',
    requirementTo: '22:00',
    segmentCount: 2
  }
  const input = solverInput({
    days: [day('2026-09-07', [
      vacancy('split-shift__segment_1', 'cook', {
        ...relation,
        segmentIndex: 1,
        from: '09:00',
        to: '16:00',
        employeeId: 'manual-worker',
        employeeNameSnapshot: 'Pracownik ręczny',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      }),
      vacancy('split-shift__segment_2', 'cook', {
        ...relation,
        segmentIndex: 2,
        from: '16:00',
        to: '22:00'
      })
    ])],
    employees: [
      employee('manual-worker', [positionAssignment('cook', 5)]),
      employee('auto-worker', [positionAssignment('cook', 5)])
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.protectedAssignments.length, 1)
  assert.equal(result.protectedAssignments[0].shiftId, 'split-shift__segment_1')
  assert.equal(result.assignments.length, 1)
  assert.equal(result.assignments[0].shiftId, 'split-shift__segment_2')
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

test('przydział MANUAL_EXTRA pozostaje chroniony i niezmieniony', () => {
  const manualExtra = vacancy('manual-extra', 'cook', {
    employeeId: 'manual-worker',
    employeeNameSnapshot: 'Pracownik ręczny',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL,
    origin: SHIFT_ORIGINS.MANUAL_EXTRA
  })
  const result = generateScheduleProposal(solverInput({
    days: [day('2026-09-07', [manualExtra])],
    employees: [employee('manual-worker', [positionAssignment('cook', 5)])]
  }))

  assert.equal(result.assignments.length, 0)
  assert.equal(result.protectedAssignments[0].shiftId, 'manual-extra')
  assert.equal(
    result.protectedAssignments[0].origin,
    SHIFT_ORIGINS.MANUAL_EXTRA
  )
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

test('twardy odpoczynek tygodniowy pozostaje nieprzekraczalny', () => {
  const base = octoberCompleteSearchInput()
  const days = base.days.slice(0, 7).map(scheduleDay => ({
    ...scheduleDay,
    shifts: [vacancy(`${scheduleDay.date}-only`, 'waiter', {
      from: '09:00',
      to: '22:00'
    })]
  }))
  const input = {
    ...base,
    schedule: {
      ...base.schedule,
      dateTo: days.at(-1).date
    },
    days,
    employees: [base.employees.find(item => item.id === 'waiter-a')]
  }

  const result = generateScheduleProposal(input)
  assert.ok(result.unfilled.length > 0)
  assert.ok(result.unfilled.some(item => item.hardRuleFailures.some(failure => (
    failure.code === REASON_CODES.MINIMUM_WEEKLY_REST
  ))))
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

test('neutralny rozkład godzin działa przy wyłączonym celu i maksimum tygodniowym', () => {
  const rules = balancingRules({ targetHours: 2, maximumWeeklyHours: 1 })
  const input = solverInput({
    schedule: {
      id: 'neutral-workload',
      dateFrom: '2026-09-01',
      dateTo: '2026-09-15',
      workingRevision: 1
    },
    days: Array.from({ length: 15 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 8, index + 1))
        .toISOString().slice(0, 10)
      return day(date, [vacancy(`shift-${date}`, 'cook')])
    }),
    employees: [
      employee('worker-a', [positionAssignment('cook', 5)], {
        effectiveEmploymentRules: rules
      }),
      employee('worker-b', [positionAssignment('cook', 5)], {
        effectiveEmploymentRules: rules
      })
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('off')
    }
  })

  const result = generateScheduleProposal(input)
  const hours = Object.values(scheduledHours(result))
  assert.equal(result.status, 'complete')
  assert.equal(result.assignments.length, 15)
  assert.ok(Math.max(...hours) - Math.min(...hours) <= 8)
  assert.equal(result.warnings.some(item => (
    item.code === REASON_CODES.MAXIMUM_WEEKLY_HOURS ||
    item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )), false)
})

test('indywidualne cele w trybie suggestion są ważniejsze od surowego wyrównania godzin', () => {
  const highTargetRules = balancingRules({ targetHours: 40 })
  const lowTargetRules = balancingRules({ targetHours: 20 })
  const shifts = Array.from({ length: 5 }, (_, index) => {
    const date = `2026-09-${String(index + 7).padStart(2, '0')}`
    return day(date, [
      vacancy(`early-${date}`, 'cook', { from: '09:00', to: '15:00' }),
      vacancy(`late-${date}`, 'cook', { from: '15:00', to: '21:00' })
    ])
  })
  const input = solverInput({
    schedule: {
      id: 'individual-targets',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: shifts,
    employees: [
      employee('high-target', [positionAssignment('cook', 5)], {
        effectiveEmploymentRules: highTargetRules
      }),
      employee('low-target', [positionAssignment('cook', 5)], {
        effectiveEmploymentRules: lowTargetRules
      })
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  const hours = scheduledHours(result)
  assert.equal(result.status, 'complete')
  assert.equal(result.assignments.length, 10)
  assert.ok(hours['high-target'] > hours['low-target'])
  assert.ok(
    Math.abs(hours['high-target'] - 40) / 40 <=
    Math.abs(hours['low-target'] - 20) / 20
  )

  const reordered = structuredClone(input)
  reordered.days.reverse()
  reordered.days.forEach(item => item.shifts.reverse())
  reordered.employees.reverse()
  assert.deepEqual(
    generateScheduleProposal(reordered).assignments,
    result.assignments
  )
})

test('progresywna ocena celu rozkłada obciążenie kilku równoważnych pracowników', () => {
  const rules = balancingRules({ targetHours: 40 })
  const input = solverInput({
    schedule: {
      id: 'progressive-target',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: Array.from({ length: 7 }, (_, dayIndex) => {
      const date = `2026-09-${String(dayIndex + 7).padStart(2, '0')}`
      return day(date, Array.from({ length: 4 }, (_, shiftIndex) => (
        vacancy(`waiter-${date}-${shiftIndex}`, 'waiter', {
          from: `${String(shiftIndex * 6).padStart(2, '0')}:00`,
          to: shiftIndex === 3
            ? '00:00'
            : `${String((shiftIndex + 1) * 6).padStart(2, '0')}:00`
        })
      )))
    }),
    employees: ['a', 'b', 'c', 'd'].map(id => employee(
      `waiter-${id}`,
      [positionAssignment('waiter', 5)],
      { effectiveEmploymentRules: rules }
    )),
    positions: [{ id: 'waiter', name: 'Kelner', active: true }],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  const hours = Object.values(scheduledHours(result))
  assert.equal(result.assignments.length, 28)
  assert.ok(Math.max(...hours) - Math.min(...hours) <= 6)
})

test('wartość wyłączonego maksimum tygodniowego nie wpływa na wynik', () => {
  const makeInput = maximumWeeklyHours => solverInput({
    schedule: {
      id: 'weekly-maximum-off',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: Array.from({ length: 7 }, (_, index) => {
      const date = `2026-09-${String(index + 7).padStart(2, '0')}`
      return day(date, [vacancy(`shift-${date}`, 'cook')])
    }),
    employees: ['a', 'b'].map(id => employee(id, [
      positionAssignment('cook', 5)
    ], {
      effectiveEmploymentRules: balancingRules({
        targetHours: id === 'a' ? 1 : 999,
        maximumWeeklyHours
      })
    })),
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('off')
    }
  })

  const veryLow = generateScheduleProposal(makeInput(1))
  const veryHigh = generateScheduleProposal(makeInput(999))
  assert.deepEqual(veryLow.assignments, veryHigh.assignments)
  assert.equal(veryLow.warnings.some(item => (
    item.code === REASON_CODES.MAXIMUM_WEEKLY_HOURS ||
    item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )), false)
  assert.equal(
    veryLow.diagnostics.tieBreakTrace[0].workloadPenalty,
    veryHigh.diagnostics.tieBreakTrace[0].workloadPenalty
  )
})

test('pełna obsada pozostaje ważniejsza od sugestii celu', () => {
  const input = solverInput({
    employees: [employee('only-worker', [positionAssignment('cook', 5)], {
      effectiveEmploymentRules: balancingRules({ targetHours: 1 })
    })],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.status, 'complete')
  assert.equal(result.assignments.length, 1)
  assert.equal(result.unfilled.length, 0)
  assert.match(
    result.warnings.find(item => (
      item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
    ))?.message || '',
    /only-worker.*07\.09\.2026–13\.09\.2026/
  )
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

test('mały limit kończy wszystkie wakaty prawdziwymi rozstrzygnięciami', () => {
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
  assert.equal(
    result.unfilled[0].reasonCode,
    SOLVER_REASON_CODES.NO_ELIGIBLE_CANDIDATE
  )
  assert.equal(result.diagnostics.searchLimitReached, true)
  assert.equal(result.diagnostics.baseline.evaluatedVacancies, 2)
  assert.ok(result.warnings.some(item => (
    item.code === SOLVER_REASON_CODES.OPTIMIZATION_LIMIT_REACHED
  )))
})

test('miesięczny scenariusz ocenia i obsadza wszystkie 124 wakaty', () => {
  const result = generateScheduleProposal(octoberCompleteSearchInput())
  const assignedByPosition = Object.fromEntries(
    ['pizza', 'leader', 'waiter'].map(positionId => [
      positionId,
      result.assignments.filter(item => item.positionId === positionId).length
    ])
  )
  assert.equal(result.status, 'complete')
  assert.equal(result.assignments.length, 124)
  assert.equal(result.unfilled.length, 0)
  assert.deepEqual(assignedByPosition, {
    pizza: 31,
    leader: 31,
    waiter: 62
  })
  assert.equal(result.diagnostics.baseline.evaluatedVacancies, 124)
  assert.equal(result.unfilled.some(item => (
    item.reasonCode === SOLVER_REASON_CODES.SEARCH_LIMIT_REACHED
  )), false)
  assert.equal(result.warnings.some(item => (
    item.code === SOLVER_REASON_CODES.SEARCH_LIMIT_REACHED
  )), false)

  const weeklyHours = new Map()
  result.assignments.forEach(assignment => {
    const date = new Date(`${assignment.date}T00:00:00.000Z`)
    const weekday = date.getUTCDay() || 7
    date.setUTCDate(date.getUTCDate() + 4 - weekday)
    const week = date.toISOString().slice(0, 10)
    const key = `${assignment.employeeId}::${week}`
    const [fromHour, fromMinute] = assignment.from.split(':').map(Number)
    const [toHour, toMinute] = assignment.to.split(':').map(Number)
    const hours = ((toHour * 60 + toMinute) - (fromHour * 60 + fromMinute)) / 60
    weeklyHours.set(key, (weeklyHours.get(key) || 0) + hours)
  })
  assert.ok([...weeklyHours.values()].some(hours => hours > 48))
})

test('miesięczny wynik jest deterministyczny po zmianie kolejności wejścia', () => {
  const input = octoberCompleteSearchInput()
  const shuffled = structuredClone(input)
  shuffled.days.reverse()
  shuffled.days.forEach(item => item.shifts.reverse())
  shuffled.employees.reverse()

  assert.deepEqual(
    generateScheduleProposal(input),
    generateScheduleProposal(shuffled)
  )
})
