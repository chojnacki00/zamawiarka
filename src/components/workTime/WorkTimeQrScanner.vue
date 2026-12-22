<template>
  <div class="work-time-scanner-overlay" @click.self="close">
    <section class="work-time-scanner" role="dialog" aria-modal="true" aria-labelledby="scanner-title">
      <button class="work-time-scanner-close" type="button" aria-label="Zamknij skaner" @click="close">×</button>
      <h2 id="scanner-title">Zeskanuj kod QR</h2>
      <p>Skieruj aparat na aktualny kod Czasu pracy.</p>
      <div class="work-time-scanner-video-wrap">
        <video ref="videoElement" muted playsinline aria-label="Podgląd aparatu"></video>
        <span class="work-time-scanner-target" aria-hidden="true"></span>
      </div>
      <p v-if="statusMessage" class="work-time-scanner-status" role="status">{{ statusMessage }}</p>
      <p v-if="errorMessage" class="work-time-scanner-error" role="alert">{{ errorMessage }}</p>
      <button v-if="errorMessage" class="work-time-scanner-retry" type="button" @click="startScanner">Spróbuj ponownie</button>
    </section>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { BrowserQRCodeReader } from '@zxing/browser'
import { parseWorkTimeQrCredential } from '../../utils/workTimeQr.js'

const props = defineProps({
  restaurantId: { type: String, required: true }
})
const emit = defineEmits(['cancel', 'scanned'])
const videoElement = ref(null)
const statusMessage = ref('Uruchamiamy aparat…')
const errorMessage = ref('')
let controls = null
let generation = 0
let accepting = false
let startPending = false

const stopScanner = () => {
  generation += 1
  if (controls) controls.stop()
  controls = null
  const stream = videoElement.value?.srcObject
  stream?.getTracks?.().forEach(track => track.stop())
  if (videoElement.value) videoElement.value.srcObject = null
}

const acceptValue = value => {
  if (accepting) return
  try {
    const parsed = parseWorkTimeQrCredential(value)
    if (parsed.restaurantId !== String(props.restaurantId || '').trim()) {
      errorMessage.value = 'Ten kod QR należy do innej restauracji.'
      return
    }
    accepting = true
    stopScanner()
    emit('scanned', parsed.raw)
  } catch (error) {
    errorMessage.value = error.message
  }
}

const startScanner = async () => {
  if (startPending) return
  startPending = true
  stopScanner()
  const requestGeneration = generation
  accepting = false
  errorMessage.value = ''
  statusMessage.value = 'Uruchamiamy aparat…'
  await nextTick()
  if (!navigator.mediaDevices?.getUserMedia) {
    errorMessage.value = 'Na tym urządzeniu nie znaleziono aparatu. Użyj telefonu z aparatem albo poproś uprawnionego managera o rejestrację.'
    statusMessage.value = ''
    startPending = false
    return
  }
  try {
    const reader = new BrowserQRCodeReader(undefined, {
      delayBetweenScanAttempts: 180,
      delayBetweenScanSuccess: 600
    })
    const scannerControls = await reader.decodeFromConstraints(
      { audio: false, video: { facingMode: { ideal: 'environment' } } },
      videoElement.value,
      result => {
        if (result && requestGeneration === generation && !accepting) {
          acceptValue(result.getText())
        }
      }
    )
    if (requestGeneration !== generation) {
      scannerControls.stop()
      return
    }
    controls = scannerControls
    statusMessage.value = 'Aparat jest aktywny.'
  } catch (error) {
    if (requestGeneration !== generation) return
    statusMessage.value = ''
    const name = String(error?.name || '')
    errorMessage.value = name === 'NotAllowedError'
      ? 'Nie zezwolono na użycie aparatu. Zmień uprawnienie przeglądarki i spróbuj ponownie.'
      : name === 'NotFoundError' || name === 'DevicesNotFoundError'
        ? 'Nie znaleziono dostępnego aparatu. Użyj telefonu z aparatem albo poproś uprawnionego managera o rejestrację.'
        : 'Nie udało się uruchomić aparatu. Spróbuj ponownie.'
  } finally {
    startPending = false
  }
}

const close = () => {
  stopScanner()
  emit('cancel')
}

onMounted(startScanner)
onBeforeUnmount(stopScanner)
</script>

<style scoped>
.work-time-scanner-overlay{position:fixed;inset:0;z-index:1800;display:grid;place-items:center;box-sizing:border-box;padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:rgba(15,23,42,.62);backdrop-filter:blur(4px)}.work-time-scanner{position:relative;width:min(100%,520px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:22px;border-radius:22px;background:#fff;box-shadow:0 24px 70px rgba(15,23,42,.35)}.work-time-scanner h2{margin:0 46px 5px 0;color:#111827}.work-time-scanner>p{margin:0 0 14px;color:#64748b}.work-time-scanner-close{position:absolute;top:12px;right:12px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:26px;font-weight:900}.work-time-scanner-video-wrap{position:relative;width:100%;aspect-ratio:1;overflow:hidden;border-radius:18px;background:#0f172a}.work-time-scanner-video-wrap video{width:100%;height:100%;object-fit:cover}.work-time-scanner-target{position:absolute;inset:15%;border:3px solid rgba(255,255,255,.92);border-radius:16px;box-shadow:0 0 0 999px rgba(15,23,42,.18)}.work-time-scanner-status,.work-time-scanner-error{margin:12px 0 0!important;padding:10px 12px;border-radius:12px;font-weight:750}.work-time-scanner-status{color:#166534!important;background:#dcfce7}.work-time-scanner-error{color:#991b1b!important;background:#fee2e2}.work-time-scanner-retry{min-height:44px;margin-top:10px;padding:0 16px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:850}@media(max-width:380px){.work-time-scanner{padding:18px 12px}.work-time-scanner-video-wrap{aspect-ratio:4/5}}
</style>
