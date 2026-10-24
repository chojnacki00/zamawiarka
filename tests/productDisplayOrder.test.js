import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  normalizeProductDisplayOrder,
  parseProductDisplayOrder
} from '../src/utils/productDisplayOrder.js'
import {
  compareProductsForOrdering,
  sortProductsForOrdering
} from '../src/utils/productOrdering.js'

test('przecinek i kropka oznaczają tę samą pozycję dziesiętną', () => {
  assert.equal(parseProductDisplayOrder('2,5'), 2.5)
  assert.equal(parseProductDisplayOrder('2.5'), 2.5)
  assert.equal(normalizeProductDisplayOrder('2,5'), '2.5')
  assert.equal(normalizeProductDisplayOrder('2.5'), '2.5')
})

test('wartość po zapisie i ponownym odczycie zachowuje kolejność liczbową', () => {
  const saved = normalizeProductDisplayOrder('2,5')
  const values = ['3', saved, '2']
    .map(value => ({ value, order: parseProductDisplayOrder(value) }))
    .sort((a, b) => a.order - b.order)

  assert.deepEqual(values.map(item => item.value), ['2', '2.5', '3'])
})

test('zamówienie sortuje numery, remisy i brak pozycji jednoznacznie', () => {
  const products = [
    { id: 'blank-z', name: 'Żaba', displayOrder: '' },
    { id: 'two-b', name: 'banan', displayOrder: '2' },
    { id: 'invalid-b', name: 'Baran', displayOrder: 'stara wartość' },
    { id: 'decimal', name: 'Ćwikła', displayOrder: '2,5' },
    { id: 'two-a', name: 'Ananas', displayOrder: 2 },
    { id: 'one', name: 'Żuraw', displayOrder: 1 },
    { id: 'zero', name: 'Ćma', displayOrder: 0 },
    { id: 'negative', name: 'Dorsz', displayOrder: -1 },
    { id: 'blank-a', name: 'Łosoś', displayOrder: null },
    { id: 'blank-b', name: 'łosoś', displayOrder: undefined }
  ]

  assert.deepEqual(sortProductsForOrdering(products).map(item => item.id), [
    'one',
    'two-a',
    'two-b',
    'decimal',
    'invalid-b',
    'zero',
    'negative',
    'blank-a',
    'blank-b',
    'blank-z'
  ])
})

test('filtrowanie nie zmienia kolejności wynikającej z pozycji, nazwy i identyfikatora', () => {
  const products = [
    { id: '3', name: 'Sok wiśniowy', displayOrder: '' },
    { id: '2', name: 'Sok jabłkowy', displayOrder: 3 },
    { id: '1', name: 'Sok agrestowy', displayOrder: 3 },
    { id: '4', name: 'Mleko', displayOrder: 1 }
  ]
  const filtered = products.filter(item => item.name.toLocaleLowerCase('pl').startsWith('sok'))

  assert.deepEqual(sortProductsForOrdering(filtered).map(item => item.id), ['1', '2', '3'])
  assert.equal(compareProductsForOrdering(products[0], products[0]), 0)
})

test('formularz używa wejścia dziesiętnego, a Zrób zamówienie wspólnego komparatora', async () => {
  const [viewSource, appSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.vue', import.meta.url), 'utf8')
  ])

  assert.match(viewSource, /v-model="towarForm\.displayOrder"[\s\S]*type="text"[\s\S]*inputmode="decimal"/u)
  assert.match(appSource, /import \{ compareProductsForOrdering \} from '\.\/utils\/productOrdering\.js'/u)
  assert.match(appSource, /filteredZamowienieTowary\.value[\s\S]*\.sort\(compareProductsForOrdering\)/u)
  assert.match(appSource, /displayOrder:\s*displayOrderNormalized/u)
})
