import { NOTIFICATION_TYPES } from './notificationRules.js'

export const NOTIFICATION_PREFERENCES_CHANGED = 'gm:notification-preferences-changed'

export const DEFAULT_NOTIFICATION_PREFERENCES = Object.freeze({
  schedulePublished: true,
  availabilityPeriodOpened: true
})

const STORAGE_PREFIX = 'gm_notification_settings_v1'
const OWNER_INSTALLATION_PREFIX = 'gm_owner_notification_installation_v1'

const normalizeId = value => String(value || '').trim()

export const normalizeNotificationPreferences = value => ({
  schedulePublished: value?.schedulePublished !== false,
  availabilityPeriodOpened: value?.availabilityPeriodOpened !== false
})

export const notificationPreferenceKeyForType = type => ({
  [NOTIFICATION_TYPES.SCHEDULE_PUBLISHED]: 'schedulePublished',
  [NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED]: 'availabilityPeriodOpened'
}[type] || null)

const buildSettingsKey = ({ restaurantId, authUid, installationId }) => (
  `${STORAGE_PREFIX}:${normalizeId(restaurantId)}:${normalizeId(authUid)}:${normalizeId(installationId)}`
)

const createInstallationId = ({ cryptoObject = globalThis.crypto } = {}) => {
  if (typeof cryptoObject?.randomUUID === 'function') {
    return `owner-${cryptoObject.randomUUID()}`
  }
  if (typeof cryptoObject?.getRandomValues !== 'function') {
    throw new Error('Bezpieczny identyfikator instalacji jest niedostępny.')
  }
  const bytes = cryptoObject.getRandomValues(new Uint8Array(16))
  return `owner-${Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')}`
}

export const getOrCreateOwnerNotificationInstallationId = ({
  restaurantId,
  authUid,
  storage = globalThis.localStorage,
  cryptoObject = globalThis.crypto
} = {}) => {
  const restaurant = normalizeId(restaurantId)
  const user = normalizeId(authUid)
  if (!restaurant || !user) {
    throw new Error('Nie można rozpoznać instalacji administratora.')
  }
  const key = `${OWNER_INSTALLATION_PREFIX}:${restaurant}:${user}`
  const existing = normalizeId(storage?.getItem(key))
  if (existing) return existing
  const installationId = createInstallationId({ cryptoObject })
  storage?.setItem(key, installationId)
  return installationId
}

export const readLocalNotificationSettings = ({
  restaurantId,
  authUid,
  installationId,
  storage = globalThis.localStorage
} = {}) => {
  const defaults = {
    pushEnabled: false,
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES }
  }
  try {
    const raw = storage?.getItem(buildSettingsKey({
      restaurantId,
      authUid,
      installationId
    }))
    if (!raw) return defaults
    const parsed = JSON.parse(raw)
    return {
      pushEnabled: parsed?.pushEnabled === true,
      preferences: normalizeNotificationPreferences(parsed?.preferences)
    }
  } catch {
    return defaults
  }
}

export const writeLocalNotificationSettings = ({
  restaurantId,
  authUid,
  installationId,
  pushEnabled,
  preferences,
  storage = globalThis.localStorage
} = {}) => {
  const settings = {
    pushEnabled: pushEnabled === true,
    preferences: normalizeNotificationPreferences(preferences)
  }
  storage?.setItem(buildSettingsKey({
    restaurantId,
    authUid,
    installationId
  }), JSON.stringify(settings))
  return settings
}

export const notificationIsEnabledForInstallation = ({ settings, type } = {}) => {
  const preferenceKey = notificationPreferenceKeyForType(type)
  return Boolean(
    settings?.pushEnabled === true &&
    preferenceKey &&
    normalizeNotificationPreferences(settings?.preferences)[preferenceKey]
  )
}

const unreadNotificationLabel = count => {
  const normalized = Math.max(0, Number(count) || 0)
  if (normalized === 0) return 'Brak nieprzeczytanych.'
  if (normalized === 1) return '1 nieprzeczytane powiadomienie.'
  const lastTwo = normalized % 100
  const last = normalized % 10
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) {
    return `${normalized} nieprzeczytane powiadomienia.`
  }
  return `${normalized} nieprzeczytanych powiadomień.`
}

const pushStateLabel = ({ pushState, pushEnabled }) => {
  const normalizedState = pushState || (
    pushEnabled === true ? 'enabled' : 'disabled'
  )
  if (normalizedState === 'enabled') return 'Push włączony.'
  if (normalizedState === 'checking') return 'Sprawdzanie stanu push.'
  if (normalizedState === 'error') {
    return 'Nie udało się potwierdzić stanu push.'
  }
  return 'Push wyłączony.'
}

export const buildNotificationBellLabel = ({
  pushEnabled,
  pushState,
  unreadCount
} = {}) => (
  `Historia powiadomień. ${pushStateLabel({ pushState, pushEnabled })} ${unreadNotificationLabel(unreadCount)}`
)
