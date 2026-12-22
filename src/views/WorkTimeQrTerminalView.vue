<template>
  <main class="terminal-screen">
    <section v-if="mode === 'loading'" class="terminal-card terminal-state-card" role="status"><span class="spinner state-symbol"></span><h1>Uruchamiamy terminal…</h1></section>
    <section v-else-if="mode === 'activate'" class="terminal-card">
      <div class="terminal-symbol" aria-hidden="true">▦</div>
      <h1>Aktywacja terminala QR</h1>
      <p>Wpisz kod wygenerowany w ustawieniach Czasu pracy.</p>
      <label>Kod aktywacyjny<input v-model.trim="activationCode" inputmode="text" autocomplete="one-time-code" autocapitalize="characters" :disabled="busy"></label>
      <button class="primary" type="button" :disabled="busy || !activationCode" @click="claim">{{ busy ? 'Sprawdzamy…' : 'Połącz urządzenie' }}</button>
      <p v-if="errorMessage" class="error" role="alert">{{ errorMessage }}</p>
    </section>
    <section v-else-if="mode === 'waiting'" class="terminal-card terminal-state-card" role="status">
      <span class="spinner state-symbol"></span>
      <h1>Oczekiwanie na zatwierdzenie</h1>
      <p>Właściciel musi zatwierdzić to urządzenie w liście terminali. Nie zamykaj tego ekranu.</p>
      <button type="button" @click="cancelWaiting">Anuluj</button>
    </section>
    <section v-else-if="mode === 'revoked'" class="terminal-card denied"><div aria-hidden="true">×</div><h1>Dostęp terminala został zablokowany</h1><p>Poproś osobę uprawnioną o ponowną aktywację tego terminala.</p><div class="revoked-actions"><button type="button" @click="retryContext">Sprawdź ponownie</button><button type="button" :disabled="busy" @click="beginReactivation">Wpisz nowy kod</button></div></section>
    <section v-else class="qr-card">
      <header><p>{{ restaurantName }}</p><h1>{{ terminalName }}</h1><span :class="['connection', { offline: !online }]">{{ online ? 'Połączenie aktywne' : 'Brak połączenia' }}</span></header>
      <div class="qr-frame">
        <img v-if="hasActiveQr" :src="qrDataUrl" alt="Aktualny kod QR do rejestracji obecności">
        <div v-else class="qr-placeholder" role="status"><span v-if="qrLoading" class="spinner"></span><strong>{{ qrLoading ? 'Odnawiamy kod…' : 'Kod wygasł' }}</strong><span>{{ qrError || 'Kod nie jest teraz aktywny.' }}</span></div>
      </div>
      <p v-if="hasActiveQr" class="validity">Ważny jeszcze: <strong>{{ remaining }}</strong></p>
      <button v-if="!hasActiveQr && !qrLoading" type="button" :disabled="!online" @click="loadQr">Spróbuj ponownie</button>
    </section>
  </main>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import QRCode from 'qrcode'
import {
  checkTerminalActivation,
  claimTerminalActivation,
  clearPendingTerminalActivation,
  clearTerminalSession,
  createTerminalQrCode,
  getPendingTerminalActivation,
  getTerminalContext,
  waitForTerminalAuth
} from '../services/workTimeTerminals.js'
import { getTerminalActivationPollDelay } from '../utils/workTimeTerminalPolling.js'

const mode = ref('loading')
const activationCode = ref('')
const busy = ref(false)
const errorMessage = ref('')
const terminalName = ref('')
const restaurantName = ref('')
const qrDataUrl = ref('')
const expiresAt = ref(0)
const refreshAt = ref(0)
const now = ref(Date.now())
const qrLoading = ref(false)
const qrError = ref('')
const online = ref(typeof navigator === 'undefined' || navigator.onLine !== false)

let pollTimer = null
let refreshTimer = null
let clockTimer = null
let generation = 0
let pollingGeneration = 0

const remainingSeconds = computed(() => Math.max(
  0,
  Math.ceil((expiresAt.value - now.value) / 1000)
))
const hasActiveQr = computed(() => Boolean(
  qrDataUrl.value && remainingSeconds.value > 0 && online.value
))
const remaining = computed(() => (
  `${Math.floor(remainingSeconds.value / 60)}:` +
  String(remainingSeconds.value % 60).padStart(2, '0')
))

const clearActivationPolling = () => {
  pollingGeneration += 1
  if (pollTimer) window.clearTimeout(pollTimer)
  pollTimer = null
}

const clearTimers = () => {
  clearActivationPolling()
  if (refreshTimer) window.clearTimeout(refreshTimer)
  refreshTimer = null
}

const loadQr = async () => {
  if (qrLoading.value || !online.value) return
  const request = ++generation
  qrLoading.value = true
  qrError.value = ''
  try {
    const result = await createTerminalQrCode()
    const dataUrl = await QRCode.toDataURL(result.qrCredential, {
      errorCorrectionLevel: 'M',
      margin: 3,
      width: 720
    })
    if (request !== generation) return
    qrDataUrl.value = dataUrl
    expiresAt.value = Number(result.expiresAtMillis) || 0
    refreshAt.value = Number(result.refreshAtMillis) || 0
    now.value = Date.now()
    refreshTimer = window.setTimeout(
      loadQr,
      Math.max(1000, refreshAt.value - Date.now())
    )
  } catch (error) {
    if (request !== generation) return
    qrDataUrl.value = ''
    expiresAt.value = 0
    qrError.value = error?.message || 'Nie udało się pobrać kodu.'
    if (error?.code === 'functions/permission-denied') {
      mode.value = 'revoked'
      clearTimers()
    }
  } finally {
    if (request === generation) qrLoading.value = false
  }
}

const openTerminal = async () => {
  try {
    const context = await getTerminalContext()
    terminalName.value = context.terminalName
    restaurantName.value = context.restaurantName
    mode.value = 'terminal'
    await loadQr()
  } catch (error) {
    mode.value = error?.code === 'functions/permission-denied' ? 'revoked' : 'activate'
    errorMessage.value = error?.message || ''
  }
}

const showExpiredActivation = () => {
  clearActivationPolling()
  clearPendingTerminalActivation()
  mode.value = 'activate'
  errorMessage.value = 'Kod aktywacyjny wygasł. Poproś osobę uprawnioną o nowy.'
}

const pollActivation = async activationId => {
  clearActivationPolling()
  const currentPollingGeneration = pollingGeneration
  let attempt = 0
  let activationExpiresAt = Number(
    getPendingTerminalActivation()?.expiresAtMillis
  ) || null
  mode.value = 'waiting'

  const check = async () => {
    if (
      currentPollingGeneration !== pollingGeneration ||
      mode.value !== 'waiting' ||
      !online.value
    ) return
    if (activationExpiresAt && activationExpiresAt <= Date.now()) {
      showExpiredActivation()
      return
    }

    try {
      const result = await checkTerminalActivation(activationId)
      if (currentPollingGeneration !== pollingGeneration || mode.value !== 'waiting') return

      activationExpiresAt = Number(result.expiresAtMillis) || activationExpiresAt
      if (result.status === 'approved') {
        clearActivationPolling()
        await openTerminal()
        return
      }
      if (result.status === 'expired') {
        showExpiredActivation()
        return
      }

      const delay = getTerminalActivationPollDelay({
        attempt,
        expiresAtMillis: activationExpiresAt,
        nowMillis: Date.now()
      })
      if (delay === null) {
        showExpiredActivation()
        return
      }
      attempt += 1
      pollTimer = window.setTimeout(check, delay)
    } catch (error) {
      if (currentPollingGeneration !== pollingGeneration) return
      clearActivationPolling()
      mode.value = 'activate'
      errorMessage.value = error?.message || 'Nie udało się dokończyć aktywacji.'
    }
  }

  await check()
}

const claim = async () => {
  busy.value = true
  errorMessage.value = ''
  try {
    const result = await claimTerminalActivation(activationCode.value)
    await pollActivation(result.activationId)
  } catch (error) {
    errorMessage.value = error?.message || 'Nie udało się użyć kodu.'
  } finally {
    busy.value = false
  }
}

const cancelWaiting = () => {
  clearTimers()
  clearPendingTerminalActivation()
  mode.value = 'activate'
}
const retryContext = async () => {
  mode.value = 'loading'
  await openTerminal()
}
const beginReactivation = async () => {
  if (busy.value) return
  busy.value = true
  errorMessage.value = ''
  try {
    await clearTerminalSession()
    qrDataUrl.value = ''
    expiresAt.value = 0
    activationCode.value = ''
    mode.value = 'activate'
  } catch (error) {
    errorMessage.value = error?.message || 'Nie udało się rozpocząć ponownej aktywacji.'
  } finally {
    busy.value = false
  }
}

const updateConnection = () => {
  online.value = navigator.onLine !== false
  if (online.value && mode.value === 'terminal' && !hasActiveQr.value) loadQr()
  if (online.value && mode.value === 'waiting') {
    const pending = getPendingTerminalActivation()
    if (pending?.activationId) pollActivation(pending.activationId)
  }
  if (!online.value) {
    qrDataUrl.value = ''
    clearTimers()
  }
}

onMounted(async () => {
  window.addEventListener('online', updateConnection)
  window.addEventListener('offline', updateConnection)
  clockTimer = window.setInterval(() => { now.value = Date.now() }, 1000)
  const user = await waitForTerminalAuth()
  if (user) {
    await openTerminal()
    return
  }
  const pending = getPendingTerminalActivation()
  if (pending?.activationId) await pollActivation(pending.activationId)
  else mode.value = 'activate'
})

onBeforeUnmount(() => {
  generation += 1
  clearTimers()
  if (clockTimer) window.clearInterval(clockTimer)
  window.removeEventListener('online', updateConnection)
  window.removeEventListener('offline', updateConnection)
})
</script>
<style scoped>
.terminal-screen{min-height:100dvh;box-sizing:border-box;display:grid;place-items:center;padding:max(18px,env(safe-area-inset-top)) 16px max(18px,env(safe-area-inset-bottom));background:linear-gradient(160deg,#f5f3ff,#eff6ff)}.terminal-card,.qr-card{width:min(100%,560px);box-sizing:border-box;padding:24px;border:1px solid #ddd6fe;border-radius:26px;background:#fff;text-align:center;box-shadow:0 20px 60px rgba(30,41,59,.15)}.terminal-symbol{display:block;margin:0 auto 14px;color:#7c3aed;font-size:60px;line-height:1}.terminal-card h1,.qr-card h1{max-width:100%;margin:0;color:#111827;font-size:clamp(24px,6.6vw,34px);line-height:1.15;overflow-wrap:anywhere}.terminal-card p{margin:14px 0;color:#475569;line-height:1.5}.terminal-state-card{display:flex;flex-direction:column;align-items:center;gap:16px}.terminal-state-card p{margin:0}.state-symbol{flex:0 0 auto;margin:0}.terminal-card label{display:grid;gap:7px;margin:20px 0;color:#334155;font-weight:800;text-align:left}.terminal-card input{width:100%;min-width:0;min-height:52px;box-sizing:border-box;padding:0 12px;border:1px solid #94a3b8;border-radius:13px;font-size:17px;text-transform:uppercase}.terminal-card button,.qr-card button{min-height:48px;padding:0 18px;border:1px solid #c4b5fd;border-radius:13px;color:#6d28d9;background:#f5f3ff;font-weight:850}.primary{width:100%}.error{color:#b91c1c!important;font-weight:750}.denied>div{color:#dc2626;font-size:70px;line-height:1}.denied h1{margin-top:12px}.qr-card header p{margin:0;color:#475569;font-size:18px;font-weight:700}.qr-card header h1{margin-top:5px}.connection{display:inline-flex;margin:8px 0 15px;padding:5px 10px;border-radius:999px;color:#166534;background:#dcfce7;font-size:12px;font-weight:850}.connection.offline{color:#991b1b;background:#fee2e2}.qr-frame{display:grid;width:min(100%,420px);aspect-ratio:1;place-items:center;box-sizing:border-box;margin:0 auto;padding:12px;border:1px solid #cbd5e1;border-radius:20px;background:#fff}.qr-frame img{display:block;width:100%;height:100%;object-fit:contain}.qr-placeholder{display:grid;gap:12px;place-items:center;padding:20px;color:#991b1b}.spinner{display:inline-block;width:38px;height:38px;border:4px solid #ddd6fe;border-top-color:#7c3aed;border-radius:50%;animation:spin .75s linear infinite}.validity{color:#334155;font-variant-numeric:tabular-nums}@keyframes spin{to{transform:rotate(360deg)}}@media(max-width:380px){.terminal-card,.qr-card{padding:18px 12px}.terminal-card h1,.qr-card h1{font-size:25px}.qr-frame{padding:7px}}
.revoked-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:10px}
</style>
