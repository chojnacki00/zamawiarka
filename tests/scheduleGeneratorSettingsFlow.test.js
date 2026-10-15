import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  buildGeneratorSettingsDocument,
  normalizeGeneratorSettings
} from '../src/utils/scheduleGeneratorSettings.js'
import {
  PLANNING_CONTEXT_VERSION,
  buildPlanningContextSnapshot,
  hydratePlanningContext
} from '../src/utils/schedulePlanningContext.js'
import { buildScheduleGeneratorPreviewInput } from '../src/utils/scheduleGeneratorPreview.js'
import {
  REASON_CODES,
  generateScheduleProposal
} from '../src/domain/scheduleGenerator/index.js'

const readSource = path => readFile(new URL(path, import.meta.url), 'utf8')

const formSettings = () => ({
  useEmploymentProfiles: true,
  profileRules: {
    targetHours: { mode: 'suggestion' },
    maximumDailyHours: { mode: 'off' },
    maximumWeeklyHours: { mode: 'hard' },
    minimumRest: { mode: 'suggestion' },
    minimumWeeklyRest: { mode: 'off' },
    maximumConsecutiveDays: { mode: 'hard' },
    weekendRotation: { mode: 'suggestion' },
    breaks: { mode: 'off' }
  },
  competenceStars: {
    enabled: false,
    minimumAutomaticStars: 4
  }
})
const employmentProfile = {
  id: 'profile-1',
  name: 'Profil testowy',
  profileVersionNumber: 1,
  profileVersionId: 'profile-1-v1',
  targetHours: { applies: true, amount: 40, unit: 'week' },
  settlementPeriod: {
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: null
  },
  targetTolerance: { applies: true, minusHours: 4, plusHours: 6 },
  maximumDailyHours: { applies: true, hours: 12 },
  maximumWeeklyHours: { applies: true, hours: 67 },
  minimumRest: { applies: true, hours: 11 },
  minimumWeeklyRest: { applies: true, hours: 35 },
  maximumConsecutiveDays: { applies: true, days: 5 },
  weekendRotation: {
    applies: true,
    maxConsecutiveSaturdays: 2,
    maxConsecutiveSundays: 3
  },
  breaks: [{
    id: 'break-1',
    applies: true,
    afterHours: 6,
    minutes: 30,
    includedInWorkTime: false
  }]
}

const buildFrozenFlow = settingsDocument => {
  const snapshot = buildPlanningContextSnapshot({
    scheduleId: 'settings-flow',
    dateKeys: ['2026-09-07'],
    employees: [{
      id: 'employee-1',
      imie: 'Pracownik',
      nazwisko: 'Testowy',
      aktywny: true,
      employmentProfileId: 'profile-1',
      employmentPercentage: 50,
      positionAssignments: [{
        positionId: 'cook',
        competencyStars: 3
      }]
    }],
    positions: [{
      id: 'cook',
      nazwa: 'Kucharz',
      active: true
    }],
    employmentProfiles: [employmentProfile],
    generatorSettings: normalizeGeneratorSettings(settingsDocument),
    availabilityEntries: []
  })
  const planningContext = hydratePlanningContext(
    snapshot.documents.map(document => ({
      id: document.id,
      ...JSON.parse(JSON.stringify(document.data))
    }))
  )
  const schedule = {
    id: 'settings-flow',
    name: 'Przepływ ustawień',
    dateFrom: '2026-09-07',
    dateTo: '2026-09-07',
    workingRevision: 1,
    planningContextVersion: PLANNING_CONTEXT_VERSION,
    continuity: { previousDayWasPublished: true }
  }
  const days = [{
    id: '2026-09-07',
    date: '2026-09-07',
    workingRevision: 1,
    workingShifts: [{
      id: 'vacancy-1',
      shiftGroupId: 'group-1',
      positionId: 'cook',
      positionNameSnapshot: 'Kucharz',
      from: '10:00',
      to: '22:00',
      employeeId: null,
      employeeNameSnapshot: null,
      assignmentSource: null,
      decision: null,
      warnings: []
    }]
  }]

  return {
    planningContext,
    input: buildScheduleGeneratorPreviewInput({
      schedule,
      days,
      planningContext
    })
  }
}

test('formularz, dokument zapisu i snapshot zachowują wszystkie tryby oraz przełączniki', () => {
  const selected = formSettings()
  const document = buildGeneratorSettingsDocument(selected, {
    updatedAt: 'local-test',
    updatedBy: 'manager-1'
  })
  const storedDocument = JSON.parse(JSON.stringify(document))
  const { planningContext, input } = buildFrozenFlow(storedDocument)

  assert.deepEqual(
    input.generatorSettings,
    normalizeGeneratorSettings(selected)
  )
  assert.deepEqual(
    planningContext.generatorSettings,
    normalizeGeneratorSettings(selected)
  )
  assert.equal(document.settingsVersion, 3)
  assert.equal(document.updatedAt, 'local-test')
  assert.equal(document.updatedBy, 'manager-1')
  assert.equal(input.generatorSettings.useEmploymentProfiles, true)
  assert.equal(input.generatorSettings.competenceStars.enabled, false)
  assert.equal(
    input.generatorSettings.competenceStars.minimumAutomaticStars,
    4
  )

  const disabledProfiles = {
    ...selected,
    useEmploymentProfiles: false,
    competenceStars: {
      enabled: true,
      minimumAutomaticStars: 2
    }
  }
  const disabledFlow = buildFrozenFlow(
    buildGeneratorSettingsDocument(disabledProfiles)
  )

  assert.equal(
    disabledFlow.input.generatorSettings.useEmploymentProfiles,
    false
  )
  assert.equal(
    disabledFlow.input.generatorSettings.competenceStars.enabled,
    true
  )
  assert.equal(
    disabledFlow.input.generatorSettings.competenceStars
      .minimumAutomaticStars,
    2
  )
})

test('wartości profilu i wymiar pracy docierają w zamrożonej postaci do publicznego generatora', () => {
  const { input } = buildFrozenFlow(
    buildGeneratorSettingsDocument(formSettings())
  )
  const rules = input.employees[0].effectiveEmploymentRules

  assert.equal(input.employees[0].employmentPercentage, 50)
  assert.equal(rules.targetHours.amount, 20)
  assert.equal(rules.targetTolerance.minusHours, 2)
  assert.equal(rules.targetTolerance.plusHours, 3)
  assert.equal(rules.maximumDailyHours.hours, 12)
  assert.equal(rules.maximumWeeklyHours.hours, 33.5)
  assert.equal(rules.minimumRest.hours, 11)
  assert.equal(rules.minimumWeeklyRest.hours, 35)
  assert.equal(rules.maximumConsecutiveDays.days, 5)
  assert.equal(rules.weekendRotation.maxConsecutiveSaturdays, 2)
  assert.equal(rules.weekendRotation.maxConsecutiveSundays, 3)
  assert.deepEqual(rules.settlementPeriod, {
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: null
  })
  assert.deepEqual(rules.breaks, [{
    id: 'break-1',
    applies: true,
    afterHours: 6,
    minutes: 30,
    includedInWorkTime: false
  }])

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments.length, 0)
  assert.ok(result.unfilled[0].hardRuleFailures.some(failure => (
    failure.code === REASON_CODES.COMPETENCY_BELOW_AUTOMATIC_MINIMUM
  )))
})

test('rzeczywiste ścieżki UI, store i tworzenia grafiku używają wspólnego dokumentu ustawień', async () => {
  const [view, store, drafts] = await Promise.all([
    readSource('../src/views/grafik/GrafikRegulyGeneratoraView.vue'),
    readSource('../src/stores/scheduleGeneratorSettingsStore.js'),
    readSource('../src/stores/scheduleDraftsStore.js')
  ])

  assert.match(view, /settingsStore\.saveSettings\(settings\)/)
  assert.match(view, /value: 'hard', label: 'Twarda zasada'/)
  assert.match(view, /value: 'suggestion', label: 'Sugestia'/)
  assert.match(view, /value: 'off', label: 'Wyłączona'/)
  assert.match(store, /buildGeneratorSettingsDocument\(/)
  assert.match(store, /grafik_ustawienia', 'generator'/)
  assert.match(drafts, /generatorSettingsSnapshot\.data\(\)/)
  assert.match(drafts, /normalizeGeneratorSettings\(/)
  assert.match(drafts, /buildPlanningContextSnapshot\(/)
})
