import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc
} from 'firebase/firestore'
import { auth, db } from '../firebase.js'
import {
  classifyNotificationError,
  getNotificationDiagnosticCode,
  getNotificationErrorMessage
} from '../utils/notificationErrors.js'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  getOrCreateOwnerNotificationInstallationId,
  NOTIFICATION_PREFERENCES_CHANGED,
  normalizeNotificationPreferences,
  readLocalNotificationSettings,
  writeLocalNotificationSettings
} from '../utils/notificationPreferences.js'

export const PUSH_DEVICE_STATES = Object.freeze({
  CHECKING: 'checking',
  ENABLED: 'enabled',
  DISABLED: 'disabled',
  BLOCKED: 'blocked',
  UNSUPPORTED: 'unsupported',
  ERROR: 'error'
})

const testPushDiagnosticsEnabled = import.meta.env?.MODE === 'test'

const safeWorkerPath = value => {
  try {
    const url = new URL(String(value || ''), globalThis.location?.origin)
    return `${url.pathname}${url.search}`
  } catch {
    return ''
  }
}

const logPushDiagnostic = (phase, details = {}) => {
  if (!testPushDiagnosticsEnabled) return
  console.info('[GastroManager:test][Web Push]', phase, details)
}

export const resolvePushConsistencyState = ({
  permissionGranted,
  browserSubscriptionPresent,
  storedSubscriptionActive,
  endpointMatches,
  sessionMatches,
  localPushEnabled
} = {}) => {
  if (
    permissionGranted &&
    browserSubscriptionPresent &&
    storedSubscriptionActive &&
    endpointMatches &&
    sessionMatches
  ) return PUSH_DEVICE_STATES.ENABLED
  if (
    localPushEnabled !== true &&
    !browserSubscriptionPresent &&
    !storedSubscriptionActive
  ) return PUSH_DEVICE_STATES.DISABLED
  return PUSH_DEVICE_STATES.ERROR
}

const isIos = navigatorObject => /iPad|iPhone|iPod/.test(
  navigatorObject?.userAgent || ''
)

const isStandalone = ({ navigatorObject, matchMedia }) => (
  navigatorObject?.standalone === true ||
  matchMedia?.('(display-mode: standalone)')?.matches === true
)

export const getWebPushCapability = ({
  windowObject = globalThis.window,
  navigatorObject = globalThis.navigator,
  matchMedia = globalThis.matchMedia,
  notificationApi = globalThis.Notification
} = {}) => {
  if (
    !windowObject?.isSecureContext ||
    !navigatorObject?.serviceWorker ||
    !windowObject?.PushManager ||
    !notificationApi
  ) {
    return {
      state: PUSH_DEVICE_STATES.UNSUPPORTED,
      message: 'Ta przeglądarka nie obsługuje powiadomień na tym urządzeniu.'
    }
  }
  if (isIos(navigatorObject) && !isStandalone({ navigatorObject, matchMedia })) {
    return {
      state: PUSH_DEVICE_STATES.UNSUPPORTED,
      message: 'Na iPhonie powiadomienia działają w aplikacji dodanej do ekranu głównego (iOS 16.4 lub nowszy).'
    }
  }
  if (notificationApi.permission === 'denied') {
    return {
      state: PUSH_DEVICE_STATES.BLOCKED,
      message: 'Powiadomienia są zablokowane przez system. Zmień zgodę w ustawieniach powiadomień urządzenia.'
    }
  }
  return { state: PUSH_DEVICE_STATES.DISABLED, message: '' }
}

export const urlBase64ToUint8Array = value => {
  const padding = '='.repeat((4 - String(value || '').length % 4) % 4)
  const base64 = (String(value || '') + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const binary = globalThis.atob(base64)
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

export const serializePushSubscription = subscription => {
  const json = subscription?.toJSON?.()
  if (!json?.endpoint || !json?.keys?.p256dh || !json?.keys?.auth) {
    throw new Error('Przeglądarka zwróciła niekompletną subskrypcję push.')
  }
  return {
    endpoint: json.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: {
      p256dh: json.keys.p256dh,
      auth: json.keys.auth
    }
  }
}

export const getNotificationInstallationContext = sessionStore => {
  const user = auth.currentUser
  const membership = sessionStore.currentMembership
  const deviceSession = sessionStore.currentDeviceSession
  const restaurantId = String(sessionStore.currentRestaurantId || '').trim()
  const membershipIsCurrent = Boolean(
    user?.uid &&
    restaurantId &&
    membership?.status === 'active' &&
    membership?.authUid === user.uid &&
    membership?.restaurantId === restaurantId
  )
  if (membershipIsCurrent && membership.role === 'owner') {
    const installationId = getOrCreateOwnerNotificationInstallationId({
      restaurantId,
      authUid: user.uid
    })
    return {
      authUid: user.uid,
      restaurantId,
      employeeId: null,
      deviceId: installationId,
      installationId,
      sessionId: null,
      authTime: null,
      principal: 'owner'
    }
  }
  if (
    !membershipIsCurrent ||
    membership?.role !== 'employee' ||
    deviceSession?.status !== 'active' ||
    !deviceSession?.deviceId ||
    !deviceSession?.sessionId
  ) {
    throw new Error('Nie można potwierdzić bieżącej instalacji aplikacji.')
  }
  return {
    authUid: user.uid,
    restaurantId,
    employeeId: membership.employeeId,
    deviceId: deviceSession.deviceId,
    installationId: deviceSession.deviceId,
    sessionId: deviceSession.sessionId,
    authTime: Number(deviceSession.authTime),
    principal: 'employee'
  }
}

const subscriptionRef = context => doc(
  db,
  'restaurants',
  context.restaurantId,
  'members',
  context.authUid,
  'notificationSubscriptions',
  context.installationId
)

const emitSettingsChanged = settings => {
  if (
    globalThis.window?.dispatchEvent &&
    typeof globalThis.CustomEvent === 'function'
  ) {
    globalThis.window.dispatchEvent(new globalThis.CustomEvent(
      NOTIFICATION_PREFERENCES_CHANGED,
      { detail: settings }
    ))
  }
}

const persistLocalSettings = ({ context, pushEnabled, preferences }) => {
  const settings = writeLocalNotificationSettings({
    ...context,
    pushEnabled,
    preferences
  })
  emitSettingsChanged(settings)
  return settings
}

export const readCurrentNotificationSettings = ({ sessionStore } = {}) => {
  const context = getNotificationInstallationContext(sessionStore)
  return readLocalNotificationSettings(context)
}

export const readCurrentPushState = async ({ sessionStore } = {}) => {
  const capability = getWebPushCapability()
  if (capability.state !== PUSH_DEVICE_STATES.DISABLED) return capability

  try {
    const context = getNotificationInstallationContext(sessionStore)
    const localSettings = readLocalNotificationSettings(context)
    const [registration, stored] = await Promise.all([
      navigator.serviceWorker.ready,
      getDoc(subscriptionRef(context))
    ])
    const browserSubscription = await registration.pushManager.getSubscription()
    const storedData = stored.exists() ? stored.data() : null
    const permissionGranted = Notification.permission === 'granted'
    const browserSubscriptionPresent = Boolean(browserSubscription)
    const storedSubscriptionActive = storedData?.status === 'active'
    const endpointMatches = Boolean(
      browserSubscription &&
      storedData?.endpoint === browserSubscription.endpoint
    )
    const sessionMatches = storedData?.sessionId === context.sessionId
    const resolvedState = resolvePushConsistencyState({
      permissionGranted,
      browserSubscriptionPresent,
      storedSubscriptionActive,
      endpointMatches,
      sessionMatches,
      localPushEnabled: localSettings.pushEnabled
    })
    logPushDiagnostic('sprawdzenie-stanu', {
      permission: Notification.permission,
      controlled: Boolean(navigator.serviceWorker.controller),
      controllerScript: safeWorkerPath(
        navigator.serviceWorker.controller?.scriptURL
      ),
      registrationScope: safeWorkerPath(registration.scope),
      activeWorkerScript: safeWorkerPath(registration.active?.scriptURL),
      activeWorkerState: registration.active?.state || '',
      browserSubscriptionPresent,
      storedSubscriptionPresent: stored.exists(),
      storedSubscriptionActive,
      endpointMatches,
      sessionMatches,
      localPushEnabled: localSettings.pushEnabled,
      visibility: globalThis.document?.visibilityState || ''
    })
    if (resolvedState !== PUSH_DEVICE_STATES.ENABLED) {
      if (resolvedState === PUSH_DEVICE_STATES.DISABLED) {
        return {
          state: PUSH_DEVICE_STATES.DISABLED,
          message: '',
          preferences: localSettings.preferences
        }
      }
      return {
        state: PUSH_DEVICE_STATES.ERROR,
        errorKind: 'read',
        diagnosticCode: 'notifications/subscription-inconsistent',
        message: getNotificationErrorMessage({
          code: 'notifications/subscription-inconsistent'
        }),
        preferences: storedData?.preferences || localSettings.preferences
      }
    }
    const settings = persistLocalSettings({
      context,
      pushEnabled: true,
      preferences: storedData?.preferences || localSettings.preferences
    })
    return {
      state: PUSH_DEVICE_STATES.ENABLED,
      message: '',
      preferences: settings.preferences
    }
  } catch (error) {
    return {
      state: PUSH_DEVICE_STATES.ERROR,
      errorKind: classifyNotificationError(error),
      diagnosticCode: getNotificationDiagnosticCode(error),
      message: getNotificationErrorMessage(error)
    }
  }
}

export const enablePushForCurrentDevice = async ({
  sessionStore,
  publicKey = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY
} = {}) => {
  const capability = getWebPushCapability()
  if (capability.state !== PUSH_DEVICE_STATES.DISABLED) return capability
  if (!String(publicKey || '').trim()) {
    return {
      state: PUSH_DEVICE_STATES.ERROR,
      errorKind: 'configuration',
      diagnosticCode: 'notifications/not-configured',
      message: getNotificationErrorMessage({
        code: 'notifications/not-configured'
      })
    }
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return getWebPushCapability()
  }

  const context = getNotificationInstallationContext(sessionStore)
  const localSettings = readLocalNotificationSettings(context)
  const registration = await navigator.serviceWorker.ready
  const storedSnapshot = await getDoc(subscriptionRef(context))
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && storedSnapshot.data()?.status === 'invalid') {
    await subscription.unsubscribe().catch(() => false)
    subscription = null
  }
  let createdNow = false
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey)
    })
    createdNow = true
  }
  const serialized = serializePushSubscription(subscription)
  const ref = subscriptionRef(context)

  try {
    await setDoc(ref, {
      ...context,
      ...serialized,
      preferences: normalizeNotificationPreferences(localSettings.preferences),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
    const verifiedSnapshot = await getDoc(ref)
    const verified = verifiedSnapshot.exists() &&
      verifiedSnapshot.data()?.status === 'active' &&
      verifiedSnapshot.data()?.endpoint === serialized.endpoint &&
      verifiedSnapshot.data()?.sessionId === context.sessionId
    if (!verified) {
      const verificationError = new Error(
        'Nie udało się potwierdzić zapisu subskrypcji.'
      )
      verificationError.code = 'notifications/subscription-inconsistent'
      throw verificationError
    }
  } catch (error) {
    if (createdNow) await subscription.unsubscribe().catch(() => false)
    await deleteDoc(ref).catch(() => {})
    throw error
  }

  logPushDiagnostic('subskrypcja-włączona', {
    permission: Notification.permission,
    controlled: Boolean(navigator.serviceWorker.controller),
    controllerScript: safeWorkerPath(
      navigator.serviceWorker.controller?.scriptURL
    ),
    activeWorkerScript: safeWorkerPath(registration.active?.scriptURL),
    browserSubscriptionPresent: true,
    firestoreSubscriptionVerified: true,
    renewed: createdNow
  })

  const settings = persistLocalSettings({
    context,
    pushEnabled: true,
    preferences: localSettings.preferences
  })
  return {
    state: PUSH_DEVICE_STATES.ENABLED,
    message: '',
    preferences: settings.preferences
  }
}

export const disablePushForCurrentDevice = async ({ sessionStore } = {}) => {
  const context = getNotificationInstallationContext(sessionStore)
  const localSettings = readLocalNotificationSettings(context)
  await deleteDoc(subscriptionRef(context))
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  let browserUnsubscribed = true
  if (subscription) {
    browserUnsubscribed = await subscription.unsubscribe().catch(() => false)
  }
  const settings = persistLocalSettings({
    context,
    pushEnabled: false,
    preferences: localSettings.preferences
  })
  logPushDiagnostic('subskrypcja-wyłączona', {
    permission: Notification.permission,
    browserSubscriptionWasPresent: Boolean(subscription),
    browserUnsubscribed,
    firestoreSubscriptionRemoved: true
  })
  return {
    state: PUSH_DEVICE_STATES.DISABLED,
    message: '',
    preferences: settings.preferences
  }
}

export const updateCurrentNotificationPreferences = async ({
  sessionStore,
  preferences = DEFAULT_NOTIFICATION_PREFERENCES
} = {}) => {
  const context = getNotificationInstallationContext(sessionStore)
  const normalized = normalizeNotificationPreferences(preferences)
  const localSettings = readLocalNotificationSettings(context)
  if (!localSettings.pushEnabled) {
    return persistLocalSettings({
      context,
      pushEnabled: false,
      preferences: normalized
    })
  }
  const ref = subscriptionRef(context)
  const snapshot = await getDoc(ref)
  if (!snapshot.exists() || snapshot.data()?.status !== 'active') {
    const consistencyError = new Error(
      'Nie znaleziono aktywnej subskrypcji tej instalacji.'
    )
    consistencyError.code = 'notifications/subscription-inconsistent'
    throw consistencyError
  }
  await updateDoc(ref, {
    preferences: normalized,
    updatedAt: serverTimestamp()
  })
  return persistLocalSettings({
    context,
    pushEnabled: localSettings.pushEnabled,
    preferences: normalized
  })
}
