<template>
  <section class="work-time-qr-panel" aria-labelledby="work-time-qr-title">
    <h2 id="work-time-qr-title">Kod QR Czasu pracy</h2>
    <p class="work-time-qr-restaurant">{{ displayedRestaurantName }}</p>
    <p class="work-time-qr-connection" :class="{ offline: !isOnline }" role="status">
      {{ isOnline ? 'Połączenie aktywne' : 'Brak połączenia z internetem' }}
    </p>
    <div class="work-time-qr-frame">
      <img
        v-if="hasActiveCode"
        :src="qrDataUrl"
        alt="Aktualny kod QR do rejestracji czasu pracy"
      >
      <div v-else-if="isLoading" class="work-time-qr-placeholder" role="status">
        <span class="work-time-qr-spinner" aria-hidden="true"></span>
        <span>Przygotowujemy kod…</span>
      </div>
      <div v-else class="work-time-qr-placeholder expired" role="status">
        <strong>Kod nie jest aktywny</strong>
        <span>{{ errorMessage || 'Pobierz nowy kod.' }}</span>
      </div>
    </div>
    <p v-if="hasActiveCode" class="work-time-qr-validity">
      Ważny jeszcze: <strong>{{ remainingLabel }}</strong>
    </p>
    <p class="work-time-qr-note">
      Kod nie zawiera danych pracowników ani danych logowania. Może z niego
      skorzystać kilka osób, dopóki pozostaje ważny.
    </p>
    <button
      v-if="!hasActiveCode && !isLoading"
      class="work-time-qr-retry"
      type="button"
      :disabled="!isOnline"
      @click="loadCode"
    >Pobierz nowy kod</button>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import QRCode from 'qrcode'
import { useAuthorizationStore } from '../../stores/authorizationStore.js'
import { createWorkTimeQrCode } from '../../services/workTime.js'
import { getWorkTimeQrErrorMessage } from '../../utils/workTimeQr.js'

const props = defineProps({
  restaurantId: { type: String, default: '' },
  restaurantName: { type: String, default: '' }
})

const authorizationStore = useAuthorizationStore()
const qrDataUrl = ref('')
const serverRestaurantName = ref('')
const expiresAtMillis = ref(0)
const refreshAtMillis = ref(0)
const nowMillis = ref(Date.now())
const isLoading = ref(false)
const isOnline = ref(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const errorMessage = ref('')
let refreshTimer = null
let clockTimer = null
let generation = 0

const activeRestaurantId = computed(() => (
  String(props.restaurantId || authorizationStore.restaurantId || '').trim()
))
const displayedRestaurantName = computed(() => (
  serverRestaurantName.value || props.restaurantName || 'Restauracja'
))
const remainingSeconds = computed(() => Math.max(
  0,
  Math.ceil((expiresAtMillis.value - nowMillis.value) / 1000)
))
const hasActiveCode = computed(() => Boolean(
  qrDataUrl.value && remainingSeconds.value > 0 && isOnline.value
))
const remainingLabel = computed(() => {
  const minutes = Math.floor(remainingSeconds.value / 60)
  const seconds = String(remainingSeconds.value % 60).padStart(2, '0')
  return `${minutes}:${seconds}`
})

const clearRefreshTimer = () => {
  if (refreshTimer) window.clearTimeout(refreshTimer)
  refreshTimer = null
}

const scheduleRefresh = () => {
  clearRefreshTimer()
  const delay = Math.max(1000, refreshAtMillis.value - Date.now())
  refreshTimer = window.setTimeout(() => loadCode(), delay)
}

const loadCode = async () => {
  const restaurantId = activeRestaurantId.value
  if (!restaurantId || isLoading.value || !isOnline.value) return
  const requestGeneration = ++generation
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await createWorkTimeQrCode(restaurantId)
    const dataUrl = await QRCode.toDataURL(result.qrCredential, {
      errorCorrectionLevel: 'M',
      margin: 3,
      width: 640,
      color: { dark: '#111827', light: '#ffffff' }
    })
    if (requestGeneration !== generation) return
    qrDataUrl.value = dataUrl
    serverRestaurantName.value = result.restaurantName || ''
    expiresAtMillis.value = Number(result.expiresAtMillis) || 0
    refreshAtMillis.value = Number(result.refreshAtMillis) || 0
    nowMillis.value = Date.now()
    scheduleRefresh()
  } catch (error) {
    if (requestGeneration !== generation) return
    qrDataUrl.value = ''
    expiresAtMillis.value = 0
    refreshAtMillis.value = 0
    errorMessage.value = getWorkTimeQrErrorMessage(error)
    clearRefreshTimer()
  } finally {
    if (requestGeneration === generation) isLoading.value = false
  }
}

const updateConnection = () => {
  isOnline.value = navigator.onLine !== false
  if (!isOnline.value) {
    errorMessage.value = 'Brak połączenia. Kod nie jest pokazywany jako aktywny.'
    clearRefreshTimer()
  } else if (!hasActiveCode.value) {
    loadCode()
  }
}

onMounted(() => {
  window.addEventListener('online', updateConnection)
  window.addEventListener('offline', updateConnection)
  clockTimer = window.setInterval(() => { nowMillis.value = Date.now() }, 1000)
  loadCode()
})

onBeforeUnmount(() => {
  generation += 1
  clearRefreshTimer()
  if (clockTimer) window.clearInterval(clockTimer)
  window.removeEventListener('online', updateConnection)
  window.removeEventListener('offline', updateConnection)
  qrDataUrl.value = ''
})
</script>

<style scoped>
.work-time-qr-panel{width:min(100%,520px);box-sizing:border-box;margin:0 auto;padding:22px;border:1px solid #dbeafe;border-radius:22px;background:#fff;text-align:center;box-shadow:0 12px 30px rgba(15,23,42,.08)}
.work-time-qr-panel h2{margin:0;color:#111827;font-size:23px}.work-time-qr-restaurant{margin:6px 0;color:#334155;font-size:17px;font-weight:850}.work-time-qr-connection{display:inline-flex;margin:5px 0 14px;padding:5px 9px;border-radius:999px;color:#166534;background:#dcfce7;font-size:12px;font-weight:850}.work-time-qr-connection.offline{color:#991b1b;background:#fee2e2}.work-time-qr-frame{display:grid;width:min(100%,360px);aspect-ratio:1;place-items:center;box-sizing:border-box;margin:0 auto;padding:12px;border:1px solid #cbd5e1;border-radius:18px;background:#fff}.work-time-qr-frame img{display:block;width:100%;height:100%;object-fit:contain}.work-time-qr-placeholder{display:grid;gap:12px;place-items:center;color:#475569}.work-time-qr-placeholder.expired{padding:18px;color:#991b1b;background:#fef2f2;border-radius:14px}.work-time-qr-spinner{width:38px;height:38px;border:4px solid #dbeafe;border-top-color:#2563eb;border-radius:50%;animation:qr-spin .75s linear infinite}.work-time-qr-validity{margin:13px 0 0;color:#334155;font-variant-numeric:tabular-nums}.work-time-qr-note{margin:12px 0 0;color:#64748b;font-size:13px;line-height:1.45}.work-time-qr-retry{min-height:46px;margin-top:14px;padding:0 18px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:850}.work-time-qr-retry:disabled{opacity:.5}@keyframes qr-spin{to{transform:rotate(360deg)}}
@media(max-width:380px){.work-time-qr-panel{padding:17px 12px}.work-time-qr-frame{padding:8px}}
</style>
