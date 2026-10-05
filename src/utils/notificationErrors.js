export const NOTIFICATION_ERROR_KINDS = Object.freeze({
  CONFIGURATION: 'configuration',
  PERMISSION: 'permission',
  CONNECTION: 'connection',
  READ: 'read',
  WRITE: 'write'
})

const normalizeCode = error => String(error?.code || '')
  .trim()
  .toLowerCase()
  .replace(/^firestore\//, '')

const CONNECTION_CODES = new Set([
  'aborted',
  'deadline-exceeded',
  'network-request-failed',
  'unavailable'
])

export const classifyNotificationError = (error, { operation = 'read' } = {}) => {
  const code = normalizeCode(error)
  if (code === 'notifications/not-configured') {
    return NOTIFICATION_ERROR_KINDS.CONFIGURATION
  }
  if (code === 'notifications/subscription-inconsistent') {
    return NOTIFICATION_ERROR_KINDS.READ
  }
  if (code === 'permission-denied') {
    return NOTIFICATION_ERROR_KINDS.PERMISSION
  }
  if (CONNECTION_CODES.has(code)) {
    return NOTIFICATION_ERROR_KINDS.CONNECTION
  }
  return operation === 'write' || operation === 'history-write'
    ? NOTIFICATION_ERROR_KINDS.WRITE
    : NOTIFICATION_ERROR_KINDS.READ
}

export const getNotificationErrorMessage = (
  error,
  { operation = 'read' } = {}
) => {
  const kind = classifyNotificationError(error, { operation })
  if (kind === NOTIFICATION_ERROR_KINDS.CONFIGURATION) {
    return 'Powiadomienia push nie są jeszcze skonfigurowane w tym środowisku.'
  }
  if (normalizeCode(error) === 'notifications/subscription-inconsistent') {
    return 'Nie udało się potwierdzić aktywnej subskrypcji tej instalacji. Wyłącz i ponownie włącz powiadomienia.'
  }
  if (normalizeCode(error) === 'notifications/history-mark-partial') {
    return 'Tylko część powiadomień oznaczono jako przeczytane. Spróbuj ponownie.'
  }
  if (normalizeCode(error) === 'notifications/history-clear-partial') {
    return 'Tylko część historii została usunięta. Ponowienie bezpiecznie dokończy operację.'
  }
  if (kind === NOTIFICATION_ERROR_KINDS.PERMISSION) {
    return operation === 'history'
      ? 'Nie można odczytać historii powiadomień. Dostęp został odrzucony.'
      : operation === 'write' || operation === 'history-write'
        ? 'Nie udało się zapisać ustawień powiadomień. Dostęp został odrzucony.'
        : 'Nie można sprawdzić ustawień powiadomień. Dostęp został odrzucony.'
  }
  if (kind === NOTIFICATION_ERROR_KINDS.CONNECTION) {
    return operation === 'write' || operation === 'history-write'
      ? 'Nie udało się zapisać ustawień. Sprawdź połączenie z internetem i spróbuj ponownie.'
      : operation === 'history'
        ? 'Nie udało się połączyć z historią powiadomień. Sprawdź internet i spróbuj ponownie.'
        : 'Nie udało się sprawdzić ustawień. Sprawdź połączenie z internetem.'
  }
  return operation === 'write' || operation === 'history-write'
    ? 'Nie udało się zapisać ustawień powiadomień. Spróbuj ponownie.'
    : operation === 'history'
      ? 'Nie udało się pobrać historii powiadomień. Spróbuj ponownie.'
      : 'Nie udało się sprawdzić ustawień powiadomień.'
}

export const getNotificationDiagnosticCode = error => (
  normalizeCode(error) || 'notifications/unknown-error'
)
