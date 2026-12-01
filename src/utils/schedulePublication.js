import {
  getDateKeysInRange,
  isValidDateKey,
  isValidDateRange
} from './scheduleCreationValidation.js'
import { FIRESTORE_ATOMIC_WRITE_LIMIT } from './scheduleStructure.js'
import { normalizeSchedulePositionColor } from './schedulePositionColors.js'
import {
  assertClosedScheduleDaysHaveNoShifts
} from './scheduleClosedDays.js'

export const PUBLICATION_STATUSES = Object.freeze({
  UNPUBLISHED: 'unpublished',
  PARTIALLY_PUBLISHED: 'partially_published',
  PUBLISHED: 'published'
})

const DEFAULT_PUBLICATION_ERROR_MESSAGE =
  'Nie udało się opublikować grafiku. Odśwież widok i spróbuj ponownie.'

const PUBLICATION_PERMISSION_ERROR_MESSAGE =
  'Nie można opublikować grafiku. Twoja sesja nie ma uprawnień do wykonania tej operacji. Skontaktuj się z administratorem.'

export const getSchedulePublicationErrorMessage = error => {
  const errorCode = String(error?.code || '').trim()

  return (
    errorCode === 'permission-denied' ||
    errorCode.endsWith('/permission-denied')
  )
    ? PUBLICATION_PERMISSION_ERROR_MESSAGE
    : DEFAULT_PUBLICATION_ERROR_MESSAGE
}

const cloneValue = value => {
  if (Array.isArray(value)) {
    return Array.from(value, child => (
      child === undefined ? null : cloneValue(child)
    ))
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, child]) => child !== undefined)
        .map(([key, child]) => [key, cloneValue(child)])
    )
  }

  return value
}

const getDayDateKey = day => String(
  day?.date || day?.id || ''
).trim()

const getExpectedRevision = (expectedDayRevisions, dateKey) => {
  if (expectedDayRevisions instanceof Map) {
    return expectedDayRevisions.get(dateKey)
  }

  return expectedDayRevisions?.[dateKey]
}

export const canPublishSchedule = ({
  employeePermissions = {},
  isOwner = false,
  isFirebaseEmployee = false
} = {}) => (
  isOwner || (
    isFirebaseEmployee &&
    employeePermissions?.can_manage_schedule === true
  )
)

export const isScheduleDayPublished = day => (
  (Number(day?.publishedRevision) || 0) > 0
)

const normalizeNullableText = value => {
  const normalized = String(value || '').trim()
  return normalized || null
}

const buildComparablePublicShift = shift => {
  const employeeId = normalizeNullableText(shift?.employeeId)

  if (!employeeId) return null

  const comparableShift = {
    id: normalizeNullableText(shift?.id),
    shiftGroupId: normalizeNullableText(shift?.shiftGroupId),
    employeeId,
    employeeNameSnapshot:
      normalizeNullableText(shift?.employeeNameSnapshot),
    positionId: normalizeNullableText(shift?.positionId),
    positionNameSnapshot:
      normalizeNullableText(shift?.positionNameSnapshot),
    from: normalizeNullableText(shift?.from),
    to: normalizeNullableText(shift?.to),
    shiftType: shift?.origin === 'MANUAL_EXTRA'
      ? 'EXTRA'
      : 'REGULAR'
  }

  if (
    comparableShift.positionId &&
    Object.hasOwn(shift || {}, 'positionColorSnapshot')
  ) {
    comparableShift.positionColorSnapshot = normalizeNullableText(
      normalizeSchedulePositionColor(shift.positionColorSnapshot)
    )
  }

  if (String(shift?.requirementId || '').trim()) {
    comparableShift.requirementId = normalizeNullableText(shift.requirementId)
    comparableShift.requirementFrom = normalizeNullableText(shift.requirementFrom)
    comparableShift.requirementTo = normalizeNullableText(shift.requirementTo)
    comparableShift.segmentIndex = Number(shift.segmentIndex)
    comparableShift.segmentCount = Number(shift.segmentCount)
  }

  return comparableShift
}

const getComparablePublicShifts = shifts => (
  (Array.isArray(shifts) ? shifts : [])
    .map(buildComparablePublicShift)
    .filter(Boolean)
    .sort((first, second) => (
      String(first.id || '').localeCompare(String(second.id || ''))
    ))
)

export const hasUnpublishedPublicChangesForDay = ({
  day,
  workingShifts = day?.workingShifts
} = {}) => (
  isScheduleDayPublished(day) &&
  JSON.stringify(getComparablePublicShifts(workingShifts)) !==
    JSON.stringify(getComparablePublicShifts(day?.publishedShifts))
)

const getDayId = day => String(day?.date || day?.id || '').trim()

const getInitialChangedDayIds = ({ schedule, knownDays }) => {
  if (Array.isArray(schedule?.unpublishedChangedDayIds)) {
    return new Set(
      schedule.unpublishedChangedDayIds.map(String).filter(Boolean)
    )
  }

  return new Set(
    (Array.isArray(knownDays) ? knownDays : [])
      .filter(day => hasUnpublishedPublicChangesForDay({ day }))
      .map(getDayId)
      .filter(Boolean)
  )
}

export const getDefaultPublicationEndDate = schedule => {
  const dateTo = String(schedule?.dateTo || '').trim()

  if (!isValidDateKey(dateTo)) return ''

  try {
    return getPublicationDateKeys({
      schedule,
      publishUntil: dateTo
    }).length > 0
      ? dateTo
      : ''
  } catch {
    return ''
  }
}

export const getWorkingEditPublicationState = ({
  day,
  schedule,
  nextWorkingShifts = day?.workingShifts,
  knownDays = []
} = {}) => {
  const dayId = getDayId(day)
  const dayHasUnpublishedChanges =
    hasUnpublishedPublicChangesForDay({
      day,
      workingShifts: nextWorkingShifts
    })
  const changedDayIds = getInitialChangedDayIds({
    schedule,
    knownDays
  })

  if (dayId) {
    if (dayHasUnpublishedChanges) {
      changedDayIds.add(dayId)
    } else {
      changedDayIds.delete(dayId)
    }
  }

  const unpublishedChangedDayIds = [...changedDayIds].sort()

  return {
    dayHasUnpublishedChanges,
    scheduleHasUnpublishedChanges:
      unpublishedChangedDayIds.length > 0,
    unpublishedChangedDayIds
  }
}

export const getPublicationDateKeys = ({
  schedule,
  publishUntil
} = {}) => {
  const dateFrom = String(schedule?.dateFrom || '').trim()
  const dateTo = String(schedule?.dateTo || '').trim()
  const targetDate = String(publishUntil || '').trim()
  const status = schedule?.publicationStatus

  if (!isValidDateRange(dateFrom, dateTo)) {
    throw new Error('Zakres grafiku jest nieprawidłowy.')
  }

  if (!isValidDateKey(targetDate)) {
    throw new Error('Wybierz prawidłową datę końcową publikacji.')
  }

  if (targetDate < dateFrom || targetDate > dateTo) {
    throw new Error('Data publikacji musi należeć do zakresu grafiku.')
  }

  if (schedule?.lifecycleStatus !== 'ready') {
    throw new Error('Publikować można wyłącznie gotowy grafik.')
  }

  if (status === PUBLICATION_STATUSES.PUBLISHED) {
    throw new Error('Cały grafik jest już opublikowany.')
  }

  let firstDate = dateFrom

  if (status === PUBLICATION_STATUSES.PARTIALLY_PUBLISHED) {
    const publishedUntil = String(schedule?.publishedUntil || '').trim()

    if (
      !isValidDateKey(publishedUntil) ||
      publishedUntil < dateFrom ||
      publishedUntil >= dateTo
    ) {
      throw new Error('Zapisany zakres publikacji jest niespójny.')
    }

    if (targetDate <= publishedUntil) {
      throw new Error(
        'Rozszerzenie publikacji musi kończyć się po obecnie opublikowanej dacie.'
      )
    }

    const remainingDates = getDateKeysInRange(
      publishedUntil,
      dateTo
    )
    firstDate = remainingDates[1]
  } else if (status !== PUBLICATION_STATUSES.UNPUBLISHED) {
    throw new Error('Status publikacji grafiku jest nieprawidłowy.')
  }

  const dateKeys = getDateKeysInRange(firstDate, targetDate)

  if (!dateKeys.length) {
    throw new Error('Zakres publikacji jest pusty.')
  }

  return dateKeys
}

export const assertAtomicPublicationSize = daysCount => {
  const normalizedDaysCount = Number(daysCount)

  if (
    !Number.isInteger(normalizedDaysCount) ||
    normalizedDaysCount < 1
  ) {
    throw new Error('Publikacja musi obejmować co najmniej jeden dzień.')
  }

  // Dwa zapisy na dzień, nagłówek roboczy, publiczny nagłówek oraz
  // jedno atomowe zdarzenie powiadomienia tej konkretnej publikacji.
  const writesCount = (normalizedDaysCount * 2) + 3

  if (writesCount > FIRESTORE_ATOMIC_WRITE_LIMIT) {
    throw new Error(
      'Zakres publikacji jest zbyt długi, aby zapisać go atomowo.'
    )
  }

  return writesCount
}

export const prepareSchedulePublication = ({
  schedule,
  publishUntil,
  days,
  expectedPublicationStatus,
  expectedPublishedUntil,
  expectedPublishedRevision,
  expectedDayRevisions
} = {}) => {
  assertClosedScheduleDaysHaveNoShifts(days)
  const dateKeys = getPublicationDateKeys({ schedule, publishUntil })
  assertAtomicPublicationSize(dateKeys.length)

  if (
    expectedPublicationStatus !== undefined &&
    schedule?.publicationStatus !== expectedPublicationStatus
  ) {
    throw new Error(
      'Zakres publikacji zmienił się na innym urządzeniu. Odśwież grafik.'
    )
  }

  if (
    expectedPublishedUntil !== undefined &&
    (schedule?.publishedUntil || null) !== expectedPublishedUntil
  ) {
    throw new Error(
      'Zakres publikacji zmienił się na innym urządzeniu. Odśwież grafik.'
    )
  }

  if (
    expectedPublishedRevision !== undefined &&
    (Number(schedule?.publishedRevision) || 0) !==
      Number(expectedPublishedRevision)
  ) {
    throw new Error(
      'Grafik został opublikowany na innym urządzeniu. Odśwież widok.'
    )
  }

  const daysByDate = new Map(
    (Array.isArray(days) ? days : []).map(day => [
      getDayDateKey(day),
      day
    ])
  )
  const publishedDays = dateKeys.map(dateKey => {
    const day = daysByDate.get(dateKey)

    if (!day) {
      throw new Error(
        `Brakuje dnia ${dateKey}. Publikacja została anulowana.`
      )
    }

    if (day.scheduleId !== schedule?.id) {
      throw new Error(
        `Dzień ${dateKey} nie należy do tego grafiku.`
      )
    }

    if (getDayDateKey(day) !== dateKey) {
      throw new Error(`Dzień ${dateKey} ma nieprawidłową datę.`)
    }

    if (isScheduleDayPublished(day)) {
      throw new Error(
        `Dzień ${dateKey} został już opublikowany.`
      )
    }

    const workingRevision = Number(day.workingRevision)

    if (!Number.isInteger(workingRevision) || workingRevision < 1) {
      throw new Error(
        `Dzień ${dateKey} ma nieprawidłową rewizję roboczą.`
      )
    }

    const expectedWorkingRevision = getExpectedRevision(
      expectedDayRevisions,
      dateKey
    )

    if (
      expectedDayRevisions !== undefined &&
      Number(day.workingRevision) !== Number(expectedWorkingRevision)
    ) {
      throw new Error(
        `Dzień ${dateKey} zmienił się na innym urządzeniu. Odśwież grafik.`
      )
    }

    return {
      ...day,
      publishedShifts: cloneValue(
        Array.isArray(day.workingShifts) ? day.workingShifts : []
      ),
      publishedRevision: workingRevision,
      hasUnpublishedChanges: false
    }
  })
  const allPublishedDates = getDateKeysInRange(
    schedule.dateFrom,
    publishUntil
  )
  const publicationStatus = publishUntil === schedule.dateTo
    ? PUBLICATION_STATUSES.PUBLISHED
    : PUBLICATION_STATUSES.PARTIALLY_PUBLISHED

  return {
    dateKeys,
    days: publishedDays,
    header: {
      lifecycleStatus: 'ready',
      publicationStatus,
      publishedUntil: publishUntil,
      publishedDaysCount: allPublishedDates.length,
      publishedRevision:
        (Number(schedule.publishedRevision) || 0) + 1,
      hasUnpublishedChanges:
        schedule.hasUnpublishedChanges === true,
      ...(Array.isArray(schedule.unpublishedChangedDayIds)
        ? {
            unpublishedChangedDayIds: [
              ...schedule.unpublishedChangedDayIds
            ]
          }
        : {})
    }
  }
}

export const prepareSchedulePublicationChanges = ({
  schedule,
  days,
  expectedPublicationStatus,
  expectedPublishedUntil,
  expectedPublishedRevision,
  expectedDayRevisions
} = {}) => {
  assertClosedScheduleDaysHaveNoShifts(days)
  if (![
    PUBLICATION_STATUSES.PARTIALLY_PUBLISHED,
    PUBLICATION_STATUSES.PUBLISHED
  ].includes(schedule?.publicationStatus)) {
    throw new Error('Grafik nie ma aktywnej publikacji do zaktualizowania.')
  }

  if (
    expectedPublicationStatus !== undefined &&
    schedule.publicationStatus !== expectedPublicationStatus
  ) {
    throw new Error(
      'Status publikacji zmieniĹ‚ siÄ™ na innym urzÄ…dzeniu. OdĹ›wieĹĽ widok.'
    )
  }

  const publishedUntil = String(schedule?.publishedUntil || '').trim()

  if (
    !isValidDateKey(publishedUntil) ||
    publishedUntil < schedule?.dateFrom ||
    publishedUntil > schedule?.dateTo
  ) {
    throw new Error('Zapisany zakres publikacji jest niespĂłjny.')
  }

  if (
    expectedPublishedUntil !== undefined &&
    publishedUntil !== expectedPublishedUntil
  ) {
    throw new Error(
      'Zakres publikacji zmieniĹ‚ siÄ™ na innym urzÄ…dzeniu. OdĹ›wieĹĽ widok.'
    )
  }

  if (
    expectedPublishedRevision !== undefined &&
    (Number(schedule?.publishedRevision) || 0) !==
      Number(expectedPublishedRevision)
  ) {
    throw new Error(
      'Grafik zostaĹ‚ opublikowany na innym urzÄ…dzeniu. OdĹ›wieĹĽ widok.'
    )
  }

  const publishedDateKeys = new Set(getDateKeysInRange(
    schedule.dateFrom,
    publishedUntil
  ))
  const sourceDays = (Array.isArray(days) ? days : []).filter(day => (
    publishedDateKeys.has(getDayDateKey(day))
  ))

  if (sourceDays.length !== publishedDateKeys.size) {
    throw new Error(
      'Brakuje dni opublikowanego zakresu. Aktualizacja zostaĹ‚a anulowana.'
    )
  }

  const changedDays = sourceDays.filter(day => (
    hasUnpublishedPublicChangesForDay({ day })
  ))

  if (!changedDays.length) {
    throw new Error('Grafik nie zawiera zmian wymagajÄ…cych publikacji.')
  }

  assertAtomicPublicationSize(changedDays.length)

  const publishedDays = changedDays.map(day => {
    const dateKey = getDayDateKey(day)
    const expectedWorkingRevision = getExpectedRevision(
      expectedDayRevisions,
      dateKey
    )

    if (
      expectedDayRevisions !== undefined &&
      Number(day.workingRevision) !== Number(expectedWorkingRevision)
    ) {
      throw new Error(
        `DzieĹ„ ${dateKey} zmieniĹ‚ siÄ™ na innym urzÄ…dzeniu. OdĹ›wieĹĽ grafik.`
      )
    }

    return {
      ...day,
      publishedShifts: cloneValue(
        Array.isArray(day.workingShifts) ? day.workingShifts : []
      ),
      publishedRevision: Number(day.workingRevision),
      hasUnpublishedChanges: false
    }
  })

  return {
    dateKeys: publishedDays.map(getDayDateKey),
    previousDays: changedDays,
    days: publishedDays,
    header: {
      publicationStatus: schedule.publicationStatus,
      publishedUntil,
      publishedDaysCount:
        Number(schedule.publishedDaysCount) || publishedDateKeys.size,
      publishedRevision:
        (Number(schedule.publishedRevision) || 0) + 1,
      hasUnpublishedChanges: false,
      unpublishedChangedDayIds: []
    }
  }
}
