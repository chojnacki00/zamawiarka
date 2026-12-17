export const WORK_TIME_QR_PREFIX = 'gm-work-time'
export const WORK_TIME_QR_VERSION = 1

export const resolveWorkTimeShortcutMethod = context => {
  if (context?.canUseWorkTime !== true) return 'unavailable'
  return context?.canRegisterWorkTimeWithoutQr === true ? 'pin' : 'qr'
}

export const parseWorkTimeQrCredential = value => {
  const raw = String(value || '').trim()
  const parts = raw.split(':')
  if (
    parts.length !== 4 ||
    parts[0] !== WORK_TIME_QR_PREFIX ||
    Number(parts[1]) !== WORK_TIME_QR_VERSION ||
    !parts[2] ||
    !/^[a-zA-Z0-9_-]{32,96}$/.test(parts[3])
  ) {
    const error = new Error('To nie jest prawidłowy kod QR Czasu pracy.')
    error.code = 'work-time/invalid-qr'
    throw error
  }
  return {
    raw,
    restaurantId: parts[2]
  }
}

export const getWorkTimeQrErrorMessage = error => {
  const code = String(error?.details?.reason || error?.code || '')
  if (code.includes('foreign-qr')) return 'Ten kod QR należy do innej restauracji.'
  if (code.includes('qr-required')) return 'Zeskanuj aktualny kod QR przed potwierdzeniem.'
  if (code.includes('qr-expired')) return 'Kod QR wygasł. Zeskanuj aktualny kod.'
  if (code.includes('invalid-qr')) return 'To nie jest prawidłowy kod QR Czasu pracy.'
  if (code.includes('qr-issuer')) return 'Kod QR nie jest już aktywny. Wyświetl nowy kod.'
  if (code.includes('permission-denied')) return 'Nie masz uprawnienia do tej operacji.'
  if (code.includes('network') || code.includes('unavailable')) {
    return 'Brak połączenia. Sprawdź internet i spróbuj ponownie.'
  }
  return error?.message || 'Nie udało się użyć kodu QR.'
}
