import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getDefaultAvailabilityDeadline,
  getNextAvailabilityDeadline
} from '../src/utils/scheduleAvailabilityPeriodDefaults.js'

test('domyĹ›lny termin przypada 10 dni przed rozpoczÄ™ciem', () => {
  assert.equal(getDefaultAvailabilityDeadline({
    dateFrom: '2026-10-01',
    today: new Date(2026, 8, 16)
  }), '2026-09-21')
})

test('miniony termin jest zastÄ™powany dzisiejszÄ… datÄ…', () => {
  assert.equal(getDefaultAvailabilityDeadline({
    dateFrom: '2026-09-20',
    today: new Date(2026, 8, 16)
  }), '2026-09-16')
})

test('zmiana daty od ponownie przelicza automatyczny termin', () => {
  const first = getNextAvailabilityDeadline({
    dateFrom: '2026-10-01',
    isCreating: true,
    today: new Date(2026, 8, 16)
  })
  const second = getNextAvailabilityDeadline({
    dateFrom: '2026-10-15',
    currentDeadline: first,
    isCreating: true,
    today: new Date(2026, 8, 16)
  })

  assert.equal(first, '2026-09-21')
  assert.equal(second, '2026-10-05')
})

test('rÄ™cznie ustawiony termin nie jest nadpisywany', () => {
  assert.equal(getNextAvailabilityDeadline({
    dateFrom: '2026-10-15',
    currentDeadline: '2026-09-30',
    isCreating: true,
    wasManuallyChanged: true,
    today: new Date(2026, 8, 16)
  }), '2026-09-30')
})

test('edycja okresu zachowuje zapisany termin', () => {
  assert.equal(getNextAvailabilityDeadline({
    dateFrom: '2026-10-15',
    currentDeadline: '2026-09-25',
    isCreating: false,
    today: new Date(2026, 8, 16)
  }), '2026-09-25')
})

test('lokalna data nie przesuwa siÄ™ o jeden dzieĹ„', () => {
  assert.equal(getDefaultAvailabilityDeadline({
    dateFrom: '2026-03-31',
    today: new Date(2026, 2, 1, 23, 30)
  }), '2026-03-21')
})

test('formularz przelicza tylko nowy, automatyczny termin', async () => {
  const source = await readFile(new URL(
    '../src/views/grafik/GrafikOkresyDyspozycjiView.vue',
    import.meta.url
  ), 'utf8')

  assert.match(source, /const isPeriodDeadlineManuallyChanged = ref\(false\)/)
  assert.match(source, /isCreating: !editingPeriodId\.value/)
  assert.match(source, /isPeriodDeadlineManuallyChanged\.value = true/)
})
