<template>
  <main class="screen-with-topbar work-time-screen">
    <div class="zamawiarka-menu-topbar registration-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć" @click="router.push('/czas-pracy')">←</button>
      <h1 class="zamawiarka-menu-title">START/STOP</h1>
    </div>
    <div class="work-time-content">
      <section v-if="store.canManageTeamWorkTime" class="work-time-selector-card">
        <label class="work-time-selector-label">Pracownik</label>
        <EmployeeSearchSelect
          :model-value="store.selectedEmployeeId"
          :options="employeeOptions"
          :disabled="store.isLoadingEmployees || store.isSaving"
          aria-label="Wybierz pracownika do rejestracji czasu"
          placeholder="Wybierz pracownika"
          @update:model-value="changeEmployee"
        />
        <p v-if="store.isLoadingEmployees" class="work-time-selector-note">Pobieramy listę pracowników…</p>
      </section>
      <section class="work-time-card" aria-live="polite">
        <template v-if="store.requiresSelection"><h2>Wybierz pracownika</h2><p>Wskaż osobę, której obecność chcesz sprawdzić.</p></template>
        <template v-else-if="store.isLoadingState"><div class="work-time-spinner" aria-hidden="true"></div><h2>Sprawdzamy stan…</h2></template>
        <template v-else-if="store.requiresEmployeeProfile"><h2>Brak profilu pracownika</h2><p>Własna rejestracja czasu wymaga przypisanego profilu pracownika.</p></template>
        <template v-else-if="store.errorMessage">
          <h2>Nie udało się sprawdzić stanu</h2>
          <p>Stan wejścia lub wyjścia nie jest teraz potwierdzony.</p>
        </template>
        <template v-else-if="store.openEntry">
          <div class="work-time-action-wrap">
            <button class="work-time-action-circle is-stop" type="button" :disabled="busy" aria-label="Zakończ pracę" @click="openConfirmation('end')">STOP</button>
          </div>
          <div class="work-time-running-row">
            <p class="work-time-running-duration">{{ runningDuration }}</p>
            <button v-if="canEditOpenEntry" class="work-time-edit-open" type="button" aria-label="Edytuj godzinę wejścia i opis" :disabled="busy" @click="openEntryEditor">✎</button>
          </div>
          <p class="work-time-started-at">Praca trwa od: <strong>{{ formattedStart }}</strong></p>
        </template>
        <template v-else>
          <p v-if="store.selectedEmployee && !selectedCanStart" class="work-time-inactive">Nie można rozpocząć pracy osoby nieaktywnej lub zarchiwizowanej.</p>
          <div v-else class="work-time-action-wrap">
            <button class="work-time-action-circle is-start" type="button" :disabled="busy" aria-label="Rozpocznij pracę" @click="openConfirmation('start')">START</button>
          </div>
        </template>
        <p v-if="store.errorMessage" class="work-time-message error" role="alert">{{ store.errorMessage }}</p>
        <button v-if="store.errorMessage" class="work-time-retry" type="button" :disabled="busy" @click="reload">Sprawdź stan ponownie</button>
      </section>
    </div>
    <AppConfirmationDialog :open="confirmation !== null" :title="confirmationTitle" :message="confirmationMessage" :confirm-label="confirmationLabel" :pending-label="confirmationPendingLabel" :pending="store.isSaving" :error="confirmationError" @cancel="closeConfirmation" @confirm="confirmOperation">
      <WorkTimeActionBadge :action="confirmation || 'start'" />
      <label v-if="confirmation === 'start'" class="work-time-confirm-description">Opis zmiany <span>(opcjonalnie)</span><textarea v-model="shiftDescription" maxlength="200" :disabled="store.isSaving" placeholder="Dodaj krótki opis"></textarea></label>
    </AppConfirmationDialog>
    <WorkTimeEntryEditor
      v-if="entryEditorOpen && store.openEntry"
      :entry="store.openEntry"
      :employee-name="selectedEmployeeName"
      :time-zone="store.restaurantTimeZone"
      :server-now-millis="anchoredNowMillis"
      :pending="store.isSaving"
      :error="entryEditorError"
      @cancel="closeEntryEditor"
      @save="saveEntryEditor"
    />
    <WorkTimeQrScanner
      v-if="qrScannerOpen"
      :restaurant-id="authorizationStore.restaurantId || ''"
      @cancel="cancelQrScan"
      @scanned="acceptQrScan"
    />
  </main>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppConfirmationDialog from '../components/common/AppConfirmationDialog.vue'
import EmployeeSearchSelect from '../components/common/EmployeeSearchSelect.vue'
import WorkTimeActionBadge from '../components/workTime/WorkTimeActionBadge.vue'
import WorkTimeEntryEditor from '../components/workTime/WorkTimeEntryEditor.vue'
import WorkTimeQrScanner from '../components/workTime/WorkTimeQrScanner.vue'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useWorkTimeStore } from '../stores/workTimeStore.js'
import { buildEmployeeSelectOptions, getEmployeeSelectPresentation } from '../utils/employeeSelect.js'
import { formatWorkTimeDateTime, formatWorkTimeDuration } from '../utils/workTime.js'
const router=useRouter(), authorizationStore=useAuthorizationStore(), store=useWorkTimeStore()
const confirmation=ref(null), confirmationError=ref(''), shiftDescription=ref('')
const qrScannerOpen=ref(false), pendingQrOperation=ref(null), qrCredential=ref('')
const entryEditorOpen=ref(false), entryEditorError=ref('')
const localNowMillis=ref(Date.now())
let clockTimer=null
const busy=computed(()=>store.isLoadingState||store.isSaving||store.isLoadingEmployees)
const canEditOpenEntry=computed(()=>store.canManageTeamWorkTime&&store.canCorrectWorkTime)
const contextKey=computed(()=>`${authorizationStore.restaurantId||''}:${authorizationStore.employeeId||''}:${authorizationStore.hasPermission('can_use_work_time')}:${authorizationStore.hasPermission('can_manage_team_work_time')}:${authorizationStore.hasPermission('can_correct_work_time')}:${authorizationStore.hasPermission('can_register_work_time_without_qr')}:${authorizationStore.isOwner}`)
const requiresQrForOwnOperation=computed(()=>(
  !store.isManagedSelection &&
  !authorizationStore.isOwner &&
  !authorizationStore.hasPermission('can_register_work_time_without_qr')
))
const formattedStart=computed(()=>formatWorkTimeDateTime(store.openEntry?.effectiveStartedAtMillis ?? store.openEntry?.startedAtMillis,store.restaurantTimeZone))
const anchoredNowMillis=computed(()=>{
  if(!Number.isFinite(store.stateCalculatedAtMillis)||!Number.isFinite(store.stateReceivedAtMillis))return localNowMillis.value
  return store.stateCalculatedAtMillis+Math.max(0,localNowMillis.value-store.stateReceivedAtMillis)
})
const runningDuration=computed(()=>{
  const started=Number(store.openEntry?.effectiveStartedAtMillis ?? store.openEntry?.startedAtMillis)
  return Number.isFinite(started)?formatWorkTimeDuration(Math.max(0,anchoredNowMillis.value-started)):'—'
})
const employeeOptions=computed(()=>buildEmployeeSelectOptions(store.teamEmployees).map(option=>{
  const employee=store.teamEmployees.find(item=>item.id===option.value)
  const status=employee?.archived?'archiwalny':employee?.aktywny===false?'nieaktywny':''
  return status?{...option,label:`${option.label} (${status})`}:option
}))
const selectedEmployeeName=computed(()=>getEmployeeSelectPresentation(store.selectedEmployee).label)
const selectedCanStart=computed(()=>Boolean(store.selectedEmployee&&store.selectedEmployee.aktywny!==false&&!store.selectedEmployee.archived&&!store.selectedEmployee.deletionPending))
const confirmationTitle=computed(()=>confirmation.value==='start'?'Rozpocząć pracę?':'Zakończyć pracę?')
const confirmationMessage=computed(()=>{
  const operation=confirmation.value==='start'?'Rozpoczęcie':'Zakończenie'
  return `${operation} pracy osoby ${selectedEmployeeName.value} zostanie zapisane z aktualnym czasem serwera.`
})
const confirmationLabel=computed(()=>confirmation.value==='start'?'Rozpocznij pracę':'Zakończ pracę')
const confirmationPendingLabel=computed(()=>confirmation.value==='start'?'Rozpoczynanie…':'Kończenie…')
const reload=async()=>{try{await store.refreshState();localNowMillis.value=Date.now()}catch(error){if(!store.errorMessage)store.errorMessage=error.message}}
const openConfirmation=operation=>{
  confirmationError.value='';store.errorMessage='';qrCredential.value=''
  if(requiresQrForOwnOperation.value){pendingQrOperation.value=operation;qrScannerOpen.value=true;return}
  confirmation.value=operation
}
const cancelQrScan=()=>{qrScannerOpen.value=false;pendingQrOperation.value=null;qrCredential.value=''}
const acceptQrScan=credential=>{qrCredential.value=credential;qrScannerOpen.value=false;confirmation.value=pendingQrOperation.value;pendingQrOperation.value=null}
const closeConfirmation=()=>{
  if(store.isSaving)return
  const wasStart=confirmation.value==='start'
  confirmation.value=null
  confirmationError.value=''
  qrCredential.value=''
  if(wasStart)shiftDescription.value=''
}
const confirmOperation=async()=>{confirmationError.value='';try{confirmation.value==='start'?await store.start(shiftDescription.value.trim()||null,{qrCredential:qrCredential.value||null}):await store.end({qrCredential:qrCredential.value||null});confirmation.value=null;shiftDescription.value='';qrCredential.value='';localNowMillis.value=Date.now()}catch{confirmationError.value=store.errorMessage||'Nie udało się potwierdzić operacji.'}}
const openEntryEditor=()=>{if(store.openEntry){entryEditorError.value='';entryEditorOpen.value=true}}
const closeEntryEditor=()=>{if(!store.isSaving){entryEditorOpen.value=false;entryEditorError.value=''}}
const resetLocalForms=()=>{
  confirmation.value=null
  confirmationError.value=''
  shiftDescription.value=''
  qrScannerOpen.value=false
  pendingQrOperation.value=null
  qrCredential.value=''
  entryEditorOpen.value=false
  entryEditorError.value=''
}
const saveEntryEditor=async payload=>{
  entryEditorError.value=''
  try{
    await store.saveCorrection({entryId:store.openEntry.id,expectedRevision:store.openEntry.revision,...payload})
    localNowMillis.value=Date.now();closeEntryEditor()
  }catch{entryEditorError.value=store.errorMessage||'Nie udało się zapisać zmiany.'}
}
const changeEmployee=async employeeId=>{resetLocalForms();store.selectEmployee(employeeId);await reload()}
const initialize=async()=>{try{await store.loadTeamEmployees()}catch{};if(!store.requiresSelection){try{await reload()}catch{}}}
watch(contextKey,(next,previous)=>{if(next===previous)return;store.clearSensitiveData();resetLocalForms();initialize()})
const handleVisibility=()=>{if(document.visibilityState==='visible'&&!store.requiresSelection)reload()}
onMounted(()=>{initialize();clockTimer=window.setInterval(()=>{localNowMillis.value=Date.now()},1000);document.addEventListener('visibilitychange',handleVisibility)})
onBeforeUnmount(()=>{resetLocalForms();if(clockTimer)window.clearInterval(clockTimer);document.removeEventListener('visibilitychange',handleVisibility)})
</script>
<style scoped>
.work-time-screen{background:#f5f5f7}.registration-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;box-sizing:border-box;margin-bottom:0;padding-top:max(0px,env(safe-area-inset-top));background:#fff}
.work-time-content{display:grid;flex:1;min-height:0;width:min(100%,430px);margin:0 auto;gap:12px;box-sizing:border-box;overflow-y:auto;overflow-x:hidden;padding:18px 0 40px;-webkit-overflow-scrolling:touch}
.work-time-selector-card,.work-time-card{width:100%;box-sizing:border-box;border:1px solid #dbeafe;border-radius:24px;background:#fff;box-shadow:0 14px 34px rgba(15,23,42,.09)}
.work-time-selector-card{padding:16px}
.work-time-selector-label{display:block;margin:0 0 8px;color:#334155;font-size:13px;font-weight:850;text-align:center}
.work-time-selector-note{margin:8px 2px 0;color:#64748b;font-size:12px;text-align:center}
.work-time-card{position:relative;padding:30px 20px;text-align:center}
.work-time-card h2{margin:0;color:#111827;font-size:22px}
.work-time-card p{color:#64748b;line-height:1.45}
.work-time-action-wrap{display:grid;place-items:center;width:100%}
.work-time-action-circle{display:grid;width:clamp(180px,58vw,230px);max-width:calc(100vw - 64px);aspect-ratio:1;place-items:center;padding:0;border:8px solid currentColor;border-radius:50%;background:#fff;box-shadow:0 18px 38px rgba(15,23,42,.14);font:inherit;font-size:clamp(28px,9vw,40px);font-weight:950;letter-spacing:.04em;touch-action:manipulation;transition:transform .12s ease,background-color .12s ease,box-shadow .12s ease}
.work-time-action-circle.is-start{color:#16a34a}.work-time-action-circle.is-stop{color:#dc2626}.work-time-action-circle:not(:disabled):active{transform:scale(.97);background:#f8fafc;box-shadow:0 10px 24px rgba(15,23,42,.16)}
.work-time-action-circle:focus-visible{outline:4px solid #2563eb;outline-offset:5px}
.work-time-action-circle:disabled{cursor:wait;opacity:.55}
.work-time-running-row{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:18px}
.work-time-running-duration{margin:0!important;color:#166534!important;font-size:clamp(24px,8vw,34px);font-weight:950;font-variant-numeric:tabular-nums}
.work-time-started-at{margin:8px 0 0!important;color:#475569!important;font-size:14px}
.work-time-started-at strong{color:#1f2937}
.work-time-edit-open{display:grid;width:44px;height:44px;place-items:center;border:1px solid #86efac;border-radius:50%;color:#166534;background:#dcfce7;font-size:24px;font-weight:900}
.work-time-edit-open:focus-visible{outline:3px solid #2563eb;outline-offset:3px}
.work-time-confirm-description{display:grid;gap:7px;color:#334155;font-size:13px;font-weight:850;text-align:left}
.work-time-confirm-description span{font-weight:650}
.work-time-confirm-description textarea{width:100%;min-height:78px;box-sizing:border-box;resize:vertical;padding:11px 12px;border:1px solid #cbd5e1;border-radius:12px;color:#111827;background:#fff;font:inherit;font-weight:650}
.work-time-confirm-description textarea:focus-visible{outline:3px solid #93c5fd;outline-offset:1px}
.work-time-inactive{margin:0;padding:10px 12px;border-radius:12px;color:#991b1b!important;background:#fee2e2;font-weight:750}
.work-time-message{margin:14px 0 0;padding:10px 12px;border-radius:12px;font-weight:750}
.work-time-message.error{color:#991b1b;background:#fee2e2}
.work-time-retry{min-height:44px;margin-top:10px;padding:0 16px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:800}
.work-time-retry:disabled{opacity:.5}
.work-time-spinner{width:34px;height:34px;margin:0 auto 14px;border:4px solid #dbeafe;border-top-color:#2563eb;border-radius:50%;animation:spin .75s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media(max-width:380px){.work-time-content{gap:10px}.work-time-card{padding:24px 12px}.work-time-action-circle{max-width:calc(100vw - 56px)}}
</style>
