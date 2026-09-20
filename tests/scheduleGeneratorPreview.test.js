import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  buildPlanningContextSnapshot,
  hydratePlanningContext
} from '../src/utils/schedulePlanningContext.js'
import {
  buildScheduleGeneratorPreviewInput,
  buildScheduleGeneratorPreviewModel
} from '../src/utils/scheduleGeneratorPreview.js'
import {
  SCHEDULE_GENERATOR_CANCELLED,
  createScheduleGeneratorWorkerRunner
} from '../src/utils/scheduleGeneratorWorkerRunner.js'
import {
  ASSIGNMENT_SOURCES,
  SHIFT_ORIGINS
} from '../src/utils/scheduleAssignments.js'
import { generateScheduleProposal } from '../src/domain/scheduleGenerator/index.js'

const employee = (id = 'employee-1') => ({
  id,
  imie: id === 'employee-1' ? 'Anna' : 'Jan',
  nazwisko: 'Testowy',
  aktywny: true,
  employmentProfileId: null,
  positionAssignments: [{ positionId: 'position-1', competencyStars: 5 }]
})

const position = {
  id: 'position-1',
  nazwa: 'Kucharz',
  active: true
}

const planningContext = () => {
  const snapshot = buildPlanningContextSnapshot({
    scheduleId: 'schedule-1',
    dateKeys: ['2026-09-20'],
    employees: [employee(), employee('employee-2')],
    positions: [position],
    employmentProfiles: [],
    generatorSettings: {
      useEmploymentProfiles: true,
      profileRules: {},
      competenceStars: { enabled: true, minimumAutomaticStars: 2 }
    },
    availabilityEntries: [{
      employeeId: 'employee-2',
      date: '2026-09-20',
      employeeEntry: { type: 'preferred_off' }
    }]
  })
  return hydratePlanningContext(snapshot.documents.map(document => ({
    id: document.id,
    ...document.data
  })))
}

const schedule = () => ({
  id: 'schedule-1',
  name: 'Grafik testowy',
  dateFrom: '2026-09-20',
  dateTo: '2026-09-20',
  workingRevision: 4,
  planningContextVersion: 3,
  continuity: {
    previousDate: '2026-09-19',
    previousDayWasPublished: false
  }
})

const shift = (overrides = {}) => ({
  id: 'shift-1',
  positionId: 'position-1',
  positionNameSnapshot: 'Kucharz',
  from: '09:00',
  to: '17:00',
  employeeId: null,
  employeeNameSnapshot: null,
  assignmentSource: null,
  warnings: [],
  ...overrides
})

const days = () => [{
  id: '2026-09-20',
  scheduleId: 'schedule-1',
  date: '2026-09-20',
  workingShifts: [
    shift({
      id: 'manual',
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Anna Testowy',
      assignmentSource: ASSIGNMENT_SOURCES.MANUAL
    }),
    shift({
      id: 'manual-extra',
      employeeId: 'employee-1',
      employeeNameSnapshot: 'Anna Testowy',
      assignmentSource: ASSIGNMENT_SOURCES.MANUAL,
      origin: SHIFT_ORIGINS.MANUAL_EXTRA
    }),
    shift({
      id: 'automatic',
      employeeId: 'employee-2',
      employeeNameSnapshot: 'Jan Testowy',
      assignmentSource: ASSIGNMENT_SOURCES.AUTO
    })
  ]
}]

test('buduje wejście wyłącznie ze snapshotu i bieżącej wersji roboczej', () => {
  const sourceSchedule = schedule()
  const sourceDays = days()
  const sourceContext = planningContext()
  const before = structuredClone({ sourceSchedule, sourceDays, sourceContext })
  const input = buildScheduleGeneratorPreviewInput({
    schedule: sourceSchedule,
    days: sourceDays,
    planningContext: sourceContext
  })

  assert.equal(input.contractVersion, 2)
  assert.equal(input.employees.length, 2)
  assert.equal(input.generatorSettings.competenceStars.minimumAutomaticStars, 2)
  assert.equal(input.availabilityByDate['2026-09-20']['employee-2'].type, 'preferred_off')
  assert.deepEqual(input.days[0].shifts, sourceDays[0].workingShifts)
  assert.equal(input.history.isContinuous, false)
  assert.deepEqual({ sourceSchedule, sourceDays, sourceContext }, before)
  assert.equal('firebase' in input, false)
})

test('przekazuje MANUAL i MANUAL_EXTRA, a AUTO pozostawia solverowi do przeliczenia', () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: days(), planningContext: planningContext()
  })
  assert.equal(input.days[0].shifts[0].assignmentSource, 'MANUAL')
  assert.equal(input.days[0].shifts[1].origin, 'MANUAL_EXTRA')
  assert.equal(input.days[0].shifts[2].assignmentSource, 'AUTO')
})

test('rzeczywisty publiczny solver tworzy podgląd bez mutacji grafiku i snapshotu', () => {
  const sourceSchedule = schedule()
  const sourceDays = [{
    ...days()[0],
    workingShifts: [shift()]
  }]
  const sourceContext = planningContext()
  const before = structuredClone({ sourceSchedule, sourceDays, sourceContext })
  const input = buildScheduleGeneratorPreviewInput({
    schedule: sourceSchedule,
    days: sourceDays,
    planningContext: sourceContext
  })
  const result = generateScheduleProposal(input)
  const model = buildScheduleGeneratorPreviewModel({ input, result })

  assert.equal(result.assignments.length, 1)
  assert.equal(model.summary.assigned, 1)
  assert.equal(model.summary.automatic, 1)
  assert.deepEqual({ sourceSchedule, sourceDays, sourceContext }, before)
})

test('niekompletny lub starszy snapshot zatrzymuje generator z czytelnym błędem', () => {
  assert.throws(() => buildScheduleGeneratorPreviewInput({
    schedule: { ...schedule(), planningContextVersion: 2 },
    days: days(),
    planningContext: planningContext()
  }), /starszego snapshotu/)
  assert.throws(() => buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: [], planningContext: planningContext()
  }), /Brakuje dni/)
})

test('model podglądu rozróżnia przydziały i deduplikuje brak ciągłości', () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: days(), planningContext: planningContext()
  })
  const result = {
    assignments: [{
      date: '2026-09-20', dayId: '2026-09-20', shiftId: 'automatic',
      positionId: 'position-1', from: '09:00', to: '17:00',
      employeeId: 'employee-2', employeeNameSnapshot: 'Jan Testowy',
      warnings: [{ code: 'AVAILABILITY_PREFERRED_OFF', message: 'Pracownik poprosił o wolne.' }]
    }],
    protectedAssignments: [
      { date: '2026-09-20', dayId: '2026-09-20', shiftId: 'manual', employeeId: 'employee-1', employeeNameSnapshot: 'Anna Testowy', assignmentSource: 'MANUAL' },
      { date: '2026-09-20', dayId: '2026-09-20', shiftId: 'manual-extra', employeeId: 'employee-1', employeeNameSnapshot: 'Anna Testowy', assignmentSource: 'MANUAL', origin: 'MANUAL_EXTRA' }
    ],
    unfilled: [],
    warnings: [
      { code: 'HISTORY_CONTINUITY_MISSING', message: 'Brak ciągłości danych historycznych.' },
      { code: 'HISTORY_CONTINUITY_MISSING', message: 'Brak ciągłości danych historycznych.' }
    ],
    limitations: [],
    employeeSummaries: [{ employeeId: 'employee-2', assignedHours: 8, targetHours: null, settlementPeriods: [], suggestionPenalty: 100 }],
    diagnostics: { searchLimitReached: false }
  }
  const model = buildScheduleGeneratorPreviewModel({ input, result })

  assert.equal(model.summary.manual, 2)
  assert.equal(model.summary.automatic, 1)
  assert.equal(model.summary.vacancies, 2)
  assert.equal(model.days[0].assignments.filter(item => item.mode === 'manual').length, 2)
  assert.equal(model.days[0].assignments.filter(item => item.mode === 'automatic').length, 1)
  assert.equal(model.warnings.length, 1)
})

test('wynik częściowy po limicie jest podglądem, a nie błędem', () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: days(), planningContext: planningContext()
  })
  const model = buildScheduleGeneratorPreviewModel({
    input,
    result: {
      assignments: [], protectedAssignments: [],
      unfilled: [{ date: '2026-09-20', shiftId: 'automatic', positionId: 'position-1', from: '09:00', to: '17:00', reasonCode: 'SEARCH_LIMIT_REACHED' }],
      warnings: [], limitations: [], employeeSummaries: [],
      diagnostics: { searchLimitReached: true }
    }
  })
  assert.equal(model.summary.searchLimitReached, true)
  assert.equal(model.unfilled[0].explanation, 'Osiągnięto limit wyszukiwania.')
})

class FakeWorker {
  constructor() {
    this.messages = []
    this.terminated = false
    this.onmessage = null
    this.onerror = null
  }
  postMessage(message) { this.messages.push(message) }
  terminate() { this.terminated = true }
  resolve(result) { this.onmessage?.({ data: { type: 'result', result } }) }
}

test('runner ignoruje spóźniony wynik i kończy worker po anulowaniu widoku', async () => {
  const workers = []
  const runner = createScheduleGeneratorWorkerRunner({
    workerFactory: () => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker
    }
  })
  const first = runner.run({ id: 1 })
  runner.cancel()
  await assert.rejects(first, error => error.code === SCHEDULE_GENERATOR_CANCELLED)
  workers[0].resolve({ stale: true })
  assert.equal(workers[0].terminated, true)

  const second = runner.run({ id: 2 })
  workers[1].resolve({ fresh: true })
  assert.deepEqual(await second, { fresh: true })
  assert.equal(workers[1].terminated, true)
})

test('widok udostępnia generator tylko z uprawnieniem i nie zawiera akcji zapisu propozycji', () => {
  const view = fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8')
  const preview = fs.readFileSync('src/components/grafik/ScheduleGeneratorPreview.vue', 'utf8')
  const worker = fs.readFileSync('src/workers/scheduleGenerator.worker.js', 'utf8')

  assert.match(view, /hasPermission\('can_manage_schedule'\)/)
  assert.match(view, /Wygeneruj automatycznie/)
  assert.match(view, /Generator przygotowuje propozycję grafiku/)
  assert.match(view, /onBeforeUnmount\([\s\S]*generatorRunner\.cancel/)
  assert.doesNotMatch(preview, />Zastosuj</)
  assert.doesNotMatch(preview, />Zapisz propozycję</)
  assert.match(worker, /generateScheduleProposal\(event\.data\.input\)/)
})
