<template>
  <main class="activation-screen">
    <BackupOperationProgressOverlay
      v-if="loading || activationInProgress"
      message="Sprawdzamy zaproszenie…"
    />
    <section class="activation-card">
      <div class="brand-mark">GM</div>
      <h1>Aktywacja właściciela</h1>

      <p v-if="loading" class="loading-placeholder">Sprawdzamy zaproszenie…</p>
      <template v-else-if="invitation">
        <div class="summary">
          <strong>{{ invitation.restaurantName }}</strong>
          <span>Zaproszenie dla: {{ invitation.maskedEmail }}</span>
          <span>Ważne do: {{ formatDate(invitation.expiresAt) }}</span>
        </div>

        <template v-if="step === 'choice'">
          <p>Zaloguj się istniejącym kontem albo utwórz nowe. Hasło ustawiasz samodzielnie.</p>
          <label><span>E-mail</span><input v-model="email" type="email" autocomplete="email" autocapitalize="none"></label>
          <button class="primary-button" type="button" :disabled="busy || !email" @click="step = 'login'">Mam już konto</button>
          <button class="secondary-button" type="button" :disabled="busy || !email" @click="step = 'register'">Utwórz konto</button>
        </template>

        <template v-else-if="step === 'login'">
          <label><span>Hasło</span><input v-model="password" type="password" autocomplete="current-password"></label>
          <button class="primary-button" type="button" :disabled="busy || !password" @click="login">Zaloguj i przyjmij zaproszenie</button>
          <button class="secondary-button" type="button" :disabled="busy" @click="resetPassword">Nie pamiętam hasła</button>
          <button class="back-button" type="button" :disabled="busy" @click="back">Wstecz</button>
        </template>

        <template v-else-if="step === 'register'">
          <label><span>Hasło</span><input v-model="password" type="password" autocomplete="new-password" @input="passwordError = ''"></label>
          <label><span>Powtórz hasło</span><input v-model="passwordConfirmation" type="password" autocomplete="new-password" @input="passwordError = ''"></label>
          <PasswordRequirements :password="password" />
          <p v-if="passwordError" class="field-error">{{ passwordError }}</p>
          <button class="primary-button" type="button" :disabled="busy || !passwordMeetsRequirements(password) || password !== passwordConfirmation" @click="register">Utwórz konto</button>
          <button class="back-button" type="button" :disabled="busy" @click="back">Wstecz</button>
        </template>

        <template v-else-if="step === 'verify'">
          <h2>Potwierdź adres e-mail</h2>
          <p>Otwórz wiadomość wysłaną na <strong>{{ email }}</strong>, potwierdź adres i wróć tutaj.</p>
          <button
            v-if="!activationFailed || activationRetryable"
            class="primary-button"
            type="button"
            :disabled="busy || activationInProgress"
            @click="checkVerification"
          >
            {{ activationFailed ? 'Spróbuj ponownie' : 'Sprawdź zaproszenie' }}
          </button>
          <button class="secondary-button" type="button" :disabled="busy" @click="resendVerification">Wyślij wiadomość ponownie</button>
        </template>

        <template v-else-if="step === 'success'">
          <div class="activation-success" role="status" aria-live="polite">
            <h2>Dostęp został aktywowany</h2>
            <p>Restauracja jest gotowa do użycia na tym koncie.</p>
          </div>
          <button class="primary-button" type="button" @click="goToApplication">
            Przejdź do aplikacji
          </button>
        </template>
      </template>

      <p v-if="message" class="success-message">{{ message }}</p>
      <p v-if="errorMessage" class="error-message">{{ errorMessage }}</p>
    </section>
  </main>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword
} from 'firebase/auth'
import { auth, authPersistenceReady } from '../firebase.js'
import { useAccountSessionStore } from '../stores/accountSessionStore.js'
import BackupOperationProgressOverlay from '../components/common/BackupOperationProgressOverlay.vue'
import PasswordRequirements from '../components/common/PasswordRequirements.vue'
import {
  acceptRestaurantOwnerInvitation,
  getPlatformAdministrationErrorMessage,
  getRestaurantOwnerInvitation
} from '../services/platformAdministration.js'
import {
  createRestaurantOwnerActivationAttempt,
  isRestaurantOwnerActivationRetryable
} from '../utils/restaurantOwnerActivation.js'
import {
  passwordMeetsRequirements
} from '../utils/passwordRequirements.js'
import { validateActivationPasswords } from '../utils/activationFlow.js'
import {
  buildRestaurantOwnerActivationUrl
} from '../config/publicAppUrl.js'
import {
  getPasswordLoginErrorMessage,
  getPasswordResetRequestErrorMessage,
  PASSWORD_RESET_SENT_MESSAGE,
  requestFirebasePasswordReset
} from '../utils/passwordReset.js'

const route = useRoute()
const router = useRouter()
const sessionStore = useAccountSessionStore()
const token = String(route.query.t || '').trim()
const invitation = ref(null)
const loading = ref(true)
const busy = ref(false)
const activationInProgress = ref(false)
const activationFailed = ref(false)
const activationRetryable = ref(true)
const step = ref('choice')
const email = ref('')
const password = ref('')
const passwordConfirmation = ref('')
const passwordError = ref('')
const message = ref('')
const errorMessage = ref('')

const activationAttempt = createRestaurantOwnerActivationAttempt({
  acceptInvitation: acceptRestaurantOwnerInvitation,
  initializeSession: user => sessionStore.initializeForUser(user, { force: true })
})

const formatDate = value => {
  const date = value?.toDate?.() || new Date(value)
  return Number.isNaN(date.getTime()) ? 'brak daty' : date.toLocaleString('pl-PL')
}

const run = async action => {
  if (busy.value) return null
  busy.value = true
  errorMessage.value = ''
  message.value = ''
  try {
    return await action()
  } catch (error) {
    errorMessage.value = getPlatformAdministrationErrorMessage(error)
    return null
  } finally {
    busy.value = false
  }
}

const activateOwner = async (user, { reportUnverified = true } = {}) => {
  if (activationInProgress.value || activationAttempt.isPending()) return null

  activationInProgress.value = true
  busy.value = true
  activationFailed.value = false
  activationRetryable.value = true
  errorMessage.value = ''
  message.value = ''

  try {
    const result = await activationAttempt.activate({ user, token })
    if (!result.activated) {
      step.value = 'verify'
      if (reportUnverified) {
        const error = new Error('Adres e-mail nie jest jeszcze potwierdzony.')
        error.code = 'owner-activation/email-not-verified'
        throw error
      }
      return result
    }

    step.value = 'success'
    password.value = ''
    passwordConfirmation.value = ''
    return result
  } catch (error) {
    activationFailed.value = true
    activationRetryable.value = isRestaurantOwnerActivationRetryable(error)
    errorMessage.value = getPlatformAdministrationErrorMessage(error)
    return null
  } finally {
    activationInProgress.value = false
    busy.value = false
  }
}

const login = () => run(async () => {
  try {
    await authPersistenceReady
    const credential = await signInWithEmailAndPassword(
      auth,
      email.value.trim().toLowerCase(),
      password.value
    )
    if (credential.user.emailVerified) await activateOwner(credential.user)
    else step.value = 'verify'
  } catch (error) {
    const loginError = new Error(getPasswordLoginErrorMessage(error))
    loginError.code = error?.code || 'auth/login-failed'
    throw loginError
  }
})

const resetPassword = async () => {
  if (busy.value) return
  busy.value = true
  errorMessage.value = ''
  message.value = ''
  try {
    await requestFirebasePasswordReset({
      authInstance: auth,
      email: email.value,
      returnUrl: buildRestaurantOwnerActivationUrl({ token })
    })
    password.value = ''
    message.value = PASSWORD_RESET_SENT_MESSAGE
  } catch (error) {
    errorMessage.value = getPasswordResetRequestErrorMessage(error)
  } finally {
    busy.value = false
  }
}

const register = () => run(async () => {
  passwordError.value = validateActivationPasswords({
    password: password.value,
    confirmation: passwordConfirmation.value
  })
  if (passwordError.value) return
  await authPersistenceReady
  const credential = await createUserWithEmailAndPassword(
    auth,
    email.value.trim().toLowerCase(),
    password.value
  )
  auth.languageCode = 'pl'
  await sendEmailVerification(credential.user)
  password.value = ''
  passwordConfirmation.value = ''
  step.value = 'verify'
  message.value = 'Wysłaliśmy wiadomość weryfikacyjną.'
})

const checkVerification = async () => {
  if (!auth.currentUser) {
    errorMessage.value = 'Zaloguj się ponownie.'
    activationFailed.value = true
    activationRetryable.value = false
    return
  }
  await activateOwner(auth.currentUser)
}

const resendVerification = () => run(async () => {
  if (!auth.currentUser) throw new Error('Zaloguj się ponownie.')
  auth.languageCode = 'pl'
  await sendEmailVerification(auth.currentUser)
  message.value = 'Wysłaliśmy wiadomość ponownie.'
})

const back = () => {
  password.value = ''
  passwordConfirmation.value = ''
  passwordError.value = ''
  errorMessage.value = ''
  activationFailed.value = false
  activationRetryable.value = true
  step.value = 'choice'
}

const goToApplication = () => router.replace('/')

onMounted(async () => {
  if (!token) {
    errorMessage.value = 'Brak tokenu zaproszenia.'
    loading.value = false
    return
  }
  const result = await run(() => getRestaurantOwnerInvitation(token))
  invitation.value = result
  if (auth.currentUser?.email) email.value = auth.currentUser.email
  loading.value = false
  if (result && auth.currentUser) {
    await activateOwner(auth.currentUser, { reportUnverified: false })
  }
})
</script>

<style scoped>
.activation-screen { min-height: 100dvh; display: grid; place-items: center; box-sizing: border-box; padding: max(18px, env(safe-area-inset-top)) 18px 24px; background: #f5f5f7; }
.activation-card { width: min(100%, 460px); box-sizing: border-box; padding: 24px; border: 1px solid #dbe4f0; border-radius: 24px; background: white; color: #0f172a; box-shadow: 0 12px 32px rgba(15, 23, 42, .1); }
.brand-mark { display: grid; width: 58px; height: 58px; place-items: center; margin: 0 auto; border-radius: 18px; color: white; background: #087f72; font-weight: 900; }
h1, h2 { color: #0f172a; font-weight: 850; text-align: center; }
h1 { margin: 18px 0; font-size: clamp(25px, 7vw, 36px); line-height: 1.16; letter-spacing: -.02em; white-space: normal; word-break: normal; overflow-wrap: normal; }
.summary { display: grid; gap: 4px; margin: 16px 0; padding: 14px; border-radius: 14px; background: #eef7ff; }
label { display: grid; gap: 6px; margin: 14px 0; font-weight: 700; }
input { width: 100%; min-height: 48px; box-sizing: border-box; padding: 10px 12px; border: 1px solid #b8c5d6; border-radius: 12px; font: inherit; }
button { width: 100%; min-height: 48px; margin-top: 10px; border-radius: 12px; font: inherit; font-weight: 800; }
.primary-button { border: none; color: white; background: #087f72; }
.secondary-button, .back-button { border: 1px solid #9bbcf1; color: #174ea6; background: #eef5ff; }
.success-message, .error-message { margin-top: 14px; padding: 11px; border-radius: 12px; }
.field-error { margin: 10px 0 0; color: #991b1b; font-size: 13px; }
.success-message { color: #166534; background: #dcfce7; }
.error-message { color: #991b1b; background: #fee2e2; }
.activation-success { margin: 18px 0 6px; padding: 16px; border: 1px solid #86efac; border-radius: 16px; color: #166534; background: #f0fdf4; text-align: center; }
.activation-success h2 { margin: 0 0 8px; color: #166534; }
.activation-success p { margin: 0; }
.loading-placeholder { min-height: 48px; color: #475569; text-align: center; }
@media (max-width: 360px) {
  .activation-screen { padding-right: 12px; padding-left: 12px; }
  .activation-card { padding: 20px 16px; }
  h1 { font-size: 25px; }
}
</style>
