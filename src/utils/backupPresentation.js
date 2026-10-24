const normalizeCount = value => {
  const count = Number(value)
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0
}

export const formatBackupRecordCount = value => {
  const count = normalizeCount(value)
  const absolute = Math.abs(count)
  const lastTwoDigits = absolute % 100
  const lastDigit = absolute % 10
  const noun = count === 1
    ? 'rekord'
    : lastDigit >= 2 && lastDigit <= 4 &&
      !(lastTwoDigits >= 12 && lastTwoDigits <= 14)
        ? 'rekordy'
        : 'rekordów'
  return `${count} ${noun}`
}

export const getBackupChangeTotals = modules => (
  (Array.isArray(modules) ? modules : [])
    .filter(module => module?.restorePolicy === 'automatic')
    .reduce((totals, module) => ({
      added: totals.added + (Array.isArray(module.added) ? module.added.length : 0),
      changed: totals.changed + (Array.isArray(module.changed) ? module.changed.length : 0),
      deleted: totals.deleted + (Array.isArray(module.deleted) ? module.deleted.length : 0)
    }), { added: 0, changed: 0, deleted: 0 })
)
