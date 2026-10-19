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

const targetRules = targetHours => ({
  targetHours: { applies: true, amount: targetHours, unit: 'week' },
  targetTolerance: { applies: false, minusHours: 0, plusHours: 0 },
  settlementPeriod: { applies: true, amount: 1, unit: 'month' },
  maximumDailyHours: { applies: false, hours: 24 },
  maximumWeeklyHours: { applies: false, hours: 168 },
  minimumRest: { applies: false, hours: 0 },
  minimumWeeklyRest: { applies: false, hours: 0 },
  maximumConsecutiveDays: { applies: false, days: 7 },
  weekendRotation: { applies: false },
  breaks: []
})

const fullWeek = shiftsByDate => Array.from({ length: 7 }, (_, index) => {
  const date = `2026-09-${String(index + 7).padStart(2, '0')}`
  return day(date, shiftsByDate[date] || [])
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
        positionAssignment('cook', 5),
        positionAssignment('pizza', 5)
      ])
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'cook-shift').employeeId, 'pawel')
  assert.equal(assignmentFor(result, 'pizza-shift').employeeId, 'roman')
})

test('ignorowanie gwiazdek usuwa ich wpływ na ranking i punktację', () => {
  const base = solverInput({
    employees: [
      employee('a-lower', [positionAssignment('cook', 2)]),
      employee('z-higher', [positionAssignment('cook', 5)])
    ]
  })
  const ignoredInput = structuredClone(base)
  ignoredInput.generatorSettings.competenceStars = {
    enabled: false,
    minimumAutomaticStars: 2
  }
  const preferredInput = structuredClone(base)
  preferredInput.generatorSettings.competenceStars = {
    enabled: true,
    minimumAutomaticStars: 2
  }

  const ignored = generateScheduleProposal(ignoredInput)
  const preferred = generateScheduleProposal(preferredInput)

  assert.equal(ignored.assignments[0].employeeId, 'a-lower')
  assert.equal(ignored.diagnostics.tieBreakTrace[0].competencyTotal, 0)
  assert.equal(ignored.diagnostics.tieBreakTrace[0].reserveAssignments, 0)
  assert.equal(preferred.assignments[0].employeeId, 'z-higher')
  assert.equal(preferred.diagnostics.tieBreakTrace[0].competencyTotal, 5)
})

test('ignorowanie gwiazdek nie uruchamia późniejszej zamiany stanowisk', () => {
  const base = solverInput({
    days: [day('2026-09-07', [
      vacancy('cook-shift', 'cook'),
      vacancy('pizza-shift', 'pizza')
    ])],
    employees: [
      employee('a-roman', [
        positionAssignment('cook', 5),
        positionAssignment('pizza', 5)
      ]),
      employee('z-pawel', [
        positionAssignment('cook', 5),
        positionAssignment('pizza', 4)
      ])
    ]
  })
  const ignoredInput = structuredClone(base)
  ignoredInput.generatorSettings.competenceStars = {
    enabled: false,
    minimumAutomaticStars: 2
  }
  const preferredInput = structuredClone(base)
  preferredInput.generatorSettings.competenceStars = {
    enabled: true,
    minimumAutomaticStars: 2
  }

  const ignored = generateScheduleProposal(ignoredInput)
  const preferred = generateScheduleProposal(preferredInput)

  assert.equal(assignmentFor(ignored, 'cook-shift').employeeId, 'a-roman')
  assert.equal(assignmentFor(ignored, 'pizza-shift').employeeId, 'z-pawel')
  assert.equal(ignored.diagnostics.tieBreakTrace[0].competencyTotal, 0)
  assert.equal(assignmentFor(preferred, 'cook-shift').employeeId, 'z-pawel')
  assert.equal(assignmentFor(preferred, 'pizza-shift').employeeId, 'a-roman')
  assert.equal(preferred.diagnostics.tieBreakTrace[0].competencyTotal, 10)
})

test('cel całej załogi wygrywa z wyższą kompetencją osiągniętego pracownika', () => {
  const manual = vacancy('already-worked', 'cook', {
    employeeId: 'worker-5',
    employeeNameSnapshot: 'worker-5',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL
  })
  const input = solverInput({
    schedule: {
      id: 'target-before-stars',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [manual],
      '2026-09-08': [vacancy('target-decision', 'cook')]
    }),
    employees: [
      employee('worker-4', [positionAssignment('cook', 4)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: targetRules(8)
      }),
      employee('worker-5', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: targetRules(8)
      })
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion'),
      competenceStars: { enabled: true, minimumAutomaticStars: 2 }
    }
  })

  const preferred = generateScheduleProposal(input)
  const ignoredInput = structuredClone(input)
  ignoredInput.generatorSettings.competenceStars.enabled = false
  const ignored = generateScheduleProposal(ignoredInput)

  assert.equal(assignmentFor(preferred, 'target-decision').employeeId, 'worker-4')
  assert.equal(assignmentFor(ignored, 'target-decision').employeeId, 'worker-4')
  assert.equal(preferred.diagnostics.tieBreakTrace[0].targetDeviationHours, 0)
  assert.equal(ignored.diagnostics.tieBreakTrace[0].targetDeviationHours, 0)
  assert.ok(preferred.diagnostics.localOptimizationEvaluations > 0)
  assert.equal(preferred.diagnostics.localOptimizationLimitReached, false)
  assert.equal(preferred.protectedAssignments[0].shiftId, 'already-worked')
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

test('dostępny rezerwowy 1★ wygrywa z kandydatem 5★ proszącym o wolne', () => {
  const input = solverInput({
    employees: [
      employee('available-reserve-1', [positionAssignment('cook', 1)]),
      employee('off-5', [positionAssignment('cook', 5)])
    ],
    availabilityByDate: {
      '2026-09-07': {
        'off-5': { type: 'preferred_off', source: 'employee' }
      }
    },
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      competenceStars: { enabled: true, minimumAutomaticStars: 1 }
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments[0].employeeId, 'available-reserve-1')
  assert.equal(result.assignments[0].warnings.length, 0)
  assert.equal(result.diagnostics.tieBreakTrace[0].reserveAssignments, 1)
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
    },
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      competenceStars: { enabled: true, minimumAutomaticStars: 1 }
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

const rulesForModeAudit = () => ({
  targetHours: { applies: false, amount: 8, unit: 'week' },
  targetTolerance: { applies: false, minusHours: 0, plusHours: 0 },
  settlementPeriod: { applies: true, amount: 1, unit: 'month' },
  maximumDailyHours: { applies: false, hours: 8 },
  maximumWeeklyHours: { applies: false, hours: 8 },
  minimumRest: { applies: false, hours: 11 },
  minimumWeeklyRest: { applies: false, hours: 35 },
  maximumConsecutiveDays: { applies: false, days: 6 },
  weekendRotation: {
    applies: false,
    maxConsecutiveSaturdays: 1,
    maxConsecutiveSundays: 1
  },
  breaks: []
})

const inputForProfileRuleAudit = (rule, mode) => {
  const rules = rulesForModeAudit()
  rules[rule].applies = true
  let days
  let history = {
    isContinuous: true,
    dateFrom: '2026-08-31',
    dateTo: '2026-09-06',
    days: []
  }

  if (rule === 'maximumDailyHours') {
    days = [day('2026-09-07', [
      vacancy('manual', 'cook', {
        from: '06:00',
        to: '14:00',
        employeeId: 'worker',
        employeeNameSnapshot: 'worker',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      }),
      vacancy('candidate', 'cook', { from: '15:00', to: '23:00' })
    ])]
  } else if (rule === 'maximumWeeklyHours' || rule === 'targetHours') {
    days = fullWeek({
      '2026-09-07': [vacancy('manual', 'cook', {
        employeeId: 'worker',
        employeeNameSnapshot: 'worker',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      })],
      '2026-09-08': [vacancy('candidate', 'cook')]
    })
  } else if (rule === 'minimumRest') {
    days = [
      day('2026-09-07', [vacancy('manual', 'cook', {
        from: '16:00',
        to: '23:00',
        employeeId: 'worker',
        employeeNameSnapshot: 'worker',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      })]),
      day('2026-09-08', [vacancy('candidate', 'cook', {
        from: '06:00',
        to: '14:00'
      })])
    ]
  } else if (
    rule === 'minimumWeeklyRest' ||
    rule === 'maximumConsecutiveDays'
  ) {
    days = fullWeek(Object.fromEntries(
      Array.from({ length: 7 }, (_, index) => {
        const date = `2026-09-${String(index + 7).padStart(2, '0')}`
        return [date, [vacancy(
          index === 6 ? 'candidate' : `manual-${index}`,
          'cook',
          index === 6 ? { from: '09:00', to: '22:00' } : {
            from: '09:00',
            to: '22:00',
            employeeId: 'worker',
            employeeNameSnapshot: 'worker',
            assignmentSource: ASSIGNMENT_SOURCES.MANUAL
          }
        )]]
      })
    ))
  } else if (rule === 'weekendRotation') {
    days = [day('2026-09-12', [vacancy('candidate', 'cook')])]
    history = {
      isContinuous: true,
      dateFrom: '2026-09-05',
      dateTo: '2026-09-11',
      days: [day('2026-09-05', [vacancy('history-saturday', 'cook', {
        employeeId: 'worker',
        employeeNameSnapshot: 'worker',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      })])]
    }
  }

  const base = createGeneratorInputFixture()
  return solverInput({
    schedule: {
      id: `audit-${rule}-${mode}`,
      dateFrom: days[0].date,
      dateTo: days.at(-1).date,
      workingRevision: 1
    },
    days,
    employees: [employee('worker', [positionAssignment('cook', 5)], {
      employmentProfileId: 'profile',
      effectiveEmploymentRules: rules
    })],
    generatorSettings: {
      ...base.generatorSettings,
      useEmploymentProfiles: true,
      profileRules: {
        ...Object.fromEntries(Object.keys(base.generatorSettings.profileRules)
          .map(key => [key, { mode: 'off' }])),
        [rule]: { mode }
      }
    },
    history
  })
}

test('publiczny solver respektuje hard, suggestion i off dla każdej wykonywalnej reguły profilu', async t => {
  const cases = [
    ['targetHours', REASON_CODES.TARGET_HOURS_UPPER_BOUND],
    ['maximumDailyHours', REASON_CODES.MAXIMUM_DAILY_HOURS],
    ['maximumWeeklyHours', REASON_CODES.MAXIMUM_WEEKLY_HOURS],
    ['minimumRest', REASON_CODES.MINIMUM_REST],
    ['minimumWeeklyRest', REASON_CODES.MINIMUM_WEEKLY_REST],
    ['maximumConsecutiveDays', REASON_CODES.MAXIMUM_CONSECUTIVE_DAYS],
    ['weekendRotation', REASON_CODES.WEEKEND_ROTATION]
  ]

  for (const [rule, reasonCode] of cases) {
    await t.test(rule, () => {
      const hard = generateScheduleProposal(inputForProfileRuleAudit(
        rule,
        'hard'
      ))
      const suggestion = generateScheduleProposal(inputForProfileRuleAudit(
        rule,
        'suggestion'
      ))
      const off = generateScheduleProposal(inputForProfileRuleAudit(
        rule,
        'off'
      ))

      assert.equal(hard.assignments.length, 0)
      assert.equal(suggestion.assignments.length, 1)
      assert.ok(suggestion.assignments[0].warnings.some(warning => (
        warning.code === reasonCode
      )))
      assert.equal(off.assignments.length, 1)
      assert.equal(off.assignments[0].warnings.some(warning => (
        warning.code === reasonCode
      )), false)
    })
  }
})

test('wyłączenie profili usuwa ich ukryty wpływ na ranking i raport celu', () => {
  const base = solverInput({
    schedule: {
      id: 'profiles-disabled',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [vacancy('decision', 'cook')]
    }),
    employees: [
      employee('a-small-target', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-4',
        effectiveEmploymentRules: targetRules(4)
      }),
      employee('z-matching-target', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: targetRules(8)
      })
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      useEmploymentProfiles: true,
      profileRules: allProfileRules('suggestion')
    }
  })
  const enabled = generateScheduleProposal(base)
  const disabledInput = structuredClone(base)
  disabledInput.generatorSettings.useEmploymentProfiles = false
  const disabled = generateScheduleProposal(disabledInput)

  assert.equal(assignmentFor(enabled, 'decision').employeeId, 'z-matching-target')
  assert.equal(assignmentFor(disabled, 'decision').employeeId, 'a-small-target')
  assert.equal(disabled.diagnostics.tieBreakTrace[0].targetDeviationHours, 0)
  assert.equal(disabled.limitations.some(item => (
    item.code === LIMITATION_CODES.TARGET_HOURS_DATA_INCOMPLETE
  )), false)
  assert.ok(disabled.employeeSummaries.every(item => item.targetMode === 'off'))
})

test('twardy cel obejmuje miesiąc i okres rozliczeniowy, a nie tylko tydzień', () => {
  for (const targetUnit of ['month', 'settlementPeriod']) {
    const rules = rulesForModeAudit()
    rules.targetHours = { applies: true, amount: 8, unit: targetUnit }
    rules.settlementPeriod = {
      applies: true,
      amount: 2,
      unit: 'week',
      startDate: '2026-09-07'
    }
    const input = solverInput({
      schedule: {
        id: `target-${targetUnit}`,
        dateFrom: '2026-09-07',
        dateTo: '2026-09-08',
        workingRevision: 1
      },
      days: [
        day('2026-09-07', [vacancy('manual', 'cook', {
          employeeId: 'worker',
          employeeNameSnapshot: 'worker',
          assignmentSource: ASSIGNMENT_SOURCES.MANUAL
        })]),
        day('2026-09-08', [vacancy('candidate', 'cook')])
      ],
      employees: [employee('worker', [positionAssignment('cook', 5)], {
        employmentProfileId: `profile-${targetUnit}`,
        effectiveEmploymentRules: rules
      })],
      generatorSettings: {
        ...createGeneratorInputFixture().generatorSettings,
        profileRules: {
          ...allProfileRules('off'),
          targetHours: { mode: 'hard' }
        }
      }
    })

    const result = generateScheduleProposal(input)
    assert.equal(result.assignments.length, 0, targetUnit)
    assert.ok(result.unfilled[0].hardRuleFailures.some(failure => (
      failure.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
    )), targetUnit)
  }
})

test('przerwy są informacyjne niezależnie od starych danych i trybu reguły', () => {
  const variants = [
    {
      mode: 'hard',
      breaks: [{
        id: 'legacy-unpaid-break',
        applies: true,
        afterHours: 4,
        minutes: 60,
        includedInWorkTime: false
      }]
    },
    {
      mode: 'suggestion',
      breaks: [{
        id: 'paid-break',
        applies: true,
        afterHours: 6,
        minutes: 15,
        includedInWorkTime: true
      }]
    },
    { mode: 'off', breaks: [] }
  ]
  const results = variants.map(({ mode, breaks }) => generateScheduleProposal(
    solverInput({
      employees: [employee('worker', [positionAssignment('cook', 5)], {
        employmentProfileId: 'break-profile',
        effectiveEmploymentRules: {
          ...rulesForModeAudit(),
          breaks
        }
      })],
      generatorSettings: {
        ...createGeneratorInputFixture().generatorSettings,
        profileRules: {
          ...allProfileRules('off'),
          breaks: { mode }
        }
      }
    })
  ))
  const comparableResult = result => ({
    status: result.status,
    assignments: result.assignments,
    unfilled: result.unfilled,
    warnings: result.warnings,
    limitations: result.limitations,
    employeeSummaries: result.employeeSummaries,
    tieBreakTrace: result.diagnostics.tieBreakTrace
  })

  assert.equal(results[0].assignments.length, 1)
  assert.equal(results[0].employeeSummaries[0].assignedHours, 8)
  assert.deepEqual(comparableResult(results[0]), comparableResult(results[1]))
  assert.deepEqual(comparableResult(results[0]), comparableResult(results[2]))
  results.forEach(result => {
    assert.equal(result.warnings.some(item => item.rule === 'breaks'), false)
    assert.equal(result.limitations.some(item => (
      item.code === LIMITATION_CODES.BREAK_PLACEMENT_NOT_AVAILABLE
    )), false)
  })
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

test('kwadratowe odchylenie celu rozróżnia proporcjonalny niedobór od pozostawienia osoby z zerem', () => {
  const shifts = ['07', '08', '09'].map((dayNumber, index) => vacancy(
    `shortage-${index + 1}`,
    'cook',
    { from: '08:00', to: '18:00' }
  ))
  const input = solverInput({
    schedule: {
      id: 'target-shortage',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [shifts[0]],
      '2026-09-08': [shifts[1]],
      '2026-09-09': [shifts[2]]
    }),
    employees: [
      employee('target-40', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-40',
        effectiveEmploymentRules: targetRules(40)
      }),
      employee('target-20', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-20',
        effectiveEmploymentRules: targetRules(20)
      })
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  assert.deepEqual(scheduledHours(result), {
    'target-20': 10,
    'target-40': 20
  })
  assert.equal(result.diagnostics.tieBreakTrace[0].targetDeviationHours, 0.5)
  assert.equal(result.assignments.length, 3)
  assert.equal(result.unfilled.length, 0)
})

test('brak godzin nie uzasadnia naruszenia prośby o wolne przy tej samej obsadzie', () => {
  const manual = vacancy('roman-target', 'cook', {
    employeeId: 'roman',
    employeeNameSnapshot: 'roman',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL
  })
  const input = solverInput({
    schedule: {
      id: 'preferred-off-before-target',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [manual],
      '2026-09-08': [vacancy('decision', 'cook')]
    }),
    employees: [
      employee('pawel', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: targetRules(8)
      }),
      employee('roman', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: targetRules(8)
      })
    ],
    availabilityByDate: {
      '2026-09-08': {
        pawel: { type: 'preferred_off', source: 'employee' }
      }
    },
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'decision').employeeId, 'roman')
  assert.equal(result.unfilled.length, 0)
  assert.equal(result.assignments.some(item => item.warnings.some(warning => (
    warning.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
  ))), false)
})

test('prośba o wolne może zostać naruszona, gdy alternatywę blokuje twarde maksimum', () => {
  const hardMaximumRules = {
    ...targetRules(8),
    maximumWeeklyHours: { applies: true, hours: 8 }
  }
  const manual = vacancy('roman-maximum', 'cook', {
    employeeId: 'roman',
    employeeNameSnapshot: 'roman',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL
  })
  const input = solverInput({
    schedule: {
      id: 'preferred-off-needed-for-coverage',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [manual],
      '2026-09-08': [vacancy('decision', 'cook')]
    }),
    employees: [
      employee('pawel', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: hardMaximumRules
      }),
      employee('roman', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: hardMaximumRules
      })
    ],
    availabilityByDate: {
      '2026-09-08': {
        pawel: { type: 'preferred_off', source: 'employee' }
      }
    },
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: {
        ...allProfileRules('suggestion'),
        maximumWeeklyHours: { mode: 'hard' }
      }
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'decision').employeeId, 'pawel')
  assert.ok(assignmentFor(result, 'decision').warnings.some(warning => (
    warning.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
  )))
  assert.equal(result.unfilled.length, 0)
})

test('osiągnięty cel nie wyklucza kandydata', () => {
  const input = solverInput({
    schedule: {
      id: 'target-is-not-maximum',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [vacancy('target-reached', 'cook', {
        employeeId: 'roman',
        employeeNameSnapshot: 'roman',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      })],
      '2026-09-08': [vacancy('after-target', 'cook')]
    }),
    employees: [employee('roman', [positionAssignment('cook', 5)], {
      employmentProfileId: 'target-8',
      effectiveEmploymentRules: targetRules(8)
    })],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'after-target').employeeId, 'roman')
  assert.ok(assignmentFor(result, 'after-target').warnings.some(warning => (
    warning.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )))
})

test('układ między dniami zachowuje prośbę o wolne bez utraty obsady', () => {
  const weeklyMaximumRules = {
    ...targetRules(8),
    maximumWeeklyHours: { applies: true, hours: 8 }
  }
  const input = solverInput({
    schedule: {
      id: 'preferred-off-cross-day',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [vacancy('day-off-request', 'cook')],
      '2026-09-08': [vacancy('other-day', 'cook')]
    }),
    employees: ['pawel', 'roman'].map(id => employee(
      id,
      [positionAssignment('cook', 5)],
      {
        employmentProfileId: 'target-8',
        effectiveEmploymentRules: weeklyMaximumRules
      }
    )),
    availabilityByDate: {
      '2026-09-07': {
        pawel: { type: 'preferred_off', source: 'employee' }
      }
    },
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: {
        ...allProfileRules('suggestion'),
        maximumWeeklyHours: { mode: 'hard' }
      }
    }
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments.length, 2)
  assert.equal(assignmentFor(result, 'day-off-request').employeeId, 'roman')
  assert.equal(assignmentFor(result, 'other-day').employeeId, 'pawel')
  assert.equal(result.warnings.some(warning => (
    warning.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
  )), false)
})

const manualTwelveHourShift = ({ id, date, employeeId = 'roman' }) => (
  vacancy(id, 'cook', {
    from: '10:00',
    to: '22:00',
    employeeId,
    employeeNameSnapshot: employeeId,
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL,
    date
  })
)

const isolatedLimitInput = ({ rule, mode }) => {
  const dates = Array.from({ length: 6 }, (_, index) => (
    `2026-09-${String(index + 7).padStart(2, '0')}`
  ))
  const romanRules = {
    ...targetRules(40),
    maximumWeeklyHours: {
      applies: rule === 'maximumWeeklyHours',
      hours: 67
    },
    maximumConsecutiveDays: {
      applies: rule === 'maximumConsecutiveDays',
      days: 5
    }
  }
  const days = dates.map((date, index) => day(date, [
    index < 5
      ? manualTwelveHourShift({ id: `manual-${index + 1}`, date })
      : vacancy('decision', 'cook', { from: '10:00', to: '22:00' })
  ]))

  return solverInput({
    schedule: {
      id: `isolated-${rule}-${mode}`,
      dateFrom: dates[0],
      dateTo: dates.at(-1),
      workingRevision: 1
    },
    days,
    employees: [
      employee('roman', [positionAssignment('cook', 5)], {
        effectiveEmploymentRules: romanRules
      }),
      employee('pawel', [positionAssignment('cook', 5)], {
        effectiveEmploymentRules: romanRules
      })
    ],
    availabilityByDate: {
      [dates.at(-1)]: {
        pawel: { type: 'preferred_off', source: 'employee' }
      }
    },
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: {
        ...allProfileRules('off'),
        [rule]: { mode }
      }
    }
  })
}

for (const scenario of [
  {
    rule: 'maximumWeeklyHours',
    code: REASON_CODES.MAXIMUM_WEEKLY_HOURS,
    label: 'maksimum tygodniowe 67 h przy istniejących 60 h'
  },
  {
    rule: 'maximumConsecutiveDays',
    code: REASON_CODES.MAXIMUM_CONSECUTIVE_DAYS,
    label: 'limit pięciu kolejnych dni pracy'
  }
]) {
  test(`${scenario.label}: hard wybiera jedyną alternatywę mimo prośby o wolne`, () => {
    const result = generateScheduleProposal(isolatedLimitInput({
      rule: scenario.rule,
      mode: 'hard'
    }))

    assert.equal(assignmentFor(result, 'decision').employeeId, 'pawel')
    assert.ok(assignmentFor(result, 'decision').warnings.some(warning => (
      warning.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
    )))
    assert.equal(result.unfilled.length, 0)
  })

  test(`${scenario.label}: suggestion nie działa jak twardy zakaz`, () => {
    const result = generateScheduleProposal(isolatedLimitInput({
      rule: scenario.rule,
      mode: 'suggestion'
    }))
    const decision = assignmentFor(result, 'decision')

    assert.equal(decision.employeeId, 'roman')
    assert.ok(decision.warnings.some(warning => warning.code === scenario.code))
    assert.equal(decision.warnings.some(warning => (
      warning.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
    )), false)
  })

  test(`${scenario.label}: off usuwa wpływ reguły z decyzji i ostrzeżeń`, () => {
    const result = generateScheduleProposal(isolatedLimitInput({
      rule: scenario.rule,
      mode: 'off'
    }))
    const decision = assignmentFor(result, 'decision')

    assert.equal(decision.employeeId, 'roman')
    assert.equal(decision.warnings.some(warning => warning.code === scenario.code), false)
    assert.equal(decision.warnings.some(warning => (
      warning.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF
    )), false)
  })
}

test('pracownik bez celu korzysta z neutralnego rozkładu po realizacji aktywnego celu', () => {
  const input = solverInput({
    schedule: {
      id: 'mixed-targets',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [vacancy('mixed-1', 'cook')],
      '2026-09-08': [vacancy('mixed-2', 'cook')],
      '2026-09-09': [vacancy('mixed-3', 'cook')]
    }),
    employees: [
      employee('with-target', [positionAssignment('cook', 5)], {
        employmentProfileId: 'target-16',
        effectiveEmploymentRules: targetRules(16)
      }),
      employee('without-target', [positionAssignment('cook', 5)])
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  assert.deepEqual(scheduledHours(result), {
    'with-target': 16,
    'without-target': 8
  })
  assert.equal(result.status, 'complete')
})

test('godziny celu są liczone łącznie ze wszystkich stanowisk', () => {
  const input = solverInput({
    schedule: {
      id: 'multi-position-target',
      dateFrom: '2026-09-07',
      dateTo: '2026-09-13',
      workingRevision: 1
    },
    days: fullWeek({
      '2026-09-07': [vacancy('cook-hours', 'cook')],
      '2026-09-08': [vacancy('pizza-hours', 'pizza')]
    }),
    employees: [
      employee('multi-position', [
        positionAssignment('cook', 5),
        positionAssignment('pizza', 4)
      ], {
        employmentProfileId: 'target-16',
        effectiveEmploymentRules: targetRules(16)
      }),
      employee('cook-only', [positionAssignment('cook', 4)]),
      employee('pizza-only', [positionAssignment('pizza', 5)])
    ],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion')
    }
  })

  const result = generateScheduleProposal(input)
  const summary = result.employeeSummaries.find(item => (
    item.employeeId === 'multi-position'
  ))
  assert.equal(summary.assignedHours, 16)
  assert.equal(summary.targetPeriods[0].assignedHours, 16)
})

test('zanonimizowany przypadek lutowy nie pozostawia pracownika z celem bez godzin', () => {
  const days = Array.from({ length: 28 }, (_, index) => {
    const date = new Date(Date.UTC(2027, 1, index + 1))
      .toISOString().slice(0, 10)
    return day(date, [vacancy(`pizza-${date}`, 'pizza', {
      from: '10:00',
      to: '22:00'
    })])
  })
  const input = solverInput({
    schedule: {
      id: 'anonymous-february-regression',
      dateFrom: '2027-02-01',
      dateTo: '2027-02-28',
      workingRevision: 1
    },
    days,
    employees: [
      employee('worker-a', [positionAssignment('pizza', 5)], {
        employmentProfileId: 'target-30',
        effectiveEmploymentRules: targetRules(30)
      }),
      employee('worker-b', [positionAssignment('pizza', 4)], {
        employmentProfileId: 'target-52',
        effectiveEmploymentRules: targetRules(52)
      }),
      employee('worker-c', [positionAssignment('pizza', 5)], {
        employmentProfileId: 'target-54',
        effectiveEmploymentRules: targetRules(54)
      })
    ],
    positions: [{ id: 'pizza', name: 'Pizzer', active: true }],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: allProfileRules('suggestion'),
      competenceStars: { enabled: true, minimumAutomaticStars: 2 }
    }
  })

  for (const enabled of [true, false]) {
    const variant = structuredClone(input)
    variant.generatorSettings.competenceStars.enabled = enabled
    const result = generateScheduleProposal(variant)
    const hours = scheduledHours(result)

    assert.equal(result.status, 'complete')
    assert.equal(result.assignments.length, 28)
    assert.deepEqual(hours, {
      'worker-a': 96,
      'worker-b': 96,
      'worker-c': 144
    })
    assert.ok(hours['worker-b'] >= hours['worker-a'])
    assert.equal(result.unfilled.length, 0)
    assert.equal(result.diagnostics.searchLimitReached, true)
    assert.equal(result.diagnostics.localOptimizationLimitReached, false)
  }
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
