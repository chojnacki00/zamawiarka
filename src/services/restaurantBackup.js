import {
  EmailAuthProvider,
  reauthenticateWithCredential
} from 'firebase/auth'
import { httpsCallable } from 'firebase/functions'
import { auth, functions } from '../firebase.js'
import backupLimits from '../../functions/backupLimits.json'

export const MAX_BACKUP_FILE_BYTES = Number(backupLimits.maxBackupFileBytes)
export const MAX_BACKUP_FILE_MIB = MAX_BACKUP_FILE_BYTES / (1024 * 1024)
export const BACKUP_REAUTH_MAX_AGE_MS = 5 * 60 * 1000

export const getBackupUtf8ByteLength = value => new TextEncoder()
  .encode(typeof value === 'string' ? value : JSON.stringify(value))
  .byteLength

export const assertBackupByteLength = byteLength => {
  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    const error = new Error(
      `Kopia jest zbyt duża. Maksymalny obsługiwany rozmiar to ${MAX_BACKUP_FILE_MIB} MiB.`
    )
    error.code = 'backup/file-too-large'
    error.details = { actualBytes: byteLength, maxBytes: MAX_BACKUP_FILE_BYTES }
    throw error
  }
  return byteLength
}

export const assertBackupFileSize = value => (
  assertBackupByteLength(getBackupUtf8ByteLength(value))
)

const callable = name => httpsCallable(functions, name, {
  timeout: 540000
})

export const getBackupErrorDetails = error => (
  error?.details || error?.customData?.details || {}
)

export const isBackupReauthenticationRequired = error => {
  const details = getBackupErrorDetails(error)
  const code = String(error?.code || '')
  return details?.reason === 'backup/recent-login-required' ||
    code.includes('auth/requires-recent-login') ||
    code.includes('auth/user-token-expired')
}

export const getBackupErrorMessage = error => {
  const details = getBackupErrorDetails(error)
  const code = String(error?.code || '')
  if (
    code.includes('auth/wrong-password') ||
    code.includes('auth/invalid-credential') ||
    code.includes('auth/invalid-login-credentials')
  ) return 'Nieprawidłowe hasło. Spróbuj ponownie.'
  if (code.includes('auth/too-many-requests')) {
    return 'Zbyt wiele nieudanych prób. Odczekaj chwilę i spróbuj ponownie.'
  }
  if (details?.reason === 'backup/invalid-references') {
    const referenceErrors = Array.isArray(details?.details)
      ? details.details.filter(detail => (
        typeof detail === 'string' && detail.trim()
      ))
      : []
    if (referenceErrors.length) {
      const visibleErrors = referenceErrors.slice(0, 3)
      const remaining = referenceErrors.length - visibleErrors.length
      return [
        'Nie można utworzyć kopii, ponieważ wykryto niespójne powiązania danych.',
        ...visibleErrors,
        ...(remaining > 0
          ? [`Pozostałe problemy: ${remaining}.`]
          : [])
      ].join(' ')
    }
    return 'Nie można utworzyć kopii, ponieważ wykryto niespójne powiązania danych.'
  }
  if (
    details?.reason === 'backup/recent-login-required' ||
    code.includes('failed-precondition') &&
      String(error?.message || '').includes('hasło')
  ) return 'Potwierdź ponownie hasło właściciela.'
  if (details?.reason === 'backup/employee-access-reset-confirmation-required') {
    return 'Zaktualizuj aplikację, ponownie wczytaj plik i potwierdź unieważnienie dostępu pracowników.'
  }
  if (code.includes('permission-denied')) {
    return 'Tę operację może wykonać wyłącznie właściciel restauracji.'
  }
  if (code.includes('unauthenticated')) {
    return 'Sesja wygasła. Zaloguj się ponownie.'
  }
  if (code.includes('unavailable') || code.includes('deadline-exceeded')) {
    return 'Nie udało się połączyć z usługą kopii. Sprawdź połączenie i spróbuj ponownie.'
  }
  return String(error?.message || 'Operacja kopii zapasowej nie powiodła się.')
    .replace(/^Firebase:\s*/u, '')
}

export const reauthenticateBackupOwner = async password => {
  const user = auth.currentUser
  if (!user?.email) {
    throw new Error('Sesja właściciela wygasła. Zaloguj się ponownie.')
  }
  const normalizedPassword = String(password || '')
  if (!normalizedPassword) throw new Error('Wpisz obecne hasło.')
  await reauthenticateWithCredential(
    user,
    EmailAuthProvider.credential(user.email, normalizedPassword)
  )
  const tokenResult = await user.getIdTokenResult(true)
  const authTime = Number(tokenResult?.claims?.auth_time || 0) * 1000 ||
    Date.parse(tokenResult?.authTime || '') || Date.now()
  return {
    authenticatedAt: authTime,
    expiresAt: authTime + BACKUP_REAUTH_MAX_AGE_MS
  }
}

export const createRestaurantBackup = async restaurantId => {
  const result = await callable('createRestaurantBackup')({ restaurantId })
  assertBackupFileSize(result.data.backup)
  return result.data.backup
}

export const previewRestaurantBackup = async ({ restaurantId, backup }) => {
  assertBackupFileSize(backup)
  const result = await callable('previewRestaurantBackup')({
    restaurantId,
    backup
  })
  return result.data
}

export const restoreRestaurantBackup = async ({
  restaurantId,
  backup,
  operationId,
  confirmDeletions,
  confirmEmployeeAccessReset
}) => {
  assertBackupFileSize(backup)
  const result = await callable('restoreRestaurantBackup')({
    restaurantId,
    backup,
    operationId,
    confirmDeletions: confirmDeletions === true,
    confirmEmployeeAccessReset: confirmEmployeeAccessReset === true
  })
  return result.data
}

export const recoverRestaurantBackup = async ({
  restaurantId,
  operationId
}) => {
  const result = await callable('recoverRestaurantBackup')({
    restaurantId,
    operationId
  })
  return result.data
}

export const getRestaurantBackupOperation = async ({
  restaurantId,
  operationId
}) => {
  const result = await callable('getRestaurantBackupOperation')({
    restaurantId,
    operationId
  })
  return result.data
}

export const getActiveRestaurantBackupOperation = async restaurantId => {
  const result = await callable('getActiveRestaurantBackupOperation')({
    restaurantId
  })
  return result.data
}

export const readBackupFile = file => new Promise((resolve, reject) => {
  if (!file) {
    reject(new Error('Wybierz plik kopii zapasowej.'))
    return
  }
  if (Number(file.size || 0) > MAX_BACKUP_FILE_BYTES) {
    try { assertBackupByteLength(Number(file.size)) } catch (error) { reject(error) }
    return
  }
  const reader = new FileReader()
  reader.onerror = () => reject(new Error('Nie udało się odczytać pliku.'))
  reader.onload = () => {
    try {
      const source = String(reader.result || '')
      const parsed = JSON.parse(source)
      assertBackupFileSize(parsed)
      resolve(parsed)
    } catch (error) {
      reject(
        error?.code === 'backup/file-too-large'
          ? error
          : new Error('Plik nie zawiera prawidłowego JSON.')
      )
    }
  }
  reader.readAsText(file)
})

const localDateKey = date => {
  const copy = new Date(date)
  return new Date(copy.getTime() - copy.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 10)
}

export const downloadBackupFile = (backup, {
  prefix = 'GastroManager_kopia'
} = {}) => {
  assertBackupFileSize(backup)
  const blob = new Blob([JSON.stringify(backup)], {
    type: 'application/json'
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${prefix}_${localDateKey(new Date())}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
