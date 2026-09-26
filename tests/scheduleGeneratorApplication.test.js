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
})
