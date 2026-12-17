<template>
  <div class="notification-center">
    <button
      v-if="showBell"
      class="notification-bell"
      :class="{
        'push-disabled': pushIsExplicitlyDisabled,
        'push-checking': store.pushState === 'checking',
        'push-error': store.pushState === 'error'
      }"
      type="button"
      :aria-label="bellLabel"
      :title="bellLabel"
      :aria-expanded="isOpen"
      @click="togglePanel"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
        <path
          v-if="pushIsExplicitlyDisabled"
          class="notification-bell-slash"
          d="M4 4l16 16"
        />
      </svg>
      <span v-if="store.unreadCount" class="notification-count">
        {{ store.unreadCount > 9 ? '9+' : store.unreadCount }}
      </span>
    </button>

    <section
      v-if="showBell && isOpen"
      ref="notificationPanel"
      class="notification-panel"
      aria-label="Lista powiadomień"
    >
      <header>
        <h2>Powiadomienia</h2>
        <div class="notification-header-actions">
          <button
            class="notification-clear-action"
            type="button"
            aria-label="Wyczyść powiadomienia"
            title="Wyczyść powiadomienia"
            :disabled="historyActionBusy || store.items.length === 0"
            @click="openClearConfirmation"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>
          <button
            class="notification-panel-close"
            type="button"
            aria-label="Zamknij powiadomienia"
            @click="closePanel"
          >×</button>
        </div>
      </header>
      <div v-if="clearConfirmationVisible" class="notification-clear-confirmation">
        <strong>Wyczyścić historię powiadomień?</strong>
        <p>Powiadomienia zostaną usunięte tylko z historii tego konta w bieżącej restauracji. Ustawienia push pozostaną bez zmian.</p>
        <div>
          <button
            type="button"
            :disabled="historyActionBusy"
            @click="clearConfirmationVisible = false"
          >
            Anuluj
          </button>
          <button
            class="danger"
            type="button"
            :disabled="historyActionBusy"
            @click="clearNotificationHistory"
          >
            Wyczyść powiadomienia
          </button>
        </div>
      </div>
      <template v-else>
        <div class="notification-actions">
          <button
            type="button"
            :disabled="historyActionBusy || store.unreadCount === 0"
            @click="markAllAsRead"
          >
            Oznacz wszystkie jako przeczytane
          </button>
        </div>
        <p v-if="store.error" class="notification-error" role="alert">{{ store.error }}</p>
        <p v-if="historyActionMessage" class="notification-action-message" role="status">
          {{ historyActionMessage }}
        </p>
        <p v-if="historyActionError" class="notification-error" role="alert">
          {{ historyActionError }}
        </p>
        <template v-if="!store.error">
          <p v-if="store.isLoading" class="notification-empty">Wczytywanie…</p>
          <p v-else-if="!store.items.length" class="notification-empty">Brak powiadomień.</p>
          <div v-else class="notification-list">
            <button
              v-for="item in store.items"
              :key="item.id"
              class="notification-item"
              :class="{ unread: !item.readAt, compact: !item.body }"
              type="button"
              @click="openNotification(item)"
            >
              <span class="notification-event-icon" aria-hidden="true">
                <svg
                  v-if="item.type === 'schedule_published'"
                  viewBox="0 0 24 24"
                >
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                  <line x1="16" y1="2" x2="16" y2="6" />
                  <line x1="8" y1="2" x2="8" y2="6" />
                  <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <svg v-else viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
              </span>
              <span class="notification-item-content">
                <strong>{{ item.title }}</strong>
                <span v-if="item.body">{{ item.body }}</span>
              </span>
            </button>
          </div>
        </template>
      </template>
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAccountSessionStore } from '../stores/accountSessionStore.js'
import { useNotificationStore } from '../stores/notificationStore.js'
import {
  readCurrentNotificationSettings,
  readCurrentPushState
} from '../services/webPushNotifications.js'
import {
  getNotificationErrorMessage,
  getNotificationDiagnosticCode
} from '../utils/notificationErrors.js'
import {
  buildNotificationBellLabel,
  NOTIFICATION_PREFERENCES_CHANGED
} from '../utils/notificationPreferences.js'

const router = useRouter()
const { showBell } = defineProps({
  showBell: { type: Boolean, default: true }
})
const sessionStore = useAccountSessionStore()
const store = useNotificationStore()
const isOpen = ref(false)
const historyActionBusy = ref(false)
const historyActionMessage = ref('')
const historyActionError = ref('')
const clearConfirmationVisible = ref(false)
const notificationPanel = ref(null)
let startGeneration = 0
let pushCheckGeneration = 0

const pushIsExplicitlyDisabled = computed(() => [
  'disabled',
  'blocked',
  'unsupported'
].includes(store.pushState))

const bellLabel = computed(() => buildNotificationBellLabel({
  pushState: store.pushState,
  unreadCount: store.unreadCount
}))

watch(() => showBell, visible => {
  if (!visible) closePanel()
})

const clearTransientPanelState = () => {
  historyActionMessage.value = ''
  historyActionError.value = ''
  clearConfirmationVisible.value = false
}

const closePanel = () => {
  isOpen.value = false
  clearTransientPanelState()
}

const togglePanel = () => {
  if (isOpen.value) {
    closePanel()
    return
  }
  clearTransientPanelState()
  isOpen.value = true
}

const openNotification = async item => {
  const target = store.prepareOpen(item)
  if (!target) {
    store.error = 'To powiadomienie nie prowadzi już do dostępnego widoku.'
    return
  }
  await store.markRead(item).catch(() => {})
  closePanel()
  await router.push({ path: target.path, query: target.query })
}

const handleServiceWorkerMessage = event => {
  if (event.data?.type === 'GM_SW_DIAGNOSTICS_RESPONSE') {
    if (import.meta.env.MODE === 'test') {
      console.info('[GastroManager:test][Service Worker]', {
        version: String(event.data.version || ''),
        pushHandler: event.data.pushHandler === true,
        workerScope: String(event.data.workerScope || '')
      })
    }
    return
  }
  // Historia jest aktualizowana przez listener Firestore. Wiadomość Workera
  // nie tworzy dodatkowego banera wewnątrz aplikacji.
}

const handleNotificationSettingsChanged = event => {
  if (event.detail) store.setInstallationSettings(event.detail)
}

const clearHistoryActionState = () => {
  historyActionMessage.value = ''
  historyActionError.value = ''
}

const reportHistoryActionError = error => {
  console.warn(
    '[powiadomienia] Operacja na historii nie powiodła się:',
    getNotificationDiagnosticCode(error)
  )
  historyActionError.value = getNotificationErrorMessage(error, {
    operation: 'history-write'
  })
}

const markAllAsRead = async () => {
  clearHistoryActionState()
  historyActionBusy.value = true
  try {
    const count = await store.markAllAsRead()
    historyActionMessage.value = count
      ? 'Wszystkie powiadomienia oznaczono jako przeczytane.'
      : 'Nie ma nieprzeczytanych powiadomień.'
  } catch (error) {
    reportHistoryActionError(error)
  } finally {
    historyActionBusy.value = false
  }
}

const clearNotificationHistory = async () => {
  clearHistoryActionState()
  historyActionBusy.value = true
  try {
    await store.clearHistory()
    clearConfirmationVisible.value = false
    historyActionMessage.value = 'Historia powiadomień została wyczyszczona.'
  } catch (error) {
    reportHistoryActionError(error)
  } finally {
    historyActionBusy.value = false
  }
}

const openClearConfirmation = () => {
  clearHistoryActionState()
  clearConfirmationVisible.value = true
  void nextTick(() => notificationPanel.value?.scrollTo?.({ top: 0 }))
}

const refreshPushState = async () => {
  if (!sessionStore.hasActiveContext) return
  const generation = ++pushCheckGeneration
  let localSettings = null
  try {
    localSettings = readCurrentNotificationSettings({ sessionStore })
    store.setInstallationSettings({
      ...localSettings,
      pushState: 'checking'
    })
    const result = await readCurrentPushState({ sessionStore })
    if (generation !== pushCheckGeneration) return
    store.setInstallationSettings({
      pushEnabled: result.state === 'enabled' || (
        result.state === 'error' && localSettings.pushEnabled
      ),
      pushState: result.state,
      preferences: result.preferences || localSettings.preferences
    })
  } catch (error) {
    if (generation !== pushCheckGeneration) return
    store.setInstallationSettings({
      pushEnabled: localSettings?.pushEnabled === true,
      pushState: 'error',
      preferences: localSettings?.preferences
    })
  }
}

const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible') void refreshPushState()
}

const handlePageReturn = () => void refreshPushState()

const requestServiceWorkerDiagnostics = () => {
  navigator.serviceWorker?.controller?.postMessage?.({
    type: 'GM_SW_DIAGNOSTICS_REQUEST'
  })
}

const handleControllerChange = () => {
  requestServiceWorkerDiagnostics()
  void refreshPushState()
}

onMounted(() => {
  navigator.serviceWorker?.addEventListener('message', handleServiceWorkerMessage)
  window.addEventListener(
    NOTIFICATION_PREFERENCES_CHANGED,
    handleNotificationSettingsChanged
  )
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pageshow', handlePageReturn)
  window.addEventListener('online', handlePageReturn)
  navigator.serviceWorker?.addEventListener('controllerchange', handleControllerChange)
  requestServiceWorkerDiagnostics()
})

watch(
  () => [
    sessionStore.currentRestaurantId,
    sessionStore.authUser?.uid,
    sessionStore.hasActiveContext
  ],
  async ([restaurantId, authUid, hasActiveContext]) => {
    const generation = ++startGeneration
    if (!hasActiveContext) {
      store.stop()
      return
    }
    store.start({ restaurantId, authUid })
    await refreshPushState()
    if (generation !== startGeneration) return
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  navigator.serviceWorker?.removeEventListener('message', handleServiceWorkerMessage)
  window.removeEventListener(
    NOTIFICATION_PREFERENCES_CHANGED,
    handleNotificationSettingsChanged
  )
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('pageshow', handlePageReturn)
  window.removeEventListener('online', handlePageReturn)
  navigator.serviceWorker?.removeEventListener('controllerchange', handleControllerChange)
  store.stop()
})
</script>

<style scoped>
.notification-center { position: absolute; z-index: 4200; top: max(12px, env(safe-area-inset-top)); right: max(12px, env(safe-area-inset-right)); }
.notification-bell { position: relative; display: grid; width: 44px; height: 44px; place-items: center; padding: 0; border: 1px solid #dbe3ef; border-radius: 50%; color: #334155; background: rgba(255,255,255,.96); box-shadow: 0 5px 16px rgba(15,23,42,.12); cursor: pointer; }
.notification-bell svg { width: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.notification-bell.push-disabled { color: #64748b; background: rgba(248,250,252,.97); }
.notification-bell.push-checking { color: #2563eb; }
.notification-bell.push-checking::after { content: ''; position: absolute; inset: 3px; border: 2px solid transparent; border-top-color: currentColor; border-radius: 50%; animation: notification-checking .8s linear infinite; }
.notification-bell.push-error { color: #b45309; background: #fffbeb; }
.notification-bell-slash { stroke-width: 2.2; }
.notification-count { position: absolute; top: -4px; right: -3px; min-width: 18px; height: 18px; padding: 0 4px; border: 2px solid #fff; border-radius: 999px; color: #fff; background: #dc2626; font-size: 10px; font-weight: 900; line-height: 14px; }
.notification-panel { position: absolute; top: 52px; right: 0; width: min(360px, calc(100vw - 24px)); max-height: min(520px, calc(100dvh - 86px)); overflow: auto; box-sizing: border-box; padding: 14px; border: 1px solid #dbe3ef; border-radius: 18px; background: #fff; box-shadow: 0 20px 55px rgba(15,23,42,.22); }
.notification-panel header { position: sticky; top: -14px; display: flex; align-items: center; justify-content: space-between; margin: -14px -14px 8px; padding: 14px; background: #fff; }
.notification-panel h2 { margin: 0; color: #0f172a; font-size: 19px; font-weight: 900; }
.notification-header-actions { display: flex; align-items: center; gap: 7px; }
.notification-panel header .notification-panel-close { display: grid; width: 42px; height: 42px; flex: 0 0 auto; place-items: center; padding: 0; border: 0; border-radius: 50%; color: #fff; background: #ef4444; font-size: 25px; line-height: 1; cursor: pointer; }
.notification-actions { display: flex; justify-content: flex-end; padding: 2px 0 10px; }
.notification-actions button, .notification-clear-action, .notification-clear-confirmation button { min-height: 40px; border: 1px solid #cbd5e1; border-radius: 11px; color: #1e3a8a; background: #fff; font-size: 12px; font-weight: 800; cursor: pointer; }
.notification-actions button { padding: 8px 11px; border-color: #bfdbfe; background: #eff6ff; }
.notification-actions button:disabled, .notification-clear-action:disabled { opacity: .5; cursor: default; }
.notification-list { display: grid; gap: 8px; padding: 8px; border: 1px solid #e2e8f0; border-radius: 14px; background: #f8fafc; }
.notification-item { display: grid; grid-template-columns: 34px minmax(0, 1fr); width: 100%; gap: 9px; align-items: center; padding: 11px; border: 1px solid #e2e8f0; border-radius: 11px; color: #334155; background: #fff; text-align: left; cursor: pointer; }
.notification-item.unread { border-left: 4px solid #2563eb; background: #eff6ff; }
.notification-event-icon { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 9px; color: #1d4ed8; background: #dbeafe; }
.notification-event-icon svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.notification-item-content { display: grid; min-width: 0; gap: 4px; }
.notification-item strong { color: #0f172a; font-size: 14px; }
.notification-item.compact strong { font-size: clamp(12px, 3.5vw, 14px); line-height: 1.25; }
.notification-item span, .notification-empty, .notification-error { font-size: 13px; line-height: 1.45; }
.notification-empty { color: #64748b; text-align: center; }
.notification-error { color: #b91c1c; }
.notification-action-message { margin: 8px 0; color: #166534; font-size: 12px; font-weight: 700; }
.notification-clear-action { display: grid; width: 42px; height: 42px; flex: 0 0 42px; place-items: center; padding: 0; border-color: #fecaca; border-radius: 50%; color: #b91c1c; background: #fff7f7; }
.notification-clear-action svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.notification-clear-confirmation { display: grid; gap: 9px; margin-top: 4px; padding: 12px; border: 1px solid #fecaca; border-radius: 14px; background: #fff7f7; }
.notification-clear-confirmation strong { color: #991b1b; font-size: 14px; }
.notification-clear-confirmation p { margin: 0; color: #7f1d1d; font-size: 12px; line-height: 1.45; }
.notification-clear-confirmation > div { display: flex; justify-content: flex-end; gap: 8px; }
.notification-clear-confirmation button { padding: 8px 12px; }
.notification-clear-confirmation button.danger { border-color: #dc2626; color: #fff; background: #dc2626; }
button:focus-visible { outline: 3px solid rgba(37,99,235,.3); outline-offset: 2px; }
@keyframes notification-checking { to { transform: rotate(360deg); } }
</style>
