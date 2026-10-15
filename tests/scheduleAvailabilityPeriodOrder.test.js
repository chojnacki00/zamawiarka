import assert from 'node:assert/strict'
import test from 'node:test'
import {
  sortAvailabilityPeriodsForList
} from '../src/utils/scheduleAvailabilityPeriodOrder.js'

const nowMs = Date.UTC(2026, 9, 15, 12)
const todayDateKey = '2026-10-15'
const closesAfterNow = new Date(Date.UTC(2026, 9, 16, 20)).toISOString()

const period = ({
  id,
  dateFrom,
  dateTo,
  status = 'closed',
  closesAt = closesAfterNow
}) => ({
  id,
  dateFrom,
  dateTo,
  status,
  closesAt
})

test('otwarte okresy są pierwsze, a obie grupy mają malejącą kolejność dat', () => {
  const periods = [
    period({
      id: 'draft-future',
      dateFrom: '2027-02-01',
      dateTo: '2027-02-28',
      status: 'draft'
    }),
    period({
      id: 'open-older',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-31',
      status: 'open'
    }),
    period({
      id: 'closed-past',
      dateFrom: '2026-08-01',
      dateTo: '2026-08-31'
    }),
    period({
      id: 'open-newer',
      dateFrom: '2026-10-10',
      dateTo: '2026-11-10',
      status: 'open'
    }),
    period({
      id: 'closed-future',
      dateFrom: '2027-01-01',
      dateTo: '2027-01-31'
    }),
    period({
      id: 'expired-open-status',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31',
      status: 'open',
      closesAt: new Date(Date.UTC(2026, 9, 14, 20)).toISOString()
    })
  ]

  const sorted = sortAvailabilityPeriodsForList(periods, {
    nowMs,
    todayDateKey
  })

  assert.deepEqual(sorted.map(item => item.id), [
    'open-newer',
    'open-older',
    'draft-future',
    'closed-future',
    'expired-open-status',
    'closed-past'
  ])
  assert.ok(
    sorted.findIndex(item => item.id === 'open-older') <
      sorted.findIndex(item => item.id === 'draft-future')
  )
  assert.deepEqual(periods.map(item => item.id), [
    'draft-future',
    'open-older',
    'closed-past',
    'open-newer',
    'closed-future',
    'expired-open-status'
  ])
})

test('równa data początku używa końca malejąco, a następnie stabilnego ID', () => {
  const sorted = sortAvailabilityPeriodsForList([
    period({
      id: 'same-b',
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30'
    }),
    period({
      id: 'same-a',
      dateFrom: '2026-09-01',
      dateTo: '2026-09-30'
    }),
    period({
      id: 'longer',
      dateFrom: '2026-09-01',
      dateTo: '2026-10-15'
    })
  ], {
    nowMs,
    todayDateKey
  })

  assert.deepEqual(sorted.map(item => item.id), [
    'longer',
    'same-a',
    'same-b'
  ])
})
