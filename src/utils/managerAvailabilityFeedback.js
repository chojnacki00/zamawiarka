import { listCoverageShortages } from './scheduleAvailabilityCoverage.js'

const getShortageCount = coverage => Math.max(
  0,
  Number(coverage?.shortageCount || 0)
)

const getShortageLabel = count => {
  if (count === 1) return 'brak 1 osoby'
  return `brak ${count} osób`
}

export const evaluateManagerAvailabilityFeedback = ({
  dateKey,
  dateLabel = dateKey,
  currentCoverage,
  proposedCoverage
}) => {
  const currentShortageCount = getShortageCount(currentCoverage)
  const proposedShortageCount = getShortageCount(proposedCoverage)

  if (proposedShortageCount > 0) {
    return {
      type: proposedShortageCount > currentShortageCount
        ? 'warning'
        : 'info',
      kind: 'shortage',
      dateKey,
      dateLabel,
      currentShortageCount,
      proposedShortageCount,
      shortages: listCoverageShortages({
        dateKey,
        coverage: proposedCoverage
      })
    }
  }

  if (
    proposedCoverage?.status === 'preferred' &&
    currentCoverage?.status !== 'preferred'
  ) {
    return {
      type: 'warning',
      kind: 'preferred',
      dateKey,
      dateLabel,
      currentShortageCount,
      proposedShortageCount,
      shortages: []
    }
  }

  return {
    type: 'none',
    kind: 'none',
    dateKey,
    dateLabel,
    currentShortageCount,
    proposedShortageCount,
    shortages: []
  }
}

const buildShortageDays = feedbacks => feedbacks.map(feedback => ({
  dateKey: feedback.dateKey,
  dateLabel: feedback.dateLabel,
  shortageCount: feedback.proposedShortageCount,
  shortageLabel: getShortageLabel(feedback.proposedShortageCount),
  shortages: feedback.shortages
}))

export const buildManagerAvailabilityFeedbackPresentation = feedbacks => {
  const activeFeedbacks = (feedbacks || []).filter(
    feedback => feedback?.type !== 'none'
  )

  if (!activeFeedbacks.length) return null

  const warnings = activeFeedbacks.filter(
    feedback => feedback.type === 'warning'
  )
  const informational = activeFeedbacks.filter(
    feedback => feedback.type === 'info'
  )
  const shortageWarnings = warnings.filter(
    feedback => feedback.kind === 'shortage'
  )
  const preferredWarnings = warnings.filter(
    feedback => feedback.kind === 'preferred'
  )
  const sections = []

  if (shortageWarnings.length) {
    sections.push({
      title: 'Wprowadzana dyspozycja zwiększy niedobór',
      tone: 'warning',
      days: buildShortageDays(shortageWarnings)
    })
  }

  if (informational.length) {
    sections.push({
      title: 'Nieobsadzone:',
      tone: 'info',
      days: buildShortageDays(informational)
    })
  }

  return {
    type: warnings.length ? 'warning' : 'info',
    summary: shortageWarnings.length
      ? (activeFeedbacks.length === 1
          ? 'Wprowadzana dyspozycja pogorszy możliwość zapewnienia pełnej obsady.'
          : 'Wprowadzana dyspozycja pogorszy możliwość zapewnienia pełnej obsady w co najmniej jednym z wybranych dni.')
      : preferredWarnings.length
        ? 'Po tej zmianie pełna obsada będzie wymagała wykorzystania prośby o wolne.'
      : (informational.length === 1
          ? 'Tego dnia brakuje pracowników do pełnej obsady. Możesz zapisać tę dyspozycję — nie zwiększy ona istniejących braków.'
          : 'W wybranych dniach brakuje pracowników do pełnej obsady. Możesz zapisać te dyspozycje — nie zwiększą one istniejących braków.'),
    sections,
    preferredDays: preferredWarnings.map(feedback => ({
      dateKey: feedback.dateKey,
      dateLabel: feedback.dateLabel
    }))
  }
}
