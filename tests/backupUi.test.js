import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const readSource = path => readFile(path, 'utf8')

test('panel kopii jest widoczny wyłącznie w sekcji właściciela', async () => {
  const source = await readSource('src/views/UstawieniaView.vue')
  const ownerSection = source.slice(
    source.indexOf('<div v-if="authorizationStore.isOwner">'),
    source.indexOf('</div>', source.indexOf('<BackupManager')) + 6
  )

  assert.match(ownerSection, /<BackupManager\s*\/>/)
  assert.doesNotMatch(source, /<BackupManager\s*\/>[\s\S]*v-if="authorizationStore\.isOwner"/)
})

test('panel pokazuje podgląd zmian, konflikty i jawne potwierdzenie usunięć', async () => {
  const source = await readSource('src/components/BackupManager.vue')

  assert.match(source, /Podsumowanie przywracania/)
  assert.match(source, /Dodane:/)
  assert.match(source, /zmienione:/)
  assert.match(source, /usunięte:/)
  assert.match(source, /preview\.conflicts/)
  assert.match(source, /Pokaż szczegóły zmian/)
  assert.match(source, /Ukryj szczegóły zmian/)
  assert.match(source, /Kopia zawiera \{\{ formatBackupRecordCount\(validation\.totalRecords\) \}\}/)
  assert.doesNotMatch(source, /Plik ma wersję/)
  assert.match(source, /restoreChangeTotals\.added/)
  assert.match(source, /restoreChangeTotals\.changed/)
  assert.match(source, /restoreChangeTotals\.deleted/)
  assert.match(source, /<details class="backup-change-details"/)
  assert.doesNotMatch(source, /<details class="backup-change-details"[^>]*open/u)
  assert.match(source, /Przed przywróceniem pobierzemy kopię obecnych danych/)
  assert.match(source, /Konta Firebase Authentication i[\s\S]*hasła pozostaną bez zmian/)
  assert.match(source, /v-model="employeeAccessResetConfirmed"/)
  assert.match(source, /requiresEmployeeAccessReset/)
  assert.match(source, /Kopia przywraca dane pracowników, profile uprawnień i ich przypisania/)
  assert.match(source, /Dostęp pracowników zostaje unieważniony/)
  assert.match(source, /Po sprawdzeniu ich uprawnień[\s\S]*wyślij nowe zaproszenia/)
  assert.match(source, /Po sprawdzeniu odtworzonych uprawnień wyślij pracownikom nowe zaproszenia/)
  assert.match(source, /formatRecordIdentifiers/)
  assert.match(source, /v-model="deletionsConfirmed"/)
  assert.match(source, /OwnerReauthenticationDialog/)
  assert.doesNotMatch(source, /backup-reauth-card/)
  assert.match(source, /window\.localStorage\.setItem/)
  assert.match(source, /getRestaurantBackupOperation/)
  assert.match(source, /getActiveRestaurantBackupOperation/)
  assert.match(source, /Sprawdź przerwane przywracanie/)
  assert.match(
    source,
    /Sprawdź, czy poprzednie przywracanie zostało przerwane i wymaga odzyskania danych\./
  )
  assert.match(source, /classifyBackupOperation/)
  assert.match(source, /Blokada zapisów pozostała aktywna/)
  assert.match(source, /trackedOperationId && !recoveryRequired/)
  assert.match(source, /trackedOperationId && recoveryRequired/)
})

test('panel wyjaśnia zakres kopii przed utworzeniem pliku i przywracaniem', async () => {
  const source = await readSource('src/components/BackupManager.vue')

  assert.match(source, /Kopia obejmuje dane Zamawiarki, rejestr zamówień oraz dane Grafiku/)
  assert.match(source, /pracowników, profile uprawnień i ich przypisania/)
  assert.match(source, /Nie obejmuje[\s\S]*koszyka, Rentowności menu,[\s\S]*kont logowania, PIN-ów/)
  assert.doesNotMatch(source, /profile uprawnień[\s\S]*wyłącznie informacyjnie/iu)
  assert.match(source, /Przywrócenie odtworzy pokazane dane Zamawiarki i Grafiku/)
  assert.match(source, /dotychczasowe członkostwa, urządzenia, sesje,[\s\S]*zaproszenia/)
  assert.match(source, /możliwość[\s\S]*otrzymywania push zostaną unieważnione/)
})

test('nagłówek kopii centruje ikonę razem z tekstem i pozostawia strzałkę z boku', async () => {
  const source = await readSource('src/components/BackupManager.vue')

  assert.match(source, /class="backup-manager-toggle-label"/)
  assert.match(source, /class="backup-manager-toggle-chevron"/)
  assert.match(source, /\.backup-manager-toggle \{[\s\S]*justify-content: center/)
  assert.match(source, /\.backup-manager-toggle-chevron \{[\s\S]*position: absolute/)
  assert.match(source, /@media \(max-width: 420px\)/)
})

test('wspólny modal potwierdza każdą chronioną operację i nie uruchamia jej dwa razy', async () => {
  const source = await readSource('src/components/BackupManager.vue')
  const dialog = await readSource('src/components/common/OwnerReauthenticationDialog.vue')

  for (const action of ['export', 'preview', 'restore', 'inspect-recovery', 'recover']) {
    assert.match(source, new RegExp(`openReauthentication\\('${action}'\\)`))
  }
  assert.match(source, /reauthenticationBusy\.value \|\| operationStage\.value/)
  assert.match(source, /operationStage\.value = action/)
  assert.match(source, /pendingAction\.value = ''/)
  assert.match(dialog, /<Teleport to="body">/)
  assert.match(dialog, /position: fixed/)
  assert.match(dialog, /onMounted\(focusPassword\)/)
  assert.match(dialog, /@submit\.prevent="confirm"/)
  assert.match(dialog, /role="alert"/)
  assert.match(dialog, /password\.value = ''/)
  assert.match(dialog, /passwordVisible\.value = false/)
  assert.match(dialog, /:type="passwordVisible \? 'text' : 'password'"/)
  assert.match(dialog, /type="button"[\s\S]*:aria-pressed="passwordVisible"/)
  assert.match(dialog, /max-height: calc\(100dvh - 28px\)/)
  assert.match(dialog, /background: #ef4444/)
})

test('świeże potwierdzenie podglądu jest używane przy zatwierdzeniu tego samego importu', async () => {
  const source = await readSource('src/components/BackupManager.vue')
  const service = await readSource('src/services/restaurantBackup.js')
  const beginRestore = source.slice(
    source.indexOf('const beginRestore'),
    source.indexOf('const beginRecovery')
  )
  const clearPreview = source.slice(
    source.indexOf('const clearPreview'),
    source.indexOf('const handleRestoreResultAction')
  )

  assert.match(beginRestore, /isBackupAuthorizationFresh\(restoreAuthorizationExpiresAt\.value\)/)
  assert.match(beginRestore, /executeAuthenticatedAction\('restore'\)/)
  assert.match(beginRestore, /openReauthentication\('restore'\)/)
  assert.match(source, /restoreAuthorizationExpiresAt\.value = authentication\.expiresAt/)
  assert.match(source, /isBackupReauthenticationRequired\(error\)/)
  assert.match(clearPreview, /restoreAuthorizationExpiresAt\.value = 0/)
  assert.match(service, /BACKUP_REAUTH_MAX_AGE_MS = 5 \* 60 \* 1000/)
  assert.match(service, /getIdTokenResult\(true\)/)
})

test('anulowanie podglądu usuwa wybrany plik bez uruchomienia operacji', async () => {
  const source = await readSource('src/components/BackupManager.vue')
  const cancellation = source.slice(
    source.indexOf('const cancelReauthentication'),
    source.indexOf('const getOperationStageMessage')
  )

  assert.match(cancellation, /cancelledAction === 'preview'/)
  assert.match(cancellation, /clearPreview\(\)/)
  assert.doesNotMatch(cancellation, /executeAuthenticatedAction/)
})

test('wynik przywracania jest trwały i nie rozstrzyga utraty połączenia jako porażki', async () => {
  const source = await readSource('src/components/BackupManager.vue')
  const dialog = await readSource('src/components/common/BackupOperationResultDialog.vue')

  assert.match(source, /gastromanager:backup-result:/)
  assert.match(source, /JSON\.stringify\(result\)/)
  assert.match(source, /JSON\.parse\(savedResult\)/)
  assert.match(source, /getRestaurantBackupOperation/)
  assert.match(source, /classifyBackupOperation\(current\)/)
  assert.match(source, /statusKind === 'completed'/)
  assert.match(source, /statusKind === 'rolled-back'/)
  assert.match(source, /statusKind === 'recovery-required'/)
  assert.match(source, /Operacja może nadal trwać/)
  assert.match(source, /Zamknięcie tego komunikatu jej nie anuluje/)
  assert.match(dialog, /role="alertdialog"/)
  assert.match(dialog, /@click="\$emit\('close'\)"/)
})

test('panel pokazuje jednoznaczne stany trwających operacji', async () => {
  const source = await readSource('src/components/BackupManager.vue')
  const overlay = await readSource('src/components/common/BackupOperationProgressOverlay.vue')

  assert.match(source, /Tworzenie kopii…/)
  assert.match(source, /Sprawdzanie pliku…/)
  assert.match(source, /Przywracanie danych…/)
  assert.match(source, /Odzyskiwanie danych…/)
  assert.match(source, /:disabled="busy"/)
  assert.match(source, /<BackupOperationProgressOverlay/)
  assert.match(overlay, /role="status"/)
  assert.match(overlay, /aria-busy="true"/)
  assert.match(overlay, /backdrop-filter: blur\(3px\)/)
  assert.match(overlay, /backup-progress-spinner/)
})

test('odzyskiwanie zależy od backendowej możliwości przejęcia, a nie od samego statusu', async () => {
  const source = await readSource('src/components/BackupManager.vue')
  const state = await readSource('src/utils/backupOperationState.js')
  const recovery = source.slice(
    source.indexOf('const recoverOperation'),
    source.indexOf('const inspectRecovery')
  )

  assert.match(state, /operation\?\.recoveryAvailable === true/)
  assert.match(state, /operation\?\.recoveryAvailable === false/)
  assert.match(recovery, /classifyBackupOperation\(current\)/)
  assert.match(recovery, /statusKind !== 'recovery-required'/)
  assert.match(recovery, /Przywracanie nadal jest sprawdzane/)
  assert.match(recovery, /return[\s\S]*recoverRestaurantBackup/)
  assert.match(source, /window\.localStorage\.getItem\(operationStorageKey\(restaurantId\)\)/)
})

test('klient pokazuje właścicielowi szczegóły niespójnych powiązań', async () => {
  const service = await readSource('src/services/restaurantBackup.js')

  assert.match(service, /backup\/invalid-references/)
  assert.match(service, /referenceErrors\.slice\(0, 3\)/)
  assert.match(service, /wykryto niespójne powiązania danych/)
})

test('błędne hasło otrzymuje czytelny komunikat w języku polskim', async () => {
  const service = await readSource('src/services/restaurantBackup.js')

  assert.match(service, /auth\/wrong-password/)
  assert.match(service, /auth\/invalid-credential/)
  assert.match(service, /Nieprawidłowe hasło\. Spróbuj ponownie\./)
})

test('klient używa wyłącznie zweryfikowanych funkcji backendowych', async () => {
  const service = await readSource('src/services/restaurantBackup.js')
  const app = await readSource('src/App.vue')
  const contextStart = app.indexOf('const appContext = {')
  const contextEnd = app.indexOf("provide('appContext'", contextStart)
  const appContext = app.slice(contextStart, contextEnd)

  assert.match(service, /httpsCallable/)
  assert.match(service, /reauthenticateWithCredential/)
  assert.doesNotMatch(service, /deleteDoc|setDoc|writeBatch/)
  assert.doesNotMatch(appContext, /eksportujBackup|wczytajBackup/)
})

test('klient sprawdza wspólny limit bajtów przed odczytem i każdym wywołaniem importu', async () => {
  const service = await readSource('src/services/restaurantBackup.js')

  assert.match(service, /backupLimits\.maxBackupFileBytes/)
  assert.match(service, /new TextEncoder\(\)/)
  assert.match(service, /file\.size[^\n]*MAX_BACKUP_FILE_BYTES/)
  assert.match(service, /previewRestaurantBackup[\s\S]*assertBackupFileSize\(backup\)/)
  assert.match(service, /restoreRestaurantBackup[\s\S]*assertBackupFileSize\(backup\)/)
  assert.match(service, /downloadBackupFile[\s\S]*assertBackupFileSize\(backup\)/)
})
