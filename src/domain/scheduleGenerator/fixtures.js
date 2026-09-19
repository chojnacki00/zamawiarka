import { GENERATOR_INPUT_VERSION } from './constants.js'

export const createGeneratorEmployeeFixture = (overrides = {}) => ({
  id: 'employee-1',
  fullNameSnapshot: 'Jan Kowalski',
  active: true,
  positionAssignments: [{
    positionId: 'position-1',
    competencyStars: 5
  }],
  employmentProfileId: 'profile-1',
  employmentPercentage: 100,
  effectiveEmploymentRules: {
    targetHours: { applies: true, amount: 40, unit: 'week' },
    targetTolerance: { applies: true, minusHours: 4, plusHours: 4 },
    settlementPeriod: {
      applies: true,
      amount: 1,
      unit: 'month',
      startDate: null
    },
    maximumDailyHours: { applies: true, hours: 12 },
    maximumWeeklyHours: { applies: true, hours: 48 },
    minimumRest: { applies: true, hours: 11 },
    minimumWeeklyRest: { applies: true, hours: 35 },
    maximumConsecutiveDays: { applies: false, days: 6 },
    weekendRotation: {
      applies: false,
      maxConsecutiveSaturdays: 1,
      maxConsecutiveSundays: 1
    },
    breaks: []
  },
  ...overrides
})

export const createGeneratorShiftFixture = (overrides = {}) => ({
  id: 'shift-1',
  positionId: 'position-1',
  positionNameSnapshot: 'Pizzer',
  from: '09:00',
  to: '17:00',
  employeeId: null,
  employeeNameSnapshot: null,
  assignmentSource: null,
  decision: null,
  warnings: [],
  ...overrides
})

export const createGeneratorInputFixture = (overrides = {}) => ({
  contractVersion: GENERATOR_INPUT_VERSION,
  schedule: {
    id: 'schedule-1',
    dateFrom: '2026-09-07',
    dateTo: '2026-09-13',
    workingRevision: 1
  },
  days: [{
    id: '2026-09-07',
    date: '2026-09-07',
    shifts: [createGeneratorShiftFixture()]
  }],
  employees: [createGeneratorEmployeeFixture()],
  positions: [{ id: 'position-1', name: 'Pizzer', active: true }],
  availabilityByDate: {},
  generatorSettings: {
    useEmploymentProfiles: true,
    profileRules: {
      targetHours: { mode: 'suggestion' },
      maximumDailyHours: { mode: 'hard' },
      maximumWeeklyHours: { mode: 'hard' },
      minimumRest: { mode: 'hard' },
      minimumWeeklyRest: { mode: 'suggestion' },
      maximumConsecutiveDays: { mode: 'suggestion' },
      weekendRotation: { mode: 'suggestion' },
      breaks: { mode: 'off' }
    },
    competenceStars: { enabled: true, minimumAutomaticStars: 2 }
  },
  history: {
    isContinuous: true,
    dateFrom: '2026-08-31',
    dateTo: '2026-09-06',
    days: []
  },
  engine: { version: 'foundation-1', deterministicSeed: 'fixture' },
  ...overrides
})
