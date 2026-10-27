const INVALID_LOGIN_CREDENTIAL_CODES = new Set([
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found'
])

export const getActivationErrorMessage = (
  error,
  { loginAttempt = false } = {}
) => {
  const code = String(error?.code || '')
  if (loginAttempt && INVALID_LOGIN_CREDENTIAL_CODES.has(code)) {
    return 'Nie udało się zalogować. Sprawdź hasło i spróbuj ponownie.'
  }
  if (INVALID_LOGIN_CREDENTIAL_CODES.has(code)) {
    return 'Nieprawidłowy e-mail lub hasło.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.'
  }
  if (
    code.includes('permission-denied') ||
    code.includes('unavailable') ||
    code.includes('network')
  ) {
    return 'Nie udało się potwierdzić zaproszenia. Odśwież widok i spróbuj ponownie.'
  }
  const message = String(error?.message || '')
  return message && !message.includes('Firebase')
    ? message
    : 'Nie udało się wykonać operacji. Spróbuj ponownie.'
}
