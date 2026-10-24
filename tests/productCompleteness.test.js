import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'

import {
  getProductMissingFields,
  isProductIncomplete
} from '../src/utils/productCompleteness.js'

const completeProduct = overrides => ({
  id: 'product-1',
  name: 'Towar',
  unit: 'szt.',
  supplier: 'Hurtownia',
  netPrice: '10.00',
  vat: '23',
  warehouse: 'Magazyn',
  orderTimings: ['Poniedziałek'],
  whoOrders: ['Kuchnia'],
  categories: ['Spożywcze'],
  displayOrder: '',
  maxQtyByOrderTiming: { Poniedziałek: '10' },
  ...overrides
})

test('brak ceny, VAT albo obu wartości oznacza towar jako niekompletny', () => {
  assert.deepEqual(
    getProductMissingFields(completeProduct({ netPrice: '' })),
    ['Cena netto']
  )
  assert.deepEqual(
    getProductMissingFields(completeProduct({ vat: null })),
    ['Stawka VAT']
  )
  assert.deepEqual(
    getProductMissingFields(completeProduct({ netPrice: '', vat: '' })),
    ['Cena netto', 'Stawka VAT']
  )
})

test('cena zero i VAT zero są kompletne, a pusta pozycja wyświetlania nie jest brakiem', () => {
  const product = completeProduct({
    netPrice: 0,
    vat: '0',
    displayOrder: ''
  })

  assert.deepEqual(getProductMissingFields(product), [])
  assert.equal(isProductIncomplete(product), false)
})

test('niepoprawne starsze wartości ceny i VAT nadal są widoczne jako problem danych', () => {
  assert.deepEqual(
    getProductMissingFields(completeProduct({ netPrice: 'abc', vat: 'zw' })),
    ['Niepoprawna cena netto', 'Niepoprawna stawka VAT']
  )
})

test('lista Towary nadal używa czerwonego oznaczenia wspólnej kontroli kompletności', async () => {
  const [viewSource, appSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.vue', import.meta.url), 'utf8')
  ])

  assert.match(viewSource, /isTowarIncomplete\(item\) \? 'towary-col-name-incomplete'/u)
  assert.match(appSource, /const isTowarIncomplete = item => isProductIncomplete\(item\)/u)
  assert.match(appSource, /const getTowarMissingFields = item => getProductMissingFields\(item\)/u)
})
