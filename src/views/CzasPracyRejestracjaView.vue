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
      <button v-if="store.canViewOpenTeamWorkTime" class="work-time-current-button" type="button" :disabled="store.isLoadingOpenTeam && !store.openTeamLoadedContextKey" @click="router.push('/czas-pracy/aktualnie-w-pracy')">
        {{ currentWorkButtonLabel }}
      </button>
      <p v-if="store.canViewOpenTeamWorkTime && store.openTeamStale" class="work-time-current-stale">Liczba może być nieaktualna — sprawdź listę ponownie.</p>
    </div>
    <AppConfirmationDialog :open="confirmation !== null" :title="confirmationTitle" :message="confirmationMessage" :confirm-label="confirmationLabel" :pending-label="confirmationPendingLabel" :pending="store.isSaving" :error="confirmationError" @cancel="closeConfirmation" @confirm="confirmOperation">
      <WorkTimeActionBadge :action="confirmation || 'start'" />
      <label v-if="confirmation === 'start'" class="work-time-confirm-description">Opis zmiany <span>(opcjonalnie)</span><textarea v-model="shiftDescription" maxlength="200" :disabled="store.isSaving" placeholder="Dodaj krótki opis"></textarea></label>
    </AppConfirmationDialog>
    <div v-if="entryEditor.open" class="work-time-edit-overlay" @click.self="requestCloseEntryEditor">
      <section class="work-time-edit-modal" role="dialog" aria-modal="true" aria-labelledby="open-entry-edit-title">
        <button class="work-time-edit-close" type="button" aria-label="Zamknij" :disabled="store.isSaving" @click="requestCloseEntryEditor">×</button>
        <h2 id="open-entry-edit-title">Edytuj otwartą obecność</h2>
        <p>Osoba: <strong>{{ selectedEmployeeName }}</strong></p>
        <div class="work-time-edit-grid">
          <WorkTimeDateTimeRow
            v-model:date-value="entryEditor.startDate"
            v-model:time-value="entryEditor.startTime"
            date-label="Data od"
            time-label="Godzina od"
            time-placeholder="08:00"
            @time-blur="normalizeEditorTime"
          />
        </div>
        <label class="work-time-reason-label">Opis zmiany <span>(opcjonalnie)</span><textarea v-model="entryEditor.description" maxlength="200" placeholder="Dodaj krótki opis"></textarea></label>
        <label v-if="editorTimeChanged" class="work-time-reason-label">Powód korekty<textarea v-model="entryEditor.reason" maxlength="200" placeholder="Podaj powód zmiany godziny"></textarea></label>
        <p v-if="entryEditor.error" class="work-time-field-error" role="alert">{{ entryEditor.error }}</p>
        <div v-if="entryEditor.confirming" class="work-time-edit-confirmation"><strong>Potwierdź zmianę</strong><span>Przed: {{ formattedStart }}</span><span>Po: {{ editorAfterLabel }}</span></div>
        <div class="work-time-edit-actions"><button v-if="entryEditor.confirming" type="button" :disabled="store.isSaving" @click="entryEditor.confirming=false">Wróć</button><button class="primary" type="button" :disabled="store.isSaving" @click="entryEditor.confirming ? saveEntryEditor() : prepareEntryEditor()">{{ store.isSaving ? 'Zapisywanie…' : entryEditor.confirming ? 'Potwierdź i zapisz' : 'Zapisz' }}</button></div>
      </section>
    </div>
    <AppConfirmationDialog :open="discardEditorOpen" title="Odrzucić niezapisane zmiany?" message="Zmiany godziny wejścia lub opisu nie zostaną zapisane." confirm-label="Odrzuć zmiany" cancel-label="Kontynuuj edycję" danger @cancel="discardEditorOpen=false" @confirm="discardEntryEditor" />
    <WorkTimeQrScanner
      v-if="qrScannerOpen"
      :restaurant-id="authorizationStore.restaurantId || ''"
      @cancel="cancelQrScan"
      @scanned="acceptQrScan"
    />
  </main>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppConfirmationDialog from '../components/common/AppConfirmationDialog.vue'
import EmployeeSearchSelect from '../components/common/EmployeeSearchSelect.vue'
import WorkTimeDateTimeRow from '../components/workTime/WorkTimeDateTimeRow.vue'
import WorkTimeActionBadge from '../components/workTime/WorkTimeActionBadge.vue'
import WorkTimeQrScanner from '../components/workTime/WorkTimeQrScanner.vue'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useWorkTimeStore } from '../stores/workTimeStore.js'
import { buildEmployeeSelectOptions, getEmployeeSelectPresentation } from '../utils/employeeSelect.js'
import {
  formatWorkTimeDateTime,
  formatWorkTimeDuration,
  localDateTimeToMillis,
  normalizeWorkTimeClockInput
} from '../utils/workTime.js'
const router=useRouter(), authorizationStore=useAuthorizationStore(), store=useWorkTimeStore()
const confirmation=ref(null), confirmationError=ref(''), shiftDescription=ref(''), discardEditorOpen=ref(false)
const qrScannerOpen=ref(false), pendingQrOperation=ref(null), qrCredential=ref('')
const localNowMillis=ref(Date.now())
let clockTimer=null, openTeamRefreshTimer=null
const entryEditor=reactive({open:false,startDate:'',startTime:'',initialStartDate:'',initialStartTime:'',initialDescription:'',description:'',reason:'',confirming:false,error:''})
const busy=computed(()=>store.isLoadingState||store.isSaving||store.isLoadingEmployees)
const canEditOpenEntry=computed(()=>store.canManageTeamWorkTime&&store.canCorrectWorkTime)
const contextKey=computed(()=>`${authorizationStore.restaurantId||''}:${authorizationStore.employeeId||''}:${authorizationStore.hasPermission('can_use_work_time')}:${authorizationStore.hasPermission('can_manage_team_work_time')}:${authorizationStore.hasPermission('can_correct_work_time')}:${authorizationStore.hasPermission('can_register_work_time_without_qr')}:${authorizationStore.isOwner}`)
const requiresQrForOwnOperation=computed(()=>(
  !store.isManagedSelection &&
  !authorizationStore.isOwner &&
  !authorizationStore.hasPermission('can_register_work_time_without_qr')
))
const currentWorkButtonLabel=computed(()=>store.isLoadingOpenTeam&&!store.openTeamLoadedContextKey?'Aktualnie w pracy (…)':`Aktualnie w pracy (${store.openTeamEntries.length})`)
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
const localInputParts=value=>{
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:store.restaurantTimeZone||'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]))
  return {date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`}
}
const currentEditorStart=computed(()=>Number(store.openEntry?.effectiveStartedAtMillis ?? store.openEntry?.startedAtMillis))
const proposedEditorStart=computed(()=>{
  if(
    entryEditor.startDate===entryEditor.initialStartDate&&
    entryEditor.startTime===entryEditor.initialStartTime
  )return currentEditorStart.value
  return localDateTimeToMillis({date:entryEditor.startDate,time:entryEditor.startTime,timeZone:store.restaurantTimeZone})
})
const editorTimeChanged=computed(()=>Number.isFinite(proposedEditorStart.value)&&proposedEditorStart.value!==currentEditorStart.value)
const entryEditorDirty=computed(()=>entryEditor.open&&(
  entryEditor.startDate!==entryEditor.initialStartDate||
  entryEditor.startTime!==entryEditor.initialStartTime||
  entryEditor.description!==entryEditor.initialDescription
))
const editorAfterLabel=computed(()=>Number.isFinite(proposedEditorStart.value)?formatWorkTimeDateTime(proposedEditorStart.value,store.restaurantTimeZone):'Nieprawidłowa data lub godzina')
const normalizeEditorTime=()=>{entryEditor.startTime=normalizeWorkTimeClockInput(entryEditor.startTime)}
const openEntryEditor=()=>{
  if(!store.openEntry)return
  const parts=localInputParts(currentEditorStart.value)
  const description=store.openEntry.description||''
  Object.assign(entryEditor,{open:true,startDate:parts.date,startTime:parts.time,initialStartDate:parts.date,initialStartTime:parts.time,initialDescription:description,description,reason:'',confirming:false,error:''})
}
const closeEntryEditor=()=>{if(!store.isSaving)Object.assign(entryEditor,{open:false,initialStartDate:'',initialStartTime:'',initialDescription:'',confirming:false,error:'',reason:''})}
const requestCloseEntryEditor=()=>{if(store.isSaving)return;if(entryEditorDirty.value){discardEditorOpen.value=true;return}closeEntryEditor()}
const discardEntryEditor=()=>{discardEditorOpen.value=false;closeEntryEditor()}
const resetLocalForms=()=>{
  confirmation.value=null
  confirmationError.value=''
  shiftDescription.value=''
  qrScannerOpen.value=false
  pendingQrOperation.value=null
  qrCredential.value=''
  discardEditorOpen.value=false
  Object.assign(entryEditor,{open:false,initialStartDate:'',initialStartTime:'',initialDescription:'',confirming:false,error:'',reason:''})
}
const prepareEntryEditor=()=>{
  normalizeEditorTime();entryEditor.error=''
  if(!Number.isFinite(proposedEditorStart.value)){entryEditor.error='Wybierz prawidłową datę i godzinę wejścia.';return}
  if(proposedEditorStart.value>Date.now()){entryEditor.error='Godzina wejścia nie może być z przyszłości.';return}
  if(!editorTimeChanged.value&&(entryEditor.description.trim()||null)===(store.openEntry?.description||null)){entryEditor.error='Nie zmieniono godziny ani opisu.';return}
  if(editorTimeChanged.value&&entryEditor.reason.trim().length<3){entryEditor.error='Podaj krótki powód zmiany godziny (co najmniej 3 znaki).';return}
  entryEditor.confirming=true
}
const saveEntryEditor=async()=>{
  entryEditor.error=''
  try{
    await store.saveCorrection({entryId:store.openEntry.id,expectedRevision:store.openEntry.revision,startedAtMillis:proposedEditorStart.value,endedAtMillis:null,description:entryEditor.description.trim()||null,reason:editorTimeChanged.value?entryEditor.reason.trim():null})
    localNowMillis.value=Date.now();closeEntryEditor()
  }catch{entryEditor.error=store.errorMessage||'Nie udało się zapisać zmiany.'}
}
const changeEmployee=async employeeId=>{resetLocalForms();store.selectEmployee(employeeId);await reload()}
const initialize=async()=>{try{await store.loadTeamEmployees()}catch{};if(store.canViewOpenTeamWorkTime){try{await store.loadOpenTeam()}catch{}};if(!store.requiresSelection){try{await reload()}catch{}}}
watch(contextKey,(next,previous)=>{if(next===previous)return;store.clearSensitiveData();resetLocalForms();initialize()})
const handleVisibility=()=>{if(document.visibilityState==='visible'){if(!store.requiresSelection)reload();if(store.canViewOpenTeamWorkTime)store.loadOpenTeam({silent:true}).catch(()=>{})}}
onMounted(()=>{initialize();clockTimer=window.setInterval(()=>{localNowMillis.value=Date.now()},1000);openTeamRefreshTimer=window.setInterval(()=>{if(document.visibilityState==='visible'&&store.canViewOpenTeamWorkTime)store.loadOpenTeam({silent:true}).catch(()=>{})},60000);document.addEventListener('visibilitychange',handleVisibility)})
onBeforeUnmount(()=>{resetLocalForms();if(clockTimer)window.clearInterval(clockTimer);if(openTeamRefreshTimer)window.clearInterval(openTeamRefreshTimer);document.removeEventListener('visibilitychange',handleVisibility)})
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
.work-time-current-button{width:100%;min-height:52px;border:1px solid #bfdbfe;border-radius:16px;color:#1d4ed8;background:#eff6ff;font-size:15px;font-weight:900}.work-time-current-button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}.work-time-current-stale{margin:-4px 4px 0;color:#991b1b;font-size:12px;font-weight:750;text-align:center}
.work-time-confirm-description,.work-time-reason-label{display:grid;gap:7px;color:#334155;font-size:13px;font-weight:850;text-align:left}
.work-time-reason-label{margin-top:14px}
.work-time-confirm-description span,.work-time-reason-label span{font-weight:650}
.work-time-confirm-description textarea,.work-time-reason-label textarea{width:100%;min-height:78px;box-sizing:border-box;resize:vertical;padding:11px 12px;border:1px solid #cbd5e1;border-radius:12px;color:#111827;background:#fff;font:inherit;font-weight:650}
.work-time-confirm-description textarea:focus-visible,.work-time-reason-label textarea:focus-visible{outline:3px solid #93c5fd;outline-offset:1px}
.work-time-field-error{margin:8px 0 0!important;color:#991b1b!important;font-size:13px;font-weight:750;text-align:left}
.work-time-inactive{margin:0;padding:10px 12px;border-radius:12px;color:#991b1b!important;background:#fee2e2;font-weight:750}
.work-time-message{margin:14px 0 0;padding:10px 12px;border-radius:12px;font-weight:750}
.work-time-message.error{color:#991b1b;background:#fee2e2}
.work-time-retry{min-height:44px;margin-top:10px;padding:0 16px;border:1px solid #bfdbfe;border-radius:12px;color:#1d4ed8;background:#eff6ff;font-weight:800}
.work-time-retry:disabled{opacity:.5}
.work-time-spinner{width:34px;height:34px;margin:0 auto 14px;border:4px solid #dbeafe;border-top-color:#2563eb;border-radius:50%;animation:spin .75s linear infinite}
.work-time-edit-overlay{position:fixed;inset:0;z-index:1500;display:grid;place-items:center;padding:12px;background:rgba(15,23,42,.5);backdrop-filter:blur(3px)}
.work-time-edit-modal{position:relative;width:min(100%,520px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:22px;border-radius:20px;background:#fff;box-shadow:0 24px 70px rgba(15,23,42,.3);text-align:left}
.work-time-edit-modal h2{margin:0 44px 8px 0}
.work-time-edit-close{position:absolute;top:12px;right:12px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:25px;font-weight:900}
.work-time-edit-grid{min-width:0;min-inline-size:0;margin-top:14px}
.work-time-edit-confirmation{display:grid;gap:4px;margin-top:12px;padding:12px;border-radius:12px;color:#334155;background:#f1f5f9;font-size:13px}
.work-time-edit-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}
.work-time-edit-actions button{min-height:46px;padding:0 16px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;font-weight:850}
.work-time-edit-actions .primary{border-color:#2563eb;color:#fff;background:#2563eb}
@keyframes spin{to{transform:rotate(360deg)}}
@media(max-width:520px){.work-time-edit-modal{padding:20px 16px}}
@media(max-width:380px){.work-time-content{gap:10px}.work-time-card{padding:24px 12px}.work-time-action-circle{max-width:calc(100vw - 56px)}.work-time-edit-actions{display:grid}.work-time-edit-actions .primary{order:-1}}
</style>
