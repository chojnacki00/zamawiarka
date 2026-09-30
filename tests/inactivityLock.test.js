import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createInactivityLockController,
  DEFAULT_INACTIVITY_LIMIT_MS
} from '../src/utils/inactivityLock.js'

const createHarness = () => {
  let currentTime = 0
  let active = true
  let nextTimerId = 1
  const timers = new Map()
  const cancelled = new Set()
  const locks = []
  const diagnostics = []

  const controller = createInactivityLockController({
    now: () => currentTime,
    schedule: callback => {
      const id = nextTimerId
      nextTimerId += 1
      timers.set(id, callback)
      return id
    },
    cancel: id => cancelled.add(id),
    isSessionActive: () => active,
    onLock: event => locks.push(event),
    onDiagnostic: event => diagnostics.push(event)
  })

  return {
    controller,
    locks,
    diagnostics,
    cancelled,
    getTimer: id => timers.get(id),
    latestTimer: () => timers.get(nextTimerId - 1),
    setActive: value => { active = value },
    setTime: value => { currentTime = value }
  }
}

test('aktywność odnawia termin blokady i unieważnia stary timer', () => {
  const harness = createHarness()
  harness.controller.start({ reason: 'session-ready' })
  const staleTimer = harness.getTimer(1)

  harness.setTime(4 * 60 * 1000)
  harness.controller.recordActivity({ reason: 'touchstart' })
  staleTimer()

  assert.equal(harness.locks.length, 0)
  assert.equal(
    harness.controller.getSnapshot().deadlineAt,
    4 * 60 * 1000 + DEFAULT_INACTIVITY_LIMIT_MS
  )
})

test('przekroczenie dziesięciu minut uruchamia blokadę dokładnie raz', () => {
  const harness = createHarness()
  harness.controller.start({ reason: 'session-ready' })

  harness.setTime(DEFAULT_INACTIVITY_LIMIT_MS)
  harness.latestTimer()()
  harness.latestTimer()()

  assert.equal(harness.locks.length, 1)
  assert.equal(harness.locks[0].reason, 'inactivity-limit')
  assert.equal(harness.locks[0].trigger, 'timer')
})

test('powrót z tła blokuje po realnym upływie limitu mimo wstrzymania timerów', () => {
  const harness = createHarness()
  harness.controller.start({ reason: 'session-ready' })
  harness.controller.noteLifecycle({ reason: 'visibility-hidden' })

  harness.setTime(DEFAULT_INACTIVITY_LIMIT_MS + 1)
  const locked = harness.controller.reconcile({
    reason: 'visibility-visible'
  })

  assert.equal(locked, true)
  assert.equal(harness.locks.length, 1)
  assert.equal(harness.locks[0].trigger, 'visibility-visible')
})

test('krótki pobyt w tle zachowuje pozostały czas bez blokady', () => {
  const harness = createHarness()
  harness.controller.start({ reason: 'session-ready' })
  harness.setTime(DEFAULT_INACTIVITY_LIMIT_MS - 1000)

  const locked = harness.controller.reconcile({ reason: 'pageshow' })

  assert.equal(locked, false)
  assert.equal(harness.locks.length, 0)
  assert.equal(harness.controller.getSnapshot().remainingMs, 1000)
})

test('zakończenie sesji zatrzymuje timer bez próby blokady', () => {
  const harness = createHarness()
  harness.controller.start({ reason: 'session-ready' })
  const timer = harness.latestTimer()
  harness.setActive(false)
  harness.controller.stop({ reason: 'session-ended' })
  timer()

  assert.equal(harness.locks.length, 0)
  assert.equal(harness.controller.getSnapshot().running, false)
})
