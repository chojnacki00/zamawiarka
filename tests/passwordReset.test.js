import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  getPasswordLoginErrorMessage,
  getPasswordResetRequestErrorMessage,
  PASSWORD_RESET_SENT_MESSAGE,
  requestFirebasePasswordReset
} from '../src/utils/passwordReset.js'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('reset normalizuje e-mail i przekazuje bezpieczny adres powrotu do Firebase', async () => {
  const calls = []
  const authInstance = { languageCode: 'en' }
  const result = await requestFirebasePasswordReset({
    authInstance,
    email: '  User@Example.COM ',
    returnUrl: 'https://example.test/login',
    sendReset: async (...args) => calls.push(args)
  })

  assert.deepEqual(result, {
    requested: true,
    email: 'user@example.com'
  })
  assert.equal(authInstance.languageCode, 'pl')
  assert.deepEqual(calls, [[
    authInstance,
    'user@example.com',
    { url: 'https://example.test/login' }
  ]])
})

test('brak konta nie zmienia neutralnej odpowiedzi resetu', async () => {
  const result = await requestFirebasePasswordReset({
    authInstance: {},
    email: 'unknown@example.com',
    sendReset: async () => {
      const error = new Error('user not found')
      error.code = 'auth/user-not-found'
      throw error
    }
  })

  assert.equal(result.requested, true)
  assert.equal(PASSWORD_RESET_SENT_MESSAGE.includes('konto istnieje'), true)
})

test('reset i logowanie pokazują osobne polskie komunikaty ograniczeń Auth', () => {
  assert.equal(
    getPasswordResetRequestErrorMessage({ code: 'auth/too-many-requests' }),
    'Zbyt wiele prób. Odczekaj chwilę i spróbuj ponownie.'
  )
  assert.equal(
    getPasswordLoginErrorMessage({ code: 'auth/too-many-requests' }),
    'Zbyt wiele prób logowania. Odczekaj chwilę i spróbuj ponownie.'
  )
  assert.equal(
    getPasswordResetRequestErrorMessage({ code: 'auth/network-request-failed' }),
    'Brak połączenia z siecią. Sprawdź internet i spróbuj ponownie.'
  )
  assert.equal(
    getPasswordResetRequestErrorMessage({ code: 'auth/user-not-found' }),
    'Nie udało się wysłać instrukcji zmiany hasła. Spróbuj ponownie.'
  )
})

test('każda aktualna ścieżka logowania używa wspólnego resetu Firebase', async () => {
  for (const path of [
    'src/views/LoginView.vue',
    'src/views/ActivationView.vue',
    'src/views/RestaurantOwnerActivationView.vue'
  ]) {
    const source = await readSource(path)
    assert.match(source, /requestFirebasePasswordReset/)
    assert.match(source, /Nie pamiętam hasła|Nie pamiętasz hasła/)
  }
})
