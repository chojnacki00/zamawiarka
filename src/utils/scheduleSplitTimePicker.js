import { nextTick } from 'vue'

const normalizePickerPart = value => String(value || '').padStart(2, '0')

export const formatSplitBoundaryInput = value => {
  const rawValue = String(value || '').trim()
  const colonIndex = rawValue.indexOf(':')

  if (colonIndex >= 0) {
    const hour = rawValue.slice(0, colonIndex).replace(/\D/g, '').slice(0, 2)
    const minute = rawValue.slice(colonIndex + 1).replace(/\D/g, '').slice(0, 2)
    return `${hour}:${minute}`
  }

  const digits = rawValue.replace(/\D/g, '').slice(0, 4)
  if (digits.length < 4) return digits
  return `${digits.slice(0, 2)}:${digits.slice(2)}`
}

export const getSplitBoundaryLabel = (index, partCount) => {
  if (Number(partCount) === 2) return 'Podziel o godzinie'
  return [
    'Pierwszy podział o godzinie',
    'Drugi podział o godzinie',
    'Trzeci podział o godzinie'
  ][index] || `Podział ${index + 1} o godzinie`
}

export const createSplitTimePickerInteraction = ({
  splitModalOpen,
  pickerOpen,
  activeTimeField,
  boundaryTimes,
  selectedHour,
  selectedMinute,
  pickerDialog,
  afterRender = nextTick
}) => {
  let returnFocusTarget = null

  const restoreFocus = async () => {
    const target = returnFocusTarget
    returnFocusTarget = null
    await afterRender()
    target?.focus?.()
  }

  const open = async (index, trigger = null) => {
    if (!splitModalOpen.value || !Number.isInteger(index)) return false
    const current = String(boundaryTimes.value[index] || '')
    const match = /^(\d{2}):(\d{2})$/.exec(current)
    if (!match) return false

    activeTimeField.value = `split:${index}`
    selectedHour.value = match[1]
    selectedMinute.value = match[2]
    returnFocusTarget = trigger
    pickerOpen.value = true
    await afterRender()
    pickerDialog.value
      ?.querySelector?.('.schedule-time-wheel-option-active')
      ?.focus?.()
    return true
  }

  const close = async () => {
    pickerOpen.value = false
    activeTimeField.value = null
    await restoreFocus()
  }

  const apply = async () => {
    const match = /^split:(\d+)$/.exec(String(activeTimeField.value || ''))
    if (!match) return false
    const index = Number(match[1])
    if (index < 0 || index >= boundaryTimes.value.length) return false

    boundaryTimes.value[index] = `${normalizePickerPart(selectedHour.value)}:${normalizePickerPart(selectedMinute.value)}`
    await close()
    return true
  }

  const handleKeydown = async event => {
    if (event?.key !== 'Escape' || !pickerOpen.value) return false
    event.preventDefault?.()
    event.stopPropagation?.()
    await close()
    return true
  }

  return { open, close, apply, handleKeydown }
}
