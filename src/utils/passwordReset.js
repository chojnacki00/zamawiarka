import { sendPasswordResetEmail } from 'firebase/auth'

export const PASSWORD_RESET_SENT_MESSAGE =
  'Jeżeli konto istnieje, wysłaliśmy instrukcję zmiany hasła.'

const createPasswordResetError = (code, message) => {
  const error = new Error(message)
  error.code = code
  return error
}

export const requestFirebasePasswordReset = async ({
  authInstance,
  email,
  returnUrl,
  sendReset = sendPasswordResetEmail
} = {}) => {
  const normalizedEmail = String(email || '').trim().toLowerCase()
  if (!normalizedEmail) {
    throw createPasswordResetError(
      'password-reset/missing-email',
      'Wpisz e-mail, na który wysłać instrukcję.'
    )
  }

  if (authInstance) authInstance.languageCode = 'pl'

  try {
    const settings = String(returnUrl || '').trim()
      ? { url: String(returnUrl).trim() }
      : undefined
    await sendReset(authInstance, normalizedEmail, settings)
  } catch (error) {
    // Starszy projekt bez ochrony przed enumeracją może nadal zwracać ten kod.
    // Dla użytkownika wynik musi pozostać taki sam jak dla istniejącego konta.
    if (String(error?.code || '') === 'auth/user-not-found') {
      return { requested: true, email: normalizedEmail }
    }
    throw error
  }

  return { requested: true, email: normalizedEmail }
}

export const getPasswordResetRequestErrorMessage = error => {
  const code = String(error?.code || '')

  if (code === 'password-reset/missing-email') {
    return 'Wpisz e-mail, na który wysłać instrukcję.'
  }
  if (code === 'auth/invalid-email') {
    return 'Wpisz prawidłowy adres e-mail.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.'
  }
  if (
    code === 'auth/network-request-failed' ||
    code === 'auth/unavailable'
  ) {
    return 'Brak połączenia z siecią. Sprawdź internet i spróbuj ponownie.'
  }
  if (
    code === 'auth/unauthorized-continue-uri' ||
    code === 'auth/invalid-continue-uri' ||
    code === 'auth/missing-continue-uri'
  ) {
    return 'Adres powrotu aplikacji nie jest dozwolony. Skontaktuj się z administratorem.'
  }

  return 'Nie udało się wysłać instrukcji zmiany hasła. Spróbuj ponownie.'
}

export const getPasswordLoginErrorMessage = error => {
  const code = String(error?.code || '')
  if (code === 'auth/too-many-requests') {
    return 'Zbyt wiele prób logowania. Odczekaj chwilę i spróbuj ponownie.'
  }
  if (code === 'auth/network-request-failed') {
    return 'Brak połączenia z siecią. Sprawdź internet i spróbuj ponownie.'
  }
  return 'Nie udało się zalogować. Sprawdź e-mail i hasło.'
}
