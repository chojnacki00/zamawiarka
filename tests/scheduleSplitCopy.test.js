import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  assignShiftManually,
  createEmptyRegularVacancy,
  getWorkingRequirementSummaries,
  splitRegularVacancy
} from '../src/utils/scheduleAssignments.js'
import {
  copySplitRequirementToDay,
  getSplitCopyTargetOptions,
  getSplitCopyWarningTargetIds
} from '../src/utils/scheduleSplitCopy.js'
import {
  buildGeneratorApplicationPlan
} from '../src/utils/scheduleGeneratorApplication.js'
import {
  getWorkingEditPublicationState,
  prepareSchedulePublicationChanges
} from '../src/utils/schedulePublication.js'

const vacancy = (id, overrides = {}) => createEmptyRegularVacancy({
  id,
  positionId: 'cook',
  positionNameSnapshot: 'Kucharz',
  from: '09:00',
  to: '22:00',
  ...overrides
})

const day = (date, workingShifts, overrides = {}) => ({
  id: date,
  date,
  scheduleId: 'schedule-1',
  workingRevision: 3,
  publishedRevision: 2,
  publishedShifts: [],
  workingShifts,
  ...overrides
})

const sourceRequirement = ({ fullyAssigned = false } = {}) => {
  const segments = splitRegularVacancy({
    shift: vacancy('source-slot'),
    boundaryTimes: ['16:00']
  })
  segments[1] = assignShiftManually(segments[1], {
    employeeId: 'sylwia',
    employeeNameSnapshot: 'Sylwia Test',
    warnings: ['Przekroczony limit tygodniowy.'],
    decision: { competency: 5 }
  })
  if (fullyAssigned) {
    segments[0] = assignShiftManually(segments[0], {
      employeeId: 'roman',
      employeeNameSnapshot: 'Roman Test',
      warnings: [],
      decision: { competency: 4 }
    })
  }
  return getWorkingRequirementSummaries(segments)[0]
}

const assignmentsFromSource = requirement => requirement.segments
  .filter(segment => segment.employeeId)
  .map(segment => ({
    segmentIndex: segment.segmentIndex,
    employeeId: segment.employeeId,
    employeeNameSnapshot: segment.employeeNameSnapshot,
    warnings: segment.warnings,
    decision: segment.decision
  }))

test('kopiuje sam podział, pozostawiając wszystkie części wolne', () => {
  const source = sourceRequirement()
  const targetDay = day('2026-10-02', [vacancy('target-slot')])
  const result = copySplitRequirementToDay({
    day: targetDay,
    targetShiftId: 'target-slot',
    sourceRequirement: source,
    includeAssignments: false
  })

  assert.deepEqual(result.segments.map(segment => [
    segment.from,
    segment.to,
    segment.employeeId,
    segment.requirementId
  ]), [
    ['09:00', '16:00', null, 'target-slot'],
    ['16:00', '22:00', null, 'target-slot']
  ])
})

test('kopiuje częściową i pełną obsadę jako niezależne przydziały MANUAL', () => {
  for (const fullyAssigned of [false, true]) {
    const source = sourceRequirement({ fullyAssigned })
    const result = copySplitRequirementToDay({
      day: day('2026-10-02', [vacancy('target-slot')]),
      targetShiftId: 'target-slot',
      sourceRequirement: source,
      includeAssignments: true,
      assignments: assignmentsFromSource(source)
    })

    assert.equal(result.segments[0].employeeId, fullyAssigned ? 'roman' : null)
    assert.equal(result.segments[1].employeeId, 'sylwia')
    assert.equal(result.segments[1].assignmentSource, 'MANUAL')
    assert.equal(result.segments[1].decision.godModeAccepted, true)
    assert.deepEqual(result.segments[1].warnings, [
      'Przekroczony limit tygodniowy.'
    ])
  }
})

test('dziewiętnaście dni otrzymuje własne identyfikatory i nie śledzi późniejszych zmian źródła', () => {
  const source = sourceRequirement()
  const assignments = assignmentsFromSource(source)
  const copiedDays = Array.from({ length: 19 }, (_, index) => {
    const date = `2026-10-${String(index + 2).padStart(2, '0')}`
    return copySplitRequirementToDay({
      day: day(date, [vacancy(`target-${index + 1}`)]),
      targetShiftId: `target-${index + 1}`,
      sourceRequirement: source,
      includeAssignments: true,
      assignments
    }).day
  })

  assert.equal(copiedDays.length, 19)
  assert.equal(new Set(copiedDays.flatMap(item => (
    item.workingShifts.map(shift => shift.id)
  ))).size, 38)
  assert.ok(copiedDays.every(item => (
    item.workingShifts[0].employeeId === null &&
    item.workingShifts[1].employeeId === 'sylwia'
  )))

  source.segments[0] = assignShiftManually(source.segments[0], {
    employeeId: 'roman',
    employeeNameSnapshot: 'Roman Test'
  })
  assert.ok(copiedDays.every(item => item.workingShifts[0].employeeId === null))
})

test('lista celów pokazuje wyłącznie wolne, pasujące wakaty i rozróżnia kilka w jednym dniu', () => {
  const source = sourceRequirement()
  const alreadySplit = splitRegularVacancy({
    shift: vacancy('already-split'),
    boundaryTimes: ['14:00']
  })
  const occupied = assignShiftManually(vacancy('occupied'), {
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Pracownik Test'
  })
  const options = getSplitCopyTargetOptions({
    sourceDayId: '2026-10-01',
    sourceRequirement: source,
    days: [
      day('2026-10-01', source.segments),
      day('2026-10-02', [vacancy('free-1'), vacancy('free-2')]),
      day('2026-10-03', [occupied]),
      day('2026-10-04', alreadySplit),
      day('2026-10-05', [vacancy('waiter', { positionId: 'waiter' })])
    ]
  })

  const free = options.filter(option => option.dayId === '2026-10-02')
  assert.equal(free.length, 2)
  assert.deepEqual(free.map(option => option.occurrence), [1, 2])
  assert.ok(free.every(option => option.selectable))
  assert.equal(options.some(option => option.dayId === '2026-10-03'), false)
  assert.equal(options.some(option => option.dayId === '2026-10-04'), false)
  assert.equal(options.some(option => option.dayId === '2026-10-05'), false)
})

test('brak wolnych, pasujących wakatów zwraca pustą listę celów', () => {
  const source = sourceRequirement()
  const options = getSplitCopyTargetOptions({
    sourceDayId: '2026-10-01',
    sourceRequirement: source,
    days: [
      day('2026-10-01', source.segments),
      day('2026-10-02', [vacancy('waiter', { positionId: 'waiter' })])
    ]
  })

  assert.deepEqual(options, [])
})

test('ostrzeżenia są przypisane do konkretnego wakatu', () => {
  const targetIds = getSplitCopyWarningTargetIds([
    { targetId: '2026-10-05::vacancy-2', messages: ['Brak dyspozycyjności.'] },
    { targetId: '2026-10-05::vacancy-2', messages: ['Przekroczony limit.'] },
    { targetId: '', messages: ['Pominięte ostrzeżenie bez celu.'] }
  ])

  assert.deepEqual([...targetIds], ['2026-10-05::vacancy-2'])
  assert.equal(targetIds.has('2026-10-05::vacancy-1'), false)
})

test('cel zmieniony po przygotowaniu podglądu jest odrzucany', () => {
  const source = sourceRequirement()
  assert.throws(() => copySplitRequirementToDay({
    day: day('2026-10-02', [assignShiftManually(vacancy('target-slot'), {
      employeeId: 'other',
      employeeNameSnapshot: 'Inny pracownik'
    })]),
    targetShiftId: 'target-slot',
    sourceRequirement: source
  }), /nie jest już pustym/)

  assert.throws(() => copySplitRequirementToDay({
    day: day('2026-10-02', [vacancy('target-slot')]),
    targetShiftId: 'target-slot',
    sourceRequirement: source,
    includeAssignments: true,
    assignments: []
  }), /Obsada źródłowej zmiany uległa zmianie/)
})

test('generator zachowuje skopiowane MANUAL, a publikacja obejmuje je dopiero osobną akcją', () => {
  const source = sourceRequirement()
  const publishedBefore = [vacancy('published-old', { from: '10:00', to: '18:00' })]
  const copied = copySplitRequirementToDay({
    day: day('2026-10-02', [vacancy('target-slot')], {
      publishedShifts: publishedBefore
    }),
    targetShiftId: 'target-slot',
    sourceRequirement: source,
    includeAssignments: true,
    assignments: assignmentsFromSource(source)
  }).day

  assert.deepEqual(copied.publishedShifts, publishedBefore)
  const proposal = {
    ...copied,
    workingShifts: copied.workingShifts.map(shift => ({
      ...shift,
      employeeId: shift.employeeId || 'auto-worker',
      employeeNameSnapshot: shift.employeeNameSnapshot || 'Auto Worker',
      assignmentSource: 'AUTO'
    }))
  }
  const generatorPlan = buildGeneratorApplicationPlan({
    sourceDays: [copied],
    proposalDays: [proposal]
  })
  assert.equal(generatorPlan.days[0].workingShifts[1].employeeId, 'sylwia')
  assert.equal(generatorPlan.days[0].workingShifts[1].assignmentSource, 'MANUAL')
  assert.equal(generatorPlan.days[0].workingShifts[0].employeeId, 'auto-worker')

  const publicationState = getWorkingEditPublicationState({
    day: copied,
    schedule: {
      publicationStatus: 'published',
      unpublishedChangedDayIds: []
    }
  })
  assert.equal(publicationState.dayHasUnpublishedChanges, true)
  const published = prepareSchedulePublicationChanges({
    schedule: {
      id: 'schedule-1',
      dateFrom: '2026-10-02',
      dateTo: '2026-10-02',
      publicationStatus: 'published',
      publishedUntil: '2026-10-02',
      publishedRevision: 2,
      hasUnpublishedChanges: true,
      unpublishedChangedDayIds: ['2026-10-02']
    },
    days: [{ ...copied, hasUnpublishedChanges: true }]
  })
  assert.deepEqual(
    published.days[0].publishedShifts,
    copied.workingShifts
  )
})

test('store zapisuje wszystkie wybrane dni w jednej transakcji z kontrolą rewizji', () => {
  const store = fs.readFileSync('src/stores/scheduleDraftsStore.js', 'utf8')
  const flow = store.slice(
    store.indexOf('const copySplitWorkingShift = async'),
    store.indexOf('const createFragmentId')
  )

  assert.match(flow, /requirePermission\('can_manage_schedule'\)/)
  assert.match(flow, /runTransaction/)
  assert.match(flow, /expectedScheduleRevision/)
  assert.match(flow, /expectedDayRevision/)
  assert.match(flow, /copySplitRequirementToDay/)
  assert.match(flow, /transaction\.update\(dayRef/)
  assert.match(flow, /transaction\.update\(scheduleRef/)
  assert.doesNotMatch(flow, /publishedShifts|grafik_opublikowane_dni/)
})
