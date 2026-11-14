<template>
  <section class="backup-manager" aria-labelledby="backup-title">
    <button
      type="button"
      class="item-card backup-manager-toggle"
      :class="{ 'item-card-active': expanded }"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <span class="backup-manager-toggle-label">
        <span aria-hidden="true">💾</span>
        <span id="backup-title">Kopia danych aplikacji</span>
      </span>
      <span class="backup-manager-toggle-chevron" aria-hidden="true">
        {{ expanded ? '▲' : '▼' }}
      </span>
    </button>

    <div v-if="expanded" class="backup-manager-panel">
      <p class="backup-manager-intro">
        Kopia obejmuje dane Zamawiarki, rejestr zamówień oraz dane Grafiku:
        pracowników, profile uprawnień i ich przypisania, ustawienia, dyspozycje,
        grafiki robocze i opublikowane. Nie obejmuje koszyka, Rentowności menu,
        kont logowania, PIN-ów, urządzeń, sesji, zaproszeń ani powiadomień.
      </p>

      <div class="backup-manager-actions">
        <button
          type="button"
          class="backup-action backup-action-primary"
          :disabled="busy"
          @click="beginExport"
        >
          {{ operationStage === 'export' ? 'Tworzenie kopii…' : 'Utwórz kopię' }}
        </button>
        <button
          type="button"
          class="backup-action"
          :disabled="busy"
          @click="fileInput?.click()"
        >
          {{ operationStage === 'preview' ? 'Sprawdzanie pliku…' : 'Wybierz plik do przywrócenia' }}
        </button>
        <div
          v-if="!trackedOperationId"
          class="backup-recovery-inspection"
        >
          <button
            type="button"
            class="backup-action"
            :disabled="busy"
            aria-describedby="backup-recovery-inspection-hint"
            @click="beginRecoveryInspection"
          >
            {{ operationStage === 'inspect-recovery'
              ? 'Sprawdzanie przerwanego przywracania…'
              : 'Sprawdź przerwane przywracanie' }}
          </button>
          <small id="backup-recovery-inspection-hint">
            Sprawdź, czy poprzednie przywracanie zostało przerwane i wymaga odzyskania danych.
          </small>
        </div>
        <input
          ref="fileInput"
          class="backup-file-input"
          type="file"
          accept="application/json,.json"
          @change="handleFile"
        >
      </div>

      <p v-if="statusMessage" class="backup-status" :class="statusClass" role="status">
        {{ statusMessage }}
      </p>

      <div v-if="preview" class="backup-preview">
        <h3>Podsumowanie przywracania</h3>
        <p class="backup-record-count">
          Kopia zawiera {{ formatBackupRecordCount(validation.totalRecords) }}.
        </p>
        <p class="backup-change-summary">
          Dodawane: {{ restoreChangeTotals.added }},
          zmieniane: {{ restoreChangeTotals.changed }},
          usuwane: {{ restoreChangeTotals.deleted }}.
        </p>

        <details class="backup-change-details" @toggle="handleChangeDetailsToggle">
          <summary>
            {{ changeDetailsExpanded ? 'Ukryj szczegóły zmian' : 'Pokaż szczegóły zmian' }}
          </summary>
          <ul class="backup-module-list">
            <li v-for="module in preview.modules" :key="module.moduleKey">
              <div>
                <strong>{{ module.label }}</strong>
                <span v-if="module.restorePolicy === 'manual'" class="backup-manual-badge">
                  tylko informacyjnie
                </span>
              </div>
              <p v-if="module.restorePolicy === 'manual'">{{ module.note }}</p>
              <p v-else>
                Dodane: {{ module.added.length }}, zmienione: {{ module.changed.length }},
                usunięte: {{ module.deleted.length }}, bez zmian: {{ module.unchanged.length }}.
              </p>
              <div
                v-if="module.restorePolicy === 'automatic' && (module.added.length || module.changed.length || module.deleted.length)"
                class="backup-module-details"
              >
                <p v-if="module.added.length">
                  <strong>Dodane:</strong>
                  {{ formatRecordIdentifiers(module.moduleKey, module.added) }}
                </p>
                <p v-if="module.changed.length">
                  <strong>Zmienione:</strong>
                  {{ formatRecordIdentifiers(module.moduleKey, module.changed) }}
                </p>
                <p v-if="module.deleted.length" class="backup-deleted-records">
                  <strong>Usunięte:</strong>
                  {{ formatRecordIdentifiers(module.moduleKey, module.deleted) }}
                </p>
              </div>
            </li>
          </ul>
        </details>

        <div v-if="preview.untouched.length" class="backup-untouched">
          <strong>Pozostaną bez zmian:</strong>
          {{ preview.untouched.map(item => item.label).join(', ') }}.
        </div>

        <div v-if="preview.conflicts.length" class="backup-conflicts" role="alert">
          <strong>Nie można rozpocząć przywracania:</strong>
          <ul>
            <li v-for="conflict in preview.conflicts" :key="conflict">{{ conflict }}</li>
          </ul>
        </div>

        <label v-if="preview.hasDeletions" class="backup-deletion-confirmation">
          <input v-model="deletionsConfirmed" type="checkbox">
          <span>
            Rozumiem, że rekordy wskazane jako usuwane znikną z przywracanych modułów.
            Koszyk i Rentowność menu pozostaną nietknięte.
          </span>
        </label>

        <label
          v-if="preview.requiresEmployeeAccessReset"
          class="backup-deletion-confirmation backup-access-reset-confirmation"
        >
          <input v-model="employeeAccessResetConfirmed" type="checkbox">
          <span>
            Kopia przywraca dane pracowników, profile uprawnień i ich przypisania.
            Dostęp pracowników zostaje unieważniony. Po sprawdzeniu ich uprawnień
            wyślij nowe zaproszenia. Dostęp właściciela pozostanie zachowany.
          </span>
        </label>

        <p class="backup-safety-note">
          Przywrócenie odtworzy pokazane dane Zamawiarki i Grafiku, w tym profile
          uprawnień i przypisania pracowników. Nie odtworzy koszyka, Rentowności
          menu, kont logowania, PIN-ów, urządzeń, sesji, zaproszeń ani powiadomień.
          Konta Firebase Authentication i hasła pozostaną bez zmian. Jeżeli plik
          zawiera pracowników, ich dotychczasowe członkostwa, urządzenia, sesje,
          zaproszenia i możliwość otrzymywania push zostaną unieważnione.
          Po sprawdzeniu odtworzonych uprawnień wyślij pracownikom nowe zaproszenia.
        </p>

        <p class="backup-safety-note">
          Przed przywróceniem pobierzemy kopię obecnych danych, aby można było do nich wrócić.
        </p>

        <div class="backup-inline-actions">
          <button type="button" class="backup-action" :disabled="busy" @click="clearPreview">
            Wybierz inny plik
          </button>
          <button
            type="button"
            class="backup-action backup-action-danger"
            :disabled="busy || !preview.canRestore || (preview.hasDeletions && !deletionsConfirmed) || (preview.requiresEmployeeAccessReset && !employeeAccessResetConfirmed)"
            @click="beginRestore"
          >
            {{ operationStage === 'restore' ? 'Przywracanie danych…' : 'Przywróć pokazane zmiany' }}
          </button>
        </div>
      </div>

      <div
        v-if="trackedOperationId && !recoveryRequired && !operationStage"
        class="backup-operation-check"
        role="status"
      >
        <strong>Sprawdź wynik poprzedniego przywracania.</strong>
        <p>
          Operacja mogła zakończyć się po zamknięciu lub przeładowaniu aplikacji.
          Sprawdzenie statusu nie uruchamia odzyskiwania.
        </p>
        <button type="button" class="backup-action" :disabled="busy" @click="beginRecoveryInspection">
          Sprawdź stan operacji
        </button>
      </div>

      <div v-if="trackedOperationId && recoveryRequired" class="backup-recovery" role="alert">
        <strong>Operacja {{ trackedOperationId }} wymaga odzyskania.</strong>
        <p>
          {{ recoveryMessage || 'Nie zamykaj tej informacji, dopóki stan sprzed operacji nie zostanie przywrócony i sprawdzony.' }}
        </p>
        <button type="button" class="backup-action backup-action-danger" :disabled="busy" @click="beginRecovery">
          {{ operationStage === 'recover' ? 'Odzyskiwanie danych…' : 'Odzyskaj stan sprzed operacji' }}
        </button>
      </div>
    </div>

    <OwnerReauthenticationDialog
      v-if="pendingAction"
      :description="reauthenticationDescription"
      :error="reauthenticationError"
      :busy="reauthenticationBusy"
      @confirm="confirmReauthentication"
      @cancel="cancelReauthentication"
    />

    <BackupOperationResultDialog
      v-if="restoreResult"
      :result="restoreResult"
      @close="closeRestoreResult"
      @action="handleRestoreResultAction"
    />

    <BackupOperationProgressOverlay
      v-if="operationStage"
      :message="operationStageMessage"
    />
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import BackupOperationResultDialog from './common/BackupOperationResultDialog.vue'
import BackupOperationProgressOverlay from './common/BackupOperationProgressOverlay.vue'
import OwnerReauthenticationDialog from './common/OwnerReauthenticationDialog.vue'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import {
  classifyBackupOperation,
  isBackupAuthorizationFresh
} from '../utils/backupOperationState.js'
import {
  formatBackupRecordCount,
  getBackupChangeTotals
} from '../utils/backupPresentation.js'
import {
  createRestaurantBackup,
  downloadBackupFile,
  getBackupErrorDetails,
  getBackupErrorMessage,
  getActiveRestaurantBackupOperation,
  getRestaurantBackupOperation,
  isBackupReauthenticationRequired,
  previewRestaurantBackup,
  readBackupFile,
  reauthenticateBackupOwner,
  recoverRestaurantBackup,
  restoreRestaurantBackup
} from '../services/restaurantBackup.js'

const authorizationStore = useAuthorizationStore()
const expanded = ref(false)
const fileInput = ref(null)
const selectedBackup = ref(null)
const selectedFileName = ref('')
const pendingAction = ref('')
const reauthenticationBusy = ref(false)
const reauthenticationError = ref('')
const operationStage = ref('')
const preview = ref(null)
const validation = ref({ formatVersion: null, totalRecords: 0 })
const operationId = ref('')
const deletionsConfirmed = ref(false)
const employeeAccessResetConfirmed = ref(false)
const statusMessage = ref('')
const statusType = ref('info')
const trackedOperationId = ref('')
const recoveryRequired = ref(false)
const recoveryMessage = ref('')
const restoreResult = ref(null)
const restoreAuthorizationExpiresAt = ref(0)
const changeDetailsExpanded = ref(false)

const statusClass = computed(() => `backup-status-${statusType.value}`)
const busy = computed(() => Boolean(
  pendingAction.value || reauthenticationBusy.value || operationStage.value
))
const reauthenticationDescription = computed(() => ({
  export: 'Potwierdź hasłem utworzenie i pobranie kopii danych.',
  preview: 'Potwierdź hasłem sprawdzenie wybranego pliku przed pokazaniem zmian.',
  restore: 'Potwierdź hasłem przywrócenie zmian zaakceptowanych w podsumowaniu.',
  'inspect-recovery': 'Potwierdź hasłem sprawdzenie stanu poprzedniego przywracania.',
  recover: 'Potwierdź hasłem odzyskanie danych sprzed przerwanej operacji.'
}[pendingAction.value] || 'Potwierdź hasłem wybraną operację kopii zapasowej.'))
const operationStageMessage = computed(() => getOperationStageMessage(operationStage.value))
const restoreChangeTotals = computed(() => getBackupChangeTotals(preview.value?.modules))

const SETTINGS_FIELD_LABELS = Object.freeze({
  suppliers: 'hurtownie',
  warehouses: 'magazyny',
  units: 'jednostki miary',
  categories: 'kategorie',
  orderTimings: 'kiedy zamawiane',
  whoOrders: 'kto zamawia'
})

const formatRecordIdentifiers = (moduleKey, identifiers) => (
  (Array.isArray(identifiers) ? identifiers : [])
    .map(identifier => (
      moduleKey === 'zamawiarkaSettings'
        ? SETTINGS_FIELD_LABELS[identifier] || identifier
        : identifier
    ))
    .join(', ')
)

const handleChangeDetailsToggle = event => {
  changeDetailsExpanded.value = event.currentTarget?.open === true
}

const operationStorageKey = restaurantId => (
  `gastromanager:backup-recovery:${restaurantId}`
)
const resultStorageKey = restaurantId => (
  `gastromanager:backup-result:${restaurantId}`
)

const setStatus = (message, type = 'info') => {
  statusMessage.value = message
  statusType.value = type
}

const getRestaurantId = () => authorizationStore.requireRestaurantId()

const openReauthentication = action => {
  if (busy.value) return
  authorizationStore.requireOwner()
  pendingAction.value = action
  reauthenticationError.value = ''
  setStatus('')
}

const beginExport = () => openReauthentication('export')

const beginRestore = () => {
  if (busy.value) return
  if (isBackupAuthorizationFresh(restoreAuthorizationExpiresAt.value)) {
    executeAuthenticatedAction('restore')
    return
  }
  openReauthentication('restore')
}

const beginRecovery = () => {
  openReauthentication('recover')
}

const beginRecoveryInspection = () => {
  openReauthentication('inspect-recovery')
}

const cancelReauthentication = () => {
  if (reauthenticationBusy.value) return
  const cancelledAction = pendingAction.value
  pendingAction.value = ''
  reauthenticationError.value = ''
  if (cancelledAction === 'preview') clearPreview()
}

const getOperationStageMessage = action => ({
  export: 'Tworzenie kopii…',
  preview: 'Sprawdzanie pliku…',
  restore: 'Przywracanie danych…',
  recover: 'Odzyskiwanie danych…',
  'inspect-recovery': 'Sprawdzanie przerwanego przywracania…'
}[action] || 'Wykonywanie operacji…')

const executeAuthenticatedAction = async action => {
  if (operationStage.value) return
  operationStage.value = action
  setStatus(getOperationStageMessage(action))
  let requiresReauthentication = false
  try {
    if (action === 'export') await exportBackup()
    else if (action === 'preview') await preparePreview()
    else if (action === 'restore') await applyRestore()
    else if (action === 'recover') await recoverOperation()
    else if (action === 'inspect-recovery') await inspectRecovery()
  } catch (error) {
    if (isBackupReauthenticationRequired(error)) {
      if (action === 'restore') restoreAuthorizationExpiresAt.value = 0
      requiresReauthentication = true
    } else {
      setStatus(getBackupErrorMessage(error), 'error')
    }
  } finally {
    operationStage.value = ''
  }
  if (requiresReauthentication) openReauthentication(action)
}

const confirmReauthentication = async password => {
  if (!pendingAction.value || reauthenticationBusy.value || operationStage.value) return
  const action = pendingAction.value
  reauthenticationBusy.value = true
  reauthenticationError.value = ''
  try {
    const authentication = await reauthenticateBackupOwner(password)
    if (['preview', 'restore'].includes(action)) {
      restoreAuthorizationExpiresAt.value = authentication.expiresAt
    }
    pendingAction.value = ''
  } catch (error) {
    reauthenticationError.value = getBackupErrorMessage(error)
    return
  } finally {
    reauthenticationBusy.value = false
  }
  await executeAuthenticatedAction(action)
}

const exportBackup = async () => {
  setStatus('Tworzenie kopii…')
  const backup = await createRestaurantBackup(getRestaurantId())
  downloadBackupFile(backup)
  setStatus('Kopia została przygotowana i pobrana.', 'success')
}

const handleFile = async event => {
  const file = event.target.files?.[0]
  clearPreview({ keepInput: true })
  if (!file) return
  try {
    selectedBackup.value = await readBackupFile(file)
    selectedFileName.value = file.name
    openReauthentication('preview')
  } catch (error) {
    setStatus(getBackupErrorMessage(error), 'error')
  }
}

const preparePreview = async () => {
  setStatus('Sprawdzanie pliku…')
  const result = await previewRestaurantBackup({
    restaurantId: getRestaurantId(),
    backup: selectedBackup.value
  })
  preview.value = result.preview
  changeDetailsExpanded.value = false
  validation.value = result.validation
  operationId.value = result.operationId
  deletionsConfirmed.value = false
  employeeAccessResetConfirmed.value = false
  setStatus(
    result.preview.canRestore
      ? 'Plik został sprawdzony. Przejrzyj zmiany przed przywróceniem.'
      : 'Plik wymaga poprawy przed przywróceniem.',
    result.preview.canRestore ? 'success' : 'error'
  )
}

const persistRestoreResult = result => {
  restoreResult.value = result
  try {
    window.localStorage.setItem(
      resultStorageKey(getRestaurantId()),
      JSON.stringify(result)
    )
    return true
  } catch {
    return false
  }
}

const closeRestoreResult = () => {
  restoreResult.value = null
  try {
    window.localStorage.removeItem(resultStorageKey(getRestaurantId()))
  } catch {
    // Brak pamięci lokalnej nie powinien blokować zamknięcia komunikatu.
  }
}

const reloadAfterStoredResult = stored => {
  if (!stored) return
  setTimeout(() => window.location.reload(), 250)
}

const restoredAccessMessage = accessResetStarted => (
  accessResetStarted
    ? ' Dotychczasowy dostęp pracowników został unieważniony. Pracownicy potrzebują nowych zaproszeń i ponownej aktywacji urządzeń.'
    : ''
)

const showRestoreSuccess = (
  message = 'Przywracanie danych zakończyło się poprawnie.',
  { accessResetStarted = false } = {}
) => {
  const visibleMessage = `${message}${restoredAccessMessage(accessResetStarted)}`
  const stored = persistRestoreResult({
    type: 'success',
    title: 'Dane zostały przywrócone',
    message: visibleMessage
  })
  setStatus('Przywracanie danych zakończyło się poprawnie.', 'success')
  reloadAfterStoredResult(stored)
}

const showRestoreProblem = ({
  title = 'Przywracanie wymaga sprawdzenia',
  message,
  action = '',
  actionLabel = '',
  type = 'warning'
}) => {
  persistRestoreResult({ type, title, message, action, actionLabel })
  setStatus(message, type === 'error' ? 'error' : 'info')
}

const resolveRestoreAfterError = async ({ error, restaurantId, operationId: failedOperationId }) => {
  const details = getBackupErrorDetails(error)
  if (details?.rolledBack === true) {
    clearTrackedOperation()
    showRestoreProblem({
      type: 'error',
      title: 'Nie przywrócono danych',
      message: details?.employeeAccessResetStarted === true
        ? 'Operacja nie została zakończona. Przywrócono dane sprzed jej rozpoczęcia, ale dostęp pracowników pozostał unieważniony. Pracownicy potrzebują nowych zaproszeń i ponownej aktywacji urządzeń.'
        : 'Operacja nie została zakończona. Przywrócono stan sprzed jej rozpoczęcia.'
    })
    return
  }

  try {
    const current = await getRestaurantBackupOperation({
      restaurantId,
      operationId: failedOperationId
    })
    const statusKind = classifyBackupOperation(current)
    if (statusKind === 'completed') {
      clearTrackedOperation()
      showRestoreSuccess(undefined, {
        accessResetStarted: current.employeeAccessResetStarted === true
      })
      return
    }
    if (statusKind === 'rolled-back') {
      clearTrackedOperation()
      showRestoreProblem({
        type: 'error',
        title: 'Nie przywrócono danych',
        message: current.employeeAccessResetStarted === true
          ? 'Operacja nie została zakończona. Stan danych sprzed operacji został odzyskany, ale dostęp pracowników pozostał unieważniony. Pracownicy potrzebują nowych zaproszeń i ponownej aktywacji urządzeń.'
          : 'Operacja nie została zakończona. Stan sprzed jej rozpoczęcia został odzyskany.'
      })
      return
    }
    if (statusKind === 'not-started') {
      clearTrackedOperation()
      showRestoreProblem({
        type: 'error',
        title: 'Przywracanie nie zostało rozpoczęte',
        message: getBackupErrorMessage(error)
      })
      return
    }
    if (statusKind === 'recovery-required') {
      markRecoveryRequired(
        'Poprzednia próba odzyskania nie została dokończona. Blokada zapisów pozostała aktywna.'
      )
      showRestoreProblem({
        title: 'Dane wymagają odzyskania',
        message: 'Nie udało się potwierdzić bezpiecznego cofnięcia operacji. Odzyskaj dane przed dalszą pracą.',
        action: 'recover',
        actionLabel: 'Odzyskaj dane'
      })
      return
    }
  } catch {
    // Brak połączenia nie przesądza o wyniku operacji.
  }

  showRestoreProblem({
    title: 'Sprawdź stan przywracania',
    message: 'Połączenie zostało przerwane i nie można jeszcze potwierdzić wyniku. Operacja może nadal trwać. Zamknięcie tego komunikatu jej nie anuluje.',
    action: 'inspect-recovery',
    actionLabel: 'Sprawdź stan operacji'
  })
}

const applyRestore = async () => {
  const restaurantId = getRestaurantId()
  setStatus('Tworzenie kopii bezpieczeństwa…')
  try {
    const safetyBackup = await createRestaurantBackup(restaurantId)
    downloadBackupFile(safetyBackup, {
      prefix: 'GastroManager_przed_przywracaniem'
    })
  } catch (error) {
    if (isBackupReauthenticationRequired(error)) throw error
    showRestoreProblem({
      type: 'error',
      title: 'Przywracanie nie zostało rozpoczęte',
      message: `Nie udało się utworzyć kopii bezpieczeństwa. ${getBackupErrorMessage(error)}`
    })
    return
  }

  setStatus('Przywracanie danych…')
  const currentOperationId = operationId.value
  rememberTrackedOperation(currentOperationId)
  try {
    const result = await restoreRestaurantBackup({
      restaurantId,
      backup: selectedBackup.value,
      operationId: currentOperationId,
      confirmDeletions: deletionsConfirmed.value,
      confirmEmployeeAccessReset: employeeAccessResetConfirmed.value
    })
    if (result.status !== 'completed') {
      await resolveRestoreAfterError({
        error: new Error('Nie potwierdzono zakończenia przywracania.'),
        restaurantId,
        operationId: currentOperationId
      })
      return
    }
    clearTrackedOperation()
    showRestoreSuccess(undefined, {
      accessResetStarted: result.employeeAccessResetStarted === true
    })
  } catch (error) {
    if (isBackupReauthenticationRequired(error)) {
      clearTrackedOperation()
      throw error
    }
    await resolveRestoreAfterError({
      error,
      restaurantId,
      operationId: currentOperationId
    })
  }
}

const recoverOperation = async () => {
  if (!trackedOperationId.value) return
  const operationIdToRecover = trackedOperationId.value
  try {
    const current = await getRestaurantBackupOperation({
      restaurantId: getRestaurantId(),
      operationId: operationIdToRecover
    })
    const statusKind = classifyBackupOperation(current)
    if (statusKind === 'completed') {
      clearTrackedOperation()
      showRestoreSuccess(
        'Przywracanie danych zostało już zakończone poprawnie.',
        { accessResetStarted: current.employeeAccessResetStarted === true }
      )
      return
    }
    if (statusKind === 'rolled-back') {
      clearTrackedOperation()
      const stored = persistRestoreResult({
        type: 'success',
        title: 'Dane zostały odzyskane',
        message: current.employeeAccessResetStarted === true
          ? 'Stan danych sprzed przerwanej operacji został przywrócony i sprawdzony. Dostęp pracowników pozostał unieważniony; potrzebne są nowe zaproszenia i ponowna aktywacja urządzeń.'
          : 'Stan sprzed przerwanej operacji został przywrócony i sprawdzony.'
      })
      reloadAfterStoredResult(stored)
      return
    }
    if (statusKind === 'not-started') {
      clearTrackedOperation()
      showRestoreProblem({
        title: 'Przywracanie nie rozpoczęło zapisu',
        message: 'Nie ma danych wymagających odzyskania.',
        type: 'warning'
      })
      return
    }
    if (statusKind !== 'recovery-required') {
      recoveryRequired.value = false
      recoveryMessage.value = ''
      showRestoreProblem({
        title: 'Przywracanie nadal jest sprawdzane',
        message: 'Backend nie potwierdził jeszcze końcowego wyniku. Operacja może nadal przygotowywać, zapisywać lub weryfikować dane. Sprawdź stan ponownie za chwilę.',
        action: 'inspect-recovery',
        actionLabel: 'Sprawdź ponownie'
      })
      return
    }

    const result = await recoverRestaurantBackup({
      restaurantId: getRestaurantId(),
      operationId: operationIdToRecover
    })
    if (result.status !== 'rolled_back') {
      showRestoreProblem({
        title: 'Odzyskiwanie wymaga sprawdzenia',
        message: 'Nie potwierdzono jeszcze zakończenia odzyskiwania. Ponów sprawdzenie stanu operacji.',
        action: 'inspect-recovery',
        actionLabel: 'Sprawdź stan operacji'
      })
      return
    }
    clearTrackedOperation()
    const stored = persistRestoreResult({
      type: 'success',
      title: 'Dane zostały odzyskane',
      message: result.employeeAccessResetStarted === true
        ? 'Przywrócono i sprawdzono dane sprzed przerwanej operacji. Dostęp pracowników pozostał unieważniony; potrzebne są nowe zaproszenia i ponowna aktywacja urządzeń.'
        : 'Przywrócono i sprawdzono stan sprzed przerwanej operacji.'
    })
    reloadAfterStoredResult(stored)
  } catch (error) {
    markRecoveryRequired(
      'Odzyskiwanie nie zostało dokończone. Blokada zapisów pozostała aktywna. Możesz bezpiecznie ponowić tę operację.'
    )
    showRestoreProblem({
      type: 'error',
      title: 'Nie zakończono odzyskiwania',
      message: `${getBackupErrorMessage(error)} Blokada zapisów pozostaje aktywna do czasu skutecznego odzyskania danych.`,
      action: 'recover',
      actionLabel: 'Ponów odzyskiwanie'
    })
  }
}

const inspectRecovery = async () => {
  if (trackedOperationId.value) {
    const current = await getRestaurantBackupOperation({
      restaurantId: getRestaurantId(),
      operationId: trackedOperationId.value
    })
    const statusKind = classifyBackupOperation(current)
    if (statusKind === 'completed') {
      clearTrackedOperation()
      showRestoreSuccess(undefined, {
        accessResetStarted: current.employeeAccessResetStarted === true
      })
      return
    }
    if (statusKind === 'rolled-back') {
      clearTrackedOperation()
      const stored = persistRestoreResult({
        type: 'success',
        title: 'Dane zostały odzyskane',
        message: current.employeeAccessResetStarted === true
          ? 'Stan danych sprzed przerwanej operacji został przywrócony i sprawdzony. Dostęp pracowników pozostał unieważniony; potrzebne są nowe zaproszenia i ponowna aktywacja urządzeń.'
          : 'Stan sprzed przerwanej operacji został przywrócony i sprawdzony.'
      })
      reloadAfterStoredResult(stored)
      return
    }
    if (statusKind === 'not-started') {
      clearTrackedOperation()
      showRestoreProblem({
        title: 'Przywracanie nie rozpoczęło zapisu',
        message: 'Nie ma danych wymagających odzyskania.',
        type: 'warning'
      })
      return
    }
    if (statusKind === 'recovery-required') {
      markRecoveryRequired(
        'Operacja została przerwana. Blokada zapisów pozostaje aktywna do czasu skutecznego odzyskania danych.'
      )
      setStatus('Operacja wymaga odzyskania danych sprzed przywracania.', 'error')
      return
    }
    recoveryRequired.value = false
    recoveryMessage.value = ''
    showRestoreProblem({
      title: 'Przywracanie nadal jest sprawdzane',
      message: 'Backend nie potwierdził jeszcze końcowego wyniku. Operacja może nadal przygotowywać, zapisywać lub weryfikować dane. Sprawdź stan ponownie za chwilę.',
      action: 'inspect-recovery',
      actionLabel: 'Sprawdź ponownie'
    })
    return
  }

  const result = await getActiveRestaurantBackupOperation(getRestaurantId())
  if (!result.active || !result.operation?.operationId) {
    setStatus('Nie ma przerwanej operacji wymagającej odzyskania.', 'success')
    return
  }
  const statusKind = classifyBackupOperation(result.operation)
  rememberTrackedOperation(result.operation.operationId, {
    requiresRecovery: statusKind === 'recovery-required'
  })
  if (statusKind === 'recovery-required') {
    markRecoveryRequired(
      'Poprzednia operacja została przerwana. Odzyskaj i sprawdź stan sprzed importu przed rozpoczęciem nowego przywracania.'
    )
    setStatus('Poprzednia operacja wymaga odzyskania.', 'error')
    return
  }
  showRestoreProblem({
    title: 'Przywracanie nadal jest sprawdzane',
    message: 'Backend nie potwierdził jeszcze końcowego wyniku. Sprawdź stan operacji ponownie za chwilę.',
    action: 'inspect-recovery',
    actionLabel: 'Sprawdź ponownie'
  })
}

const rememberTrackedOperation = (id, { requiresRecovery = false } = {}) => {
  const normalizedId = String(id || '').trim()
  trackedOperationId.value = normalizedId
  recoveryRequired.value = requiresRecovery
  if (!requiresRecovery) recoveryMessage.value = ''
  if (!normalizedId) return
  window.localStorage.setItem(
    operationStorageKey(getRestaurantId()),
    normalizedId
  )
}

const markRecoveryRequired = message => {
  recoveryRequired.value = true
  recoveryMessage.value = message
}

const clearTrackedOperation = () => {
  const restaurantId = getRestaurantId()
  trackedOperationId.value = ''
  recoveryRequired.value = false
  recoveryMessage.value = ''
  window.localStorage.removeItem(operationStorageKey(restaurantId))
}

const clearPreview = ({ keepInput = false } = {}) => {
  selectedBackup.value = null
  selectedFileName.value = ''
  preview.value = null
  changeDetailsExpanded.value = false
  operationId.value = ''
  deletionsConfirmed.value = false
  employeeAccessResetConfirmed.value = false
  pendingAction.value = ''
  reauthenticationError.value = ''
  restoreAuthorizationExpiresAt.value = 0
  if (!keepInput && fileInput.value) fileInput.value.value = ''
}

const handleRestoreResultAction = () => {
  const action = restoreResult.value?.action
  closeRestoreResult()
  if (action === 'recover') beginRecovery()
  else if (action === 'inspect-recovery') beginRecoveryInspection()
}

onMounted(() => {
  try {
    const restaurantId = getRestaurantId()
    trackedOperationId.value = String(
      window.localStorage.getItem(operationStorageKey(restaurantId)) || ''
    ).trim()
    recoveryRequired.value = false
    const savedResult = window.localStorage.getItem(resultStorageKey(restaurantId))
    if (savedResult) {
      const parsedResult = JSON.parse(savedResult)
      if (parsedResult?.title && parsedResult?.message) {
        restoreResult.value = parsedResult
      }
    }
  } catch {
    // Brak kontekstu restauracji nie powinien blokować ekranu ustawień.
  }
})
</script>

<style scoped>
.backup-manager { margin-top: 8px; }
.backup-manager-toggle {
  position: relative; width: 100%; display: flex; align-items: center; justify-content: center;
  gap: 10px; padding: 15px 48px; margin-bottom: 8px; color: #111827;
  font-size: 16px; font-weight: 700; cursor: pointer;
}
.backup-manager-toggle-label {
  display: inline-flex; min-width: 0; align-items: center; justify-content: center; gap: 9px;
  text-align: center;
}
.backup-manager-toggle-chevron {
  position: absolute; right: 16px; top: 50%; transform: translateY(-50%);
}
.backup-manager-panel {
  padding: 14px; border: 1px solid #bfdbfe; border-radius: 16px;
  background: #f8fbff; box-sizing: border-box;
}
.backup-manager-intro { margin: 0 0 14px; color: #334155; line-height: 1.45; }
.backup-manager-actions, .backup-inline-actions {
  display: flex; flex-wrap: wrap; gap: 10px;
}
.backup-recovery-inspection {
  display: grid; gap: 5px; flex: 1 1 260px; max-width: 420px;
}
.backup-recovery-inspection .backup-action { justify-self: start; }
.backup-recovery-inspection small {
  color: #475569; font-size: 13px; line-height: 1.35;
}
.backup-inline-actions { margin-top: 14px; justify-content: flex-end; }
.backup-file-input { display: none; }
.backup-action {
  min-height: 44px; padding: 10px 14px; border: 1px solid #94a3b8;
  border-radius: 11px; background: #fff; color: #0f172a; font: inherit;
  font-weight: 700; cursor: pointer;
}
.backup-action:disabled { opacity: .55; cursor: not-allowed; }
.backup-action-primary { background: #2563eb; border-color: #2563eb; color: #fff; }
.backup-action-danger { background: #b91c1c; border-color: #b91c1c; color: #fff; }
.backup-status { margin: 14px 0 0; padding: 10px 12px; border-radius: 10px; }
.backup-status-info { background: #e0f2fe; color: #075985; }
.backup-status-success { background: #dcfce7; color: #166534; }
.backup-status-error { background: #fee2e2; color: #991b1b; }
.backup-preview, .backup-operation-check, .backup-recovery {
  margin-top: 14px; padding: 14px; border: 1px solid #cbd5e1;
  border-radius: 14px; background: #fff;
}
.backup-operation-check {
  border-color: #bfdbfe; color: #1e3a8a; background: #eff6ff;
}
.backup-operation-check p, .backup-recovery p {
  margin: 7px 0 12px; line-height: 1.45;
}
.backup-preview h3 { margin: 0 0 8px; }
.backup-record-count { margin: 0; }
.backup-change-summary { margin: 8px 0 10px; color: #334155; font-size: 14px; }
.backup-change-details {
  margin: 10px 0 12px; border: 1px solid #cbd5e1; border-radius: 12px;
  background: #f8fafc;
}
.backup-change-details > summary {
  min-height: 44px; box-sizing: border-box; padding: 11px 13px;
  color: #1e3a8a; font-weight: 800; cursor: pointer;
}
.backup-change-details[open] > summary { border-bottom: 1px solid #cbd5e1; }
.backup-module-list { margin: 10px; padding: 0; list-style: none; display: grid; gap: 8px; }
.backup-module-list li { padding: 10px; border-radius: 10px; background: #f1f5f9; }
.backup-module-list p { margin: 4px 0 0; color: #475569; font-size: 14px; }
.backup-module-details { margin-top: 8px; color: #334155; font-size: 14px; }
.backup-module-details p { overflow-wrap: anywhere; }
.backup-deleted-records { color: #991b1b !important; }
.backup-manual-badge {
  display: inline-block; margin-left: 6px; padding: 2px 7px; border-radius: 999px;
  background: #fef3c7; color: #92400e; font-size: 12px;
}
.backup-untouched { padding: 10px; background: #eff6ff; border-radius: 10px; }
.backup-conflicts, .backup-recovery {
  margin-top: 12px; background: #fff1f2; border-color: #fecdd3; color: #9f1239;
}
.backup-conflicts ul { margin-bottom: 0; padding-left: 20px; }
.backup-deletion-confirmation {
  display: flex; align-items: flex-start; gap: 10px; margin-top: 12px;
  padding: 12px; border: 1px solid #fca5a5; border-radius: 10px;
  background: #fff7ed; line-height: 1.4;
}
.backup-deletion-confirmation input { width: 22px; height: 22px; flex: 0 0 auto; }
.backup-safety-note {
  margin: 12px 0 0; padding: 10px 12px; border-radius: 10px;
  color: #1e3a8a; background: #eff6ff; font-size: 14px; line-height: 1.45;
}
@media (max-width: 420px) {
  .backup-manager-toggle { padding-inline: 42px; }
  .backup-manager-toggle-chevron { right: 13px; }
  .backup-manager-panel { padding: 12px; }
  .backup-manager-actions .backup-action { width: 100%; }
  .backup-recovery-inspection { max-width: none; }
  .backup-inline-actions .backup-action { flex: 1 1 130px; }
}
</style>
