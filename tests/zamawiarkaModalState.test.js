import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resetProductFormModalRefs } from '../src/utils/productFormModalState.js'

const ref = value => ({ value })

test('reset selektorów zamyka każdą warstwę i odrzuca niezapisane wybory', () => {
  const state = {
    showOrderTimingModal: ref(true),
    tempOrderTimings: ref(['Poniedziałek']),
    showWhoOrdersModal: ref(true),
    tempWhoOrders: ref(['Kuchnia']),
    showCategoriesModal: ref(true),
    tempCategories: ref(['Nabiał']),
    showMaxQtyModal: ref(true),
    tempMaxQtyByOrderTiming: ref({ Poniedziałek: '20' })
  }

  resetProductFormModalRefs(state)

  assert.equal(state.showOrderTimingModal.value, false)
  assert.deepEqual(state.tempOrderTimings.value, [])
  assert.equal(state.showWhoOrdersModal.value, false)
  assert.deepEqual(state.tempWhoOrders.value, [])
  assert.equal(state.showCategoriesModal.value, false)
  assert.deepEqual(state.tempCategories.value, [])
  assert.equal(state.showMaxQtyModal.value, false)
  assert.deepEqual(state.tempMaxQtyByOrderTiming.value, {})
})

test('zmiana, dodanie i zamknięcie towaru resetują stan zagnieżdżonych selektorów', async () => {
  const appSource = await readFile(new URL('../src/App.vue', import.meta.url), 'utf8')

  assert.match(appSource, /const openTowarAdd = \(\) => \{\s*resetTowarFieldModals\(\)/u)
  assert.match(appSource, /const openTowarEdit = \(item\) => \{\s*resetTowarFieldModals\(\)/u)
  assert.match(appSource, /const closeTowarForm = async \(\) => \{\s*resetTowarFieldModals\(\)/u)
  assert.match(appSource, /const confirmOrderTimingModal = \(\) => \{[\s\S]*closeOrderTimingModal\(\)/u)
  assert.match(appSource, /const closeOrderTimingModal = \(\) => \{[\s\S]*tempOrderTimings\.value = \[\]/u)
  assert.match(appSource, /const closeWhoOrdersModal = \(\) => \{[\s\S]*tempWhoOrders\.value = \[\]/u)
  assert.match(appSource, /const closeCategoriesModal = \(\) => \{[\s\S]*tempCategories\.value = \[\]/u)
})

test('modal ilości i wszystkie selektory mają akcje osadzone w karcie', async () => {
  const [viewSource, styleSource] = await Promise.all([
    readFile(new URL('../src/views/ZamawiarkaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/global.css', import.meta.url), 'utf8')
  ])

  assert.match(viewSource, /qty-modal-card[\s\S]*contained-modal-body[\s\S]*qty-modal-actions/u)
  assert.equal((viewSource.match(/<Teleport to="body">/gu) || []).length, 4)
  assert.equal((viewSource.match(/product-field-modal-overlay/gu) || []).length, 4)
  assert.equal((viewSource.match(/supplier-modal-actions contained-modal-actions/gu) || []).length, 5)
  assert.match(styleSource, /\.contained-modal-body\s*\{[\s\S]*overflow-y:\s*auto/u)
  assert.match(styleSource, /\.contained-modal-actions\s*\{[\s\S]*position:\s*static/u)
  assert.match(styleSource, /\.contained-modal-card\s*\{[\s\S]*100dvh/u)
  assert.match(styleSource, /\.product-field-modal-overlay\s*\{[\s\S]*z-index:\s*851/u)
  assert.match(styleSource, /\.product-field-max-row\s*\{[\s\S]*flex-wrap:\s*wrap/u)
  assert.match(styleSource, /\.product-field-max-input\s*\{[\s\S]*min-width:\s*0/u)
})
