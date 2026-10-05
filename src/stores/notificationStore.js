import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import {
  collection,
  documentId,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  writeBatch,
  updateDoc
} from 'firebase/firestore'
import { auth, db } from '../firebase.js'
import { resolveNotificationTarget } from '../utils/notificationRules.js'
import {
  classifyNotificationError,
  getNotificationDiagnosticCode,
  getNotificationErrorMessage,
  NOTIFICATION_ERROR_KINDS
} from '../utils/notificationErrors.js'
import {
  DEFAULT_NOTIFICATION_PREFERENCES
} from '../utils/notificationPreferences.js'

const HISTORY_LIMIT = 50
const HISTORY_WRITE_BATCH_SIZE = 400

export const useNotificationStore = defineStore('notifications', () => {
  const items = ref([])
  const error = ref('')
  const errorKind = ref('')
  const isLoading = ref(false)
  const pushState = ref('disabled')
  const installationSettings = ref({
    pushEnabled: false,
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES }
  })
  let unsubscribe = null
  let listenerKey = ''
  let activeRestaurantId = ''
  let activeAuthUid = ''

  const unreadCount = computed(() => items.value.filter(
    item => !item.readAt
  ).length)

  const stop = ({ clear = true } = {}) => {
    if (unsubscribe) unsubscribe()
    unsubscribe = null
    listenerKey = ''
    activeRestaurantId = ''
    activeAuthUid = ''
    error.value = ''
    errorKind.value = ''
    isLoading.value = false
    if (clear) {
      items.value = []
      pushState.value = 'disabled'
      installationSettings.value = {
        pushEnabled: false,
        preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES }
      }
    }
  }

  const start = ({ restaurantId, authUid } = {}) => {
    const normalizedRestaurantId = String(restaurantId || '').trim()
    const normalizedAuthUid = String(authUid || '').trim()
    const nextKey = `${normalizedRestaurantId}:${normalizedAuthUid}`
    if (!normalizedRestaurantId || !normalizedAuthUid) {
      stop()
      return
    }
    if (listenerKey === nextKey && unsubscribe) return
    stop()
    listenerKey = nextKey
    activeRestaurantId = normalizedRestaurantId
    activeAuthUid = normalizedAuthUid
    isLoading.value = true
    const historyQuery = query(
      collection(
        db,
        'restaurants',
        normalizedRestaurantId,
        'members',
        normalizedAuthUid,
        'notifications'
      ),
      orderBy('createdAt', 'desc'),
      limit(HISTORY_LIMIT)
    )
    unsubscribe = onSnapshot(historyQuery, snapshot => {
      if (listenerKey !== nextKey) return
      const nextItems = snapshot.docs.map(documentSnapshot => ({
        id: documentSnapshot.id,
        ...documentSnapshot.data()
      }))
      items.value = nextItems
      isLoading.value = false
      error.value = ''
      errorKind.value = ''
    }, caughtError => {
      if (listenerKey !== nextKey) return
      const kind = classifyNotificationError(caughtError, {
        operation: 'history'
      })
      const diagnosticCode = getNotificationDiagnosticCode(caughtError)
      if (kind === NOTIFICATION_ERROR_KINDS.PERMISSION) {
        console.warn('[powiadomienia] Odmowa odczytu historii:', diagnosticCode)
      } else {
        console.error('[powiadomienia] Błąd historii:', diagnosticCode)
      }
      isLoading.value = false
      errorKind.value = kind
      error.value = getNotificationErrorMessage(caughtError, {
        operation: 'history'
      })
    })
  }

  const markRead = async notification => {
    const restaurantId = String(notification?.restaurantId || '').trim()
    const authUid = auth.currentUser?.uid
    if (!restaurantId || !authUid || !notification?.id || notification.readAt) {
      return
    }
    await updateDoc(doc(
      db,
      'restaurants',
      restaurantId,
      'members',
      authUid,
      'notifications',
      notification.id
    ), { readAt: serverTimestamp() })
  }

  const requireActiveHistoryContext = () => {
    if (
      !activeRestaurantId ||
      !activeAuthUid ||
      auth.currentUser?.uid !== activeAuthUid
    ) {
      const contextError = new Error(
        'Nie można potwierdzić bieżącej historii powiadomień.'
      )
      contextError.code = 'notifications/history-context-missing'
      throw contextError
    }
    const memberRef = doc(
      db,
      'restaurants',
      activeRestaurantId,
      'members',
      activeAuthUid
    )
    return {
      historyCollection: collection(memberRef, 'notifications'),
      historyStateRef: doc(memberRef, 'notificationState', 'history')
    }
  }

  const markAllAsRead = async () => {
    const { historyCollection } = requireActiveHistoryContext()
    let lastDocument = null
    let updatedCount = 0
    try {
      while (true) {
        const constraints = [orderBy(documentId()), limit(HISTORY_WRITE_BATCH_SIZE)]
        if (lastDocument) constraints.push(startAfter(lastDocument))
        const snapshot = await getDocs(query(historyCollection, ...constraints))
        if (snapshot.empty) break
        const unreadDocuments = snapshot.docs.filter(
          documentSnapshot => !documentSnapshot.data().readAt
        )
        if (unreadDocuments.length) {
          const batch = writeBatch(db)
          unreadDocuments.forEach(documentSnapshot => batch.update(
            documentSnapshot.ref,
            { readAt: serverTimestamp() }
          ))
          await batch.commit()
          updatedCount += unreadDocuments.length
        }
        lastDocument = snapshot.docs.at(-1)
        if (snapshot.size < HISTORY_WRITE_BATCH_SIZE) break
      }
    } catch (error) {
      if (updatedCount > 0) {
        const partialError = new Error(
          'Część historii została zaktualizowana.',
          { cause: error }
        )
        partialError.code = 'notifications/history-mark-partial'
        partialError.processedCount = updatedCount
        throw partialError
      }
      throw error
    }
    return updatedCount
  }

  const clearHistory = async () => {
    const { historyCollection, historyStateRef } = requireActiveHistoryContext()
    await setDoc(historyStateRef, {
      clearedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
    const stateSnapshot = await getDoc(historyStateRef)
    const clearedAt = stateSnapshot.data()?.clearedAt
    if (!clearedAt) {
      const markerError = new Error(
        'Nie udało się potwierdzić momentu wyczyszczenia historii.'
      )
      markerError.code = 'notifications/history-clear-marker-missing'
      throw markerError
    }

    let deletedCount = 0
    try {
      while (true) {
        const snapshot = await getDocs(query(
          historyCollection,
          where('createdAt', '<=', clearedAt),
          orderBy('createdAt'),
          limit(HISTORY_WRITE_BATCH_SIZE)
        ))
        if (snapshot.empty) break
        const batch = writeBatch(db)
        snapshot.docs.forEach(documentSnapshot => batch.delete(documentSnapshot.ref))
        await batch.commit()
        deletedCount += snapshot.size
        if (snapshot.size < HISTORY_WRITE_BATCH_SIZE) break
      }
    } catch (error) {
      if (deletedCount > 0) {
        const partialError = new Error(
          'Część historii została usunięta.',
          { cause: error }
        )
        partialError.code = 'notifications/history-clear-partial'
        partialError.processedCount = deletedCount
        throw partialError
      }
      throw error
    }
    return deletedCount
  }

  const prepareOpen = notification => {
    const target = resolveNotificationTarget(notification?.target)
    if (!target) return null
    return target
  }

  const setInstallationSettings = settings => {
    pushState.value = settings?.pushState || (
      settings?.pushEnabled === true ? 'enabled' : 'disabled'
    )
    installationSettings.value = {
      pushEnabled: settings?.pushEnabled === true,
      preferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        ...(settings?.preferences || {})
      }
    }
  }

  const clearSensitiveData = () => stop()

  return {
    items,
    error,
    errorKind,
    isLoading,
    pushState,
    installationSettings,
    unreadCount,
    start,
    stop,
    markRead,
    markAllAsRead,
    clearHistory,
    prepareOpen,
    setInstallationSettings,
    clearSensitiveData
  }
})
