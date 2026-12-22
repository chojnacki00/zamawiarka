<template>
  <div class="screen-with-topbar">
    <div class="zamawiarka-menu-topbar">
      <button class="zamawiarka-menu-back" type="button" @click="handleBack">←</button>
      <h2 class="zamawiarka-menu-title">{{ topbarTitle }}</h2>
    </div>

    <div class="scroll-area permission-profiles-content">
      <p v-if="profileActionMessage" class="permission-profile-message" role="alert">{{ profileActionMessage }}</p>

      <template v-if="activeView === 'list'">
        <button class="profile-create-button" type="button" @click="openForm()">＋ Dodaj nowy profil</button>
        <h3 class="section-label">Zapisane profile</h3>
        <div v-if="profilesStore.isLoading" class="empty-state">Pobieranie profili…</div>
        <div v-else-if="profilesStore.profiles.length === 0" class="empty-state">Brak skonfigurowanych profili.</div>
        <div v-else class="profile-list">
          <div
            v-for="profile in profilesStore.profiles"
            :key="profile.id"
            class="item-card profile-row"
            role="button"
            tabindex="0"
            @click="openProfileMenu(profile)"
            @keydown.enter="openProfileMenu(profile)"
            @keydown.space.prevent="openProfileMenu(profile)"
          >
            <span class="profile-row-copy">
              <strong translate="no" class="notranslate">{{ profile.nazwa }}</strong>
              <small v-if="getProfileRestriction(profile)">{{ getProfileRestriction(profile) }}</small>
            </span>
            <div class="profile-row-actions">
              <span class="profile-chevron" aria-hidden="true">›</span>
              <button
                v-if="canInspectAssignments"
                class="profile-delete-button"
                type="button"
                :disabled="Boolean(getProfileRestriction(profile))"
                :aria-label="`Usuń profil ${profile.nazwa}`"
                @click.stop="confirmDelete(profile)"
                @keydown.stop
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
              </button>
            </div>
          </div>
        </div>
      </template>

      <template v-else-if="activeView === 'menu'">
        <section class="selected-profile-heading">
          <span>Wybrany profil</span>
          <strong translate="no" class="notranslate">{{ currentSelectedProfile?.nazwa }}</strong>
        </section>
        <div class="profile-option-list">
          <button class="item-card profile-option" type="button" :disabled="!canInspectAssignments" @click="openAssignedPeople">
            <span class="profile-option-icon people-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
                <circle cx="9" cy="7" r="4"/>
                <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>
              </svg>
            </span>
            <span>
              <strong>Przypisane osoby</strong>
              <small v-if="canInspectAssignments">Zobacz osoby korzystające z tego profilu.</small>
              <small v-else>Wymaga uprawnienia do zarządzania zespołem.</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
          <button
            class="item-card profile-option"
            type="button"
            :disabled="Boolean(getProfileRestriction(currentSelectedProfile))"
            @click="openForm(currentSelectedProfile)"
          >
            <span class="profile-option-icon settings-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"/>
                <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21h-4v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3v-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3h4v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9"/>
              </svg>
            </span>
            <span>
              <strong>Ustawienia profilu</strong>
              <small>{{ getProfileRestriction(currentSelectedProfile) || 'Zmień nazwę i przypisane uprawnienia.' }}</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
        </div>
      </template>

      <template v-else-if="activeView === 'assigned'">
        <section class="selected-profile-heading">
          <span>Osoby przypisane do profilu</span>
          <strong translate="no" class="notranslate">{{ currentSelectedProfile?.nazwa }}</strong>
        </section>
        <div v-if="employeesStore.isLoading" class="empty-state">Pobieranie osób…</div>
        <div v-else-if="assignedEmployees.length === 0" class="empty-state">Nikt nie ma przypisanego tego profilu.</div>
        <div v-else class="assigned-list">
          <article v-for="employee in assignedEmployees" :key="employee.id" class="item-card assigned-card">
            <span>
              <strong translate="no" class="notranslate">{{ employeeLabel(employee) }}</strong>
              <small>{{ getEmployeeStatus(employee) }}</small>
            </span>
            <button
              v-if="canChangeAssignments && !getAssignmentRestriction(employee)"
              type="button"
              @click="openAssignmentDialog(employee)"
            >Zmień profil</button>
            <small v-else-if="getAssignmentRestriction(employee)" class="assignment-restriction">
              {{ getAssignmentRestriction(employee) }}
            </small>
          </article>
        </div>
      </template>

      <template v-else-if="activeView === 'form'">
        <div class="floating-actions-content">
          <div class="profile-name-field">
            <label for="permission-profile-name">Nazwa profilu</label>
            <input id="permission-profile-name" v-model="newProfileName" type="text" placeholder="Wpisz nazwę…" translate="no" class="notranslate">
          </div>
          <h3 class="section-label permissions-label">Przypisane uprawnienia</h3>
          <div v-for="module in PERMISSIONS_DICTIONARY" :key="module.module" class="permission-module">
            <h4 translate="no" class="notranslate">{{ module.module }}</h4>
            <button
              v-for="permission in module.permissions"
              :key="permission.key"
              type="button"
              class="item-card permission-row"
              :class="{ selected: newProfilePermissions[permission.key] }"
              :disabled="isPermissionDisabled(permission.key)"
              @click="togglePermission(permission.key)"
            >
              <span translate="no" class="notranslate">
                <strong>{{ permission.label }}</strong>
                <small v-if="permission.description">{{ permission.description }}</small>
              </span>
              <span class="permission-switch" :class="{ selected: newProfilePermissions[permission.key] }" aria-hidden="true"><span></span></span>
            </button>
          </div>
          <div class="floating-form-actions">
            <button class="floating-form-action cancel" type="button" aria-label="Anuluj" @click="cancelForm">×</button>
            <button class="floating-form-action save" type="button" aria-label="Zapisz" :disabled="!newProfileName.trim() || isSaving" @click="saveProfile">
              {{ isSaving ? '…' : '✓' }}
            </button>
          </div>
        </div>
      </template>
    </div>

    <div v-if="showDeleteModal" class="app-dialog-overlay" @click.self="closeDeleteModal">
      <section class="app-dialog-card compact-dialog" role="alertdialog" aria-modal="true">
        <h3>Usuń profil</h3>
        <p v-if="profileDependencies.length">
          Profil jest przypisany do {{ profileDependencies.length }} {{ profileDependencies.length === 1 ? 'pracownika' : 'pracowników' }}.
          Najpierw zmień przypisanie.
        </p>
        <p v-else>Czy na pewno chcesz usunąć profil <strong>{{ profileToDelete?.nazwa }}</strong>?</p>
        <div v-if="profileDependencies.length" class="dependency-list">
          <button v-for="dependency in profileDependencies" :key="dependency.employeeId" type="button" @click="openEmployeeProfile(dependency.employeeId)">
            <strong>{{ dependency.employeeName }}</strong><span>{{ dependency.statusLabel }}</span>
          </button>
        </div>
        <div class="dialog-actions">
          <button type="button" :disabled="isSaving" @click="closeDeleteModal">Anuluj</button>
          <button v-if="!profileDependencies.length" class="danger" type="button" :disabled="isSaving" @click="executeDelete">{{ isSaving ? 'Usuwanie…' : 'Usuń' }}</button>
        </div>
      </section>
    </div>

    <div v-if="assignmentEmployee" class="app-dialog-overlay" @click.self="closeAssignmentDialog">
      <section class="app-dialog-card assignment-dialog" role="dialog" aria-modal="true" aria-labelledby="assignment-title">
        <button class="dialog-round-close" type="button" :disabled="assignmentPending" aria-label="Zamknij" @click="closeAssignmentDialog">×</button>
        <h3 id="assignment-title">Zmień profil</h3>
        <p><strong translate="no" class="notranslate">{{ employeeLabel(assignmentEmployee) }}</strong></p>
        <label>Nowy profil</label>
        <AppSelectDropdown
          v-model="assignmentProfileId"
          aria-label="Wybierz nowy profil uprawnień"
          :disabled="assignmentPending"
          :options="assignableProfileOptions"
          :panel-z-index="5950"
          placeholder="Wybierz profil"
        />
        <p v-if="assignmentError" class="permission-profile-message" role="alert">{{ assignmentError }}</p>
        <div class="dialog-actions">
          <button type="button" :disabled="assignmentPending" @click="closeAssignmentDialog">Anuluj</button>
          <button type="button" :disabled="!canRequestAssignment || assignmentPending" @click="requestAssignmentConfirmation">Zmień</button>
        </div>
      </section>
    </div>

    <AppConfirmationDialog
      :open="assignmentConfirmationOpen"
      title="Potwierdź zmianę profilu"
      :message="assignmentConfirmationMessage"
      confirm-label="Zmień profil"
      pending-label="Zapisywanie…"
      :pending="assignmentPending"
      :error="assignmentError"
      @cancel="assignmentConfirmationOpen = false"
      @confirm="confirmProfileAssignment"
    />

    <div
      v-if="assignmentSuccessOpen"
      class="app-dialog-overlay assignment-success-overlay"
      role="status"
      aria-live="polite"
    >
      <section class="app-dialog-card assignment-success-dialog">
        <span class="assignment-success-icon" aria-hidden="true">✓</span>
        <p>Profil pracownika został zmieniony.</p>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { PERMISSIONS_DICTIONARY } from '../config/permissions.js'
import AppConfirmationDialog from '../components/common/AppConfirmationDialog.vue'
import AppSelectDropdown from '../components/common/AppSelectDropdown.vue'
import { usePermissionProfilesStore } from '../stores/permissionProfilesStore.js'
import { useEmployeesStore } from '../stores/employeesStore.js'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { useAccountSessionStore } from '../stores/accountSessionStore.js'
import { getEmployeeProfileDependencies } from '../utils/employeeProfileDependencies.js'
import { compareEmployeeSelectItems, getEmployeeSelectPresentation } from '../utils/employeeSelect.js'
import { changeEmployeePermissionProfileAssignment } from '../utils/employeePermissionProfileAssignment.js'
import { normalizePermissionDependencies, togglePermissionWithDependencies } from '../utils/permissionDependencies.js'
import {
  getEmployeePermissionAssignmentRestriction,
  getPermissionProfileManagementRestriction,
  permissionMapIsWithinScope,
  permissionProfileIsWithinScope
} from '../utils/permissionProfileScope.js'

const router = useRouter()
const profilesStore = usePermissionProfilesStore()
const employeesStore = useEmployeesStore()
const authorizationStore = useAuthorizationStore()
const accountSessionStore = useAccountSessionStore()

const activeView = ref('list')
const selectedProfileId = ref(null)
const editingProfileId = ref(null)
const newProfileName = ref('')
const newProfilePermissions = ref({})
const isSaving = ref(false)
const profileActionMessage = ref('')
const showDeleteModal = ref(false)
const profileToDelete = ref(null)
const profileDependencies = ref([])
const assignmentEmployee = ref(null)
const assignmentProfileId = ref(null)
const assignmentConfirmationOpen = ref(false)
const assignmentPending = ref(false)
const assignmentError = ref('')
const assignmentSuccessOpen = ref(false)
let assignmentSuccessTimer = null

const canInspectAssignments = computed(() => authorizationStore.hasPermission('can_manage_employees'))
const canChangeAssignments = computed(() => canInspectAssignments.value)
const currentSelectedProfile = computed(() => profilesStore.profiles.find(profile => profile.id === selectedProfileId.value) || null)
const topbarTitle = computed(() => activeView.value === 'assigned' ? 'PRZYPISANE OSOBY' : activeView.value === 'form' ? 'USTAWIENIA PROFILU' : 'PROFILE UPRAWNIEŃ')
const assignedEmployees = computed(() => employeesStore.employees
  .filter(employee => employee?.deletionPending !== true)
  .filter(employee => employee?.permissionProfileId === selectedProfileId.value)
  .slice()
  .sort(compareEmployeeSelectItems))
const assignableProfiles = computed(() => profilesStore.profiles.filter(profile => (
  authorizationStore.isOwner || permissionProfileIsWithinScope(profile, authorizationStore.permissions)
)))
const assignableProfileOptions = computed(() => assignableProfiles.value.map(profile => ({ value: profile.id, label: profile.nazwa })))
const selectedAssignmentProfile = computed(() => profilesStore.profiles.find(profile => profile.id === assignmentProfileId.value) || null)
const currentAssignmentProfile = computed(() => profilesStore.profiles.find(profile => profile.id === assignmentEmployee.value?.permissionProfileId) || null)
const canRequestAssignment = computed(() => Boolean(assignmentEmployee.value && assignmentProfileId.value && assignmentProfileId.value !== assignmentEmployee.value.permissionProfileId))
const assignmentConfirmationMessage = computed(() => assignmentEmployee.value && selectedAssignmentProfile.value
  ? `${employeeLabel(assignmentEmployee.value)}: ${currentAssignmentProfile.value?.nazwa || 'Brak profilu'} → ${selectedAssignmentProfile.value.nazwa}. Oczekujące zaproszenia tej osoby zostaną unieważnione.`
  : '')

onMounted(async () => {
  await profilesStore.fetchProfiles()
  if (canInspectAssignments.value) await employeesStore.fetchEmployees()
})

const hideAssignmentSuccess = () => {
  if (assignmentSuccessTimer !== null) {
    window.clearTimeout(assignmentSuccessTimer)
    assignmentSuccessTimer = null
  }
  assignmentSuccessOpen.value = false
}

const showAssignmentSuccess = () => {
  hideAssignmentSuccess()
  assignmentSuccessOpen.value = true
  assignmentSuccessTimer = window.setTimeout(() => {
    assignmentSuccessTimer = null
    assignmentSuccessOpen.value = false
  }, 2000)
}

onBeforeUnmount(hideAssignmentSuccess)

const handleBack = () => {
  profileActionMessage.value = ''
  if (activeView.value === 'form') {
    activeView.value = editingProfileId.value ? 'menu' : 'list'
    editingProfileId.value = null
  } else if (activeView.value === 'assigned') activeView.value = 'menu'
  else if (activeView.value === 'menu') {
    selectedProfileId.value = null
    activeView.value = 'list'
  } else router.push('/ustawienia')
}

const employeeLabel = employee => getEmployeeSelectPresentation(employee).label || 'Pracownik bez nazwy'
const getEmployeeStatus = employee => employee?.archived === true ? 'Archiwalny' : employee?.aktywny === false ? 'Nieaktywny' : 'Aktywny'
const getProfileRestriction = profile => getPermissionProfileManagementRestriction({
  isOwner: authorizationStore.isOwner,
  actorProfileId: authorizationStore.permissionProfileId,
  actorPermissions: authorizationStore.permissions,
  profile
})
const getAssignmentRestriction = employee => getEmployeePermissionAssignmentRestriction({
  isOwner: authorizationStore.isOwner,
  actorEmployeeId: authorizationStore.employeeId,
  targetEmployeeId: employee?.id,
  currentProfile: profilesStore.profiles.find(profile => profile.id === employee?.permissionProfileId),
  currentProfileId: employee?.permissionProfileId,
  actorPermissions: authorizationStore.permissions
})

const openProfileMenu = profile => {
  selectedProfileId.value = profile.id
  profileActionMessage.value = ''
  activeView.value = 'menu'
}
const openAssignedPeople = async () => {
  if (!canInspectAssignments.value) return
  await employeesStore.fetchEmployees()
  activeView.value = 'assigned'
}
const resetPermissionForm = () => {
  newProfilePermissions.value = Object.fromEntries(PERMISSIONS_DICTIONARY.flatMap(module => module.permissions.map(permission => [permission.key, false])))
}
const openForm = (profile = null) => {
  profileActionMessage.value = ''
  if (profile) {
    const restriction = getProfileRestriction(profile)
    if (restriction) {
      profileActionMessage.value = restriction
      return
    }
    selectedProfileId.value = profile.id
    editingProfileId.value = profile.id
    newProfileName.value = profile.nazwa
    resetPermissionForm()
    const normalized = normalizePermissionDependencies(profile.uprawnienia)
    Object.keys(newProfilePermissions.value).forEach(key => { newProfilePermissions.value[key] = normalized[key] === true })
  } else {
    selectedProfileId.value = null
    editingProfileId.value = null
    newProfileName.value = ''
    resetPermissionForm()
  }
  activeView.value = 'form'
}
const cancelForm = () => {
  activeView.value = editingProfileId.value ? 'menu' : 'list'
  editingProfileId.value = null
  profileActionMessage.value = ''
}
const isPermissionDisabled = key => {
  if (!authorizationStore.isOwner && !authorizationStore.hasPermission(key)) return true
  if (key === 'can_manage_schedule') return !newProfilePermissions.value.can_view_schedule
  if (key === 'can_manage_team_work_time') return !newProfilePermissions.value.can_use_work_time
  if (key === 'can_correct_work_time') return (
    !newProfilePermissions.value.can_use_work_time ||
    !newProfilePermissions.value.can_manage_team_work_time
  )
  if (['can_display_work_time_qr', 'can_register_work_time_without_qr', 'can_manage_work_time_qr_terminals'].includes(key)) {
    return !newProfilePermissions.value.can_use_work_time
  }
  if (['can_create_orders', 'can_edit_products'].includes(key)) return !newProfilePermissions.value.can_view_zamawiarka
  if (key === 'can_edit_menu') return !newProfilePermissions.value.can_view_foodcost
  return false
}
const togglePermission = key => {
  if (isPermissionDisabled(key)) return
  if (['can_view_schedule', 'can_manage_schedule', 'can_use_work_time', 'can_manage_team_work_time', 'can_correct_work_time', 'can_display_work_time_qr', 'can_register_work_time_without_qr', 'can_manage_work_time_qr_terminals'].includes(key)) {
    newProfilePermissions.value = togglePermissionWithDependencies(newProfilePermissions.value, key)
    return
  }
  newProfilePermissions.value[key] = !newProfilePermissions.value[key]
  if (key === 'can_view_zamawiarka' && !newProfilePermissions.value[key]) {
    newProfilePermissions.value.can_create_orders = false
    newProfilePermissions.value.can_edit_products = false
  }
  if (key === 'can_edit_products' && newProfilePermissions.value[key]) newProfilePermissions.value.can_create_orders = true
  if (key === 'can_view_foodcost' && !newProfilePermissions.value[key]) newProfilePermissions.value.can_edit_menu = false
}
const saveProfile = async () => {
  if (!newProfileName.value.trim() || isSaving.value) return
  isSaving.value = true
  try {
    const profileData = { nazwa: newProfileName.value.trim(), uprawnienia: normalizePermissionDependencies(newProfilePermissions.value) }
    if (!authorizationStore.isOwner && !permissionMapIsWithinScope(profileData.uprawnienia, authorizationStore.permissions)) {
      throw new Error('Ten profil zawiera uprawnienia, których nie posiadasz. Nie możesz go zmieniać.')
    }
    if (editingProfileId.value) await profilesStore.updateProfile(editingProfileId.value, profileData)
    else await profilesStore.addProfile(profileData)
    activeView.value = editingProfileId.value ? 'menu' : 'list'
    editingProfileId.value = null
  } catch (error) {
    profileActionMessage.value = error?.message || 'Nie udało się zapisać profilu.'
  } finally { isSaving.value = false }
}

const confirmDelete = profile => {
  profileActionMessage.value = ''
  const restriction = getProfileRestriction(profile)
  if (restriction) {
    profileActionMessage.value = restriction
    return
  }
  profileToDelete.value = profile
  profileDependencies.value = getEmployeeProfileDependencies({ employees: employeesStore.employees, profileId: profile.id, field: 'permissionProfileId' })
  showDeleteModal.value = true
}
const closeDeleteModal = ({ force = false } = {}) => {
  if (isSaving.value && !force) return
  showDeleteModal.value = false
  profileToDelete.value = null
  profileDependencies.value = []
}
const openEmployeeProfile = employeeId => router.push({ path: '/zespol', query: { employeeId } })
const executeDelete = async () => {
  if (!profileToDelete.value || isSaving.value) return
  isSaving.value = true
  try {
    await profilesStore.deleteProfile(profileToDelete.value.id, { employees: employeesStore.employees, dependenciesVerified: canInspectAssignments.value })
    closeDeleteModal({ force: true })
  } catch (error) {
    showDeleteModal.value = false
    profileActionMessage.value = error?.message || 'Nie udało się usunąć profilu.'
  } finally { isSaving.value = false }
}

const openAssignmentDialog = employee => {
  hideAssignmentSuccess()
  profileActionMessage.value = ''
  assignmentEmployee.value = employee
  assignmentProfileId.value = employee.permissionProfileId || null
  assignmentError.value = ''
}
const closeAssignmentDialog = () => {
  if (assignmentPending.value) return
  assignmentEmployee.value = null
  assignmentProfileId.value = null
  assignmentConfirmationOpen.value = false
  assignmentError.value = ''
}
const requestAssignmentConfirmation = () => {
  if (!canRequestAssignment.value) return
  assignmentError.value = ''
  assignmentConfirmationOpen.value = true
}
const confirmProfileAssignment = async () => {
  if (!canRequestAssignment.value || assignmentPending.value) return
  const employee = assignmentEmployee.value
  const nextProfile = selectedAssignmentProfile.value
  const restriction = getAssignmentRestriction(employee)
  if (restriction || (!authorizationStore.isOwner && !permissionProfileIsWithinScope(nextProfile, authorizationStore.permissions))) {
    assignmentError.value = restriction || 'Nie możesz przypisać profilu z szerszym zakresem uprawnień.'
    return
  }
  assignmentPending.value = true
  assignmentError.value = ''
  try {
    await changeEmployeePermissionProfileAssignment({
      employeeId: employee.id,
      nextProfileId: nextProfile.id,
      cancelPendingInvitations: employeeId => (
        accountSessionStore.cancelEmployeePendingInvitations(employeeId)
      ),
      updatePermissionProfile: (employeeId, profileId) => (
        employeesStore.updateEmployeePermissionProfile(employeeId, profileId)
      )
    })
    assignmentConfirmationOpen.value = false
    assignmentEmployee.value = null
    assignmentProfileId.value = null
    showAssignmentSuccess()
  } catch (error) {
    assignmentError.value = error?.message || 'Nie udało się zmienić profilu pracownika.'
  } finally { assignmentPending.value = false }
}
</script>

<style scoped>
.permission-profiles-content { padding: 20px; }.section-label { margin: 0 0 10px; color: #64748b; font-size: 13px; font-weight: 750; text-transform: uppercase; }
.profile-create-button { display: block; width: 100%; margin: 0 0 25px; padding: 15px; border: 1px solid #bae6fd; border-radius: 14px; color: #0369a1; background: #e0f2fe; font: inherit; font-weight: 750; }
.empty-state { padding: 24px 12px; color: #64748b; text-align: center; }.profile-list, .assigned-list, .profile-option-list { display: grid; gap: 10px; }
.profile-row { display: flex; min-height: 64px; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 14px; cursor: pointer; }.profile-row-copy { display: grid; min-width: 0; gap: 4px; }.profile-row-copy strong { overflow: hidden; color: #111827; font-size: 16px; text-overflow: ellipsis; white-space: nowrap; }.profile-row-copy small { color: #92400e; line-height: 1.35; }.profile-row-actions { display: flex; align-items: center; gap: 8px; }.profile-chevron { color: #64748b; font-size: 30px; }.profile-delete-button { display: grid; width: 42px; height: 42px; place-items: center; border: 1px solid #fecaca; border-radius: 11px; color: #dc2626; background: #fef2f2; }.profile-delete-button svg { width: 19px; height: 19px; }
.selected-profile-heading { display: grid; gap: 5px; margin: 0 0 18px; padding: 15px 16px; border: 1px solid #bfdbfe; border-radius: 15px; background: #eff6ff; }.selected-profile-heading span { color: #64748b; font-size: 12px; font-weight: 750; text-transform: uppercase; }.selected-profile-heading strong { color: #1e3a8a; font-size: 18px; }
.profile-option { display: grid; min-height: 82px; grid-template-columns: 48px minmax(0, 1fr) 18px; align-items: center; gap: 12px; padding: 14px; text-align: left; }.profile-option > span:nth-child(2) { display: grid; gap: 4px; }.profile-option strong { color: #111827; font-size: 16px; }.profile-option small { color: #64748b; line-height: 1.35; }.profile-option-icon { display: grid; width: 44px; height: 44px; place-items: center; border-radius: 13px; font-size: 22px; }.profile-option-icon svg { width: 23px; height: 23px; }.people-icon { color: #1d4ed8; background: #dbeafe; }.settings-icon { color: #475569; background: #e2e8f0; }
.assigned-card { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 14px; }.assigned-card > span { display: grid; min-width: 0; gap: 4px; }.assigned-card strong { overflow: hidden; color: #111827; text-overflow: ellipsis; white-space: nowrap; }.assigned-card small { color: #64748b; }.assigned-card button { min-height: 42px; padding: 9px 12px; border: 1px solid #bfdbfe; border-radius: 11px; color: #1d4ed8; background: #eff6ff; font-weight: 750; }.assignment-restriction { grid-column: 1 / -1; color: #92400e !important; }
.profile-name-field { display: grid; gap: 8px; margin-bottom: 25px; }.profile-name-field label { color: #64748b; font-size: 13px; font-weight: 750; text-transform: uppercase; }.profile-name-field input { width: 100%; min-height: 50px; box-sizing: border-box; padding: 12px 14px; border: 1px solid #cbd5e1; border-radius: 12px; font: inherit; }.permissions-label { padding-bottom: 8px; border-bottom: 1px solid #e2e8f0; }.permission-module { margin-bottom: 24px; }.permission-module h4 { margin: 0 0 10px; color: #0284c7; font-size: 12px; text-transform: uppercase; }
.permission-row { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; padding: 14px; border: 1px solid transparent; text-align: left; }.permission-row.selected { border-color: #10b981; background: #ecfdf5; }.permission-row:disabled { opacity: .55; }.permission-row > span:first-child { display: grid; gap: 4px; color: #334155; }.permission-row small { color: #64748b; font-weight: 400; line-height: 1.35; }.permission-switch { position: relative; flex: 0 0 46px; height: 26px; border-radius: 13px; background: #e5e7eb; }.permission-switch.selected { background: #10b981; }.permission-switch span { position: absolute; top: 2px; left: 2px; width: 22px; height: 22px; border-radius: 50%; background: #fff; box-shadow: 0 2px 4px rgba(0,0,0,.2); transition: transform .2s; }.permission-switch.selected span { transform: translateX(20px); }
.permission-profile-message { margin: 0 0 16px; padding: 12px 14px; border: 1px solid #fca5a5; border-radius: 12px; color: #991b1b; background: #fef2f2; line-height: 1.45; }.app-dialog-overlay { position: fixed; inset: 0; z-index: 5900; display: grid; place-items: center; box-sizing: border-box; padding: max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); background: rgba(15,23,42,.5); }.app-dialog-card { position: relative; display: grid; width: min(430px, 100%); max-height: calc(100dvh - 32px); box-sizing: border-box; gap: 14px; overflow-y: auto; padding: 24px 20px 20px; border-radius: 20px; background: #fff; box-shadow: 0 22px 55px rgba(15,23,42,.24); }.app-dialog-card h3, .app-dialog-card p { margin: 0; }.app-dialog-card h3 { color: #111827; font-size: 21px; }.app-dialog-card p { color: #475569; line-height: 1.5; }.assignment-dialog label { color: #475569; font-size: 13px; font-weight: 750; text-transform: uppercase; }.dialog-round-close { position: absolute; top: 10px; right: 10px; display: grid; width: 42px; height: 42px; place-items: center; border: 0; border-radius: 50%; color: #fff; background: #ef4444; font-size: 27px; }.assignment-dialog h3 { padding-right: 50px; }.dialog-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }.dialog-actions button { min-height: 48px; padding: 10px 13px; border: 1px solid #bfdbfe; border-radius: 12px; color: #1d4ed8; background: #eff6ff; font: inherit; font-weight: 750; }.dialog-actions button:last-child { border: 0; color: #fff; background: #007aff; }.dialog-actions .danger { background: #dc2626; }.dependency-list { display: grid; gap: 8px; }.dependency-list button { display: flex; justify-content: space-between; gap: 10px; padding: 11px; border: 1px solid #e2e8f0; border-radius: 11px; background: #f8fafc; }button:disabled { opacity: .52; cursor: not-allowed; }
.assignment-success-overlay { z-index: 6050; background: rgba(15,23,42,.22); }.assignment-success-dialog { width: min(310px, 100%); justify-items: center; gap: 10px; padding: 22px 18px; border: 1px solid #bbf7d0; background: #f0fdf4; text-align: center; }.assignment-success-dialog p { color: #166534; font-weight: 800; }.assignment-success-icon { display: grid; width: 42px; height: 42px; place-items: center; border-radius: 50%; color: #fff; background: #22c55e; font-size: 25px; font-weight: 900; }
@media (max-width: 420px) { .permission-profiles-content { padding: 14px; }.assigned-card { grid-template-columns: 1fr; }.assigned-card button { width: 100%; } }
</style>
