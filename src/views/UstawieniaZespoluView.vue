<template>
  <main class="screen-with-topbar team-screen">
    <div class="zamawiarka-menu-topbar">
      <button class="zamawiarka-menu-back" type="button" @click="handleBack">←</button>
      <h2 class="zamawiarka-menu-title notranslate" translate="no">{{ employeeFormTitle }}</h2>
    </div>

    <div ref="scrollAreaRef" class="scroll-area team-scroll">
      <template v-if="!isFormOpen">
        <p
          v-if="temporaryCleanupWarning"
          class="temporary-cleanup-warning"
          role="status"
        >{{ temporaryCleanupWarning }}</p>
        <div class="team-toolbar">
          <button class="add-employee" type="button" @click="openForm()">＋ Dodaj pracownika</button>
          <label class="search-field"><span>⌕</span><input v-model="searchQuery" type="search" placeholder="Szukaj pracownika…"></label>
        </div>

        <div v-if="isLoading" class="empty-state">Wczytywanie danych…</div>
        <div v-else-if="!filteredEmployees.length" class="empty-state">Brak pracowników do wyświetlenia.</div>
        <section v-else class="employee-list">
          <article v-for="employee in filteredEmployees" :key="employee.id" class="employee-card" :class="{ inactive: employee.aktywny === false }">
            <button class="employee-main" type="button" @click="openForm(employee)">
              <strong>{{ employee.nazwisko }} {{ employee.imie }}</strong>
              <span class="employee-badges">
                <small>{{ employee.aktywny === false ? 'Nieaktywny' : 'Aktywny' }}</small>
                <small>{{ getPermissionProfileName(employee.permissionProfileId) }}</small>
                <small>{{ employee.positionAssignments.length }} stanowisk</small>
                <small v-if="employee.employeeGroupIds.length">{{ employee.employeeGroupIds.length }} grup</small>
              </span>
            </button>
            <button class="delete-icon" type="button" aria-label="Usuń pracownika" @click="employeeToDelete = employee">
              <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                <line x1="10" y1="11" x2="10" y2="17"></line>
                <line x1="14" y1="11" x2="14" y2="17"></line>
              </svg>
            </button>
          </article>
        </section>
      </template>

      <form v-else class="employee-form floating-actions-content" @submit.prevent="saveEmployee">
        <section class="form-status-card">
          <span><strong>Konto aktywne</strong><small>Wyłączenie blokuje logowanie pracownika.</small></span>
          <input :checked="form.aktywny" type="checkbox" :disabled="isAccountActionPending" @click.prevent="requestEmployeeActiveChange">
        </section>

        <article :ref="element => setSectionElement('basic', element)" class="accordion-card" :class="{ open: openSections.basic }">
          <button class="accordion-toggle" type="button" @click="toggleSection('basic')"><span><b>1</b>Dane podstawowe</span><i>{{ openSections.basic ? '−' : '+' }}</i></button>
          <section v-if="openSections.basic" class="accordion-content">
            <div class="two-columns">
              <label class="form-field"><span>Imię *</span><input v-model="form.imie" type="text" autocomplete="given-name"></label>
              <label class="form-field"><span>Nazwisko *</span><input v-model="form.nazwisko" type="text" autocomplete="family-name"></label>
            </div>
            <label class="form-field"><span>Numer telefonu</span><input v-model="form.telefon" type="tel" inputmode="tel" autocomplete="tel" placeholder="Np. +48 500 000 000"></label>
            <label class="form-field"><span>Adres e-mail</span><input v-model="form.email" type="email" inputmode="email" autocomplete="email"></label>
          </section>
        </article>

        <article :ref="element => setSectionElement('employment', element)" class="accordion-card" :class="{ open: openSections.employment }">
          <button class="accordion-toggle" type="button" @click="toggleSection('employment')"><span><b>2</b>Zatrudnienie i wynagrodzenie</span><i>{{ openSections.employment ? '−' : '+' }}</i></button>
          <section v-if="openSections.employment" class="accordion-content">
            <label class="form-field"><span>Rodzaj wynagrodzenia *</span><select v-model="form.compensation.type"><option value="hourly">Stawka godzinowa</option><option value="fixed_monthly">Stałe wynagrodzenie miesięczne</option></select></label>
            <template v-if="isHourlyCompensation">
              <label class="form-field rate-field"><span>Stawka ogólna *</span><div class="rate-input"><input v-model="form.compensation.generalHourlyRate" type="number" min="0.01" step="0.01" inputmode="decimal" required @wheel="blurFinancialInputOnWheel"><b>zł/h</b></div></label>
              <p class="field-note">Stawka ogólna będzie używana przy zmianach dodatkowych bez stanowiska oraz przy zmianach dodatkowych na stanowisku, którego pracownik nie ma przypisanego.</p>
            </template>
            <template v-else>
              <label class="form-field rate-field"><span>Miesięczne wynagrodzenie *</span><div class="rate-input monthly-rate-input"><input v-model="form.compensation.monthlySalary" type="number" min="0.01" step="0.01" inputmode="decimal" required @wheel="blurFinancialInputOnWheel"><b>zł/mies.</b></div></label>
              <p class="field-note">Stałe wynagrodzenie jest miesięczne i nie zależy od liczby zmian ani przepracowanych godzin.</p>
            </template>
            <label class="form-field"><span>Profil zatrudnienia</span><select v-model="form.employmentProfileId"><option :value="null">Bez profilu zatrudnienia</option><option v-for="profile in employmentProfilesStore.profiles" :key="profile.id" :value="profile.id">{{ profile.name }}</option></select></label>
            <label class="form-field" :class="{ disabled: !form.employmentProfileId }"><span>Wymiar pracy</span><div class="range-heading"><strong>{{ form.employmentPercentage }}%</strong><small>Zakres 5–200%, krok 5%</small></div><input v-model.number="form.employmentPercentage" type="range" min="5" max="200" step="5" :disabled="!form.employmentProfileId"></label>
            <p v-if="!form.employmentProfileId" class="field-note">Bez profilu zatrudnienia nie obowiązują limity profilu, a wymiar pracy nie jest stosowany.</p>
            <p v-else class="field-note">Wymiar skaluje cel godzin, tolerancję i maksimum tygodniowe. Nie zmienia maksimum dziennego, odpoczynków, przerw ani pozostałych reguł profilu.</p>
            <div v-if="scaledEmploymentSummary" class="employment-summary">
              <strong>Przeliczone dla pracownika</strong>
              <span v-for="line in scaledEmploymentSummary.lines" :key="line.label"><b>{{ line.label }}:</b> {{ line.value }}</span>
              <small v-if="scaledEmploymentSummary.monthlyNote">Stały cel planistyczny dla każdego miesiąca. Nie uwzględnia różnic w liczbie dni roboczych ani świąt.</small>
            </div>
          </section>
        </article>

        <article :ref="element => setSectionElement('groups', element)" class="accordion-card" :class="{ open: openSections.groups }">
          <button class="accordion-toggle" type="button" @click="toggleSection('groups')"><span><b>3</b>Grupy pracownicze</span><i>{{ openSections.groups ? '−' : '+' }}</i></button>
          <section v-if="openSections.groups" class="accordion-content">
            <p class="field-note">Pracownik może należeć do kilku grup albo nie należeć do żadnej.</p>
            <div v-if="!selectableGroups.length" class="inline-empty">Brak grup do wyboru.</div>
            <label v-for="group in selectableGroups" :key="group.id" class="choice-row" :class="{ selected: form.employeeGroupIds.includes(group.id), inactive: group.active === false }"><input v-model="form.employeeGroupIds" type="checkbox" :value="group.id"><span><strong class="employee-group-name">{{ group.name }}</strong><small>{{ group.description || 'Brak opisu' }}</small></span></label>
          </section>
        </article>

        <article :ref="element => setSectionElement('positions', element)" class="accordion-card" :class="{ open: openSections.positions }">
          <button class="accordion-toggle" type="button" @click="toggleSection('positions')"><span><b>4</b>{{ isHourlyCompensation ? 'Stanowiska, kompetencje i stawki' : 'Stanowiska i kompetencje' }}</span><i>{{ openSections.positions ? '−' : '+' }}</i></button>
          <section v-if="openSections.positions" class="accordion-content">
            <button class="add-position" type="button" :disabled="!positionPickerPositions.length" @click="openPositionPicker">＋ Przypisz stanowisko</button>
            <div v-if="!form.positionAssignments.length" class="inline-empty">Brak przypisanych stanowisk.</div>
            <article v-for="assignment in form.positionAssignments" :key="assignment.positionId" class="assignment-card">
              <div class="assignment-heading"><span><strong class="assignment-position-name" :style="getPositionNameStyle(assignment.positionId)">{{ getPosition(assignment.positionId)?.nazwa || 'Nieznane stanowisko' }}</strong><small v-if="getPosition(assignment.positionId)?.active === false">Stanowisko nieaktywne</small></span><button type="button" @click="removePositionAssignment(assignment.positionId)">Usuń</button></div>
              <div class="stars-row"><span>Kompetencje</span><div><button v-for="star in 5" :key="star" type="button" :class="{ active: assignment.competencyStars >= star }" @click="assignment.competencyStars = star">★</button></div></div>
              <template v-if="isHourlyCompensation">
                <label class="form-field rate-field"><span>Stawka godzinowa</span><div class="rate-input"><input :value="assignmentRateInputs[assignment.positionId] ?? ''" type="number" min="0.01" step="0.01" inputmode="decimal" @input="setAssignmentRateInput(assignment, $event.target.value)" @blur="commitAssignmentRate(assignment)" @wheel="blurFinancialInputOnWheel"><b>zł/h</b></div></label>
                <div class="rate-footer"><small>Domyślna stawka stanowiska: {{ formatRate(getPosition(assignment.positionId)?.defaultHourlyRate) }}</small><button v-if="assignment.hourlyRateOverride !== null" type="button" @click="restoreAssignmentRate(assignment)">Przywróć stawkę stanowiska</button></div>
              </template>
            </article>
          </section>
        </article>

        <article :ref="element => setSectionElement('permissions', element)" class="accordion-card" :class="{ open: openSections.permissions }">
          <button class="accordion-toggle" type="button" @click="toggleSection('permissions')"><span><b>5</b>Profil uprawnień</span><i>{{ openSections.permissions ? '−' : '+' }}</i></button>
          <section v-if="openSections.permissions" class="accordion-content">
            <label class="form-field permission-profile-field"><span>Profil uprawnień</span><select v-model="form.permissionProfileId" :disabled="isPermissionProfileSelectionLocked"><option value="">Brak profilu uprawnień</option><option v-if="isCurrentPermissionProfileMissing" :value="originalPermissionProfileId">Nieznany profil (zachowany)</option><option v-for="profile in availablePermissionProfiles" :key="profile.id" :value="profile.id">{{ profile.nazwa }}</option></select></label>
            <p v-if="permissionProfileSelectionMessage" class="field-note permission-profile-warning">{{ permissionProfileSelectionMessage }}</p>
            <p class="field-note">Bez profilu pracownik zachowuje wyłącznie bazowy dostęp i nie otrzymuje dodatkowych uprawnień.</p>
            <div v-if="editingEmployeeId" class="account-access-card">
              <strong>Dostęp pracownika</strong>
              <p v-if="!canUseAccountAccess" class="field-note">Zarządzanie dostępem wymaga zalogowanego konta z uprawnieniem do zespołu. Starsza sesja PIN nie może tworzyć zaproszeń.</p>
              <template v-else>
                <p v-if="isAccountAccessLoading" class="field-note">Sprawdzanie dostępu…</p>
                <template v-else-if="isEmployeeAccessBlocked">
                  <button class="restore-access-button" type="button" :disabled="isAccountActionPending || !form.aktywny" @click="requestRestoreEmployeeAccess">Przywróć dostęp</button>
                  <small>Przywrócenie dostępu utworzy nowe zaproszenie. Poprzednie urządzenia, sesje i zaproszenia pozostaną unieważnione.</small>
                </template>
                <template v-else>
                  <button class="invite-button" type="button" :disabled="isAccountActionPending || !form.aktywny" @click="inviteEmployee">{{ isAccountActionPending ? 'Zapisywanie…' : 'Dodaj urządzenie' }}</button>
                  <small v-if="form.aktywny">Nowe zaproszenie unieważni poprzedni niewykorzystany link. Dodane urządzenia pozostaną bez zmian.</small>
                  <small v-else>Włącz „Konto aktywne”, aby dodać urządzenie.</small>
                </template>
                <section v-if="accountAccess?.accessType === 'membership'" class="devices-section">
                  <button class="devices-toggle" type="button" :aria-expanded="isDevicesOpen" @click="isDevicesOpen = !isDevicesOpen">
                    <span>Urządzenia ({{ employeeDevices.length }})</span>
                    <span aria-hidden="true">{{ isDevicesOpen ? '−' : '+' }}</span>
                  </button>
                  <div v-if="isDevicesOpen" class="devices-list">
                    <p v-if="!employeeDevices.length" class="field-note">Brak urządzeń.</p>
                    <article v-for="device in employeeDevices" :key="device.sessionId" class="device-summary">
                      <strong :title="device.name">{{ device.name }}</strong>
                      <button class="delete-icon remove-device-button" type="button" :disabled="isAccountActionPending" aria-label="Usuń urządzenie" title="Usuń urządzenie" @click="requestRemoveDevice(device)">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <polyline points="3 6 5 6 21 6"></polyline>
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                          <line x1="10" y1="11" x2="10" y2="17"></line>
                          <line x1="14" y1="11" x2="14" y2="17"></line>
                        </svg>
                      </button>
                      <small>{{ formatDeviceDate(device.dateValue) }}</small>
                    </article>
                  </div>
                </section>
                <p v-if="accountAccessMessage" class="account-access-message">{{ accountAccessMessage }}</p>
              </template>
            </div>
          </section>
        </article>

        <p v-if="formError" class="form-error">{{ formError }}</p>
        <div class="form-actions floating-form-actions"><button class="cancel-button floating-form-action cancel" type="button" aria-label="Anuluj" title="Anuluj" @click="cancelForm">×</button><button class="save-button floating-form-action save" type="submit" aria-label="Zapisz" title="Zapisz" :disabled="isSaving">{{ isSaving ? '…' : '✓' }}</button></div>
      </form>
    </div>

    <div v-if="employeeToDelete" class="app-dialog-overlay"><div class="app-dialog-card dialog-card"><div class="app-dialog-title">Czy usunąć pracownika?</div><p>Profil pracownika, jego bieżące dyspozycje, urządzenia i niewykorzystane zaproszenia zostaną usunięte z tej restauracji. Konto logowania oraz historia grafików pozostaną zachowane.</p><strong>{{ employeeToDelete.imie }} {{ employeeToDelete.nazwisko }}</strong><div class="form-actions"><button class="cancel-button" type="button" :disabled="isAccountActionPending" @click="employeeToDelete = null">Anuluj</button><button class="danger-button" type="button" :disabled="isAccountActionPending" @click="executeDelete">{{ isAccountActionPending ? 'Usuwanie…' : 'Usuń pracownika' }}</button></div></div></div>
    <div v-if="isPositionPickerOpen" class="app-dialog-overlay">
      <div class="app-dialog-card position-picker-card">
        <div class="app-dialog-title">Przypisz stanowiska</div>
        <p>Zaznacz stanowiska pracownika. Nowe przypisania otrzymają domyślnie 5 gwiazdek kompetencji.</p>
        <div class="position-picker-list">
          <label v-for="position in positionPickerPositions" :key="position.id" class="choice-row" :class="{ selected: positionPickerSelection.includes(position.id), inactive: position.active === false }">
            <input v-model="positionPickerSelection" type="checkbox" :value="position.id">
            <span><strong>{{ position.nazwa }}</strong><small v-if="isHourlyCompensation || position.active === false"><template v-if="isHourlyCompensation">{{ formatRate(position.defaultHourlyRate) }}</template><template v-if="isHourlyCompensation && position.active === false"> · </template><template v-if="position.active === false">stanowisko nieaktywne</template></small></span>
          </label>
        </div>
        <div class="form-actions"><button class="cancel-button" type="button" @click="closePositionPicker">Anuluj</button><button class="save-button" type="button" @click="applyPositionSelection">Zastosuj</button></div>
      </div>
    </div>
    <div v-if="isAccountDisableConfirmationOpen" class="app-dialog-overlay" @click.self="closeAccountDisableConfirmation">
      <div class="app-dialog-card dialog-card" role="dialog" aria-modal="true" aria-labelledby="disable-account-title">
        <div id="disable-account-title" class="app-dialog-title">Czy wyłączyć konto pracownika?</div>
        <p>Spowoduje to zablokowanie dostępu do aplikacji, usunięcie wszystkich dodanych urządzeń i niewykorzystanych zaproszeń oraz pominięcie pracownika w nowych działaniach aplikacji. Dotychczasowe grafiki, historia i rozpoczęte dokumenty pozostaną zachowane.</p>
        <div class="form-actions">
          <button class="cancel-button" type="button" :disabled="isAccountActionPending" @click="closeAccountDisableConfirmation">Anuluj</button>
          <button class="danger-button" type="button" :disabled="isAccountActionPending" @click="disableEmployeeAccount">{{ isAccountActionPending ? 'Wyłączanie…' : 'Wyłącz konto' }}</button>
        </div>
      </div>
    </div>
    <div v-if="isAccountRestoreConfirmationOpen" class="app-dialog-overlay" @click.self="closeAccountRestoreConfirmation">
      <div class="app-dialog-card dialog-card" role="dialog" aria-modal="true" aria-labelledby="restore-account-title">
        <div id="restore-account-title" class="app-dialog-title">Czy przywrócić dostęp pracownika?</div>
        <p>Utworzymy nowe zaproszenie do istniejącego konta. Poprzednie urządzenia, sesje i zaproszenia nie zostaną przywrócone.</p>
        <p v-if="accountRestoreError" class="form-error" role="alert">{{ accountRestoreError }}</p>
        <div class="form-actions">
          <button class="cancel-button" type="button" :disabled="isAccountActionPending" @click="closeAccountRestoreConfirmation">Anuluj</button>
          <button class="save-button" type="button" :disabled="isAccountActionPending" @click="restoreEmployeeAccess">{{ isAccountActionPending ? 'Przywracanie…' : 'Przywróć dostęp' }}</button>
        </div>
      </div>
    </div>
    <div v-if="deviceToRemove" class="app-dialog-overlay" @click.self="closeRemoveDeviceConfirmation">
      <div class="app-dialog-card dialog-card" role="dialog" aria-modal="true" aria-labelledby="remove-device-title">
        <div id="remove-device-title" class="app-dialog-title">Czy usunąć urządzenie „{{ deviceToRemove.name }}”?</div>
        <p>Urządzenie natychmiast utraci dostęp do aplikacji. Jego ponowne dodanie będzie wymagało nowego zaproszenia.</p>
        <div class="form-actions">
          <button class="cancel-button" type="button" :disabled="isAccountActionPending" @click="closeRemoveDeviceConfirmation">Anuluj</button>
          <button class="danger-button" type="button" :disabled="isAccountActionPending" @click="removeSelectedDevice">{{ isAccountActionPending ? 'Usuwanie…' : 'Usuń urządzenie' }}</button>
        </div>
      </div>
    </div>
    <div v-if="identityInvitation" class="app-dialog-overlay">
      <div class="app-dialog-card invitation-dialog">
        <button class="dialog-close" type="button" aria-label="Zamknij" @click="closeIdentityInvitation">×</button>
        <div class="app-dialog-title">Zaproszenie dla pracownika</div>
        <p>Przekaż pracownikowi link lub pokaż kod QR.</p>
        <img v-if="identityInvitation.qrDataUrl" class="invitation-qr" :src="identityInvitation.qrDataUrl" alt="Kod QR zaproszenia">
        <label class="form-field"><span>Link aktywacyjny</span><input :value="identityInvitation.link" type="text" readonly></label>
        <small>Skopiuj link i otwórz go w przeglądarce lub zeskanuj kod QR. Jeśli aktywujesz aplikację z ekranu głównego telefonu, wklej link na jej ekranie aktywacji.</small>
        <small>Ważne do: {{ formatInvitationDate(identityInvitation.expiresAt) }}</small>
        <button class="invite-button full" type="button" @click="copyActivationLink">Kopiuj link</button>
        <button class="block-access-button full" type="button" :disabled="isAccountActionPending" @click="cancelVisibleInvitation">Anuluj zaproszenie</button>
      </div>
    </div>
    <div v-if="actionFeedback" class="action-feedback" role="status" aria-live="polite">{{ actionFeedback }}</div>
  </main>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAccountSessionStore } from '../stores/accountSessionStore.js'
import { useEmployeeAuthStore } from '../stores/employeeAuthStore.js'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useEmployeeGroupsStore } from '../stores/employeeGroupsStore.js'
import { useEmployeesStore } from '../stores/employeesStore.js'
import { usePermissionProfilesStore } from '../stores/permissionProfilesStore.js'
import { useScheduleEmploymentProfilesStore } from '../stores/scheduleEmploymentProfilesStore.js'
import { useSchedulePositionsStore } from '../stores/schedulePositionsStore.js'
import { getCleanupFailureDetails } from '../utils/temporaryDataCleanup.js'
import { buildEmployeeDeviceSummary } from '../utils/accountAccessUx.js'
import { buildIdentityInvitationPresentation } from '../utils/identityInvitationPresentation.js'
import {
  COMPENSATION_TYPES,
  getEffectiveHourlyRate,
  normalizeMoneyValue
} from '../utils/employeeAssignments.js'
import {
  getEmployeeDictionaryFormValues,
  isRemovedEmployeeRecord
} from '../utils/employeeDictionaryReferences.js'
import {
  getScaledEmploymentProfile,
  roundHours
} from '../utils/employmentRules.js'
import { getSchedulePositionColorOption } from '../utils/schedulePositionColors.js'
import { SCHEDULE_EMPLOYEE_LIST_LIMIT } from '../utils/scheduleEmployeeProjection.js'
import {
  getEmployeePermissionAssignmentRestriction,
  permissionProfileIsWithinScope
} from '../utils/permissionProfileScope.js'

const router = useRouter()
const route = useRoute()
const accountSessionStore = useAccountSessionStore()
const employeeAuthStore = useEmployeeAuthStore()
const authorizationStore = useAuthorizationStore()
const groupsStore = useEmployeeGroupsStore()
const employeesStore = useEmployeesStore()
const permissionProfilesStore = usePermissionProfilesStore()
const employmentProfilesStore = useScheduleEmploymentProfilesStore()
const positionsStore = useSchedulePositionsStore()

const scrollAreaRef = ref(null)
const isFormOpen = ref(false)
const editingEmployeeId = ref(null)
const isSaving = ref(false)
const searchQuery = ref('')
const isPositionPickerOpen = ref(false)
const positionPickerSelection = ref([])
const employeeToDelete = ref(null)
const formError = ref('')
const originalPermissionProfileId = ref(null)
const closedSections = () => ({ basic: false, employment: false, groups: false, positions: false, permissions: false })
const openSections = ref(closedSections())
const sectionElements = ref({})
const assignmentRateInputs = ref({})
const accountAccess = ref(null)
const identityInvitation = ref(null)
const accountAccessMessage = ref('')
const accountRestoreError = ref('')
const isAccountAccessLoading = ref(false)
const isAccountActionPending = ref(false)
const isAccountDisableConfirmationOpen = ref(false)
const isAccountRestoreConfirmationOpen = ref(false)
const isDevicesOpen = ref(false)
const employeeDevices = ref([])
const deviceToRemove = ref(null)
const actionFeedback = ref('')
const temporaryCleanupWarning = ref('')
let actionFeedbackTimer = null
let unsubscribeEmployeeDevices = null

const createEmptyForm = () => ({
  imie: '',
  nazwisko: '',
  telefon: '',
  email: '',
  aktywny: true,
  employmentProfileId: null,
  employmentPercentage: 100,
  employeeGroupIds: [],
  compensation: {
    type: COMPENSATION_TYPES.HOURLY,
    generalHourlyRate: null,
    monthlySalary: null
  },
  positionAssignments: [],
  permissionProfileId: ''
})
const form = ref(createEmptyForm())

const isLoading = computed(() => employeesStore.isLoading || positionsStore.isLoading || groupsStore.isLoading || permissionProfilesStore.isLoading || employmentProfilesStore.isLoading)
const employeeFormTitle = computed(() => {
  if (!isFormOpen.value) return 'ZESPÓŁ'
  const fullName = `${form.value.imie} ${form.value.nazwisko}`.trim()
  return fullName ? fullName.toLocaleUpperCase('pl') : 'IMIĘ I NAZWISKO'
})
const filteredEmployees = computed(() => {
  const search = searchQuery.value.trim().toLocaleLowerCase('pl')
  return [...employeesStore.employees].filter(employee => (
    employee.archived !== true &&
    (!search || `${employee.imie} ${employee.nazwisko} ${employee.telefon}`.toLocaleLowerCase('pl').includes(search))
  )).sort((first, second) => {
    const activityDifference = Number(first.aktywny === false) - Number(second.aktywny === false)
    return activityDifference || `${first.nazwisko} ${first.imie}`.localeCompare(`${second.nazwisko} ${second.imie}`, 'pl')
  })
})
const availablePermissionProfiles = computed(() => {
  if (authorizationStore.isOwner) return permissionProfilesStore.profiles
  const allowed = permissionProfilesStore.profiles.filter(profile => (
    permissionProfileIsWithinScope(
      profile,
      authorizationStore.permissions
    )
  ))
  const current = permissionProfilesStore.profiles.find(
    profile => profile.id === originalPermissionProfileId.value
  )
  return current && !allowed.some(profile => profile.id === current.id)
    ? [current, ...allowed]
    : allowed
})
const currentPermissionProfile = computed(() => (
  permissionProfilesStore.profiles.find(
    profile => profile.id === originalPermissionProfileId.value
  ) || null
))
const isCurrentPermissionProfileMissing = computed(() => Boolean(
  originalPermissionProfileId.value && !currentPermissionProfile.value
))
const permissionProfileSelectionMessage = computed(() => (
  getEmployeePermissionAssignmentRestriction({
    isOwner: authorizationStore.isOwner,
    actorEmployeeId: authorizationStore.employeeId,
    targetEmployeeId: editingEmployeeId.value,
    currentProfile: currentPermissionProfile.value,
    currentProfileId: originalPermissionProfileId.value,
    actorPermissions: authorizationStore.permissions
  })
))
const isPermissionProfileSelectionLocked = computed(() => Boolean(
  permissionProfileSelectionMessage.value
))
const selectableGroups = computed(() => groupsStore.groups.filter(group => group.active !== false || form.value.employeeGroupIds.includes(group.id)))
const positionPickerPositions = computed(() => positionsStore.positions.filter(position => position.active !== false || form.value.positionAssignments.some(assignment => assignment.positionId === position.id)))
const isHourlyCompensation = computed(() => (
  form.value.compensation.type ===
  COMPENSATION_TYPES.HOURLY
))
const canUseAccountAccess = computed(() => Boolean(
  accountSessionStore.authUser &&
  accountSessionStore.currentRestaurantId
))
const isEmployeeAccessBlocked = computed(() => (
  accountAccess.value?.accessType === 'membership' &&
  accountAccess.value?.status === 'blocked'
))
const formatSettlementPeriodUnit = period => {
  const amount = Number(period?.amount) || 1
  if (period?.unit === 'week') return `${amount} tyg.`
  return `${amount} mies.`
}
const getTargetUnitLabel = profile => {
  if (profile.targetHours?.unit === 'week') return 'tydzień'
  if (profile.targetHours?.unit === 'month') return 'miesiąc'
  return `okres rozliczeniowy (${formatSettlementPeriodUnit(profile.settlementPeriod)})`
}
const scaledEmploymentSummary = computed(() => {
  const profile = employmentProfilesStore.profiles.find(item => item.id === form.value.employmentProfileId)
  const scaled = getScaledEmploymentProfile(form.value, profile)
  if (!scaled) return null

  const lines = []
  if (scaled.targetHours?.applies) {
    const unit = getTargetUnitLabel(scaled)
    const targetHours = Number(scaled.targetHours.amount) || 0
    lines.push({
      label: 'Cel',
      value: `${roundHours(targetHours)} h / ${unit}`
    })

    if (scaled.targetTolerance?.applies) {
      const minusHours = Number(
        scaled.targetTolerance.minusHours
      ) || 0
      const plusHours = Number(
        scaled.targetTolerance.plusHours
      ) || 0
      lines.push({
        label: 'Zakres celu',
        value: `${roundHours(Math.max(0, targetHours - minusHours))}–${roundHours(targetHours + plusHours)} h / ${unit}`
      })
      lines.push({
        label: 'Tolerancja',
        value: `−${roundHours(minusHours)}/+${roundHours(plusHours)} h`
      })
    }
  }

  if (scaled.maximumWeeklyHours?.applies) {
    lines.push({
      label: 'Maksimum tygodniowe',
      value: `${roundHours(scaled.maximumWeeklyHours.hours)} h`
    })
  }

  if (!lines.length) return null
  return {
    lines,
    monthlyNote: scaled.targetHours?.applies &&
      scaled.targetHours.unit === 'month'
  }
})

onMounted(async () => {
  await Promise.all([employeesStore.fetchEmployees(), positionsStore.fetchPositions(), groupsStore.fetchGroups(), permissionProfilesStore.fetchProfiles(), employmentProfilesStore.fetchProfiles()])
  const requestedEmployeeId = typeof route.query.employeeId === 'string'
    ? route.query.employeeId.trim()
    : ''
  if (requestedEmployeeId) {
    const requestedEmployee = employeesStore.employees.find(
      employee => employee.id === requestedEmployeeId
    )
    if (requestedEmployee && !isRemovedEmployeeRecord(requestedEmployee)) {
      openForm(requestedEmployee)
    }
  }
  void accountSessionStore.cleanupCurrentRestaurantTemporaryData()
    .then(result => {
      const failures = getCleanupFailureDetails(result)
      if (!failures.length) return

      temporaryCleanupWarning.value =
        'Nie udało się usunąć części wygasłych danych. Możesz nadal pracować; spróbujemy ponownie później.'
      console.warn('Nie wszystkie dane tymczasowe zostały wyczyszczone.')
      if (import.meta.env.DEV) {
        console.warn('Szczegóły czyszczenia danych tymczasowych:', failures)
      }
    })
    .catch(error => {
      temporaryCleanupWarning.value =
        'Nie udało się sprawdzić wygasłych danych. Możesz nadal pracować; spróbujemy ponownie później.'
      console.warn('Nie udało się uruchomić czyszczenia danych tymczasowych.')
      if (import.meta.env.DEV) {
        console.warn('Szczegóły uruchomienia czyszczenia:', {
          operation: 'temporaryDataCleanup',
          collection: 'multiple',
          code: String(error?.code || 'unknown')
        })
      }
    })
})

onUnmounted(() => {
  clearTimeout(actionFeedbackTimer)
  stopEmployeeDevicesSubscription()
})

const stopEmployeeDevicesSubscription = () => {
  if (unsubscribeEmployeeDevices) unsubscribeEmployeeDevices()
  unsubscribeEmployeeDevices = null
}

const clearActionFeedback = () => {
  clearTimeout(actionFeedbackTimer)
  actionFeedbackTimer = null
  actionFeedback.value = ''
}

const showActionFeedback = message => {
  clearActionFeedback()
  actionFeedback.value = message
  actionFeedbackTimer = setTimeout(() => {
    actionFeedback.value = ''
    actionFeedbackTimer = null
  }, 2200)
}

const toggleSection = section => {
  const shouldOpen = !openSections.value[section]
  openSections.value = { ...closedSections(), [section]: shouldOpen }
  if (shouldOpen) scrollToSection(section)
}
const openOnlySection = section => {
  openSections.value = { ...closedSections(), [section]: true }
  scrollToSection(section)
}
const setSectionElement = (section, element) => {
  if (element) sectionElements.value[section] = element
}
const scrollToSection = async section => {
  await nextTick()
  sectionElements.value[section]?.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  })
}
const handleBack = () => { if (isFormOpen.value) cancelForm(); else router.push('/ustawienia') }
const getPermissionProfileName = profileId => permissionProfilesStore.profiles.find(profile => profile.id === profileId)?.nazwa || 'Brak profilu'
const getPosition = positionId => positionsStore.positions.find(position => position.id === positionId)
const getPositionNameStyle = positionId => {
  const color = getSchedulePositionColorOption(
    getPosition(positionId)?.scheduleColor
  )
  return {
    color: color.textColor,
    backgroundColor: color.value || '#f1f5f9'
  }
}
const formatRate = value => `${Number(value || 0).toFixed(2).replace('.', ',')} zł/h`
const getDisplayedRate = assignment => assignment.hourlyRateOverride ?? Number(getPosition(assignment.positionId)?.defaultHourlyRate || 0)
const formatMoneyInput = value => {
  const normalizedValue = normalizeMoneyValue(value)
  return normalizedValue === null ? '' : String(normalizedValue)
}
const syncAssignmentRateInputs = () => {
  const currentInputs = assignmentRateInputs.value
  assignmentRateInputs.value = Object.fromEntries(
    form.value.positionAssignments.map(assignment => [
      assignment.positionId,
      Object.prototype.hasOwnProperty.call(
        currentInputs,
        assignment.positionId
      )
        ? currentInputs[assignment.positionId]
        : formatMoneyInput(getDisplayedRate(assignment))
    ])
  )
}

const openForm = (employee = null) => {
  stopEmployeeDevicesSubscription()
  clearActionFeedback()
  editingEmployeeId.value = employee?.id || null
  originalPermissionProfileId.value = employee?.permissionProfileId || null
  const dictionaryValues = employee
    ? getEmployeeDictionaryFormValues({
        employee,
        positions: positionsStore.positions,
        groups: groupsStore.groups
      })
    : null
  form.value = employee
    ? {
        ...createEmptyForm(),
        ...employee,
        compensation: {
          ...createEmptyForm().compensation,
          ...employee.compensation
        },
        employeeGroupIds: dictionaryValues.employeeGroupIds,
        positionAssignments: dictionaryValues.positionAssignments.map(
          assignment => ({ ...assignment })
        )
      }
    : createEmptyForm()
  assignmentRateInputs.value = {}
  syncAssignmentRateInputs()
  openSections.value = closedSections()
  formError.value = ''
  accountAccess.value = null
  isAccountAccessLoading.value = false
  employeeDevices.value = []
  isDevicesOpen.value = false
  isAccountDisableConfirmationOpen.value = false
  isAccountRestoreConfirmationOpen.value = false
  accountRestoreError.value = ''
  deviceToRemove.value = null
  identityInvitation.value = null
  accountAccessMessage.value = ''
  isPositionPickerOpen.value = false
  positionPickerSelection.value = []
  isFormOpen.value = true
  if (employee?.id && canUseAccountAccess.value) {
    loadEmployeeAccountAccess(employee.id)
  }
}

const cancelForm = () => {
  stopEmployeeDevicesSubscription()
  clearActionFeedback()
  isFormOpen.value = false
  editingEmployeeId.value = null
  originalPermissionProfileId.value = null
  formError.value = ''
  accountAccess.value = null
  isAccountAccessLoading.value = false
  employeeDevices.value = []
  isDevicesOpen.value = false
  isAccountDisableConfirmationOpen.value = false
  isAccountRestoreConfirmationOpen.value = false
  accountRestoreError.value = ''
  deviceToRemove.value = null
  identityInvitation.value = null
  accountAccessMessage.value = ''
  nextTick(() => {
    if (scrollAreaRef.value) scrollAreaRef.value.scrollTop = 0
  })
}
const openPositionPicker = () => {
  positionPickerSelection.value = form.value.positionAssignments.map(assignment => assignment.positionId)
  isPositionPickerOpen.value = true
}
const closePositionPicker = () => { isPositionPickerOpen.value = false; positionPickerSelection.value = [] }
const applyPositionSelection = () => {
  const selectedIds = new Set(positionPickerSelection.value)
  const existingAssignments = new Map(form.value.positionAssignments.map(assignment => [assignment.positionId, assignment]))
  form.value.positionAssignments = positionPickerPositions.value
    .filter(position => selectedIds.has(position.id))
    .map(position => existingAssignments.get(position.id) || { positionId: position.id, competencyStars: 5, hourlyRateOverride: null })
  syncAssignmentRateInputs()
  closePositionPicker()
}
const removePositionAssignment = positionId => {
  form.value.positionAssignments = form.value.positionAssignments.filter(
    assignment => assignment.positionId !== positionId
  )
  syncAssignmentRateInputs()
}
const setAssignmentRateInput = (assignment, value) => {
  assignmentRateInputs.value = {
    ...assignmentRateInputs.value,
    [assignment.positionId]: value
  }
}
const commitAssignmentRate = assignment => {
  const rawValue = assignmentRateInputs.value[assignment.positionId]
  if (String(rawValue ?? '').trim() === '') {
    assignment.hourlyRateOverride = null
    setAssignmentRateInput(
      assignment,
      formatMoneyInput(getDisplayedRate(assignment))
    )
    return true
  }

  const parsed = normalizeMoneyValue(rawValue)
  if (parsed === null) return false

  const defaultRate = normalizeMoneyValue(
    getPosition(assignment.positionId)?.defaultHourlyRate
  ) ?? 0
  assignment.hourlyRateOverride = Math.abs(parsed - defaultRate) >= 0.005
    ? Math.max(0, parsed)
    : null
  setAssignmentRateInput(
    assignment,
    formatMoneyInput(getDisplayedRate(assignment))
  )
  return true
}
const restoreAssignmentRate = assignment => {
  assignment.hourlyRateOverride = null
  setAssignmentRateInput(
    assignment,
    formatMoneyInput(getDisplayedRate(assignment))
  )
}
const blurFinancialInputOnWheel = event => {
  if (event.currentTarget === document.activeElement) {
    event.currentTarget.blur()
  }
}

const validateForm = () => {
  form.value.positionAssignments.forEach(commitAssignmentRate)
  if (!form.value.imie.trim() || !form.value.nazwisko.trim()) { openOnlySection('basic'); return 'Uzupełnij imię i nazwisko.' }
  if (form.value.positionAssignments.length > SCHEDULE_EMPLOYEE_LIST_LIMIT) {
    openOnlySection('positions')
    return `Pracownik może mieć najwyżej ${SCHEDULE_EMPLOYEE_LIST_LIMIT} przypisanych stanowisk.`
  }
  if (form.value.employeeGroupIds.length > SCHEDULE_EMPLOYEE_LIST_LIMIT) {
    openOnlySection('groups')
    return `Pracownik może należeć najwyżej do ${SCHEDULE_EMPLOYEE_LIST_LIMIT} grup pracowniczych.`
  }
  if (isHourlyCompensation.value) {
    const generalHourlyRate = normalizeMoneyValue(
      form.value.compensation.generalHourlyRate
    )

    if (!Number.isFinite(generalHourlyRate) || generalHourlyRate <= 0) {
      openOnlySection('employment')
      return 'Uzupełnij prawidłową stawkę ogólną większą od zera.'
    }

    const assignmentWithoutRate = form.value.positionAssignments.find(
      assignment => {
        const position = getPosition(assignment.positionId)
        const effectiveRate = getEffectiveHourlyRate(
          form.value,
          position
        )
        return !Number.isFinite(effectiveRate) || effectiveRate <= 0
      }
    )

    if (assignmentWithoutRate) {
      openOnlySection('positions')
      const positionName = getPosition(
        assignmentWithoutRate.positionId
      )?.nazwa || 'Nieznane stanowisko'
      return `Uzupełnij stawkę dla stanowiska „${positionName}”.`
    }
  } else {
    const monthlySalary = normalizeMoneyValue(
      form.value.compensation.monthlySalary
    )

    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) {
      openOnlySection('employment')
      return 'Uzupełnij prawidłowe miesięczne wynagrodzenie większe od zera.'
    }
  }
  if (form.value.employmentProfileId && (form.value.employmentPercentage < 5 || form.value.employmentPercentage > 200 || form.value.employmentPercentage % 5 !== 0)) { openOnlySection('employment'); return 'Wymiar pracy musi mieścić się w zakresie 5–200% i być wielokrotnością 5%.' }
  return ''
}

const saveEmployee = async () => {
  formError.value = validateForm()
  if (formError.value || isSaving.value) return
  isSaving.value = true
  try {
    const payload = {
      ...form.value,
      permissionProfileId:
        isPermissionProfileSelectionLocked.value
          ? originalPermissionProfileId.value
          : form.value.permissionProfileId || null,
      employmentPercentage: form.value.employmentProfileId
        ? form.value.employmentPercentage
        : 100,
      employeeGroupIds: [...form.value.employeeGroupIds],
      compensation: { ...form.value.compensation },
      positionAssignments: form.value.positionAssignments.map(
        assignment => ({ ...assignment })
      )
    }
    if (editingEmployeeId.value) {
      await employeesStore.updateEmployee(editingEmployeeId.value, payload)
    } else {
      await employeesStore.addEmployee(payload)
    }
    cancelForm()
    searchQuery.value = ''
  } catch (error) {
    formError.value = /limit danych pracownika Grafiku/i.test(error?.message || '')
      ? error.message
      : 'Nie udało się zapisać pracownika.'
  }
  finally { isSaving.value = false }
}

const loadEmployeeAccountAccess = async employeeId => {
  if (!employeeId) return

  stopEmployeeDevicesSubscription()
  isAccountAccessLoading.value = true
  try {
    const access = await accountSessionStore.getEmployeeAccountAccess(employeeId)
    if (!isFormOpen.value || editingEmployeeId.value !== employeeId) return
    accountAccess.value = access
    employeeDevices.value = []
    if (access?.authUid) {
      unsubscribeEmployeeDevices = accountSessionStore.subscribeEmployeeDevices(
        access.authUid,
        {
          onChange: devices => {
            employeeDevices.value = devices.map(device => ({
            sessionId: device.sessionId,
            ...buildEmployeeDeviceSummary(device)
            }))
          },
          onError: listenerError => {
            if (!isFormOpen.value || editingEmployeeId.value !== employeeId) return
            console.error('Błąd obserwowania urządzeń pracownika:', listenerError)
            accountAccessMessage.value =
              'Nie udało się odświeżyć listy urządzeń.'
          }
        }
      )
    }
  } catch (error) {
    console.error('Błąd odczytu dostępu pracownika:', error)
    accountAccessMessage.value =
      'Nie udało się sprawdzić dostępu do konta.'
    employeeDevices.value = []
  } finally {
    if (isFormOpen.value && editingEmployeeId.value === employeeId) {
      isAccountAccessLoading.value = false
    }
  }
}

const getAccountActionError = (error, fallback) => (
  error?.code ? fallback : (error?.message || fallback)
)

const inviteEmployee = async () => {
  if (!editingEmployeeId.value || isAccountActionPending.value) return

  isAccountActionPending.value = true
  accountAccessMessage.value = ''
  try {
    await showIdentityInvitation(
      await accountSessionStore.createEmployeeAccessInvitation({
        employee: { id: editingEmployeeId.value }
      })
    )
    await loadEmployeeAccountAccess(editingEmployeeId.value)
    accountAccessMessage.value =
      'Zaproszenie utworzono. Przekaż pracownikowi link lub kod QR.'
    showActionFeedback('Zaproszenie utworzono.')
  } catch (error) {
    accountAccessMessage.value = getAccountActionError(
      error,
      'Nie udało się zapisać zaproszenia.'
    )
  } finally {
    isAccountActionPending.value = false
  }
}

const copyActivationLink = async () => {
  if (!identityInvitation.value?.link) return

  try {
    await navigator.clipboard.writeText(identityInvitation.value.link)
    accountAccessMessage.value = 'Link aktywacyjny skopiowano.'
    showActionFeedback('Skopiowano link.')
  } catch (error) {
    console.error('Nie udało się skopiować linku aktywacyjnego:', error)
    accountAccessMessage.value =
      'Nie udało się skopiować linku. Zaznacz go i skopiuj ręcznie.'
    showActionFeedback('Nie udało się skopiować linku.')
  }
}

const showIdentityInvitation = async invitation => {
  identityInvitation.value = await buildIdentityInvitationPresentation({
    invitation
  })
}

const closeIdentityInvitation = () => {
  identityInvitation.value = null
}

const cancelVisibleInvitation = async () => {
  const invitationId = identityInvitation.value?.id
  if (!invitationId || isAccountActionPending.value) return
  isAccountActionPending.value = true
  try {
    await accountSessionStore.cancelInvitation({
      invitationId,
      employeeId: editingEmployeeId.value
    })
    closeIdentityInvitation()
    await loadEmployeeAccountAccess(editingEmployeeId.value)
    accountAccessMessage.value = 'Zaproszenie zostało anulowane i usunięte.'
    showActionFeedback('Anulowano zaproszenie.')
  } catch (error) {
    accountAccessMessage.value = getAccountActionError(
      error,
      'Nie udało się anulować zaproszenia.'
    )
  } finally {
    isAccountActionPending.value = false
  }
}

const formatInvitationDate = value => {
  const date = value?.toDate?.() || (value instanceof Date ? value : new Date(value))
  return Number.isNaN(date.getTime()) ? 'brak danych' : date.toLocaleString('pl-PL')
}

const formatDeviceDate = value => {
  if (!value) return 'Data dodania: brak danych'
  const date = value?.toDate?.() || (value instanceof Date ? value : new Date(value))
  return Number.isNaN(date.getTime())
    ? 'Data dodania: brak danych'
    : `Dodano: ${date.toLocaleString('pl-PL')}`
}

const requestEmployeeActiveChange = () => {
  if (isAccountActionPending.value) return
  if (!editingEmployeeId.value) {
    form.value.aktywny = !form.value.aktywny
    return
  }
  if (form.value.aktywny) {
    isAccountDisableConfirmationOpen.value = true
    return
  }
  void enableEmployeeAccount()
}

const closeAccountDisableConfirmation = () => {
  if (isAccountActionPending.value) return
  isAccountDisableConfirmationOpen.value = false
}

const requestRestoreEmployeeAccess = () => {
  if (isAccountActionPending.value || !isEmployeeAccessBlocked.value) return
  accountRestoreError.value = ''
  isAccountRestoreConfirmationOpen.value = true
}

const closeAccountRestoreConfirmation = () => {
  if (isAccountActionPending.value) return
  isAccountRestoreConfirmationOpen.value = false
  accountRestoreError.value = ''
}

const restoreEmployeeAccess = async () => {
  if (
    !editingEmployeeId.value ||
    !isEmployeeAccessBlocked.value ||
    isAccountActionPending.value
  ) return

  isAccountActionPending.value = true
  accountAccessMessage.value = ''
  accountRestoreError.value = ''
  try {
    const invitation = await accountSessionStore.createEmployeeAccessInvitation({
      employee: { id: editingEmployeeId.value },
      restoreBlocked: true
    })
    isAccountRestoreConfirmationOpen.value = false
    accountRestoreError.value = ''
    await showIdentityInvitation(invitation)
    await loadEmployeeAccountAccess(editingEmployeeId.value)
    accountAccessMessage.value =
      'Dostęp przywrócono. Przekaż pracownikowi nowe zaproszenie.'
    showActionFeedback('Dostęp przywrócono i utworzono nowe zaproszenie.')
  } catch (error) {
    accountRestoreError.value = getAccountActionError(
      error,
      'Nie udało się przywrócić dostępu i utworzyć zaproszenia.'
    )
  } finally {
    isAccountActionPending.value = false
  }
}

const updateEmployeeAccountActive = async active => {
  if (!editingEmployeeId.value || isAccountActionPending.value) return
  isAccountActionPending.value = true
  accountAccessMessage.value = ''
  try {
    await accountSessionStore.setEmployeeAccountActive({
      employeeId: editingEmployeeId.value,
      active
    })
    form.value.aktywny = active
    isAccountDisableConfirmationOpen.value = false
    await loadEmployeeAccountAccess(editingEmployeeId.value)
    accountAccessMessage.value = active
      ? 'Konto zostało włączone. Dodaj urządzenie, aby pracownik odzyskał dostęp.'
      : 'Konto zostało wyłączone. Urządzenia i niewykorzystane zaproszenia usunięto.'
  } catch (error) {
    if (error?.code === 'employee-access/cleanup-incomplete') {
      form.value.aktywny = false
      isAccountDisableConfirmationOpen.value = false
    }
    accountAccessMessage.value = getAccountActionError(
      error,
      active
        ? 'Nie udało się włączyć konta.'
        : 'Nie udało się wyłączyć konta.'
    )
  } finally {
    isAccountActionPending.value = false
  }
}

const disableEmployeeAccount = () => updateEmployeeAccountActive(false)
const enableEmployeeAccount = () => updateEmployeeAccountActive(true)

const requestRemoveDevice = device => {
  if (!device?.sessionId || isAccountActionPending.value) return
  deviceToRemove.value = device
}

const closeRemoveDeviceConfirmation = () => {
  if (isAccountActionPending.value) return
  deviceToRemove.value = null
}

const removeSelectedDevice = async () => {
  if (
    !deviceToRemove.value?.sessionId ||
    !accountAccess.value?.authUid ||
    isAccountActionPending.value
  ) return
  isAccountActionPending.value = true
  accountAccessMessage.value = ''
  try {
    await accountSessionStore.removeEmployeeDevice({
      authUid: accountAccess.value.authUid,
      sessionId: deviceToRemove.value.sessionId
    })
    deviceToRemove.value = null
    await loadEmployeeAccountAccess(editingEmployeeId.value)
    showActionFeedback('Urządzenie zostało usunięte')
  } catch (error) {
    accountAccessMessage.value = getAccountActionError(
      error,
      'Nie udało się usunąć urządzenia.'
    )
  } finally {
    isAccountActionPending.value = false
  }
}

const executeDelete = async () => {
  if (!employeeToDelete.value || isAccountActionPending.value) return
  isAccountActionPending.value = true
  try {
    await employeesStore.deleteEmployee(employeeToDelete.value.id)
    employeeToDelete.value = null
    showActionFeedback('Usunięto profil pracownika.')
  }
  catch (error) {
    alert(
      error?.message ||
      'Nie udało się usunąć pracownika.'
    )
  } finally {
    isAccountActionPending.value = false
  }
}

</script>

<style scoped>
.team-scroll { background: #f6f7f9; }.temporary-cleanup-warning { margin: 12px 16px 0; padding: 10px 12px; border: 1px solid #fde68a; border-radius: 11px; background: #fffbeb; color: #92400e; font-size: 13px; line-height: 1.45; }.team-toolbar { position: sticky; top: 0; z-index: 5; padding: 16px; border-bottom: 1px solid #e5e7eb; background: rgba(246,247,249,.95); backdrop-filter: blur(14px); }.add-employee { width: 100%; padding: 14px; border: 1px solid #bae6fd; border-radius: 14px; background: #e0f2fe; color: #0369a1; font-size: 16px; font-weight: 750; }.search-field { position: relative; display: block; margin-top: 11px; }.search-field span { position: absolute; top: 9px; left: 13px; color: #9ca3af; font-size: 22px; }.search-field input { width: 100%; box-sizing: border-box; padding: 12px 14px 12px 40px; border: 1px solid #d1d5db; border-radius: 12px; background: white; font-size: 16px; }.employee-list { display: grid; gap: 10px; padding: 14px 16px 24px; }.employee-card { display: flex; align-items: center; gap: 10px; padding: 14px; border: 1px solid #e5e7eb; border-radius: 15px; background: white; box-shadow: 0 3px 12px rgba(15,23,42,.04); }.employee-card.inactive { opacity: .58; }.employee-main { display: grid; flex: 1; min-width: 0; gap: 8px; padding: 0; border: 0; background: transparent; text-align: left; }.employee-main strong { color: #111827; font-size: 16px; }.employee-badges { display: flex; flex-wrap: wrap; gap: 5px; }.employee-badges small { padding: 3px 7px; border-radius: 6px; background: #f1f5f9; color: #475569; font-weight: 650; }.delete-icon { display: grid; width: 36px; height: 36px; flex: 0 0 36px; place-items: center; padding: 0; border: 1px solid #fecaca; border-radius: 10px; background: #fef2f2; color: #dc2626; }.empty-state, .inline-empty { padding: 28px 14px; color: #9ca3af; text-align: center; }.employee-form { display: grid; gap: 11px; padding: 14px 14px 32px; }.form-status-card, .accordion-card { border: 1px solid #e5e7eb; border-radius: 16px; background: white; box-shadow: 0 3px 12px rgba(15,23,42,.04); }.form-status-card { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 15px; }.form-status-card span { display: grid; gap: 3px; }.form-status-card small { color: #6b7280; }.form-status-card input { width: 23px; height: 23px; accent-color: #10b981; }.accordion-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; padding: 16px; border: 0; background: transparent; color: #111827; font-size: 15px; font-weight: 750; text-align: left; }.accordion-toggle span { display: flex; align-items: center; gap: 10px; }.accordion-toggle b { display: grid; width: 25px; height: 25px; place-items: center; border-radius: 8px; background: #e0f2fe; color: #0284c7; font-size: 12px; }.accordion-toggle i { color: #94a3b8; font-size: 22px; font-style: normal; }.accordion-content { padding: 0 16px 16px; border-top: 1px solid #f1f5f9; }.two-columns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }.form-field { display: grid; gap: 7px; margin-top: 15px; color: #64748b; font-size: 12px; font-weight: 700; text-transform: uppercase; }.form-field input, .form-field select { width: 100%; box-sizing: border-box; min-height: 46px; padding: 11px 12px; border: 1px solid #cbd5e1; border-radius: 11px; background: white; color: #0f172a; font-size: 16px; text-transform: none; }.form-field.disabled { opacity: .48; }.pin-row { display: grid; grid-template-columns: 86px 46px minmax(0, 1fr); gap: 7px; }.pin-row .pin-input { width: 86px; text-align: center; letter-spacing: .12em; }.pin-row button, .add-position { min-height: 44px; padding: 0 12px; border: 1px solid #bae6fd; border-radius: 10px; background: #f0f9ff; color: #0369a1; font-weight: 700; }.pin-row .dice-button { padding: 0; font-size: 21px; }.range-heading { display: flex; align-items: center; justify-content: space-between; }.range-heading strong { color: #0284c7; font-size: 20px; }.range-heading small { color: #94a3b8; text-transform: none; }.form-field input[type="range"] { padding: 0; accent-color: #0ea5e9; }.field-note { margin: 12px 0 0; color: #64748b; font-size: 13px; line-height: 1.5; }.choice-row { display: flex; align-items: center; gap: 11px; min-height: 72px; box-sizing: border-box; margin-top: 10px; padding: 12px; border: 1px solid #e2e8f0; border-radius: 12px; }.choice-row.selected { border-color: #7dd3fc; background: #f0f9ff; }.choice-row.inactive { opacity: .58; }.choice-row input { width: 20px; height: 20px; flex: 0 0 20px; accent-color: #0ea5e9; }.choice-row span { display: grid; min-width: 0; gap: 2px; }.choice-row small { display: -webkit-box; overflow: hidden; min-height: 32px; color: #64748b; line-height: 16px; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }.add-position { width: 100%; margin-top: 10px; }.add-position:disabled { opacity: .4; }.assignment-card { margin-top: 12px; padding: 13px; border: 1px solid #e2e8f0; border-radius: 13px; background: #f8fafc; }.assignment-heading, .stars-row, .rate-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; }.assignment-heading span { display: grid; gap: 2px; }.assignment-heading small { color: #dc2626; }.assignment-heading button, .rate-footer button { padding: 6px 8px; border: 0; background: transparent; color: #dc2626; font-size: 12px; font-weight: 700; }.stars-row { margin-top: 13px; color: #64748b; font-size: 13px; font-weight: 700; }.stars-row button { padding: 1px; border: 0; background: transparent; color: #cbd5e1; font-size: 25px; }.stars-row button.active { color: #eab308; }.rate-field { margin-top: 12px; }.rate-input { position: relative; }.rate-input input { padding-right: 52px; }.rate-input b { position: absolute; top: 50%; right: 12px; transform: translateY(-50%); color: #64748b; text-transform: none; }.rate-footer { align-items: flex-start; margin-top: 8px; }.rate-footer small { color: #64748b; line-height: 1.35; }.rate-footer button { color: #0284c7; text-align: right; }.form-error { margin: 2px 0; padding: 12px; border: 1px solid #fecaca; border-radius: 11px; background: #fef2f2; color: #b91c1c; font-size: 13px; }.form-actions { display: flex; gap: 10px; margin-top: 8px; }.form-actions button, .full { flex: 1; min-height: 48px; border-radius: 12px; font-weight: 750; }.cancel-button { border: 1px solid #cbd5e1; background: white; color: #475569; }.save-button { border: 0; background: #0ea5e9; color: white; }.danger-button { border: 0; background: #ef4444; color: white; }.dialog-card { max-width: 340px; text-align: center; }.dialog-card p, .position-picker-card p { color: #64748b; line-height: 1.45; }.position-picker-card { width: min(390px, calc(100vw - 28px)); max-height: min(680px, calc(100vh - 40px)); overflow: auto; }.position-picker-list { margin-top: 14px; }.pairing-code { margin: 18px 0; color: #0369a1; font-size: 36px; font-weight: 800; letter-spacing: .16em; }.full { width: 100%; padding: 0 20px; }
.employee-group-name { color: #1d4ed8; }
.assignment-position-name { justify-self: start; max-width: 100%; padding: 4px 8px; border: 1px solid rgba(15,23,42,.09); border-radius: 8px; box-sizing: border-box; line-height: 1.3; }
.permission-profile-field { margin-right: -6px; margin-left: -6px; padding: 12px; border: 1px solid #bfdbfe; border-radius: 13px; background: #eff6ff; }
.permission-profile-field select { border-color: #93c5fd; background: #fff; }
.permission-profile-warning { margin-top: 8px; color: #92400e; font-weight: 650; }
.employment-summary { display: grid; gap: 5px; margin-top: 12px; padding: 12px; border-radius: 11px; background: #f0f9ff; color: #075985; font-size: 13px; }
.employment-summary span { line-height: 1.4; }
.employment-summary span b { color: #0c4a6e; }
.employment-summary small { margin-top: 3px; color: #64748b; line-height: 1.45; }
.monthly-rate-input input { padding-right: 82px; }
.account-access-card { display: grid; gap: 10px; margin-top: 16px; padding: 14px; border: 1px solid #dbeafe; border-radius: 13px; background: #f8fafc; }
.account-access-card > strong { color: #0f172a; }
.account-access-card > small { color: #64748b; line-height: 1.45; }
.activation-link-box { display: grid; gap: 9px; padding: 11px; border: 1px solid #bfdbfe; border-radius: 11px; background: #eff6ff; }
.activation-link-box input { color: #1e3a8a; background: #fff; font-size: 13px; }
.activation-link-box small { color: #475569; line-height: 1.45; }
.account-access-status { margin: 0; padding: 8px 10px; border-radius: 9px; color: #475569; background: #e2e8f0; font-size: 13px; font-weight: 700; }
.account-access-status.active { color: #047857; background: #d1fae5; }
.account-access-status.pending { color: #92400e; background: #fef3c7; }
.account-access-status.blocked { color: #b91c1c; background: #fee2e2; }
.invite-button, .restore-access-button, .block-access-button { min-height: 44px; padding: 10px 13px; border-radius: 10px; font-weight: 750; cursor: pointer; touch-action: manipulation; transition: transform .08s ease, filter .08s ease, box-shadow .08s ease; }
.invite-button { border: 1px solid #bae6fd; background: #e0f2fe; color: #0369a1; }
.restore-access-button { border: 1px solid #86efac; background: #dcfce7; color: #166534; }
.block-access-button { border: 1px solid #fecaca; background: #fef2f2; color: #b91c1c; }
.invite-button:active:not(:disabled), .restore-access-button:active:not(:disabled), .block-access-button:active:not(:disabled) { transform: scale(.97); filter: brightness(.94); box-shadow: inset 0 0 0 1px rgba(15, 23, 42, .12); }
.invite-button:disabled, .restore-access-button:disabled, .block-access-button:disabled { opacity: .55; }
.account-access-message { margin: 0; color: #475569; font-size: 13px; line-height: 1.45; }
.access-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.devices-section { overflow: hidden; border: 1px solid #e2e8f0; border-radius: 11px; background: #fff; }
.devices-toggle { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; padding: 10px 12px; border: 0; color: #334155; background: transparent; font-weight: 750; text-align: left; }
.devices-list { display: grid; gap: 8px; padding: 0 10px 10px; border-top: 1px solid #f1f5f9; }
.device-summary { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 5px 10px; padding: 10px 2px 3px; text-align: left; }
.device-summary strong { min-width: 0; overflow: hidden; color: #0f172a; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.device-summary small { grid-column: 1; color: #64748b; font-size: 11px; }
.remove-device-button { grid-column: 2; grid-row: 1; justify-self: end; }
.invitation-dialog { position: relative; display: grid; width: min(390px, calc(100vw - 28px)); max-height: calc(100dvh - 32px); box-sizing: border-box; gap: 11px; overflow: auto; text-align: center; }
.invitation-dialog p, .invitation-dialog small { margin: 0; color: #64748b; line-height: 1.45; }.invitation-qr { width: min(256px, 75vw); height: auto; justify-self: center; border-radius: 12px; }.dialog-close { position: sticky; top: 0; z-index: 2; justify-self: end; width: 36px; height: 36px; margin-bottom: -38px; border: 0; border-radius: 50%; color: #fff; background: #ef4444; font-size: 24px; line-height: 1; }
.action-feedback { position: fixed; z-index: 10050; top: calc(18px + env(safe-area-inset-top)); left: 50%; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 10px 15px; transform: translateX(-50%); border-radius: 999px; color: #fff; background: rgba(15, 23, 42, .94); box-shadow: 0 8px 24px rgba(15, 23, 42, .24); font-size: 14px; font-weight: 750; text-align: center; }
.search-field input { color: #111827; caret-color: #0ea5e9; -webkit-text-fill-color: #111827; }
.search-field input::placeholder { color: #94a3b8; opacity: 1; -webkit-text-fill-color: #94a3b8; }
.accordion-card { overflow: hidden; scroll-margin-top: 14px; transition: border-color .18s ease, background .18s ease, box-shadow .18s ease; }
.accordion-card.open { border-color: #7dd3fc; background: #f0f9ff; box-shadow: 0 5px 18px rgba(14, 165, 233, .13); }
.accordion-card.open .accordion-toggle { background: #e8f7ff; }
.accordion-card.open .accordion-content { background: rgba(255, 255, 255, .8); }
@media (max-width: 380px) { .two-columns, .access-actions { grid-template-columns: 1fr; }.pin-row { grid-template-columns: 82px 44px minmax(0, 1fr); }.pin-row .pin-input { width: 82px; }.pin-row button { padding: 0 7px; font-size: 12px; } }
@media (min-width: 760px) { .employee-form, .employee-list, .team-toolbar { max-width: 720px; margin-right: auto; margin-left: auto; box-sizing: border-box; } }
</style>
