<template>
  <main class="screen-with-topbar current-work-screen">
    <div class="zamawiarka-menu-topbar current-work-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć" @click="router.push('/czas-pracy/rejestracja')">←</button>
      <h1 class="zamawiarka-menu-title">AKTUALNIE W PRACY</h1>
    </div>
    <div class="current-work-content">
      <p v-if="store.openTeamStale" class="current-work-stale" role="status">Dane mogą być nieaktualne. Sprawdź je ponownie.</p>
      <div v-if="store.isLoadingOpenTeam && !store.openTeamLoadedContextKey" class="current-work-loading" aria-live="polite">
        <div class="current-work-spinner" aria-hidden="true"></div>
        <strong>Pobieramy bieżące obecności…</strong>
      </div>
      <div v-else-if="store.openTeamError && !store.openTeamLoadedContextKey" class="current-work-empty">
        <h2>Nie udało się pobrać listy</h2>
        <p>{{ store.openTeamError }}</p>
        <button type="button" @click="refresh">Sprawdź ponownie</button>
      </div>
      <div v-else-if="sortedEntries.length === 0" class="current-work-empty">
        <h2>Nikt nie ma otwartej obecności</h2>
        <p>Lista pojawi się po zapisaniu rozpoczęcia pracy.</p>
      </div>
      <div v-else class="current-work-list">
        <article v-for="item in sortedEntries" :key="`${item.employee.id}:${item.entry.id}:${item.entry.revision}`" class="current-work-card">
          <div class="current-work-card-main">
            <div class="current-work-person">
              <strong>{{ employeeName(item.employee) }}</strong>
              <span v-if="employeeStatus(item.employee)" class="current-work-status">{{ employeeStatus(item.employee) }}</span>
            </div>
            <dl>
              <div><dt>Praca trwa od</dt><dd>{{ formatWorkTimeDateTime(entryStart(item), store.restaurantTimeZone) }}</dd></div>
              <div><dt>Czas obecności</dt><dd>{{ runningDuration(item.entry) }}</dd></div>
            </dl>
            <button class="current-work-actions-toggle" type="button" :aria-expanded="expandedEntryId === item.entry.id" @click="toggleActions(item.entry.id)">
              {{ expandedEntryId === item.entry.id ? 'Ukryj akcje' : 'Pokaż akcje' }}
            </button>
          </div>
          <div v-if="expandedEntryId === item.entry.id" class="current-work-actions">
            <button type="button" :disabled="store.isSaving" @click="openEndConfirmation(item)">Zakończ obecność</button>
            <button v-if="store.canCorrectWorkTime" type="button" :disabled="store.isSaving" @click="openCorrection(item)">Skoryguj godziny i zakończ</button>
          </div>
        </article>
      </div>
    </div>

    <AppConfirmationDialog
      :open="Boolean(endCandidate)"
      title="Zakończyć obecność?"
      :message="endConfirmationMessage"
      confirm-label="Zakończ obecność"
      pending-label="Kończenie…"
      :pending="store.isSaving"
      :error="endError"
      @cancel="closeEndConfirmation"
      @confirm="confirmEnd"
    />

    <div v-if="correction.open" class="current-work-modal-overlay" @click.self="closeCorrection">
      <section class="current-work-modal" role="dialog" aria-modal="true" aria-labelledby="current-work-correction-title">
        <button class="current-work-modal-close" type="button" aria-label="Zamknij" :disabled="store.isSaving" @click="closeCorrection">×</button>
        <h2 id="current-work-correction-title">Skoryguj i zakończ obecność</h2>
        <p>Osoba: <strong>{{ correction.employeeName }}</strong></p>
        <div class="current-work-date-stack">
          <WorkTimeDateTimeRow v-model:date-value="correction.startDate" v-model:time-value="correction.startTime" date-label="Data od" time-label="Godzina od" @time-blur="normalizeCorrectionTime('startTime')" />
          <WorkTimeDateTimeRow v-model:date-value="correction.endDate" v-model:time-value="correction.endTime" date-label="Data do" time-label="Godzina do" @time-blur="normalizeCorrectionTime('endTime')" />
        </div>
        <label class="current-work-field">Opis zmiany <span>(opcjonalnie)</span><textarea v-model="correction.description" maxlength="200" rows="3"></textarea></label>
        <label class="current-work-field">Powód korekty<textarea v-model="correction.reason" maxlength="200" rows="3" placeholder="Podaj powód zmiany godzin"></textarea></label>
        <div class="current-work-preview">
          <strong>Potwierdź wartości</strong>
          <span>Przed: {{ correction.beforeLabel }}</span>
          <span>Po: {{ correctionAfterLabel }}</span>
        </div>
        <p v-if="correction.error" class="current-work-error" role="alert">{{ correction.error }}</p>
        <div class="current-work-modal-actions">
          <button type="button" :disabled="store.isSaving" @click="closeCorrection">Anuluj</button>
          <button class="primary" type="button" :disabled="store.isSaving" @click="confirmCorrection">{{ store.isSaving ? 'Zapisywanie…' : 'Skoryguj i zakończ' }}</button>
        </div>
      </section>
    </div>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppConfirmationDialog from '../components/common/AppConfirmationDialog.vue'
import WorkTimeDateTimeRow from '../components/workTime/WorkTimeDateTimeRow.vue'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useWorkTimeStore } from '../stores/workTimeStore.js'
import { compareEmployeeSelectItems, getEmployeeSelectPresentation } from '../utils/employeeSelect.js'
import { formatWorkTimeDateTime, formatWorkTimeDuration, getWorkTimeErrorCode, localDateTimeToMillis, normalizeWorkTimeClockInput } from '../utils/workTime.js'

const router = useRouter()
const authorizationStore = useAuthorizationStore()
const store = useWorkTimeStore()
const localNowMillis = ref(Date.now())
const expandedEntryId = ref(null)
const endCandidate = ref(null)
const endError = ref('')
let clockTimer = null
let refreshTimer = null

const correction = reactive({
  open: false, employeeId: '', entryId: '', expectedRevision: 0,
  employeeName: '', startDate: '', startTime: '', endDate: '', endTime: '',
  description: '', reason: '', beforeLabel: '', error: ''
})

const contextKey = computed(() => `${authorizationStore.restaurantId || ''}:${authorizationStore.employeeId || ''}:${authorizationStore.isOwner}:${authorizationStore.hasPermission('can_manage_team_work_time')}:${authorizationStore.hasPermission('can_correct_work_time')}`)
const sortedEntries = computed(() => store.openTeamEntries.slice().sort((left, right) => compareEmployeeSelectItems(left.employee, right.employee)))
const anchoredNowMillis = computed(() => {
  if (!Number.isFinite(store.openTeamCalculatedAtMillis) || !Number.isFinite(store.openTeamReceivedAtMillis)) return localNowMillis.value
  return store.openTeamCalculatedAtMillis + Math.max(0, localNowMillis.value - store.openTeamReceivedAtMillis)
})
const entryStart = item => Number(item?.entry?.effectiveStartedAtMillis ?? item?.entry?.startedAtMillis)
const employeeName = employee => getEmployeeSelectPresentation(employee).label || 'Pracownik'
const employeeStatus = employee => employee?.archived ? 'Archiwalny' : employee?.aktywny === false ? 'Nieaktywny' : ''
const runningDuration = entry => formatWorkTimeDuration(Math.max(0, anchoredNowMillis.value - Number(entry?.effectiveStartedAtMillis ?? entry?.startedAtMillis)))
const endConfirmationMessage = computed(() => endCandidate.value ? `Obecność osoby ${employeeName(endCandidate.value.employee)} zostanie zakończona z aktualną godziną serwera.` : '')

const localInputParts = value => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: store.restaurantTimeZone || 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).filter(part => part.type !== 'literal').map(part => [part.type, part.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}
const correctionStartMillis = computed(() => localDateTimeToMillis({ date: correction.startDate, time: correction.startTime, timeZone: store.restaurantTimeZone }))
const correctionEndMillis = computed(() => localDateTimeToMillis({ date: correction.endDate, time: correction.endTime, timeZone: store.restaurantTimeZone }))
const correctionAfterLabel = computed(() => Number.isFinite(correctionStartMillis.value) && Number.isFinite(correctionEndMillis.value) ? `${formatWorkTimeDateTime(correctionStartMillis.value, store.restaurantTimeZone)} – ${formatWorkTimeDateTime(correctionEndMillis.value, store.restaurantTimeZone)}` : 'Nieprawidłowa data lub godzina')

const toggleActions = entryId => { expandedEntryId.value = expandedEntryId.value === entryId ? null : entryId }
const refresh = async ({ silent = false } = {}) => { try { await store.loadOpenTeam({ silent }) } catch {} }
const openEndConfirmation = item => { endCandidate.value = item; endError.value = '' }
const closeEndConfirmation = () => { if (!store.isSaving) { endCandidate.value = null; endError.value = '' } }
const staleMessage = error => ['work-time/stale-open-entry', 'work-time/revision-conflict'].some(code => getWorkTimeErrorCode(error).includes(code)) ? 'Ta obecność została już zakończona lub zmieniona. Lista została odświeżona.' : store.openTeamError || 'Nie udało się zakończyć obecności.'
const confirmEnd = async () => {
  const item = endCandidate.value
  if (!item) return
  endError.value = ''
  try {
    await store.endOpenTeamEntry({ employeeId: item.employee.id, entryId: item.entry.id, expectedRevision: item.entry.revision })
    endCandidate.value = null
    expandedEntryId.value = null
  } catch (error) { endError.value = staleMessage(error) }
}
const openCorrection = item => {
  const start = localInputParts(entryStart(item))
  const end = localInputParts(anchoredNowMillis.value)
  Object.assign(correction, {
    open: true, employeeId: item.employee.id, entryId: item.entry.id,
    expectedRevision: item.entry.revision, employeeName: employeeName(item.employee),
    startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time,
    description: item.entry.description || '', reason: '',
    beforeLabel: `${formatWorkTimeDateTime(entryStart(item), store.restaurantTimeZone)} – nadal trwa`, error: ''
  })
}
const closeCorrection = () => { if (!store.isSaving) Object.assign(correction, { open: false, employeeId: '', entryId: '', error: '', reason: '' }) }
const normalizeCorrectionTime = field => { correction[field] = normalizeWorkTimeClockInput(correction[field]) }
const confirmCorrection = async () => {
  normalizeCorrectionTime('startTime'); normalizeCorrectionTime('endTime'); correction.error = ''
  if (!Number.isFinite(correctionStartMillis.value) || !Number.isFinite(correctionEndMillis.value) || correctionEndMillis.value <= correctionStartMillis.value) { correction.error = 'Wybierz prawidłowy początek i koniec obecności.'; return }
  if (correctionEndMillis.value > anchoredNowMillis.value + 60_000 || correctionStartMillis.value > anchoredNowMillis.value) { correction.error = 'Godziny nie mogą być z przyszłości.'; return }
  if (correction.reason.trim().length < 3) { correction.error = 'Podaj krótki powód korekty (co najmniej 3 znaki).'; return }
  try {
    await store.correctAndEndOpenTeamEntry({
      employeeId: correction.employeeId, entryId: correction.entryId,
      expectedRevision: correction.expectedRevision,
      startedAtMillis: correctionStartMillis.value, endedAtMillis: correctionEndMillis.value,
      description: correction.description.trim() || null, reason: correction.reason.trim()
    })
    closeCorrection(); expandedEntryId.value = null
  } catch (error) { correction.error = staleMessage(error) }
}
const handleVisibility = () => { if (document.visibilityState === 'visible') refresh({ silent: true }) }
const clearForms = () => { expandedEntryId.value = null; endCandidate.value = null; endError.value = ''; Object.assign(correction, { open: false, employeeId: '', entryId: '', error: '', reason: '' }) }

watch(contextKey, () => {
  clearForms()
  if (!store.canViewOpenTeamWorkTime) { store.clearOpenTeamData(); router.replace('/czas-pracy'); return }
  refresh()
})
onMounted(() => {
  if (!store.canViewOpenTeamWorkTime) { router.replace('/czas-pracy'); return }
  refresh()
  clockTimer = window.setInterval(() => { localNowMillis.value = Date.now() }, 1000)
  refreshTimer = window.setInterval(() => { if (document.visibilityState === 'visible') refresh({ silent: true }) }, 60_000)
  document.addEventListener('visibilitychange', handleVisibility)
})
onBeforeUnmount(() => {
  clearForms()
  if (clockTimer) window.clearInterval(clockTimer)
  if (refreshTimer) window.clearInterval(refreshTimer)
  document.removeEventListener('visibilitychange', handleVisibility)
})
</script>

<style scoped>
.current-work-screen{background:#f5f5f7}.current-work-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;box-sizing:border-box;margin-bottom:0;padding-top:max(0px,env(safe-area-inset-top));background:#fff}.current-work-content{flex:1;min-height:0;width:min(100%,720px);margin:0 auto;box-sizing:border-box;overflow-y:auto;overflow-x:hidden;padding:16px 0 40px;-webkit-overflow-scrolling:touch}.current-work-list{display:grid;gap:10px}.current-work-card,.current-work-empty,.current-work-loading{border:1px solid #dbeafe;border-radius:18px;background:#fff;box-shadow:0 8px 24px rgba(15,23,42,.06)}.current-work-card-main{padding:15px}.current-work-person{display:flex;align-items:center;justify-content:space-between;gap:10px}.current-work-person strong{color:#111827;font-size:17px}.current-work-status{padding:4px 8px;border-radius:999px;color:#92400e;background:#fef3c7;font-size:10px;font-weight:900;text-transform:uppercase}.current-work-card dl{display:grid;gap:7px;margin:12px 0}.current-work-card dl div{display:grid;grid-template-columns:125px minmax(0,1fr);gap:8px}.current-work-card dt{color:#64748b;font-size:12px;font-weight:800}.current-work-card dd{margin:0;color:#1f2937;font-size:13px;font-weight:800;text-align:right;font-variant-numeric:tabular-nums}.current-work-actions-toggle{width:100%;min-height:44px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:850}.current-work-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:12px 15px 15px;border-top:1px solid #e2e8f0}.current-work-actions button,.current-work-empty button{min-height:46px;padding:0 12px;border:1px solid #cbd5e1;border-radius:12px;color:#334155;background:#fff;font-weight:850}.current-work-actions button:first-child{border-color:#fecaca;color:#b91c1c;background:#fef2f2}.current-work-empty,.current-work-loading{padding:24px;text-align:center}.current-work-empty h2{margin:0;color:#111827;font-size:20px}.current-work-empty p{color:#64748b}.current-work-stale,.current-work-error{padding:11px 13px;border-radius:12px;color:#991b1b;background:#fee2e2;font-weight:750}.current-work-stale{margin:0 0 10px}.current-work-spinner{width:34px;height:34px;margin:0 auto 12px;border:4px solid #dbeafe;border-top-color:#2563eb;border-radius:50%;animation:spin .75s linear infinite}.current-work-modal-overlay{position:fixed;inset:0;z-index:1400;display:grid;place-items:center;padding:12px;background:rgba(15,23,42,.48);backdrop-filter:blur(3px)}.current-work-modal{position:relative;width:min(100%,560px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:22px;border-radius:20px;background:#fff;box-shadow:0 24px 70px rgba(15,23,42,.32)}.current-work-modal h2{margin:0 44px 8px 0}.current-work-modal-close{position:absolute;top:12px;right:12px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:26px;font-weight:900}.current-work-date-stack{display:grid;gap:10px;margin:16px 0}.current-work-field{display:grid;gap:7px;margin-top:12px;color:#334155;font-size:13px;font-weight:850}.current-work-field span{font-weight:650}.current-work-field textarea{width:100%;min-height:76px;box-sizing:border-box;resize:vertical;padding:11px;border:1px solid #cbd5e1;border-radius:12px;font:inherit}.current-work-preview{display:grid;gap:5px;margin-top:14px;padding:12px;border-radius:12px;color:#334155;background:#f1f5f9;font-size:13px}.current-work-modal-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:16px}.current-work-modal-actions button{min-height:46px;padding:0 16px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;font-weight:850}.current-work-modal-actions .primary{border-color:#2563eb;color:#fff;background:#2563eb}@keyframes spin{to{transform:rotate(360deg)}}
@media(max-width:520px){.current-work-actions{grid-template-columns:1fr}.current-work-modal{padding:20px 16px}.current-work-modal-actions{display:grid;grid-template-columns:1fr}.current-work-modal-actions button{width:100%}}
@media(max-width:375px){.current-work-content{padding-top:10px}.current-work-card-main{padding:13px 12px}.current-work-card dl div{grid-template-columns:102px minmax(0,1fr);gap:5px}.current-work-card dd{font-size:12px}}
</style>
