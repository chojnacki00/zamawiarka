import {
  dateRangesOverlap,
  formatPolishDateKey,
  getDateKeysInRange,
  isPeriodEffectivelyOpen
} from './scheduleCreationValidation.js'

export const PERIOD_DEMAND_SNAPSHOT_SCHEMA_VERSION = 1
export const INITIAL_PERIOD_REVISION = 1

export const getDefaultPeriodDeletionOptions = () => ({
  employeeEntries: true,
  managerEntries: false,
  managerCorrections: false
})

export const getAllPeriodDeletionOptions = () => ({
  employeeEntries: true,
  managerEntries: true,
  managerCorrections: true
})

const clonePlainValue = value => {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(clonePlainValue)

  return Object.fromEntries(
    Object.entries(value)
      .filter(([, nestedValue]) => nestedValue !== undefined)
      .map(([key, nestedValue]) => [key, clonePlainValue(nestedValue)])
  )
}

const normalizeId = value => String(value || '').trim()

export const buildDemandModelSnapshot = (model, positions = []) => {
  const modelId = normalizeId(model?.id)

  if (!modelId || !model?.days || typeof model.days !== 'object') {
    throw new Error('Wybrany model zapotrzebowania jest niekompletny.')
  }

  const positionsById = new Map(
    (Array.isArray(positions) ? positions : [])
      .map(position => [normalizeId(position?.id), position])
      .filter(([positionId]) => positionId)
  )
  const days = Object.fromEntries(
    Object.entries(model.days).map(([dayKey, vacancies]) => [
      dayKey,
      (Array.isArray(vacancies) ? vacancies : []).map(vacancy => {
        const position = positionsById.get(normalizeId(vacancy?.positionId))
        return {
          ...clonePlainValue(vacancy),
          positionNameSnapshot:
            position?.nazwa || position?.name || 'Nieznane stanowisko',
          positionColorSnapshot:
            position?.scheduleColor || '#64748b'
        }
      })
    ])
  )

  return {
    id: modelId,
    name: String(model.name || '').trim() || 'Model bez nazwy',
    active: model.active !== false,
    days,
    modelVersionId: model.modelVersionId || null,
    version: model.version || null
  }
}

export const getDemandModelVersionSnapshot = (model, snapshot) => (
  model?.modelVersionId ||
  model?.version ||
  model?.updatedAt?.toMillis?.() ||
  snapshot?.modelVersionId ||
  snapshot?.version ||
  null
)

export const buildOpenedPeriodDaySnapshots = ({
  period,
  demandModel,
  positions = [],
  periodRevision = INITIAL_PERIOD_REVISION
}) => {
  const periodId = normalizeId(period?.id)
  const demandModelSnapshot = buildDemandModelSnapshot(demandModel, positions)

  if (!periodId) {
    throw new Error('Brakuje identyfikatora okresu dyspozycji.')
  }

  if (normalizeId(period?.demandModelId) !== demandModelSnapshot.id) {
    throw new Error('Model zapotrzebowania nie odpowiada wybranemu okresowi.')
  }

  return getDateKeysInRange(period.dateFrom, period.dateTo).map(date => ({
    date,
    periodId,
    sourcePeriodId: periodId,
    periodRevision,
    demandModelId: demandModelSnapshot.id,
    demandModelNameSnapshot: demandModelSnapshot.name,
    demandModelVersionSnapshot: getDemandModelVersionSnapshot(
      demandModel,
      demandModelSnapshot
    ),
    demandModelSnapshotSchemaVersion:
      PERIOD_DEMAND_SNAPSHOT_SCHEMA_VERSION,
    demandModelSnapshot
  }))
}

export const findDemandModelPeriodDependencies = ({
  periods,
  modelId
}) => (
  (Array.isArray(periods) ? periods : [])
    .filter(period => normalizeId(period?.demandModelId) === normalizeId(modelId))
    .sort((first, second) => (
      String(first?.dateFrom || '').localeCompare(String(second?.dateFrom || ''))
    ))
)

export const hasAvailabilityPeriodBeenOpened = period => Boolean(
  period && (
    period.status !== 'draft' ||
    Number(period.periodRevision) > 0 ||
    period.firstOpenedAt ||
    period.openedAt ||
    period.demandModelSnapshot
  )
)

export const findAvailabilityPeriodRangeConflicts = ({
  periods,
  dateFrom,
  dateTo,
  excludedPeriodId = null
}) => (
  (Array.isArray(periods) ? periods : [])
    .filter(period => (
      period?.id !== excludedPeriodId &&
      dateRangesOverlap(
        dateFrom,
        dateTo,
        period?.dateFrom,
        period?.dateTo
      )
    ))
    .sort((first, second) => (
      String(first?.dateFrom || '').localeCompare(String(second?.dateFrom || ''))
    ))
)

export const getAvailabilityEntryCategory = entry => {
  if (!entry) return null

  if (entry.employeeEntry && entry.managerEntry) return 'managerCorrections'
  if (entry.managerEntry) return 'managerEntries'
  if (entry.employeeEntry) return 'employeeEntries'

  return entry.effectiveSource === 'manager'
    ? 'managerEntries'
    : 'employeeEntries'
}

export const buildPeriodDeletionPreview = ({
  period,
  daySnapshots = [],
  availabilityEntries = []
}) => {
  const periodId = normalizeId(period?.id)
  const dateFrom = period?.dateFrom || ''
  const dateTo = period?.dateTo || ''
  const entriesInRange = (Array.isArray(availabilityEntries)
    ? availabilityEntries
    : []).filter(entry => (
    entry?.date >= dateFrom && entry?.date <= dateTo
  ))
  const daysForPeriod = (Array.isArray(daySnapshots) ? daySnapshots : [])
    .filter(day => (
      normalizeId(day?.periodId || day?.sourcePeriodId) === periodId
    ))

  return {
    periodId,
    dateFrom,
    dateTo,
    counts: {
      period: periodId ? 1 : 0,
      daySnapshots: daysForPeriod.length,
      employeeEntries: entriesInRange.filter(entry => (
        Boolean(entry?.employeeEntry) ||
        getAvailabilityEntryCategory(entry) === 'employeeEntries'
      )).length,
      managerEntries: entriesInRange.filter(entry => (
        getAvailabilityEntryCategory(entry) === 'managerEntries'
      )).length,
      managerCorrections: entriesInRange.filter(entry => (
        getAvailabilityEntryCategory(entry) === 'managerCorrections'
      )).length
    },
    daySnapshots: daysForPeriod,
    availabilityEntries: entriesInRange
  }
}

export const getAvailabilityEntryAfterPeriodDeletion = ({
  entry,
  removeEmployeeEntries = true,
  removeManagerEntries = false,
  removeManagerCorrections = false
}) => {
  const category = getAvailabilityEntryCategory(entry)
  if (!category) return { action: 'keep', data: entry }

  if (category === 'employeeEntries') {
    return removeEmployeeEntries
      ? { action: 'delete', data: null }
      : { action: 'keep', data: entry }
  }

  if (category === 'managerEntries') {
    return removeManagerEntries
      ? { action: 'delete', data: null }
      : { action: 'keep', data: entry }
  }

  if (removeEmployeeEntries && removeManagerCorrections) {
    return { action: 'delete', data: null }
  }

  if (removeManagerCorrections) {
    const employeeEntry = entry.employeeEntry
    return {
      action: 'update',
      data: {
        periodId: employeeEntry?.periodId || null,
        type: employeeEntry?.type,
        timeFrom: employeeEntry?.timeFrom ?? null,
        timeTo: employeeEntry?.timeTo ?? null,
        note: employeeEntry?.note || '',
        effectiveSource: 'employee',
        removeManagerEntry: true
      }
    }
  }

  if (removeEmployeeEntries) {
    const managerEntry = entry.managerEntry
    return {
      action: 'update',
      data: {
        periodId: managerEntry?.periodId || null,
        type: managerEntry?.type,
        timeFrom: managerEntry?.timeFrom ?? null,
        timeTo: managerEntry?.timeTo ?? null,
        note: managerEntry?.note || '',
        effectiveSource: 'manager',
        removeEmployeeEntry: true
      }
    }
  }

  return { action: 'keep', data: entry }
}

const getCoveringPeriod = (periods, dateKey) => (
  periods.find(period => (
    period?.dateFrom <= dateKey && period?.dateTo >= dateKey
  )) || null
)

export const validateSchedulePeriodDemandCoverage = ({
  dateFrom,
  dateTo,
  periods = [],
  availabilityDays = [],
  ignoredDateKeys = [],
  nowMs = Date.now()
}) => {
  const ignoredDates = new Set(
    (Array.isArray(ignoredDateKeys) ? ignoredDateKeys : [])
      .map(value => String(value || '').trim())
      .filter(Boolean)
  )
  const dayByDate = new Map(
    availabilityDays.map(day => [day?.date || day?.id, day])
  )
  const issues = {
    missingPeriodDates: [],
    unopenedPeriodDates: [],
    openPeriodDates: [],
    missingSnapshotDates: [],
    inconsistentSnapshotDates: []
  }

  getDateKeysInRange(dateFrom, dateTo).forEach(dateKey => {
    if (ignoredDates.has(dateKey)) return

    const period = getCoveringPeriod(periods, dateKey)
    if (!period) {
      issues.missingPeriodDates.push(dateKey)
      return
    }

    if (period.status === 'draft' || !Number(period.periodRevision)) {
      issues.unopenedPeriodDates.push(dateKey)
      return
    }

    if (isPeriodEffectivelyOpen(period, { nowMs })) {
      issues.openPeriodDates.push(dateKey)
      return
    }

    const day = dayByDate.get(dateKey)
    if (
      !day?.demandModelId ||
      !day?.demandModelSnapshot ||
      !Number(day?.demandModelSnapshotSchemaVersion)
    ) {
      issues.missingSnapshotDates.push(dateKey)
      return
    }

    if (
      normalizeId(day.periodId || day.sourcePeriodId) !== normalizeId(period.id) ||
      Number(day.periodRevision) !== Number(period.periodRevision) ||
      normalizeId(day.demandModelId) !== normalizeId(period.demandModelId) ||
      normalizeId(day.demandModelSnapshot.id) !== normalizeId(period.demandModelId)
    ) {
      issues.inconsistentSnapshotDates.push(dateKey)
    }
  })

  return {
    isValid: Object.values(issues).every(dates => dates.length === 0),
    ...issues
  }
}

export const getDemandModelFromDaySnapshot = day => {
  if (!day?.demandModelSnapshot) return null

  return {
    ...clonePlainValue(day.demandModelSnapshot),
    id: day.demandModelId || day.demandModelSnapshot.id,
    name:
      day.demandModelNameSnapshot ||
      day.demandModelSnapshot.name ||
      'Model bez nazwy',
    version:
      day.demandModelVersionSnapshot ||
      day.demandModelSnapshot.version ||
      null
  }
}

export const buildSchedulePeriodCoverageProblems = coverage => {
  const definitions = [
    {
      key: 'missing-period',
      dates: coverage?.missingPeriodDates,
      title: 'Brak okresu dyspozycji dla dni:',
      description:
        'Utwórz okres dyspozycji obejmujący wskazane daty, wybierz model i otwórz okres.'
    },
    {
      key: 'unopened-period',
      dates: coverage?.unopenedPeriodDates,
      title: 'Okres dyspozycji nie został jeszcze otwarty dla dni:',
      description:
        'Wybierz model zapotrzebowania i otwórz okres, aby utrwalić zapotrzebowanie dni.'
    },
    {
      key: 'open-period',
      dates: coverage?.openPeriodDates,
      title: 'Pracownicy nadal mogą zmieniać dyspozycje dla dni:',
      description:
        'Zamknij lub wstrzymaj okres przed utworzeniem grafiku.'
    },
    {
      key: 'missing-period-snapshot',
      dates: coverage?.missingSnapshotDates,
      title: 'Brak kompletnego snapshotu zapotrzebowania dla dni:',
      description:
        'Usuń niekompletny okres i otwórz nowy okres z wybranym modelem zapotrzebowania.'
    },
    {
      key: 'inconsistent-period-snapshot',
      dates: coverage?.inconsistentSnapshotDates,
      title: 'Snapshot dnia nie odpowiada okresowi dla dni:',
      description:
        'Usuń niespójny okres i utwórz go ponownie. Grafik nie korzysta z żywego szablonu.'
    }
  ]

  const sections = definitions
    .filter(definition => Array.isArray(definition.dates) && definition.dates.length)
    .map(definition => ({
      key: definition.key,
      title: definition.title,
      description: definition.description,
      action: 'availability-periods',
      actionLabel: 'Przejdź do okresów dyspozycji',
      items: definition.dates.map(formatPolishDateKey)
    }))

  return {
    hasProblems: sections.length > 0,
    sections
  }
}
