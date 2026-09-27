import { resolveEffectiveAvailability } from './schedulePlanningContext.js'

const AVAILABILITY_PRESENTATION = Object.freeze({
  full: {
    className: 'availability-full',
    label: 'Mogę cały dzień'
  },
  partial: {
    className: 'availability-partial',
    label: 'Mogę pracować w godzinach'
  },
  preferred_off: {
    className: 'availability-preferred-off',
    label: 'Prośba o wolne'
  },
  unavailable: {
    className: 'availability-unavailable',
    label: 'Nie mogę pracować'
  }
})

export const getAvailabilityPresentation = record => {
  const effective = resolveEffectiveAvailability(record)
  const type = AVAILABILITY_PRESENTATION[effective.entry?.type]
    ? effective.entry.type
    : 'full'
  const presentation = AVAILABILITY_PRESENTATION[type]
  const timeFrom = type === 'partial'
    ? String(effective.entry?.timeFrom || '--:--')
    : null
  const timeTo = type === 'partial'
    ? String(effective.entry?.timeTo || '--:--')
    : null
  const baseLabel = type === 'partial'
    ? `${presentation.label} ${timeFrom}–${timeTo}`
    : presentation.label
  const sourceLabel = effective.source === 'manager'
    ? 'Poprawka managera'
    : effective.source === 'default'
      ? 'Brak wpisu — domyślnie mogę'
      : 'Dyspozycja pracownika'

  return {
    type,
    className: presentation.className,
    label: baseLabel,
    source: effective.source,
    sourceLabel,
    accessibleLabel: `${baseLabel}. ${sourceLabel}.`,
    timeFrom,
    timeTo
  }
}
