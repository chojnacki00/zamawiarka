import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  getAvailabilityPresentation
} from '../src/utils/scheduleAvailabilityPresentation.js'

test('prezentacja rozróżnia cztery stany dyspozycji i brak wpisu', () => {
  assert.deepEqual(
    getAvailabilityPresentation(null),
    {
      type: 'full',
      className: 'availability-full',
      label: 'Mogę cały dzień',
      source: 'default',
      sourceLabel: 'Brak wpisu — domyślnie mogę',
      accessibleLabel: 'Mogę cały dzień. Brak wpisu — domyślnie mogę.',
      timeFrom: null,
      timeTo: null
    }
  )

  assert.equal(
    getAvailabilityPresentation({ type: 'full' }).className,
    'availability-full'
  )
  assert.deepEqual(
    getAvailabilityPresentation({ type: 'partial', timeFrom: '10:00', timeTo: '16:00' }),
    {
      type: 'partial',
      className: 'availability-partial',
      label: 'Mogę pracować w godzinach 10:00–16:00',
      source: 'employee',
      sourceLabel: 'Dyspozycja pracownika',
      accessibleLabel: 'Mogę pracować w godzinach 10:00–16:00. Dyspozycja pracownika.',
      timeFrom: '10:00',
      timeTo: '16:00'
    }
  )
  assert.equal(
    getAvailabilityPresentation({ type: 'preferred_off' }).className,
    'availability-preferred-off'
  )
  assert.equal(
    getAvailabilityPresentation({ type: 'unavailable' }).className,
    'availability-unavailable'
  )
})

test('nadrzędna dyspozycja managera określa faktycznie pokazywany stan', () => {
  const result = getAvailabilityPresentation({
    employeeEntry: { type: 'unavailable' },
    managerEntry: { type: 'partial', timeFrom: '12:00', timeTo: '20:00' }
  })

  assert.equal(result.type, 'partial')
  assert.equal(result.label, 'Mogę pracować w godzinach 12:00–20:00')
  assert.equal(result.source, 'manager')
  assert.equal(result.sourceLabel, 'Poprawka managera')
})

test('widok koloruje oba rodzaje plusa i pokazuje dyspozycję w pierwszym modalu', async () => {
  const view = await readFile(
    new URL('../src/views/grafik/GrafikRoboczyView.vue', import.meta.url),
    'utf8'
  )

  assert.match(view, /getQuickAddClasses\(employee, day\)/)
  assert.match(view, /getQuickAddAriaLabel\(employee, day\)/)
  assert.match(view, /class="employee-day-availability"/)
  assert.match(view, />Dyspozycja na ten dzień</)
  assert.match(view, /quick-add-vacancy[\s\S]*var\(--availability-light\)/)
  assert.match(view, /quick-add-extra[\s\S]*border-color: var\(--availability-accent\)/)
  assert.match(view, /availability-full[\s\S]*#dcfce7/)
  assert.match(view, /availability-partial[\s\S]*#dbeafe/)
  assert.match(view, /availability-preferred-off[\s\S]*#fef3c7/)
  assert.match(view, /availability-unavailable[\s\S]*#fee2e2/)
})
