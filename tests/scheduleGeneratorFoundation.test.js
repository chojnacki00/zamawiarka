import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIGNMENT_SOURCES
} from '../src/utils/scheduleAssignments.js'
import {
  CANDIDATE_STATUSES,
  LIMITATION_CODES,
  REASON_CODES,
  VACANCY_STATUSES,
  createGeneratorEmployeeFixture,
  createGeneratorInputFixture,
  createGeneratorShiftFixture,
  describeSettlementPeriod,
  evaluateVacancyCandidates,
  normalizeScheduleGeneratorInput
} from '../src/domain/scheduleGenerator/index.js'

const candidateFor = (input, employeeId = 'employee-1') => (
  evaluateVacancyCandidates(input, {
    date: input.days[0].date,
    shiftId: input.days[0].shifts[0].id
  }).candidates.find(candidate => candidate.employeeId === employeeId)
)

const rulesWithoutRest = overrides => ({
  ...createGeneratorEmployeeFixture().effectiveEmploymentRules,
  minimumRest: { applies: false, hours: 11 },
  ...overrides
})

const inputWithExistingShift = ({
  vacancy = createGeneratorShiftFixture({ from: '18:00', to: '23:00' }),
  existing = createGeneratorShiftFixture({
    id: 'existing-1',
    from: '09:00',
    to: '17:00',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    assignmentSource: ASSIGNMENT_SOURCES.MANUAL
  }),
  rules = rulesWithoutRest(),
  mode = 'hard'
} = {}) => createGeneratorInputFixture({
  days: [{
    id: '2026-09-07',
    date: '2026-09-07',
    shifts: [vacancy, existing]
  }],
  employees: [createGeneratorEmployeeFixture({
    effectiveEmploymentRules: rules
  })],
  generatorSettings: {
    ...createGeneratorInputFixture().generatorSettings,
    profileRules: {
      ...createGeneratorInputFixture().generatorSettings.profileRules,
      maximumDailyHours: { mode },
      minimumRest: { mode: 'off' }
    }
  }
})

test('odrzuca nieaktywnego pracownika', () => {
  const input = createGeneratorInputFixture({
    employees: [createGeneratorEmployeeFixture({ active: false })]
  })
  const candidate = candidateFor(input)
  assert.equal(candidate.status, CANDIDATE_STATUSES.INELIGIBLE)
  assert.ok(candidate.reasons.some(reason => (
    reason.code === REASON_CODES.EMPLOYEE_INACTIVE
  )))
})

test('odrzuca pracownika bez kompetencji na stanowisku', () => {
  const input = createGeneratorInputFixture({
    employees: [createGeneratorEmployeeFixture({
      positionAssignments: []
    })]
  })
  const candidate = candidateFor(input)
  assert.equal(candidate.eligible, false)
  assert.ok(candidate.reasons.some(reason => (
    reason.code === REASON_CODES.POSITION_COMPETENCY_MISSING
  )))
})

test('minimum dla generatora blokuje niższą kompetencję niezależnie od preferowania gwiazdek', () => {
  const input = createGeneratorInputFixture({
    employees: [
      createGeneratorEmployeeFixture({
        id: 'reserve',
        positionAssignments: [{
          positionId: 'position-1',
          competencyStars: 1
        }]
      }),
      createGeneratorEmployeeFixture({
        id: 'expert',
        positionAssignments: [{
          positionId: 'position-1',
          competencyStars: 5
        }]
      })
    ]
  })
  for (const enabled of [true, false]) {
    const variant = structuredClone(input)
    variant.generatorSettings.competenceStars = {
      enabled,
      minimumAutomaticStars: 2
    }
    const result = evaluateVacancyCandidates(variant, {
      date: '2026-09-07',
      shiftId: 'shift-1'
    })
    const reserve = result.candidates.find(item => item.employeeId === 'reserve')
    const expert = result.candidates.find(item => item.employeeId === 'expert')

    assert.equal(reserve.eligible, false)
    assert.equal(reserve.status, CANDIDATE_STATUSES.INELIGIBLE)
    assert.ok(reserve.reasons.some(reason => (
      reason.code === REASON_CODES.COMPETENCY_BELOW_AUTOMATIC_MINIMUM
    )))
    assert.equal(expert.status, CANDIDATE_STATUSES.ELIGIBLE)
  }
})

test('kompetencja 1 gwiazdka pozostaje dostępna po ustawieniu minimum 1', () => {
  const input = createGeneratorInputFixture({
    employees: [createGeneratorEmployeeFixture({
      positionAssignments: [{
        positionId: 'position-1',
        competencyStars: 1
      }]
    })]
  })

  for (const enabled of [true, false]) {
    const variant = structuredClone(input)
    variant.generatorSettings.competenceStars = {
      enabled,
      minimumAutomaticStars: 1
    }
    assert.equal(candidateFor(variant).status, CANDIDATE_STATUSES.ELIGIBLE)
  }
})

test('nie mogę pracować wyklucza kandydata', () => {
  const input = createGeneratorInputFixture({
    availabilityByDate: {
      '2026-09-07': {
        'employee-1': { type: 'unavailable', source: 'employee' }
      }
    }
  })
  assert.ok(candidateFor(input).reasons.some(reason => (
    reason.code === REASON_CODES.AVAILABILITY_UNAVAILABLE
  )))
})

test('częściowa dyspozycyjność musi obejmować całą zmianę', () => {
  const input = createGeneratorInputFixture({
    availabilityByDate: {
      '2026-09-07': {
        'employee-1': {
          type: 'partial',
          timeFrom: '10:00',
          timeTo: '16:00',
          source: 'employee'
        }
      }
    }
  })
  assert.ok(candidateFor(input).reasons.some(reason => (
    reason.code === REASON_CODES.AVAILABILITY_OUTSIDE_HOURS
  )))
})

test('prośba o wolne jest silnym ostrzeżeniem, a nie wykluczeniem', () => {
  const input = createGeneratorInputFixture({
    availabilityByDate: {
      '2026-09-07': {
        'employee-1': { type: 'preferred_off', source: 'employee' }
      }
    }
  })
  const candidate = candidateFor(input)
  assert.equal(candidate.eligible, true)
  assert.equal(candidate.status, CANDIDATE_STATUSES.ELIGIBLE_WITH_WARNINGS)
  assert.ok(candidate.warnings.some(reason => (
    reason.code === REASON_CODES.AVAILABILITY_PREFERRED_OFF &&
    reason.penalty === 100
  )))
})

test('nakładająca się zmiana wyklucza kandydata', () => {
  const input = inputWithExistingShift({
    vacancy: createGeneratorShiftFixture({ from: '12:00', to: '20:00' })
  })
  assert.ok(candidateFor(input).reasons.some(reason => (
    reason.code === REASON_CODES.SHIFT_OVERLAP
  )))
})

test('druga nienakładająca się zmiana tego samego dnia jest dozwolona', () => {
  const input = inputWithExistingShift({
    vacancy: createGeneratorShiftFixture({ from: '14:00', to: '18:00' }),
    existing: createGeneratorShiftFixture({
      id: 'existing-1',
      from: '09:00',
      to: '13:00',
      employeeId: 'employee-1',
      assignmentSource: ASSIGNMENT_SOURCES.MANUAL
    }),
    rules: rulesWithoutRest({
      maximumDailyHours: { applies: true, hours: 8 }
    })
  })
  assert.equal(candidateFor(input).eligible, true)
})

test('przekroczenie maksimum dziennego w trybie hard wyklucza', () => {
  const input = inputWithExistingShift({
    rules: rulesWithoutRest({
      maximumDailyHours: { applies: true, hours: 12 }
    }),
    mode: 'hard'
  })
  const candidate = candidateFor(input)
  assert.ok(candidate.reasons.some(reason => (
    reason.code === REASON_CODES.MAXIMUM_DAILY_HOURS &&
    reason.mode === 'hard'
  )))
})

test('tryb suggestion ostrzega, ale nie wyklucza', () => {
  const input = inputWithExistingShift({
    rules: rulesWithoutRest({
      maximumDailyHours: { applies: true, hours: 12 }
    }),
    mode: 'suggestion'
  })
  const candidate = candidateFor(input)
  assert.equal(candidate.eligible, true)
  assert.ok(candidate.warnings.some(reason => (
    reason.code === REASON_CODES.MAXIMUM_DAILY_HOURS &&
    reason.mode === 'suggestion'
  )))
})

test('tryb off pomija regułę profilu', () => {
  const input = inputWithExistingShift({
    rules: rulesWithoutRest({
      maximumDailyHours: { applies: true, hours: 12 }
    }),
    mode: 'off'
  })
  const candidate = candidateFor(input)
  assert.equal(candidate.eligible, true)
  assert.equal(candidate.reasons.some(reason => (
    reason.code === REASON_CODES.MAXIMUM_DAILY_HOURS
  )), false)
  assert.equal(candidate.warnings.some(reason => (
    reason.code === REASON_CODES.MAXIMUM_DAILY_HOURS
  )), false)
})

test('minimalny odpoczynek korzysta z trybu reguły profilu', () => {
  const input = inputWithExistingShift({
    vacancy: createGeneratorShiftFixture({ from: '20:00', to: '23:00' }),
    existing: createGeneratorShiftFixture({
      id: 'existing-1',
      from: '09:00',
      to: '17:00',
      employeeId: 'employee-1',
      assignmentSource: ASSIGNMENT_SOURCES.MANUAL
    }),
    rules: {
      ...createGeneratorEmployeeFixture().effectiveEmploymentRules,
      maximumDailyHours: { applies: false, hours: 24 },
      minimumRest: { applies: true, hours: 11 }
    },
    mode: 'off'
  })
  input.generatorSettings.profileRules.minimumRest = { mode: 'hard' }
  const candidate = candidateFor(input)
  assert.ok(candidate.reasons.some(reason => (
    reason.code === REASON_CODES.MINIMUM_REST
  )))
})

test('przydział MANUAL jest chroniony przed oceną generatora', () => {
  const input = createGeneratorInputFixture({
    days: [{
      id: '2026-09-07',
      date: '2026-09-07',
      shifts: [createGeneratorShiftFixture({
        employeeId: 'employee-1',
        employeeNameSnapshot: 'Jan Kowalski',
        assignmentSource: ASSIGNMENT_SOURCES.MANUAL
      })]
    }]
  })
  const result = evaluateVacancyCandidates(input, {
    date: '2026-09-07',
    shiftId: 'shift-1'
  })
  assert.equal(result.status, VACANCY_STATUSES.PROTECTED_MANUAL_ASSIGNMENT)
  assert.equal(result.candidates.length, 0)
})

test('aktywna rotacja weekendów jest oceniana według profilu pracownika', () => {
  const saturdayShift = createGeneratorShiftFixture()
  const input = createGeneratorInputFixture({
    days: [{
      id: '2026-09-12',
      date: '2026-09-12',
      shifts: [saturdayShift]
    }],
    employees: [createGeneratorEmployeeFixture({
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        weekendRotation: {
          applies: true,
          maxConsecutiveSaturdays: 1,
          maxConsecutiveSundays: 1
        }
      }
    })],
    generatorSettings: {
      ...createGeneratorInputFixture().generatorSettings,
      profileRules: {
        ...createGeneratorInputFixture().generatorSettings.profileRules,
        weekendRotation: { mode: 'hard' },
        minimumRest: { mode: 'off' }
      }
    },
    history: {
      isContinuous: true,
      dateFrom: '2026-09-05',
      dateTo: '2026-09-11',
      days: [{
        id: '2026-09-05',
        date: '2026-09-05',
        shifts: [createGeneratorShiftFixture({
          id: 'history-1',
          employeeId: 'employee-1',
          assignmentSource: ASSIGNMENT_SOURCES.MANUAL
        })]
      }]
    }
  })
  assert.ok(candidateFor(input).reasons.some(reason => (
    reason.code === REASON_CODES.WEEKEND_ROTATION
  )))
})

test('profil pracy weekendowej z wyłączoną rotacją nie tworzy ograniczenia', () => {
  const input = createGeneratorInputFixture({
    days: [{
      id: '2026-09-12',
      date: '2026-09-12',
      shifts: [createGeneratorShiftFixture()]
    }],
    employees: [createGeneratorEmployeeFixture({
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        weekendRotation: {
          applies: false,
          maxConsecutiveSaturdays: 1,
          maxConsecutiveSundays: 1
        }
      }
    })]
  })
  const candidate = candidateFor(input)
  assert.equal(candidate.reasons.some(reason => (
    reason.code === REASON_CODES.WEEKEND_ROTATION
  )), false)
})

test('normalizuje okres rozliczeniowy wyłącznie w tygodniach i miesiącach', () => {
  for (const unit of ['week', 'month']) {
    const descriptor = describeSettlementPeriod({
      settlementPeriod: {
        applies: true,
        amount: 2,
        unit,
        startDate: '2026-09-03'
      }
    })
    assert.equal(descriptor.unit, unit)
    assert.equal(descriptor.amount, 2)
    assert.equal(descriptor.canResolveBoundary, true)
    assert.equal(descriptor.missingDecision, null)
  }
})

test('jawnie zgłasza brak początku okresu zamiast wymyślać jego granice', () => {
  const input = createGeneratorInputFixture({
    employees: [createGeneratorEmployeeFixture({
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        id: 'profile-1',
        name: 'Dwumiesięczny',
        targetHours: {
          applies: true,
          amount: 160,
          unit: 'settlementPeriod'
        },
        settlementPeriod: { applies: true, amount: 2, unit: 'month' }
      }
    })]
  })
  const result = evaluateVacancyCandidates(input, {
    date: '2026-09-07',
    shiftId: 'shift-1'
  })
  assert.ok(result.limitations.some(item => (
    item.code === LIMITATION_CODES.SETTLEMENT_PERIOD_START_MISSING
  )))
  assert.ok(result.limitations.some(item => (
    item.code === LIMITATION_CODES.SETTLEMENT_PERIOD_START_MISSING &&
    item.profileId === 'profile-1' &&
    item.message.includes('Dwumiesięczny')
  )))
  assert.ok(result.limitations.some(item => (
    item.code === LIMITATION_CODES.PERIOD_TARGET_BOUNDARY_UNRESOLVED
  )))
})

test('jawnie zgłasza zakres grafiku wcześniejszy niż pierwszy cykl profilu', () => {
  const input = createGeneratorInputFixture({
    schedule: {
      id: 'schedule-before-cycle',
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30',
      workingRevision: 1
    },
    employees: [createGeneratorEmployeeFixture({
      employmentProfileId: 'future-cycle',
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        id: 'future-cycle',
        name: 'Cykl od października',
        settlementPeriod: {
          applies: true,
          amount: 2,
          unit: 'week',
          startDate: '2026-10-01'
        }
      }
    })]
  })

  const result = evaluateVacancyCandidates(input, {
    dayId: input.days[0].id,
    shiftId: input.days[0].shifts[0].id
  })
  const limitation = result.limitations.find(item => (
    item.code === LIMITATION_CODES.SETTLEMENT_PERIOD_RANGE_BEFORE_START
  ))

  assert.equal(limitation.profileId, 'future-cycle')
  assert.equal(limitation.details.scheduleDateFrom, '2026-09-01')
  assert.equal(
    limitation.details.settlementPeriodStartDate,
    '2026-10-01'
  )
  assert.match(limitation.message, /Cykl od października/)
})

test('adapter dzieli ten sam grafik według okresu każdego profilu', () => {
  const input = createGeneratorInputFixture({
    schedule: {
      id: 'schedule-periods',
      dateFrom: '2026-09-20',
      dateTo: '2026-10-15',
      workingRevision: 1
    },
    employees: [{
      ...createGeneratorEmployeeFixture(),
      id: 'julia',
      employmentProfileId: 'monthly',
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        id: 'monthly',
        name: 'Miesięczny',
        settlementPeriod: { applies: true, amount: 1, unit: 'month' }
      }
    }, {
      ...createGeneratorEmployeeFixture(),
      id: 'pawel',
      employmentProfileId: 'two-weeks',
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        id: 'two-weeks',
        name: 'Dwa tygodnie',
        settlementPeriod: {
          applies: true,
          amount: 2,
          unit: 'week',
          startDate: '2026-09-10'
        }
      }
    }, {
      ...createGeneratorEmployeeFixture(),
      id: 'roman',
      employmentProfileId: 'quarter',
      effectiveEmploymentRules: {
        ...rulesWithoutRest(),
        id: 'quarter',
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

  const normalized = normalizeScheduleGeneratorInput(input)
  assert.deepEqual(
    normalized.settlementPeriods.map(item => ({
      employeeId: item.employeeId,
      fragments: item.periods.length
    })),
    [{ employeeId: 'julia', fragments: 2 },
      { employeeId: 'pawel', fragments: 3 },
      { employeeId: 'roman', fragments: 1 }]
  )
})

test('brak ciągłości daje jedno zbiorcze ostrzeżenie bez założenia wolnych dni', () => {
  const input = createGeneratorInputFixture({
    history: { isContinuous: false, days: [] }
  })
  const result = evaluateVacancyCandidates(input, {
    date: '2026-09-07',
    shiftId: 'shift-1'
  })
  assert.equal(result.contextWarnings.length, 1)
  assert.equal(
    result.contextWarnings[0].code,
    REASON_CODES.HISTORY_CONTINUITY_MISSING
  )
  assert.ok(result.contextWarnings[0].details.omittedCriteria.includes(
    'minimumRest'
  ))
  assert.equal(result.candidates[0].reasons.some(reason => (
    reason.code === REASON_CODES.HISTORY_CONTINUITY_MISSING
  )), false)
})

test('normalizacja nie modyfikuje danych wejściowych', () => {
  const input = createGeneratorInputFixture()
  const before = structuredClone(input)
  const normalized = normalizeScheduleGeneratorInput(input)
  normalized.days[0].shifts[0].from = '00:00'
  assert.deepEqual(input, before)
})
