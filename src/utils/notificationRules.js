export const NOTIFICATION_TYPES = Object.freeze({
  SCHEDULE_PUBLISHED: 'schedule_published',
  AVAILABILITY_PERIOD_OPENED: 'availability_period_opened'
})

export const NOTIFICATION_TARGETS = Object.freeze({
  PUBLISHED_SCHEDULE: 'published_schedule',
  AVAILABILITY_PERIOD: 'availability_period'
})

const safeId = value => String(value || '').trim()

export const buildLegacySchedulePublishedEventId = scheduleId => {
  const id = safeId(scheduleId)
  if (!id) throw new Error('Brak identyfikatora opublikowanego grafiku.')
  return `schedule_published__${id}`
}

export const buildSchedulePublishedEventId = (
  scheduleId,
  publicationSequence
) => {
  const id = safeId(scheduleId)
  const sequence = Number(publicationSequence)
  if (!id || !Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Brak tożsamości publikacji grafiku.')
  }
  return `schedule_published__${id}__${sequence}`
}

export const getNextSchedulePublicationNotification = ({
  scheduleId,
  previousSequence = 0,
  wasPreviouslyPublished = false
} = {}) => {
  const normalizedPreviousSequence = Number(previousSequence) || 0
  if (
    !Number.isInteger(normalizedPreviousSequence) ||
    normalizedPreviousSequence < 0
  ) {
    throw new Error('Numer publikacji grafiku jest nieprawidłowy.')
  }
  const publicationSequence = normalizedPreviousSequence + 1
  return {
    publicationSequence,
    eventId: buildSchedulePublishedEventId(
      scheduleId,
      publicationSequence
    ),
    isRepublish:
      normalizedPreviousSequence > 0 || wasPreviouslyPublished === true
  }
}

export const buildAvailabilityPeriodOpenedEventId = (
  periodId,
  openSequence
) => {
  const id = safeId(periodId)
  const sequence = Number(openSequence)
  if (!id || !Number.isInteger(sequence) || sequence < 1) {
    throw new Error('Brak danych otwarcia okresu dyspozycji.')
  }
  return `availability_period_opened__${id}__${sequence}`
}

export const buildSchedulePublishedEvent = ({
  restaurantId,
  scheduleId,
  publicationSequence,
  isRepublish = false,
  createdAt,
  createdByAuthUid = null
} = {}) => ({
  id: buildSchedulePublishedEventId(scheduleId, publicationSequence),
  restaurantId: safeId(restaurantId),
  type: NOTIFICATION_TYPES.SCHEDULE_PUBLISHED,
  sourceId: safeId(scheduleId),
  sourceRevision: Number(publicationSequence),
  title: isRepublish
    ? 'Ponownie opublikowano grafik'
    : 'Opublikowano grafik',
  body: 'Sprawdź swój opublikowany grafik.',
  target: {
    name: NOTIFICATION_TARGETS.PUBLISHED_SCHEDULE,
    scheduleId: safeId(scheduleId)
  },
  status: 'pending',
  createdAt,
  createdByAuthUid: safeId(createdByAuthUid) || null
})

export const buildAvailabilityPeriodOpenedEvent = ({
  restaurantId,
  periodId,
  openSequence,
  dateFrom,
  dateTo,
  createdAt,
  createdByAuthUid = null
} = {}) => ({
  id: buildAvailabilityPeriodOpenedEventId(periodId, openSequence),
  restaurantId: safeId(restaurantId),
  type: NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED,
  sourceId: safeId(periodId),
  sourceRevision: Number(openSequence),
  title: 'Otwarto okres dyspozycji',
  body: '',
  dateRange: {
    dateFrom: safeId(dateFrom),
    dateTo: safeId(dateTo)
  },
  target: {
    name: NOTIFICATION_TARGETS.AVAILABILITY_PERIOD,
    periodId: safeId(periodId)
  },
  status: 'pending',
  createdAt,
  createdByAuthUid: safeId(createdByAuthUid) || null
})

export const resolveNotificationTarget = target => {
  if (target?.name === NOTIFICATION_TARGETS.PUBLISHED_SCHEDULE) {
    const scheduleId = safeId(target.scheduleId)
    if (!scheduleId) return null
    return {
      name: 'GrafikKalendarzZmian',
      path: '/grafik/kalendarz',
      query: { scheduleId, fromNotification: '1' }
    }
  }

  if (target?.name === NOTIFICATION_TARGETS.AVAILABILITY_PERIOD) {
    const periodId = safeId(target.periodId)
    if (!periodId) return null
    return {
      name: 'GrafikKalendarzDyspozycji',
      path: '/grafik/dyspozycyjnosc/kalendarz',
      query: { periodId, fromNotification: '1' }
    }
  }

  return null
}

export const isAllowedNotificationPath = path => (
  path === '/grafik/kalendarz' ||
  path === '/grafik/dyspozycyjnosc/kalendarz'
)
