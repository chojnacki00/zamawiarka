import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  normalizeProductDisplayOrder,
  parseProductDisplayOrder
} from '../src/utils/productDisplayOrder.js'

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

test('formularz używa wejścia dziesiętnego, a obie listy sortują wspólnym parserem', async () => {
  const [viewSource, appSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.vue', import.meta.url), 'utf8')
  ])

  assert.match(viewSource, /v-model="towarForm\.displayOrder"[\s\S]*type="text"[\s\S]*inputmode="decimal"/u)
  assert.equal((appSource.match(/parseProductDisplayOrder\([ab]\.displayOrder\)/gu) || []).length, 4)
  assert.match(appSource, /displayOrder:\s*displayOrderNormalized/u)
})
