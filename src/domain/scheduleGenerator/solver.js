import { getShiftHours, roundHours } from '../../utils/employmentRules.js'
import {
  ASSIGNMENT_SOURCES,
  canGeneratorModifyShift,
  isAutomaticAssignment
} from '../../utils/scheduleAssignments.js'
import {
  LIMITATION_CODES,
  REASON_CODES,
  SOLVER_ENGINE_VERSION,
  SOLVER_REASON_CODES,
  SOLVER_STATUSES
} from './constants.js'
import {
  evaluateVacancyCandidatesFromNormalizedInput,
  getGeneratorContinuityWarnings,
  getGeneratorEvaluationLimitations
} from './evaluateCandidates.js'
import { normalizeScheduleGeneratorInput } from './normalizeInput.js'
import { getShiftInterval, intervalsOverlap, shiftDateKey } from './time.js'
import { evaluateTargetHours } from './targetHours.js'

const DEFAULT_MAX_NODES = 25000
const DEFAULT_BEAM_WIDTH = 128
const DEFAULT_NODES_PER_VACANCY = 64
const MINIMUM_OPTIMIZATION_NODES = 1024
const MINIMUM_LOCAL_OPTIMIZATION_EVALUATIONS = 512
const LOCAL_OPTIMIZATION_EVALUATIONS_PER_ASSIGNMENT = 32
const MAXIMUM_LOCAL_OPTIMIZATION_EVALUATIONS = 8192
const PROFILE_BALANCE_RULES = new Set([
  'targetHours',
  'maximumDailyHours',
  'maximumWeeklyHours',
  'minimumRest',
  'minimumWeeklyRest',
  'maximumConsecutiveDays',
  'weekendRotation'
])

const clonePlain = value => {
  if (value === undefined) return null
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(clonePlain)
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, nested]) => nested !== undefined)
      .map(([key, nested]) => [key, clonePlain(nested)])
  )
}

const compareText = (first, second) => String(first || '').localeCompare(
  String(second || ''),
  'pl'
)

const shiftKey = ({ date, shiftId }) => `${date}::${shiftId}`

const shiftReference = (day, shift) => ({
  dayId: day.id,
  date: day.date,
  shiftId: shift.id,
  positionId: shift.positionId,
  from: shift.from,
  to: shift.to
})

const compareReferences = (first, second) => (
  compareText(first.date, second.date) ||
  compareText(first.from, second.from) ||
  compareText(first.to, second.to) ||
  compareText(first.positionId, second.positionId) ||
  compareText(first.shiftId, second.shiftId)
)

const clearAutomaticAssignments = input => ({
  ...input,
  days: input.days.map(day => ({
    ...day,
    shifts: day.shifts.map(shift => (
      isAutomaticAssignment(shift)
        ? {
            ...shift,
            employeeId: null,
            employeeNameSnapshot: null,
            assignmentSource: null,
            decision: null,
            warnings: []
          }
        : shift
    ))
  }))
})

const getDecisionReferences = originalInput => originalInput.days
  .flatMap(day => day.shifts
    .filter(canGeneratorModifyShift)
    .map(shift => shiftReference(day, shift)))
  .sort(compareReferences)

const getProtectedAssignments = input => input.days.flatMap(day => (
  day.shifts
    .filter(shift => (
      Boolean(shift.employeeId) && !isAutomaticAssignment(shift)
    ))
    .map(shift => ({
      dayId: day.id,
      date: day.date,
      shiftId: shift.id,
      employeeId: shift.employeeId,
      employeeNameSnapshot: shift.employeeNameSnapshot || '',
      assignmentSource: shift.assignmentSource,
      origin: shift.origin || null
    }))
)).sort((first, second) => (
  compareText(first.date, second.date) ||
  compareText(first.shiftId, second.shiftId)
))

const materializeDays = (baseInput, assignments) => {
  const byShift = new Map(assignments.map(item => [shiftKey(item), item]))
  return baseInput.days.map(day => ({
    ...day,
    shifts: day.shifts.map(shift => {
      const assignment = byShift.get(shiftKey({
        date: day.date,
        shiftId: shift.id
      }))
      if (!assignment) return shift
      return {
        ...shift,
        employeeId: assignment.employeeId,
        employeeNameSnapshot: assignment.employeeNameSnapshot,
        assignmentSource: ASSIGNMENT_SOURCES.AUTO,
        decision: {
          competency: assignment.competencyStars,
          generatedBy: SOLVER_ENGINE_VERSION
        },
        warnings: assignment.warnings.map(item => item.code)
      }
    })
  }))
}

const inputForState = (baseInput, state) => ({
  ...baseInput,
  days: materializeDays(baseInput, state.assignments)
})

const getWarningMetrics = warnings => (warnings || []).reduce(
  (result, warning) => {
    if (warning.rule === 'breaks') return result
    if (warning.code === REASON_CODES.LOW_COMPETENCY_RESERVE) return result
    const penalty = Number(warning.penalty || 1)
    if (PROFILE_BALANCE_RULES.has(warning.rule)) {
      result.profilePenalty += penalty
    } else {
      result.preferencePenalty += penalty
    }
    return result
  },
  { preferencePenalty: 0, profilePenalty: 0 }
)

const getEmployeeCompetency = (employee, positionId) => Number(
  employee.positionAssignments.find(item => (
    item.positionId === positionId
  ))?.competencyStars || 0
)

const usesCompetencyPreference = input => (
  input.generatorSettings.competenceStars.enabled === true
)

const getOpportunityCost = ({
  candidate,
  vacancy,
  remainingVacancies,
  initialEligibleByVacancy,
  employeesById,
  preferCompetencies
}) => {
  const employee = employeesById.get(candidate.employeeId)
  if (!employee) return 0
  const currentInterval = getShiftInterval(vacancy)

  return roundHours(remainingVacancies.reduce((sum, other) => {
    if (other.shiftId === vacancy.shiftId && other.date === vacancy.date) {
      return sum
    }
    if (!intervalsOverlap(currentInterval, getShiftInterval(other))) return sum
    const stars = getEmployeeCompetency(employee, other.positionId)
    if (stars < 1) return sum
    const alternatives = (initialEligibleByVacancy.get(shiftKey(other)) || [])
      .filter(employeeId => employeeId !== candidate.employeeId).length
    const qualificationWeight = preferCompetencies ? stars : 1
    return sum + qualificationWeight / Math.max(1, alternatives)
  }, 0))
}

const getCoverageBounds = input => ({
  dateFrom: input.history.isContinuous && input.history.dateFrom
    ? input.history.dateFrom
    : input.schedule.dateFrom,
  dateTo: input.schedule.dateTo
})

const isBoundaryCovered = (input, dateFrom, dateTo) => {
  const coverage = getCoverageBounds(input)
  return Boolean(
    coverage.dateFrom && coverage.dateTo &&
    dateFrom >= coverage.dateFrom && dateTo <= coverage.dateTo
  )
}

const getCalendarMonthBoundary = date => {
  const [year, month] = String(date).split('-').map(Number)
  if (!year || !month) return null
  const nextMonth = month === 12
    ? `${year + 1}-01-01`
    : `${year}-${String(month + 1).padStart(2, '0')}-01`
  return {
    dateFrom: `${year}-${String(month).padStart(2, '0')}-01`,
    dateTo: shiftDateKey(nextMonth, -1)
  }
}

const getWeekBoundary = date => {
  const parsed = new Date(`${date}T00:00:00.000Z`)
  if (Number.isNaN(parsed.getTime())) return null
  const weekday = parsed.getUTCDay() || 7
  const dateFrom = shiftDateKey(date, 1 - weekday)
  return { dateFrom, dateTo: shiftDateKey(dateFrom, 6) }
}

const uniqueBoundaries = boundaries => [...new Map(
  boundaries.filter(Boolean).map(item => [
    `${item.dateFrom}::${item.dateTo}`,
    item
  ])
).values()].sort((first, second) => compareText(
  first.dateFrom,
  second.dateFrom
))

const getTargetBoundaries = (input, employee) => {
  const target = employee.effectiveEmploymentRules?.targetHours
  if (!target?.applies) return []
  if (target.unit === 'week') {
    return uniqueBoundaries(input.days.map(day => getWeekBoundary(day.date)))
  }
  if (target.unit === 'month') {
    return uniqueBoundaries(input.days.map(day => (
      getCalendarMonthBoundary(day.date)
    )))
  }
  if (target.unit === 'settlementPeriod') {
    const descriptor = input.settlementPeriods.find(item => (
      item.employeeId === employee.id
    ))
    return uniqueBoundaries((descriptor?.periods || []).map(item => ({
      dateFrom: item.periodDateFrom,
      dateTo: item.periodDateTo
    })))
  }
  return []
}

const getAllAssignedShifts = input => [
  ...input.history.days,
  ...input.days
].flatMap(day => day.shifts
  .filter(shift => Boolean(shift.employeeId))
  .map(shift => ({ ...shift, date: day.date })))

const buildEmployeeSummaries = input => {
  const shifts = getAllAssignedShifts(input)
  return [...input.employees]
    .sort((first, second) => compareText(first.id, second.id))
    .map(employee => {
      const employeeShifts = shifts.filter(item => (
        item.employeeId === employee.id
      ))
      const target = employee.effectiveEmploymentRules?.targetHours
      const targetDefinition = evaluateTargetHours({
        assignedHours: 0,
        targetHours: target?.amount,
        targetTolerance: employee.effectiveEmploymentRules?.targetTolerance
      })
      const targetBoundaries = getTargetBoundaries(input, employee)
      const completeTargetBoundaries = targetBoundaries.filter(item => (
        isBoundaryCovered(input, item.dateFrom, item.dateTo)
      ))
      const targetPeriods = completeTargetBoundaries.map(boundary => {
        const assignedHours = roundHours(employeeShifts
          .filter(item => (
            item.date >= boundary.dateFrom && item.date <= boundary.dateTo
          ))
          .reduce((sum, item) => sum + getShiftHours(item), 0))
        const targetAssessment = evaluateTargetHours({
          assignedHours,
          targetHours: target?.amount,
          targetTolerance: employee.effectiveEmploymentRules?.targetTolerance
        })
        return {
          ...boundary,
          assignedHours,
          targetHours: targetAssessment?.targetHours ?? null,
          targetLowerBound: targetAssessment?.lowerBound ?? null,
          targetUpperBound: targetAssessment?.upperBound ?? null,
          deviationHours: targetAssessment
            ? roundHours(targetAssessment.deviationHours)
            : null,
          relativeSquaredDeviation:
            targetAssessment?.relativeSquaredDeviation ?? 0
        }
      })
      const settlement = input.settlementPeriods.find(item => (
        item.employeeId === employee.id
      ))
      const settlementPeriodHours = (settlement?.periods || []).map(period => ({
        ...period,
        assignedHours: roundHours(employeeShifts
          .filter(item => (
            item.date >= period.periodDateFrom &&
            item.date <= period.periodDateTo
          ))
          .reduce((sum, item) => sum + getShiftHours(item), 0))
      }))
      const workedWeekendDates = new Set(employeeShifts
        .filter(item => {
          const weekday = new Date(`${item.date}T00:00:00.000Z`).getUTCDay()
          return weekday === 0 || weekday === 6
        })
        .map(item => item.date))

      return {
        employeeId: employee.id,
        profileId: employee.employmentProfileId || settlement?.profileId || null,
        assignedHours: roundHours(employeeShifts.reduce(
          (sum, item) => sum + getShiftHours(item),
          0
        )),
        targetHours: target?.applies && targetDefinition
          ? { amount: targetDefinition.targetHours, unit: target.unit }
          : null,
        targetMode: input.generatorSettings.useEmploymentProfiles === true
          ? input.generatorSettings.profileRules?.targetHours?.mode || 'off'
          : 'off',
        targetDeviationHours: target?.applies && targetDefinition &&
          targetPeriods.length > 0
          ? roundHours(targetPeriods.reduce(
              (sum, item) => sum + Number(item.deviationHours || 0),
              0
            ))
          : null,
        targetPeriods,
        settlementPeriods: settlementPeriodHours,
        weekends: workedWeekendDates.size
      }
    })
}

const getTargetDeviation = input => {
  if (
    input.generatorSettings.useEmploymentProfiles !== true ||
    input.generatorSettings.profileRules?.targetHours?.mode === 'off'
  ) {
    return 0
  }
  return buildEmployeeSummaries(input).reduce(
    (sum, employee) => sum + employee.targetPeriods.reduce(
      (periodSum, period) => periodSum + Number(
        period.relativeSquaredDeviation || 0
      ),
      0
    ),
    0
  )
}

const getInitialWorkload = input => {
  // Neutralny tie-breaker korzysta wyłącznie z godzin bieżącego grafiku.
  // Nie odczytuje wartości celu ani limitów profilu ustawionych na „off”.
  const hoursByEmployee = Object.fromEntries(
    input.employees.map(employee => [employee.id, 0])
  )
  input.days.forEach(day => {
    day.shifts.forEach(shift => {
      if (!shift.employeeId || !(shift.employeeId in hoursByEmployee)) return
      hoursByEmployee[shift.employeeId] = roundHours(
        hoursByEmployee[shift.employeeId] + getShiftHours(shift)
      )
    })
  })
  return hoursByEmployee
}

const getWorkloadPenalty = hoursByEmployee => roundHours(
  Object.values(hoursByEmployee).reduce(
    (sum, hours) => sum + Number(hours || 0) ** 2,
    0
  )
)

const stateTieKey = state => [
  ...state.assignments.map(item => (
    `${item.date}:${item.shiftId}:${item.employeeId}`
  )),
  ...state.unfilled.map(item => `${item.date}:${item.shiftId}:~`)
].sort().join('|')

const compareStates = (first, second) => (
  second.filledCount - first.filledCount ||
  first.preferencePenalty - second.preferencePenalty ||
  first.targetDeviation - second.targetDeviation ||
  first.reserveAssignments - second.reserveAssignments ||
  first.profilePenalty - second.profilePenalty ||
  first.scarcityPenalty - second.scarcityPenalty ||
  second.competencyTotal - first.competencyTotal ||
  first.workloadPenalty - second.workloadPenalty ||
  compareText(stateTieKey(first), stateTieKey(second))
)

// Koszt rzadkich kompetencji prowadzi wyszukiwanie, ale opisuje potencjalne
// przyszłe wakaty, a nie jakość gotowego grafiku. Dla dwóch kompletnych
// propozycji najpierw porównujemy ich faktyczny wynik.
const compareCompletedStates = (first, second) => (
  second.filledCount - first.filledCount ||
  first.preferencePenalty - second.preferencePenalty ||
  first.targetDeviation - second.targetDeviation ||
  first.reserveAssignments - second.reserveAssignments ||
  first.profilePenalty - second.profilePenalty ||
  first.scarcityPenalty - second.scarcityPenalty ||
  second.competencyTotal - first.competencyTotal ||
  first.workloadPenalty - second.workloadPenalty ||
  compareText(stateTieKey(first), stateTieKey(second))
)

const makeUnfilled = ({ reference, evaluation, reasonCode }) => ({
  ...reference,
  reasonCode,
  explanation: reasonCode === SOLVER_REASON_CODES.SEARCH_LIMIT_REACHED
    ? 'Limit wyszukiwania został osiągnięty przed oceną tego wakatu.'
    : evaluation?.candidates.some(item => item.eligible)
      ? 'Wakat pozostał nieobsadzony, ponieważ inny przydział daje lepszy wynik całego grafiku.'
      : 'Żaden pracownik nie spełnia twardych warunków tego wakatu.',
  hardRuleFailures: (evaluation?.candidates || []).flatMap(candidate => (
    candidate.reasons.map(reason => ({
      code: reason.code,
      employeeId: candidate.employeeId,
      message: reason.message
    }))
  ))
})

const getIncompleteTargetLimitations = input => input.employees.flatMap(
  employee => {
    const target = employee.effectiveEmploymentRules?.targetHours
    if (
      input.generatorSettings.useEmploymentProfiles !== true ||
      !target?.applies || input.generatorSettings.profileRules
      ?.targetHours?.mode === 'off') return []
    const boundaries = getTargetBoundaries(input, employee)
    if (boundaries.length > 0 && boundaries.some(item => (
      isBoundaryCovered(input, item.dateFrom, item.dateTo)
    ))) return []
    return [{
      code: LIMITATION_CODES.TARGET_HOURS_DATA_INCOMPLETE,
      employeeId: employee.id,
      profileId: employee.employmentProfileId || null,
      message: 'Brakuje pełnego zakresu danych potrzebnego do oceny celu godzinowego pracownika.',
      details: { targetUnit: target.unit }
    }]
  }
)

const uniqueLimitations = limitations => [...new Map(limitations.map(item => [
  `${item.code}::${item.employeeId || ''}::${item.profileId || ''}`,
  item
])).values()]

const normalizeLimit = (value, fallback, minimum, maximum) => {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.floor(numeric)))
}

const createInitialState = input => {
  const workloadHours = getInitialWorkload(input)
  return {
    assignments: [],
    unfilled: [],
    filledCount: 0,
    reserveAssignments: 0,
    preferencePenalty: 0,
    profilePenalty: 0,
    scarcityPenalty: 0,
    competencyTotal: 0,
    targetDeviation: getTargetDeviation(input),
    workloadHours,
    workloadPenalty: getWorkloadPenalty(workloadHours)
  }
}

const createAssignment = ({ candidate, reference }) => ({
  ...reference,
  employeeId: candidate.employeeId,
  employeeNameSnapshot: candidate.employeeNameSnapshot,
  assignmentSource: ASSIGNMENT_SOURCES.AUTO,
  competencyStars: candidate.competencyStars,
  warnings: clonePlain(candidate.warnings),
  reasons: clonePlain(candidate.warnings),
  score: {
    suggestionPenalty: candidate.suggestionPenalty,
    competencyStars: candidate.competencyStars
  }
})

const buildAssignedState = ({
  baseInput,
  state,
  candidate,
  reference,
  remainingVacancies,
  initialEligibleByVacancy,
  employeesById
}) => {
  const warningMetrics = getWarningMetrics(candidate.warnings)
  const preferCompetencies = usesCompetencyPreference(baseInput)
  const assignment = createAssignment({ candidate, reference })
  const assignments = [...state.assignments, assignment]
  const childInput = inputForState(baseInput, { ...state, assignments })
  const previousHours = Number(state.workloadHours[candidate.employeeId]) || 0
  const assignedHours = roundHours(previousHours + getShiftHours(reference))
  const workloadHours = {
    ...state.workloadHours,
    [candidate.employeeId]: assignedHours
  }

  return {
    ...state,
    assignments,
    filledCount: state.filledCount + 1,
    reserveAssignments: state.reserveAssignments + (
      preferCompetencies && candidate.competencyStars === 1 ? 1 : 0
    ),
    preferencePenalty: state.preferencePenalty +
      warningMetrics.preferencePenalty,
    profilePenalty: state.profilePenalty + warningMetrics.profilePenalty,
    scarcityPenalty: state.scarcityPenalty + getOpportunityCost({
      candidate,
      vacancy: reference,
      remainingVacancies,
      initialEligibleByVacancy,
      employeesById,
      preferCompetencies
    }),
    competencyTotal: state.competencyTotal + (
      preferCompetencies ? candidate.competencyStars : 0
    ),
    targetDeviation: getTargetDeviation(childInput),
    workloadHours,
    workloadPenalty: roundHours(
      state.workloadPenalty - previousHours ** 2 + assignedHours ** 2
    )
  }
}

const buildUnfilledState = ({ state, reference, evaluation }) => ({
  ...state,
  unfilled: [...state.unfilled, makeUnfilled({
    reference,
    evaluation,
    reasonCode: evaluation.candidates.some(candidate => candidate.eligible)
      ? SOLVER_REASON_CODES.GLOBAL_OPTIMUM
      : SOLVER_REASON_CODES.NO_ELIGIBLE_CANDIDATE
  })]
})

const recordEvaluation = (diagnostics, evaluation) => {
  diagnostics.evaluatedCandidates += evaluation.candidates.length
  diagnostics.rejectedCandidates += evaluation.candidates.filter(
    candidate => !candidate.eligible
  ).length
}

const completeStateGreedily = ({
  baseInput,
  initialState,
  references,
  startIndex,
  initialEligibleByVacancy,
  employeesById,
  diagnostics,
  phase
}) => {
  let state = initialState

  for (let index = startIndex; index < references.length; index += 1) {
    const reference = references[index]
    const evaluation = evaluateVacancyCandidatesFromNormalizedInput(
      inputForState(baseInput, state),
      reference
    )
    recordEvaluation(diagnostics, evaluation)
    const eligibleCandidates = evaluation.candidates
      .filter(candidate => candidate.eligible)
      .sort((first, second) => compareText(
        first.employeeId,
        second.employeeId
      ))

    if (eligibleCandidates.length === 0) {
      state = buildUnfilledState({ state, reference, evaluation })
    } else {
      state = eligibleCandidates.map(candidate => buildAssignedState({
        baseInput,
        state,
        candidate,
        reference,
        remainingVacancies: references.slice(index + 1),
        initialEligibleByVacancy,
        employeesById
      })).sort(compareStates)[0]
    }

    diagnostics[phase].evaluatedVacancies += 1
  }

  diagnostics[phase].filledVacancies = state.filledCount
  diagnostics[phase].unfilledVacancies = state.unfilled.length
  return state
}

const buildCompletedStateMetrics = ({
  baseInput,
  assignments,
  unfilled,
  scarcityPenalty
}) => {
  const preferCompetencies = usesCompetencyPreference(baseInput)
  const warningMetrics = assignments.reduce((sum, assignment) => {
    const current = getWarningMetrics(assignment.warnings)
    return {
      preferencePenalty: sum.preferencePenalty + current.preferencePenalty,
      profilePenalty: sum.profilePenalty + current.profilePenalty
    }
  }, { preferencePenalty: 0, profilePenalty: 0 })
  const workloadHours = getInitialWorkload(baseInput)
  assignments.forEach(assignment => {
    workloadHours[assignment.employeeId] = roundHours(
      (Number(workloadHours[assignment.employeeId]) || 0) +
      getShiftHours(assignment)
    )
  })
  const finalInput = inputForState(baseInput, { assignments })
  return {
    assignments,
    unfilled,
    filledCount: assignments.length,
    reserveAssignments: assignments.filter(item => (
      preferCompetencies && item.competencyStars === 1
    )).length,
    preferencePenalty: warningMetrics.preferencePenalty,
    profilePenalty: warningMetrics.profilePenalty,
    scarcityPenalty,
    competencyTotal: assignments.reduce(
      (sum, item) => sum + (
        preferCompetencies ? Number(item.competencyStars || 0) : 0
      ),
      0
    ),
    targetDeviation: getTargetDeviation(finalInput),
    workloadHours,
    workloadPenalty: getWorkloadPenalty(workloadHours)
  }
}

const evaluateRoleSwap = ({ baseInput, state, first, second }) => {
  const otherAssignments = state.assignments.filter(assignment => (
    shiftKey(assignment) !== shiftKey(first) &&
    shiftKey(assignment) !== shiftKey(second)
  ))
  const inputWithoutPair = inputForState(baseInput, {
    assignments: otherAssignments
  })
  const firstEvaluation = evaluateVacancyCandidatesFromNormalizedInput(
    inputWithoutPair,
    first
  )
  const firstCandidate = firstEvaluation.candidates.find(item => (
    item.employeeId === second.employeeId
  ))
  if (!firstCandidate?.eligible) return null
  const firstAssignment = createAssignment({
    candidate: firstCandidate,
    reference: first
  })
  const secondEvaluation = evaluateVacancyCandidatesFromNormalizedInput(
    inputForState(baseInput, {
      assignments: [...otherAssignments, firstAssignment]
    }),
    second
  )
  const secondCandidate = secondEvaluation.candidates.find(item => (
    item.employeeId === first.employeeId
  ))
  if (!secondCandidate?.eligible) return null
  const secondAssignment = createAssignment({
    candidate: secondCandidate,
    reference: second
  })

  return buildCompletedStateMetrics({
    baseInput,
    assignments: [...otherAssignments, firstAssignment, secondAssignment]
      .sort(compareReferences),
    unfilled: state.unfilled,
    scarcityPenalty: state.scarcityPenalty
  })
}

const evaluateReassignment = ({ baseInput, state, assignment, candidate }) => {
  const otherAssignments = state.assignments.filter(item => (
    shiftKey(item) !== shiftKey(assignment)
  ))
  const replacement = createAssignment({
    candidate,
    reference: assignment
  })
  return buildCompletedStateMetrics({
    baseInput,
    assignments: [...otherAssignments, replacement].sort(compareReferences),
    unfilled: state.unfilled,
    scarcityPenalty: state.scarcityPenalty
  })
}

const improveCompletedAssignments = ({ baseInput, initialState }) => {
  let state = initialState
  let assignmentImprovements = 0
  let roleSwapImprovements = 0
  let evaluations = 0
  let limitReached = false
  let improved = true
  const evaluationLimit = Math.min(
    MAXIMUM_LOCAL_OPTIMIZATION_EVALUATIONS,
    Math.max(
      MINIMUM_LOCAL_OPTIMIZATION_EVALUATIONS,
      initialState.assignments.length *
        LOCAL_OPTIMIZATION_EVALUATIONS_PER_ASSIGNMENT
    )
  )
  const shouldBalanceTargets =
    baseInput.generatorSettings.useEmploymentProfiles === true &&
    baseInput.generatorSettings.profileRules?.targetHours?.mode !== 'off' &&
    baseInput.employees.some(employee => (
      employee.effectiveEmploymentRules?.targetHours?.applies === true
    ))

  optimizationLoop: while (improved) {
    improved = false
    const orderedAssignments = [...state.assignments].sort(compareReferences)

    for (const assignment of shouldBalanceTargets ? orderedAssignments : []) {
      const otherAssignments = state.assignments.filter(item => (
        shiftKey(item) !== shiftKey(assignment)
      ))
      const evaluation = evaluateVacancyCandidatesFromNormalizedInput(
        inputForState(baseInput, { assignments: otherAssignments }),
        assignment
      )
      const candidates = evaluation.candidates
        .filter(candidate => (
          candidate.eligible && candidate.employeeId !== assignment.employeeId
        ))
        .sort((first, second) => compareText(
          first.employeeId,
          second.employeeId
        ))

      for (const candidate of candidates) {
        if (evaluations >= evaluationLimit) {
          limitReached = true
          break optimizationLoop
        }
        evaluations += 1
        const candidateState = evaluateReassignment({
          baseInput,
          state,
          assignment,
          candidate
        })
        if (compareCompletedStates(candidateState, state) < 0) {
          state = candidateState
          assignmentImprovements += 1
          improved = true
          continue optimizationLoop
        }
      }
    }

    for (let firstIndex = 0; firstIndex < orderedAssignments.length; firstIndex += 1) {
      const first = orderedAssignments[firstIndex]
      for (
        let secondIndex = firstIndex + 1;
        secondIndex < orderedAssignments.length;
        secondIndex += 1
      ) {
        const second = orderedAssignments[secondIndex]
        if (
          first.employeeId === second.employeeId ||
          first.positionId === second.positionId ||
          first.date !== second.date ||
          !intervalsOverlap(
            getShiftInterval(first),
            getShiftInterval(second)
          )
        ) continue
        if (evaluations >= evaluationLimit) {
          limitReached = true
          break optimizationLoop
        }
        evaluations += 1

        const candidateState = evaluateRoleSwap({
          baseInput,
          state,
          first,
          second
        })
        if (
          candidateState &&
          compareCompletedStates(candidateState, state) < 0
        ) {
          state = candidateState
          roleSwapImprovements += 1
          improved = true
          continue optimizationLoop
        }
      }
    }
  }

  return {
    state,
    assignmentImprovements,
    roleSwapImprovements,
    evaluations,
    evaluationLimit,
    limitReached
  }
}

export const generateScheduleProposal = rawInput => {
  const normalizedInput = normalizeScheduleGeneratorInput(rawInput)
  const originalDecisionReferences = getDecisionReferences(normalizedInput)
  const baseInput = clearAutomaticAssignments(normalizedInput)
  const employeesById = new Map(baseInput.employees.map(employee => [
    employee.id,
    employee
  ]))
  const diagnostics = {
    strategy: 'complete_first_deterministic_beam_search',
    evaluatedCandidates: 0,
    rejectedCandidates: 0,
    exploredNodes: 0,
    prunedStates: 0,
    hardViolations: 0,
    searchLimitReached: false,
    baseline: {
      evaluatedVacancies: 0,
      filledVacancies: 0,
      unfilledVacancies: 0
    },
    optimizedCompletion: {
      evaluatedVacancies: 0,
      filledVacancies: 0,
      unfilledVacancies: 0
    },
    levels: [],
    tieBreakTrace: []
  }
  const configuredMaxNodes = normalizeLimit(
    baseInput.engine?.maxNodes,
    DEFAULT_MAX_NODES,
    1,
    1000000
  )
  const beamWidth = normalizeLimit(
    baseInput.engine?.beamWidth,
    DEFAULT_BEAM_WIDTH,
    1,
    2048
  )
  const hasExplicitNodeLimit = Number.isFinite(Number(
    baseInput.engine?.maxNodes
  ))
  const maxNodes = hasExplicitNodeLimit
    ? configuredMaxNodes
    : Math.min(
        configuredMaxNodes,
        Math.max(
          MINIMUM_OPTIMIZATION_NODES,
          originalDecisionReferences.length * DEFAULT_NODES_PER_VACANCY
        )
      )
  diagnostics.configuredMaxNodes = configuredMaxNodes
  diagnostics.maxNodes = maxNodes
  diagnostics.beamWidth = beamWidth

  const initialEligibleByVacancy = new Map()
  originalDecisionReferences.forEach(reference => {
    const evaluation = evaluateVacancyCandidatesFromNormalizedInput(
      baseInput,
      reference
    )
    const eligible = evaluation.candidates
      .filter(candidate => candidate.eligible)
      .map(candidate => candidate.employeeId)
      .sort(compareText)
    initialEligibleByVacancy.set(shiftKey(reference), eligible)
    recordEvaluation(diagnostics, evaluation)
  })

  const orderedReferences = [...originalDecisionReferences].sort(
    (first, second) => (
      (initialEligibleByVacancy.get(shiftKey(first))?.length || 0) -
        (initialEligibleByVacancy.get(shiftKey(second))?.length || 0) ||
      compareReferences(first, second)
    )
  )

  const initialState = createInitialState(baseInput)
  const baseline = completeStateGreedily({
    baseInput,
    initialState,
    references: orderedReferences,
    startIndex: 0,
    initialEligibleByVacancy,
    employeesById,
    diagnostics,
    phase: 'baseline'
  })
  let beam = [initialState]
  let processedCount = 0

  for (const reference of orderedReferences) {
    const beamStatesBefore = beam.length
    const nodesBefore = diagnostics.exploredNodes
    const nextBeam = []
    for (const state of beam) {
      const stateInput = inputForState(baseInput, state)
      const evaluation = evaluateVacancyCandidatesFromNormalizedInput(
        stateInput,
        reference
      )
      recordEvaluation(diagnostics, evaluation)
      const eligibleCandidates = evaluation.candidates
        .filter(candidate => candidate.eligible)
        .sort((first, second) => compareText(
          first.employeeId,
          second.employeeId
        ))

      for (const candidate of eligibleCandidates) {
        if (diagnostics.exploredNodes >= maxNodes) break
        nextBeam.push(buildAssignedState({
          baseInput,
          state,
          candidate,
          reference,
          remainingVacancies: orderedReferences.slice(processedCount + 1),
          initialEligibleByVacancy,
          employeesById
        }))
        diagnostics.exploredNodes += 1
      }

      if (diagnostics.exploredNodes < maxNodes) {
        nextBeam.push(buildUnfilledState({ state, reference, evaluation }))
        diagnostics.exploredNodes += 1
      }
      if (diagnostics.exploredNodes >= maxNodes) break
    }

    if (nextBeam.length === 0) {
      diagnostics.searchLimitReached = true
      break
    }
    nextBeam.sort(compareStates)
    diagnostics.prunedStates += Math.max(0, nextBeam.length - beamWidth)
    beam = nextBeam.slice(0, beamWidth)
    processedCount += 1
    diagnostics.levels.push({
      index: processedCount,
      date: reference.date,
      shiftId: reference.shiftId,
      positionId: reference.positionId,
      beamStatesBefore,
      generatedStates: nextBeam.length,
      keptStates: beam.length,
      exploredNodes: diagnostics.exploredNodes - nodesBefore,
      cumulativeNodes: diagnostics.exploredNodes
    })
    if (
      diagnostics.exploredNodes >= maxNodes &&
      processedCount < orderedReferences.length
    ) {
      diagnostics.searchLimitReached = true
      break
    }
  }

  const completeStates = [baseline]
  if (processedCount === orderedReferences.length) {
    completeStates.push(...beam)
  } else if (beam.length > 0) {
    completeStates.push(completeStateGreedily({
      baseInput,
      initialState: [...beam].sort(compareStates)[0],
      references: orderedReferences,
      startIndex: processedCount,
      initialEligibleByVacancy,
      employeesById,
      diagnostics,
      phase: 'optimizedCompletion'
    }))
  }
  completeStates.sort(compareStates)
  const localOptimization = improveCompletedAssignments({
    baseInput,
    initialState: completeStates[0]
  })
  const best = localOptimization.state
  const finalInput = inputForState(baseInput, best)
  const resolvedUnfilled = best.unfilled.map(item => {
    const evaluation = evaluateVacancyCandidatesFromNormalizedInput(
      finalInput,
      item
    )
    const hasEligibleCandidate = evaluation.candidates.some(candidate => (
      candidate.eligible
    ))
    return makeUnfilled({
      reference: item,
      evaluation,
      reasonCode: hasEligibleCandidate
        ? SOLVER_REASON_CODES.GLOBAL_OPTIMUM
        : SOLVER_REASON_CODES.NO_ELIGIBLE_CANDIDATE
    })
  })
  const contextWarnings = getGeneratorContinuityWarnings(finalInput)
  const limitations = uniqueLimitations([
    ...getGeneratorEvaluationLimitations(finalInput),
    ...getIncompleteTargetLimitations(finalInput)
  ]).sort((first, second) => (
    compareText(first.code, second.code) ||
    compareText(first.employeeId, second.employeeId) ||
    compareText(first.profileId, second.profileId)
  ))
  const employeeSummaries = buildEmployeeSummaries(finalInput).map(summary => ({
    ...summary,
    suggestionCount: best.assignments
      .filter(item => item.employeeId === summary.employeeId)
      .flatMap(item => item.warnings)
      .filter(warning => warning.mode === 'suggestion').length,
    suggestionPenalty: roundHours(best.assignments
      .filter(item => item.employeeId === summary.employeeId)
      .flatMap(item => item.warnings)
      .reduce((sum, warning) => sum + Number(warning.penalty || 0), 0))
  }))
  const unfilledCount = resolvedUnfilled.length
  const status = unfilledCount === 0
    ? SOLVER_STATUSES.COMPLETE
    : best.assignments.length === 0 && orderedReferences.length > 0
      ? SOLVER_STATUSES.INFEASIBLE
      : SOLVER_STATUSES.PARTIAL

  diagnostics.suggestionPenalty = roundHours(
    best.preferencePenalty + best.profilePenalty
  )
  diagnostics.localAssignmentImprovements =
    localOptimization.assignmentImprovements
  diagnostics.localRoleSwapImprovements =
    localOptimization.roleSwapImprovements
  diagnostics.localOptimizationEvaluations = localOptimization.evaluations
  diagnostics.localOptimizationEvaluationLimit =
    localOptimization.evaluationLimit
  diagnostics.localOptimizationLimitReached = localOptimization.limitReached
  diagnostics.optimizationLimitReached =
    diagnostics.searchLimitReached || localOptimization.limitReached
  diagnostics.tieBreakTrace = [{
    filledVacancies: best.filledCount,
    reserveAssignments: best.reserveAssignments,
    preferencePenalty: best.preferencePenalty,
    rareCompetencyPenalty: best.scarcityPenalty,
    competencyTotal: best.competencyTotal,
    targetDeviationHours: best.targetDeviation,
    profilePenalty: best.profilePenalty,
    workloadPenalty: best.workloadPenalty,
    stableKey: stateTieKey(best)
  }]

  return {
    contractVersion: normalizedInput.contractVersion,
    engineVersion: SOLVER_ENGINE_VERSION,
    sourceScheduleId: normalizedInput.schedule.id || null,
    sourceWorkingRevision: normalizedInput.schedule.workingRevision ?? null,
    status,
    assignments: clonePlain(best.assignments).sort((first, second) => (
      compareReferences(first, second)
    )),
    protectedAssignments: getProtectedAssignments(normalizedInput),
    unfilled: clonePlain(resolvedUnfilled).sort(compareReferences),
    warnings: [
      ...clonePlain(contextWarnings),
      ...(diagnostics.optimizationLimitReached ? [{
        code: SOLVER_REASON_CODES.OPTIMIZATION_LIMIT_REACHED,
        rule: 'searchOptimization',
        mode: 'suggestion',
        severity: 'warning',
        message: 'Osiągnięto limit optymalizacji. Zwrócono kompletną, bezpiecznie dokończoną propozycję.'
      }] : []),
      ...best.assignments.flatMap(item => clonePlain(item.warnings))
    ],
    limitations: clonePlain(limitations),
    employeeSummaries: clonePlain(employeeSummaries),
    diagnostics: clonePlain(diagnostics)
  }
}
