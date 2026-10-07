const DECIMAL_VALUE_PATTERN = /^\d+(?:[.,]\d+)?$/
const VAT_RATE_PATTERN = /^\d+$/

const isEmptyValue = value => (
  value === null || value === undefined || String(value).trim() === ''
)

export const parseCartNetPrice = value => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null
  }

  const normalized = String(value ?? '').trim()
  if (!DECIMAL_VALUE_PATTERN.test(normalized)) return null

  const parsed = Number(normalized.replace(',', '.'))
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

export const parseCartVatRate = value => {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null
  }

  const normalized = String(value ?? '').trim()
  if (!VAT_RATE_PATTERN.test(normalized)) return null

  const parsed = Number(normalized)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

const resolvePricingIssue = item => {
  const priceMissing = isEmptyValue(item?.netPrice)
  const vatMissing = isEmptyValue(item?.vat)
  const priceInvalid = !priceMissing && parseCartNetPrice(item?.netPrice) === null
  const vatInvalid = !vatMissing && parseCartVatRate(item?.vat) === null

  if (!priceMissing && !vatMissing && !priceInvalid && !vatInvalid) return null

  let reason = ''

  if (priceInvalid && vatInvalid) {
    reason = 'Niepoprawna cena netto i stawka VAT'
  } else if (priceInvalid && vatMissing) {
    reason = 'Niepoprawna cena netto i brak stawki VAT'
  } else if (priceMissing && vatInvalid) {
    reason = 'Brak ceny netto i niepoprawna stawka VAT'
  } else if (priceInvalid) {
    reason = 'Niepoprawna cena netto'
  } else if (vatInvalid) {
    reason = 'Niepoprawna stawka VAT'
  } else if (priceMissing && vatMissing) {
    reason = 'Brak ceny netto i stawki VAT'
  } else if (priceMissing) {
    reason = 'Brak ceny netto'
  } else {
    reason = 'Brak stawki VAT'
  }

  return {
    priceMissing,
    vatMissing,
    priceInvalid,
    vatInvalid,
    reason
  }
}

export const calculateCartTotals = items => {
  let netTotal = 0
  let grossTotal = 0
  const omittedItems = []

  ;(Array.isArray(items) ? items : []).forEach((item, index) => {
    const pricingIssue = resolvePricingIssue(item)

    if (pricingIssue) {
      omittedItems.push({
        id: String(item?.id ?? index),
        name: String(item?.name || 'Pozycja bez nazwy'),
        isCustom: item?.isCustom === true,
        ...pricingIssue
      })
      return
    }

    const quantity = parseCartNetPrice(item?.qty)
    const netPrice = parseCartNetPrice(item?.netPrice)
    const vatRate = parseCartVatRate(item?.vat)

    if (quantity === null || quantity <= 0) return

    const lineNet = quantity * netPrice
    netTotal += lineNet
    grossTotal += lineNet * (1 + (vatRate / 100))
  })

  return {
    netTotal,
    grossTotal,
    omittedItems,
    omittedCount: omittedItems.length
  }
}

export const formatCartAmount = value => (
  `${(Number.isFinite(value) ? value : 0).toFixed(2).replace('.', ',')} zł`
)

export const formatCartItemAmount = value => (
  Number.isFinite(value) ? `${value.toFixed(2).replace('.', ',')} zł` : '—'
)
