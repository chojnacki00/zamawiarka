import {
  getShiftRequirementId,
  isSplitShiftSegment
} from './scheduleAssignments.js'

const MINUTES_PER_DAY = 24 * 60

const parseTimeMinutes = value => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return (hour * 60) + minute
}

const compareText = (first, second) => String(first || '').localeCompare(
  String(second || ''),
  'pl'
)

const getSplitGroupKey = shift => (
  isSplitShiftSegment(shift)
    ? `split:${getShiftRequirementId(shift)}`
    : `shift:${String(shift?.id || '')}`
)

const getSplitStartMinutes = shift => (
  parseTimeMinutes(shift?.requirementFrom) ?? parseTimeMinutes(shift?.from)
)

const getRelativeStartMinutes = (shift, groupStart) => {
  const start = parseTimeMinutes(shift?.from)
  if (start === null || groupStart === null) return null
  return start < groupStart ? start + MINUTES_PER_DAY - groupStart : start - groupStart
}

const compareSplitParts = (first, second, groupStart) => {
  const firstStart = getRelativeStartMinutes(first.shift, groupStart)
  const secondStart = getRelativeStartMinutes(second.shift, groupStart)

  if (firstStart !== null && secondStart !== null && firstStart !== secondStart) {
    return firstStart - secondStart
  }

  const segmentOrder = Number(first.shift?.segmentIndex) - Number(second.shift?.segmentIndex)
  if (Number.isFinite(segmentOrder) && segmentOrder !== 0) return segmentOrder

  return compareText(first.shift?.id, second.shift?.id)
}

export const sortEmployeeVacancyOptions = (
  options = [],
  compareCandidates = () => 0
) => {
  const ranked = (Array.isArray(options) ? options : [])
    .map((item, sourceIndex) => ({ item, sourceIndex }))
    .sort((first, second) => (
      compareCandidates(first.item?.candidate, second.item?.candidate) ||
      compareText(first.item?.shift?.from, second.item?.shift?.from) ||
      compareText(first.item?.shift?.id, second.item?.shift?.id) ||
      first.sourceIndex - second.sourceIndex
    ))

  const groups = new Map()
  ranked.forEach((rankedItem, rankIndex) => {
    const key = getSplitGroupKey(rankedItem.item?.shift)
    const group = groups.get(key) || {
      key,
      rankIndex,
      items: []
    }
    group.items.push(rankedItem)
    groups.set(key, group)
  })

  return [...groups.values()]
    .sort((first, second) => (
      first.rankIndex - second.rankIndex || compareText(first.key, second.key)
    ))
    .flatMap(group => {
      if (!group.key.startsWith('split:')) {
        return group.items.map(entry => entry.item)
      }

      const groupStart = getSplitStartMinutes(group.items[0]?.item?.shift)
      return [...group.items]
        .sort((first, second) => (
          compareSplitParts(first.item, second.item, groupStart) ||
          first.sourceIndex - second.sourceIndex
        ))
        .map(entry => entry.item)
    })
}
