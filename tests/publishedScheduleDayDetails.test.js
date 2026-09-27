import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildPublishedAvailabilityDetails,
  formatAvailabilityEntryTime,
  formatPublishedDayDate
} from '../src/utils/publishedScheduleDayDetails.js'

test('pokazuje obowiązujący wpis pracownika wraz z dostępnym autorem', () => {
  const details = buildPublishedAvailabilityDetails({
    employeeEntry: {
      type: 'partial',
      timeFrom: '10:00',
      timeTo: '18:00',
      note: 'Po zajęciach',
      enteredByName: 'Jan Kowalski'
    }
  })

  assert.equal(details.label, 'Mogę pracować w godzinach 10:00–18:00')
  assert.equal(details.sourceLabel, 'Obowiązuje wpis pracownika')
  assert.equal(details.authorName, 'Jan Kowalski')
  assert.equal(details.note, 'Po zajęciach')
})

test('poprawka managera jest wpisem obowiązującym i nie ujawnia poprzedniego wpisu', () => {
  const details = buildPublishedAvailabilityDetails({
    employeeEntry: {
      type: 'unavailable',
      enteredByName: 'Jan Kowalski'
    },
    managerEntry: {
      type: 'full',
      enteredByName: 'Anna Manager'
    }
  })

  assert.equal(details.label, 'Mogę cały dzień')
  assert.equal(details.sourceLabel, 'Obowiązuje wpis managera')
  assert.equal(details.authorName, 'Anna Manager')
})

test('brak wpisu pokazuje bezpieczną wartość domyślną bez autora', () => {
  const details = buildPublishedAvailabilityDetails(null)

  assert.equal(details.label, 'Mogę cały dzień')
  assert.equal(
    details.sourceLabel,
    'Brak wpisu — domyślnie pracownik może pracować'
  )
  assert.equal(details.authorName, '')
  assert.equal(details.enteredAtLabel, '')
})

test('formatuje datę dnia i czas wpisu w polskim interfejsie', () => {
  assert.match(formatPublishedDayDate('2026-10-05'), /5 października 2026/)
  assert.match(formatAvailabilityEntryTime({
    toDate: () => new Date('2026-10-05T10:30:00Z')
  }), /05\.10\.2026/)
})
