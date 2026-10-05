export const findEnabledOptionIndex = ({
  options = [],
  currentIndex = -1,
  direction = 1
} = {}) => {
  if (!options.length) return -1

  const step = direction < 0 ? -1 : 1
  let index = currentIndex

  for (let attempt = 0; attempt < options.length; attempt += 1) {
    index = (index + step + options.length) % options.length
    if (!options[index]?.disabled) return index
  }

  return -1
}

export const getDropdownPanelLayout = ({
  triggerRect,
  viewportWidth,
  viewportHeight,
  preferredMaxHeight = 320,
  safeMargin = 8,
  gap = 6
} = {}) => {
  const availableViewportWidth = Math.max(
    0,
    Number(viewportWidth || 0) - (safeMargin * 2)
  )
  const triggerWidth = Math.max(0, Number(triggerRect?.width || 0))
  const width = Math.min(triggerWidth, availableViewportWidth)
  const maximumLeft = Math.max(safeMargin, viewportWidth - safeMargin - width)
  const left = Math.min(
    Math.max(Number(triggerRect?.left || 0), safeMargin),
    maximumLeft
  )
  const availableBelow = Math.max(
    0,
    viewportHeight - Number(triggerRect?.bottom || 0) - safeMargin - gap
  )
  const availableAbove = Math.max(
    0,
    Number(triggerRect?.top || 0) - safeMargin - gap
  )
  const openAbove = availableBelow < 180 && availableAbove > availableBelow
  const availableHeight = openAbove ? availableAbove : availableBelow
  const maxHeight = Math.min(
    preferredMaxHeight,
    Math.max(72, availableHeight)
  )

  return {
    bottom: openAbove
      ? viewportHeight - Number(triggerRect?.top || 0) + gap
      : null,
    left,
    maxHeight,
    openAbove,
    top: openAbove ? null : Number(triggerRect?.bottom || 0) + gap,
    width
  }
}
