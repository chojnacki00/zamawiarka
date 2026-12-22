export const TERMINAL_ACTIVATION_POLL_DELAYS_MS = Object.freeze([
  2_000,
  3_000,
  5_000,
  8_000,
  13_000,
  20_000,
  30_000
])

export const getTerminalActivationPollDelay = ({
  attempt,
  expiresAtMillis,
  nowMillis = Date.now()
}) => {
  const index = Math.min(
    Math.max(0, Number(attempt) || 0),
    TERMINAL_ACTIVATION_POLL_DELAYS_MS.length - 1
  )
  const delay = TERMINAL_ACTIVATION_POLL_DELAYS_MS[index]
  const expiration = Number(expiresAtMillis)

  if (!Number.isFinite(expiration) || expiration <= 0) return delay

  const remaining = expiration - Number(nowMillis)
  if (remaining <= 0) return null
  return Math.min(delay, remaining)
}
