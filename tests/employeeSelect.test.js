import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildEmployeeSelectOptions,
  filterEmployeeSelectOptions,
  getEmployeeSelectPresentation,
  normalizeEmployeeSearchText
} from '../src/utils/employeeSelect.js'

test('lista pokazuje nazwisko przed imieniem i sortuje po polsku', () => {
  const options = buildEmployeeSelectOptions([
    { id: 'zak', imie: 'Anna', nazwisko: 'Żak' },
    { id: 'nowak-zofia', imie: 'Zofia', nazwisko: 'Nowak' },
    { id: 'cwik', imie: 'Łukasz', nazwisko: 'Ćwik' },
    { id: 'nowak-adam', imie: 'Adam', nazwisko: 'Nowak' }
  ])

  assert.deepEqual(options.map(option => option.label), [
    'Ćwik Łukasz',
    'Nowak Adam',
    'Nowak Zofia',
    'Żak Anna'
  ])
})

test('wyszukiwanie ignoruje wielkość liter oraz polskie znaki', () => {
  const options = buildEmployeeSelectOptions([
    { id: 'one', imie: 'Łukasz', nazwisko: 'Żółć' },
    { id: 'two', imie: 'Anna', nazwisko: 'Nowak' }
  ])

  assert.equal(normalizeEmployeeSearchText('ŁÓDŹ'), 'lodz')
  assert.deepEqual(
    filterEmployeeSelectOptions(options, 'zolc').map(option => option.value),
    ['one']
  )
  assert.deepEqual(
    filterEmployeeSelectOptions(options, 'LUKASZ').map(option => option.value),
    ['one']
  )
})

test('pełna nazwa bez osobnych pól pozostaje niezmieniona', () => {
  assert.deepEqual(
    getEmployeeSelectPresentation({ displayName: 'Historyczna nazwa osoby' }),
    {
      firstName: '',
      label: 'Historyczna nazwa osoby',
      lastName: '',
      searchTerms: ['Historyczna nazwa osoby']
    }
  )
})

test('opcja specjalna Wszyscy pozostaje dostępna i możliwa do wyszukania', () => {
  const options = [{
    value: '',
    label: 'Wszyscy',
    searchTerms: ['wszyscy']
  }, ...buildEmployeeSelectOptions([
    { id: 'one', imie: 'Jan', nazwisko: 'Kowalski' }
  ])]

  assert.deepEqual(
    filterEmployeeSelectOptions(options, 'wsz').map(option => option.label),
    ['Wszyscy']
  )
})
