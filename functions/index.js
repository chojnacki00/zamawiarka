'use strict'

const { initializeApp } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')
const { FieldValue, getFirestore } = require('firebase-admin/firestore')
const { defineSecret } = require('firebase-functions/params')
const {
  onDocumentCreated,
  onDocumentDeleted,
  onDocumentUpdated
} = require('firebase-functions/v2/firestore')
const { HttpsError, onCall } = require('firebase-functions/v2/https')
const { onSchedule } = require('firebase-functions/v2/scheduler')
const webpush = require('web-push')
const {
  createEmployeeAvailabilityHandler
} = require('./employeeAvailability.js')
const {
  createBackupHandlers
} = require('./backupService.js')
const {
  createPlatformAdministrationHandlers
} = require('./platformAdministration.js')
const {
  createWorkTimeHandlers
} = require('./workTime.js')
const {
  createWorkTimeTerminalHandlers
} = require('./workTimeTerminals.js')
const {
  NOTIFICATION_TYPES,
  buildNotificationContent,
  buildTargetUrl,
  historyEventWasCleared,
  isInvalidPushSubscriptionError,
  selectRecipientMembers,
  shouldRetryPushDelivery,
  subscriptionAcceptsEvent,
  shouldSkipDelivery
} = require('./notificationDomain.js')

initializeApp()

const WEB_PUSH_PUBLIC_KEY = defineSecret('WEB_PUSH_PUBLIC_KEY')
const WEB_PUSH_PRIVATE_KEY = defineSecret('WEB_PUSH_PRIVATE_KEY')
const WEB_PUSH_SUBJECT = defineSecret('WEB_PUSH_SUBJECT')
const REGION = 'europe-west1'
const MAX_PUSH_ATTEMPTS = 2
const DELIVERY_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 2,
  concurrency: 1,
  memory: '256MiB',
  timeoutSeconds: 60,
  retry: false
})
const CLEANUP_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 1,
  concurrency: 1,
  memory: '256MiB',
  timeoutSeconds: 60,
  retry: false
})
const AVAILABILITY_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 2,
  concurrency: 4,
  memory: '256MiB',
  timeoutSeconds: 30
})
const WORK_TIME_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 2,
  concurrency: 4,
  memory: '256MiB',
  timeoutSeconds: 30,
  retry: false
})
const WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS = Object.freeze({
  ...WORK_TIME_RUNTIME_OPTIONS,
  // Firebase CLI rozwija skrót z końcowym "@" do konta w projekcie
  // będącym jawnym celem wdrożenia. Tylko funkcje korzystające z Admin Auth
  // otrzymują tę silniejszą, wydzieloną tożsamość runtime.
  serviceAccount: 'gm-terminal-auth-runtime@'
})
const PLATFORM_ADMIN_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 2,
  concurrency: 4,
  memory: '256MiB',
  timeoutSeconds: 60,
  retry: false
})
const BACKUP_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 1,
  concurrency: 1,
  memory: '512MiB',
  timeoutSeconds: 540,
  retry: false
})
const BACKUP_OPERATION_READ_RUNTIME_OPTIONS = Object.freeze({
  ...BACKUP_RUNTIME_OPTIONS,
  // Skrót z końcowym "@" jest rozwijany przez Firebase CLI do konta o tej
  // samej nazwie w projekcie, do którego wykonywane jest wdrożenie.
  serviceAccount: 'gm-backup-runtime@'
})
const BACKUP_CLEANUP_RUNTIME_OPTIONS = Object.freeze({
  region: REGION,
  minInstances: 0,
  maxInstances: 1,
  concurrency: 1,
  memory: '256MiB',
  timeoutSeconds: 540
})
const scheduleAvailabilityDomainPromise = import(
  './scheduleAvailabilityDomain.mjs'
)

const backupHandlers = createBackupHandlers({
  db: getFirestore(),
  HttpsError,
  projectId: process.env.GCLOUD_PROJECT || null
})
const platformAdministrationHandlers = createPlatformAdministrationHandlers({
  db: getFirestore(),
  HttpsError
})
const workTimeHandlers = createWorkTimeHandlers({
  db: getFirestore(),
  HttpsError
})
const workTimeTerminalHandlers = createWorkTimeTerminalHandlers({
  db: getFirestore(),
  auth: getAuth(),
  HttpsError
})

exports.getPlatformAdminContext = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.getPlatformAdminContext
)
exports.listPlatformRestaurants = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.listPlatformRestaurants
)
exports.createPlatformRestaurant = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.createPlatformRestaurant
)
exports.resendRestaurantOwnerInvitation = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.resendRestaurantOwnerInvitation
)
exports.getRestaurantOwnerInvitation = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.getRestaurantOwnerInvitation
)
exports.acceptRestaurantOwnerInvitation = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.acceptRestaurantOwnerInvitation
)
exports.setPlatformRestaurantStatus = onCall(
  PLATFORM_ADMIN_RUNTIME_OPTIONS,
  platformAdministrationHandlers.setPlatformRestaurantStatus
)

exports.createRestaurantBackup = onCall(
  BACKUP_RUNTIME_OPTIONS,
  backupHandlers.createRestaurantBackup
)

exports.previewRestaurantBackup = onCall(
  BACKUP_RUNTIME_OPTIONS,
  backupHandlers.previewRestaurantBackup
)

exports.restoreRestaurantBackup = onCall(
  BACKUP_RUNTIME_OPTIONS,
  backupHandlers.restoreRestaurantBackup
)

exports.recoverRestaurantBackup = onCall(
  BACKUP_RUNTIME_OPTIONS,
  backupHandlers.recoverRestaurantBackup
)

exports.getRestaurantBackupOperation = onCall(
  BACKUP_OPERATION_READ_RUNTIME_OPTIONS,
  backupHandlers.getRestaurantBackupOperation
)

exports.getActiveRestaurantBackupOperation = onCall(
  BACKUP_RUNTIME_OPTIONS,
  backupHandlers.getActiveRestaurantBackupOperation
)

exports.cleanupCompletedBackupOperations = onSchedule({
  ...BACKUP_CLEANUP_RUNTIME_OPTIONS,
  schedule: 'every day 03:15',
  timeZone: 'Europe/Warsaw',
  retryCount: 0
}, backupHandlers.cleanupCompletedBackupOperations)

exports.saveEmployeeAvailability = onCall(
  AVAILABILITY_RUNTIME_OPTIONS,
  createEmployeeAvailabilityHandler({
    db: getFirestore(),
    FieldValue,
    HttpsError,
    domainPromise: scheduleAvailabilityDomainPromise
  })
)

exports.getOwnWorkTimeState = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.getOwnWorkTimeState
)
exports.getWorkTimeShortcutContext = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.getWorkTimeShortcutContext
)
exports.createWorkTimeQrCode = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.createWorkTimeQrCode
)
exports.listWorkTimeEmployees = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.listWorkTimeEmployees
)
exports.listOpenWorkTimeEntries = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.listOpenWorkTimeEntries
)
exports.startOwnWorkTime = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.startOwnWorkTime
)
exports.endOwnWorkTime = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.endOwnWorkTime
)
exports.listOwnWorkTimeHistory = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.listOwnWorkTimeHistory
)
exports.correctWorkTimeEntry = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.correctWorkTimeEntry
)
exports.addMissingWorkTimeEntry = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.addMissingWorkTimeEntry
)
exports.cancelWorkTimeEntry = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeHandlers.cancelWorkTimeEntry
)
exports.listWorkTimeQrTerminals = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.listWorkTimeQrTerminals
)
exports.createWorkTimeQrTerminalActivation = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.createWorkTimeQrTerminalActivation
)
exports.claimWorkTimeQrTerminalActivation = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.claimWorkTimeQrTerminalActivation
)
exports.approveWorkTimeQrTerminalActivation = onCall(
  WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.approveWorkTimeQrTerminalActivation
)
exports.getWorkTimeQrTerminalActivationStatus = onCall(
  WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.getWorkTimeQrTerminalActivationStatus
)
exports.renameWorkTimeQrTerminal = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.renameWorkTimeQrTerminal
)
exports.revokeWorkTimeQrTerminal = onCall(
  WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.revokeWorkTimeQrTerminal
)
exports.deleteWorkTimeQrTerminal = onCall(
  WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.deleteWorkTimeQrTerminal
)
exports.getWorkTimeQrTerminalContext = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.getWorkTimeQrTerminalContext
)
exports.createWorkTimeTerminalQrCode = onCall(
  WORK_TIME_RUNTIME_OPTIONS,
  workTimeTerminalHandlers.createWorkTimeTerminalQrCode
)

const listScheduleEmployeeIds = async (db, restaurantId, scheduleId) => {
  const snapshot = await db
    .collection('users')
    .doc(restaurantId)
    .collection('grafik_aktualizacje')
    .where('scheduleId', '==', scheduleId)
    .get()
  return snapshot.docs
    .map(documentSnapshot => documentSnapshot.data())
    .filter(data => (
      data.recordType === 'planning_context' &&
      data.contextType === 'employee' &&
      data.employee?.aktywny !== false
    ))
    .map(data => String(data.employee?.employeeId || '').trim())
    .filter(Boolean)
}

const loadRecipients = async (db, restaurantId, notificationEvent) => {
  const membersSnapshot = await db
    .collection('restaurants')
    .doc(restaurantId)
    .collection('members')
    .get()
  const members = membersSnapshot.docs.map(snapshot => ({
    id: snapshot.id,
    ...snapshot.data()
  }))
  const employeeIds = [...new Set(
    members.map(member => member.employeeId).filter(Boolean)
  )]
  const employeeSnapshots = await Promise.all(employeeIds.map(employeeId => (
    db.collection('users').doc(restaurantId)
      .collection('scheduleEmployees').doc(employeeId).get()
  )))
  const employeesById = new Map(employeeSnapshots
    .filter(snapshot => snapshot.exists)
    .map(snapshot => [snapshot.id, snapshot.data()]))
  const scheduleEmployeeIds = notificationEvent.type ===
    NOTIFICATION_TYPES.SCHEDULE_PUBLISHED
    ? await listScheduleEmployeeIds(
        db,
        restaurantId,
        notificationEvent.sourceId
      )
    : []

  return selectRecipientMembers({
    eventType: notificationEvent.type,
    members,
    employeesById,
    scheduleEmployeeIds
  })
}

const isSubscriptionStillActive = async ({
  db,
  restaurantId,
  member,
  subscription
}) => {
  if (
    subscription.status !== 'active' ||
    subscription.restaurantId !== restaurantId ||
    subscription.authUid !== member.authUid ||
    subscription.deviceId !== subscription.installationId
  ) return false
  if (member.role === 'owner') {
    return subscription.principal === 'owner' &&
      subscription.employeeId == null &&
      subscription.sessionId == null
  }
  if (
    member.role !== 'employee' ||
    subscription.principal !== 'employee' ||
    subscription.employeeId !== member.employeeId ||
    !subscription.sessionId
  ) return false
  const [restoreLock, session] = await Promise.all([
    db.collection('restaurants').doc(restaurantId)
      .collection('backupControl').doc('restore').get(),
    db.collection('restaurants').doc(restaurantId)
      .collection('members').doc(member.authUid)
      .collection('deviceSessions').doc(subscription.sessionId).get()
  ])
  if (restoreLock.data()?.employeeAccessResetInProgress === true) return false
  return session.exists &&
    session.data().status === 'active' &&
    session.data().deviceId === subscription.deviceId
}

const createHistory = async ({
  db,
  restaurantId,
  member,
  eventId,
  notificationEvent,
  notificationContent
}) => {
  const memberRef = db.collection('restaurants').doc(restaurantId)
    .collection('members').doc(member.authUid)
  const historyRef = memberRef
    .collection('notifications').doc(eventId)
  const historyStateRef = memberRef.collection('notificationState').doc('history')
  return db.runTransaction(async transaction => {
    const [historyStateSnapshot, historySnapshot] = await Promise.all([
      transaction.get(historyStateRef),
      transaction.get(historyRef)
    ])
    if (historyEventWasCleared({
      eventCreatedAt: notificationEvent.createdAt,
      clearedAt: historyStateSnapshot.data()?.clearedAt
    })) {
      return { suppressed: true, created: false }
    }
    if (historySnapshot.exists) {
      return { suppressed: false, created: false }
    }
    transaction.set(historyRef, {
      id: eventId,
      eventId,
      restaurantId,
      authUid: member.authUid,
      employeeId: member.employeeId,
      type: notificationEvent.type,
      title: notificationContent.title,
      body: notificationContent.body,
      dateRange: notificationEvent.dateRange || null,
      target: notificationEvent.target,
      createdAt: notificationEvent.createdAt || FieldValue.serverTimestamp(),
      readAt: null
    }, { merge: false })
    return { suppressed: false, created: true }
  })
}

const sendToSubscription = async ({
  db,
  restaurantId,
  eventId,
  notificationEvent,
  notificationContent,
  member,
  subscriptionSnapshot
}) => {
  const subscription = subscriptionSnapshot.data()
  if (!subscriptionAcceptsEvent(subscription, notificationEvent.type)) {
    return { skipped: true, preferenceDisabled: true }
  }
  if (!await isSubscriptionStillActive({
    db,
    restaurantId,
    member,
    subscription
  })) return { skipped: true }

  const eventRef = db.collection('restaurants').doc(restaurantId)
    .collection('notificationEvents').doc(eventId)
  const deliveryRef = eventRef.collection('deliveries').doc(
    `${member.authUid}__${subscriptionSnapshot.id}`
  )
  const existingDelivery = await deliveryRef.get()
  if (existingDelivery.exists && shouldSkipDelivery(existingDelivery.data())) {
    return { skipped: true }
  }

  const payload = JSON.stringify({
    eventId,
    title: notificationContent.title,
    body: notificationContent.body,
    targetUrl: buildTargetUrl(notificationEvent.target)
  })
  for (let attempt = 1; attempt <= MAX_PUSH_ATTEMPTS; attempt += 1) {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        expirationTime: subscription.expirationTime || null,
        keys: subscription.keys
      }, payload, { TTL: 60 * 60 * 24 })
      await deliveryRef.set({
        eventId,
        authUid: member.authUid,
        employeeId: member.employeeId,
        deviceId: subscription.deviceId,
        status: 'sent',
        attemptCount: attempt,
        sentAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true })
      return { sent: true }
    } catch (error) {
      const invalid = isInvalidPushSubscriptionError(error)
      if (shouldRetryPushDelivery({
        error,
        attempt,
        maxAttempts: MAX_PUSH_ATTEMPTS
      })) continue

      await deliveryRef.set({
        eventId,
        authUid: member.authUid,
        employeeId: member.employeeId,
        deviceId: subscription.deviceId,
        status: invalid ? 'invalid_subscription' : 'failed',
        attemptCount: attempt,
        errorCode: String(error?.statusCode || error?.code || 'push_failed'),
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: true })
      if (invalid) {
        await subscriptionSnapshot.ref.set({
          status: 'invalid',
          invalidatedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true })
        return { invalid: true }
      }
      return { failed: true }
    }
  }
  return { failed: true }
}

exports.deliverNotificationEvent = onDocumentCreated({
  document: 'restaurants/{restaurantId}/notificationEvents/{eventId}',
  ...DELIVERY_RUNTIME_OPTIONS,
  secrets: [
    WEB_PUSH_PUBLIC_KEY,
    WEB_PUSH_PRIVATE_KEY,
    WEB_PUSH_SUBJECT
  ]
}, async event => {
  const notificationEvent = event.data?.data()
  if (!notificationEvent) return
  const { restaurantId, eventId } = event.params
  const db = getFirestore()
  const restaurantSnapshot = await db.collection('restaurants')
    .doc(restaurantId).get()
  if (!restaurantSnapshot.exists || restaurantSnapshot.data()?.status !== 'active') {
    await event.data.ref.set({
      status: 'suppressed_restaurant_inactive',
      recipientsCount: 0,
      sentCount: 0,
      invalidSubscriptionsCount: 0,
      failedDeliveriesCount: 0,
      processedAt: FieldValue.serverTimestamp()
    }, { merge: true })
    return
  }
  webpush.setVapidDetails(
    WEB_PUSH_SUBJECT.value(),
    WEB_PUSH_PUBLIC_KEY.value(),
    WEB_PUSH_PRIVATE_KEY.value()
  )

  const recipients = await loadRecipients(db, restaurantId, notificationEvent)
  const notificationContent = buildNotificationContent(notificationEvent)
  let sentCount = 0
  let invalidCount = 0
  let failedCount = 0
  for (const member of recipients) {
    const historyResult = await createHistory({
      db,
      restaurantId,
      member,
      eventId,
      notificationEvent,
      notificationContent
    })
    if (historyResult.suppressed) continue
    const subscriptions = await db.collection('restaurants').doc(restaurantId)
      .collection('members').doc(member.authUid)
      .collection('notificationSubscriptions')
      .where('status', '==', 'active')
      .get()
    for (const subscriptionSnapshot of subscriptions.docs) {
      const result = await sendToSubscription({
        db,
        restaurantId,
        eventId,
        notificationEvent,
        notificationContent,
        member,
        subscriptionSnapshot
      })
      if (result.sent) sentCount += 1
      if (result.invalid) invalidCount += 1
      if (result.failed) failedCount += 1
    }
  }

  await event.data.ref.set({
    status: failedCount ? 'processed_with_failures' : 'processed',
    recipientsCount: recipients.length,
    sentCount,
    invalidSubscriptionsCount: invalidCount,
    failedDeliveriesCount: failedCount,
    processedAt: FieldValue.serverTimestamp()
  }, { merge: true })
})

const deleteMemberSubscriptions = async (memberRef, predicate = () => true) => {
  const snapshot = await memberRef.collection('notificationSubscriptions').get()
  const db = getFirestore()
  const batch = db.batch()
  const subscriptions = snapshot.docs.filter(
    documentSnapshot => predicate(documentSnapshot.data())
  )
  subscriptions.forEach(documentSnapshot => batch.delete(documentSnapshot.ref))
  if (subscriptions.length) await batch.commit()
}

exports.cleanupNotificationsAfterDeviceRemoval = onDocumentDeleted({
  document: 'restaurants/{restaurantId}/members/{authUid}/deviceSessions/{sessionId}',
  ...CLEANUP_RUNTIME_OPTIONS
}, async event => {
  const memberRef = getFirestore().collection('restaurants')
    .doc(event.params.restaurantId).collection('members')
    .doc(event.params.authUid)
  await deleteMemberSubscriptions(
    memberRef,
    subscription => subscription.sessionId === event.params.sessionId
  )
})

exports.cleanupNotificationsAfterMembershipRemoval = onDocumentDeleted({
  document: 'restaurants/{restaurantId}/members/{authUid}',
  ...CLEANUP_RUNTIME_OPTIONS
}, async event => {
  const memberRef = getFirestore().collection('restaurants')
    .doc(event.params.restaurantId).collection('members')
    .doc(event.params.authUid)
  await deleteMemberSubscriptions(memberRef)
})

exports.cleanupNotificationsAfterMembershipBlocked = onDocumentUpdated({
  document: 'restaurants/{restaurantId}/members/{authUid}',
  ...CLEANUP_RUNTIME_OPTIONS
}, async event => {
  const before = event.data?.before.data()
  const after = event.data?.after.data()
  if (before?.status === 'active' && after?.status !== 'active') {
    await deleteMemberSubscriptions(event.data.after.ref)
  }
})
