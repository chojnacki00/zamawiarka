'use strict'

const { createHash, randomBytes } = require('node:crypto')
const { FieldValue, Timestamp } = require('firebase-admin/firestore')
const {
  buildInitialRestaurantAppState
} = require('./restaurantInitialState.js')

const OWNER_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
const ACTIVE_ADMIN_STATUS = 'active'
const ACTIVE_RESTAURANT_STATUS = 'active'
const RESTAURANT_ACCESS_BLOCKS_COLLECTION = 'restaurantAccessBlocks'

const normalizeText = value => String(value || '').trim()
const normalizeEmail = value => normalizeText(value).toLowerCase()
const isEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const tokenHash = token => createHash('sha256')
  .update(normalizeText(token), 'utf8')
  .digest('hex')

const platformError = (HttpsError, code, message, details) => (
  new HttpsError(code, message, details)
)

const maskEmail = value => {
  const email = normalizeEmail(value)
  const [local = '', domain = ''] = email.split('@')
  if (!local || !domain) return ''
  return `${local.slice(0, 1)}***@${domain}`
}

const assertPlatformAdmin = async ({ request, db, HttpsError }) => {
  const authUid = normalizeText(request.auth?.uid)
  if (!authUid || request.auth?.token?.email_verified !== true) {
    throw platformError(
      HttpsError,
      'unauthenticated',
      'Zaloguj się potwierdzonym kontem administratora.'
    )
  }
  const snapshot = await db.collection('platformAdmins').doc(authUid).get()
  if (!snapshot.exists || snapshot.data()?.status !== ACTIVE_ADMIN_STATUS) {
    throw platformError(
      HttpsError,
      'permission-denied',
      'To konto nie ma uprawnień administratora aplikacji.'
    )
  }
  return { authUid }
}

const assertRestaurantActive = async ({ db, restaurantId, HttpsError }) => {
  const normalizedRestaurantId = normalizeText(restaurantId)
  const snapshot = await db.collection('restaurants')
    .doc(normalizedRestaurantId).get()
  if (!snapshot.exists || snapshot.data()?.status !== ACTIVE_RESTAURANT_STATUS) {
    throw platformError(
      HttpsError,
      'permission-denied',
      'Dostęp do restauracji jest obecnie zablokowany.',
      { reason: 'restaurant/suspended' }
    )
  }
  return snapshot
}

const validateInvitationBaseUrl = ({ value, HttpsError }) => {
  let url
  try {
    url = new URL(normalizeText(value))
  } catch {
    throw platformError(HttpsError, 'invalid-argument', 'Nieprawidłowy adres aplikacji.')
  }
  const localHost = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHost)) {
    throw platformError(
      HttpsError,
      'invalid-argument',
      'Zaproszenie właściciela wymaga bezpiecznego adresu HTTPS.'
    )
  }
  return url.origin
}

const buildOwnerInvitation = ({
  restaurantId,
  restaurantName,
  ownerEmail,
  invitedByAuthUid,
  now = Date.now()
}) => {
  const token = randomBytes(32).toString('base64url')
  const hash = tokenHash(token)
  return {
    token,
    hash,
    document: {
      id: hash,
      restaurantId,
      restaurantNameSnapshot: restaurantName,
      ownerEmail,
      status: 'pending',
      purpose: 'RESTAURANT_OWNER_ACTIVATION',
      targetRole: 'owner',
      invitedByAuthUid,
      createdAt: Timestamp.fromMillis(now),
      expiresAt: Timestamp.fromMillis(now + OWNER_INVITATION_TTL_MS),
      acceptedAt: null,
      acceptedByAuthUid: null,
      supersededAt: null
    }
  }
}

const invitationResult = ({ invitation, baseUrl }) => ({
  invitationId: invitation.hash,
  invitationUrl: `${baseUrl}/aktywacja-wlasciciela?t=${encodeURIComponent(invitation.token)}`,
  expiresAt: invitation.document.expiresAt.toDate().toISOString(),
  status: invitation.document.status
})

const buildAuditRecord = ({ actorUid, restaurantId, action }) => ({
  actorUid,
  restaurantId,
  action,
  createdAt: FieldValue.serverTimestamp()
})

const createPlatformAdministrationHandlers = ({ db, HttpsError }) => {
  const getPlatformAdminContext = async request => {
    await assertPlatformAdmin({ request, db, HttpsError })
    return { isPlatformAdmin: true }
  }

  const listPlatformRestaurants = async request => {
    await assertPlatformAdmin({ request, db, HttpsError })
    const snapshot = await db.collection('restaurants').get()
    const restaurants = await Promise.all(snapshot.docs.map(async documentSnapshot => {
      const data = documentSnapshot.data()
      const slotSnapshot = await documentSnapshot.ref
        .collection('ownerInvitation').doc('current').get()
      const slot = slotSnapshot.data() || null
      return {
        id: documentSnapshot.id,
        name: normalizeText(data.name) || documentSnapshot.id,
        status: normalizeText(data.status) || 'active',
        hasOwner: Boolean(normalizeText(data.ownerAuthUid)),
        ownerInvitation: slot
          ? {
              status: slot.status || 'unknown',
              expiresAt: slot.expiresAt?.toDate?.().toISOString() || null,
              maskedEmail: maskEmail(slot.ownerEmail)
            }
          : null
      }
    }))
    restaurants.sort((left, right) => left.name.localeCompare(right.name, 'pl'))
    return { restaurants }
  }

  const createPlatformRestaurant = async request => {
    const { authUid } = await assertPlatformAdmin({ request, db, HttpsError })
    const name = normalizeText(request.data?.name)
    const ownerEmail = normalizeEmail(request.data?.ownerEmail)
    const baseUrl = validateInvitationBaseUrl({
      value: request.data?.baseUrl,
      HttpsError
    })
    if (name.length < 2 || name.length > 120) {
      throw platformError(HttpsError, 'invalid-argument', 'Podaj nazwę restauracji.')
    }
    if (!isEmail(ownerEmail)) {
      throw platformError(HttpsError, 'invalid-argument', 'Podaj prawidłowy e-mail właściciela.')
    }

    const restaurantRef = db.collection('restaurants').doc()
    const restaurantId = restaurantRef.id
    const invitation = buildOwnerInvitation({
      restaurantId,
      restaurantName: name,
      ownerEmail,
      invitedByAuthUid: authUid
    })
    const invitationRef = db.collection('restaurantOwnerInvitations')
      .doc(invitation.hash)
    const slotRef = restaurantRef.collection('ownerInvitation').doc('current')
    const appStateRef = db.collection('users').doc(restaurantId)
      .collection('app').doc('state')
    const auditRef = db.collection('platformAdminAudit').doc()

    await db.runTransaction(async transaction => {
      transaction.create(restaurantRef, {
        id: restaurantId,
        name,
        ownerAuthUid: null,
        status: 'preparing',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      })
      transaction.create(invitationRef, invitation.document)
      transaction.create(slotRef, {
        invitationId: invitation.hash,
        ownerEmail,
        status: 'pending',
        expiresAt: invitation.document.expiresAt,
        updatedAt: FieldValue.serverTimestamp()
      })
      transaction.create(appStateRef, buildInitialRestaurantAppState())
      transaction.create(auditRef, buildAuditRecord({
        actorUid: authUid,
        restaurantId,
        action: 'restaurant_created'
      }))
    })

    return {
      restaurant: { id: restaurantId, name, status: 'preparing' },
      invitation: invitationResult({ invitation, baseUrl })
    }
  }

  const resendRestaurantOwnerInvitation = async request => {
    const { authUid } = await assertPlatformAdmin({ request, db, HttpsError })
    const restaurantId = normalizeText(request.data?.restaurantId)
    const ownerEmail = normalizeEmail(request.data?.ownerEmail)
    const baseUrl = validateInvitationBaseUrl({
      value: request.data?.baseUrl,
      HttpsError
    })
    if (!restaurantId || !isEmail(ownerEmail)) {
      throw platformError(HttpsError, 'invalid-argument', 'Brak restauracji lub adresu właściciela.')
    }
    const restaurantRef = db.collection('restaurants').doc(restaurantId)
    const slotRef = restaurantRef.collection('ownerInvitation').doc('current')
    let result
    await db.runTransaction(async transaction => {
      const [restaurantSnapshot, slotSnapshot] = await Promise.all([
        transaction.get(restaurantRef),
        transaction.get(slotRef)
      ])
      if (!restaurantSnapshot.exists) {
        throw platformError(HttpsError, 'not-found', 'Nie znaleziono restauracji.')
      }
      const restaurant = restaurantSnapshot.data()
      if (normalizeText(restaurant.ownerAuthUid)) {
        throw platformError(
          HttpsError,
          'failed-precondition',
          'Restauracja ma już aktywnego właściciela. Nie można ponowić zaproszenia.'
        )
      }
      if (restaurant.status === 'suspended') {
        throw platformError(HttpsError, 'failed-precondition', 'Najpierw odblokuj restaurację.')
      }
      const invitation = buildOwnerInvitation({
        restaurantId,
        restaurantName: normalizeText(restaurant.name),
        ownerEmail,
        invitedByAuthUid: authUid
      })
      if (slotSnapshot.exists && normalizeText(slotSnapshot.data()?.invitationId)) {
        const previousRef = db.collection('restaurantOwnerInvitations')
          .doc(slotSnapshot.data().invitationId)
        transaction.set(previousRef, {
          status: 'superseded',
          supersededAt: FieldValue.serverTimestamp()
        }, { merge: true })
      }
      transaction.create(
        db.collection('restaurantOwnerInvitations').doc(invitation.hash),
        invitation.document
      )
      transaction.set(slotRef, {
        invitationId: invitation.hash,
        ownerEmail,
        status: 'pending',
        expiresAt: invitation.document.expiresAt,
        updatedAt: FieldValue.serverTimestamp()
      }, { merge: false })
      transaction.create(db.collection('platformAdminAudit').doc(),
        buildAuditRecord({
          actorUid: authUid,
          restaurantId,
          action: 'owner_invitation_resent'
        }))
      result = invitationResult({ invitation, baseUrl })
    })
    return { invitation: result }
  }

  const getRestaurantOwnerInvitation = async request => {
    const rawToken = normalizeText(request.data?.token)
    if (!rawToken) {
      throw platformError(HttpsError, 'invalid-argument', 'Nieprawidłowe zaproszenie.')
    }
    const hash = tokenHash(rawToken)
    const snapshot = await db.collection('restaurantOwnerInvitations').doc(hash).get()
    const data = snapshot.data()
    if (!snapshot.exists || data?.status !== 'pending') {
      throw platformError(HttpsError, 'not-found', 'Zaproszenie jest nieaktywne lub zostało zastąpione.')
    }
    if (!data.expiresAt?.toMillis || data.expiresAt.toMillis() <= Date.now()) {
      throw platformError(HttpsError, 'deadline-exceeded', 'Zaproszenie wygasło.')
    }
    const restaurantSnapshot = await db.collection('restaurants')
      .doc(data.restaurantId).get()
    if (!restaurantSnapshot.exists || restaurantSnapshot.data()?.status === 'suspended') {
      throw platformError(HttpsError, 'permission-denied', 'Restauracja jest zablokowana.')
    }
    return {
      restaurantName: data.restaurantNameSnapshot,
      maskedEmail: maskEmail(data.ownerEmail),
      expiresAt: data.expiresAt.toDate().toISOString(),
      status: data.status
    }
  }

  const acceptRestaurantOwnerInvitation = async request => {
    const authUid = normalizeText(request.auth?.uid)
    const authEmail = normalizeEmail(request.auth?.token?.email)
    if (!authUid || request.auth?.token?.email_verified !== true) {
      throw platformError(HttpsError, 'unauthenticated', 'Najpierw potwierdź adres e-mail.')
    }
    const rawToken = normalizeText(request.data?.token)
    if (!rawToken) {
      throw platformError(HttpsError, 'invalid-argument', 'Brak tokenu zaproszenia.')
    }
    const hash = tokenHash(rawToken)
    const invitationRef = db.collection('restaurantOwnerInvitations').doc(hash)
    let restaurantId
    await db.runTransaction(async transaction => {
      const invitationSnapshot = await transaction.get(invitationRef)
      if (!invitationSnapshot.exists) {
        throw platformError(HttpsError, 'not-found', 'Nie znaleziono zaproszenia.')
      }
      const invitation = invitationSnapshot.data()
      restaurantId = invitation.restaurantId
      const restaurantRef = db.collection('restaurants').doc(restaurantId)
      const memberRef = restaurantRef.collection('members').doc(authUid)
      const slotRef = restaurantRef.collection('ownerInvitation').doc('current')
      const accountRef = db.collection('accounts').doc(authUid)
      const appStateRef = db.collection('users').doc(restaurantId)
        .collection('app').doc('state')
      const [
        restaurantSnapshot,
        memberSnapshot,
        slotSnapshot,
        accountSnapshot,
        appStateSnapshot
      ] = await Promise.all([
        transaction.get(restaurantRef),
        transaction.get(memberRef),
        transaction.get(slotRef),
        transaction.get(accountRef),
        transaction.get(appStateRef)
      ])
      if (
        invitation.status !== 'pending' ||
        invitation.purpose !== 'RESTAURANT_OWNER_ACTIVATION' ||
        invitation.targetRole !== 'owner' ||
        invitation.expiresAt.toMillis() <= Date.now() ||
        normalizeEmail(invitation.ownerEmail) !== authEmail ||
        !slotSnapshot.exists ||
        slotSnapshot.data()?.invitationId !== hash
      ) {
        throw platformError(HttpsError, 'permission-denied', 'Zaproszenie nie pasuje do tego konta lub wygasło.')
      }
      const restaurant = restaurantSnapshot.data()
      if (!restaurantSnapshot.exists || restaurant?.status === 'suspended') {
        throw platformError(HttpsError, 'permission-denied', 'Restauracja jest zablokowana.')
      }
      if (normalizeText(restaurant.ownerAuthUid)) {
        throw platformError(HttpsError, 'failed-precondition', 'Restauracja ma już właściciela.')
      }
      if (memberSnapshot.exists) {
        throw platformError(HttpsError, 'already-exists', 'To konto jest już powiązane z restauracją.')
      }
      transaction.set(accountRef, {
        authUid,
        email: authEmail,
        status: 'active',
        updatedAt: FieldValue.serverTimestamp(),
        createdAt: accountSnapshot.exists
          ? accountSnapshot.data().createdAt
          : FieldValue.serverTimestamp()
      }, { merge: true })
      transaction.create(memberRef, {
        authUid,
        restaurantId,
        employeeId: null,
        permissionProfileId: null,
        invitationId: hash,
        role: 'owner',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        acceptedAt: FieldValue.serverTimestamp()
      })
      if (!appStateSnapshot.exists) {
        transaction.create(appStateRef, buildInitialRestaurantAppState())
      }
      transaction.update(restaurantRef, {
        ownerAuthUid: authUid,
        status: 'active',
        updatedAt: FieldValue.serverTimestamp()
      })
      transaction.update(invitationRef, {
        status: 'accepted',
        acceptedAt: FieldValue.serverTimestamp(),
        acceptedByAuthUid: authUid
      })
      transaction.update(slotRef, {
        status: 'accepted',
        updatedAt: FieldValue.serverTimestamp()
      })
    })
    return { accepted: true, restaurantId }
  }

  const setPlatformRestaurantStatus = async request => {
    const { authUid } = await assertPlatformAdmin({ request, db, HttpsError })
    const restaurantId = normalizeText(request.data?.restaurantId)
    const suspended = request.data?.suspended === true
    if (!restaurantId) {
      throw platformError(HttpsError, 'invalid-argument', 'Brak identyfikatora restauracji.')
    }
    const restaurantRef = db.collection('restaurants').doc(restaurantId)
    const restoreLockRef = restaurantRef.collection('backupControl').doc('restore')
    const accessBlockRef = db.collection(RESTAURANT_ACCESS_BLOCKS_COLLECTION)
      .doc(restaurantId)
    let appliedStatus = null
    await db.runTransaction(async transaction => {
      const [restaurantSnapshot, lockSnapshot, accessBlockSnapshot] = await Promise.all([
        transaction.get(restaurantRef),
        transaction.get(restoreLockRef),
        transaction.get(accessBlockRef)
      ])
      if (!restaurantSnapshot.exists) {
        throw platformError(HttpsError, 'not-found', 'Nie znaleziono restauracji.')
      }
      const restaurant = restaurantSnapshot.data()
      if (
        (suspended && restaurant.status === 'suspended') ||
        (!suspended && restaurant.status !== 'suspended')
      ) {
        appliedStatus = normalizeText(restaurant.status) || 'preparing'
        if (suspended && !accessBlockSnapshot.exists) {
          transaction.set(accessBlockRef, {
            restaurantId,
            reason: 'platform_suspension',
            blockedAt: FieldValue.serverTimestamp(),
            blockedByAuthUid: authUid
          })
        } else if (!suspended && accessBlockSnapshot.exists) {
          transaction.delete(accessBlockRef)
        }
        return
      }
      if (suspended && lockSnapshot.exists) {
        throw platformError(
          HttpsError,
          'failed-precondition',
          'Nie można zablokować restauracji podczas przywracania lub odzyskiwania danych.',
          { reason: 'restaurant/backup-operation-active' }
        )
      }
      const previousStatus = normalizeText(restaurant.statusBeforeSuspension)
      const nextStatus = suspended
        ? 'suspended'
        : ['active', 'preparing'].includes(previousStatus)
          ? previousStatus
          : normalizeText(restaurant.ownerAuthUid) ? 'active' : 'preparing'
      appliedStatus = nextStatus
      transaction.update(restaurantRef, {
        status: nextStatus,
        statusBeforeSuspension: suspended
          ? normalizeText(restaurant.status) || 'active'
          : FieldValue.delete(),
        statusChangedAt: FieldValue.serverTimestamp(),
        statusChangedByAuthUid: authUid,
        updatedAt: FieldValue.serverTimestamp()
      })
      if (suspended) {
        transaction.set(accessBlockRef, {
          restaurantId,
          reason: 'platform_suspension',
          blockedAt: FieldValue.serverTimestamp(),
          blockedByAuthUid: authUid
        })
      } else {
        transaction.delete(accessBlockRef)
      }
      transaction.create(db.collection('platformAdminAudit').doc(),
        buildAuditRecord({
          actorUid: authUid,
          restaurantId,
          action: suspended ? 'restaurant_suspended' : 'restaurant_reactivated'
        }))
    })
    return { restaurantId, status: appliedStatus }
  }

  return {
    getPlatformAdminContext,
    listPlatformRestaurants,
    createPlatformRestaurant,
    resendRestaurantOwnerInvitation,
    getRestaurantOwnerInvitation,
    acceptRestaurantOwnerInvitation,
    setPlatformRestaurantStatus
  }
}

module.exports = {
  ACTIVE_RESTAURANT_STATUS,
  RESTAURANT_ACCESS_BLOCKS_COLLECTION,
  OWNER_INVITATION_TTL_MS,
  assertPlatformAdmin,
  assertRestaurantActive,
  createPlatformAdministrationHandlers,
  tokenHash
}
