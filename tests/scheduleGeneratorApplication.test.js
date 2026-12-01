import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  GENERATOR_APPLICATION_ERROR_CODES,
  assertGeneratorProposalRevision,
  buildGeneratorApplicationPlan,
  restoreGeneratorApplicationDay
} from '../src/utils/scheduleGeneratorApplication.js'

const regularShift = (id, overrides = {}) => ({
  id,
  positionId: 'position-1',
  positionNameSnapshot: 'Kucharz',
  from: '08:00',
  to: '16:00',
  employeeId: null,
  employeeNameSnapshot: null,
  assignmentSource: null,
  decision: null,
  warnings: [],
  ...overrides
})

const automaticShift = (id, employeeId, overrides = {}) => regularShift(id, {
  employeeId,
  employeeNameSnapshot: `Pracownik ${employeeId}`,
  assignmentSource: 'AUTO',
  decision: { generatedBy: 'global-solver' },
  ...overrides
})

const manualShift = (id, employeeId, overrides = {}) => regularShift(id, {
  employeeId,
  employeeNameSnapshot: `Ręczny ${employeeId}`,
  assignmentSource: 'MANUAL',
  decision: { godModeAccepted: true },
  warnings: ['Ręczne ostrzeżenie'],
  ...overrides
})

const day = (workingShifts, overrides = {}) => ({
  id: '2026-09-01',
  date: '2026-09-01',
  scheduleId: 'schedule-1',
  workingRevision: 4,
  publishedRevision: 2,
  publishedShifts: [],
  workingShifts,
  ...overrides
})

test('zastosowanie chroni MANUAL i MANUAL_EXTRA oraz przelicza wyłącznie AUTO', () => {
  const source = day([
    manualShift('manual', 'employee-manual'),
    manualShift('extra', 'employee-extra', { origin: 'MANUAL_EXTRA' }),
    automaticShift('changed', 'employee-old'),
    regularShift('added'),
    automaticShift('removed', 'employee-remove')
  ])
  const proposal = day([
    automaticShift('manual', 'employee-attacker'),
    regularShift('extra'),
    automaticShift('changed', 'employee-new'),
    automaticShift('added', 'employee-added'),
    regularShift('removed')
  ])

  const plan = buildGeneratorApplicationPlan({
    sourceDays: [source],
    proposalDays: [proposal]
  })

  assert.equal(plan.addedCount, 1)
  assert.equal(plan.changedCount, 1)
  assert.equal(plan.removedCount, 1)
  assert.equal(plan.unfilledCount, 1)
  assert.equal(plan.hasChanges, true)
  assert.deepEqual(plan.days[0].workingShifts[0], source.workingShifts[0])
  assert.deepEqual(plan.days[0].workingShifts[1], source.workingShifts[1])
  assert.equal(plan.days[0].workingShifts[2].employeeId, 'employee-new')
  assert.equal(plan.days[0].workingShifts[3].assignmentSource, 'AUTO')
  assert.equal(plan.days[0].workingShifts[4].employeeId, null)
})

test('identyczna propozycja jest no-op bez dni do zapisania', () => {
  const source = day([manualShift('manual', 'e1'), automaticShift('auto', 'e2')])
  const plan = buildGeneratorApplicationPlan({
    sourceDays: [source],
    proposalDays: [structuredClone(source)]
  })
  assert.equal(plan.hasChanges, false)
  assert.deepEqual(plan.changedDays, [])
  assert.equal(plan.addedCount + plan.changedCount + plan.removedCount, 0)
})

test('cofnięcie odtwarza poprzednie AUTO i nadal nie rusza ręcznych przydziałów', () => {
  const source = day([
    manualShift('manual', 'e1'),
    automaticShift('auto', 'e2'),
    regularShift('vacancy')
  ])
  const proposal = day([
    automaticShift('manual', 'ignored'),
    automaticShift('auto', 'e3'),
    automaticShift('vacancy', 'e4')
  ])
  const plan = buildGeneratorApplicationPlan({ sourceDays: [source], proposalDays: [proposal] })
  const restored = restoreGeneratorApplicationDay({
    currentDay: plan.days[0],
    previousAssignments: plan.changedDays[0].previousAssignments
  })
  assert.deepEqual(restored.workingShifts, source.workingShifts)
  assert.equal(restored.publishedRevision, 2)
  assert.deepEqual(restored.publishedShifts, source.publishedShifts)
})

test('generator zachowuje ręczną część podziału, stosuje i cofa AUTO na wolnej części', () => {
  const split = {
    requirementId: 'split-slot',
    requirementFrom: '09:00',
    requirementTo: '22:00',
    segmentCount: 2
  }
  const source = day([
    manualShift('split-slot__segment_1', 'manual-worker', {
      ...split, segmentIndex: 1, from: '09:00', to: '16:00'
    }),
    regularShift('split-slot__segment_2', {
      ...split, segmentIndex: 2, from: '16:00', to: '22:00'
    })
  ])
  const proposal = day([
    automaticShift('split-slot__segment_1', 'attacker', {
      ...split, segmentIndex: 1, from: '09:00', to: '16:00'
    }),
    automaticShift('split-slot__segment_2', 'auto-worker', {
      ...split, segmentIndex: 2, from: '16:00', to: '22:00'
    })
  ])

  const plan = buildGeneratorApplicationPlan({
    sourceDays: [source],
    proposalDays: [proposal]
  })
  assert.equal(plan.assignedCount, 1)
  assert.equal(plan.unfilledCount, 0)
  assert.deepEqual(plan.days[0].workingShifts[0], source.workingShifts[0])
  assert.equal(plan.days[0].workingShifts[1].employeeId, 'auto-worker')
  assert.equal(plan.days[0].workingShifts[1].requirementId, 'split-slot')

  const restored = restoreGeneratorApplicationDay({
    currentDay: plan.days[0],
    previousAssignments: plan.changedDays[0].previousAssignments
  })
  assert.deepEqual(restored.workingShifts, source.workingShifts)
})

test('nieaktualny nagłówek lub dzień odrzuca propozycję przed zapisem', () => {
  const schedule = { workingRevision: 8 }
  const days = [day([], { workingRevision: 5 })]
  assert.throws(() => assertGeneratorProposalRevision({
    schedule,
    days,
    expectedScheduleRevision: 7,
    expectedDayRevisions: { '2026-09-01': 5 }
  }), error => error.code === GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL)
  assert.throws(() => assertGeneratorProposalRevision({
    schedule,
    days,
    expectedScheduleRevision: 8,
    expectedDayRevisions: { '2026-09-01': 4 }
  }), error => error.code === GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL)
})

test('store zapisuje całą propozycję i trwałe cofnięcie w jednej transakcji', () => {
  const store = fs.readFileSync('src/stores/scheduleDraftsStore.js', 'utf8')
  const view = fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8')
  const flow = store.slice(
    store.indexOf('const applyGeneratorProposal'),
    store.indexOf('const updateWorkingShiftAssessments')
  )
  assert.match(flow, /requirePermission\('can_manage_schedule'\)/)
  assert.match(flow, /applyGeneratorProposal[\s\S]*runTransaction/)
  assert.match(flow, /GENERATOR_APPLICATION_UNDO/)
  assert.match(flow, /lastGeneratorApplication/)
  assert.match(flow, /publishedRevisionAtApply/)
  assert.match(flow, /undoLastGeneratorApplication[\s\S]*UNDO_STALE/)
  assert.doesNotMatch(flow, /grafiki_opublikowane|grafik_opublikowane_dni/)
  assert.match(view, /Zastosuj propozycję/)
  assert.match(view, /Cofnij ostatnie generowanie/)
  assert.match(view, /expectedDayRevisions/)
  assert.match(store, /const splitWorkingShift = async/)
  assert.match(store, /const splitAndAssignWorkingShift = async/)
  assert.match(store, /const restoreSplitWorkingShift = async/)
  assert.match(store, /assertShiftSplitRevision/)
  assert.match(view, /Podziel zmianę/)

  const splitFlow = store.slice(
    store.indexOf('const splitWorkingShift = async'),
    store.indexOf('const createFragmentId')
  )
  assert.match(splitFlow, /requirePermission\('can_manage_schedule'\)/)
  assert.match(splitFlow, /runTransaction/)
  assert.match(splitFlow, /transaction\.update\(dayRef/)
  assert.match(splitFlow, /transaction\.update\(scheduleRef/)
  assert.doesNotMatch(splitFlow, /publishedShifts|grafik_opublikowane_dni/)

  const splitAndAssignFlow = store.slice(
    store.indexOf('const splitAndAssignWorkingShift = async'),
    store.indexOf('const restoreSplitWorkingShift = async')
  )
  assert.match(splitAndAssignFlow, /requirePermission\('can_manage_schedule'\)/)
  assert.match(splitAndAssignFlow, /runTransaction/)
  assert.match(splitAndAssignFlow, /assertShiftSplitRevision/)
  assert.match(splitAndAssignFlow, /splitAndAssignRegularVacancy/)
  assert.match(splitAndAssignFlow, /dayData\.isClosed === true/)
  assert.match(splitAndAssignFlow, /transaction\.update\(dayRef/)
  assert.match(splitAndAssignFlow, /transaction\.update\(scheduleRef/)
  assert.doesNotMatch(
    splitAndAssignFlow,
    /publishedShifts|grafik_opublikowane_dni/
  )

  const restoreSplitFlow = store.slice(
    store.indexOf('const restoreSplitWorkingShift = async'),
    store.indexOf('const createFragmentId')
  )
  assert.match(restoreSplitFlow, /requirePermission\('can_manage_schedule'\)/)
  assert.match(restoreSplitFlow, /runTransaction/)
  assert.match(restoreSplitFlow, /restoreSplitVacancy/)
  assert.match(restoreSplitFlow, /transaction\.update\(dayRef/)
  assert.match(restoreSplitFlow, /transaction\.update\(scheduleRef/)
  assert.doesNotMatch(restoreSplitFlow, /publishedShifts|grafik_opublikowane_dni/)
})
