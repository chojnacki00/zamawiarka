import {
  parseCartNetPrice,
  parseCartVatRate
} from './cartTotals.js'

const isBlank = value => String(value ?? '').trim() === ''

const hasMaxQuantity = item => (
  item?.maxQtyByOrderTiming &&
  typeof item.maxQtyByOrderTiming === 'object' &&
  Object.values(item.maxQtyByOrderTiming).some(
    value => String(value || '').trim() !== ''
  )
)

export const getProductMissingFields = item => {
  const missingFields = []

  if (isBlank(item?.name)) missingFields.push('Nazwa')
  if (isBlank(item?.unit)) missingFields.push('Jednostka miary')
  if (isBlank(item?.supplier)) missingFields.push('Hurtownia')

  if (isBlank(item?.netPrice)) {
    missingFields.push('Cena netto')
  } else if (parseCartNetPrice(item.netPrice) === null) {
    missingFields.push('Niepoprawna cena netto')
  }

  if (isBlank(item?.vat)) {
    missingFields.push('Stawka VAT')
  } else if (parseCartVatRate(item.vat) === null) {
    missingFields.push('Niepoprawna stawka VAT')
  }

  if (isBlank(item?.warehouse)) missingFields.push('Magazyn')

  if (!Array.isArray(item?.orderTimings) || item.orderTimings.length === 0) {
    missingFields.push('Kiedy zamówienie')
  }

  if (!Array.isArray(item?.whoOrders) || item.whoOrders.length === 0) {
    missingFields.push('Kto zamawia')
  }

  if (!Array.isArray(item?.categories) || item.categories.length === 0) {
    missingFields.push('Kategoria towaru')
  }

  if (!hasMaxQuantity(item)) missingFields.push('Ilość max')

  return missingFields
}

export const isProductIncomplete = item => getProductMissingFields(item).length > 0
