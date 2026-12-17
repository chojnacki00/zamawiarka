<template>
  <main class="screen-with-topbar work-time-history-screen">
    <div class="zamawiarka-menu-topbar history-topbar">
      <button class="zamawiarka-menu-back" type="button" aria-label="Wróć" @click="router.push('/czas-pracy')">←</button>
      <h1 class="zamawiarka-menu-title">{{ pageTitle }}</h1>
    </div>
    <div class="scroll-area history-content">
      <section v-if="store.canManageTeamWorkTime" class="history-panel history-selector">
        <label>Pracownik</label>
        <EmployeeSearchSelect :model-value="store.selectedEmployeeId" :options="employeeOptions" :disabled="store.isLoadingEmployees || store.isLoadingHistory" aria-label="Wybierz pracownika do historii obecności" placeholder="Wybierz pracownika" @update:model-value="changeEmployee" />
      </section>
      <section class="history-panel history-filter" aria-label="Zakres historii">
        <div class="history-filter-heading"><h2>Zakres historii</h2></div>
        <div class="history-filter-grid">
          <WorkTimeDateTimeRow v-model:date-value="draftRange.dateFrom" v-model:time-value="draftRange.timeFrom" date-label="Data od" time-label="Godzina od" time-placeholder="00:00" @time-blur="normalizeDraftTime('timeFrom')" />
          <WorkTimeDateTimeRow v-model:date-value="draftRange.dateTo" v-model:time-value="draftRange.timeTo" date-label="Data do" time-label="Godzina do" time-placeholder="23:59" @time-blur="normalizeDraftTime('timeTo')" />
        </div>
        <p v-if="draftRange.timeTo === '00:00'" class="history-range-help">00:00 to początek dnia. Aby uwzględnić cały dzień, wybierz 23:59.</p>
        <button class="history-apply" type="button" :disabled="store.isLoadingHistory" @click="applyRange">{{ store.isLoadingHistory ? 'Pobieranie…' : 'Zastosuj' }}</button>
      </section>
      <section v-if="store.historySummary" class="history-panel history-summary" aria-live="polite">
        <span>Łączny czas w wybranym zakresie</span><strong>{{ formatDuration(liveTotalMilliseconds) }}</strong>
        <small v-if="store.historySummary.includesOpenEntry">W tym trwająca obecność: {{ formatDuration(liveRunningMilliseconds) }}</small><small>{{ appliedRangeDescription }}</small>
      </section>
      <button v-if="store.canCorrectWorkTime && !store.requiresSelection" class="history-add" type="button" @click="openAddForm">+ Dodaj obecność</button>
      <section v-if="store.requiresSelection" class="history-empty"><h2>Wybierz pracownika</h2><p>Wskaż osobę, której historię chcesz zobaczyć.</p></section>
      <section v-else-if="store.requiresEmployeeProfile" class="history-empty"><h2>Brak profilu pracownika</h2><p>Własna historia czasu wymaga przypisanego profilu pracownika.</p></section>
      <section v-else-if="store.isLoadingHistory && !store.history.length" class="history-empty"><div class="history-spinner"></div><p>Pobieramy historię…</p></section>
      <section v-else-if="!store.history.length" class="history-empty"><h2>Brak obecności w tym zakresie</h2><p>Zmień zakres albo wybierz inną osobę.</p></section>
      <section v-else class="history-list" aria-label="Historia czasu pracy">
        <article v-for="entry in store.history" :key="entry.id" class="history-entry" :class="{ open: entry.isOpen, cancelled: entry.isCancelled }">
          <div v-if="entry.isOpen || entry.isCancelled || entry.isManual || entry.correctionState === 'corrected'" class="history-entry-badges">
            <span v-if="entry.isOpen">OTWARTA</span><span v-if="entry.isCancelled" class="cancelled">ANULOWANA</span><span v-else-if="entry.isManual" class="manual">DODANA RĘCZNIE</span><span v-else-if="entry.correctionState === 'corrected'" class="corrected">SKORYGOWANA</span>
          </div>
          <dl><div><dt>Otwarto</dt><dd>{{ formatDateTime(entry.effectiveStartedAtMillis, entry.restaurantTimeZone) }}</dd></div><div><dt>Zamknięto</dt><dd>{{ entry.effectiveEndedAtMillis ? formatDateTime(entry.effectiveEndedAtMillis, entry.restaurantTimeZone) : entry.isCancelled ? 'Anulowano bez zakończenia' : 'Obecność trwa' }}</dd></div><div><dt>Czas obecności</dt><dd>{{ entry.isCancelled ? 'Nie jest wliczana' : duration(entry) }}</dd></div></dl>
          <div class="history-entry-actions">
            <button v-if="store.canCorrectWorkTime && !entry.isCancelled" type="button" aria-label="Edytuj godziny i opis" @click="openCorrectionForm(entry)">✎</button>
            <button type="button" aria-label="Pokaż szczegóły wpisu" @click="detailsEntry = entry">ⓘ</button>
            <button v-if="store.canCorrectWorkTime && !entry.isCancelled" class="danger" type="button" aria-label="Anuluj wpis" @click="openCancellation(entry)"><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg></button>
          </div>
        </article>
      </section>
      <p v-if="store.errorMessage" class="history-error" role="alert">{{ store.errorMessage }}</p>
      <button v-if="store.nextCursor" class="history-more" type="button" :disabled="store.isLoadingHistory" @click="loadMore">{{ store.isLoadingHistory ? 'Pobieranie…' : 'Pokaż starsze wpisy' }}</button>
    </div>

    <div v-if="detailsEntry" class="history-modal-overlay" @click.self="detailsEntry = null">
      <section class="history-modal history-details-modal" role="dialog" aria-modal="true" aria-labelledby="details-title">
        <header class="history-modal-sticky-header"><h2 id="details-title">Szczegóły obecności</h2><button class="history-modal-close" type="button" aria-label="Zamknij" @click="detailsEntry = null">×</button></header><p>Osoba: <strong>{{ selectedEmployeeName }}</strong></p>
        <div class="history-detail-list">
          <p><strong>Obowiązujące godziny</strong><span>{{ entryRange(detailsEntry) }}</span></p><p><strong>Pierwotna rejestracja</strong><span>{{ originalRange(detailsEntry) }}</span></p><p><strong>Źródło</strong><span>{{ sourceLabel(detailsEntry.source) }}</span></p>
          <p v-if="detailsEntry.description"><strong>Opis zmiany</strong><span>{{ detailsEntry.description }}</span></p>
          <p v-if="detailsEntry.startedBy"><strong>Rozpoczął</strong><span>{{ actorLabel(detailsEntry.startedBy) }}</span><span v-if="detailsEntry.startedBy.reason">Starszy powód: {{ detailsEntry.startedBy.reason }}</span></p>
          <p v-if="detailsEntry.endedBy"><strong>Zakończył</strong><span>{{ actorLabel(detailsEntry.endedBy) }}</span><span v-if="detailsEntry.endedBy.reason">Starszy powód: {{ detailsEntry.endedBy.reason }}</span></p>
          <p v-if="detailsEntry.isManual"><strong>Wpis ręczny</strong><span>Nie pochodzi z rejestracji urządzenia.</span></p>
          <p v-if="detailsEntry.cancellation"><strong>Anulowanie</strong><span>{{ formatDateTime(detailsEntry.cancellation.cancelledAtMillis, detailsEntry.restaurantTimeZone) }}</span><span>Przez: {{ detailsEntry.cancellation.author?.displayName || 'Uprawniona osoba' }}</span><span>Powód: {{ detailsEntry.cancellation.reason }}</span></p>
        </div>
        <div v-if="detailsEntry.corrections?.length" class="history-corrections"><h3>Historia zmian</h3><article v-for="correction in detailsEntry.corrections" :key="correction.id"><strong>{{ correctionKind(correction.kind) }}</strong><span>Przez: {{ correction.author?.displayName || 'Uprawniona osoba' }}</span><span>Kiedy: {{ formatDateTime(correction.correctedAtMillis, detailsEntry.restaurantTimeZone) }}</span><span v-if="correction.reason">Powód: {{ correction.reason }}</span><span>Przed: {{ correctionRange(correction.before, detailsEntry.restaurantTimeZone) }}</span><span>Po: {{ correctionRange(correction.after, detailsEntry.restaurantTimeZone) }}</span><span v-if="correction.before?.description !== correction.after?.description">Opis przed: {{ correction.before?.description || 'brak' }}; po: {{ correction.after?.description || 'brak' }}</span></article></div>
        <p v-if="spansDates(detailsEntry)" class="history-midnight">Obecność przechodzi przez północ.</p>
      </section>
    </div>

    <div v-if="editForm.open" class="history-modal-overlay" @click.self="closeEditForm">
      <section class="history-modal" role="dialog" aria-modal="true" :aria-labelledby="editForm.entryId ? 'correction-title' : 'add-title'">
        <button class="history-modal-close" type="button" aria-label="Zamknij" :disabled="store.isSaving" @click="closeEditForm">×</button><h2 :id="editForm.entryId ? 'correction-title' : 'add-title'">{{ editForm.entryId ? 'Korekta czasu pracy' : 'Dodaj obecność' }}</h2><p>Osoba: <strong>{{ selectedEmployeeName }}</strong></p>
        <div class="history-edit-stack">
          <WorkTimeDateTimeRow v-model:date-value="editForm.startDate" v-model:time-value="editForm.startTime" date-label="Data od" time-label="Godzina od" time-placeholder="08:00" @time-blur="normalizeEditTime('startTime')" />
          <WorkTimeDateTimeRow v-model:date-value="editForm.endDate" v-model:time-value="editForm.endTime" date-label="Data do" time-label="Godzina do" time-placeholder="16:00" @time-blur="normalizeEditTime('endTime')" />
        </div>
        <label class="history-reason"><span>Opis zmiany (opcjonalnie)</span><textarea v-model="editForm.description" maxlength="200" rows="3" placeholder="Dodaj krótki opis"></textarea></label>
        <label v-if="editForm.entryId && editTimeChanged" class="history-reason"><span>Powód korekty godzin</span><textarea v-model="editForm.reason" maxlength="200" rows="3" placeholder="Podaj powód zmiany godzin"></textarea></label>
        <p v-if="editForm.error" class="history-error" role="alert">{{ editForm.error }}</p>
        <div v-if="editForm.confirming" class="history-confirmation"><strong>{{ editForm.entryId ? 'Potwierdź zmianę' : 'Potwierdź zapis' }}</strong><span v-if="editForm.entryId">Przed: {{ editForm.beforeLabel }}</span><span>Po: {{ editForm.afterLabel }}</span><span v-if="editForm.description.trim()">Opis: {{ editForm.description.trim() }}</span><span v-if="editForm.entryId && editTimeChanged">Powód: {{ editForm.reason.trim() }}</span></div>
        <div class="history-modal-actions"><button type="button" :disabled="store.isSaving" @click="editForm.confirming ? (editForm.confirming = false) : closeEditForm()">{{ editForm.confirming ? 'Wróć' : 'Anuluj' }}</button><button class="primary" type="button" :disabled="store.isSaving" @click="editForm.confirming ? saveEdit() : prepareConfirmation()">{{ store.isSaving ? 'Zapisywanie…' : editForm.confirming ? (editForm.entryId ? 'Potwierdź i zapisz' : 'Potwierdź zapis') : 'Zapisz' }}</button></div>
      </section>
    </div>

    <div v-if="cancelForm.open" class="history-modal-overlay" @click.self="closeCancellation">
      <section class="history-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
        <button class="history-modal-close" type="button" aria-label="Zamknij" :disabled="store.isSaving" @click="closeCancellation">×</button><h2 id="cancel-title">Anuluj wpis czasu pracy</h2><p>Osoba: <strong>{{ selectedEmployeeName }}</strong></p><p>Przedział: <strong>{{ cancelForm.rangeLabel }}</strong></p><p>Wpis pozostanie w historii, ale nie będzie wliczany do sumy godzin.</p>
        <label class="history-reason"><span>Powód anulowania</span><textarea v-model="cancelForm.reason" maxlength="200" rows="3" placeholder="Podaj powód anulowania"></textarea></label><p v-if="cancelForm.error" class="history-error" role="alert">{{ cancelForm.error }}</p>
        <div class="history-modal-actions"><button type="button" :disabled="store.isSaving" @click="closeCancellation">Wróć</button><button class="danger-confirm" type="button" :disabled="store.isSaving" @click="confirmCancellation">{{ store.isSaving ? 'Anulowanie…' : 'Potwierdź anulowanie' }}</button></div>
      </section>
    </div>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import EmployeeSearchSelect from '../components/common/EmployeeSearchSelect.vue'
import WorkTimeDateTimeRow from '../components/workTime/WorkTimeDateTimeRow.vue'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useWorkTimeStore } from '../stores/workTimeStore.js'
import { buildEmployeeSelectOptions, getEmployeeSelectPresentation } from '../utils/employeeSelect.js'
import { buildWorkTimeHistoryRange, formatWorkTimeDateTime, formatWorkTimeDuration, getCurrentWorkTimeMonthRange, getWorkTimeMonthEndDate, localDateTimeToMillis, normalizeWorkTimeClockInput, workTimeEntrySpansLocalDates } from '../utils/workTime.js'

const router=useRouter(),authorizationStore=useAuthorizationStore(),store=useWorkTimeStore()
const nowMillis=ref(Date.now()),summaryReceivedAtMillis=ref(Date.now()),detailsEntry=ref(null)
let clockTimer=null
const draftRange=reactive({dateFrom:'',timeFrom:'00:00',dateTo:'',timeTo:'23:59',includeCancelled:true,fullMonth:true})
const editForm=reactive({open:false,entryId:null,expectedRevision:0,originalStart:null,originalEnd:null,startDate:'',startTime:'',endDate:'',endTime:'',initialStartDate:'',initialStartTime:'',initialEndDate:'',initialEndTime:'',description:'',reason:'',error:'',confirming:false,beforeLabel:'',afterLabel:''})
const cancelForm=reactive({open:false,entryId:null,expectedRevision:0,reason:'',rangeLabel:'',error:''})
const contextKey=computed(()=>[authorizationStore.restaurantId||'',authorizationStore.employeeId||'',authorizationStore.hasPermission('can_use_work_time'),authorizationStore.hasPermission('can_manage_team_work_time'),authorizationStore.hasPermission('can_correct_work_time'),authorizationStore.isOwner].join(':'))
const pageTitle=computed(()=>store.canManageTeamWorkTime?'HISTORIA OBECNOŚCI':'MOJA HISTORIA')
const employeeOptions=computed(()=>buildEmployeeSelectOptions(store.teamEmployees).map(option=>{const employee=store.teamEmployees.find(item=>item.id===option.value),status=employee?.archived?'archiwalny':employee?.aktywny===false?'nieaktywny':'';return status?{...option,label:`${option.label} (${status})`}:option}))
const selectedEmployeeName=computed(()=>getEmployeeSelectPresentation(store.selectedEmployee).label)
const serverNowMillis=computed(()=>{const calculatedAt=Number(store.historySummary?.calculatedAtMillis);return Number.isFinite(calculatedAt)?calculatedAt+Math.max(0,nowMillis.value-summaryReceivedAtMillis.value):nowMillis.value})
const liveIncrement=computed(()=>{const summary=store.historySummary;if(!summary?.includesOpenEntry)return 0;return Math.max(0,Math.min(serverNowMillis.value,summary.rangeEndMillis)-Math.min(summary.calculatedAtMillis,summary.rangeEndMillis))})
const liveTotalMilliseconds=computed(()=>(store.historySummary?.totalMilliseconds||0)+liveIncrement.value)
const liveRunningMilliseconds=computed(()=>(store.historySummary?.runningMilliseconds||0)+liveIncrement.value)
const appliedRangeDescription=computed(()=>{const range=store.appliedHistoryRange;return range?`Od ${range.dateFrom} ${range.timeFrom} do ${range.dateTo} ${range.timeTo}`:''})
const editStartedAtMillis=computed(()=>{
  if(
    editForm.entryId&&
    editForm.startDate===editForm.initialStartDate&&
    editForm.startTime===editForm.initialStartTime
  )return editForm.originalStart
  return localDateTimeToMillis({date:editForm.startDate,time:editForm.startTime,timeZone:store.restaurantTimeZone})
})
const editEndedAtMillis=computed(()=>{
  if(
    editForm.entryId&&
    editForm.endDate===editForm.initialEndDate&&
    editForm.endTime===editForm.initialEndTime
  )return editForm.originalEnd
  return localDateTimeToMillis({date:editForm.endDate,time:editForm.endTime,timeZone:store.restaurantTimeZone})
})
const editTimeChanged=computed(()=>Boolean(editForm.entryId)&&(editStartedAtMillis.value!==editForm.originalStart||editEndedAtMillis.value!==editForm.originalEnd))
const formatDateTime=formatWorkTimeDateTime,formatDuration=formatWorkTimeDuration
const duration=entry=>formatDuration(entry.isOpen?Math.max(0,serverNowMillis.value-entry.effectiveStartedAtMillis):entry.durationMilliseconds)
const spansDates=entry=>workTimeEntrySpansLocalDates({startedAtMillis:entry.effectiveStartedAtMillis,endedAtMillis:entry.effectiveEndedAtMillis,restaurantTimeZone:entry.restaurantTimeZone})
const localInputParts=millis=>{if(!Number.isFinite(Number(millis)))return{date:'',time:''};const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:store.restaurantTimeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Number(millis))).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));return{date:`${parts.year}-${parts.month}-${parts.day}`,time:`${parts.hour}:${parts.minute}`}}
const correctionRange=(range,timeZone)=>range?.startedAtMillis?`${formatDateTime(range.startedAtMillis,timeZone)} – ${range.endedAtMillis?formatDateTime(range.endedAtMillis,timeZone):'bez zakończenia'}`:'brak rejestracji'
const correctionKind=kind=>({manual_entry:'Ręcznie dodana obecność',complete_open_entry:'Uzupełnione zakończenie',description_update:'Zmiana opisu',cancel_entry:'Anulowanie wpisu'}[kind]||'Korekta godzin')
const sourceLabel=source=>({self_device:'Rejestracja na urządzeniu pracownika',authorized_person:'Rejestracja przez uprawnioną osobę',manual_correction:'Wpis dodany ręcznie'}[source]||'Rejestracja czasu pracy')
const actorLabel=actor=>`${actor?.displayName||'Uprawniona osoba'} (${actor?.actorType==='owner'?'właściciel':'pracownik'})`
const entryRange=entry=>`${formatDateTime(entry.effectiveStartedAtMillis,entry.restaurantTimeZone)} – ${entry.effectiveEndedAtMillis?formatDateTime(entry.effectiveEndedAtMillis,entry.restaurantTimeZone):'bez zakończenia'}`
const originalRange=entry=>entry.registeredStartedAtMillis?`${formatDateTime(entry.registeredStartedAtMillis,entry.restaurantTimeZone)} – ${entry.registeredEndedAtMillis?formatDateTime(entry.registeredEndedAtMillis,entry.restaurantTimeZone):'bez zakończenia'}`:'Wpis dodano ręcznie'
const setCurrentMonth=()=>Object.assign(draftRange,getCurrentWorkTimeMonthRange(store.restaurantTimeZone),{includeCancelled:true})
const normalizeDraftTime=field=>{draftRange[field]=normalizeWorkTimeClockInput(draftRange[field])}
const normalizeEditTime=field=>{editForm[field]=normalizeWorkTimeClockInput(editForm[field])}
const buildRange=()=>{normalizeDraftTime('timeFrom');normalizeDraftTime('timeTo');const range=buildWorkTimeHistoryRange({...draftRange,timeZone:store.restaurantTimeZone});if(!range)throw new Error('Wybierz prawidłowy zakres dat i godzin.');return range}
const load=async range=>{const result=await store.loadHistory({range});if(result)summaryReceivedAtMillis.value=Date.now()}
const applyRange=async()=>{try{store.clearMessages();await load(buildRange())}catch(error){store.errorMessage=error.message}}
const loadMore=async()=>{try{const result=await store.loadHistory({append:true});if(result)summaryReceivedAtMillis.value=Date.now()}catch{}}
const changeEmployee=async employeeId=>{store.selectEmployee(employeeId);detailsEntry.value=null;if(!store.requiresSelection)await load(store.appliedHistoryRange||buildRange())}
const initialize=async()=>{try{await store.loadTeamEmployees();if(!draftRange.dateFrom)setCurrentMonth();if(!store.requiresSelection)await load(buildRange())}catch{}}
const resetEditForm=()=>Object.assign(editForm,{open:false,entryId:null,expectedRevision:0,originalStart:null,originalEnd:null,startDate:'',startTime:'',endDate:'',endTime:'',initialStartDate:'',initialStartTime:'',initialEndDate:'',initialEndTime:'',description:'',reason:'',error:'',confirming:false,beforeLabel:'',afterLabel:''})
const openCorrectionForm=entry=>{const start=localInputParts(entry.effectiveStartedAtMillis),end=localInputParts(entry.effectiveEndedAtMillis||serverNowMillis.value);Object.assign(editForm,{open:true,entryId:entry.id,expectedRevision:entry.revision,originalStart:entry.effectiveStartedAtMillis,originalEnd:entry.effectiveEndedAtMillis,startDate:start.date,startTime:start.time,endDate:end.date,endTime:end.time,initialStartDate:start.date,initialStartTime:start.time,initialEndDate:end.date,initialEndTime:end.time,description:entry.description||'',reason:'',error:'',confirming:false,beforeLabel:entryRange(entry),afterLabel:''})}
const openAddForm=()=>{const end=localInputParts(serverNowMillis.value),start=localInputParts(serverNowMillis.value-8*60*60*1000);Object.assign(editForm,{open:true,entryId:null,expectedRevision:0,originalStart:null,originalEnd:null,startDate:start.date,startTime:start.time,endDate:start.date,endTime:end.time,initialStartDate:'',initialStartTime:'',initialEndDate:'',initialEndTime:'',description:'',reason:'',error:'',confirming:false,beforeLabel:'',afterLabel:''})}
const closeEditForm=()=>{if(!store.isSaving)resetEditForm()}
const editPayload=()=>{normalizeEditTime('startTime');normalizeEditTime('endTime');const startedAtMillis=editStartedAtMillis.value,endedAtMillis=editEndedAtMillis.value;if(!Number.isFinite(startedAtMillis)||!Number.isFinite(endedAtMillis)||endedAtMillis<=startedAtMillis)throw new Error('Podaj prawidłowy początek i koniec obecności.');if(endedAtMillis>serverNowMillis.value||startedAtMillis>serverNowMillis.value)throw new Error('Godziny nie mogą być z przyszłości.');if(editForm.entryId&&editTimeChanged.value&&editForm.reason.trim().length<3)throw new Error('Podaj krótki powód korekty godzin.');return{startedAtMillis,endedAtMillis,description:editForm.description.trim()||null,reason:editForm.entryId&&editTimeChanged.value?editForm.reason.trim():null}}
const prepareConfirmation=()=>{try{editForm.error='';const payload=editPayload(),current=store.history.find(entry=>entry.id===editForm.entryId);if(editForm.entryId&&!editTimeChanged.value&&(editForm.description.trim()||null)===(current?.description||null))throw new Error('Nie zmieniono godzin ani opisu.');editForm.afterLabel=`${formatDateTime(payload.startedAtMillis,store.restaurantTimeZone)} – ${formatDateTime(payload.endedAtMillis,store.restaurantTimeZone)}`;editForm.confirming=true}catch(error){editForm.error=error.message}}
const saveEdit=async()=>{try{editForm.error='';const payload=editPayload();if(editForm.entryId)await store.saveCorrection({entryId:editForm.entryId,expectedRevision:editForm.expectedRevision,...payload});else await store.addMissingEntry(payload);summaryReceivedAtMillis.value=Date.now();resetEditForm()}catch(error){editForm.error=store.errorMessage||error.message}}
const resetCancellation=()=>Object.assign(cancelForm,{open:false,entryId:null,expectedRevision:0,reason:'',rangeLabel:'',error:''})
const openCancellation=entry=>Object.assign(cancelForm,{open:true,entryId:entry.id,expectedRevision:entry.revision,reason:'',rangeLabel:entryRange(entry),error:''})
const closeCancellation=()=>{if(!store.isSaving)resetCancellation()}
const confirmCancellation=async()=>{cancelForm.error='';if(cancelForm.reason.trim().length<3){cancelForm.error='Podaj krótki powód anulowania.';return}try{await store.cancelEntry({entryId:cancelForm.entryId,expectedRevision:cancelForm.expectedRevision,reason:cancelForm.reason.trim()});summaryReceivedAtMillis.value=Date.now();resetCancellation()}catch(error){cancelForm.error=store.errorMessage||error.message}}
const handleVisibility=async()=>{if(document.visibilityState!=='visible'||store.requiresSelection)return;try{await Promise.all([store.refreshState({preserveMessage:true}),load(store.appliedHistoryRange||buildRange())])}catch{}}
watch(contextKey,(next,previous)=>{if(next===previous)return;resetEditForm();resetCancellation();detailsEntry.value=null;store.clearSensitiveData();setCurrentMonth();initialize()})
watch(()=>draftRange.dateFrom,(dateFrom,previous)=>{if(!dateFrom||dateFrom===previous)return;const dateTo=getWorkTimeMonthEndDate(dateFrom);if(!dateTo)return;draftRange.dateTo=dateTo;draftRange.timeTo='23:59';draftRange.fullMonth=true})
watch(()=>editForm.startDate,(startDate,previous)=>{if(!editForm.open||editForm.entryId||!startDate||startDate===previous)return;editForm.endDate=startDate})
onMounted(()=>{initialize();clockTimer=window.setInterval(()=>{nowMillis.value=Date.now()},1000);document.addEventListener('visibilitychange',handleVisibility)})
onBeforeUnmount(()=>{window.clearInterval(clockTimer);document.removeEventListener('visibilitychange',handleVisibility);resetEditForm();resetCancellation();detailsEntry.value=null})
</script>

<style scoped>
.work-time-history-screen{background:#f5f5f7}.history-topbar{position:sticky;z-index:20;top:0;flex:0 0 auto;box-sizing:border-box;margin-bottom:0;padding-top:max(0px,env(safe-area-inset-top));background:#fff}.history-content{flex:1;min-height:0;width:min(100%,760px);margin:0 auto;box-sizing:border-box;overflow-y:auto;overflow-x:hidden;padding:16px 0 40px;-webkit-overflow-scrolling:touch}.history-panel{padding:14px;border:1px solid #dbeafe;border-radius:16px;background:#fff;margin-bottom:10px}.history-selector label,.history-reason span,.history-edit-row label>span{display:block;margin-bottom:7px;color:#334155;font-size:12px;font-weight:850}.history-filter-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.history-filter-heading h2{margin:0;font-size:17px}.history-filter-grid{display:grid;gap:10px;min-width:0}.history-edit-row input,.history-reason textarea{width:100%;min-width:0;min-inline-size:0;max-width:100%;box-sizing:border-box;min-height:46px;padding:10px;border:1px solid #cbd5e1;border-radius:11px;background:#fff;font:inherit}.history-range-help{margin:10px 0;color:#7c2d12;font-size:12px;font-weight:750}.history-apply,.history-add{width:100%;min-height:46px;border:0;border-radius:12px;color:#fff;background:#2563eb;font-weight:850}.history-add{margin-bottom:12px;background:#7c3aed}.history-summary{display:grid;gap:4px;color:#334155}.history-summary strong{font-size:24px}.history-summary small{color:#64748b}.history-list{display:grid;gap:9px}.history-entry,.history-empty{padding:13px 15px;border:1px solid #e2e8f0;border-radius:16px;background:#fff;box-shadow:0 6px 18px rgba(15,23,42,.05)}.history-entry.open{border-color:#86efac;background:#f0fdf4}.history-entry.cancelled{border-color:#fecaca;background:#fef2f2}.history-entry-badges{display:flex;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-bottom:7px}.history-entry-badges span{padding:4px 7px;border-radius:999px;color:#166534;background:#dcfce7;font-size:9px;font-weight:900}.history-entry-badges .corrected{color:#6b21a8;background:#f3e8ff}.history-entry-badges .manual{color:#92400e;background:#fef3c7}.history-entry-badges .cancelled{color:#991b1b;background:#fee2e2}.history-entry dl{display:grid;gap:5px;margin:0}.history-entry dl div{display:grid;grid-template-columns:minmax(86px,118px) minmax(0,1fr);align-items:center;gap:9px}.history-entry dt{color:#64748b;font-size:12px;font-weight:800}.history-entry dd{margin:0;color:#334155;font-size:13px;font-weight:750;text-align:right;overflow-wrap:anywhere}.history-entry.open dd{color:#166534}.history-entry-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:9px;padding-top:8px;border-top:1px solid #e2e8f0}.history-entry-actions button{display:grid;width:42px;height:42px;place-items:center;border:1px solid #bfdbfe;border-radius:50%;color:#1d4ed8;background:#eff6ff;font-size:21px;font-weight:900}.history-entry-actions .danger{border-color:#fecaca;color:#dc2626;background:#fef2f2}.history-entry-actions .danger svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.history-empty{text-align:center}.history-empty h2{margin:0;font-size:20px}.history-empty p{color:#64748b}.history-error{padding:11px 13px;border-radius:12px;color:#991b1b;background:#fee2e2;font-weight:750}.history-more{width:100%;min-height:48px;margin-top:14px;border:1px solid #bfdbfe;border-radius:13px;color:#1d4ed8;background:#eff6ff;font-weight:850}.history-spinner{width:32px;height:32px;margin:0 auto;border:4px solid #dbeafe;border-top-color:#2563eb;border-radius:50%;animation:spin .75s linear infinite}.history-modal-overlay{position:fixed;inset:0;z-index:1400;display:grid;place-items:center;padding:12px;background:rgba(15,23,42,.48);backdrop-filter:blur(3px)}.history-modal{position:relative;width:min(100%,560px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:22px;border-radius:20px;background:#fff;box-shadow:0 24px 70px rgba(15,23,42,.3)}.history-modal h2{margin:0 44px 8px 0}.history-modal h3{margin:14px 0 4px;font-size:15px}.history-modal-close{position:absolute;top:12px;right:12px;width:40px;height:40px;border:0;border-radius:50%;color:#fff;background:#ef4444;font-size:26px;font-weight:900}.history-details-modal{padding-top:0}.history-modal-sticky-header{position:sticky;z-index:3;top:0;display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 -22px 12px;padding:14px 22px 10px;border-bottom:1px solid #e2e8f0;background:#fff}.history-modal-sticky-header h2{margin:0}.history-modal-sticky-header .history-modal-close{position:static;flex:0 0 40px}.history-edit-stack{display:grid;gap:10px;margin:16px 0}.history-edit-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(104px,120px);gap:10px}.history-edit-row label{min-width:0}.history-reason{display:block}.history-confirmation{display:grid;gap:5px;margin-top:12px;padding:12px;border-radius:12px;color:#334155;background:#f1f5f9;font-size:13px}.history-detail-list,.history-corrections{display:grid;gap:8px}.history-detail-list p,.history-corrections article{display:grid;gap:3px;margin:0;padding:10px;border-radius:12px;color:#334155;background:#f8fafc;font-size:12px}.history-corrections article{color:#5b21b6;background:#f5f3ff}.history-midnight{color:#7c3aed;font-size:12px;font-weight:800}.history-modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}.history-modal-actions button{min-height:46px;padding:0 16px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;font-weight:850}.history-modal-actions .primary{border-color:#2563eb;color:#fff;background:#2563eb}.history-modal-actions .danger-confirm{border-color:#ef4444;color:#fff;background:#dc2626}@keyframes spin{to{transform:rotate(360deg)}}
.history-apply { margin-top: 12px; }
@media(max-width:520px){.history-edit-row{grid-template-columns:minmax(0,1fr) minmax(104px,108px);gap:8px}.history-filter-heading{align-items:flex-start}.history-summary strong{font-size:21px}.history-modal-actions{display:grid;grid-template-columns:1fr}.history-modal-actions button{width:100%}.history-modal{padding:20px 16px}.history-details-modal{padding-top:0}.history-modal-sticky-header{margin-right:-16px;margin-left:-16px;padding-right:16px;padding-left:16px}}
@media(max-width:375px){.history-entry{padding:11px 12px}.history-entry dl div{grid-template-columns:minmax(79px,94px) minmax(0,1fr);gap:6px}.history-entry dd{font-size:12px}.history-edit-row{grid-template-columns:minmax(0,1fr) minmax(96px,104px);gap:7px}.history-content{padding-top:10px}}
@media(max-width:320px){.history-entry-actions button{width:40px;height:40px}.history-entry dt,.history-entry dd{font-size:11px}}
</style>
