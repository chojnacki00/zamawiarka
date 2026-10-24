import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  calculateCartTotals,
  formatCartAmount,
  formatCartItemAmount,
  parseCartVatRate
} from '../src/utils/cartTotals.js'

test('kompletne pozycje tworzą wspólne sumy netto i brutto', () => {
  const totals = calculateCartTotals([
    { id: 'a', name: 'Towar', qty: 2.5, netPrice: '10,10', vat: '23' },
    { id: 'b', name: 'Jednorazowa', isCustom: true, qty: 1, netPrice: '5.55', vat: 8 }
  ])

  assert.equal(formatCartAmount(totals.netTotal), '30,80 zł')
  assert.equal(formatCartAmount(totals.grossTotal), '37,05 zł')
  assert.deepEqual(totals.omittedItems, [])
})

test('brak ceny, VAT albo obu wartości pomija pozycję w obu sumach', () => {
  const totals = calculateCartTotals([
    { id: 'price', name: 'Bez ceny', qty: 2, netPrice: '', vat: 23 },
    { id: 'vat', name: 'Bez VAT', qty: 2, netPrice: 5 },
    { id: 'both', name: 'Bez obu', qty: 2, netPrice: null, vat: null }
  ])

  assert.equal(formatCartAmount(totals.netTotal), '0,00 zł')
  assert.equal(formatCartAmount(totals.grossTotal), '0,00 zł')
  assert.deepEqual(totals.omittedItems.map(item => item.reason), [
    'Brak ceny netto',
    'Brak stawki VAT',
    'Brak ceny netto i stawki VAT'
  ])
})

test('cena zero i VAT zero są kompletnymi wartościami', () => {
  const totals = calculateCartTotals([
    { id: 'zero', name: 'Gratis', qty: 3, netPrice: 0, vat: 0 }
  ])

  assert.equal(totals.omittedCount, 0)
  assert.equal(formatCartAmount(totals.netTotal), '0,00 zł')
  assert.equal(formatCartAmount(totals.grossTotal), '0,00 zł')
  assert.equal(parseCartVatRate(0), 0)
  assert.equal(parseCartVatRate('0'), 0)
})

test('koszyk mieszany sumuje tylko kompletne towary i pozycje jednorazowe', () => {
  const totals = calculateCartTotals([
    { id: 'regular', name: 'Pełny towar', qty: 2, netPrice: 10, vat: 23 },
    { id: 'custom', name: 'Pełna jednorazowa', isCustom: true, qty: 1.5, netPrice: 4, vat: 0 },
    { id: 'missing', name: 'Niepełna jednorazowa', isCustom: true, qty: 4, netPrice: 8, vat: '' }
  ])

  assert.equal(formatCartAmount(totals.netTotal), '26,00 zł')
  assert.equal(formatCartAmount(totals.grossTotal), '30,60 zł')
  assert.equal(totals.omittedCount, 1)
  assert.equal(totals.omittedItems[0].isCustom, true)
  assert.equal(totals.omittedItems[0].name, 'Niepełna jednorazowa')
})

test('niepoprawne starsze dane są pomijane i opisane jako niepoprawne', () => {
  const totals = calculateCartTotals([
    { id: 'bad-price', name: 'Cena', qty: 1, netPrice: 'abc', vat: 23 },
    { id: 'bad-vat', name: 'VAT', qty: 1, netPrice: 5, vat: 'zw' }
  ])

  assert.equal(formatCartAmount(totals.netTotal), '0,00 zł')
  assert.equal(formatCartAmount(totals.grossTotal), '0,00 zł')
  assert.deepEqual(totals.omittedItems.map(item => item.reason), [
    'Niepoprawna cena netto',
    'Niepoprawna stawka VAT'
  ])
})

test('zaokrąglenie następuje przy prezentacji sumy całego widoku', () => {
  const totals = calculateCartTotals([
    { id: 'a', qty: 1, netPrice: 0.01, vat: 23 },
    { id: 'b', qty: 1, netPrice: 0.01, vat: 23 },
    { id: 'c', qty: 1, netPrice: 0.01, vat: 23 }
  ])

  assert.equal(formatCartAmount(totals.netTotal), '0,03 zł')
  assert.equal(formatCartAmount(totals.grossTotal), '0,04 zł')
  assert.equal(formatCartItemAmount(null), '—')
})

test('widok liczy tylko aktywnie przefiltrowane pozycje i pokazuje rozwijaną listę pominiętych', async () => {
  const [viewSource, styleSource, appSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/global.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.vue', import.meta.url), 'utf8')
  ])

  assert.match(appSource, /calculateCartTotals\(filteredCartItems\.value\)/u)
  assert.match(viewSource, /Sumy nie obejmują części towarów/u)
  assert.match(viewSource, /showOmittedCartItems \? 'Zwiń' : 'Rozwiń'/u)
  assert.match(viewSource, /item\.reason/u)
  assert.match(styleSource, /\.cart-omitted-list\s*\{[\s\S]*overflow-y:\s*auto/u)
})

test('pozycję jednorazową można zapisać bez ceny i VAT, a puste wartości pozostają puste', async () => {
  const [viewSource, appSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.vue', import.meta.url), 'utf8')
  ])

  assert.match(viewSource, /class="supplier-form-label">Cena netto<\/label>/u)
  assert.match(viewSource, /class="supplier-form-label">Stawka VAT<\/label>/u)
  assert.doesNotMatch(viewSource, /Cena netto \(opcjonalnie\)|Stawka VAT \(opcjonalnie\)/u)
  assert.match(appSource, /const price = rawPrice \? parseCartNetPrice\(rawPrice\) : null/u)
  assert.match(appSource, /const vatRate = rawVat \? parseCartVatRate\(rawVat\) : null/u)
  assert.match(appSource, /netPrice:\s*price,\s*\n\s*vat:\s*vatRate/u)
  assert.match(appSource, /netPrice:\s*rawNetPrice \?\? null/u)
  assert.match(appSource, /vat:\s*data\.vat \?\? null/u)
  assert.doesNotMatch(appSource, /if \(vatRate === null\)/u)
  assert.match(appSource, /const raw = String\(value \?\? ''\)\.trim\(\)/u)
  assert.doesNotMatch(appSource, /missingFields\.push\('Cena netto'\)/u)
  assert.doesNotMatch(appSource, /missingFields\.push\('Stawka VAT'\)/u)
})

test('modal pozycji jednorazowej zachowuje przewijany układ', async () => {
  const [viewSource, styleSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/global.css', import.meta.url), 'utf8')
  ])

  assert.match(viewSource, /class="supplier-modal-overlay custom-cart-item-modal"/u)
  assert.match(viewSource, /class="custom-cart-item-modal-body"/u)
  assert.match(styleSource, /\.custom-cart-item-modal-body\s*\{[\s\S]*overflow-y:\s*auto/u)
  assert.match(styleSource, /\.custom-cart-item-modal-actions\s*\{[\s\S]*position:\s*static/u)
})
