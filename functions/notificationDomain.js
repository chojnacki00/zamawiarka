'use strict'

const NOTIFICATION_TYPES = Object.freeze({
  SCHEDULE_PUBLISHED: 'schedule_published',
  AVAILABILITY_PERIOD_OPENED: 'availability_period_opened'
})

const isCurrentEmployee = employee => Boolean(
  employee &&
  employee.aktywny !== false &&
  employee.archived !== true &&
  employee.deleted !== true
)

const selectRecipientMembers = ({
  eventType,
  members = [],
  employeesById = new Map(),
  scheduleEmployeeIds = []
} = {}) => {
  const scheduleIds = new Set(scheduleEmployeeIds)
  return members.filter(member => {
    if (
      member?.role === 'owner' &&
      member?.status === 'active' &&
      member?.authUid
    ) return true
    if (
      member?.role !== 'employee' ||
      member?.status !== 'active' ||
      !member?.authUid ||
      !member?.employeeId ||
      !isCurrentEmployee(employeesById.get(member.employeeId))
    ) return false
    if (eventType === NOTIFICATION_TYPES.SCHEDULE_PUBLISHED) {
      return scheduleIds.has(member.employeeId)
    }
    return eventType === NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED
  })
}

const notificationPreferenceKeyForType = type => ({
  [NOTIFICATION_TYPES.SCHEDULE_PUBLISHED]: 'schedulePublished',
  [NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED]: 'availabilityPeriodOpened'
}[type] || null)

const subscriptionAcceptsEvent = (subscription, eventType) => {
  const key = notificationPreferenceKeyForType(eventType)
  return Boolean(key && subscription?.preferences?.[key] !== false)
}

const buildTargetUrl = target => {
  if (target?.name === 'published_schedule' && target.scheduleId) {
    return `/grafik/kalendarz?scheduleId=${encodeURIComponent(target.scheduleId)}`
  }
  if (target?.name === 'availability_period' && target.periodId) {
    return `/grafik/dyspozycyjnosc/kalendarz?periodId=${encodeURIComponent(target.periodId)}`
  }
  return '/'
}

const parseDateKey = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null
  return { year, month, day }
}

const twoDigits = value => String(value).padStart(2, '0')

const formatAvailabilityDateRange = dateRange => {
  const from = parseDateKey(dateRange?.dateFrom)
  const to = parseDateKey(dateRange?.dateTo)
  if (!from || !to) return ''
  const fromYear = twoDigits(from.year % 100)
  const toYear = twoDigits(to.year % 100)
  const fromMonth = twoDigits(from.month)
  const toMonth = twoDigits(to.month)
  if (from.year === to.year && from.month === to.month) {
    return `${from.day}–${to.day}.${toMonth}.${toYear}`
  }
  if (from.year === to.year) {
    return `${from.day}.${fromMonth}–${to.day}.${toMonth}.${toYear}`
  }
  return `${from.day}.${fromMonth}.${fromYear}–${to.day}.${toMonth}.${toYear}`
}

const buildNotificationContent = notificationEvent => {
  if (notificationEvent?.type === NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED) {
    const range = formatAvailabilityDateRange(notificationEvent.dateRange)
    return {
      title: range
        ? `Otwarto okres dyspozycji ${range}`
        : 'Otwarto okres dyspozycji',
      body: ''
    }
  }
  return {
    title: String(notificationEvent?.title || 'GastroManager'),
    body: String(notificationEvent?.body || '')
  }
}

const isInvalidPushSubscriptionError = error => (
  error?.statusCode === 404 || error?.statusCode === 410
)

const shouldRetryPushDelivery = ({ error, attempt, maxAttempts }) => (
  !isInvalidPushSubscriptionError(error) &&
  Number.isInteger(attempt) &&
  Number.isInteger(maxAttempts) &&
  attempt < maxAttempts
)

const shouldSkipDelivery = delivery => delivery?.status === 'sent'

const timestampMillis = value => {
  if (typeof value?.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (Number.isFinite(value?.seconds)) {
    return (value.seconds * 1000) + Math.floor((value.nanoseconds || 0) / 1e6)
  }
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

const historyEventWasCleared = ({ eventCreatedAt, clearedAt } = {}) => {
  const clearedAtMillis = timestampMillis(clearedAt)
  if (clearedAtMillis == null) return false
  const eventCreatedAtMillis = timestampMillis(eventCreatedAt)
  if (eventCreatedAtMillis == null) return true
  return eventCreatedAtMillis <= clearedAtMillis
}

module.exports = {
  NOTIFICATION_TYPES,
  buildNotificationContent,
  buildTargetUrl,
  formatAvailabilityDateRange,
  isCurrentEmployee,
  isInvalidPushSubscriptionError,
  historyEventWasCleared,
  shouldRetryPushDelivery,
  selectRecipientMembers,
  subscriptionAcceptsEvent,
  shouldSkipDelivery
}
