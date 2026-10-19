import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIGNMENT_SOURCES
} from '../src/utils/scheduleAssignments.js'
import {
  REASON_CODES,
  createGeneratorInputFixture,
  evaluateTargetHours,
  generateScheduleProposal
} from '../src/domain/scheduleGenerator/index.js'

const positionAssignment = competencyStars => ({
  positionId: 'cook',
  competencyStars
})

const rules = ({
  targetHours = 16,
  minusHours = 1,
  plusHours = 1,
  unit = 'week'
} = {}) => ({
  targetHours: { applies: true, amount: targetHours, unit },
  targetTolerance: { applies: true, minusHours, plusHours },
  settlementPeriod: {
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: null
  },
  maximumDailyHours: { applies: false, hours: 24 },
  maximumWeeklyHours: { applies: false, hours: 168 },
  minimumRest: { applies: false, hours: 0 },
  minimumWeeklyRest: { applies: false, hours: 0 },
  maximumConsecutiveDays: { applies: false, days: 31 },
  weekendRotation: { applies: false },
  breaks: []
})

const employee = (id, competencyStars, targetRules = rules()) => ({
  id,
  fullNameSnapshot: id,
  active: true,
  positionAssignments: [positionAssignment(competencyStars)],
  employmentProfileId: `profile-${id}`,
  employmentPercentage: 100,
  effectiveEmploymentRules: targetRules,
  individualScheduleSettings: {}
})

const shift = (id, {
  from = '09:00',
  to = '17:00',
  employeeId = null
} = {}) => ({
  id,
  shiftGroupId: `group-${id}`,
  positionId: 'cook',
  positionNameSnapshot: 'Kucharz',
  from,
  to,
  employeeId,
  employeeNameSnapshot: employeeId,
  assignmentSource: employeeId ? ASSIGNMENT_SOURCES.MANUAL : null,
  decision: null,
  warnings: []
})

const day = (date, shifts = []) => ({ id: date, date, shifts })

const profileModes = targetMode => ({
  targetHours: { mode: targetMode },
  maximumDailyHours: { mode: 'off' },
  maximumWeeklyHours: { mode: 'off' },
  minimumRest: { mode: 'off' },
  minimumWeeklyRest: { mode: 'off' },
  maximumConsecutiveDays: { mode: 'off' },
  weekendRotation: { mode: 'off' },
  breaks: { mode: 'off' }
})

const solverInput = ({
  employees,
  days,
  targetMode = 'suggestion',
  dateFrom = '2026-09-07',
  dateTo = '2026-09-13'
}) => createGeneratorInputFixture({
  schedule: {
    id: 'target-tolerance',
    dateFrom,
    dateTo,
    workingRevision: 1
  },
  days,
  employees,
  positions: [{ id: 'cook', name: 'Kucharz', active: true }],
  generatorSettings: {
    ...createGeneratorInputFixture().generatorSettings,
    useEmploymentProfiles: true,
    profileRules: profileModes(targetMode),
    competenceStars: { enabled: true, minimumAutomaticStars: 2 }
  },
  history: {
    isContinuous: true,
    dateFrom: '2026-08-31',
    dateTo: '2026-09-06',
    days: []
  }
})

const assignmentFor = (result, shiftId) => result.assignments.find(item => (
  item.shiftId === shiftId
))

test('obustronna tolerancja tworzy domknięty przedział bez preferencji dokładnego celu', () => {
  for (const assignedHours of [150, 151, 159, 160, 169, 170]) {
    const result = evaluateTargetHours({
      assignedHours,
      targetHours: 160,
      targetTolerance: { applies: true, minusHours: 10, plusHours: 10 }
    })
    assert.equal(result.withinTolerance, true, assignedHours)
    assert.equal(result.deviationHours, 0, assignedHours)
    assert.equal(result.relativeSquaredDeviation, 0, assignedHours)
  }

  const below = evaluateTargetHours({
    assignedHours: 149,
    targetHours: 160,
    targetTolerance: { applies: true, minusHours: 10, plusHours: 10 }
  })
  const above = evaluateTargetHours({
    assignedHours: 171,
    targetHours: 160,
    targetTolerance: { applies: true, minusHours: 10, plusHours: 10 }
  })

  assert.equal(below.deviationHours, 1)
  assert.equal(above.deviationHours, 1)
  assert.equal(below.relativeSquaredDeviation, (1 / 160) ** 2)
  assert.equal(above.relativeSquaredDeviation, (1 / 160) ** 2)
})

test('ocena obsługuje asymetrię, zerową tolerancję, różne cele i cel zero', () => {
  const asymmetric = evaluateTargetHours({
    assignedHours: 79,
    targetHours: 100,
    targetTolerance: { applies: true, minusHours: 20, plusHours: 5 }
  })
  assert.equal(asymmetric.lowerBound, 80)
  assert.equal(asymmetric.upperBound, 105)
  assert.equal(asymmetric.deviationHours, 1)

  const noTolerance = evaluateTargetHours({
    assignedHours: 99,
    targetHours: 100,
    targetTolerance: { applies: false, minusHours: 20, plusHours: 20 }
  })
  assert.equal(noTolerance.lowerBound, 100)
  assert.equal(noTolerance.upperBound, 100)

  const target100 = evaluateTargetHours({
    assignedHours: 90,
    targetHours: 100,
    targetTolerance: { applies: false }
  })
  const target50 = evaluateTargetHours({
    assignedHours: 45,
    targetHours: 50,
    targetTolerance: { applies: false }
  })
  assert.equal(target100.relativeSquaredDeviation, target50.relativeSquaredDeviation)

  assert.equal(evaluateTargetHours({
    assignedHours: 8,
    targetHours: null,
    targetTolerance: { applies: true, minusHours: 1, plusHours: 1 }
  }), null)
  assert.deepEqual(evaluateTargetHours({
    assignedHours: 5,
    targetHours: 0,
    targetTolerance: { applies: true, minusHours: 2, plusHours: 4 }
  }), {
    targetHours: 0,
    lowerBound: 0,
    upperBound: 4,
    assignedHours: 5,
    deviationHours: 1,
    withinTolerance: false,
    relativeSquaredDeviation: 0
  })
})

test('publiczny generator ocenia dodanie całej zmiany względem granic tolerancji', () => {
  const input = solverInput({
    employees: [employee('a-15-hours', 4), employee('b-16-hours', 5)],
    days: [
      day('2026-09-07', [
        shift('a-first', {
          from: '08:00',
          to: '15:30',
          employeeId: 'a-15-hours'
        }),
        shift('b-first', {
          from: '16:00',
          to: '00:00',
          employeeId: 'b-16-hours'
        })
      ]),
      day('2026-09-08', [
        shift('a-second', {
          from: '08:00',
          to: '15:30',
          employeeId: 'a-15-hours'
        }),
        shift('b-second', {
          from: '16:00',
          to: '00:00',
          employeeId: 'b-16-hours'
        })
      ]),
      day('2026-09-09', [shift('decision', {
        from: '10:00',
        to: '12:00'
      })]),
      day('2026-09-10'),
      day('2026-09-11'),
      day('2026-09-12'),
      day('2026-09-13')
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'decision').employeeId, 'a-15-hours')
  assert.equal(result.unfilled.length, 0)
  assert.deepEqual(Object.fromEntries(result.employeeSummaries.map(item => [
    item.employeeId,
    item.targetPeriods[0].deviationHours
  ])), {
    'a-15-hours': 0,
    'b-16-hours': 0
  })
})

test('wewnątrz tolerancji późniejsze kryterium kompetencji rozstrzyga remis', () => {
  const wideToleranceRules = rules({ minusHours: 4, plusHours: 4 })
  const input = solverInput({
    employees: [
      employee('a-14-hours', 4, wideToleranceRules),
      employee('b-12-hours', 5, wideToleranceRules)
    ],
    days: [
      day('2026-09-07', [
        shift('a-manual', {
          from: '08:00',
          to: '22:00',
          employeeId: 'a-14-hours'
        }),
        shift('b-manual', {
          from: '08:00',
          to: '20:00',
          employeeId: 'b-12-hours'
        })
      ]),
      day('2026-09-08', [shift('decision', {
        from: '10:00',
        to: '12:00'
      })]),
      day('2026-09-09'),
      day('2026-09-10'),
      day('2026-09-11'),
      day('2026-09-12'),
      day('2026-09-13')
    ]
  })

  const result = generateScheduleProposal(input)
  assert.equal(assignmentFor(result, 'decision').employeeId, 'b-12-hours')
  assert.equal(result.diagnostics.tieBreakTrace[0].targetDeviationHours, 0)
})

test('twarda i sugerowana górna granica pozostają niezależne od dolnej tolerancji', () => {
  const targetRules = rules({
    targetHours: 16,
    minusHours: 4,
    plusHours: 4
  })
  const makeInput = (mode, decisionHours = 5) => solverInput({
    targetMode: mode,
    employees: [employee('worker', 5, targetRules)],
    days: [
      day('2026-09-07', [shift('manual', {
        from: '08:00',
        to: '00:00',
        employeeId: 'worker'
      })]),
      day('2026-09-08', [shift('decision', {
        from: '08:00',
        to: `${String(8 + decisionHours).padStart(2, '0')}:00`
      })]),
      day('2026-09-09'),
      day('2026-09-10'),
      day('2026-09-11'),
      day('2026-09-12'),
      day('2026-09-13')
    ]
  })

  const hardAtBoundary = generateScheduleProposal(makeInput('hard', 4))
  const hardAboveBoundary = generateScheduleProposal(makeInput('hard', 5))
  const suggestion = generateScheduleProposal(makeInput('suggestion', 5))
  const off = generateScheduleProposal(makeInput('off', 5))

  assert.equal(hardAtBoundary.assignments.length, 1)
  assert.equal(hardAboveBoundary.assignments.length, 0)
  assert.ok(hardAboveBoundary.unfilled[0].hardRuleFailures.some(item => (
    item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )))
  assert.equal(suggestion.assignments.length, 1)
  assert.ok(suggestion.assignments[0].warnings.some(item => (
    item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )))
  assert.equal(off.assignments.length, 1)
  assert.equal(off.assignments[0].warnings.some(item => (
    item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )), false)
})

test('brak wartości celu nie staje się zerem, a jawny cel zero zachowuje twardą granicę', () => {
  const missingTargetRules = rules({ targetHours: 16 })
  missingTargetRules.targetHours.amount = null
  const missing = generateScheduleProposal(solverInput({
    targetMode: 'hard',
    employees: [employee('missing-target', 5, missingTargetRules)],
    days: [
      day('2026-09-07', [shift('decision')]),
      day('2026-09-08'),
      day('2026-09-09'),
      day('2026-09-10'),
      day('2026-09-11'),
      day('2026-09-12'),
      day('2026-09-13')
    ]
  }))
  assert.equal(missing.assignments.length, 1)
  assert.equal(missing.employeeSummaries[0].targetHours, null)

  const zeroTargetRules = rules({
    targetHours: 0,
    minusHours: 0,
    plusHours: 0
  })
  const zero = generateScheduleProposal(solverInput({
    targetMode: 'hard',
    employees: [employee('zero-target', 5, zeroTargetRules)],
    days: [
      day('2026-09-07', [shift('decision')]),
      day('2026-09-08'),
      day('2026-09-09'),
      day('2026-09-10'),
      day('2026-09-11'),
      day('2026-09-12'),
      day('2026-09-13')
    ]
  }))
  assert.equal(zero.assignments.length, 0)
  assert.ok(zero.unfilled[0].hardRuleFailures.some(item => (
    item.code === REASON_CODES.TARGET_HOURS_UPPER_BOUND
  )))
})

test('ta sama tolerancja obowiązuje dla tygodnia, miesiąca i okresu rozliczeniowego', () => {
  for (const unit of ['week', 'month', 'settlementPeriod']) {
    const targetRules = rules({
      targetHours: 16,
      minusHours: 4,
      plusHours: 4,
      unit
    })
    const isWeek = unit === 'week'
    const dateFrom = isWeek ? '2026-09-07' : '2026-09-01'
    const dateTo = isWeek ? '2026-09-13' : '2026-09-30'
    const makeInput = decisionHours => solverInput({
      targetMode: 'hard',
      dateFrom,
      dateTo,
      employees: [employee('worker', 5, targetRules)],
      days: [
        day(dateFrom, [shift('manual', {
          from: '08:00',
          to: '00:00',
          employeeId: 'worker'
        })]),
        day(unit === 'week' ? '2026-09-08' : '2026-09-02', [
          shift('decision', {
            from: '08:00',
            to: `${String(8 + decisionHours).padStart(2, '0')}:00`
          })
        ])
      ]
    })

    assert.equal(
      generateScheduleProposal(makeInput(4)).assignments.length,
      1,
      `${unit}: górna granica`
    )
    assert.equal(
      generateScheduleProposal(makeInput(5)).assignments.length,
      0,
      `${unit}: powyżej górnej granicy`
    )
  }
})
