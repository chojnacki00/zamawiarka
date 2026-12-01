import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compile, computed, createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'
import {
  buildPlanningContextSnapshot,
  hydratePlanningContext
} from '../src/utils/schedulePlanningContext.js'
import {
  buildScheduleGeneratorPreviewInput,
  buildScheduleGeneratorPreviewModel,
  buildScheduleGeneratorWorkspaceDays,
  getCandidateFailureMessage,
  getGeneratorTargetLabel,
  getScheduleDayVacancySummary,
  getScheduleVacancyStatus,
  getSuggestionViolationsLabel,
  getWarningsLabel
} from '../src/utils/scheduleGeneratorPreview.js'
import {
  SCHEDULE_GENERATOR_CANCELLED,
  createScheduleGeneratorWorkerRunner
} from '../src/utils/scheduleGeneratorWorkerRunner.js'
import {
  ASSIGNMENT_SOURCES,
  SHIFT_ORIGINS,
  getWorkingShiftCounters
} from '../src/utils/scheduleAssignments.js'
import { generateScheduleProposal } from '../src/domain/scheduleGenerator/index.js'

const previewSource = fs.readFileSync(
  'src/components/grafik/ScheduleGeneratorPreview.vue',
  'utf8'
)
const previewTemplate = previewSource
  .split('<template>')[1]
  .split('</template>')[0]
const previewSections = [
  { id: 'unfilled', label: 'Nieobsadzone' },
  { id: 'warnings', label: 'Ostrzeżenia' },
  { id: 'employees', label: 'Godziny pracowników' }
]
const previewHarness = {
  props: {
    model: { type: Object, required: true },
    activeSection: { type: String, default: 'unfilled' }
  },
  emits: ['close', 'select'],
  setup (props) {
    return {
      sections: previewSections,
      sectionTitle: computed(() => (
        previewSections.find(section => section.id === props.activeSection)?.label ||
        'Szczegóły'
      )),
      formatDate: value => value,
      getSuggestionViolationsLabel
    }
  },
  render: compile(previewTemplate)
}

const renderPreview = ({ activeSection = 'unfilled', model }) => renderToString(
  createSSRApp(previewHarness, { activeSection, model })
)

const previewBarSource = fs.readFileSync(
  'src/components/grafik/ScheduleGeneratorPreviewBar.vue',
  'utf8'
)
const previewBarTemplate = previewBarSource
  .split('<template>')[1]
  .split('</template>')[0]
const previewBarHarness = {
  props: {
    summary: { type: Object, required: true },
    warningsLabel: { type: String, required: true },
    showPublicationNotice: { type: Boolean, default: false }
  },
  emits: ['select'],
  render: compile(previewBarTemplate)
}
const renderPreviewBar = props => renderToString(
  createSSRApp(previewBarHarness, props)
)

const renderedPreviewModel = (overrides = {}) => ({
  unfilled: [],
  warnings: [],
  employees: [],
  ...overrides
})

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
  sourceSchedule.employeeOrder = ['employee-2', 'employee-1']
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
  assert.deepEqual(input.schedule.employeeOrder, ['employee-2', 'employee-1'])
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

test('podgląd generatora zachowuje oznaczenie zamkniętego dnia', () => {
  const sourceDays = [{
    ...days()[0],
    isClosed: true,
    workingShifts: []
  }]
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(),
    days: sourceDays,
    planningContext: planningContext()
  })
  const model = buildScheduleGeneratorPreviewModel({
    input,
    result: {
      assignments: [],
      protectedAssignments: [],
      unfilled: [],
      warnings: [],
      limitations: [],
      employeeSummaries: [],
      diagnostics: { searchLimitReached: false }
    }
  })

  assert.equal(input.days[0].isClosed, true)
  assert.equal(model.workspaceDays[0].isClosed, true)
  assert.deepEqual(model.workspaceDays[0].workingShifts, [])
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

  assert.equal(model.summary.manual, 1)
  assert.equal(model.summary.automatic, 1)
  assert.equal(model.summary.vacancies, 2)
  assert.equal(model.summary.assigned, 2)
  assert.equal(model.days[0].assignments.filter(item => item.mode === 'manual').length, 2)
  assert.equal(model.days[0].assignments.filter(item => item.mode === 'automatic').length, 1)
  assert.equal(model.warnings.filter(item => item.code === 'HISTORY_CONTINUITY_MISSING').length, 1)
  assert.equal(model.warnings.length, 2)
  assert.equal(model.workspaceDays[0].workingShifts.find(item => item.id === 'manual').employeeId, 'employee-1')
  assert.equal(model.workspaceDays[0].workingShifts.find(item => item.id === 'manual-extra').employeeId, 'employee-1')
  assert.equal(model.workspaceDays[0].workingShifts.find(item => item.id === 'automatic').employeeId, 'employee-2')
  assert.equal(model.workspaceDays[0].workingShifts.find(item => item.id === 'automatic').assignmentSource, 'AUTO')
})

const previewInputWithRange = (dayCount, shiftsPerDay = 1) => ({
  days: Array.from({ length: dayCount }, (_, dayIndex) => {
    const date = new Date('2026-10-01T00:00:00.000Z')
    date.setUTCDate(date.getUTCDate() + dayIndex)
    const dateKey = date.toISOString().slice(0, 10)
    return {
      id: dateKey,
      date: dateKey,
      shifts: Array.from({ length: shiftsPerDay }, (_, shiftIndex) => ({
        id: `shift-${dayIndex + 1}-${shiftIndex + 1}`,
        positionId: 'position-1',
        positionNameSnapshot: 'Kucharz',
        from: '09:00',
        to: '17:00',
        employeeId: null,
        assignmentSource: null,
        warnings: []
      }))
    }
  }),
  employees: [employee()],
  positions: [position],
  availabilityByDate: {}
})

const emptyPreviewResult = () => ({
  assignments: [],
  protectedAssignments: [],
  unfilled: [],
  warnings: [],
  limitations: [],
  employeeSummaries: [],
  diagnostics: { searchLimitReached: false }
})

test('obszar roboczy zachowuje pełny zakres 20 i 60 dni oraz 12 wakatów dziennie', () => {
  const result = emptyPreviewResult()
  const twentyDays = buildScheduleGeneratorWorkspaceDays({
    input: previewInputWithRange(20),
    result
  })
  const sixtyDays = buildScheduleGeneratorWorkspaceDays({
    input: previewInputWithRange(60, 12),
    result
  })

  assert.equal(twentyDays.length, 20)
  assert.equal(sixtyDays.length, 60)
  assert.equal(sixtyDays.reduce(
    (sum, day) => sum + day.workingShifts.length,
    0
  ), 720)
})

test('liczniki wymaganych wakatów dają 20/20/0/2/18 i pomijają MANUAL_EXTRA', () => {
  const input = previewInputWithRange(1, 21)
  input.days[0].shifts[0] = {
    ...input.days[0].shifts[0],
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Anna Testowy',
    assignmentSource: 'MANUAL'
  }
  input.days[0].shifts[1] = {
    ...input.days[0].shifts[1],
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Anna Testowy',
    assignmentSource: 'MANUAL'
  }
  input.days[0].shifts[20] = {
    ...input.days[0].shifts[20],
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Anna Testowy',
    assignmentSource: 'MANUAL',
    origin: 'MANUAL_EXTRA'
  }
  const assignments = input.days[0].shifts.slice(2, 20).map(item => ({
    date: input.days[0].date,
    dayId: input.days[0].id,
    shiftId: item.id,
    positionId: item.positionId,
    from: item.from,
    to: item.to,
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Anna Testowy',
    competencyStars: 5,
    warnings: []
  }))
  const result = {
    ...emptyPreviewResult(),
    assignments,
    protectedAssignments: [
      { date: input.days[0].date, shiftId: input.days[0].shifts[0].id, employeeId: 'employee-1', origin: 'DEMAND' },
      { date: input.days[0].date, shiftId: input.days[0].shifts[1].id, employeeId: 'employee-1', origin: 'DEMAND' },
      { date: input.days[0].date, shiftId: input.days[0].shifts[20].id, employeeId: 'employee-1', origin: 'MANUAL_EXTRA' }
    ]
  }
  const model = buildScheduleGeneratorPreviewModel({ input, result })

  assert.deepEqual(model.summary, {
    vacancies: 20,
    assigned: 20,
    unfilled: 0,
    manual: 2,
    automatic: 18,
    warnings: 0,
    searchLimitReached: false
  })
})

test('status wakatu ma tekst oraz czerwony, żółty lub zielony wariant', () => {
  assert.equal(getScheduleVacancyStatus({ employeeId: null }).className, 'vacancy-unfilled')
  assert.equal(getScheduleVacancyStatus({ employeeId: null }).label, 'Brak obsady')
  assert.equal(getScheduleVacancyStatus({ employeeId: 'e1', warnings: ['Uwaga'] }).className, 'vacancy-warning')
  assert.equal(getScheduleVacancyStatus({ employeeId: 'e1', warnings: [] }).className, 'vacancy-filled')

  assert.deepEqual(getScheduleDayVacancySummary({
    workingShifts: [
      { id: 'empty', from: '09:00', to: '17:00', employeeId: null },
      { id: 'warning', from: '09:00', to: '17:00', employeeId: 'e1', warnings: ['Uwaga'] },
      { id: 'filled', from: '09:00', to: '17:00', employeeId: 'e2', warnings: [] },
      { id: 'extra', from: '09:00', to: '17:00', employeeId: 'e3', origin: 'MANUAL_EXTRA', warnings: [] }
    ]
  }), { unfilled: 1, partial: 0, warning: 1, filled: 1 })
})

test('podzielony wakat ma jeden status częściowy i nie podwaja liczników', () => {
  const workingShifts = [
    {
      id: 'slot__segment_1', requirementId: 'slot', segmentIndex: 1,
      segmentCount: 2, from: '09:00', to: '16:00', employeeId: 'e1', warnings: []
    },
    {
      id: 'slot__segment_2', requirementId: 'slot', segmentIndex: 2,
      segmentCount: 2, from: '16:00', to: '22:00', employeeId: null, warnings: []
    }
  ]
  assert.match(
    getScheduleVacancyStatus(workingShifts[1], workingShifts).label,
    /Częściowo obsadzony.*6 godz\./
  )
  assert.equal(
    getScheduleVacancyStatus(workingShifts[0], [workingShifts[0]]).className,
    'vacancy-filled'
  )
  assert.equal(
    getScheduleVacancyStatus(workingShifts[1], [workingShifts[1]]).className,
    'vacancy-unfilled'
  )
  assert.deepEqual(getScheduleDayVacancySummary({ workingShifts }), {
    unfilled: 1, partial: 1, warning: 0, filled: 0
  })
  assert.equal(
    getScheduleDayVacancySummary({ workingShifts }).unfilled,
    getWorkingShiftCounters(workingShifts).unfilledCount
  )
})

test('status całej obsadzonej zmiany uwzględnia ostrzeżenie dowolnej części', () => {
  const workingShifts = [
    {
      id: 'slot__segment_1', requirementId: 'slot', segmentIndex: 1,
      segmentCount: 2, from: '09:00', to: '16:00', employeeId: 'e1', warnings: []
    },
    {
      id: 'slot__segment_2', requirementId: 'slot', segmentIndex: 2,
      segmentCount: 2, from: '16:00', to: '22:00', employeeId: 'e2',
      assignmentSource: 'MANUAL', warnings: ['Pracownik poprosił o wolne.']
    }
  ]

  assert.equal(
    getScheduleVacancyStatus(workingShifts[0], workingShifts).className,
    'vacancy-warning'
  )
  assert.equal(
    getScheduleVacancyStatus(workingShifts[0], workingShifts).label,
    'Obsadzony z ostrzeżeniem'
  )
  assert.equal(
    getScheduleVacancyStatus(workingShifts[0], [workingShifts[0]]).className,
    'vacancy-filled'
  )
  assert.equal(
    getScheduleVacancyStatus(workingShifts[1], [workingShifts[1]]).className,
    'vacancy-warning'
  )
})

test('ostrzeżenia dostępności zawierają pracownika, datę i godziny zmiany', () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: days(), planningContext: planningContext()
  })
  input.days[0].shifts.find(shift => shift.id === 'manual').warnings = [
    'Pracownik oznaczył, że nie może pracować.'
  ]
  const result = {
    assignments: [{
      date: '2026-09-20', dayId: '2026-09-20', shiftId: 'automatic',
      positionId: 'position-1', from: '09:00', to: '17:00',
      employeeId: 'employee-2', employeeNameSnapshot: 'Jan Testowy',
      warnings: [{
        code: 'AVAILABILITY_PREFERRED_OFF',
        message: 'Pracownik poprosił o wolne.'
      }]
    }],
    protectedAssignments: [{
      date: '2026-09-20', dayId: '2026-09-20', shiftId: 'manual',
      employeeId: 'employee-1', employeeNameSnapshot: 'Anna Testowy',
      assignmentSource: 'MANUAL'
    }],
    unfilled: [],
    warnings: [{
      code: 'AVAILABILITY_PREFERRED_OFF',
      message: 'Pracownik poprosił o wolne.'
    }],
    limitations: [],
    employeeSummaries: [],
    diagnostics: { searchLimitReached: false }
  }

  const model = buildScheduleGeneratorPreviewModel({ input, result })
  const messages = model.warnings.map(warning => warning.message)

  assert.ok(messages.some(message => (
    message.includes('Anna Testowy') &&
    message.includes('20.09.2026') &&
    message.includes('09:00–17:00') &&
    message.includes('nie może pracować')
  )))
  assert.ok(messages.some(message => (
    message.includes('Jan Testowy') &&
    message.includes('20.09.2026') &&
    message.includes('09:00–17:00') &&
    message.includes('poprosił o wolne')
  )))
  assert.equal(messages.includes('Pracownik poprosił o wolne.'), false)
})

test('odmienia liczbę ostrzeżeń po polsku', () => {
  assert.equal(getWarningsLabel(1), '1 ostrzeżenie')
  assert.equal(getWarningsLabel(2), '2 ostrzeżenia')
  assert.equal(getWarningsLabel(4), '4 ostrzeżenia')
  assert.equal(getWarningsLabel(5), '5 ostrzeżeń')
  assert.equal(getWarningsLabel(12), '12 ostrzeżeń')
  assert.equal(getWarningsLabel(22), '22 ostrzeżenia')
})

test('raport renderuje poprawną odmianę naruszonych sugestii i nie pokazuje surowych punktów', async () => {
  assert.equal(getSuggestionViolationsLabel(1), '1 naruszona sugestia')
  assert.equal(getSuggestionViolationsLabel(2), '2 naruszone sugestie')
  assert.equal(getSuggestionViolationsLabel(3), '3 naruszone sugestie')
  assert.equal(getSuggestionViolationsLabel(4), '4 naruszone sugestie')
  assert.equal(getSuggestionViolationsLabel(5), '5 naruszonych sugestii')
  assert.equal(getSuggestionViolationsLabel(22), '22 naruszone sugestie')

  for (const count of [1, 2, 3, 4, 5, 22]) {
    const label = getSuggestionViolationsLabel(count)
    const html = await renderPreview({
      activeSection: 'employees',
      model: renderedPreviewModel({
        employees: [{
          employeeId: `employee-${count}`,
          employeeName: 'Viola Testowa',
          assignedHours: 8,
          targetLabel: null,
          settlementLabel: 'Wrzesień 2026',
          suggestionCount: count,
          suggestionWarnings: []
        }]
      })
    })
    assert.match(html, new RegExp(`>${label}<`))
    assert.doesNotMatch(html, /suggeste/i)
  }

  const preview = previewSource
  assert.doesNotMatch(preview, /Istotne ostrzeżenia/)
  assert.match(preview, /getSuggestionViolationsLabel/)
  assert.match(preview, /Pokaż naruszone sugestie/)
  assert.doesNotMatch(preview, /Punkty sugestii/)
  assert.doesNotMatch(preview, /suggestionPenalty/)
})

test('techniczny limit dodatkowej optymalizacji nie trafia do komunikatów podglądu', () => {
  const input = previewInputWithRange(1, 1)
  const result = {
    ...emptyPreviewResult(),
    status: 'complete',
    warnings: [
      {
        code: 'OPTIMIZATION_LIMIT_REACHED',
        message: 'Techniczna treść limitu.'
      },
      {
        code: 'HISTORY_CONTINUITY_MISSING',
        message: 'Brak ciągłości danych historycznych.'
      }
    ],
    diagnostics: { searchLimitReached: true }
  }

  const model = buildScheduleGeneratorPreviewModel({ input, result })
  assert.equal(result.warnings[0].code, 'OPTIMIZATION_LIMIT_REACHED')
  assert.equal(result.diagnostics.searchLimitReached, true)
  assert.equal('optimizationInfo' in model, false)
  assert.equal(model.warnings.length, 1)
  assert.equal(model.warnings[0].code, 'HISTORY_CONTINUITY_MISSING')
})

test('informacja o zakończeniu ulepszania nie jest renderowana w żadnej sekcji podglądu', async () => {
  const hiddenMessage = 'Grafik został w pełni obsadzony. Generator zakończył dodatkowe ulepszanie propozycji po wykorzystaniu dostępnego czasu obliczeń.'
  const model = renderedPreviewModel({ optimizationInfo: hiddenMessage })
  const unfilledHtml = await renderPreview({ activeSection: 'unfilled', model })
  const warningsHtml = await renderPreview({ activeSection: 'warnings', model })
  const employeesHtml = await renderPreview({ activeSection: 'employees', model })

  assert.doesNotMatch(unfilledHtml, new RegExp(hiddenMessage))
  assert.doesNotMatch(warningsHtml, new RegExp(hiddenMessage))
  assert.doesNotMatch(employeesHtml, new RegExp(hiddenMessage))
})

test('ostrzeżenia celu różnych osób i tygodni nie są scalane', () => {
  const input = previewInputWithRange(1, 2)
  input.employees = [employee('employee-1'), employee('employee-2')]
  const warning = ({ employeeId, employeeName, dateFrom, dateTo }) => ({
    code: 'TARGET_HOURS_UPPER_BOUND',
    employeeId,
    rule: 'targetHours',
    mode: 'suggestion',
    details: { dateFrom, dateTo },
    message: `${employeeName}: przekroczona górna granica celu tygodniowego w okresie ${dateFrom}–${dateTo}: 52 h zamiast 48 h.`
  })
  const warnings = [
    warning({
      employeeId: 'employee-1',
      employeeName: 'Anna Testowy',
      dateFrom: '07.09.2026',
      dateTo: '13.09.2026'
    }),
    warning({
      employeeId: 'employee-2',
      employeeName: 'Jan Testowy',
      dateFrom: '07.09.2026',
      dateTo: '13.09.2026'
    }),
    warning({
      employeeId: 'employee-1',
      employeeName: 'Anna Testowy',
      dateFrom: '14.09.2026',
      dateTo: '20.09.2026'
    })
  ]
  const result = {
    ...emptyPreviewResult(),
    warnings,
    employeeSummaries: [
      {
        employeeId: 'employee-1',
        assignedHours: 52,
        targetHours: { amount: 40, unit: 'week' },
        targetMode: 'suggestion',
        settlementPeriods: [],
        suggestionCount: 2,
        suggestionPenalty: 50
      }
    ]
  }

  const model = buildScheduleGeneratorPreviewModel({ input, result })
  assert.equal(model.warnings.length, 3)
  assert.match(model.warnings[0].message, /Anna Testowy|Jan Testowy/)
  assert.equal(model.employees[0].suggestionCount, 2)
  assert.deepEqual(model.employees[0].suggestionWarnings.map(item => item.dateLabel), [
    '07.09.2026–13.09.2026',
    '14.09.2026–20.09.2026'
  ])
  assert.ok(model.employees[0].suggestionWarnings.every(item => (
    item.ruleLabel === 'Cel godzinowy'
  )))
})

test('raport celu rozróżnia wartość profilu i tryb generatora', () => {
  const targetHours = { amount: 40, unit: 'week' }
  assert.equal(
    getGeneratorTargetLabel({ targetHours, targetMode: 'off' }),
    'Cel z profilu: 40 godz. / tydzień — wyłączony w generatorze'
  )
  assert.equal(
    getGeneratorTargetLabel({ targetHours, targetMode: 'suggestion' }),
    'Cel z profilu: 40 godz. / tydzień — sugestia generatora'
  )
  assert.equal(
    getGeneratorTargetLabel({ targetHours, targetMode: 'hard' }),
    'Cel z profilu: 40 godz. / tydzień — twarda zasada generatora'
  )
  assert.equal(getGeneratorTargetLabel({ targetHours: null }), null)
})

test('podgląd generatora używa zapisanej kolejności pracowników grafiku', () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: {
      ...schedule(),
      employeeOrder: ['employee-2', 'employee-1']
    },
    days: days(),
    planningContext: planningContext()
  })
  const result = {
    ...emptyPreviewResult(),
    employeeSummaries: [
      { employeeId: 'employee-1', assignedHours: 8, targetHours: null, settlementPeriods: [] },
      { employeeId: 'employee-2', assignedHours: 8, targetHours: null, settlementPeriods: [] }
    ]
  }
  const model = buildScheduleGeneratorPreviewModel({ input, result })
  assert.deepEqual(model.employees.map(item => item.employeeId), [
    'employee-2',
    'employee-1'
  ])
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

test('brak obsady pokazuje faktyczne odmowy kandydatów bez twierdzenia o wszystkich układach', async () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: days(), planningContext: planningContext()
  })
  const model = buildScheduleGeneratorPreviewModel({
    input,
    result: {
      assignments: [],
      protectedAssignments: [],
      unfilled: [{
        date: '2026-09-20',
        shiftId: 'automatic',
        positionId: 'position-1',
        from: '09:00',
        to: '17:00',
        reasonCode: 'NO_ELIGIBLE_CANDIDATE',
        hardRuleFailures: [
          { employeeId: 'employee-1', code: 'AVAILABILITY_UNAVAILABLE', message: 'Pracownik nie może pracować.' },
          { employeeId: 'employee-2', code: 'MAXIMUM_WEEKLY_HOURS', message: 'Przekroczony limit tygodniowy.' }
        ]
      }],
      warnings: [],
      limitations: [],
      employeeSummaries: [],
      diagnostics: {}
    }
  })
  const html = await renderPreview({ activeSection: 'unfilled', model })

  assert.match(model.unfilled[0].explanation, /W obecnej propozycji/)
  assert.deepEqual(model.unfilled[0].candidateFailures.map(item => ({
    employeeName: item.employeeName,
    reasons: item.reasons
  })), [
    { employeeName: 'Anna Testowy', reasons: ['Przydział byłby poza zadeklarowaną dyspozycyjnością.'] },
    { employeeName: 'Jan Testowy', reasons: ['Limit tygodniowy zostałby przekroczony.'] }
  ])
  assert.match(html, /Dlaczego pracownicy z kompetencją nie pasują do obecnej propozycji/)
  assert.match(html, /Anna Testowy/)
  assert.match(html, /Limit tygodniowy zostałby przekroczony/)
  assert.doesNotMatch(html, /żaden inny układ/)
  assert.doesNotMatch(html, /class="detail-card missing missing-vacancy" open/)
})

test('przyczyny braku opisują hipotetyczny przydział na podstawie obliczonych wartości', () => {
  assert.equal(getCandidateFailureMessage({
    code: 'MAXIMUM_WEEKLY_HOURS',
    message: 'Przekroczony limit tygodniowy: 51 h zamiast 43.2 h.'
  }), 'Limit tygodniowy zostałby przekroczony: 51 h przy maksimum 43,2 h.')
  assert.equal(getCandidateFailureMessage({
    code: 'MINIMUM_REST',
    message: 'Odpoczynek między zmianami wynosi 11 h zamiast co najmniej 20 h.'
  }), 'Przerwa między zmianami wyniosłaby 11 h przy wymaganych 20 h.')
  assert.equal(getCandidateFailureMessage({
    code: 'SHIFT_OVERLAP',
    message: 'Pracownik ma już zmianę nakładającą się godzinowo.'
  }), 'Zmiana nakładałaby się na inną zmianę.')
})

test('lista wielu braków jest zwinięta i oddziela osoby bez kompetencji', async () => {
  const input = buildScheduleGeneratorPreviewInput({
    schedule: schedule(), days: days(), planningContext: planningContext()
  })
  const model = buildScheduleGeneratorPreviewModel({
    input,
    result: {
      assignments: [],
      protectedAssignments: [],
      unfilled: [
        {
          date: '2026-09-20', shiftId: 'shift-1', positionId: 'position-1',
          from: '09:00', to: '17:00', reasonCode: 'NO_ELIGIBLE_CANDIDATE',
          hardRuleFailures: [
            {
              employeeId: 'employee-1', code: 'MAXIMUM_WEEKLY_HOURS',
              message: 'Przekroczony limit tygodniowy: 51 h zamiast 48 h.'
            },
            {
              employeeId: 'employee-2', code: 'POSITION_COMPETENCY_MISSING',
              message: 'Pracownik nie ma kompetencji na tym stanowisku.'
            }
          ]
        },
        {
          date: '2026-09-20', shiftId: 'shift-2', positionId: 'position-1',
          from: '17:00', to: '22:00', reasonCode: 'NO_ELIGIBLE_CANDIDATE',
          hardRuleFailures: []
        }
      ],
      warnings: [], limitations: [], employeeSummaries: [], diagnostics: {}
    }
  })
  const html = await renderPreview({ activeSection: 'unfilled', model })

  assert.equal(model.unfilled[0].candidateFailures[0].employeeName, 'Anna Testowy')
  assert.equal(model.unfilled[0].candidateTechnicalFailures[0].employeeName, 'Jan Testowy')
  assert.match(html, /2026-09-20 — Kucharz/)
  assert.match(html, /09:00–17:00/)
  assert.match(html, /Limit tygodniowy zostałby przekroczony: 51 h przy maksimum 48 h/)
  assert.match(html, /Osoby bez kompetencji na tym stanowisku/)
  assert.doesNotMatch(html, /class="detail-card missing missing-vacancy" open/)
})

test('pasek podglądu renderuje nieklikalne liczniki i trzy właściwe akcje raportu', async () => {
  const html = await renderPreviewBar({
    summary: {
      vacancies: 44,
      assigned: 43,
      unfilled: 1,
      manual: 0,
      automatic: 43,
      warnings: 2,
      searchLimitReached: true
    },
    warningsLabel: '2 ostrzeżenia',
    showPublicationNotice: true
  })

  assert.match(html, /<div><b>44<\/b><span>Wakaty<\/span><\/div>/)
  assert.match(html, /<div><b>43<\/b><span>Obsadzono<\/span><\/div>/)
  assert.match(html, /<div><b>1<\/b><span>Nieobsadzone<\/span><\/div>/)
  assert.match(html, /<div><b>0<\/b><span>Ręczne<\/span><\/div>/)
  assert.match(html, /<div><b>43<\/b><span>Automatyczne<\/span><\/div>/)
  assert.equal((html.match(/<button/g) || []).length, 3)
  assert.match(html, /<button type="button">Nieobsadzone<\/button>/)
  assert.match(html, /Ostrzeżenia <span>\(2 ostrzeżenia\)<\/span>/)
  assert.match(html, /<button type="button">Godziny pracowników<\/button>/)
  assert.doesNotMatch(html, /Limit wyszukiwania/)
  assert.doesNotMatch(html, /<button[^>]*><b>44<\/b>/)
})

test('kontrola obsady przed utworzeniem wyjaśnia ograniczony zakres sprawdzenia', () => {
  const view = fs.readFileSync('src/views/grafik/GrafikTworzenieView.vue', 'utf8')
  assert.match(view, /kontrola możliwości obsady poszczególnych dni/)
  assert.match(view, /Pełny grafik może nadal zawierać braki/)
  assert.match(view, /limitów godzin, odpoczynków i pozostałych zasad/)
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

test('widok udostępnia generowanie i zastosowanie propozycji tylko z uprawnieniem', () => {
  const view = fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8')
  const preview = fs.readFileSync('src/components/grafik/ScheduleGeneratorPreview.vue', 'utf8')
  const worker = fs.readFileSync('src/workers/scheduleGenerator.worker.js', 'utf8')

  assert.match(view, /hasPermission\('can_manage_schedule'\)/)
  assert.match(view, /Wygeneruj automatycznie/)
  assert.match(view, /Zastosuj propozycję/)
  assert.match(view, /canGenerateSchedule/)
  assert.match(view, /applyGeneratorProposal/)
  assert.match(view, /Generator przygotowuje propozycję grafiku/)
  assert.match(view, /onBeforeUnmount\([\s\S]*generatorRunner\.cancel/)
  assert.doesNotMatch(preview, />Zastosuj</)
  assert.doesNotMatch(preview, />Zapisz propozycję</)
  assert.match(worker, /generateScheduleProposal\(event\.data\.input\)/)
})

test('widok grupuje części w niebieskiej ramce i zachowuje ich osobne statusy', () => {
  const view = fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8')
  const infoPopover = fs.readFileSync('src/components/common/InfoPopover.vue', 'utf8')

  assert.match(view, /class="split-vacancy-group"/)
  assert.match(view, />Podzielona zmiana</)
  assert.match(view, /getSegmentVacancyStatus\(shift\)\.className/)
  assert.match(view, /getRequirementVacancyStatus\(requirement, day\)\.label/)
  assert.match(view, /class="editor-heading-summary"/)
  assert.doesNotMatch(
    view,
    /formatDate\(schedule\.dateFrom\).*formatDate\(schedule\.dateTo\)/
  )
  assert.match(view, /Cofnij podział/)
  assert.match(view, /Kopiuj podział/)
  assert.match(view, /Dołącz obsadę/)
  assert.match(view, /Podgląd docelowych zmian/)
  assert.match(view, /Ostrzeżenia przed zapisem/)
  assert.match(view, /Kopiować mimo ograniczeń/)
  assert.match(view, /target\.occurrenceCount > 1/)
  assert.match(view, /Brak wolnych wakatów o tym samym stanowisku i godzinach/)
  assert.match(view, /:disabled="isSaving \|\| !splitCopyPreview\.targets\.length"/)
  assert.match(view, /splitCopyWarningTargetIds\.has\(target\.id\)/)
  assert.match(view, /aria-label="Ostrzeżenia dla tego wakatu"/)
  assert.match(view, /targetId: target\.id/)
  assert.match(view, /if \(includeSplitCopyAssignments\.value\)/)
  assert.match(view, /copySplitWorkingShift/)
  assert.match(view, /Najpierw usuń przydziały ze wszystkich części/)
  assert.match(view, /type="text"[\s\S]*placeholder="HHMM"/)
  assert.doesNotMatch(view, /v-model="splitBoundaryTimes\[index\]" type="time"/)
  assert.match(view, /Powstaną części/)
  assert.doesNotMatch(view, /class="split-segment-accent">Podzielona/)
  assert.match(view, /\.split-vacancy-segment strong,[\s\S]*\.split-vacancy-segment em[\s\S]*color: #1d4ed8/)
  assert.match(view, /\.split-introduction :deep\(\.app-info-popover-panel\)[\s\S]*right: 4px;[\s\S]*left: 4px;[\s\S]*width: auto/)
  assert.match(view, /formatDateWithWeekday\(selectedDay\?\.date\)/)
  assert.match(view, /Podział nie zwiększa liczby wymaganych zmian/)
  assert.match(view, /class="split-shift-scroll"/)
  assert.match(view, /class="app-dialog-actions split-shift-actions"/)
  assert.match(view, /max-height: min\(92dvh, 760px\)/)
  assert.match(view, /overflow-y: auto/)
  assert.match(infoPopover, /aria-expanded/)
  assert.match(infoPopover, /@keydown\.esc\.stop\.prevent="close"/)
  assert.match(infoPopover, /aria-label="Zamknij informację"/)
})

test('edytor i podgląd używają jednego pełnozakresowego obszaru roboczego', () => {
  const view = fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8')
  const preview = fs.readFileSync('src/components/grafik/ScheduleGeneratorPreview.vue', 'utf8')

  assert.doesNotMatch(view, /7 dni/)
  assert.equal((view.match(/class="matrix-scroll"/g) || []).length, 1)
  assert.match(view, /v-for="day in workspaceDays"/)
  assert.match(view, /overflow: auto/)
  assert.match(view, /position:sticky/)
  assert.match(view, /Rozwiń listę wakatów/)
  assert.match(view, /Zwiń listę wakatów/)
  assert.match(view, /@click="!isGeneratorPreview && openShift\(day, shift\)"/)
  assert.match(view, /v-if="!day\.isClosed && !isGeneratorPreview && shouldShowQuickAdd/)
  assert.match(view, /<ScheduleGeneratorPreviewBar/)
  assert.match(previewBarSource, /Podgląd propozycji — zmiany nie są zapisane/)
  assert.match(view, /Wróć bez zmian/)
  assert.match(view, /previewScrollPosition/)
  assert.match(view, /generatorPreviewModel\.value\?\.workspaceDays \|\| days\.value/)
  assert.match(preview, /Nieobsadzone/)
  assert.match(preview, /Ostrzeżenia/)
  assert.match(preview, /Godziny pracowników/)

  const generationFlow = view.slice(
    view.indexOf('const generatePreview = async'),
    view.indexOf('const openPublicationModal')
  )
  assert.doesNotMatch(
    generationFlow,
    /scheduleDraftsStore\.(?:update|add|remove|publish|save)/
  )
})
