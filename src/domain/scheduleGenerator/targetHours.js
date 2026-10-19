const nonNegativeNumber = value => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0
}

const hasTargetValue = value => (
  value !== null && value !== undefined && value !== '' &&
  Number.isFinite(Number(value)) && Number(value) >= 0
)

export const evaluateTargetHours = ({
  assignedHours,
  targetHours,
  targetTolerance
}) => {
  if (!hasTargetValue(targetHours)) return null

  const target = Number(targetHours)
  const toleranceApplies = targetTolerance?.applies === true
  const minusHours = toleranceApplies
    ? nonNegativeNumber(targetTolerance?.minusHours)
    : 0
  const plusHours = toleranceApplies
    ? nonNegativeNumber(targetTolerance?.plusHours)
    : 0
  const lowerBound = Math.max(0, target - minusHours)
  const upperBound = target + plusHours
  const hours = nonNegativeNumber(assignedHours)
  const deviationHours = hours < lowerBound
    ? lowerBound - hours
    : hours > upperBound
      ? hours - upperBound
      : 0

  return {
    targetHours: target,
    lowerBound,
    upperBound,
    assignedHours: hours,
    deviationHours,
    withinTolerance: deviationHours === 0,
    // Cel 0 nie ma mianownika dla względnej oceny. Zachowujemy istniejący
    // kontrakt: nie uczestniczy w równoważeniu, ale jego górna granica
    // nadal może być egzekwowana przez regułę hard/suggestion.
    relativeSquaredDeviation: target > 0
      ? (deviationHours / target) ** 2
      : 0
  }
}
