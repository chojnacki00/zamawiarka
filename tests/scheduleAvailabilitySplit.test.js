import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getAvailabilityEdgeSplitProposal,
  splitAndAssignRegularVacancy
} from '../src/utils/scheduleAvailabilitySplit.js'

const vacancy = (from = '09:00', to = '22:00') => ({
  id: 'waiter-slot',
  positionId: 'waiter',
  from,
  to,
  employeeId: null,
  assignmentSource: null
})

const partial = (timeFrom, timeTo) => ({
  type: 'partial',
  timeFrom,
  timeTo
})

test('proponuje drugą część, gdy dyspozycja obejmuje koniec zmiany', () => {
  assert.deepEqual(getAvailabilityEdgeSplitProposal({
    shift: vacancy('09:00', '00:00'),
    availabilityEntry: partial('15:00', '00:00')
  }), {
    assignedPart: 'second',
    boundaryTime: '15:00',
    employeePart: { from: '15:00', to: '00:00' },
    vacancyPart: { from: '09:00', to: '15:00' }
  })
})

test('proponuje pierwszą część, gdy dyspozycja obejmuje początek zmiany', () => {
  assert.deepEqual(getAvailabilityEdgeSplitProposal({
    shift: vacancy('09:00', '22:00'),
    availabilityEntry: partial('09:00', '16:00')
  }), {
    assignedPart: 'first',
    boundaryTime: '16:00',
    employeePart: { from: '09:00', to: '16:00' },
    vacancyPart: { from: '16:00', to: '22:00' }
  })
})

test('nie proponuje akcji dla pełnej, środkowej ani innej dyspozycji', () => {
  const shift = vacancy('09:00', '22:00')
  assert.equal(getAvailabilityEdgeSplitProposal({ shift, availabilityEntry: partial('09:00', '22:00') }), null)
  assert.equal(getAvailabilityEdgeSplitProposal({ shift, availabilityEntry: partial('12:00', '16:00') }), null)
  assert.equal(getAvailabilityEdgeSplitProposal({ shift, availabilityEntry: { type: 'preferred_off' } }), null)
})

test('obsługuje dopasowanie końca zmiany przechodzącej przez północ', () => {
  assert.deepEqual(getAvailabilityEdgeSplitProposal({
    shift: vacancy('22:00', '06:00'),
    availabilityEntry: partial('00:00', '06:00')
  }), {
    assignedPart: 'second',
    boundaryTime: '00:00',
    employeePart: { from: '00:00', to: '06:00' },
    vacancyPart: { from: '22:00', to: '00:00' }
  })
})

test('podział i przypisanie tworzą jedną obsadzoną część i jeden wakat', () => {
  const result = splitAndAssignRegularVacancy({
    shift: vacancy('09:00', '00:00'),
    boundaryTime: '14:00',
    assignedPart: 'second',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Julia Test',
    warnings: ['Dyspozycja 15:00–00:00 nie obejmuje całej zmiany.'],
    decision: { availabilityType: 'partial' }
  })

  assert.deepEqual(result.segments.map(segment => [
    segment.from,
    segment.to,
    segment.employeeId
  ]), [
    ['09:00', '14:00', null],
    ['14:00', '00:00', 'employee-1']
  ])
  assert.equal(result.assignedSegment.assignmentSource, 'MANUAL')
  assert.deepEqual(result.assignedSegment.warnings, [
    'Dyspozycja 15:00–00:00 nie obejmuje całej zmiany.'
  ])
  assert.equal(result.vacancySegment.employeeId, null)
})

test('błąd podziału nie zmienia pierwotnego wakatu', () => {
  const shift = vacancy('09:00', '22:00')
  const before = structuredClone(shift)

  assert.throws(() => splitAndAssignRegularVacancy({
    shift,
    boundaryTime: '09:00',
    assignedPart: 'first',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Julia Test'
  }), /dodatnią długość/u)
  assert.deepEqual(shift, before)
})

test('nie dzieli wakatu już obsadzonego ani wcześniej podzielonego', () => {
  assert.throws(() => splitAndAssignRegularVacancy({
    shift: { ...vacancy(), employeeId: 'employee-2' },
    boundaryTime: '16:00',
    assignedPart: 'first',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Julia Test'
  }), /usuń obsadę wakatu/u)

  assert.throws(() => splitAndAssignRegularVacancy({
    shift: {
      ...vacancy(),
      requirementId: 'existing-split',
      segmentIndex: 1,
      segmentCount: 2
    },
    boundaryTime: '16:00',
    assignedPart: 'first',
    employeeId: 'employee-1',
    employeeNameSnapshot: 'Julia Test'
  }), /już podzielony/u)
})
