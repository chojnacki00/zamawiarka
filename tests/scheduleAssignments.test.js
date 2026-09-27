import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIGNMENT_SOURCES,
  SHIFT_ORIGINS,
  assignShiftManually,
  assertShiftSplitRevision,
  canGeneratorModifyShift,
  clearRegularVacancyAssignment,
  createEmptyRegularVacancy,
  createManualExtraShift,
  getShiftRequirementId,
  getWorkingRequirementSummaries,
  getWorkingShiftCounters,
  isAutomaticAssignment,
  isEmptyRegularVacancy,
  isExtraShift,
  isManualAssignment,
  replaceShiftWarnings,
  restoreSplitVacancy,
  splitRegularVacancy
} from '../src/utils/scheduleAssignments.js'
import { getEmploymentRuleWarnings } from '../src/utils/employmentRules.js'

const vacancy = (overrides = {}) => createEmptyRegularVacancy({
  id: 'vacancy-1',
  positionId: 'position-1',
  positionColorSnapshot: '#FDBA74',
  from: '09:00',
  to: '17:00',
  ...overrides
})

test('nowy wakat jest pusty i nie ma źródła przypisania', () => {
  const shift = vacancy()
  assert.equal(shift.employeeId, null)
  assert.equal(shift.assignmentSource, null)
  assert.equal(isEmptyRegularVacancy(shift), true)
})

test('ręczne obsadzenie zwykłego wakatu zapisuje MANUAL', () => {
  const shift = assignShiftManually(vacancy(), {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski'
  })
  assert.equal(shift.assignmentSource, ASSIGNMENT_SOURCES.MANUAL)
  assert.equal(isManualAssignment(shift), true)
  assert.equal(shift.positionColorSnapshot, '#FDBA74')
})

test('ręczna zmiana dodatkowa zapisuje MANUAL', () => {
  const shift = createManualExtraShift({
    id: 'extra-1',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    from: '18:00',
    to: '22:00'
  })
  assert.equal(shift.origin, SHIFT_ORIGINS.MANUAL_EXTRA)
  assert.equal(shift.assignmentSource, ASSIGNMENT_SOURCES.MANUAL)
  assert.equal(isExtraShift(shift), true)
})

test('God Mode pozostaje ręczny, a decyzja jest zapisana oddzielnie', () => {
  const shift = assignShiftManually(vacancy(), {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    decision: { competency: 3 },
    warnings: ['Przekroczony limit tygodniowy.']
  })
  assert.equal(shift.assignmentSource, ASSIGNMENT_SOURCES.MANUAL)
  assert.equal(shift.decision.godModeAccepted, true)
  assert.deepEqual(shift.warnings, ['Przekroczony limit tygodniowy.'])
})

test('wyczyszczenie zwykłego wakatu usuwa całe przypisanie', () => {
  const assigned = assignShiftManually(vacancy(), {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    decision: { competency: 4 },
    warnings: ['Ostrzeżenie']
  })
  const cleared = clearRegularVacancyAssignment(assigned)
  assert.equal(cleared.employeeId, null)
  assert.equal(cleared.employeeNameSnapshot, null)
  assert.equal(cleared.assignmentSource, null)
  assert.equal(cleared.decision, null)
  assert.deepEqual(cleared.warnings, [])
  assert.equal(cleared.positionColorSnapshot, '#FDBA74')
})

test('przeliczenie ostrzeżeń zachowuje snapshot koloru', () => {
  const shift = replaceShiftWarnings(vacancy(), ['Nowe ostrzeżenie'])

  assert.deepEqual(shift.warnings, ['Nowe ostrzeżenie'])
  assert.equal(shift.positionColorSnapshot, '#FDBA74')
})

test('zmiana dodatkowa ze stanowiskiem zachowuje snapshot koloru', () => {
  const shift = createManualExtraShift({
    id: 'extra-position-1',
    positionId: 'position-1',
    positionColorSnapshot: '#FDBA74',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    from: '18:00',
    to: '22:00'
  })

  assert.equal(shift.positionColorSnapshot, '#FDBA74')
})

test('zmiana dodatkowa bez stanowiska nie otrzymuje koloru', () => {
  const shift = createManualExtraShift({
    id: 'extra-no-position-1',
    positionId: null,
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    from: '18:00',
    to: '22:00'
  })

  assert.equal('positionColorSnapshot' in shift, false)
})

test('zmiana dodatkowa jest usuwana oddzielnie od zwykłych wakatów', () => {
  const regular = vacancy()
  const extra = createManualExtraShift({
    id: 'extra-1',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    from: '18:00',
    to: '22:00'
  })
  const remaining = [regular, extra].filter(shift => shift.id !== extra.id)
  assert.deepEqual(remaining, [regular])
})

test('generator może obsadzić wyłącznie pusty zwykły wakat', () => {
  const empty = vacancy()
  const manual = assignShiftManually(empty, {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski'
  })
  const extra = createManualExtraShift({
    id: 'extra-1',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    from: '18:00',
    to: '22:00'
  })
  assert.equal(canGeneratorModifyShift(empty), true)
  assert.equal(canGeneratorModifyShift(manual), false)
  assert.equal(canGeneratorModifyShift(extra), false)
})

test('przypisanie AUTO jest rozpoznawane i może zostać przeliczone', () => {
  const shift = {
    ...vacancy(),
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski',
    assignmentSource: ASSIGNMENT_SOURCES.AUTO
  }
  assert.equal(isAutomaticAssignment(shift), true)
  assert.equal(isManualAssignment(shift), false)
  assert.equal(canGeneratorModifyShift(shift), true)
})

test('ręczne, automatyczne i dodatkowe zmiany wchodzą do sumy godzin', () => {
  const shifts = [
    assignShiftManually(vacancy({ from: '09:00', to: '17:00' }), {
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Kowalski'
    }),
    {
      ...vacancy({ id: 'auto-1', from: '17:00', to: '21:00' }),
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Kowalski',
      assignmentSource: ASSIGNMENT_SOURCES.AUTO
    },
    createManualExtraShift({
      id: 'extra-1',
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Kowalski',
      from: '21:00',
      to: '23:00'
    })
  ]
  const days = [
    { id: '2026-09-07', date: '2026-09-07', workingShifts: shifts },
    { id: '2026-09-08', date: '2026-09-08', workingShifts: [] }
  ]
  const warnings = getEmploymentRuleWarnings({
    employee: {
      id: 'employee-1',
      effectiveEmploymentRules: {
        targetHours: { applies: false, amount: 0, unit: 'week' },
        targetTolerance: { applies: false, minusHours: 0, plusHours: 0 },
        maximumDailyHours: { applies: false, hours: 24 },
        maximumWeeklyHours: { applies: true, hours: 14 },
        maximumConsecutiveDays: { applies: false, days: 7 }
      }
    },
    profile: null,
    days,
    day: days[1],
    shift: {
      id: 'candidate-1',
      employeeId: 'employee-1',
      from: '09:00',
      to: '10:00'
    }
  })

  assert.ok(warnings.some(warning => warning.includes(
    '15 h zamiast maksymalnie 14 h'
  )))
})

test('liczniki oddzielają wakaty od zmian dodatkowych', () => {
  const shifts = [
    vacancy({ id: 'empty-1' }),
    assignShiftManually(vacancy({ id: 'manual-1' }), {
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Kowalski'
    }),
    {
      ...vacancy({ id: 'auto-1' }),
      employeeId: 'employee-2',
      employeeNameSnapshot: 'Anna Nowak',
      assignmentSource: ASSIGNMENT_SOURCES.AUTO
    },
    createManualExtraShift({
      id: 'extra-1',
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Kowalski',
      from: '18:00',
      to: '22:00'
    })
  ]
  assert.deepEqual(getWorkingShiftCounters(shifts), {
    vacanciesCount: 3,
    assignedCount: 2,
    partiallyAssignedCount: 0,
    unfilledCount: 1,
    extraShiftsCount: 1
  })
})

test('podział tworzy ciągłe części jednego wymagania bez podwójnego liczenia', () => {
  const source = vacancy({ id: 'cook-slot', from: '09:00', to: '22:00' })
  const segments = splitRegularVacancy({
    shift: source,
    boundaryTimes: ['16:00']
  })

  assert.deepEqual(segments.map(segment => ({
    id: segment.id,
    requirementId: getShiftRequirementId(segment),
    from: segment.from,
    to: segment.to,
    segmentIndex: segment.segmentIndex,
    segmentCount: segment.segmentCount
  })), [
    {
      id: 'cook-slot__segment_1', requirementId: 'cook-slot',
      from: '09:00', to: '16:00', segmentIndex: 1, segmentCount: 2
    },
    {
      id: 'cook-slot__segment_2', requirementId: 'cook-slot',
      from: '16:00', to: '22:00', segmentIndex: 2, segmentCount: 2
    }
  ])
  assert.deepEqual(getWorkingShiftCounters(segments), {
    vacanciesCount: 1,
    assignedCount: 0,
    partiallyAssignedCount: 0,
    unfilledCount: 1,
    extraShiftsCount: 0
  })
})

test('podział na cztery części zachowuje ciągłość i jeden liczony wakat', () => {
  const segments = splitRegularVacancy({
    shift: vacancy({ id: 'four-parts', from: '09:00', to: '22:00' }),
    boundaryTimes: ['12:00', '16:00', '19:00']
  })

  assert.deepEqual(segments.map(segment => [segment.from, segment.to]), [
    ['09:00', '12:00'],
    ['12:00', '16:00'],
    ['16:00', '19:00'],
    ['19:00', '22:00']
  ])
  assert.ok(segments.every(segment => segment.requirementId === 'four-parts'))
  assert.deepEqual(getWorkingShiftCounters(segments), {
    vacanciesCount: 1,
    assignedCount: 0,
    partiallyAssignedCount: 0,
    unfilledCount: 1,
    extraShiftsCount: 0
  })
})

test('jedna obsadzona część daje częściową obsadę i liczbę brakujących godzin', () => {
  const segments = splitRegularVacancy({
    shift: vacancy({ id: 'cook-slot', from: '09:00', to: '22:00' }),
    boundaryTimes: ['16:00']
  })
  segments[0] = assignShiftManually(segments[0], {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski'
  })

  const [requirement] = getWorkingRequirementSummaries(segments)
  assert.equal(requirement.status, 'partial')
  assert.equal(requirement.missingMinutes, 6 * 60)
  assert.equal(getWorkingShiftCounters(segments).unfilledCount, 1)
})

test('pierwszy etap nie dzieli wakatu z istniejącą obsadą ani ponownie podzielonego', () => {
  assert.throws(() => splitRegularVacancy({
    shift: assignShiftManually(vacancy({ id: 'filled' }), {
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Jan Kowalski'
    }),
    boundaryTimes: ['12:00']
  }), /Najpierw usuń obsadę/)
  const [segment] = splitRegularVacancy({
    shift: vacancy({ id: 'split', from: '09:00', to: '17:00' }),
    boundaryTimes: ['13:00']
  })
  assert.throws(() => splitRegularVacancy({
    shift: segment,
    boundaryTimes: ['11:00']
  }), /już podzielony/)
})

test('podział zmiany przechodzącej przez północ zachowuje ciągłość', () => {
  const segments = splitRegularVacancy({
    shift: vacancy({ id: 'night-slot', from: '20:00', to: '00:00' }),
    boundaryTimes: ['22:00']
  })
  assert.deepEqual(segments.map(segment => [segment.from, segment.to]), [
    ['20:00', '22:00'],
    ['22:00', '00:00']
  ])
  assert.throws(() => splitRegularVacancy({
    shift: vacancy({ id: 'invalid-slot', from: '20:00', to: '00:00' }),
    boundaryTimes: ['20:00']
  }), /dodatnią długość/)
})

test('granice wymagają pełnej godziny HH:MM i pozostają wewnątrz zmiany', () => {
  const source = vacancy({ id: 'validated-slot', from: '09:00', to: '22:00' })
  for (const boundary of ['15:', '9:30', '24:00', '12:60', '08:59', '22:00']) {
    assert.throws(() => splitRegularVacancy({
      shift: source,
      boundaryTimes: [boundary]
    }))
  }
  assert.deepEqual(
    splitRegularVacancy({ shift: source, boundaryTimes: ['15:30'] })
      .map(segment => `${segment.from}-${segment.to}`),
    ['09:00-15:30', '15:30-22:00']
  )
})

test('cofnięcie pustego podziału odtwarza pierwotny wakat', () => {
  const source = vacancy({
    id: 'restored-slot',
    from: '09:00',
    to: '22:00',
    positionNameSnapshot: 'Kucharz'
  })
  const restored = restoreSplitVacancy(splitRegularVacancy({
    shift: source,
    boundaryTimes: ['16:00']
  }))

  assert.equal(restored.id, 'restored-slot')
  assert.equal(restored.from, '09:00')
  assert.equal(restored.to, '22:00')
  assert.equal(restored.positionNameSnapshot, 'Kucharz')
  assert.equal(restored.employeeId, null)
  assert.equal('requirementId' in restored, false)
  assert.equal('segmentIndex' in restored, false)
})

test('cofnięcie podziału nie usuwa po cichu żadnego przydziału', () => {
  const segments = splitRegularVacancy({
    shift: vacancy({ id: 'protected-slot', from: '09:00', to: '22:00' }),
    boundaryTimes: ['16:00']
  })
  segments[1] = assignShiftManually(segments[1], {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Jan Kowalski'
  })

  assert.throws(
    () => restoreSplitVacancy(segments),
    /Najpierw usuń przydziały ze wszystkich części/
  )
})

test('cofnięcie wymaga kompletnego i ciągłego zestawu części', () => {
  const segments = splitRegularVacancy({
    shift: vacancy({ id: 'complete-slot', from: '20:00', to: '00:00' }),
    boundaryTimes: ['22:00']
  })
  assert.equal(restoreSplitVacancy(segments).to, '00:00')
  assert.throws(() => restoreSplitVacancy([segments[0]]), /kompletnego podziału/)
  assert.throws(() => restoreSplitVacancy([
    segments[0],
    { ...segments[1], from: '22:30' }
  ]), /niekompletny albo niespójny/)
})

test('podział odrzuca nieaktualną rewizję nagłówka lub dnia', () => {
  assert.equal(assertShiftSplitRevision({
    schedule: { workingRevision: 4 },
    day: { workingRevision: 2 },
    expectedScheduleRevision: 4,
    expectedDayRevision: 2
  }), true)
  assert.throws(() => assertShiftSplitRevision({
    schedule: { workingRevision: 5 },
    day: { workingRevision: 2 },
    expectedScheduleRevision: 4,
    expectedDayRevision: 2
  }), /Wyjdź z tego grafiku i otwórz go ponownie/)
  assert.throws(() => assertShiftSplitRevision({
    schedule: { workingRevision: 4 },
    day: { workingRevision: 3 },
    expectedScheduleRevision: 4,
    expectedDayRevision: 2
  }), /Wyjdź z tego grafiku i otwórz go ponownie/)
})
