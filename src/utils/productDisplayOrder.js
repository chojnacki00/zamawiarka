const DISPLAY_ORDER_PATTERN = /^-?\d+(?:[.,]\d+)?$/

export const parseProductDisplayOrder = value => {
  const raw = String(value ?? '').trim()
  if (!raw || !DISPLAY_ORDER_PATTERN.test(raw)) return null

  const parsed = Number(raw.replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : null
}

export const normalizeProductDisplayOrder = value => {
  const raw = String(value ?? '').trim()
  if (!raw) return ''

  const parsed = parseProductDisplayOrder(raw)
  return parsed === null ? null : String(parsed)
}
