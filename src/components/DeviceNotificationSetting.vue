<template>
  <div class="push-setting">
    <label class="setting-row setting-row-main">
      <span>
        <strong>Powiadomienia na tym urządzeniu</strong>
        <small v-if="description">{{ description }}</small>
      </span>
      <input
        type="checkbox"
        :checked="state === PUSH_DEVICE_STATES.ENABLED"
        :indeterminate="state === PUSH_DEVICE_STATES.CHECKING || state === PUSH_DEVICE_STATES.ERROR"
        :aria-busy="state === PUSH_DEVICE_STATES.CHECKING"
        :disabled="isBusy || state === PUSH_DEVICE_STATES.CHECKING || state === PUSH_DEVICE_STATES.UNSUPPORTED || state === PUSH_DEVICE_STATES.BLOCKED"
        @change="toggle"
      />
    </label>
    <div class="preference-list" aria-label="Rodzaje powiadomień">
      <label class="setting-row">
        <span>Nowy grafik</span>
        <input
          type="checkbox"
          :checked="preferences.schedulePublished"
          :disabled="isBusy"
          @change="togglePreference('schedulePublished', $event.target.checked)"
        />
      </label>
      <label class="setting-row">
        <span>Otwarty okres dyspozycji</span>
        <input
          type="checkbox"
          :checked="preferences.availabilityPeriodOpened"
          :disabled="isBusy"
          @change="togglePreference('availabilityPeriodOpened', $event.target.checked)"
        />
      </label>
    </div>
    <p
      v-if="message"
      :class="{ error: messageKind === 'error', success: messageKind === 'success' }"
      role="status"
    >
      {{ message }}
    </p>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useAccountSessionStore } from '../stores/accountSessionStore.js'
import {
  PUSH_DEVICE_STATES,
  disablePushForCurrentDevice,
  enablePushForCurrentDevice,
  readCurrentNotificationSettings,
  readCurrentPushState,
  updateCurrentNotificationPreferences
} from '../services/webPushNotifications.js'
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../utils/notificationPreferences.js'
import {
  getNotificationDiagnosticCode,
  getNotificationErrorMessage
} from '../utils/notificationErrors.js'

const sessionStore = useAccountSessionStore()
const state = ref(PUSH_DEVICE_STATES.DISABLED)
const message = ref('')
const messageKind = ref('')
const isBusy = ref(false)
const preferences = ref({ ...DEFAULT_NOTIFICATION_PREFERENCES })

const description = computed(() => {
  if (state.value === PUSH_DEVICE_STATES.BLOCKED) return 'Zablokowane w ustawieniach systemowych.'
  if (state.value === PUSH_DEVICE_STATES.UNSUPPORTED) return 'Niedostępne na tym urządzeniu.'
  if (state.value === PUSH_DEVICE_STATES.ERROR) return 'Nie udało się potwierdzić stanu. Ustawienie nie zostało uznane za wyłączone.'
  return ''
})

const applyResult = result => {
  state.value = result.state
  message.value = result.message || ''
  messageKind.value = result.state === PUSH_DEVICE_STATES.ERROR ||
    result.state === PUSH_DEVICE_STATES.BLOCKED
    ? 'error'
    : ''
  if (result.preferences) preferences.value = { ...result.preferences }
}

const reportWriteError = error => {
  console.warn(
    '[powiadomienia] Nie zapisano ustawień:',
    getNotificationDiagnosticCode(error)
  )
  message.value = getNotificationErrorMessage(error, { operation: 'write' })
  messageKind.value = 'error'
}

const toggle = async event => {
  const shouldEnable = event.target.checked
  const previousState = state.value
  isBusy.value = true
  message.value = ''
  messageKind.value = ''
  try {
    const result = shouldEnable
      ? await enablePushForCurrentDevice({ sessionStore })
      : await disablePushForCurrentDevice({ sessionStore })
    applyResult(result)
    if ([
      PUSH_DEVICE_STATES.ENABLED,
      PUSH_DEVICE_STATES.DISABLED
    ].includes(result.state)) {
      message.value = 'Preferencje zostały zapisane.'
      messageKind.value = 'success'
    }
  } catch (error) {
    state.value = previousState
    reportWriteError(error)
  } finally {
    isBusy.value = false
  }
}

const togglePreference = async (key, enabled) => {
  const previous = { ...preferences.value }
  const next = { ...previous, [key]: enabled === true }
  preferences.value = next
  isBusy.value = true
  message.value = ''
  messageKind.value = ''
  try {
    const saved = await updateCurrentNotificationPreferences({
      sessionStore,
      preferences: next
    })
    preferences.value = { ...saved.preferences }
    message.value = 'Preferencje zostały zapisane.'
    messageKind.value = 'success'
  } catch (error) {
    preferences.value = previous
    reportWriteError(error)
  } finally {
    isBusy.value = false
  }
}

onMounted(async () => {
  isBusy.value = true
  try {
    preferences.value = readCurrentNotificationSettings({ sessionStore }).preferences
  } catch (error) {
    message.value = getNotificationErrorMessage(error)
    messageKind.value = 'error'
    isBusy.value = false
    return
  }
  applyResult(await readCurrentPushState({ sessionStore }))
  isBusy.value = false
})
</script>

<style scoped>
.push-setting { margin-top: 16px; padding: 14px; border: 1px solid #dbe3ef; border-radius: 14px; background: #f8fafc; }
.setting-row { display: flex; min-height: 48px; align-items: center; justify-content: space-between; gap: 14px; cursor: pointer; }
.setting-row-main { align-items: flex-start; }
.setting-row-main > span { display: grid; gap: 4px; padding-top: 2px; }
.push-setting strong { color: #0f172a; font-size: 14px; }
.push-setting small { color: #64748b; font-size: 12px; line-height: 1.4; }
.push-setting input { width: 24px; height: 24px; flex: 0 0 auto; accent-color: #2563eb; }
.preference-list { display: grid; margin-top: 12px; padding-top: 6px; border-top: 1px solid #dbe3ef; color: #334155; font-size: 14px; font-weight: 700; }
.preference-list .setting-row + .setting-row { border-top: 1px solid #e5e7eb; }
.push-setting p { margin: 10px 0 0; color: #475569; font-size: 12px; line-height: 1.45; }
.push-setting p.error { color: #b91c1c; font-weight: 700; }
.push-setting p.success { color: #166534; font-weight: 700; }
</style>
