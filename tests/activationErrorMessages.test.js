import assert from 'node:assert/strict'
import test from 'node:test'
import { getActivationErrorMessage } from '../src/utils/activationErrorMessages.js'

test('etap hasła aktywacji nie sugeruje błędnego adresu e-mail', () => {
  for (const code of [
    'auth/invalid-credential',
    'auth/wrong-password',
    'auth/user-not-found'
  ]) {
    assert.equal(
      getActivationErrorMessage({ code }, { loginAttempt: true }),
      'Nie udało się zalogować. Sprawdź hasło i spróbuj ponownie.'
    )
  }

  assert.equal(
    getActivationErrorMessage({ code: 'auth/invalid-credential' }),
    'Nieprawidłowy e-mail lub hasło.'
  )
})

test('etap hasła zachowuje osobne komunikaty pozostałych błędów', () => {
  assert.equal(
    getActivationErrorMessage(
      { code: 'auth/too-many-requests' },
      { loginAttempt: true }
    ),
    'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.'
  )
  assert.equal(
    getActivationErrorMessage(
      { code: 'auth/network-request-failed' },
      { loginAttempt: true }
    ),
    'Nie udało się potwierdzić zaproszenia. Odśwież widok i spróbuj ponownie.'
  )
  assert.equal(
    getActivationErrorMessage(
      {
        code: 'activation/invitation-expired',
        message: 'Zaproszenie wygasło.'
      },
      { loginAttempt: true }
    ),
    'Zaproszenie wygasło.'
  )
})
