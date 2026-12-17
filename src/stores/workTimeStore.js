import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  addMissingWorkTimeEntry,
  cancelWorkTimeEntry,
  correctWorkTimeEntry,
  endOwnWorkTime,
  getOwnWorkTimeState,
  listOpenWorkTimeEntries,
  listWorkTimeEmployees,
  listOwnWorkTimeHistory,
  startOwnWorkTime
} from '../services/workTime.js'
import { useAuthorizationStore } from './authorizationStore.js'
import {
  createWorkTimeRequestId,
  getWorkTimeErrorCode,
  getWorkTimeErrorMessage
} from '../utils/workTime.js'

const isAccessError = error => {
  const code = getWorkTimeErrorCode(error)
  return code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    code.includes('device-or-permission')
}

export const useWorkTimeStore = defineStore('workTime', () => {
  const authorizationStore = useAuthorizationStore()
  const openEntry = ref(null)
  const teamEmployees = ref([])
  const selectedEmployeeId = ref(null)
  const viewedEmployee = ref(null)
  const history = ref([])
  const nextCursor = ref(null)
  const historySummary = ref(null)
  const appliedHistoryRange = ref(null)
  const restaurantTimeZone = ref('Europe/Warsaw')
  const stateCalculatedAtMillis = ref(null)
  const stateReceivedAtMillis = ref(null)
  const requiresEmployeeProfile = ref(false)
  const isLoadingState = ref(false)
  const isLoadingHistory = ref(false)
  const isSaving = ref(false)
  const isLoadingEmployees = ref(false)
  const errorMessage = ref('')
  const successMessage = ref('')
  const loadedContextKey = ref('')
  const pendingStartRequestId = ref(null)
  const pendingEndRequest = ref(null)
  const pendingCorrectionRequest = ref(null)
  const openTeamEntries = ref([])
  const openTeamCalculatedAtMillis = ref(null)
  const openTeamReceivedAtMillis = ref(null)
  const openTeamLoadedContextKey = ref('')
  const openTeamStale = ref(false)
  const openTeamError = ref('')
  const isLoadingOpenTeam = ref(false)
  const pendingOpenTeamOperation = ref(null)
  const teamLoadedContextKey = ref('')
  let generation = 0
  let teamGeneration = 0
  let openTeamGeneration = 0

  const canManageTeamWorkTime = computed(() => (
    authorizationStore.isOwner ||
    authorizationStore.hasPermission('can_manage_team_work_time')
  ))
  const canCorrectWorkTime = computed(() => (
    authorizationStore.isOwner ||
    authorizationStore.hasPermission('can_correct_work_time')
  ))
  const canViewOpenTeamWorkTime = computed(() => (
    authorizationStore.isOwner ||
    authorizationStore.hasPermission('can_manage_team_work_time') ||
    authorizationStore.hasPermission('can_correct_work_time')
  ))
  const ownEmployeeId = computed(() => (
    String(authorizationStore.employeeId || '').trim() || null
  ))
  const targetEmployeeId = computed(() => (
    selectedEmployeeId.value || ownEmployeeId.value
  ))
  const selectedEmployee = computed(() => (
    teamEmployees.value.find(employee => employee.id === targetEmployeeId.value) ||
    viewedEmployee.value ||
    null
  ))
  const isManagedSelection = computed(() => Boolean(
    targetEmployeeId.value && targetEmployeeId.value !== ownEmployeeId.value
  ))
  const requiresSelection = computed(() => (
    canManageTeamWorkTime.value && !targetEmployeeId.value
  ))

  const currentContextKey = () => {
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    const employeeId = String(authorizationStore.employeeId || '').trim()
    const principal = String(authorizationStore.context?.principal || '').trim()
    const targetId = String(targetEmployeeId.value || '').trim()
    const teamPermission = canManageTeamWorkTime.value ? 'team' : 'self'
    return restaurantId
      ? `${restaurantId}:${principal}:${employeeId}:${teamPermission}:${targetId}`
      : ''
  }

  const currentTeamContextKey = () => {
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    const principal = String(authorizationStore.context?.principal || '').trim()
    const employeeId = String(authorizationStore.employeeId || '').trim()
    return restaurantId && canManageTeamWorkTime.value
      ? `${restaurantId}:${principal}:${employeeId}`
      : ''
  }

  const currentOpenTeamContextKey = () => {
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    const principal = String(authorizationStore.context?.principal || '').trim()
    const employeeId = String(authorizationStore.employeeId || '').trim()
    return restaurantId && canViewOpenTeamWorkTime.value
      ? `${restaurantId}:${principal}:${employeeId}:open-team`
      : ''
  }

  const requireContext = () => {
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    if (!restaurantId || !authorizationStore.hasPermission('can_use_work_time')) {
      throw new Error('Nie masz dostępu do Czasu pracy.')
    }
    const employeeId = targetEmployeeId.value
    if (!employeeId) throw new Error('Wybierz pracownika.')
    return { restaurantId, employeeId, contextKey: currentContextKey() }
  }

  const assertOnline = () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const error = new Error(
        'Rejestracja czasu wymaga połączenia z internetem.'
      )
      error.code = 'network-request-failed'
      throw error
    }
  }

  const clearMessages = () => {
    errorMessage.value = ''
    successMessage.value = ''
  }

  const clearSensitiveData = () => {
    generation += 1
    teamGeneration += 1
    openTeamGeneration += 1
    openEntry.value = null
    teamEmployees.value = []
    selectedEmployeeId.value = null
    viewedEmployee.value = null
    history.value = []
    nextCursor.value = null
    historySummary.value = null
    appliedHistoryRange.value = null
    stateCalculatedAtMillis.value = null
    stateReceivedAtMillis.value = null
    requiresEmployeeProfile.value = false
    isLoadingState.value = false
    isLoadingHistory.value = false
    isSaving.value = false
    isLoadingEmployees.value = false
    loadedContextKey.value = ''
    pendingStartRequestId.value = null
    pendingEndRequest.value = null
    pendingCorrectionRequest.value = null
    openTeamEntries.value = []
    openTeamCalculatedAtMillis.value = null
    openTeamReceivedAtMillis.value = null
    openTeamLoadedContextKey.value = ''
    openTeamStale.value = false
    openTeamError.value = ''
    isLoadingOpenTeam.value = false
    pendingOpenTeamOperation.value = null
    teamLoadedContextKey.value = ''
    clearMessages()
  }

  const applyState = (result, contextKey) => {
    if (currentContextKey() !== contextKey) return false
    requiresEmployeeProfile.value = result?.requiresEmployeeProfile === true
    restaurantTimeZone.value = result?.restaurantTimeZone || 'Europe/Warsaw'
    openEntry.value = result?.openEntry || null
    stateCalculatedAtMillis.value = Number.isFinite(result?.calculatedAtMillis)
      ? result.calculatedAtMillis
      : Date.now()
    stateReceivedAtMillis.value = Date.now()
    viewedEmployee.value = result?.employee || null
    loadedContextKey.value = contextKey
    return true
  }

  const clearTargetData = () => {
    generation += 1
    openEntry.value = null
    history.value = []
    nextCursor.value = null
    historySummary.value = null
    stateCalculatedAtMillis.value = null
    stateReceivedAtMillis.value = null
    viewedEmployee.value = null
    requiresEmployeeProfile.value = false
    isLoadingState.value = false
    isLoadingHistory.value = false
    isSaving.value = false
    loadedContextKey.value = ''
    pendingStartRequestId.value = null
    pendingEndRequest.value = null
    pendingCorrectionRequest.value = null
    clearMessages()
  }

  const clearTeamData = () => {
    teamGeneration += 1
    teamEmployees.value = []
    teamLoadedContextKey.value = ''
    isLoadingEmployees.value = false
    if (selectedEmployeeId.value !== ownEmployeeId.value) {
      clearTargetData()
      selectedEmployeeId.value = ownEmployeeId.value
    }
  }

  const selectEmployee = employeeId => {
    const normalized = String(employeeId || '').trim() || null
    if (selectedEmployeeId.value === normalized) return false
    clearTargetData()
    selectedEmployeeId.value = normalized
    return true
  }

  const loadTeamEmployees = async () => {
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    if (!restaurantId || !canManageTeamWorkTime.value) {
      teamEmployees.value = []
      selectedEmployeeId.value = ownEmployeeId.value
      teamLoadedContextKey.value = ''
      return []
    }
    const contextKey = currentTeamContextKey()
    if (teamLoadedContextKey.value === contextKey && teamEmployees.value.length) {
      return teamEmployees.value
    }
    const requestGeneration = ++teamGeneration
    isLoadingEmployees.value = true
    try {
      const result = await listWorkTimeEmployees(restaurantId)
      if (
        requestGeneration !== teamGeneration ||
        currentTeamContextKey() !== contextKey
      ) return []
      teamEmployees.value = Array.isArray(result?.employees)
        ? result.employees
        : []
      teamLoadedContextKey.value = contextKey
      const defaultEmployeeId = ownEmployeeId.value
      const currentStillExists = teamEmployees.value.some(
        employee => employee.id === selectedEmployeeId.value
      )
      if (!currentStillExists) selectEmployee(defaultEmployeeId)
      return teamEmployees.value
    } catch (error) {
      if (requestGeneration !== teamGeneration) return []
      if (isAccessError(error)) clearSensitiveData()
      else errorMessage.value = getWorkTimeErrorMessage(error)
      throw error
    } finally {
      if (requestGeneration === teamGeneration) isLoadingEmployees.value = false
    }
  }

  const clearOpenTeamData = () => {
    openTeamGeneration += 1
    openTeamEntries.value = []
    openTeamCalculatedAtMillis.value = null
    openTeamReceivedAtMillis.value = null
    openTeamLoadedContextKey.value = ''
    openTeamStale.value = false
    openTeamError.value = ''
    isLoadingOpenTeam.value = false
    pendingOpenTeamOperation.value = null
  }

  const loadOpenTeam = async ({ silent = false } = {}) => {
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    const contextKey = currentOpenTeamContextKey()
    if (!restaurantId || !canViewOpenTeamWorkTime.value || !contextKey) {
      clearOpenTeamData()
      return []
    }
    const requestGeneration = ++openTeamGeneration
    if (!silent || !openTeamLoadedContextKey.value) isLoadingOpenTeam.value = true
    openTeamError.value = ''
    try {
      const result = await listOpenWorkTimeEntries(restaurantId)
      if (
        requestGeneration !== openTeamGeneration ||
        currentOpenTeamContextKey() !== contextKey
      ) return []
      openTeamEntries.value = Array.isArray(result?.entries) ? result.entries : []
      restaurantTimeZone.value = result?.restaurantTimeZone || restaurantTimeZone.value
      openTeamCalculatedAtMillis.value = Number.isFinite(result?.calculatedAtMillis)
        ? result.calculatedAtMillis
        : Date.now()
      openTeamReceivedAtMillis.value = Date.now()
      openTeamLoadedContextKey.value = contextKey
      openTeamStale.value = false
      return openTeamEntries.value
    } catch (error) {
      if (requestGeneration !== openTeamGeneration) return []
      if (isAccessError(error)) clearSensitiveData()
      else {
        openTeamStale.value = true
        openTeamError.value = getWorkTimeErrorMessage(error)
      }
      throw error
    } finally {
      if (requestGeneration === openTeamGeneration) isLoadingOpenTeam.value = false
    }
  }

  const refreshState = async ({ preserveMessage = false } = {}) => {
    const { restaurantId, employeeId, contextKey } = requireContext()
    const requestGeneration = ++generation
    if (!preserveMessage) clearMessages()
    isLoadingState.value = true
    try {
      const result = await getOwnWorkTimeState(restaurantId, employeeId)
      if (requestGeneration !== generation) return null
      applyState(result, contextKey)
      return result
    } catch (error) {
      if (requestGeneration !== generation) return null
      if (isAccessError(error)) clearSensitiveData()
      throw error
    } finally {
      if (requestGeneration === generation) isLoadingState.value = false
    }
  }

  const start = async (description = null, { qrCredential = null } = {}) => {
    assertOnline()
    const { restaurantId, employeeId, contextKey } = requireContext()
    clearMessages()
    isSaving.value = true
    const pending = pendingStartRequestId.value?.employeeId === employeeId
      ? pendingStartRequestId.value
      : { requestId: createWorkTimeRequestId(), employeeId }
    pendingStartRequestId.value = pending
    try {
      const result = await startOwnWorkTime({
        restaurantId,
        requestId: pending.requestId,
        employeeId,
        description,
        qrCredential
      })
      if (currentContextKey() !== contextKey) return null
      openEntry.value = result.entry
      stateCalculatedAtMillis.value = Number(
        result.entry?.effectiveStartedAtMillis ?? result.entry?.startedAtMillis
      ) || Date.now()
      stateReceivedAtMillis.value = Date.now()
      pendingStartRequestId.value = null
      successMessage.value = 'Rozpoczęcie pracy zostało zapisane.'
      if (canViewOpenTeamWorkTime.value) {
        try { await loadOpenTeam({ silent: true }) } catch {}
      }
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else {
        try { await refreshState({ preserveMessage: true }) } catch {}
        errorMessage.value = getWorkTimeErrorMessage(error)
      }
      throw error
    } finally {
      if (currentContextKey() === contextKey) isSaving.value = false
    }
  }

  const end = async ({ qrCredential = null } = {}) => {
    assertOnline()
    const { restaurantId, employeeId, contextKey } = requireContext()
    const entryId = String(openEntry.value?.id || '').trim()
    if (!entryId) throw new Error('Nie ma otwartej obecności do zakończenia.')
    clearMessages()
    isSaving.value = true
    const pending = pendingEndRequest.value?.entryId === entryId &&
      pendingEndRequest.value?.employeeId === employeeId
      ? pendingEndRequest.value
      : { requestId: createWorkTimeRequestId(), entryId, employeeId }
    pendingEndRequest.value = pending
    try {
      const result = await endOwnWorkTime({
        restaurantId,
        expectedRevision: openEntry.value?.revision ?? null,
        qrCredential,
        ...pending
      })
      if (currentContextKey() !== contextKey) return null
      openEntry.value = null
      pendingEndRequest.value = null
      successMessage.value = 'Zakończenie pracy zostało zapisane.'
      if (canViewOpenTeamWorkTime.value) {
        try { await loadOpenTeam({ silent: true }) } catch {}
      }
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else {
        try { await refreshState({ preserveMessage: true }) } catch {}
        errorMessage.value = getWorkTimeErrorMessage(error)
      }
      throw error
    } finally {
      if (currentContextKey() === contextKey) isSaving.value = false
    }
  }

  const loadHistory = async ({ append = false, range = null } = {}) => {
    const { restaurantId, employeeId, contextKey } = requireContext()
    const requestGeneration = generation
    if (!append) {
      history.value = []
      nextCursor.value = null
      historySummary.value = null
      if (range) appliedHistoryRange.value = { ...range }
    }
    const activeRange = range || appliedHistoryRange.value
    if (
      !Number.isFinite(activeRange?.rangeStartMillis) ||
      !Number.isFinite(activeRange?.rangeEndMillis)
    ) throw new Error('Wybierz prawidłowy zakres historii.')
    isLoadingHistory.value = true
    errorMessage.value = ''
    try {
      const result = await listOwnWorkTimeHistory({
        restaurantId,
        employeeId,
        cursor: append ? nextCursor.value : null,
        rangeStartMillis: activeRange.rangeStartMillis,
        rangeEndMillis: activeRange.rangeEndMillis,
        includeCancelled: true
      })
      if (requestGeneration !== generation || currentContextKey() !== contextKey) {
        return null
      }
      requiresEmployeeProfile.value = result?.requiresEmployeeProfile === true
      restaurantTimeZone.value = result?.restaurantTimeZone || 'Europe/Warsaw'
      viewedEmployee.value = result?.employee || null
      const page = Array.isArray(result?.entries) ? result.entries : []
      history.value = append ? [...history.value, ...page] : page
      nextCursor.value = result?.nextCursor || null
      historySummary.value = result?.summary || null
      loadedContextKey.value = contextKey
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else errorMessage.value = getWorkTimeErrorMessage(error)
      throw error
    } finally {
      if (requestGeneration === generation) isLoadingHistory.value = false
    }
  }

  const saveCorrection = async ({
    entryId,
    expectedRevision,
    startedAtMillis,
    endedAtMillis,
    reason,
    description
  }) => {
    assertOnline()
    if (!canCorrectWorkTime.value) {
      throw new Error('Nie masz uprawnienia do korygowania czasu pracy.')
    }
    const { restaurantId, employeeId, contextKey } = requireContext()
    const samePending = pendingCorrectionRequest.value?.action === 'correct' &&
      pendingCorrectionRequest.value?.entryId === entryId
    const requestId = samePending
      ? pendingCorrectionRequest.value.requestId
      : createWorkTimeRequestId()
    pendingCorrectionRequest.value = { action: 'correct', entryId, requestId }
    clearMessages()
    isSaving.value = true
    try {
      const result = await correctWorkTimeEntry({
        restaurantId,
        employeeId,
        entryId,
        expectedRevision,
        startedAtMillis,
        endedAtMillis,
        reason,
        description,
        requestId
      })
      if (currentContextKey() !== contextKey) return null
      pendingCorrectionRequest.value = null
      const refreshes = [refreshState({ preserveMessage: true })]
      if (appliedHistoryRange.value) {
        refreshes.push(loadHistory({ range: appliedHistoryRange.value }))
      }
      await Promise.all(refreshes)
      successMessage.value = 'Korekta czasu pracy została zapisana.'
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else errorMessage.value = getWorkTimeErrorMessage(error)
      throw error
    } finally {
      if (currentContextKey() === contextKey) isSaving.value = false
    }
  }

  const addMissingEntry = async ({ startedAtMillis, endedAtMillis, description }) => {
    assertOnline()
    if (!canCorrectWorkTime.value) {
      throw new Error('Nie masz uprawnienia do korygowania czasu pracy.')
    }
    const { restaurantId, employeeId, contextKey } = requireContext()
    const requestId = pendingCorrectionRequest.value?.action === 'add-missing'
      ? pendingCorrectionRequest.value.requestId
      : createWorkTimeRequestId()
    pendingCorrectionRequest.value = { action: 'add-missing', requestId }
    clearMessages()
    isSaving.value = true
    try {
      const result = await addMissingWorkTimeEntry({
        restaurantId,
        employeeId,
        startedAtMillis,
        endedAtMillis,
        description,
        requestId
      })
      if (currentContextKey() !== contextKey) return null
      pendingCorrectionRequest.value = null
      await loadHistory({ range: appliedHistoryRange.value })
      successMessage.value = 'Pominięta obecność została dodana.'
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else errorMessage.value = getWorkTimeErrorMessage(error)
      throw error
    } finally {
      if (currentContextKey() === contextKey) isSaving.value = false
    }
  }

  const cancelEntry = async ({ entryId, expectedRevision, reason }) => {
    assertOnline()
    if (!canCorrectWorkTime.value) {
      throw new Error('Nie masz uprawnienia do anulowania wpisu czasu pracy.')
    }
    const { restaurantId, employeeId, contextKey } = requireContext()
    const samePending = pendingCorrectionRequest.value?.action === 'cancel' &&
      pendingCorrectionRequest.value?.entryId === entryId
    const requestId = samePending
      ? pendingCorrectionRequest.value.requestId
      : createWorkTimeRequestId()
    pendingCorrectionRequest.value = { action: 'cancel', entryId, requestId }
    clearMessages()
    isSaving.value = true
    try {
      const result = await cancelWorkTimeEntry({
        restaurantId,
        employeeId,
        entryId,
        expectedRevision,
        reason,
        requestId
      })
      if (currentContextKey() !== contextKey) return null
      pendingCorrectionRequest.value = null
      const refreshes = [refreshState({ preserveMessage: true })]
      if (appliedHistoryRange.value) {
        refreshes.push(loadHistory({ range: appliedHistoryRange.value }))
      }
      await Promise.all(refreshes)
      successMessage.value = 'Wpis czasu pracy został anulowany.'
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else errorMessage.value = getWorkTimeErrorMessage(error)
      throw error
    } finally {
      if (currentContextKey() === contextKey) isSaving.value = false
    }
  }

  const endOpenTeamEntry = async ({ employeeId, entryId, expectedRevision }) => {
    assertOnline()
    if (!canViewOpenTeamWorkTime.value) {
      throw new Error('Nie masz uprawnienia do obecności zespołu.')
    }
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    const contextKey = currentOpenTeamContextKey()
    if (!restaurantId || !contextKey) throw new Error('Brakuje restauracji.')
    const samePending = pendingOpenTeamOperation.value?.action === 'end' &&
      pendingOpenTeamOperation.value?.entryId === entryId
    const requestId = samePending
      ? pendingOpenTeamOperation.value.requestId
      : createWorkTimeRequestId()
    pendingOpenTeamOperation.value = { action: 'end', entryId, requestId }
    isSaving.value = true
    openTeamError.value = ''
    try {
      const result = await endOwnWorkTime({
        restaurantId,
        employeeId,
        entryId,
        expectedRevision,
        requestId
      })
      if (currentOpenTeamContextKey() !== contextKey) return null
      pendingOpenTeamOperation.value = null
      await loadOpenTeam({ silent: true })
      if (targetEmployeeId.value === employeeId) {
        try { await refreshState({ preserveMessage: true }) } catch {}
        if (appliedHistoryRange.value) {
          try { await loadHistory({ range: appliedHistoryRange.value }) } catch {}
        }
      }
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else {
        openTeamError.value = getWorkTimeErrorMessage(error)
        try { await loadOpenTeam({ silent: true }) } catch {}
      }
      throw error
    } finally {
      if (currentOpenTeamContextKey() === contextKey) isSaving.value = false
    }
  }

  const correctAndEndOpenTeamEntry = async ({
    employeeId,
    entryId,
    expectedRevision,
    startedAtMillis,
    endedAtMillis,
    description,
    reason
  }) => {
    assertOnline()
    if (!canCorrectWorkTime.value) {
      throw new Error('Nie masz uprawnienia do korygowania czasu pracy.')
    }
    const restaurantId = String(authorizationStore.restaurantId || '').trim()
    const contextKey = currentOpenTeamContextKey()
    if (!restaurantId || !contextKey) throw new Error('Brakuje restauracji.')
    const samePending = pendingOpenTeamOperation.value?.action === 'correct-end' &&
      pendingOpenTeamOperation.value?.entryId === entryId
    const requestId = samePending
      ? pendingOpenTeamOperation.value.requestId
      : createWorkTimeRequestId()
    pendingOpenTeamOperation.value = {
      action: 'correct-end', entryId, requestId
    }
    isSaving.value = true
    openTeamError.value = ''
    try {
      const result = await correctWorkTimeEntry({
        restaurantId,
        employeeId,
        entryId,
        expectedRevision,
        startedAtMillis,
        endedAtMillis,
        description,
        reason,
        requestId
      })
      if (currentOpenTeamContextKey() !== contextKey) return null
      pendingOpenTeamOperation.value = null
      await loadOpenTeam({ silent: true })
      if (targetEmployeeId.value === employeeId) {
        try { await refreshState({ preserveMessage: true }) } catch {}
        if (appliedHistoryRange.value) {
          try { await loadHistory({ range: appliedHistoryRange.value }) } catch {}
        }
      }
      return result
    } catch (error) {
      if (isAccessError(error)) clearSensitiveData()
      else {
        openTeamError.value = getWorkTimeErrorMessage(error)
        try { await loadOpenTeam({ silent: true }) } catch {}
      }
      throw error
    } finally {
      if (currentOpenTeamContextKey() === contextKey) isSaving.value = false
    }
  }

  return {
    openEntry,
    teamEmployees,
    selectedEmployeeId,
    selectedEmployee,
    canManageTeamWorkTime,
    canCorrectWorkTime,
    canViewOpenTeamWorkTime,
    isManagedSelection,
    requiresSelection,
    history,
    nextCursor,
    historySummary,
    appliedHistoryRange,
    restaurantTimeZone,
    stateCalculatedAtMillis,
    stateReceivedAtMillis,
    requiresEmployeeProfile,
    isLoadingState,
    isLoadingHistory,
    isSaving,
    isLoadingEmployees,
    errorMessage,
    successMessage,
    openTeamEntries,
    openTeamCalculatedAtMillis,
    openTeamReceivedAtMillis,
    openTeamLoadedContextKey,
    openTeamStale,
    openTeamError,
    isLoadingOpenTeam,
    loadedContextKey,
    refreshState,
    start,
    end,
    loadHistory,
    saveCorrection,
    addMissingEntry,
    cancelEntry,
    loadTeamEmployees,
    selectEmployee,
    clearTeamData,
    loadOpenTeam,
    clearOpenTeamData,
    endOpenTeamEntry,
    correctAndEndOpenTeamEntry,
    clearMessages,
    clearSensitiveData
  }
})
