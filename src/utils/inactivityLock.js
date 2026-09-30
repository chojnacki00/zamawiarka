export const DEFAULT_INACTIVITY_LIMIT_MS = 10 * 60 * 1000

const toTimestamp = value => {
  const timestamp = Number(value)
  return Number.isFinite(timestamp) ? timestamp : Date.now()
}

export const createInactivityLockController = ({
  limitMs = DEFAULT_INACTIVITY_LIMIT_MS,
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
  isSessionActive = () => false,
  onLock = () => {},
  onDiagnostic = () => {}
} = {}) => {
  if (!Number.isFinite(limitMs) || limitMs <= 0) {
    throw new Error('Limit bezczynności musi być dodatnią liczbą milisekund.')
  }

  let timer = null
  let generation = 0
  let running = false
  let lastActivityAt = null
  let deadlineAt = null

  const getSnapshot = (reason = '') => ({
    reason,
    running,
    generation,
    lastActivityAt,
    deadlineAt,
    remainingMs: deadlineAt === null
      ? null
      : Math.max(0, deadlineAt - toTimestamp(now()))
  })

  const emitDiagnostic = (event, reason) => {
    onDiagnostic({ event, ...getSnapshot(reason) })
  }

  const invalidateTimer = () => {
    generation += 1
    if (timer !== null) cancel(timer)
    timer = null
  }

  const stop = ({ reason = 'session-inactive' } = {}) => {
    const shouldReport = running || timer !== null
    invalidateTimer()
    running = false
    lastActivityAt = null
    deadlineAt = null
    if (shouldReport) emitDiagnostic('stopped', reason)
  }

  const expireIfNeeded = reason => {
    if (!running || !isSessionActive()) {
      stop({ reason: 'session-inactive' })
      return false
    }

    const currentTime = toTimestamp(now())
    if (deadlineAt !== null && currentTime < deadlineAt) {
      armTimer()
      return false
    }

    invalidateTimer()
    running = false
    const snapshot = getSnapshot(reason)
    emitDiagnostic('lock-requested', reason)
    onLock({ reason: 'inactivity-limit', trigger: reason, snapshot })
    return true
  }

  const armTimer = () => {
    invalidateTimer()
    if (!running || deadlineAt === null) return

    const armedGeneration = generation
    const delay = Math.max(0, deadlineAt - toTimestamp(now()))
    timer = schedule(() => {
      if (armedGeneration !== generation) return
      timer = null
      expireIfNeeded('timer')
    }, delay)
  }

  const start = ({ reason = 'session-started', at = now() } = {}) => {
    if (!isSessionActive()) {
      stop({ reason: 'session-inactive' })
      return false
    }

    const timestamp = toTimestamp(at)
    running = true
    lastActivityAt = timestamp
    deadlineAt = timestamp + limitMs
    armTimer()
    emitDiagnostic('started', reason)
    return true
  }

  const recordActivity = ({ reason = 'activity', at = now() } = {}) => {
    if (!isSessionActive()) {
      stop({ reason: 'session-inactive' })
      return false
    }

    if (!running) return start({ reason, at })

    const timestamp = toTimestamp(at)
    lastActivityAt = timestamp
    deadlineAt = timestamp + limitMs
    armTimer()
    return true
  }

  const reconcile = ({ reason = 'lifecycle-resume' } = {}) => {
    if (!isSessionActive()) {
      stop({ reason: 'session-inactive' })
      return false
    }

    if (!running || lastActivityAt === null) {
      return start({ reason })
    }

    emitDiagnostic('lifecycle', reason)
    return expireIfNeeded(reason)
  }

  const noteLifecycle = ({ reason = 'lifecycle' } = {}) => {
    emitDiagnostic('lifecycle', reason)
  }

  return Object.freeze({
    getSnapshot,
    noteLifecycle,
    reconcile,
    recordActivity,
    start,
    stop
  })
}
