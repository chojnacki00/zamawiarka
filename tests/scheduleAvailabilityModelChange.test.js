import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  applyAvailabilityPeriodDeletion,
  buildEmployeeAvailabilityWrite,
  buildManagerAvailabilityWrite,
  getAvailabilityEntry
} from '../src/utils/scheduleAvailability.js'
import {
  buildOpenedPeriodDaySnapshots,
  findAvailabilityPeriodRangeConflicts
} from '../src/utils/schedulePeriodDemandLifecycle.js'
import {
  evaluateAvailabilityDayCoverage
} from '../src/utils/scheduleAvailabilityCoverage.js'
import {
  buildManagerAvailabilityFeedbackPresentation,
  evaluateManagerAvailabilityFeedback
} from '../src/utils/managerAvailabilityFeedback.js'
import { resolveEffectiveAvailability } from '../src/utils/schedulePlanningContext.js'

const dateKey = '2027-01-04'
const positionId = 'waiter'

const employees = ['employee-a', 'employee-b', 'employee-c'].map(
  (id, index) => ({
    id,
    imie: `Pracownik ${index + 1}`,
    nazwisko: 'Testowy',
    aktywny: true,
    positionAssignments: [{ positionId, competencyStars: 3 }]
  })
)

const demandModel = (id, requiredPeople) => ({
  id,
  name: `Model ${requiredPeople}`,
  active: true,
  days: {
    monday: [{
      id: `${id}-waiter`,
      positionId,
      from: '10:00',
      to: '18:00',
      requiredPeople
    }]
  }
})

const period = (id, modelId) => ({
  id,
  name: id,
  dateFrom: dateKey,
  dateTo: dateKey,
  status: 'open',
  demandModelId: modelId,
  blockedDates: []
})

const coverage = ({ currentPeriod, model, records }) => (
  evaluateAvailabilityDayCoverage({
    dateKey,
    period: currentPeriod,
    demandModel: model,
    employees,
    availabilityByEmployee: Object.fromEntries(
      records.map(record => [record.employeeId, record])
    ),
    getPositionName: () => 'Kelner'
  })
)

const employeeWrite = ({ employeeId, currentPeriod, type, managerEntry }) => (
  buildEmployeeAvailabilityWrite({
    employeeId,
    dateKey,
    periodId: currentPeriod.id,
    type,
    editorName: 'Pracownik testowy',
    enteredAt: `${employeeId}-${type}`,
    managerEntry
  })
)

test('zachowane dyspozycje są oceniane z nowym modelem i można zmniejszyć niedobór', () => {
  const firstModel = demandModel('model-two', 2)
  const firstPeriod = period('period-old', firstModel.id)
  const [firstDay] = buildOpenedPeriodDaySnapshots({
    period: firstPeriod,
    demandModel: firstModel
  })
  assert.equal(firstDay.demandModelSnapshot.days.monday[0].requiredPeople, 2)

  const firstUnavailable = employeeWrite({
    employeeId: 'employee-a',
    currentPeriod: firstPeriod,
    type: 'unavailable'
  }).data
  assert.equal(coverage({
    currentPeriod: firstPeriod,
    model: firstModel,
    records: [firstUnavailable]
  }).status, 'complete')

  const secondUnavailable = employeeWrite({
    employeeId: 'employee-b',
    currentPeriod: firstPeriod,
    type: 'unavailable'
  }).data
  const firstPeriodShortage = coverage({
    currentPeriod: firstPeriod,
    model: firstModel,
    records: [firstUnavailable, secondUnavailable]
  })
  assert.equal(firstPeriodShortage.status, 'shortage')
  assert.equal(firstPeriodShortage.shortageCount, 1)

  const stateAfterDeletion = applyAvailabilityPeriodDeletion({
    periods: [firstPeriod],
    availabilityEntries: [firstUnavailable, secondUnavailable]
  }, firstPeriod.id)
  assert.deepEqual(stateAfterDeletion.periods, [])
  assert.equal(stateAfterDeletion.availabilityEntries.length, 2)

  const secondModel = demandModel('model-three', 3)
  const secondPeriod = period('period-new', secondModel.id)
  assert.deepEqual(findAvailabilityPeriodRangeConflicts({
    periods: stateAfterDeletion.periods,
    dateFrom: dateKey,
    dateTo: dateKey
  }), [])
  assert.doesNotThrow(() => buildOpenedPeriodDaySnapshots({
    period: secondPeriod,
    demandModel: secondModel
  }))

  const retainedFirst = getAvailabilityEntry({
    entries: stateAfterDeletion.availabilityEntries,
    employeeId: 'employee-a',
    dateKey
  })
  assert.equal(retainedFirst.employeeEntry.periodId, 'period-old')

  const retainedFirstShortage = coverage({
    currentPeriod: secondPeriod,
    model: secondModel,
    records: [retainedFirst]
  })
  assert.equal(retainedFirstShortage.status, 'shortage')
  assert.equal(retainedFirstShortage.shortageCount, 1)

  const secondUnavailableInNewPeriod = employeeWrite({
    employeeId: 'employee-b',
    currentPeriod: secondPeriod,
    type: 'unavailable'
  }).data
  assert.equal(
    secondUnavailableInNewPeriod.employeeEntry.periodId,
    'period-new'
  )

  const secondPeriodShortage = coverage({
    currentPeriod: secondPeriod,
    model: secondModel,
    records: [retainedFirst, secondUnavailableInNewPeriod]
  })
  assert.equal(secondPeriodShortage.status, 'shortage')
  assert.equal(secondPeriodShortage.shortageCount, 2)
  assert.deepEqual(secondPeriodShortage.affectedPositionNames, ['Kelner'])

  const firstBecomesAvailable = employeeWrite({
    employeeId: 'employee-a',
    currentPeriod: secondPeriod,
    type: 'full'
  })
  assert.equal(firstBecomesAvailable.action, 'delete')

  const improvedCoverage = coverage({
    currentPeriod: secondPeriod,
    model: secondModel,
    records: [secondUnavailableInNewPeriod]
  })
  assert.equal(improvedCoverage.status, 'shortage')
  assert.equal(improvedCoverage.shortageCount, 1)
  const feedback = evaluateManagerAvailabilityFeedback({
    dateKey,
    currentCoverage: secondPeriodShortage,
    proposedCoverage: improvedCoverage
  })
  assert.equal(feedback.type, 'info')
  assert.match(
    buildManagerAvailabilityFeedbackPresentation([feedback]).summary,
    /nie zwiększy ona istniejących braków/u
  )
})

test('nadrzędny wpis managera pozostaje faktycznie obowiązujący', () => {
  const currentPeriod = period('period-new', 'model-three')
  const employeeUnavailable = employeeWrite({
    employeeId: 'employee-a',
    currentPeriod,
    type: 'unavailable'
  }).data.employeeEntry
  const managerWrite = buildManagerAvailabilityWrite({
    employeeId: 'employee-a',
    dateKey,
    periodId: currentPeriod.id,
    type: 'full',
    editorName: 'Manager',
    enteredAt: 'manager-entry',
    employeeEntry: employeeUnavailable
  })

  assert.equal(resolveEffectiveAvailability(managerWrite.data).source, 'manager')
  assert.equal(resolveEffectiveAvailability(managerWrite.data).entry.type, 'full')

  const laterEmployeeWrite = employeeWrite({
    employeeId: 'employee-a',
    currentPeriod,
    type: 'unavailable',
    managerEntry: managerWrite.data.managerEntry
  })
  assert.equal(laterEmployeeWrite.data.employeeEntry.type, 'unavailable')
  assert.equal(laterEmployeeWrite.data.type, 'full')
  assert.equal(laterEmployeeWrite.data.effectiveSource, 'manager')
})

test('własny zapis pracownika przechodzi przez zaufaną kontrolę backendu', async () => {
  const source = await readFile(new URL(
    '../src/views/grafik/GrafikKalendarzDyspozycjiView.vue',
    import.meta.url
  ), 'utf8')
  const employeeSave = source.slice(
    source.indexOf('const saveAvailability ='),
    source.indexOf('const selectedAvailabilityType =')
  )
  const managerSave = source.slice(
    source.indexOf('const saveTeamAvailability ='),
    source.indexOf('const restoreEmployeeAvailability =')
  )

  assert.match(employeeSave, /saveEmployeeAvailability/u)
  assert.doesNotMatch(employeeSave, /writeBatch\(db\)/u)
  assert.match(managerSave, /getManagerCoverageFeedback/u)
  assert.match(source, /evaluateManagerAvailabilityFeedback/u)
  assert.match(source, /Zapisz mimo ostrzeżenia/u)
  assert.match(source, /managerCoverageFeedbackModal\.type === 'warning'/u)
  assert.match(source, /Dyspozycja pracownika/u)
  assert.match(source, /Dyspozycja nadrzędna/u)
  assert.match(source, /nadal obowiązuje dyspozycja ustawiona przez/u)
})

test('otwarcie okresu wymaga potwierdzenia wykrytych nieobsadzonych zmian', async () => {
  const [storeSource, viewSource] = await Promise.all([
    readFile(new URL(
      '../src/stores/scheduleAvailabilityPeriodsStore.js',
      import.meta.url
    ), 'utf8'),
    readFile(new URL(
      '../src/views/grafik/GrafikOkresyDyspozycjiView.vue',
      import.meta.url
    ), 'utf8')
  ])

  assert.match(storeSource, /evaluatePeriodOpeningCoverageShortages/u)
  assert.match(storeSource, /COVERAGE_WARNING/u)
  assert.match(storeSource, /confirmCoverageShortage/u)
  assert.match(viewSource, /Nieobsadzone po otwarciu okresu/u)
  assert.match(viewSource, /Otwórz mimo nieobsadzonych/u)
  assert.match(viewSource, /Zapisane dyspozycje nie zostaną zmienione/u)
})
