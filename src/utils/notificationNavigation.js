import {
  isAllowedNotificationPath,
  resolveNotificationTarget
} from './notificationRules.js'

const STORAGE_KEY = 'gm_pending_notification_target_v1'
const TARGET_TTL_MS = 30 * 60 * 1000

const normalizeContextValue = value => String(value || '').trim()

const getDefaultStorage = () => {
  try {
    return globalThis.localStorage || null
  } catch {
    return null
  }
}

const storeTarget = ({
  storage,
  target,
  savedAt,
  authUid,
  restaurantId
}) => {
  const normalizedAuthUid = normalizeContextValue(authUid)
  const normalizedRestaurantId = normalizeContextValue(restaurantId)
  if (
    !storage ||
    !target ||
    !normalizedAuthUid ||
    !normalizedRestaurantId
  ) return false
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({
      target,
      savedAt,
      authUid: normalizedAuthUid,
      restaurantId: normalizedRestaurantId
    }))
    return true
  } catch {
    return false
  }
}

const normalizeStoredTarget = target => {
  if (!target || !isAllowedNotificationPath(target.path)) return null
  const query = Object.fromEntries(
    Object.entries(target.query || {})
      .filter(([key, value]) => (
        ['scheduleId', 'periodId', 'fromNotification'].includes(key) &&
        typeof value === 'string' &&
        value.length <= 160
      ))
  )
  return { path: target.path, query }
}

export const rememberNotificationTarget = ({
  target,
  authUid,
  restaurantId,
  storage = getDefaultStorage(),
  now = Date.now()
} = {}) => {
  const resolved = normalizeStoredTarget(resolveNotificationTarget(target))
  return storeTarget({
    storage,
    target: resolved,
    savedAt: now,
    authUid,
    restaurantId
  })
}

export const rememberNotificationRoute = ({
  route,
  authUid,
  restaurantId,
  storage = getDefaultStorage(),
  now = Date.now()
} = {}) => {
  if (
    route?.query?.fromNotification !== '1' ||
    !isAllowedNotificationPath(route?.path)
  ) return false
  const target = normalizeStoredTarget({
    path: route.path,
    query: route.query
  })
  return storeTarget({
    storage,
    target,
    savedAt: now,
    authUid,
    restaurantId
  })
}

export const consumeNotificationTarget = ({
  authUid,
  restaurantId,
  storage = getDefaultStorage(),
  now = Date.now()
} = {}) => {
  if (!storage) return null
  let target = null
  try {
    const stored = JSON.parse(storage.getItem(STORAGE_KEY))
    const savedAt = Number(stored?.savedAt)
    const contextMatches = (
      normalizeContextValue(stored?.authUid) === normalizeContextValue(authUid) &&
      normalizeContextValue(stored?.restaurantId) ===
        normalizeContextValue(restaurantId)
    )
    if (
      contextMatches &&
      Number.isFinite(savedAt) &&
      savedAt > 0 &&
      now - savedAt >= 0 &&
      now - savedAt <= TARGET_TTL_MS
    ) {
      target = normalizeStoredTarget(stored.target)
    }
  } catch {
    target = null
  }
  try {
    storage.removeItem(STORAGE_KEY)
  } catch {
    // Brak dostępu do magazynu nie może zablokować odblokowania PIN-em.
  }
  return target
}

export const openNotificationRoute = async ({
  router,
  route,
  isPinLocked = false,
  authUid,
  restaurantId,
  storage = getDefaultStorage(),
  now = Date.now()
} = {}) => {
  if (
    !router ||
    !route ||
    route.query?.fromNotification !== '1' ||
    !isAllowedNotificationPath(route.path)
  ) return false
  const remembered = isPinLocked
    ? rememberNotificationRoute({
        route,
        authUid,
        restaurantId,
        storage,
        now
      })
    : true
  if (!remembered) return false
  await router.push({ path: route.path, query: route.query })
  return true
}

export const resumeNotificationRouteAfterPin = async ({
  router,
  authUid,
  restaurantId,
  storage = getDefaultStorage(),
  now = Date.now()
} = {}) => {
  const target = consumeNotificationTarget({
    authUid,
    restaurantId,
    storage,
    now
  })
  await router.replace(target || '/')
  return target
}
