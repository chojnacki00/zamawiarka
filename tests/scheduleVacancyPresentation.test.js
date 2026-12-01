import test from 'node:test'
import assert from 'node:assert/strict'
import { sortEmployeeVacancyOptions } from '../src/utils/scheduleVacancyPresentation.js'

const option = ({
  id,
  positionId = 'waiter',
  from,
  to,
  rank = 0,
  requirementId = null,
  requirementFrom = null,
  requirementTo = null,
  segmentIndex = null,
  segmentCount = null
}) => ({
  shift: {
    id,
    positionId,
    from,
    to,
    requirementId,
    requirementFrom,
    requirementTo,
    segmentIndex,
    segmentCount
  },
  candidate: { rank }
})

const compareCandidates = (first, second) => first.rank - second.rank
const ids = options => options.map(item => item.shift.id)

test('części tej samej podzielonej zmiany sąsiadują i zachowują kolejność godzinową', () => {
  const options = [
    option({
      id: 'waiter-split__segment_2', from: '16:00', to: '22:00', rank: 2,
      requirementId: 'waiter-split', requirementFrom: '09:00', requirementTo: '22:00',
      segmentIndex: 2, segmentCount: 2
    }),
    option({ id: 'cook-independent', positionId: 'cook', from: '12:00', to: '20:00', rank: 1 }),
    option({
      id: 'waiter-split__segment_1', from: '09:00', to: '16:00', rank: 0,
      requirementId: 'waiter-split', requirementFrom: '09:00', requirementTo: '22:00',
      segmentIndex: 1, segmentCount: 2
    })
  ]

  assert.deepEqual(ids(sortEmployeeVacancyOptions(options, compareCandidates)), [
    'waiter-split__segment_1',
    'waiter-split__segment_2',
    'cook-independent'
  ])
})

test('niezależne wakaty tego samego stanowiska nie są grupowane', () => {
  const options = [
    option({ id: 'waiter-late', from: '16:00', to: '22:00', rank: 0 }),
    option({ id: 'cook-between', positionId: 'cook', from: '12:00', to: '18:00', rank: 1 }),
    option({ id: 'waiter-early', from: '09:00', to: '16:00', rank: 2 })
  ]

  assert.deepEqual(ids(sortEmployeeVacancyOptions(options, compareCandidates)), [
    'waiter-late',
    'cook-between',
    'waiter-early'
  ])
})

test('części zmiany przez północ są sortowane względem początku całej zmiany', () => {
  const common = {
    requirementId: 'overnight',
    requirementFrom: '22:00',
    requirementTo: '06:00',
    segmentCount: 3
  }
  const options = [
    option({ id: 'overnight-3', from: '02:00', to: '06:00', segmentIndex: 3, ...common }),
    option({ id: 'overnight-1', from: '22:00', to: '00:00', segmentIndex: 1, ...common }),
    option({ id: 'overnight-2', from: '00:00', to: '02:00', segmentIndex: 2, ...common })
  ]

  assert.deepEqual(ids(sortEmployeeVacancyOptions(options, compareCandidates)), [
    'overnight-1',
    'overnight-2',
    'overnight-3'
  ])
})

test('ponownie podzielone części o wspólnym requirementId pozostają w jednym stabilnym bloku', () => {
  const common = {
    requirementId: 'resplit',
    requirementFrom: '09:00',
    requirementTo: '22:00',
    segmentCount: 3
  }
  const options = [
    option({ id: 'resplit-b', from: '12:00', to: '16:00', rank: 3, segmentIndex: 2, ...common }),
    option({ id: 'other', from: '10:00', to: '14:00', rank: 1 }),
    option({ id: 'resplit-c', from: '16:00', to: '22:00', rank: 2, segmentIndex: 3, ...common }),
    option({ id: 'resplit-a', from: '09:00', to: '12:00', rank: 0, segmentIndex: 1, ...common })
  ]

  const first = sortEmployeeVacancyOptions(options, compareCandidates)
  const refreshed = sortEmployeeVacancyOptions([...options].reverse(), compareCandidates)

  assert.deepEqual(ids(first), ['resplit-a', 'resplit-b', 'resplit-c', 'other'])
  assert.deepEqual(ids(refreshed), ids(first))
})
