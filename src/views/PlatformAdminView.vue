<template>
  <main class="admin-screen">
    <header class="admin-topbar">
      <div>
        <h1>Restauracje</h1>
        <p v-if="signedInEmail">Zalogowano jako <strong>{{ signedInEmail }}</strong></p>
      </div>
      <button class="logout-button" type="button" @click="openLogoutConfirmation">Wyloguj</button>
    </header>

    <details class="admin-card admin-help">
      <summary>Jak działa administracja restauracjami?</summary>
      <p>Utwórz restaurację i przekaż właścicielowi jednorazowy link. Właściciel sam zakłada konto lub loguje się do istniejącego i sam ustawia hasło.</p>
      <p><strong>Zablokuj restaurację</strong> odcina dostęp właściciela i pracowników, ale nie usuwa danych ani urządzeń. Po odblokowaniu wraca tylko dostęp, który nadal jest ważny.</p>
      <p>Restauracji nie można zablokować podczas przywracania lub odzyskiwania danych.</p>
    </details>

    <section class="admin-card create-card">
      <h2>Nowa restauracja</h2>
      <label>
        <span>Nazwa restauracji</span>
        <input v-model="form.name" maxlength="120" autocomplete="organization">
      </label>
      <label>
        <span>E-mail właściciela</span>
        <input v-model="form.ownerEmail" type="email" autocomplete="email" autocapitalize="none">
      </label>
      <button class="primary-button" type="button" :disabled="busy || !canCreate" @click="createRestaurant">
        Utwórz restaurację i zaproszenie
      </button>
    </section>

    <p v-if="message" class="message success">{{ message }}</p>
    <p v-if="errorMessage" class="message error">{{ errorMessage }}</p>

    <section class="restaurant-list" aria-live="polite">
      <p v-if="loading">Pobieranie restauracji…</p>
      <p v-else-if="!restaurants.length" class="empty">Nie ma jeszcze restauracji.</p>
      <article v-for="restaurant in restaurants" :key="restaurant.id" class="admin-card restaurant-card">
        <div class="restaurant-heading">
          <div>
            <h2>{{ restaurant.name }}</h2>
            <small>{{ restaurant.id }}</small>
          </div>
          <span class="status" :class="restaurant.status">{{ statusLabel(restaurant.status) }}</span>
        </div>

        <p v-if="restaurant.hasOwner" class="owner-state">Właściciel: aktywny</p>
        <p v-else-if="restaurant.ownerInvitation">
          Zaproszenie właściciela: {{ invitationStatusLabel(restaurant.ownerInvitation.status) }}
          <span v-if="restaurant.ownerInvitation.maskedEmail">— {{ restaurant.ownerInvitation.maskedEmail }}</span>
        </p>

        <div class="actions">
          <button
            v-if="!restaurant.hasOwner"
            class="secondary-button"
            type="button"
            :disabled="busy || restaurant.status === 'suspended'"
            @click="openResend(restaurant)"
          >Ponów zaproszenie</button>
          <button
            class="status-button"
            :class="restaurant.status === 'suspended' ? 'activate' : 'suspend'"
            type="button"
            :disabled="busy"
            @click="openStatusConfirmation(restaurant)"
          >{{ restaurant.status === 'suspended' ? 'Odblokuj restaurację' : 'Zablokuj restaurację' }}</button>
        </div>
      </article>
    </section>

    <div v-if="invitationUrl" class="dialog-overlay" role="presentation" @click.self="closeInvitation">
      <section class="dialog-card" role="dialog" aria-modal="true" aria-labelledby="owner-invitation-title">
        <button class="dialog-close" type="button" aria-label="Zamknij" @click="closeInvitation">×</button>
        <h2 id="owner-invitation-title">Zaproszenie właściciela</h2>
        <p>Przekaż właścicielowi ten link. Zaproszenie jest jednorazowe i wygasa.</p>
        <p class="invitation-expiry">Wygasa: <strong>{{ formatDateTime(invitationExpiresAt) }}</strong></p>
        <textarea :value="invitationUrl" readonly rows="4" @focus="$event.target.select()"></textarea>
        <button class="primary-button" type="button" @click="copyInvitation">Kopiuj link</button>
        <p v-if="copyMessage" class="copy-feedback" role="status">{{ copyMessage }}</p>
      </section>
    </div>

    <div v-if="resendRestaurant" class="dialog-overlay" role="presentation" @click.self="closeResend">
      <section class="dialog-card" role="dialog" aria-modal="true" aria-labelledby="resend-title">
        <button class="dialog-close" type="button" aria-label="Zamknij" @click="closeResend">×</button>
        <h2 id="resend-title">Ponów zaproszenie</h2>
        <p>Poprzednie niewykorzystane zaproszenie zostanie unieważnione.</p>
        <label><span>E-mail właściciela</span><input v-model="resendEmail" type="email" autocomplete="email"></label>
        <div class="dialog-actions">
          <button class="secondary-button" type="button" @click="closeResend">Anuluj</button>
          <button class="primary-button" type="button" :disabled="busy || !resendEmail.trim()" @click="resendInvitation">Ponów</button>
        </div>
      </section>
    </div>

    <div
      v-if="statusConfirmation"
      class="app-dialog-overlay"
      role="presentation"
      @click.self="closeStatusConfirmation"
    >
      <section
        class="app-dialog-card status-confirmation-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="restaurant-status-title"
        aria-describedby="restaurant-status-description"
      >
        <div class="app-dialog-title" id="restaurant-status-title">
          {{ statusConfirmation.suspended ? 'Zablokować restaurację?' : 'Odblokować restaurację?' }}
        </div>
        <p class="status-restaurant-name">{{ statusConfirmation.restaurant.name }}</p>
        <p id="restaurant-status-description">
          <template v-if="statusConfirmation.suspended">
            Właściciel i pracownicy utracą dostęp do restauracji. Dane, konta i urządzenia nie zostaną usunięte.
          </template>
          <template v-else>
            Dostęp wróci tylko osobom, których członkostwo, urządzenie i sesja nadal są ważne. Indywidualnie odebrany dostęp nie zostanie przywrócony.
          </template>
        </p>
        <p v-if="statusConfirmationError" class="dialog-error" role="alert">
          {{ statusConfirmationError }}
        </p>
        <div class="dialog-actions">
          <button
            class="secondary-button"
            type="button"
            :disabled="statusChangePending"
            @click="closeStatusConfirmation"
          >Anuluj</button>
          <button
            class="status-confirm-button"
            :class="statusConfirmation.suspended ? 'suspend' : 'activate'"
            type="button"
            :disabled="statusChangePending"
            @click="confirmStatusChange"
          >
            <span v-if="statusChangePending" class="button-spinner" aria-hidden="true"></span>
            {{ statusChangePending
              ? (statusConfirmation.suspended ? 'Blokowanie…' : 'Odblokowywanie…')
              : (statusConfirmation.suspended ? 'Zablokuj restaurację' : 'Odblokuj restaurację') }}
          </button>
        </div>
      </section>
    </div>

    <AppConfirmationDialog
      :open="logoutConfirmationOpen"
      title="Wylogować się?"
      message="Zakończysz sesję administratora aplikacji."
      confirm-label="Wyloguj się"
      pending-label="Wylogowywanie…"
      :pending="logoutPending"
      :error="logoutError"
      danger
      @cancel="closeLogoutConfirmation"
      @confirm="confirmLogout"
    />
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { signOut } from 'firebase/auth'
import { useRouter } from 'vue-router'
import { auth } from '../firebase.js'
import AppConfirmationDialog from '../components/common/AppConfirmationDialog.vue'
import { resolvePublicAppBaseUrl } from '../config/publicAppUrl.js'
import {
  createPlatformRestaurant,
  getPlatformAdministrationErrorMessage,
  listPlatformRestaurants,
  resendRestaurantOwnerInvitation,
  setPlatformRestaurantStatus
} from '../services/platformAdministration.js'
import { usePlatformAdminStore } from '../stores/platformAdminStore.js'

const router = useRouter()
const platformAdminStore = usePlatformAdminStore()
const restaurants = ref([])
const loading = ref(true)
const busy = ref(false)
const errorMessage = ref('')
const message = ref('')
const invitationUrl = ref('')
const invitationExpiresAt = ref('')
const copyMessage = ref('')
const resendRestaurant = ref(null)
const resendEmail = ref('')
const statusConfirmation = ref(null)
const statusConfirmationError = ref('')
const statusChangePending = ref(false)
const logoutConfirmationOpen = ref(false)
const logoutPending = ref(false)
const logoutError = ref('')
const form = ref({ name: '', ownerEmail: '' })
const signedInEmail = computed(() => String(auth.currentUser?.email || '').trim())

const canCreate = computed(() => (
  form.value.name.trim().length >= 2 &&
  form.value.ownerEmail.includes('@')
))

const statusLabel = status => ({
  active: 'Aktywna',
  preparing: 'Oczekuje na właściciela',
  suspended: 'Zablokowana'
}[status] || status)
const invitationStatusLabel = status => ({
  pending: 'Oczekuje na przyjęcie zaproszenia',
  accepted: 'Przyjęte',
  superseded: 'Zastąpione'
}[status] || status)
const formatDateTime = value => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'brak daty'
    : date.toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' })
}

const run = async action => {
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

const loadRestaurants = async ({ preserveFeedback = false } = {}) => {
  loading.value = true
  if (!preserveFeedback) {
    errorMessage.value = ''
    message.value = ''
  }
  try {
    const result = await listPlatformRestaurants()
    restaurants.value = result?.restaurants || []
  } catch (error) {
    errorMessage.value = getPlatformAdministrationErrorMessage(error)
  } finally {
    loading.value = false
  }
}

const createRestaurant = () => run(async () => {
  const result = await createPlatformRestaurant({
    name: form.value.name.trim(),
    ownerEmail: form.value.ownerEmail.trim(),
    baseUrl: resolvePublicAppBaseUrl()
  })
  invitationUrl.value = result.invitation.invitationUrl
  invitationExpiresAt.value = result.invitation.expiresAt
  copyMessage.value = ''
  form.value = { name: '', ownerEmail: '' }
  message.value = 'Restauracja i zaproszenie zostały przygotowane.'
  await loadRestaurants({ preserveFeedback: true })
})

const openResend = restaurant => {
  resendRestaurant.value = restaurant
  resendEmail.value = ''
}
const closeResend = () => {
  resendRestaurant.value = null
  resendEmail.value = ''
}
const resendInvitation = () => run(async () => {
  const result = await resendRestaurantOwnerInvitation({
    restaurantId: resendRestaurant.value.id,
    ownerEmail: resendEmail.value.trim(),
    baseUrl: resolvePublicAppBaseUrl()
  })
  invitationUrl.value = result.invitation.invitationUrl
  invitationExpiresAt.value = result.invitation.expiresAt
  copyMessage.value = ''
  closeResend()
  message.value = 'Poprzednie zaproszenie zostało zastąpione.'
  await loadRestaurants({ preserveFeedback: true })
})

const openStatusConfirmation = restaurant => {
  if (busy.value || statusChangePending.value) return
  statusConfirmationError.value = ''
  statusConfirmation.value = {
    restaurant,
    suspended: restaurant.status !== 'suspended'
  }
}

const closeStatusConfirmation = () => {
  if (statusChangePending.value) return
  statusConfirmation.value = null
  statusConfirmationError.value = ''
}

const confirmStatusChange = async () => {
  if (!statusConfirmation.value || statusChangePending.value) return

  const { restaurant, suspended } = statusConfirmation.value
  statusChangePending.value = true
  busy.value = true
  statusConfirmationError.value = ''
  message.value = ''
  errorMessage.value = ''
  try {
    await setPlatformRestaurantStatus({ restaurantId: restaurant.id, suspended })
    statusConfirmation.value = null
    message.value = suspended
      ? 'Restauracja została zablokowana.'
      : 'Restauracja została odblokowana.'
    await loadRestaurants({ preserveFeedback: true })
  } catch (error) {
    statusConfirmationError.value = getPlatformAdministrationErrorMessage(error)
  } finally {
    statusChangePending.value = false
    busy.value = false
  }
}

const copyInvitation = async () => {
  await navigator.clipboard.writeText(invitationUrl.value)
  copyMessage.value = 'Link skopiowany'
}
const closeInvitation = () => {
  invitationUrl.value = ''
  invitationExpiresAt.value = ''
  copyMessage.value = ''
}
const openLogoutConfirmation = () => {
  logoutError.value = ''
  logoutConfirmationOpen.value = true
}
const closeLogoutConfirmation = () => {
  if (!logoutPending.value) logoutConfirmationOpen.value = false
}
const confirmLogout = async () => {
  if (logoutPending.value) return
  logoutPending.value = true
  logoutError.value = ''
  try {
    await signOut(auth)
    platformAdminStore.clear()
    logoutConfirmationOpen.value = false
    await router.replace('/login')
  } catch (error) {
    logoutError.value = 'Nie udało się wylogować. Sprawdź połączenie i spróbuj ponownie.'
  } finally {
    logoutPending.value = false
  }
}

onMounted(loadRestaurants)
</script>

<style scoped>
.admin-screen { min-height: 100dvh; box-sizing: border-box; padding: max(16px, env(safe-area-inset-top)) 16px 32px; background: #f5f5f7; color: #111827; }
.admin-topbar { position: sticky; top: 0; z-index: 4; display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 900px; margin: 0 auto 16px; padding: 10px 0; background: #f5f5f7; }
.admin-topbar h1, .admin-card h2, .restaurant-heading h2, .dialog-card h2 { margin: 0; color: #0f172a; font-weight: 850; }
.admin-topbar p { margin: 3px 0 0; color: #475569; font-size: 13px; line-height: 1.35; }
.admin-card { width: 100%; max-width: 900px; margin: 0 auto 14px; box-sizing: border-box; padding: 18px; border: 1px solid #dbe4f0; border-radius: 20px; background: white; box-shadow: 0 8px 24px rgba(15, 23, 42, .06); }
.create-card { display: grid; gap: 14px; }
.admin-help summary { cursor: pointer; color: #174ea6; font-weight: 900; }
.admin-help p { margin: 12px 0 0; line-height: 1.45; }
label { display: grid; gap: 6px; font-weight: 700; }
input, textarea { width: 100%; box-sizing: border-box; min-height: 48px; padding: 11px 12px; border: 1px solid #b8c5d6; border-radius: 12px; font: inherit; }
.primary-button, .secondary-button, .status-button, .logout-button { min-height: 44px; padding: 10px 15px; border: 1px solid transparent; border-radius: 12px; font: inherit; font-weight: 800; cursor: pointer; }
.primary-button { color: white; background: #087f72; }
.secondary-button { color: #174ea6; border-color: #9bbcf1; background: #eef5ff; }
.logout-button { color: #b42318; border-color: #f4b4ae; background: #fff1f0; }
.status-button.suspend { color: #9f1239; border-color: #fda4af; background: #fff1f2; }
.status-button.activate { color: #166534; border-color: #86efac; background: #f0fdf4; }
button:disabled { opacity: .55; cursor: default; }
.restaurant-heading { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.restaurant-heading small { color: #64748b; word-break: break-all; }
.owner-state { color: #166534; font-weight: 800; }
.status { flex: 0 0 auto; padding: 6px 9px; border-radius: 999px; font-size: 12px; font-weight: 900; }
.status.active { color: #166534; background: #dcfce7; }
.status.preparing { color: #854d0e; background: #fef9c3; }
.status.suspended { color: #991b1b; background: #fee2e2; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px; }
.message { max-width: 900px; margin: 10px auto; padding: 12px; border-radius: 12px; }
.message.success { color: #166534; background: #dcfce7; }
.message.error { color: #991b1b; background: #fee2e2; }
.empty { text-align: center; color: #64748b; }
.dialog-overlay { position: fixed; inset: 0; z-index: 30; display: grid; place-items: center; padding: 16px; background: rgba(15, 23, 42, .48); }
.dialog-card { position: relative; width: min(100%, 480px); max-height: calc(100dvh - 32px); overflow-y: auto; box-sizing: border-box; padding: 22px; border-radius: 20px; background: white; }
.dialog-card > p { color: #475569; line-height: 1.45; }
.invitation-expiry { margin: 12px 0; padding: 10px 12px; border: 1px solid #bfdbfe; border-radius: 12px; background: #eff6ff; }
.copy-feedback { margin: 10px 0 0; color: #166534 !important; font-weight: 800; text-align: center; }
.dialog-close { position: absolute; top: 10px; right: 10px; width: 42px; height: 42px; border: none; border-radius: 50%; color: white; background: #ef4444; font-size: 28px; }
.dialog-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 16px; }
.status-confirmation-card { width: min(100%, 460px); text-align: left; }
.status-confirmation-card > p { color: #475569; line-height: 1.5; }
.status-restaurant-name { margin: 14px 0 8px; color: #0f172a !important; font-size: 18px; font-weight: 850; }
.dialog-error { padding: 11px 12px; border: 1px solid #fecaca; border-radius: 12px; color: #991b1b !important; background: #fef2f2; font-weight: 700; }
.status-confirm-button { display: inline-flex; min-height: 44px; align-items: center; justify-content: center; gap: 8px; padding: 10px 15px; border: 1px solid transparent; border-radius: 12px; font: inherit; font-weight: 800; }
.status-confirm-button.suspend { color: #fff; background: #dc2626; }
.status-confirm-button.activate { color: #fff; background: #15803d; }
.button-spinner { width: 17px; height: 17px; box-sizing: border-box; border: 2px solid rgba(255,255,255,.45); border-top-color: #fff; border-radius: 50%; animation: status-button-spin .8s linear infinite; }
@keyframes status-button-spin { to { transform: rotate(360deg); } }
@media (max-width: 420px) { .admin-topbar { align-items: flex-start; } .admin-topbar h1 { font-size: 29px; line-height: 1.15; } .actions > button, .dialog-actions > button { flex: 1 1 100%; } }
</style>
