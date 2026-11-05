<template>
  <main class="screen-with-topbar">
    <div class="zamawiarka-menu-topbar">
      <button
        class="zamawiarka-menu-back"
        type="button"
        title="Wróć"
        @click="router.push('/grafik')"
      >
        ←
      </button>

      <h2 class="zamawiarka-menu-title">GRAFIKI</h2>
    </div>

    <div class="scroll-area schedule-list-scroll">
      <section class="schedule-list-header-card">
        <div>
          <h3>Grafiki nieopublikowane i opublikowane</h3>
          <p>
            Tutaj wrócisz do rozpoczętej pracy. Nieopublikowane grafiki nie są
            dostępne dla pracowników.
          </p>
        </div>

        <button
          class="schedule-list-create-button"
          type="button"
          @click="router.push('/grafik/tworzenie')"
        >
          + Utwórz grafik
        </button>
      </section>

      <div v-if="isLoading" class="schedule-list-state">
        Pobieranie grafików...
      </div>

      <div v-else-if="loadError" class="schedule-list-state error">
        {{ loadError }}
      </div>

      <div
        v-else-if="scheduleDraftsStore.schedules.length === 0"
        class="schedule-list-empty"
      >
        <div class="schedule-list-empty-icon">▦</div>
        <strong>Nie ma jeszcze zapisanych grafików</strong>
        <span>
          Utwórz pierwszy grafik dla wybranego zakresu dat.
        </span>
      </div>

      <div v-else class="schedule-list-items">
        <article
          v-for="schedule in scheduleDraftsStore.schedules"
          :key="schedule.id"
          class="schedule-list-item"
          :class="`schedule-status-${getStatusClass(schedule)}`"
          role="link"
          tabindex="0"
          :aria-label="`Otwórz grafik ${schedule.name || 'bez nazwy'}`"
          @click="openSchedule(schedule.id)"
          @keydown.enter.prevent.self="openSchedule(schedule.id)"
          @keydown.space.prevent.self="openSchedule(schedule.id)"
        >
          <div class="schedule-list-open-area">
            <div class="schedule-list-title-row">
              <div class="schedule-list-item-name">
                {{ schedule.name || 'Grafik bez nazwy' }}
              </div>
              <button
                class="schedule-list-pdf-button"
                type="button"
                :aria-label="`Eksportuj grafik ${schedule.name || 'bez nazwy'} do PDF`"
                title="Generuj PDF"
                @click.stop="openPdfExport(schedule)"
                @keydown.enter.stop
                @keydown.space.stop
              >
                <PdfDocumentIcon :size="26" />
              </button>
            </div>
            <div class="schedule-list-updated-at">
              Ostatni zapis: {{ formatUpdatedAt(schedule.updatedAt) }}
            </div>
            <div class="schedule-list-status-row">
              <span
                class="schedule-list-status"
                :class="getStatusClass(schedule)"
              >
                {{ getStatusLabel(schedule) }}
              </span>
              <span class="schedule-list-range">
                {{ formatDate(schedule.dateFrom) }} –
                {{ formatDate(schedule.dateTo) }}
              </span>
            </div>

            <div class="schedule-list-counts">
              <span>{{ schedule.daysCount || 0 }} dni</span>
              <span>{{ schedule.assignedCount || 0 }} obsadzonych</span>
              <span
                :class="{
                  'unfilled-alert': Number(schedule.unfilledCount) > 0
                }"
              >
                {{ schedule.unfilledCount || 0 }} nieobsadzonych
              </span>
            </div>

            <div
              v-if="schedule.hasUnpublishedChanges"
              class="schedule-list-unpublished-changes"
            >
              <strong>Nieopublikowane zmiany</strong>
              <span>
                Grafik został zmieniony po publikacji. Pracownicy nadal
                widzą poprzednią wersję.
              </span>
            </div>
          </div>

          <div class="schedule-list-item-bottom">
            <div class="schedule-list-actions">
              <button
                v-if="canPublishChanges(schedule)"
                class="schedule-list-publish-changes-button"
                type="button"
                @click.stop="openPublishChangesConfirm(schedule)"
              >
                Opublikuj zmiany
              </button>
              <button
                v-if="canUnpublish(schedule)"
                class="schedule-list-unpublish-button"
                type="button"
                @click.stop="openUnpublishConfirm(schedule)"
              >
                Wycofaj publikację
              </button>
              <button
                v-if="canDeleteSchedule(schedule)"
                class="schedule-list-delete-button"
                type="button"
                @click.stop="openDeleteConfirm(schedule)"
              >
                Usuń
              </button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <SchedulePublishChangesDialog
      v-if="scheduleToPublishChanges"
      :schedule="scheduleToPublishChanges"
      @close="closePublishChangesConfirm"
      @published="closePublishChangesConfirm"
    />

    <SchedulePdfExportDialog
      v-if="scheduleToExport"
      :schedule="scheduleToExport"
      :groups="employeeGroupsStore.groups"
      :is-generating="isGeneratingPdf"
      :error="pdfExportError"
      @close="closePdfExport"
      @generate="confirmPdfExport"
    />

    <div
      v-if="scheduleToDelete"
      class="app-dialog-overlay schedule-delete-overlay"
      @click.self="closeDeleteConfirm"
    >
      <div class="app-dialog-card schedule-delete-dialog">
        <div class="app-dialog-icon schedule-delete-icon">−</div>
        <div class="app-dialog-title">Usunąć grafik?</div>
        <div class="app-dialog-message">
          Grafik „{{ scheduleToDelete.name || 'Grafik bez nazwy' }}” oraz
          wszystkie jego dni zostaną trwale usunięte.
        </div>
        <div v-if="deleteError" class="schedule-delete-error">
          {{ deleteError }}
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isDeleting"
            @click="closeDeleteConfirm"
          >
            Anuluj
          </button>
          <button
            class="app-dialog-button app-dialog-delete"
            type="button"
            :disabled="isDeleting"
            @click="confirmDeleteSchedule"
          >
            {{ isDeleting ? 'Usuwanie...' : 'Usuń' }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="scheduleToUnpublish"
      class="app-dialog-overlay schedule-unpublish-overlay"
      @click.self="closeUnpublishConfirm"
    >
      <div class="app-dialog-card schedule-delete-dialog">
        <div class="app-dialog-icon schedule-unpublish-icon">!</div>
        <div class="app-dialog-title">Wycofać publikację grafiku?</div>
        <div class="app-dialog-message">
          Grafik przestanie być widoczny dla pracowników. Wersja robocza
          i wszystkie wprowadzone zmiany pozostaną bez zmian. Grafik będzie
          można ponownie opublikować.
        </div>
        <div v-if="unpublishError" class="schedule-delete-error">
          {{ unpublishError }}
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isUnpublishing"
            @click="closeUnpublishConfirm"
          >
            Anuluj
          </button>
          <button
            class="app-dialog-button app-dialog-delete"
            type="button"
            :disabled="isUnpublishing"
            @click="confirmUnpublishSchedule"
          >
            {{ isUnpublishing ? 'Wycofywanie...' : 'Wycofaj publikację' }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="showUnpublishSuccess"
      class="app-dialog-overlay schedule-unpublish-overlay"
      @click.self="showUnpublishSuccess = false"
    >
      <div class="app-dialog-card schedule-delete-dialog">
        <div class="app-dialog-icon schedule-unpublish-success-icon">✓</div>
        <div class="app-dialog-title">Publikacja została wycofana</div>
        <div class="app-dialog-message">
          Grafik nie jest już dostępny dla pracowników.
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="showUnpublishSuccess = false"
          >OK</button>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import PdfDocumentIcon from '../../components/PdfDocumentIcon.vue'
import SchedulePublishChangesDialog from '../../components/grafik/SchedulePublishChangesDialog.vue'
import SchedulePdfExportDialog from '../../components/grafik/SchedulePdfExportDialog.vue'
import { useScheduleDraftsStore } from '../../stores/scheduleDraftsStore.js'
import { useAuthorizationStore } from '../../stores/authorizationStore.js'
import { useEmployeeGroupsStore } from '../../stores/employeeGroupsStore.js'
import { useScheduleEmployeesStore as useEmployeesStore } from '../../stores/scheduleEmployeesStore.js'
import { canDeleteUnpublishedSchedule } from '../../utils/scheduleStructure.js'
import { PUBLICATION_STATUSES } from '../../utils/schedulePublication.js'
import {
  canUnpublishSchedule
} from '../../utils/schedulePublicationWithdrawal.js'

const router = useRouter()
const scheduleDraftsStore = useScheduleDraftsStore()
const authorizationStore = useAuthorizationStore()
const employeeGroupsStore = useEmployeeGroupsStore()
const employeesStore = useEmployeesStore()
const isLoading = ref(false)
const loadError = ref('')
const scheduleToDelete = ref(null)
const isDeleting = ref(false)
const deleteError = ref('')
const scheduleToUnpublish = ref(null)
const isUnpublishing = ref(false)
const unpublishError = ref('')
const showUnpublishSuccess = ref(false)
const scheduleToPublishChanges = ref(null)
const scheduleToExport = ref(null)
const isGeneratingPdf = ref(false)
const pdfExportError = ref('')

const canManageSchedule = computed(() => canUnpublishSchedule({
  employeePermissions: authorizationStore.permissions,
  isOwner: authorizationStore.isOwner,
  isFirebaseEmployee: authorizationStore.isFirebaseEmployee
}))

onMounted(async () => {
  isLoading.value = true
  loadError.value = ''

  try {
    await scheduleDraftsStore.fetchSchedules()
  } catch (error) {
    console.error('Błąd pobierania listy grafików:', error)
    loadError.value =
      error?.message || 'Nie udało się pobrać zapisanych grafików.'
  } finally {
    isLoading.value = false
  }
})

const openSchedule = scheduleId => {
  router.push(`/grafik/grafiki/${scheduleId}`)
}

const openPdfExport = async schedule => {
  if (!schedule || isGeneratingPdf.value) return
  scheduleToExport.value = schedule
  pdfExportError.value = ''
  await Promise.all([
    employeeGroupsStore.fetchGroups(),
    employeesStore.fetchEmployees()
  ])
}

const closePdfExport = () => {
  if (isGeneratingPdf.value) return
  scheduleToExport.value = null
  pdfExportError.value = ''
}

const confirmPdfExport = async options => {
  const selectedSchedule = scheduleToExport.value
  if (!selectedSchedule || isGeneratingPdf.value) return

  isGeneratingPdf.value = true
  pdfExportError.value = ''

  try {
    const freshSchedule = await scheduleDraftsStore.fetchSchedule(
      selectedSchedule.id
    )
    if (!freshSchedule) {
      throw new Error('Wybrany grafik już nie istnieje.')
    }
    const [days] = await Promise.all([
      scheduleDraftsStore.fetchScheduleDays(selectedSchedule.id),
      scheduleDraftsStore.fetchPlanningContext(selectedSchedule.id)
    ])
    const confirmedSchedule = await scheduleDraftsStore.fetchSchedule(
      selectedSchedule.id
    )
    if (
      !confirmedSchedule ||
      Number(confirmedSchedule.workingRevision) !==
        Number(freshSchedule.workingRevision)
    ) {
      throw new Error(
        'Grafik zmienił się podczas przygotowywania PDF. Uruchom eksport ponownie.'
      )
    }
    const { generateSchedulePdf } = await import(
      '../../services/schedulePdfExport.js'
    )
    const currentEmployeesById = new Map(
      employeesStore.employees.map(employee => [employee.id, employee])
    )
    const pdfEmployees = scheduleDraftsStore.planningEmployees.map(employee => ({
      ...employee,
      employeeGroupIds:
        currentEmployeesById.get(employee.id)?.archived === true
          ? []
          : [
              ...(currentEmployeesById.get(employee.id)?.employeeGroupIds || [])
            ]
    }))

    await generateSchedulePdf({
      schedule: confirmedSchedule,
      days,
      employees: pdfEmployees,
      positions: scheduleDraftsStore.planningPositions,
      groups: employeeGroupsStore.groups,
      ...options
    })
    scheduleToExport.value = null
  } catch (error) {
    console.error('Błąd generowania PDF grafiku:', error)
    pdfExportError.value = error?.message ||
      'Nie udało się wygenerować PDF. Spróbuj ponownie.'
  } finally {
    isGeneratingPdf.value = false
  }
}

const canDeleteSchedule = schedule => {
  return canManageSchedule.value && canDeleteUnpublishedSchedule(schedule)
}

const canUnpublish = schedule => (
  canManageSchedule.value && [
    PUBLICATION_STATUSES.PARTIALLY_PUBLISHED,
    PUBLICATION_STATUSES.PUBLISHED
  ].includes(schedule?.publicationStatus)
)

const canPublishChanges = schedule => (
  canManageSchedule.value &&
  schedule?.hasUnpublishedChanges === true &&
  [
    PUBLICATION_STATUSES.PARTIALLY_PUBLISHED,
    PUBLICATION_STATUSES.PUBLISHED
  ].includes(schedule?.publicationStatus)
)

const openPublishChangesConfirm = schedule => {
  if (!canPublishChanges(schedule)) return

  scheduleToPublishChanges.value = schedule
}

const closePublishChangesConfirm = () => {
  scheduleToPublishChanges.value = null
}

const openUnpublishConfirm = schedule => {
  if (!canUnpublish(schedule)) return

  scheduleToUnpublish.value = schedule
  unpublishError.value = ''
}

const closeUnpublishConfirm = () => {
  if (isUnpublishing.value) return

  scheduleToUnpublish.value = null
  unpublishError.value = ''
}

const confirmUnpublishSchedule = async () => {
  const selectedSchedule = scheduleToUnpublish.value

  if (!selectedSchedule || isUnpublishing.value) return

  isUnpublishing.value = true
  unpublishError.value = ''

  try {
    await scheduleDraftsStore.unpublishSchedule({
      scheduleId: selectedSchedule.id,
      expectedSchedule: {
        id: selectedSchedule.id,
        dateFrom: selectedSchedule.dateFrom,
        dateTo: selectedSchedule.dateTo,
        publicationStatus: selectedSchedule.publicationStatus,
        publishedUntil: selectedSchedule.publishedUntil ?? null,
        publishedRevision:
          Number(selectedSchedule.publishedRevision) || 0
      }
    })
    scheduleToUnpublish.value = null
    showUnpublishSuccess.value = true
  } catch (error) {
    console.error('Błąd wycofywania publikacji grafiku:', error)
    unpublishError.value =
      'Nie udało się wycofać publikacji. Odśwież widok i spróbuj ponownie.'
  } finally {
    isUnpublishing.value = false
  }
}

const openDeleteConfirm = schedule => {
  scheduleToDelete.value = schedule
  deleteError.value = ''
}

const closeDeleteConfirm = () => {
  if (isDeleting.value) return

  scheduleToDelete.value = null
  deleteError.value = ''
}

const confirmDeleteSchedule = async () => {
  if (!scheduleToDelete.value || isDeleting.value) return

  isDeleting.value = true
  deleteError.value = ''

  try {
    await scheduleDraftsStore.deleteSchedule(
      scheduleToDelete.value.id
    )
    scheduleToDelete.value = null
  } catch (error) {
    console.error('Błąd usuwania grafiku:', error)
    deleteError.value =
      error?.message || 'Nie udało się usunąć grafiku.'
  } finally {
    isDeleting.value = false
  }
}

const getDateFromKey = dateKey => {
  if (!dateKey) return null

  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day)
}

const formatDate = dateKey => {
  const date = getDateFromKey(dateKey)

  if (!date) return 'Brak daty'

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date)
}

const formatUpdatedAt = timestamp => {
  const date = timestamp?.toDate?.()

  if (!date) return 'przed chwilą'

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

const getStatusLabel = schedule => {
  if (schedule?.publicationStatus === 'partially_published') {
    return `Opublikowano do ${formatDate(
      schedule.publishedUntil
    )}`
  }

  if (schedule?.publicationStatus === 'published') return 'Opublikowany'
  return 'Nieopublikowany'
}

const getStatusClass = schedule => {
  if (schedule?.publicationStatus === 'partially_published') {
    return 'partially-published'
  }

  if (schedule?.publicationStatus === 'published') return 'published'
  return 'unpublished'
}
</script>

<style scoped>
.schedule-list-scroll {
  padding-top: 4px;
}

.schedule-list-header-card,
.schedule-list-items,
.schedule-list-empty,
.schedule-list-state {
  width: 100%;
  max-width: 840px;
  margin-right: auto;
  margin-left: auto;
  box-sizing: border-box;
}

.schedule-list-header-card {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px;
  padding: 20px;
  border: 1px solid #e2e8f0;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.07);
}

.schedule-list-kicker {
  margin-bottom: 6px;
  color: #0f766e;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.08em;
}

.schedule-list-header-card h3 {
  margin: 0 0 7px;
  color: #111827;
  font-size: 22px;
}

.schedule-list-header-card p {
  max-width: 560px;
  margin: 0;
  color: #64748b;
  font-size: 14px;
  line-height: 1.45;
}

.schedule-list-create-button {
  flex: 0 0 auto;
  min-height: 44px;
  padding: 0 17px;
  border: 0;
  border-radius: 14px;
  color: #ffffff;
  background: #0f766e;
  font-size: 14px;
  font-weight: 800;
  cursor: pointer;
}

.schedule-list-items {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}

.schedule-list-item {
  width: 100%;
  padding: 18px;
  border: 2px solid #e2e8f0;
  border-radius: 19px;
  box-sizing: border-box;
  color: inherit;
  background: #ffffff;
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.05);
  text-align: left;
  cursor: pointer;
}

.schedule-list-item.schedule-status-unpublished {
  border-color: #93c5fd;
}

.schedule-list-item.schedule-status-published {
  border-color: #86efac;
}

.schedule-list-item.schedule-status-partially-published {
  border-color: #fcd34d;
}

.schedule-list-item:active {
  transform: scale(0.992);
}

.schedule-list-item-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.schedule-list-item-name {
  min-width: 0;
  flex: 1 1 auto;
  color: #111827;
  font-size: 17px;
  font-weight: 850;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-list-title-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 10px;
}

.schedule-list-pdf-button {
  display: grid;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  place-items: center;
  padding: 0;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  background: #ffffff;
  box-shadow: 0 3px 10px rgba(15, 23, 42, 0.07);
  cursor: pointer;
}

.schedule-list-pdf-button:active {
  transform: scale(0.95);
  background: #f8fafc;
}

.schedule-list-updated-at {
  margin-top: 4px;
  color: #64748b;
  font-size: 12px;
}

.schedule-list-status-row {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 9px;
  margin-top: 11px;
}

.schedule-list-status {
  flex: 0 0 auto;
  max-width: 100%;
  box-sizing: border-box;
  padding: 5px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 900;
  text-transform: uppercase;
}

.schedule-list-status.unpublished {
  color: #1d4ed8;
  background: #dbeafe;
}

.schedule-list-status.published {
  color: #166534;
  background: #dcfce7;
}

.schedule-list-status.partially-published {
  color: #92400e;
  background: #fef3c7;
  text-transform: none;
}

.schedule-list-range {
  min-width: 0;
  color: #475569;
  font-size: 14px;
  font-weight: 650;
  text-align: right;
  overflow-wrap: anywhere;
}

.schedule-list-unpublished-changes {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid #fdba74;
  border-radius: 12px;
  color: #9a3412;
  background: #fff7ed;
}

.schedule-list-unpublished-changes strong {
  font-size: 13px;
}

.schedule-list-unpublished-changes span {
  font-size: 12px;
  line-height: 1.4;
}

.schedule-list-counts {
  display: grid;
  grid-template-columns:
    minmax(0, .55fr)
    minmax(0, 1fr)
    minmax(0, 1.35fr);
  gap: 7px;
  margin-top: 13px;
}

.schedule-list-counts span {
  min-width: 0;
  padding: 5px 8px;
  border-radius: 9px;
  color: #475569;
  background: #f1f5f9;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
  white-space: nowrap;
}

.schedule-list-item-bottom {
  justify-content: flex-end;
  margin-top: 15px;
  padding-top: 12px;
  border-top: 1px solid #eef2f7;
  color: #64748b;
  font-size: 12px;
}

.schedule-list-item-bottom strong {
  color: #0f766e;
  font-size: 13px;
}

.schedule-list-state,
.schedule-list-empty {
  margin-top: 16px;
  padding: 28px 20px;
  border: 1px solid #e2e8f0;
  border-radius: 20px;
  color: #64748b;
  background: #ffffff;
  text-align: center;
}

.schedule-list-state.error {
  color: #b91c1c;
  background: #fff7f7;
}

.schedule-list-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
}

.schedule-list-empty-icon {
  color: #0f766e;
  font-size: 34px;
}

.schedule-list-empty strong {
  color: #111827;
  font-size: 17px;
}

.schedule-list-empty span {
  max-width: 430px;
  font-size: 14px;
  line-height: 1.45;
}

.schedule-list-item {
  padding: 0;
  overflow: hidden;
  cursor: pointer;
}

.schedule-list-item:focus-visible {
  outline: 3px solid rgba(15, 118, 110, .28);
  outline-offset: 3px;
}

.schedule-list-open-area {
  width: 100%;
  padding: 18px 18px 0;
  box-sizing: border-box;
  border: 0;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.schedule-list-counts span.unfilled-alert {
  color: #b91c1c;
  background: #fee2e2;
}

.schedule-list-item-bottom {
  margin: 15px 18px 0;
  padding: 12px 0 15px;
}

.schedule-list-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.schedule-list-actions button {
  min-height: 35px;
  padding: 0 11px;
  border: 0;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 850;
  cursor: pointer;
}

.schedule-list-delete-button {
  color: #b91c1c;
  background: #fee2e2;
}

.schedule-list-unpublish-button {
  color: #9a3412;
  background: #ffedd5;
}

.schedule-list-publish-changes-button {
  color: #ffffff;
  background: #0f766e;
}

.schedule-delete-overlay,
.schedule-unpublish-overlay {
  z-index: 4000;
}

.schedule-delete-dialog {
  width: min(92vw, 430px);
}

.schedule-delete-icon {
  color: #ffffff;
  background: #ef4444;
}

.schedule-unpublish-icon {
  color: #ffffff;
  background: #ea580c;
}

.schedule-unpublish-success-icon {
  color: #ffffff;
  background: #16a34a;
}

.schedule-delete-error {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 11px;
  color: #b91c1c;
  background: #fee2e2;
  font-size: 12px;
  font-weight: 750;
}

@media (max-width: 620px) {
  .schedule-list-header-card {
    align-items: stretch;
    flex-direction: column;
  }

  .schedule-list-create-button {
    width: 100%;
  }

  .schedule-list-item-bottom {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .schedule-list-actions {
    width: 100%;
  }

  .schedule-list-actions button {
    flex: 1;
  }

  .schedule-list-status-row {
    gap: 7px;
  }

  .schedule-list-status,
  .schedule-list-range {
    font-size: 10px;
  }

  .schedule-list-counts {
    grid-template-columns:
      minmax(0, .5fr)
      minmax(0, 1fr)
      minmax(0, 1.4fr);
    gap: 5px;
  }

  .schedule-list-counts span {
    padding-right: 4px;
    padding-left: 4px;
    font-size: 10px;
  }
}
</style>
