import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createGeneratorInputFixture,
  generateScheduleProposal
} from '../src/domain/scheduleGenerator/index.js'

const generatorEmployee = (id, overrides = {}) => ({
  id,
  fullNameSnapshot: id,
  active: true,
  positionAssignments: [{
    positionId: 'position-1',
    competencyStars: 5
  }],
  employmentProfileId: null,
  effectiveEmploymentRules: null,
  ...overrides
})

test('normalizacja odrzuca jednoznacznie usunięte rekordy ze skażonego snapshotu', () => {
  const input = createGeneratorInputFixture({
    employees: [
      generatorEmployee('current'),
      generatorEmployee('archived', { archived: true }),
      generatorEmployee('pending', { deletionPending: true }),
      generatorEmployee('deleted', { status: 'deleted' })
    ]
  })

  const result = generateScheduleProposal(input)
  assert.deepEqual(
    result.employeeSummaries.map(item => item.employeeId),
    ['current']
  )
})

test('prawidłowy historyczny snapshot pracownika pozostaje samowystarczalny', () => {
  const input = createGeneratorInputFixture({
    employees: [generatorEmployee('historical-snapshot', {
      fullNameSnapshot: 'Dawny Pracownik'
    })]
  })

  const result = generateScheduleProposal(input)
  assert.equal(result.assignments[0].employeeId, 'historical-snapshot')
  assert.equal(result.assignments[0].employeeNameSnapshot, 'Dawny Pracownik')
})
