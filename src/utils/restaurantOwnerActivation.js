const normalizeErrorCode = error => String(error?.code || '').toLowerCase()

export const isRestaurantOwnerActivationRetryable = error => {
  const code = normalizeErrorCode(error)
  if (!code) return true

  return ![
    'deadline-exceeded',
    'failed-precondition',
    'invalid-argument',
    'not-found',
    'permission-denied'
  ].some(fragment => code.includes(fragment))
}

export const createRestaurantOwnerActivationAttempt = ({
  acceptInvitation,
  initializeSession
}) => {
  let pending = null

  const activate = ({ user, token }) => {
    if (pending) return pending

    pending = (async () => {
      await user.reload()
      if (!user.emailVerified) {
        return { activated: false, reason: 'email-not-verified' }
      }

      await user.getIdToken(true)
      await acceptInvitation(token)
      await initializeSession(user)
      return { activated: true, reason: null }
    })().finally(() => {
      pending = null
    })

    return pending
  }

  return {
    activate,
    isPending: () => Boolean(pending)
  }
}
