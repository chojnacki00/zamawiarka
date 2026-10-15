import {
  formatLocalDateKey,
  isPeriodEffectivelyOpen
} from './scheduleCreationValidation.js'

const compareDescending = (first, second) => (
  String(second || '').localeCompare(String(first || ''))
)

export const sortAvailabilityPeriodsForList = (
  periods,
  {
    nowMs = Date.now(),
    todayDateKey = formatLocalDateKey(new Date(nowMs))
  } = {}
) => (
  [...(Array.isArray(periods) ? periods : [])].sort((first, second) => {
    const firstIsOpen = isPeriodEffectivelyOpen(first, {
      nowMs,
      todayDateKey
    })
    const secondIsOpen = isPeriodEffectivelyOpen(second, {
      nowMs,
      todayDateKey
    })

    if (firstIsOpen !== secondIsOpen) {
      return firstIsOpen ? -1 : 1
    }

    return (
      compareDescending(first?.dateFrom, second?.dateFrom) ||
      compareDescending(first?.dateTo, second?.dateTo) ||
      String(first?.id || '').localeCompare(String(second?.id || ''))
    )
  })
)
