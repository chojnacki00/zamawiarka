<template>
  <main
    class="pin-lock-screen"
    :class="{
      'work-time-pin-screen': workTimePinVisualMode,
      'qr-pin-screen': qrPinVisualMode
    }"
  >
    <section
      class="pin-lock-card"
      :class="{
        'work-time-pin-mode': workTimePinVisualMode,
        'qr-pin-mode': qrPinVisualMode
      }"
      aria-labelledby="pin-lock-title"
    >
      <button
        class="device-settings-button"
        type="button"
        :disabled="isBusy"
        aria-label="Ustawienia urządzenia"
        title="Ustawienia urządzenia"
        @click="openSettings"
      >
        <SettingsGearIcon />
      </button>

      <div
        class="brand-mark"
        :class="{
          'work-time-clock-mark': shortcutMode === 'work-time-pin',
          'qr-code-mark': shortcutMode === 'display-qr'
        }"
        aria-hidden="true"
      >
        <svg v-if="shortcutMode === 'work-time-pin'" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
        <svg v-else-if="shortcutMode === 'display-qr'" viewBox="0 0 24 24">
          <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"></path>
          <path d="M14 14h2v2h-2zM18 14h2v4h-2zM14 18h4v2h-4zM18 18h2v2h-2z"></path>
        </svg>
        <span v-else>GM</span>
      </div>
      <p class="app-name">GastroManager</p>
      <h1 id="pin-lock-title" :class="{ 'pin-mode-title': workTimePinVisualMode || qrPinVisualMode }">{{ pinScreenTitle }}</h1>
      <p v-if="displayName" class="employee-name">{{ displayName }}</p>

      <div
        class="pin-dots"
        role="status"
        :aria-label="`Wpisano ${pin.length} z 4 cyfr PIN-u`"
      >
        <span
          v-for="index in 4"
          :key="index"
          :class="{ filled: pin.length >= index }"
        ></span>
      </div>

      <p v-if="errorMessage" class="pin-message error-message" role="alert">
        {{ errorMessage }}
      </p>
      <p v-else class="pin-message" aria-live="polite">
        {{ isBusy ? 'Sprawdzanie…' : 'PIN działa tylko na tym urządzeniu.' }}
      </p>

      <div class="pin-keypad" aria-label="Klawiatura PIN">
        <button
          v-for="digit in digits"
          :key="digit"
          class="pin-key"
          type="button"
          :disabled="keypadDisabled"
          :aria-label="`Cyfra ${digit}`"
          @click="addDigit(digit)"
        >
          {{ digit }}
        </button>
        <button
          class="pin-key pin-key-secondary"
          type="button"
          :disabled="keypadDisabled || !pin"
          aria-label="Usuń ostatnią cyfrę"
          @click="removeDigit"
        >
          ⌫
        </button>
        <button
          class="pin-key"
          type="button"
          :disabled="keypadDisabled"
          aria-label="Cyfra 0"
          @click="addDigit(0)"
        >
          0
        </button>
        <button
          class="pin-key pin-key-submit"
          type="button"
          :disabled="keypadDisabled || pin.length !== 4"
          :aria-label="shortcutMode === 'work-time-pin' ? 'Potwierdź PIN dla rejestracji czasu pracy' : 'Odblokuj aplikację'"
          @click="submitPin"
        >
          ➜
        </button>
      </div>

      <div v-if="shortcutContext?.canUseWorkTime && !shortcutMode" class="pin-shortcuts" aria-label="Szybkie działania Czasu pracy">
        <button type="button" :disabled="keypadDisabled" @click="openWorkTimeShortcut">
          <span aria-hidden="true">◷</span>
          Start/Stop
        </button>
        <button v-if="shortcutContext.canDisplayWorkTimeQr" type="button" :disabled="keypadDisabled" @click="requestQrDisplayShortcut">
          <span aria-hidden="true">▦</span>
          Pokaż QR
        </button>
      </div>
      <button v-if="shortcutMode && !isBusy" class="pin-shortcut-cancel" type="button" @click="cancelShortcut">Wróć do logowania</button>

    </section>

    <WorkTimeQrScanner
      v-if="isShortcutScannerOpen"
      :restaurant-id="sessionStore.currentRestaurantId || ''"
      @cancel="cancelShortcut"
      @scanned="acceptShortcutQr"
    />

    <div v-if="isShortcutQrVisible" class="pin-shortcut-overlay">
      <section class="pin-shortcut-panel" role="dialog" aria-modal="true" aria-label="Kod QR Czasu pracy">
        <button class="pin-shortcut-close" type="button" aria-label="Zamknij kod QR" @click="cancelShortcut">×</button>
        <WorkTimeQrDisplay
          :restaurant-id="sessionStore.currentRestaurantId || ''"
          :restaurant-name="shortcutContext?.restaurantName || ''"
        />
      </section>
    </div>

    <AppConfirmationDialog
      :open="quickConfirmation !== null"
      :title="quickConfirmation === 'start' ? 'Rozpocząć pracę?' : 'Zakończyć pracę?'"
      :message="quickConfirmationMessage"
      :confirm-label="quickConfirmation === 'start' ? 'Rozpocznij pracę' : 'Zakończ pracę'"
      :pending-label="quickConfirmation === 'start' ? 'Rozpoczynanie…' : 'Kończenie…'"
      :pending="isBusy"
      :error="quickError"
      @cancel="cancelShortcut"
      @confirm="confirmQuickOperation"
    >
      <WorkTimeActionBadge :action="quickConfirmation || 'start'" />
      <label v-if="quickConfirmation === 'start'" class="quick-description">Opis zmiany <span>(opcjonalnie)</span><textarea v-model="quickDescription" maxlength="200" :disabled="isBusy"></textarea></label>
    </AppConfirmationDialog>

    <div
      v-if="shortcutSuccessOpen"
      class="shortcut-success-overlay"
      role="status"
      aria-live="polite"
    >
      <section class="shortcut-success-dialog" aria-label="Gotowe">
        <span class="shortcut-success-icon" aria-hidden="true">✓</span>
        <strong>Gotowe</strong>
      </section>
    </div>

    <div
      v-if="isSettingsOpen"
      class="device-settings-overlay"
      @click.self="closeSettings"
    >
      <aside
        class="device-settings-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="device-settings-title"
      >
        <header>
          <button
            v-if="settingsSection !== 'list'"
            class="panel-back-button"
            type="button"
            aria-label="Wróć do ustawień urządzenia"
            @click="settingsSection = 'list'"
          >←</button>
          <h2 id="device-settings-title">
            {{ settingsSection === 'notifications' ? 'Powiadomienia' : 'Ustawienia urządzenia' }}
          </h2>
          <button
            class="panel-close-button"
            type="button"
            aria-label="Zamknij ustawienia urządzenia"
            @click="closeSettings"
          >×</button>
        </header>
        <nav
          v-if="settingsSection === 'list'"
          class="settings-menu"
          aria-label="Ustawienia urządzenia"
        >
          <button
            v-if="sessionStore.currentMembership?.role === 'employee'"
            type="button"
            class="settings-menu-item"
            @click="settingsSection = 'notifications'"
          >
            <span class="settings-menu-icon notifications" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
              </svg>
            </span>
            <span>Powiadomienia</span>
            <span class="settings-menu-chevron" aria-hidden="true">›</span>
          </button>
          <button
            type="button"
            class="settings-menu-item danger"
            @click="openDisconnectConfirmation"
          >
            <span class="settings-menu-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M10 7V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-2" />
                <path d="M15 12H3m4-4-4 4 4 4" />
              </svg>
            </span>
            <span>Odłącz urządzenie</span>
            <span class="settings-menu-chevron" aria-hidden="true">›</span>
          </button>
        </nav>
        <DeviceNotificationSetting
          v-if="sessionStore.currentMembership?.role === 'employee' && settingsSection === 'notifications'"
        />
      </aside>
    </div>

    <div
      v-if="isDisconnectConfirmationOpen"
      class="disconnect-dialog-overlay"
      @click.self="closeDisconnectConfirmation"
    >
      <section
        class="disconnect-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="disconnect-dialog-title"
        aria-describedby="disconnect-dialog-description"
      >
        <h2 id="disconnect-dialog-title">Odłączyć urządzenie?</h2>
        <p id="disconnect-dialog-description">
          Lokalny PIN zostanie usunięty, a urządzenie zniknie z listy urządzeń
          pracownika. Ponowne korzystanie z aplikacji na tym urządzeniu będzie
          wymagało nowego zaproszenia od managera.
        </p>
        <p v-if="disconnectError" class="disconnect-error" role="alert">
          {{ disconnectError }}
        </p>
        <div class="disconnect-dialog-actions">
          <button
            type="button"
            :disabled="isBusy"
            @click="closeDisconnectConfirmation"
          >Anuluj</button>
          <button
            class="confirm-disconnect-button"
            type="button"
            :disabled="isBusy"
            @click="confirmDisconnectCurrentDevice"
          >{{ isBusy ? 'Odłączanie…' : 'Odłącz urządzenie' }}</button>
        </div>
      </section>
    </div>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import DeviceNotificationSetting from '../components/DeviceNotificationSetting.vue'
import AppConfirmationDialog from '../components/common/AppConfirmationDialog.vue'
import SettingsGearIcon from '../components/common/SettingsGearIcon.vue'
import WorkTimeQrDisplay from '../components/workTime/WorkTimeQrDisplay.vue'
import WorkTimeQrScanner from '../components/workTime/WorkTimeQrScanner.vue'
import WorkTimeActionBadge from '../components/workTime/WorkTimeActionBadge.vue'
import { useAccountSessionStore } from '../stores/accountSessionStore.js'
import {
  endOwnWorkTime,
  getOwnWorkTimeState,
  getWorkTimeShortcutContext,
  startOwnWorkTime
} from '../services/workTime.js'
import { resumeNotificationRouteAfterPin } from '../utils/notificationNavigation.js'
import {
  appendLocalPinDigit,
  getLocalPinAccessMessage,
  LOCAL_PIN_ACCESS_FAILURES,
  removeLocalPinDigit
} from '../utils/localPinAccess.js'
import { createWorkTimeRequestId, getWorkTimeErrorMessage } from '../utils/workTime.js'
import { resolveWorkTimeShortcutMethod } from '../utils/workTimeQr.js'

const router = useRouter()
const sessionStore = useAccountSessionStore()
const digits = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9])
const pin = ref('')
const isBusy = ref(false)
const isSettingsOpen = ref(false)
const settingsSection = ref('list')
const isDisconnectConfirmationOpen = ref(false)
const disconnectError = ref('')
const errorMessage = ref('')
const retryUntil = ref(0)
const retrySeconds = ref(0)
const shortcutContext = ref(null)
const shortcutMode = ref(null)
const isShortcutScannerOpen = ref(false)
const isShortcutQrVisible = ref(false)
const quickConfirmation = ref(null)
const quickOpenEntry = ref(null)
const quickQrCredential = ref('')
const quickDescription = ref('')
const quickError = ref('')
const quickRequest = ref(null)
const shortcutSuccessOpen = ref(false)
let retryTimer = null
let shortcutRefreshTimer = null
let shortcutContextGeneration = 0
let shortcutSuccessTimer = null

const displayName = computed(() => sessionStore.pinLockDisplayName)
const workTimePinVisualMode = computed(() => Boolean(
  shortcutMode.value === 'work-time-pin' ||
  (quickConfirmation.value && !quickQrCredential.value)
))
const qrPinVisualMode = computed(() => shortcutMode.value === 'display-qr')
const pinScreenTitle = computed(() => shortcutMode.value
  ? shortcutMode.value === 'work-time-pin'
    ? 'Wpisz PIN, aby zarejestrować wejście lub wyjście'
    : 'Wpisz PIN, aby wyświetlić kod QR'
  : 'Wpisz 4-cyfrowy PIN'
)
const quickConfirmationMessage = computed(() => {
  const action = quickConfirmation.value === 'start'
    ? 'Rozpoczęcie'
    : 'Zakończenie'
  const employeeName = shortcutContext.value?.employeeName || displayName.value || 'pracownika'
  return `${action} pracy osoby ${employeeName} zostanie zapisane z aktualnym czasem serwera.`
})
const accessIsBlocked = computed(() => Boolean(
  sessionStore.pinAccessFailure &&
  sessionStore.pinAccessFailure !== LOCAL_PIN_ACCESS_FAILURES.LOCAL_PIN_MISMATCH
))
const keypadDisabled = computed(() => (
  isBusy.value ||
  isSettingsOpen.value ||
  isDisconnectConfirmationOpen.value ||
  quickConfirmation.value !== null ||
  shortcutSuccessOpen.value ||
  isShortcutScannerOpen.value ||
  isShortcutQrVisible.value ||
  retrySeconds.value > 0 ||
  accessIsBlocked.value
))

const clearRetryTimer = () => {
  if (retryTimer) clearInterval(retryTimer)
  retryTimer = null
}

const updateRetryCounter = () => {
  retrySeconds.value = Math.max(
    0,
    Math.ceil((retryUntil.value - Date.now()) / 1000)
  )
  if (retrySeconds.value === 0) {
    clearRetryTimer()
    errorMessage.value = ''
  } else {
    errorMessage.value = `Spróbuj ponownie za ${retrySeconds.value} s.`
  }
}

const startRetryCounter = retryAfterMs => {
  clearRetryTimer()
  retryUntil.value = Date.now() + Math.max(0, Number(retryAfterMs) || 0)
  updateRetryCounter()
  retryTimer = setInterval(updateRetryCounter, 250)
}

const hideShortcutSuccess = () => {
  if (shortcutSuccessTimer !== null) {
    clearTimeout(shortcutSuccessTimer)
    shortcutSuccessTimer = null
  }
  shortcutSuccessOpen.value = false
}

const showShortcutSuccess = () => {
  hideShortcutSuccess()
  shortcutSuccessOpen.value = true
  shortcutSuccessTimer = setTimeout(() => {
    shortcutSuccessTimer = null
    shortcutSuccessOpen.value = false
  }, 2000)
}

const shortcutIsOpen = () => Boolean(
  shortcutMode.value ||
  isShortcutScannerOpen.value ||
  isShortcutQrVisible.value ||
  quickConfirmation.value
)

const reconcileShortcutMethod = context => {
  if (!shortcutIsOpen()) return
  const method = resolveWorkTimeShortcutMethod(context)
  if (method === 'unavailable') {
    clearQuickState()
    errorMessage.value = 'Nie masz już dostępu do rejestracji Czasu pracy.'
    return
  }
  if (isShortcutQrVisible.value) {
    if (context?.canDisplayWorkTimeQr !== true) {
      clearQuickState()
      errorMessage.value = 'Nie masz już uprawnienia do wyświetlania kodu QR.'
    }
    return
  }
  if (method === 'pin' && isShortcutScannerOpen.value) {
    isShortcutScannerOpen.value = false
    shortcutMode.value = 'work-time-pin'
    quickQrCredential.value = ''
    pin.value = ''
    errorMessage.value = 'Uprawnienia zostały zaktualizowane. Potwierdź operację PIN-em.'
    return
  }
  if (
    method === 'qr' &&
    !quickQrCredential.value &&
    (shortcutMode.value === 'work-time-pin' || quickConfirmation.value)
  ) {
    shortcutMode.value = null
    quickConfirmation.value = null
    quickOpenEntry.value = null
    quickRequest.value = null
    pin.value = ''
    isShortcutScannerOpen.value = true
    errorMessage.value = 'Uprawnienia zostały zaktualizowane. Zeskanuj kod QR.'
  }
}

const loadShortcutContext = async ({ reconcile = false } = {}) => {
  const requestGeneration = ++shortcutContextGeneration
  const restaurantId = String(sessionStore.currentRestaurantId || '').trim()
  if (!restaurantId || sessionStore.currentMembership?.role !== 'employee') {
    shortcutContext.value = null
    if (reconcile) reconcileShortcutMethod(null)
    return null
  }
  try {
    const context = await getWorkTimeShortcutContext(restaurantId)
    if (requestGeneration !== shortcutContextGeneration) return shortcutContext.value
    shortcutContext.value = context
    if (reconcile) reconcileShortcutMethod(context)
    return context
  } catch (error) {
    if (requestGeneration !== shortcutContextGeneration) return shortcutContext.value
    shortcutContext.value = null
    if (reconcile && shortcutIsOpen()) {
      clearQuickState()
      errorMessage.value = getWorkTimeErrorMessage(error)
    }
    return null
  }
}

const clearQuickState = () => {
  shortcutMode.value = null
  isShortcutScannerOpen.value = false
  isShortcutQrVisible.value = false
  quickConfirmation.value = null
  quickOpenEntry.value = null
  quickQrCredential.value = ''
  quickDescription.value = ''
  quickError.value = ''
  quickRequest.value = null
  pin.value = ''
}

const cancelShortcut = () => {
  if (isBusy.value) return
  clearQuickState()
  errorMessage.value = ''
}

const prepareQuickOperation = async qrCredential => {
  const restaurantId = String(sessionStore.currentRestaurantId || '').trim()
  if (!restaurantId) return
  isBusy.value = true
  errorMessage.value = ''
  quickError.value = ''
  try {
    const state = await getOwnWorkTimeState(restaurantId)
    quickOpenEntry.value = state?.openEntry || null
    quickQrCredential.value = String(qrCredential || '')
    quickConfirmation.value = quickOpenEntry.value ? 'end' : 'start'
    quickRequest.value = null
  } catch (error) {
    clearQuickState()
    errorMessage.value = getWorkTimeErrorMessage(error)
  } finally {
    isBusy.value = false
  }
}

const openWorkTimeShortcut = async () => {
  if (isBusy.value) return
  isBusy.value = true
  hideShortcutSuccess()
  errorMessage.value = ''
  try {
    const context = await loadShortcutContext()
    const method = resolveWorkTimeShortcutMethod(context)
    if (method === 'pin') {
      shortcutMode.value = 'work-time-pin'
      pin.value = ''
      return
    }
    if (method === 'qr') {
      isShortcutScannerOpen.value = true
      return
    }
    errorMessage.value = 'Nie udało się potwierdzić dostępu do Czasu pracy.'
  } finally {
    isBusy.value = false
  }
}

const requestQrDisplayShortcut = async () => {
  if (isBusy.value) return
  isBusy.value = true
  hideShortcutSuccess()
  errorMessage.value = ''
  try {
    const context = await loadShortcutContext()
    if (context?.canDisplayWorkTimeQr !== true) {
      errorMessage.value = 'Nie udało się potwierdzić uprawnienia do wyświetlania kodu QR.'
      return
    }
    shortcutMode.value = 'display-qr'
    pin.value = ''
  } finally {
    isBusy.value = false
  }
}

const acceptShortcutQr = credential => {
  isShortcutScannerOpen.value = false
  void prepareQuickOperation(credential)
}

const submitShortcutPin = async () => {
  isBusy.value = true
  errorMessage.value = ''
  try {
    const context = await loadShortcutContext()
    if (shortcutMode.value === 'display-qr') {
      if (context?.canDisplayWorkTimeQr !== true) {
        pin.value = ''
        shortcutMode.value = null
        errorMessage.value = 'Nie udało się potwierdzić uprawnienia do wyświetlania kodu QR.'
        return
      }
      const result = await sessionStore.verifyLocalPinForShortcut(pin.value)
      pin.value = ''
      if (result.ok) {
        shortcutMode.value = null
        isShortcutQrVisible.value = true
        return
      }
      if (result.blocked) {
        startRetryCounter(result.retryAfterMs)
        return
      }
      errorMessage.value = result.reason
        ? getLocalPinAccessMessage(result.reason)
        : result.missing
          ? 'Na tym urządzeniu nie znaleziono lokalnego PIN-u.'
          : 'Nieprawidłowy PIN.'
      return
    }
    const method = resolveWorkTimeShortcutMethod(context)
    if (method !== 'pin') {
      pin.value = ''
      shortcutMode.value = null
      if (method === 'qr') {
        isShortcutScannerOpen.value = true
        errorMessage.value = 'Uprawnienia zostały zaktualizowane. Zeskanuj kod QR.'
      } else {
        errorMessage.value = 'Nie udało się potwierdzić dostępu do Czasu pracy.'
      }
      return
    }
    const result = await sessionStore.verifyLocalPinForShortcut(pin.value)
    pin.value = ''
    if (result.ok) {
      shortcutMode.value = null
      await prepareQuickOperation(null)
      return
    }
    if (result.blocked) {
      startRetryCounter(result.retryAfterMs)
      return
    }
    errorMessage.value = result.reason
      ? getLocalPinAccessMessage(result.reason)
      : result.missing
        ? 'Na tym urządzeniu nie znaleziono lokalnego PIN-u.'
        : 'Nieprawidłowy PIN.'
  } catch (error) {
    pin.value = ''
    errorMessage.value = 'Nie udało się potwierdzić PIN-u. Spróbuj ponownie.'
  } finally {
    isBusy.value = false
  }
}

const confirmQuickOperation = async () => {
  if (isBusy.value || !quickConfirmation.value) return
  const restaurantId = String(sessionStore.currentRestaurantId || '').trim()
  const action = quickConfirmation.value
  const entryId = quickOpenEntry.value?.id || null
  const sameRequest = quickRequest.value?.action === action &&
    quickRequest.value?.entryId === entryId
  const requestId = sameRequest
    ? quickRequest.value.requestId
    : createWorkTimeRequestId()
  quickRequest.value = { action, entryId, requestId }
  isBusy.value = true
  quickError.value = ''
  try {
    const context = await loadShortcutContext()
    const method = resolveWorkTimeShortcutMethod(context)
    if (method === 'unavailable') {
      throw new Error('Nie udało się potwierdzić dostępu do Czasu pracy.')
    }
    if (method === 'qr' && !quickQrCredential.value) {
      quickConfirmation.value = null
      quickOpenEntry.value = null
      quickRequest.value = null
      isShortcutScannerOpen.value = true
      errorMessage.value = 'Uprawnienia zostały zaktualizowane. Zeskanuj kod QR.'
      return
    }
    if (action === 'start') {
      await startOwnWorkTime({
        restaurantId,
        requestId,
        description: quickDescription.value.trim() || null,
        qrCredential: quickQrCredential.value || null
      })
    } else {
      await endOwnWorkTime({
        restaurantId,
        requestId,
        entryId,
        expectedRevision: quickOpenEntry.value?.revision ?? null,
        qrCredential: quickQrCredential.value || null
      })
    }
    clearQuickState()
    showShortcutSuccess()
    await loadShortcutContext()
  } catch (error) {
    quickError.value = getWorkTimeErrorMessage(error)
    try {
      const state = await getOwnWorkTimeState(restaurantId)
      quickOpenEntry.value = state?.openEntry || null
    } catch {}
  } finally {
    isBusy.value = false
  }
}

const addDigit = digit => {
  if (keypadDisabled.value) return
  errorMessage.value = ''
  pin.value = appendLocalPinDigit(pin.value, digit)
}

const removeDigit = () => {
  if (keypadDisabled.value) return
  errorMessage.value = ''
  pin.value = removeLocalPinDigit(pin.value)
}

const submitPin = async () => {
  if (keypadDisabled.value || pin.value.length !== 4) return

  if (shortcutMode.value) {
    await submitShortcutPin()
    return
  }

  isBusy.value = true
  errorMessage.value = ''
  try {
    const result = await sessionStore.unlockWithLocalPin(pin.value)
    pin.value = ''

    if (result.ok) {
      await resumeNotificationRouteAfterPin({
        router,
        authUid: sessionStore.authUser?.uid,
        restaurantId: sessionStore.currentRestaurantId
      })
      return
    }

    if (result.blocked) {
      startRetryCounter(result.retryAfterMs)
      return
    }

    if (result.reason) {
      errorMessage.value = getLocalPinAccessMessage(result.reason)
      if (!sessionStore.isPinLocked) await router.replace('/konto')
      return
    }

    errorMessage.value = result.missing
      ? 'Na tym urządzeniu nie znaleziono lokalnego PIN-u.'
      : 'Nieprawidłowy PIN.'
  } catch (error) {
    pin.value = ''
    console.error(
      'Nie udało się odblokować aplikacji:',
      error?.code || 'local-pin/unlock-failed'
    )
    errorMessage.value = 'Nie udało się odblokować aplikacji. Spróbuj ponownie.'
  } finally {
    isBusy.value = false
  }
}

const openSettings = () => {
  settingsSection.value = 'list'
  isSettingsOpen.value = true
}

const closeSettings = () => {
  if (isBusy.value) return
  isSettingsOpen.value = false
  settingsSection.value = 'list'
}

const openDisconnectConfirmation = () => {
  isSettingsOpen.value = false
  disconnectError.value = ''
  isDisconnectConfirmationOpen.value = true
}

const closeDisconnectConfirmation = () => {
  if (isBusy.value) return
  disconnectError.value = ''
  isDisconnectConfirmationOpen.value = false
}

const confirmDisconnectCurrentDevice = async () => {
  if (isBusy.value || !isDisconnectConfirmationOpen.value) return

  isBusy.value = true
  pin.value = ''
  disconnectError.value = ''
  try {
    await sessionStore.disconnectCurrentDevice()
    isDisconnectConfirmationOpen.value = false
    await router.replace('/login')
  } catch (error) {
    console.error(
      'Nie udało się odłączyć bieżącego urządzenia:',
      error?.code || 'local-pin/disconnect-failed'
    )
    disconnectError.value =
      'Nie udało się odłączyć urządzenia. Spróbuj ponownie.'
  } finally {
    isBusy.value = false
  }
}

const handleKeyboard = event => {
  if (event.key === 'Escape') {
    if (
      shortcutMode.value ||
      isShortcutScannerOpen.value ||
      isShortcutQrVisible.value ||
      quickConfirmation.value
    ) {
      event.preventDefault()
      cancelShortcut()
    } else if (isDisconnectConfirmationOpen.value) {
      event.preventDefault()
      closeDisconnectConfirmation()
    } else if (isSettingsOpen.value) {
      event.preventDefault()
      if (settingsSection.value !== 'list') settingsSection.value = 'list'
      else closeSettings()
    }
    return
  }
  if (isSettingsOpen.value || isDisconnectConfirmationOpen.value) return
  if (/^\d$/.test(event.key)) {
    event.preventDefault()
    addDigit(event.key)
    return
  }
  if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault()
    removeDigit()
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    void submitPin()
  }
}

const refreshOpenShortcutAccess = () => {
  if (
    !shortcutIsOpen() ||
    isBusy.value ||
    (typeof document !== 'undefined' && document.visibilityState === 'hidden')
  ) return
  void loadShortcutContext({ reconcile: true })
}

const handleShortcutVisibility = () => {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    refreshOpenShortcutAccess()
  }
}

onMounted(() => {
  if (sessionStore.pinAccessFailure) {
    errorMessage.value = getLocalPinAccessMessage(
      sessionStore.pinAccessFailure
    )
  }
  void loadShortcutContext()
  shortcutRefreshTimer = setInterval(refreshOpenShortcutAccess, 5000)
  window.addEventListener('keydown', handleKeyboard)
  window.addEventListener('focus', refreshOpenShortcutAccess)
  window.addEventListener('pageshow', refreshOpenShortcutAccess)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleShortcutVisibility)
  }
})
onBeforeUnmount(() => {
  shortcutContextGeneration += 1
  window.removeEventListener('keydown', handleKeyboard)
  window.removeEventListener('focus', refreshOpenShortcutAccess)
  window.removeEventListener('pageshow', refreshOpenShortcutAccess)
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleShortcutVisibility)
  }
  if (shortcutRefreshTimer) clearInterval(shortcutRefreshTimer)
  shortcutRefreshTimer = null
  hideShortcutSuccess()
  clearRetryTimer()
  clearQuickState()
  shortcutContext.value = null
  pin.value = ''
})
</script>

<style scoped>
.pin-lock-screen {
  min-height: 100dvh;
  display: flex;
  box-sizing: border-box;
  justify-content: center;
  overflow-y: auto;
  padding: max(18px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(18px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  background: linear-gradient(180deg, #f8faff 0%, #eef3f9 100%);
}
.pin-lock-screen.work-time-pin-screen { background: linear-gradient(180deg, #e8f2ff 0%, #dbeafe 100%); }
.pin-lock-screen.qr-pin-screen { background: linear-gradient(180deg, #f3e8ff 0%, #e9d5ff 100%); }
.pin-lock-card {
  position: relative;
  display: grid;
  width: min(420px, 100%);
  min-height: calc(100dvh - max(36px, env(safe-area-inset-top)) - max(36px, env(safe-area-inset-bottom)));
  box-sizing: border-box;
  align-content: center;
  justify-items: center;
  padding: 24px 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.device-settings-button { position: absolute; top: 12px; right: 12px; display: grid; width: 46px; height: 46px; place-items: center; padding: 0; border: 0; border-radius: 50%; color: #64748b; background: transparent; cursor: pointer; touch-action: manipulation; }
.device-settings-button svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.device-settings-button:active:not(:disabled) { color: #0f172a; background: #eef2f7; transform: scale(.95); }
.device-settings-button:focus-visible, .panel-close-button:focus-visible, .panel-back-button:focus-visible, .settings-menu-item:focus-visible, .disconnect-dialog-actions button:focus-visible { outline: 3px solid rgba(0, 122, 255, .28); outline-offset: 2px; }
.device-settings-button:disabled { opacity: .4; }
.brand-mark { display: grid; width: 54px; height: 54px; place-items: center; border-radius: 16px; color: #fff; background: #007aff; font-size: 15px; font-weight: 900; box-shadow: 0 8px 20px rgba(0, 122, 255, .24); }
.work-time-clock-mark, .qr-code-mark { width: 96px; height: 96px; border-radius: 27px; }
.work-time-clock-mark { background: #2563eb; box-shadow: 0 11px 26px rgba(37, 99, 235, .28); }
.work-time-clock-mark svg { width: 62px; height: 62px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.qr-code-mark { background: #7c3aed; box-shadow: 0 11px 26px rgba(109, 40, 217, .28); }
.qr-code-mark svg { width: 62px; height: 62px; fill: currentColor; stroke: none; }
.app-name { margin: 12px 0 0; color: #64748b; font-size: 13px; font-weight: 800; letter-spacing: .04em; }
h1 { margin: 8px 0 0; color: #111827; font-size: clamp(22px, 7vw, 28px); line-height: 1.2; text-align: center; }
.pin-mode-title { max-width: 330px; font-size: clamp(17px, 5.2vw, 21px); line-height: 1.25; }
.employee-name { margin: 7px 0 0; color: #475569; font-size: 15px; font-weight: 700; text-align: center; }
.pin-dots { display: flex; justify-content: center; gap: 16px; min-height: 22px; margin: 27px 0 18px; }
.pin-dots span { width: 17px; height: 17px; box-sizing: border-box; border: 2px solid #cbd5e1; border-radius: 50%; background: #fff; transition: transform .12s ease, border-color .12s ease, background .12s ease; }
.pin-dots span.filled { border-color: #007aff; background: #007aff; transform: scale(1.08); }
.pin-message { min-height: 21px; margin: 0 0 18px; color: #64748b; font-size: 13px; line-height: 1.45; text-align: center; }
.error-message { color: #b91c1c; font-weight: 700; }
.pin-keypad { display: grid; width: min(330px, 100%); grid-template-columns: repeat(3, 1fr); gap: 13px; }
.pin-key { display: grid; min-width: 0; height: clamp(64px, 18vw, 76px); place-items: center; padding: 0; border: 1px solid #d8e0ea; border-radius: 21px; color: #111827; background: #fff; box-shadow: 0 5px 13px rgba(15, 23, 42, .07); font-size: 25px; font-weight: 800; cursor: pointer; touch-action: manipulation; transition: transform .1s ease, background .1s ease, box-shadow .1s ease; }
.pin-key:active:not(:disabled) { background: #eef5ff; box-shadow: 0 2px 7px rgba(15, 23, 42, .08); transform: scale(.95); }
.pin-key:focus-visible { outline: 3px solid rgba(0, 122, 255, .28); outline-offset: 2px; }
.pin-key-secondary { color: #475569; background: #f8fafc; font-size: 22px; }
.pin-key-submit { border-color: #007aff; color: #fff; background: #007aff; }
.work-time-pin-mode .pin-dots span.filled { border-color: #2563eb; background: #2563eb; }
.work-time-pin-mode .pin-key { border-color: #60a5fa; color: #172554; background: #bfdbfe; box-shadow: 0 6px 15px rgba(30, 64, 175, .18); }
.work-time-pin-mode .pin-key:active:not(:disabled) { background: #93c5fd; }
.work-time-pin-mode .pin-key-secondary { color: #1e3a8a; background: #93c5fd; }
.work-time-pin-mode .pin-key-submit { border-color: #1d4ed8; color: #fff; background: #1d4ed8; }
.work-time-pin-mode .pin-key:focus-visible { outline-color: rgba(37, 99, 235, .36); }
.qr-pin-mode .pin-dots span.filled { border-color: #7c3aed; background: #7c3aed; }
.qr-pin-mode .pin-key { border-color: #a78bfa; color: #2e1065; background: #ddd6fe; box-shadow: 0 6px 15px rgba(91, 33, 182, .18); }
.qr-pin-mode .pin-key:active:not(:disabled) { background: #c4b5fd; }
.qr-pin-mode .pin-key-secondary { color: #4c1d95; background: #c4b5fd; }
.qr-pin-mode .pin-key-submit { border-color: #7c3aed; color: #fff; background: #7c3aed; }
.qr-pin-mode .pin-key:focus-visible { outline-color: rgba(124, 58, 237, .4); }
.pin-key:disabled { opacity: .4; cursor: default; }
.pin-shortcuts{display:grid;width:min(330px,100%);grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:16px}.pin-shortcuts button{display:flex;min-width:0;min-height:48px;align-items:center;justify-content:center;gap:8px;padding:8px 10px;border:1px solid #bfdbfe;border-radius:14px;color:#1d4ed8;background:#eff6ff;font-size:14px;font-weight:850}.pin-shortcuts button:only-child{grid-column:1/-1}.pin-shortcuts button span{font-size:21px}.pin-shortcuts button:focus-visible,.pin-shortcut-cancel:focus-visible,.pin-shortcut-close:focus-visible{outline:3px solid rgba(0,122,255,.28);outline-offset:2px}.pin-shortcut-cancel{min-height:44px;margin-top:14px;padding:0 16px;border:0;border-radius:12px;color:#475569;background:#e2e8f0;font-weight:800}.pin-shortcut-overlay{position:fixed;z-index:5000;inset:0;display:grid;place-items:center;box-sizing:border-box;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:rgba(15,23,42,.58);backdrop-filter:blur(4px)}.pin-shortcut-panel{position:relative;width:min(100%,560px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:12px;border-radius:24px;background:#fff}.pin-shortcut-close{position:sticky;z-index:2;top:0;float:right;width:42px;height:42px;margin:0 0 -42px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:25px;font-weight:900}.quick-description{display:grid;gap:7px;color:#334155;font-size:13px;font-weight:850;text-align:left}.quick-description span{font-weight:650}.quick-description textarea{width:100%;min-height:74px;box-sizing:border-box;padding:10px;border:1px solid #cbd5e1;border-radius:12px;font:inherit}
.shortcut-success-overlay{position:fixed;z-index:6100;inset:0;display:grid;place-items:center;box-sizing:border-box;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom));background:rgba(15,23,42,.22)}.shortcut-success-dialog{display:grid;width:min(280px,100%);justify-items:center;gap:10px;box-sizing:border-box;padding:22px 18px;border:1px solid #bbf7d0;border-radius:20px;color:#166534;background:#f0fdf4;box-shadow:0 22px 55px rgba(15,23,42,.2);text-align:center}.shortcut-success-dialog strong{font-size:19px}.shortcut-success-icon{display:grid;width:44px;height:44px;place-items:center;border-radius:50%;color:#fff;background:#22c55e;font-size:26px;font-weight:900}
.device-settings-overlay, .disconnect-dialog-overlay { position: fixed; z-index: 5000; inset: 0; display: flex; box-sizing: border-box; padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom)); background: rgba(15, 23, 42, .3); }
.device-settings-overlay { align-items: flex-start; justify-content: flex-end; }
.device-settings-panel { width: min(360px, 100%); box-sizing: border-box; padding: 17px; border: 1px solid rgba(148, 163, 184, .3); border-radius: 20px; background: #fff; box-shadow: 0 20px 50px rgba(15, 23, 42, .2); }
.device-settings-panel header { display: flex; align-items: center; gap: 9px; }
.device-settings-panel h2, .disconnect-dialog h2 { flex: 1; margin: 0; color: #111827; font-size: 19px; }
.panel-close-button { display: grid; width: 42px; height: 42px; flex: 0 0 auto; place-items: center; padding: 0; border: 0; border-radius: 50%; color: #fff; background: #ef4444; font-size: 25px; line-height: 1; cursor: pointer; }
.panel-back-button { display: grid; width: 42px; height: 42px; place-items: center; padding: 0; border: 0; border-radius: 50%; color: #2563eb; background: #eff6ff; font-size: 23px; font-weight: 800; cursor: pointer; }
.settings-menu { display: grid; gap: 10px; margin-top: 16px; }
.settings-menu-item { display: grid; width: 100%; min-height: 62px; grid-template-columns: 42px 1fr auto; gap: 12px; align-items: center; padding: 9px 11px; border: 1px solid #dbe3ef; border-radius: 15px; color: #0f172a; background: #f8fafc; font-size: 15px; font-weight: 800; text-align: left; cursor: pointer; }
.settings-menu-icon { display: grid; width: 40px; height: 40px; place-items: center; border-radius: 12px; color: #fff; background: #dc2626; }
.settings-menu-icon.notifications { background: #2563eb; }
.settings-menu-icon svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
.settings-menu-chevron { color: #64748b; font-size: 27px; font-weight: 500; line-height: 1; }
.settings-menu-item.danger { color: #991b1b; border-color: #fecaca; background: #fff7f7; }
.disconnect-dialog-overlay { align-items: center; justify-content: center; }
.disconnect-dialog { width: min(420px, 100%); box-sizing: border-box; padding: 22px; border-radius: 22px; background: #fff; box-shadow: 0 24px 65px rgba(15, 23, 42, .25); }
.disconnect-dialog p { margin: 13px 0 0; color: #475569; font-size: 14px; line-height: 1.55; }
.disconnect-dialog .disconnect-error { color: #b91c1c; font-weight: 700; }
.disconnect-dialog-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 24px; }
.disconnect-dialog-actions button { min-height: 48px; padding: 10px 12px; border: 0; border-radius: 13px; color: #334155; background: #e2e8f0; font-size: 14px; font-weight: 800; cursor: pointer; }
.disconnect-dialog-actions .confirm-disconnect-button { color: #fff; background: #dc2626; }
.disconnect-dialog-actions button:disabled { opacity: .55; cursor: default; }
@media (max-height: 670px) {
  .pin-lock-screen { padding-top: max(10px, env(safe-area-inset-top)); padding-bottom: max(10px, env(safe-area-inset-bottom)); }
  .pin-lock-card { min-height: auto; align-content: start; padding-top: 10px; padding-bottom: 10px; }
  .brand-mark { width: 45px; height: 45px; border-radius: 13px; }
  .work-time-clock-mark, .qr-code-mark { width: 82px; height: 82px; border-radius: 23px; }
  .work-time-clock-mark svg, .qr-code-mark svg { width: 52px; height: 52px; }
  .pin-mode-title { margin-top: 5px; font-size: 17px; }
  .work-time-pin-mode .app-name, .qr-pin-mode .app-name { margin-top: 7px; }
  .work-time-pin-mode .pin-dots, .qr-pin-mode .pin-dots { margin-top: 12px; }
  .pin-dots { margin-top: 18px; margin-bottom: 13px; }
  .pin-message { margin-bottom: 12px; }
  .pin-keypad { gap: 9px; }
  .pin-key { height: 56px; border-radius: 17px; }
}
</style>
