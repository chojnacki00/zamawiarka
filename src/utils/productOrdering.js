import { parseProductDisplayOrder } from './productDisplayOrder.js'

const productNameCollator = new Intl.Collator('pl', {
  sensitivity: 'base',
  usage: 'sort'
})

const stableIdCollator = new Intl.Collator('pl', {
  numeric: true,
  sensitivity: 'variant',
  usage: 'sort'
})

const validDisplayOrder = value => {
  const parsed = parseProductDisplayOrder(value)
  return parsed !== null && parsed > 0 ? parsed : null
}

export const compareProductsForOrdering = (first, second) => {
  const firstOrder = validDisplayOrder(first?.displayOrder)
  const secondOrder = validDisplayOrder(second?.displayOrder)

  if (firstOrder !== null && secondOrder !== null && firstOrder !== secondOrder) {
    return firstOrder - secondOrder
  }
  if (firstOrder !== null && secondOrder === null) return -1
  if (firstOrder === null && secondOrder !== null) return 1

  const nameDifference = productNameCollator.compare(
    String(first?.name || '').trim(),
    String(second?.name || '').trim()
  )
  if (nameDifference !== 0) return nameDifference

  return stableIdCollator.compare(
    String(first?.id ?? ''),
    String(second?.id ?? '')
  )
}

export const sortProductsForOrdering = products => (
  [...(Array.isArray(products) ? products : [])].sort(compareProductsForOrdering)
)
