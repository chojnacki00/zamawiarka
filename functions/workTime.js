'use strict'

const { createHash, randomBytes, randomUUID } = require('node:crypto')
const { FieldPath, Timestamp } = require('firebase-admin/firestore')

const WORK_TIME_SCHEMA_VERSION = 1
const DEFAULT_RESTAURANT_TIME_ZONE = 'Europe/Warsaw'
const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{16,96}$/
const ENTRY_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/
const DEFAULT_HISTORY_PAGE_SIZE = 20
const MAX_HISTORY_PAGE_SIZE = 50
const MANAGED_REASON_MAX_LENGTH = 200
const MANAGED_REASON_MIN_LENGTH = 3
const WORK_TIME_DESCRIPTION_MAX_LENGTH = 200
const MAX_HISTORY_RANGE_DAYS = 366
const MAX_HISTORY_SCAN_ENTRIES = 5000
const MAX_HISTORY_RANGE_MS = MAX_HISTORY_RANGE_DAYS * 24 * 60 * 60 * 1000
const WORK_TIME_QR_VERSION = 1
const WORK_TIME_QR_PREFIX = 'gm-work-time'
const WORK_TIME_QR_LIFETIME_MS = 2 * 60 * 1000
const WORK_TIME_QR_REFRESH_AFTER_MS = 90 * 1000
const WORK_TIME_QR_SECRET_PATTERN = /^[a-zA-Z0-9_-]{32,96}$/

const normalizeText = value => String(value || '').trim()

const hashWorkTimeQrSecret = value => createHash('sha256')
  .update(String(value || ''), 'utf8')
  .digest('hex')

const buildWorkTimeQrPayload = ({ restaurantId, secret }) => (
  `${WORK_TIME_QR_PREFIX}:${WORK_TIME_QR_VERSION}:${restaurantId}:${secret}`
)

const parseWorkTimeQrPayload = (value, HttpsError) => {
  const parts = normalizeText(value).split(':')
  if (
    parts.length !== 4 ||
    parts[0] !== WORK_TIME_QR_PREFIX ||
    Number(parts[1]) !== WORK_TIME_QR_VERSION ||
    !parts[2] ||
    !WORK_TIME_QR_SECRET_PATTERN.test(parts[3])
  ) {
    throw createError(
      HttpsError,
      'invalid-argument',
      'Kod QR jest nieprawidłowy. Zeskanuj aktualny kod.',
      'work-time/invalid-qr'
    )
  }
  return {
    restaurantId: parts[2],
    secret: parts[3],
    tokenId: hashWorkTimeQrSecret(parts[3])
  }
}

const getEmployeeDisplayName = employee => [
  normalizeText(employee?.imie),
  normalizeText(employee?.nazwisko)
].filter(Boolean).join(' ') || 'Pracownik'

const serializeActor = actor => actor && typeof actor === 'object'
  ? {
      actorType: normalizeText(actor.actorType) || 'employee',
      employeeId: normalizeText(actor.employeeId) || null,
      displayName: normalizeText(actor.displayName) || (
        actor.actorType === 'owner' ? 'Właściciel' : 'Pracownik'
      ),
      reason: normalizeText(actor.reason) || null
    }
  : null

const createError = (HttpsError, code, message, reason) => new HttpsError(
  code,
  message,
  reason ? { reason } : undefined
)

const isCurrentEmployee = employee => Boolean(
  employee &&
  employee.aktywny !== false &&
  employee.archived !== true &&
  employee.deleted !== true
)

const resolveRestaurantTimeZone = restaurant => {
  const candidate = normalizeText(restaurant?.timeZone)
  if (!candidate) return DEFAULT_RESTAURANT_TIME_ZONE
  try {
    new Intl.DateTimeFormat('pl-PL', { timeZone: candidate }).format(new Date())
    return candidate
  } catch {
    return DEFAULT_RESTAURANT_TIME_ZONE
  }
}

const timestampMillis = value => value?.toMillis?.() ?? null

const effectiveStartedAt = entry => (
  entry?.effectiveStartedAt || entry?.startedAt || null
)

const effectiveEndedAt = entry => (
  entry?.effectiveEndedAt || entry?.endedAt || null
)

const serializeCorrection = (correctionId, correction) => ({
  id: correctionId,
  revision: Number(correction?.revision) || 0,
  correctedAtMillis: timestampMillis(correction?.correctedAt),
  reason: normalizeText(correction?.reason),
  author: serializeActor(correction?.author),
  before: {
    startedAtMillis: timestampMillis(correction?.before?.startedAt),
    endedAtMillis: timestampMillis(correction?.before?.endedAt),
    description: normalizeText(correction?.before?.description) || null
  },
  after: {
    startedAtMillis: timestampMillis(correction?.after?.startedAt),
    endedAtMillis: timestampMillis(correction?.after?.endedAt),
    description: normalizeText(correction?.after?.description) || null
  },
  kind: normalizeText(correction?.kind) || 'correction'
})

const serializeEntry = (entryId, entry, corrections = []) => {
  const registeredStartedAt = entry?.registeredStartedAt === undefined
    ? entry?.startedAt
    : entry.registeredStartedAt
  const registeredEndedAt = entry?.registeredEndedAt === undefined
    ? entry?.endedAt
    : entry.registeredEndedAt
  const currentStartedAt = effectiveStartedAt(entry)
  const currentEndedAt = effectiveEndedAt(entry)
  const durationMilliseconds = currentStartedAt && currentEndedAt
    ? Math.max(0, currentEndedAt.toMillis() - currentStartedAt.toMillis())
    : null
  const cancellation = entry?.cancellation && typeof entry.cancellation === 'object'
    ? {
        cancelledAtMillis: timestampMillis(entry.cancellation.cancelledAt),
        reason: normalizeText(entry.cancellation.reason),
        revision: Number(entry.cancellation.revision) || 0,
        author: serializeActor(entry.cancellation.author)
      }
    : null
  return ({
  id: entryId,
  schemaVersion: Number(entry?.schemaVersion) || WORK_TIME_SCHEMA_VERSION,
  employeeId: normalizeText(entry?.employeeId),
  startedAtMillis: timestampMillis(currentStartedAt),
  endedAtMillis: timestampMillis(currentEndedAt),
  effectiveStartedAtMillis: timestampMillis(currentStartedAt),
  effectiveEndedAtMillis: timestampMillis(currentEndedAt),
  registeredStartedAtMillis: timestampMillis(registeredStartedAt),
  registeredEndedAtMillis: timestampMillis(registeredEndedAt),
  durationMilliseconds,
  restaurantTimeZone:
    normalizeText(entry?.restaurantTimeZone) || DEFAULT_RESTAURANT_TIME_ZONE,
  source: normalizeText(entry?.source) || 'self_device',
  description: normalizeText(entry?.description) || null,
  startedBy: serializeActor(entry?.startedBy),
  endedBy: serializeActor(entry?.endedBy),
  isOpen: !currentEndedAt && !cancellation,
  isCancelled: Boolean(cancellation),
  cancellation,
  revision: Number(entry?.revision) || 0,
  correctionState: normalizeText(entry?.correctionState) || 'none',
  corrections: corrections.map(item => serializeCorrection(item.id, item.data)),
  isManual: normalizeText(entry?.source) === 'manual_correction'
  })
}

const normalizeManagedReason = (value, HttpsError) => {
  const reason = normalizeText(value)
  if (
    reason.length < MANAGED_REASON_MIN_LENGTH ||
    reason.length > MANAGED_REASON_MAX_LENGTH
  ) {
    throw createError(
      HttpsError,
      'invalid-argument',
      `Podaj krótki powód (${MANAGED_REASON_MIN_LENGTH}–${MANAGED_REASON_MAX_LENGTH} znaków).`,
      'work-time/managed-reason-required'
    )
  }
  return reason
}

const normalizeOptionalReason = (value, HttpsError) => {
  const reason = normalizeText(value)
  if (!reason) return null
  if (
    reason.length < MANAGED_REASON_MIN_LENGTH ||
    reason.length > MANAGED_REASON_MAX_LENGTH
  ) {
    throw createError(
      HttpsError,
      'invalid-argument',
      `Powód musi mieć ${MANAGED_REASON_MIN_LENGTH}–${MANAGED_REASON_MAX_LENGTH} znaków.`,
      'work-time/invalid-reason'
    )
  }
  return reason
}

const normalizeOptionalDescription = (value, HttpsError) => {
  const description = normalizeText(value)
  if (description.length > WORK_TIME_DESCRIPTION_MAX_LENGTH) {
    throw createError(
      HttpsError,
      'invalid-argument',
      `Opis zmiany może mieć najwyżej ${WORK_TIME_DESCRIPTION_MAX_LENGTH} znaków.`,
      'work-time/description-too-long'
    )
  }
  return description || null
}

const isCancelledEntry = entry => Boolean(
  entry?.cancellation?.cancelledAt || entry?.status === 'cancelled'
)

const normalizeRequestId = (value, HttpsError) => {
  const requestId = normalizeText(value)
  if (!REQUEST_ID_PATTERN.test(requestId)) {
    throw createError(
      HttpsError,
      'invalid-argument',
      'Nie udało się rozpoznać żądania. Spróbuj ponownie.',
      'work-time/invalid-request-id'
    )
  }
  return requestId
}

const normalizeEntryId = (value, HttpsError) => {
  const entryId = normalizeText(value)
  if (!ENTRY_ID_PATTERN.test(entryId)) {
    throw createError(
      HttpsError,
      'invalid-argument',
      'Nie udało się rozpoznać otwartej obecności. Odśwież stan.',
      'work-time/invalid-entry-id'
    )
  }
  return entryId
}

const getWorkTimeRefs = ({ db, restaurantId, employeeId }) => {
  const employeeStateRef = db.collection('restaurants').doc(restaurantId)
    .collection('workTimeEmployees').doc(employeeId)
  return {
    employeeStateRef,
    entriesRef: employeeStateRef.collection('entries'),
    operationsRef: employeeStateRef.collection('operations')
  }
}

const assertAccess = async ({ request, db, HttpsError }) => {
  const auth = request.auth
  const restaurantId = normalizeText(request.data?.restaurantId)
  if (!auth?.uid || auth?.token?.email_verified !== true) {
    throw createError(
      HttpsError,
      'unauthenticated',
      'Zaloguj się ponownie.',
      'work-time/auth-required'
    )
  }
  if (!restaurantId) {
    throw createError(
      HttpsError,
      'invalid-argument',
      'Brakuje restauracji.',
      'work-time/restaurant-required'
    )
  }

  const authTime = Number(auth.token?.auth_time || 0)
  const restaurantRef = db.collection('restaurants').doc(restaurantId)
  const memberRef = restaurantRef.collection('members').doc(auth.uid)
  const backupLockRef = restaurantRef.collection('backupControl').doc('restore')
  const restaurantBlockRef = db.collection('restaurantAccessBlocks').doc(restaurantId)
  const [restaurantSnapshot, memberSnapshot, backupLockSnapshot, blockSnapshot] =
    await Promise.all([
      restaurantRef.get(),
      memberRef.get(),
      backupLockRef.get(),
      restaurantBlockRef.get()
    ])

  const restaurant = restaurantSnapshot.data()
  const member = memberSnapshot.data()
  if (
    !restaurantSnapshot.exists ||
    restaurant?.status !== 'active' ||
    blockSnapshot.exists ||
    !memberSnapshot.exists ||
    member?.authUid !== auth.uid ||
    member?.restaurantId !== restaurantId ||
    member?.status !== 'active'
  ) {
    throw createError(
      HttpsError,
      'permission-denied',
      'Dostęp do restauracji jest obecnie zablokowany.',
      'work-time/restaurant-access-denied'
    )
  }

  if (backupLockSnapshot.exists) {
    throw createError(
      HttpsError,
      'failed-precondition',
      'Trwa przywracanie danych. Spróbuj ponownie po jego zakończeniu.',
      'work-time/backup-restore-running'
    )
  }

  if (member.role === 'owner') {
    return {
      restaurantId,
      authUid: auth.uid,
      employeeId: null,
      requiresEmployeeProfile: true,
      restaurantTimeZone: resolveRestaurantTimeZone(restaurant),
      restaurantName: normalizeText(restaurant?.name) || 'Restauracja',
      canManageTeamWorkTime: true,
      canCorrectWorkTime: true,
      canDisplayWorkTimeQr: true,
      canRegisterWorkTimeWithoutQr: true,
      actorType: 'owner',
      actorDisplayName: 'Właściciel',
      deviceId: null,
      sessionId: null
    }
  }

  if (
    member.role !== 'employee' ||
    !normalizeText(member.employeeId) ||
    !normalizeText(member.permissionProfileId) ||
    !Number.isInteger(authTime) ||
    authTime <= 0
  ) {
    throw createError(
      HttpsError,
      'permission-denied',
      'Brak dostępu do Czasu pracy.',
      'work-time/employee-access-denied'
    )
  }

  const employeeId = normalizeText(member.employeeId)
  const employeeRef = db.collection('users').doc(restaurantId)
    .collection('employees').doc(employeeId)
  const profileRef = db.collection('users').doc(restaurantId)
    .collection('permissionProfiles').doc(member.permissionProfileId)
  const sessionRef = memberRef.collection('deviceSessions').doc(String(authTime))
  const [employeeSnapshot, profileSnapshot, sessionSnapshot] = await Promise.all([
    employeeRef.get(),
    profileRef.get(),
    sessionRef.get()
  ])
  const employee = employeeSnapshot.data()
  const profile = profileSnapshot.data()
  const session = sessionSnapshot.data()

  if (
    !employeeSnapshot.exists ||
    !isCurrentEmployee(employee) ||
    employee?.permissionProfileId !== member.permissionProfileId ||
    profile?.uprawnienia?.can_use_work_time !== true ||
    !sessionSnapshot.exists ||
    session?.status !== 'active' ||
    session?.authUid !== auth.uid ||
    session?.restaurantId !== restaurantId ||
    session?.employeeId !== employeeId ||
    Number(session?.authTime) !== authTime
  ) {
    throw createError(
      HttpsError,
      'permission-denied',
      'To konto lub urządzenie nie ma dostępu do Czasu pracy.',
      'work-time/device-or-permission-denied'
    )
  }

  return {
    restaurantId,
    authUid: auth.uid,
    employeeId,
    requiresEmployeeProfile: false,
    restaurantTimeZone: resolveRestaurantTimeZone(restaurant),
    restaurantName: normalizeText(restaurant?.name) || 'Restauracja',
    canManageTeamWorkTime:
      profile?.uprawnienia?.can_use_work_time === true &&
      profile?.uprawnienia?.can_manage_team_work_time === true,
    canCorrectWorkTime:
      profile?.uprawnienia?.can_use_work_time === true &&
      profile?.uprawnienia?.can_manage_team_work_time === true &&
      profile?.uprawnienia?.can_correct_work_time === true,
    canDisplayWorkTimeQr:
      profile?.uprawnienia?.can_use_work_time === true &&
      profile?.uprawnienia?.can_display_work_time_qr === true,
    canRegisterWorkTimeWithoutQr:
      profile?.uprawnienia?.can_use_work_time === true &&
      profile?.uprawnienia?.can_register_work_time_without_qr === true,
    actorType: 'employee',
    actorDisplayName: getEmployeeDisplayName(employee),
    deviceId: normalizeText(session.deviceId) || null,
    sessionId: String(authTime)
  }
}

const requireTeamManagement = ({ access, HttpsError }) => {
  if (!access.canManageTeamWorkTime) {
    throw createError(
      HttpsError,
      'permission-denied',
      'Nie masz uprawnienia do obecności zespołu.',
      'work-time/team-access-denied'
    )
  }
}

const requireCorrectionAccess = ({ access, HttpsError }) => {
  if (!access.canCorrectWorkTime) {
    throw createError(
      HttpsError,
      'permission-denied',
      'Nie masz uprawnienia do korygowania czasu pracy.',
      'work-time/correction-access-denied'
    )
  }
}

const serializeTargetEmployee = (employeeId, employee) => ({
  id: employeeId,
  imie: normalizeText(employee?.imie),
  nazwisko: normalizeText(employee?.nazwisko),
  aktywny: employee?.aktywny !== false,
  archived: employee?.archived === true,
  deletionPending: employee?.deletionPending === true
})

const requireEmployeeProfile = ({ access, HttpsError }) => {
  if (access.requiresEmployeeProfile || !access.employeeId) {
    throw createError(
      HttpsError,
      'failed-precondition',
      'Własna rejestracja czasu wymaga przypisanego profilu pracownika.',
      'work-time/employee-profile-required'
    )
  }
}

const createWorkTimeHandlers = ({
  db,
  HttpsError,
  now = () => Timestamp.now(),
  createEntryId = () => randomUUID()
}) => {
  const resolveTargetEmployee = async ({
    access,
    requestedEmployeeId,
    allowMissingForOwner = false
  }) => {
    const requestedId = normalizeText(requestedEmployeeId)
    const employeeId = requestedId || access.employeeId
    if (!employeeId) {
      if (allowMissingForOwner && access.requiresEmployeeProfile) return null
      throw createError(
        HttpsError,
        'invalid-argument',
        'Wybierz pracownika.',
        'work-time/target-required'
      )
    }
    const isSelf = Boolean(access.employeeId && employeeId === access.employeeId)
    if (!isSelf) requireTeamManagement({ access, HttpsError })

    const projectionSnapshot = await db.collection('users')
      .doc(access.restaurantId)
      .collection('scheduleEmployees')
      .doc(employeeId)
      .get()
    if (!projectionSnapshot.exists) {
      throw createError(
        HttpsError,
        'not-found',
        'Nie znaleziono pracownika w tej restauracji.',
        'work-time/target-not-found'
      )
    }
    const employee = serializeTargetEmployee(
      projectionSnapshot.id,
      projectionSnapshot.data()
    )
    return {
      ...employee,
      isSelf,
      canStart:
        employee.aktywny &&
        !employee.archived &&
        !employee.deletionPending
    }
  }

  const getOperationContext = async ({ request, allowMissingForOwner = false }) => {
    const access = await assertAccess({ request, db, HttpsError })
    const target = await resolveTargetEmployee({
      access,
      requestedEmployeeId: request.data?.employeeId,
      allowMissingForOwner
    })
    const managed = Boolean(target && !target.isSelf)
    return { access, target, managed }
  }

  const buildActor = ({ access, managed, reason }) => ({
    authUid: access.authUid,
    employeeId: access.employeeId,
    actorType: access.actorType,
    displayName: access.actorDisplayName,
    reason: managed ? reason : null
  })

  const buildCorrectionActor = access => ({
    authUid: access.authUid,
    employeeId: access.employeeId,
    actorType: access.actorType,
    displayName: access.actorDisplayName
  })

  const assertQrIssuerStillAuthorized = async ({
    transaction,
    access,
    qrDocument
  }) => {
    const issuerAuthUid = normalizeText(qrDocument?.issuedByAuthUid)
    if (!issuerAuthUid) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Kod QR nie jest już aktywny. Wyświetl nowy kod.',
        'work-time/qr-issuer-missing'
      )
    }
    if (qrDocument?.issuedByType === 'terminal') {
      const terminalId = normalizeText(qrDocument?.issuedByTerminalId)
      if (!terminalId) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Kod QR nie jest już aktywny. Wyświetl nowy kod.',
          'work-time/qr-terminal-missing'
        )
      }
      const terminalSnapshot = await transaction.get(
        db.collection('restaurants').doc(access.restaurantId)
          .collection('workTimeQrTerminals').doc(terminalId)
      )
      const terminal = terminalSnapshot.data()
      if (
        !terminalSnapshot.exists || terminal?.status !== 'active' ||
        terminal?.restaurantId !== access.restaurantId ||
        terminal?.authUid !== issuerAuthUid
      ) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Kod QR nie jest już aktywny. Wyświetl nowy kod.',
          'work-time/qr-terminal-revoked'
        )
      }
      return true
    }
    const issuerMemberRef = db.collection('restaurants')
      .doc(access.restaurantId)
      .collection('members')
      .doc(issuerAuthUid)
    const issuerMemberSnapshot = await transaction.get(issuerMemberRef)
    const issuerMember = issuerMemberSnapshot.data()
    if (
      !issuerMemberSnapshot.exists ||
      issuerMember?.status !== 'active' ||
      issuerMember?.restaurantId !== access.restaurantId ||
      issuerMember?.authUid !== issuerAuthUid
    ) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Kod QR nie jest już aktywny. Wyświetl nowy kod.',
        'work-time/qr-issuer-inactive'
      )
    }
    if (issuerMember.role === 'owner') return true
    if (
      issuerMember.role !== 'employee' ||
      !normalizeText(issuerMember.permissionProfileId)
    ) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Kod QR nie jest już aktywny. Wyświetl nowy kod.',
        'work-time/qr-issuer-denied'
      )
    }
    const issuerProfileSnapshot = await transaction.get(
      db.collection('users').doc(access.restaurantId)
        .collection('permissionProfiles')
        .doc(issuerMember.permissionProfileId)
    )
    const issuerPermissions = issuerProfileSnapshot.data()?.uprawnienia
    if (
      !issuerProfileSnapshot.exists ||
      issuerPermissions?.can_use_work_time !== true ||
      issuerPermissions?.can_display_work_time_qr !== true
    ) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Kod QR nie jest już aktywny. Wyświetl nowy kod.',
        'work-time/qr-issuer-denied'
      )
    }
    return true
  }

  const assertSelfRegistrationProof = async ({
    request,
    access,
    managed,
    transaction
  }) => {
    if (managed || access.canRegisterWorkTimeWithoutQr) return true
    if (!normalizeText(request.data?.qrCredential)) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Zeskanuj aktualny kod QR przed potwierdzeniem.',
        'work-time/qr-required'
      )
    }
    const parsed = parseWorkTimeQrPayload(request.data?.qrCredential, HttpsError)
    if (parsed.restaurantId !== access.restaurantId) {
      throw createError(
        HttpsError,
        'permission-denied',
        'Ten kod QR należy do innej restauracji.',
        'work-time/foreign-qr'
      )
    }
    const qrSnapshot = await transaction.get(
      db.collection('restaurants').doc(access.restaurantId)
        .collection('workTimeQrTokens').doc(parsed.tokenId)
    )
    const qrDocument = qrSnapshot.data()
    const expiresAtMillis = timestampMillis(qrDocument?.expiresAt)
    if (
      !qrSnapshot.exists ||
      qrDocument?.restaurantId !== access.restaurantId ||
      qrDocument?.status !== 'active' ||
      !Number.isFinite(expiresAtMillis) ||
      expiresAtMillis <= now().toMillis()
    ) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Kod QR wygasł. Zeskanuj aktualny kod.',
        'work-time/qr-expired'
      )
    }
    await assertQrIssuerStillAuthorized({
      transaction,
      access,
      qrDocument
    })
    return true
  }

  const getWorkTimeShortcutContext = async request => {
    const access = await assertAccess({ request, db, HttpsError })
    requireEmployeeProfile({ access, HttpsError })
    return {
      employeeId: access.employeeId,
      employeeName: access.actorDisplayName,
      restaurantName: access.restaurantName,
      canUseWorkTime: true,
      canDisplayWorkTimeQr: access.canDisplayWorkTimeQr,
      canRegisterWorkTimeWithoutQr: access.canRegisterWorkTimeWithoutQr
    }
  }

  const createWorkTimeQrCode = async request => {
    const access = await assertAccess({ request, db, HttpsError })
    if (!access.canDisplayWorkTimeQr) {
      throw createError(
        HttpsError,
        'permission-denied',
        'Nie masz uprawnienia do wyświetlania kodu QR.',
        'work-time/qr-display-denied'
      )
    }
    const issuedAt = now()
    const expiresAt = Timestamp.fromMillis(
      issuedAt.toMillis() + WORK_TIME_QR_LIFETIME_MS
    )
    const refreshAt = Timestamp.fromMillis(
      issuedAt.toMillis() + WORK_TIME_QR_REFRESH_AFTER_MS
    )
    const secret = randomBytes(32).toString('base64url')
    const tokenId = hashWorkTimeQrSecret(secret)
    await db.collection('restaurants').doc(access.restaurantId)
      .collection('workTimeQrTokens').doc(tokenId).create({
        schemaVersion: WORK_TIME_QR_VERSION,
        restaurantId: access.restaurantId,
        status: 'active',
        issuedByAuthUid: access.authUid,
        issuedByEmployeeId: access.employeeId,
        issuedAt,
        refreshAt,
        expiresAt
      })
    return {
      qrCredential: buildWorkTimeQrPayload({
        restaurantId: access.restaurantId,
        secret
      }),
      restaurantName: access.restaurantName,
      issuedAtMillis: issuedAt.toMillis(),
      refreshAtMillis: refreshAt.toMillis(),
      expiresAtMillis: expiresAt.toMillis()
    }
  }

  const validateHistoryRange = requestData => {
    const rangeStartMillis = Number(requestData?.rangeStartMillis)
    const rangeEndMillis = Number(requestData?.rangeEndMillis)
    if (
      requestData?.rangeStartMillis == null &&
      requestData?.rangeEndMillis == null
    ) {
      // Zgodność klienta etapów 2–3 podczas wdrożenia Functions przed Hostingiem.
      return { rangeStartMillis: 0, rangeEndMillis: 253402300799999 }
    }
    if (
      !Number.isFinite(rangeStartMillis) ||
      !Number.isFinite(rangeEndMillis) ||
      rangeEndMillis <= rangeStartMillis
    ) {
      throw createError(
        HttpsError,
        'invalid-argument',
        'Wybierz prawidłowy zakres historii.',
        'work-time/invalid-history-range'
      )
    }
    if (rangeEndMillis - rangeStartMillis > MAX_HISTORY_RANGE_MS) {
      throw createError(
        HttpsError,
        'invalid-argument',
        `Zakres historii nie może przekraczać ${MAX_HISTORY_RANGE_DAYS} dni.`,
        'work-time/history-range-too-large'
      )
    }
    return { rangeStartMillis, rangeEndMillis }
  }

  const loadBoundedEntries = async ({ refs, transaction = null }) => {
    const query = refs.entriesRef
      .orderBy(FieldPath.documentId())
      .limit(MAX_HISTORY_SCAN_ENTRIES + 1)
    const snapshot = transaction
      ? await transaction.get(query)
      : await query.get()
    if (snapshot.docs.length > MAX_HISTORY_SCAN_ENTRIES) {
      throw createError(
        HttpsError,
        'resource-exhausted',
        `Historia tej osoby przekracza limit ${MAX_HISTORY_SCAN_ENTRIES} wpisów. Skontaktuj się z administratorem.`,
        'work-time/history-entry-limit'
      )
    }
    return snapshot.docs
  }

  const entryEffectiveInterval = entry => ({
    start: effectiveStartedAt(entry),
    end: effectiveEndedAt(entry)
  })

  const intervalsOverlap = (first, second) => (
    first.start.toMillis() < (second.end?.toMillis?.() ?? Number.POSITIVE_INFINITY) &&
    second.start.toMillis() < (first.end?.toMillis?.() ?? Number.POSITIVE_INFINITY)
  )

  const assertNoOverlap = ({ documents, excludedEntryId, start, end }) => {
    const candidate = { start, end }
    const conflict = documents.find(documentSnapshot => {
      if (documentSnapshot.id === excludedEntryId) return false
      const entry = documentSnapshot.data()
      if (isCancelledEntry(entry)) return false
      const interval = entryEffectiveInterval(entry)
      return interval.start && intervalsOverlap(candidate, interval)
    })
    if (conflict) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Wybrane godziny nakładają się na inną obecność tej osoby.',
        'work-time/overlapping-entry'
      )
    }
  }

  const normalizeCorrectionTime = (value, label) => {
    const millis = Number(value)
    if (!Number.isFinite(millis)) {
      throw createError(
        HttpsError,
        'invalid-argument',
        `Podaj prawidłową wartość pola „${label}”.`,
        'work-time/invalid-correction-time'
      )
    }
    return Timestamp.fromMillis(Math.trunc(millis))
  }

  const listWorkTimeEmployees = async request => {
    const access = await assertAccess({ request, db, HttpsError })
    requireTeamManagement({ access, HttpsError })
    const snapshot = await db.collection('users')
      .doc(access.restaurantId)
      .collection('scheduleEmployees')
      .get()
    return {
      employees: snapshot.docs.map(documentSnapshot => (
        serializeTargetEmployee(documentSnapshot.id, documentSnapshot.data())
      )),
      ownEmployeeId: access.employeeId,
      restaurantTimeZone: access.restaurantTimeZone
    }
  }

  const listOpenWorkTimeEntries = async request => {
    const access = await assertAccess({ request, db, HttpsError })
    requireTeamManagement({ access, HttpsError })
    const calculatedAtMillis = now().toMillis()
    const statesSnapshot = await db.collection('restaurants')
      .doc(access.restaurantId)
      .collection('workTimeEmployees')
      .get()
    const openStates = statesSnapshot.docs
      .map(documentSnapshot => ({
        employeeId: documentSnapshot.id,
        openEntryId: normalizeText(documentSnapshot.data()?.openEntryId)
      }))
      .filter(item => item.openEntryId)

    const entries = (await Promise.all(openStates.map(async item => {
      const [employeeSnapshot, entrySnapshot] = await Promise.all([
        db.collection('users').doc(access.restaurantId)
          .collection('scheduleEmployees').doc(item.employeeId).get(),
        db.collection('restaurants').doc(access.restaurantId)
          .collection('workTimeEmployees').doc(item.employeeId)
          .collection('entries').doc(item.openEntryId).get()
      ])
      if (!employeeSnapshot.exists || !entrySnapshot.exists) return null
      const entry = entrySnapshot.data()
      if (effectiveEndedAt(entry) || isCancelledEntry(entry)) return null
      return {
        employee: serializeTargetEmployee(
          employeeSnapshot.id,
          employeeSnapshot.data()
        ),
        entry: serializeEntry(entrySnapshot.id, entry)
      }
    }))).filter(Boolean)

    return {
      entries,
      count: entries.length,
      calculatedAtMillis,
      restaurantTimeZone: access.restaurantTimeZone
    }
  }

  const getOwnWorkTimeState = async request => {
    const { access, target } = await getOperationContext({
      request,
      allowMissingForOwner: true
    })
    const calculatedAtMillis = now().toMillis()
    if (!target) {
      return {
        requiresEmployeeProfile: true,
        restaurantTimeZone: access.restaurantTimeZone,
        openEntry: null,
        employee: null,
        calculatedAtMillis
      }
    }
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    const stateSnapshot = await refs.employeeStateRef.get()
    const openEntryId = normalizeText(stateSnapshot.data()?.openEntryId)
    if (!openEntryId) {
      return {
        requiresEmployeeProfile: false,
        restaurantTimeZone: access.restaurantTimeZone,
        openEntry: null,
        employee: target,
        calculatedAtMillis
      }
    }
    const entrySnapshot = await refs.entriesRef.doc(openEntryId).get()
    if (
      !entrySnapshot.exists ||
      effectiveEndedAt(entrySnapshot.data()) ||
      isCancelledEntry(entrySnapshot.data())
    ) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Stan rejestracji wymaga sprawdzenia przez managera.',
        'work-time/inconsistent-open-entry'
      )
    }
    return {
      requiresEmployeeProfile: false,
      restaurantTimeZone: access.restaurantTimeZone,
      openEntry: serializeEntry(entrySnapshot.id, entrySnapshot.data()),
      employee: target,
      calculatedAtMillis
    }
  }

  const startOwnWorkTime = async request => {
    const { access, target, managed } = await getOperationContext({ request })
    if (!managed) requireEmployeeProfile({ access, HttpsError })
    if (!target.canStart) {
      throw createError(
        HttpsError,
        'failed-precondition',
        'Nie można rozpocząć pracy nieaktywnej lub zarchiwizowanej osoby.',
        'work-time/target-inactive'
      )
    }
    const legacyReason = managed && request.data?.description == null
      ? normalizeOptionalReason(request.data?.reason, HttpsError)
      : null
    const description = normalizeOptionalDescription(
      request.data?.description ?? request.data?.reason,
      HttpsError
    )
    const requestId = normalizeRequestId(request.data?.requestId, HttpsError)
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    return db.runTransaction(async transaction => {
      const operationRef = refs.operationsRef.doc(requestId)
      const [operationSnapshot, stateSnapshot] = await Promise.all([
        transaction.get(operationRef),
        transaction.get(refs.employeeStateRef)
      ])
      if (operationSnapshot.exists) {
        const operation = operationSnapshot.data()
        if (operation.action !== 'start') {
          throw createError(HttpsError, 'already-exists', 'To żądanie zostało już użyte.', 'work-time/request-id-reused')
        }
        const entrySnapshot = await transaction.get(refs.entriesRef.doc(operation.entryId))
        return { entry: serializeEntry(entrySnapshot.id, entrySnapshot.data()), repeated: true }
      }
      await assertSelfRegistrationProof({
        request,
        access,
        managed,
        transaction
      })
      const openEntryId = normalizeText(stateSnapshot.data()?.openEntryId)
      if (openEntryId) {
        throw createError(
          HttpsError,
          'already-exists',
          'Praca jest już rozpoczęta. Odśwież stan.',
          'work-time/already-open'
        )
      }
      const timestamp = now()
      const entryId = createEntryId()
      const entryRef = refs.entriesRef.doc(entryId)
      const entry = {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        restaurantId: access.restaurantId,
        employeeId: target.id,
        startedAt: timestamp,
        endedAt: null,
        registeredStartedAt: timestamp,
        registeredEndedAt: null,
        effectiveStartedAt: timestamp,
        effectiveEndedAt: null,
        durationMilliseconds: null,
        restaurantTimeZone: access.restaurantTimeZone,
        source: managed ? 'authorized_person' : 'self_device',
        sourceDeviceId: access.deviceId,
        sourceSessionId: access.sessionId,
        startedBy: buildActor({ access, managed, reason: legacyReason }),
        endedBy: null,
        description,
        scheduleAssignmentId: null,
        correctionState: 'none',
        revision: 0,
        startRequestId: requestId,
        createdAt: timestamp,
        updatedAt: timestamp
      }
      transaction.create(entryRef, entry)
      transaction.set(refs.employeeStateRef, {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        restaurantId: access.restaurantId,
        employeeId: target.id,
        openEntryId: entryId,
        updatedAt: timestamp
      })
      transaction.create(operationRef, {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        action: 'start',
        requestId,
        entryId,
        authUid: access.authUid,
        employeeId: target.id,
        actorEmployeeId: access.employeeId,
        completedAt: timestamp
      })
      return { entry: serializeEntry(entryId, entry), repeated: false }
    })
  }

  const endOwnWorkTime = async request => {
    const { access, target, managed } = await getOperationContext({ request })
    if (!managed) requireEmployeeProfile({ access, HttpsError })
    const reason = managed
      ? normalizeOptionalReason(request.data?.reason, HttpsError)
      : null
    const requestId = normalizeRequestId(request.data?.requestId, HttpsError)
    const entryId = normalizeEntryId(request.data?.entryId, HttpsError)
    const requestedRevision = request.data?.expectedRevision
    const expectedRevision = requestedRevision == null
      ? null
      : Number(requestedRevision)
    if (
      expectedRevision != null &&
      (!Number.isInteger(expectedRevision) || expectedRevision < 0)
    ) {
      throw createError(
        HttpsError,
        'invalid-argument',
        'Odśwież obecność przed jej zakończeniem.',
        'work-time/invalid-revision'
      )
    }
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    return db.runTransaction(async transaction => {
      const operationRef = refs.operationsRef.doc(requestId)
      const entryRef = refs.entriesRef.doc(entryId)
      const [operationSnapshot, stateSnapshot, entrySnapshot] = await Promise.all([
        transaction.get(operationRef),
        transaction.get(refs.employeeStateRef),
        transaction.get(entryRef)
      ])
      if (operationSnapshot.exists) {
        const operation = operationSnapshot.data()
        if (operation.action !== 'end' || operation.entryId !== entryId) {
          throw createError(HttpsError, 'already-exists', 'To żądanie zostało już użyte.', 'work-time/request-id-reused')
        }
        return { entry: serializeEntry(entrySnapshot.id, entrySnapshot.data()), repeated: true }
      }
      await assertSelfRegistrationProof({
        request,
        access,
        managed,
        transaction
      })
      if (
        !entrySnapshot.exists ||
        normalizeText(stateSnapshot.data()?.openEntryId) !== entryId ||
        effectiveEndedAt(entrySnapshot.data()) ||
        isCancelledEntry(entrySnapshot.data())
      ) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Ta obecność nie jest już aktualnie otwarta. Odśwież stan.',
          'work-time/stale-open-entry'
        )
      }
      const currentRevision = Number(entrySnapshot.data()?.revision) || 0
      if (expectedRevision != null && currentRevision !== expectedRevision) {
        throw createError(
          HttpsError,
          'aborted',
          'Obecność została w międzyczasie zmieniona. Odśwież listę.',
          'work-time/revision-conflict'
        )
      }
      const timestamp = now()
      const entry = entrySnapshot.data()
      const durationMilliseconds = Math.max(
        0,
        timestamp.toMillis() - effectiveStartedAt(entry).toMillis()
      )
      const updatedEntry = {
        ...entry,
        endedAt: timestamp,
        registeredEndedAt: timestamp,
        effectiveEndedAt: timestamp,
        durationMilliseconds,
        endedBy: buildActor({ access, managed, reason }),
        endRequestId: requestId,
        revision: (Number(entry.revision) || 0) + 1,
        updatedAt: timestamp
      }
      transaction.update(entryRef, {
        endedAt: timestamp,
        registeredEndedAt: timestamp,
        effectiveEndedAt: timestamp,
        durationMilliseconds,
        endedBy: updatedEntry.endedBy,
        endRequestId: requestId,
        revision: updatedEntry.revision,
        updatedAt: timestamp
      })
      transaction.update(refs.employeeStateRef, {
        openEntryId: null,
        updatedAt: timestamp
      })
      transaction.create(operationRef, {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        action: 'end',
        requestId,
        entryId,
        authUid: access.authUid,
        employeeId: target.id,
        actorEmployeeId: access.employeeId,
        completedAt: timestamp
      })
      return { entry: serializeEntry(entryId, updatedEntry), repeated: false }
    })
  }

  const correctWorkTimeEntry = async request => {
    const { access, target } = await getOperationContext({ request })
    requireCorrectionAccess({ access, HttpsError })
    const reason = normalizeOptionalReason(request.data?.reason, HttpsError)
    const description = normalizeOptionalDescription(
      request.data?.description,
      HttpsError
    )
    const requestId = normalizeRequestId(request.data?.requestId, HttpsError)
    const entryId = normalizeEntryId(request.data?.entryId, HttpsError)
    const expectedRevision = Number(request.data?.expectedRevision)
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
      throw createError(
        HttpsError,
        'invalid-argument',
        'Odśwież wpis przed zapisaniem korekty.',
        'work-time/invalid-revision'
      )
    }
    const newStart = normalizeCorrectionTime(
      request.data?.startedAtMillis,
      'Początek'
    )
    const newEnd = request.data?.endedAtMillis == null
      ? null
      : normalizeCorrectionTime(request.data.endedAtMillis, 'Koniec')
    const timestamp = now()
    if (
      newStart.toMillis() > timestamp.toMillis() ||
      (newEnd && (
        newEnd.toMillis() <= newStart.toMillis() ||
        newEnd.toMillis() > timestamp.toMillis()
      ))
    ) {
      throw createError(
        HttpsError,
        'invalid-argument',
        'Koniec musi być późniejszy od początku, a godziny nie mogą być z przyszłości.',
        'work-time/invalid-correction-interval'
      )
    }
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    return db.runTransaction(async transaction => {
      const operationRef = refs.operationsRef.doc(requestId)
      const entryRef = refs.entriesRef.doc(entryId)
      const correctionRef = entryRef.collection('corrections').doc(requestId)
      const [operationSnapshot, stateSnapshot, entrySnapshot, allDocuments] =
        await Promise.all([
          transaction.get(operationRef),
          transaction.get(refs.employeeStateRef),
          transaction.get(entryRef),
          loadBoundedEntries({ refs, transaction })
        ])
      if (operationSnapshot.exists) {
        const operation = operationSnapshot.data()
        if (operation.action !== 'correct' || operation.entryId !== entryId) {
          throw createError(
            HttpsError,
            'already-exists',
            'To żądanie zostało już użyte.',
            'work-time/request-id-reused'
          )
        }
        const stored = entrySnapshot.data()
        return {
          entry: serializeEntry(entrySnapshot.id, stored),
          repeated: true
        }
      }
      if (!entrySnapshot.exists) {
        throw createError(
          HttpsError,
          'not-found',
          'Nie znaleziono wpisu czasu pracy.',
          'work-time/entry-not-found'
        )
      }
      const entry = entrySnapshot.data()
      if (isCancelledEntry(entry)) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Anulowanego wpisu nie można korygować.',
          'work-time/cancelled-entry'
        )
      }
      const currentRevision = Number(entry.revision) || 0
      if (currentRevision !== expectedRevision) {
        throw createError(
          HttpsError,
          'aborted',
          'Wpis został w międzyczasie zmieniony. Odśwież historię.',
          'work-time/revision-conflict'
        )
      }
      const currentStart = effectiveStartedAt(entry)
      const currentEnd = effectiveEndedAt(entry)
      if (!currentStart) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Wpis nie ma prawidłowej godziny rozpoczęcia.',
          'work-time/inconsistent-entry'
        )
      }
      if (currentEnd && !newEnd) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Zakończonego wpisu nie można ponownie otworzyć.',
          'work-time/reopen-not-allowed'
        )
      }
      const currentDescription = normalizeText(entry.description) || null
      const timeChanged = currentStart.toMillis() !== newStart.toMillis() ||
        (currentEnd?.toMillis?.() ?? null) !== (newEnd?.toMillis?.() ?? null)
      const descriptionChanged = currentDescription !== description
      if (!timeChanged && !descriptionChanged) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Nie zmieniono godzin ani opisu wpisu.',
          'work-time/no-correction-change'
        )
      }
      if (timeChanged && !reason) {
        throw createError(
          HttpsError,
          'invalid-argument',
          `Podaj krótki powód (${MANAGED_REASON_MIN_LENGTH}–${MANAGED_REASON_MAX_LENGTH} znaków).`,
          'work-time/managed-reason-required'
        )
      }
      assertNoOverlap({
        documents: allDocuments,
        excludedEntryId: entryId,
        start: newStart,
        end: newEnd
      })
      const revision = currentRevision + 1
      const actor = buildCorrectionActor(access)
      const audit = {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        restaurantId: access.restaurantId,
        employeeId: target.id,
        entryId,
        revision,
        kind: !timeChanged
          ? 'description_update'
          : currentEnd || !newEnd
            ? 'correction'
            : 'complete_open_entry',
        reason: reason || null,
        author: actor,
        correctedAt: timestamp,
        before: {
          startedAt: currentStart,
          endedAt: currentEnd || null,
          description: currentDescription
        },
        after: { startedAt: newStart, endedAt: newEnd, description }
      }
      const durationMilliseconds = newEnd
        ? newEnd.toMillis() - newStart.toMillis()
        : null
      transaction.update(entryRef, {
        effectiveStartedAt: newStart,
        effectiveEndedAt: newEnd,
        durationMilliseconds,
        description,
        correctionState: 'corrected',
        revision,
        lastCorrectionAt: timestamp,
        updatedAt: timestamp
      })
      if (
        newEnd &&
        normalizeText(stateSnapshot.data()?.openEntryId) === entryId
      ) {
        transaction.set(refs.employeeStateRef, {
          schemaVersion: WORK_TIME_SCHEMA_VERSION,
          restaurantId: access.restaurantId,
          employeeId: target.id,
          openEntryId: null,
          updatedAt: timestamp
        }, { merge: true })
      }
      transaction.create(correctionRef, audit)
      transaction.create(operationRef, {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        action: 'correct',
        requestId,
        entryId,
        revision,
        authUid: access.authUid,
        employeeId: target.id,
        actorEmployeeId: access.employeeId,
        completedAt: timestamp
      })
      return {
        entry: serializeEntry(entryId, {
          ...entry,
          effectiveStartedAt: newStart,
          effectiveEndedAt: newEnd,
          durationMilliseconds,
          description,
          correctionState: 'corrected',
          revision
        }, [{ id: requestId, data: audit }]),
        repeated: false
      }
    })
  }

  const addMissingWorkTimeEntry = async request => {
    const { access, target } = await getOperationContext({ request })
    requireCorrectionAccess({ access, HttpsError })
    const legacyReason = request.data?.description == null
      ? normalizeOptionalReason(request.data?.reason, HttpsError)
      : null
    const description = normalizeOptionalDescription(
      request.data?.description ?? request.data?.reason,
      HttpsError
    )
    const requestId = normalizeRequestId(request.data?.requestId, HttpsError)
    const newStart = normalizeCorrectionTime(
      request.data?.startedAtMillis,
      'Początek'
    )
    const newEnd = normalizeCorrectionTime(
      request.data?.endedAtMillis,
      'Koniec'
    )
    const timestamp = now()
    if (
      newEnd.toMillis() <= newStart.toMillis() ||
      newStart.toMillis() > timestamp.toMillis() ||
      newEnd.toMillis() > timestamp.toMillis()
    ) {
      throw createError(
        HttpsError,
        'invalid-argument',
        'Koniec musi być późniejszy od początku, a godziny nie mogą być z przyszłości.',
        'work-time/invalid-correction-interval'
      )
    }
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    return db.runTransaction(async transaction => {
      const operationRef = refs.operationsRef.doc(requestId)
      const [operationSnapshot, allDocuments] = await Promise.all([
        transaction.get(operationRef),
        loadBoundedEntries({ refs, transaction })
      ])
      if (operationSnapshot.exists) {
        const operation = operationSnapshot.data()
        if (operation.action !== 'add-missing') {
          throw createError(
            HttpsError,
            'already-exists',
            'To żądanie zostało już użyte.',
            'work-time/request-id-reused'
          )
        }
        const storedSnapshot = await transaction.get(
          refs.entriesRef.doc(operation.entryId)
        )
        return {
          entry: serializeEntry(storedSnapshot.id, storedSnapshot.data()),
          repeated: true
        }
      }
      assertNoOverlap({
        documents: allDocuments,
        excludedEntryId: null,
        start: newStart,
        end: newEnd
      })
      const entryId = createEntryId()
      const entryRef = refs.entriesRef.doc(entryId)
      const correctionRef = entryRef.collection('corrections').doc(requestId)
      const actor = buildCorrectionActor(access)
      const durationMilliseconds = newEnd.toMillis() - newStart.toMillis()
      const entry = {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        restaurantId: access.restaurantId,
        employeeId: target.id,
        startedAt: newStart,
        endedAt: newEnd,
        registeredStartedAt: null,
        registeredEndedAt: null,
        effectiveStartedAt: newStart,
        effectiveEndedAt: newEnd,
        durationMilliseconds,
        restaurantTimeZone: access.restaurantTimeZone,
        source: 'manual_correction',
        sourceDeviceId: null,
        sourceSessionId: null,
        startedBy: null,
        endedBy: null,
        description,
        scheduleAssignmentId: null,
        correctionState: 'manual',
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
        lastCorrectionAt: timestamp
      }
      const audit = {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        restaurantId: access.restaurantId,
        employeeId: target.id,
        entryId,
        revision: 1,
        kind: 'manual_entry',
        reason: legacyReason,
        author: actor,
        correctedAt: timestamp,
        before: { startedAt: null, endedAt: null, description: null },
        after: { startedAt: newStart, endedAt: newEnd, description }
      }
      transaction.create(entryRef, entry)
      transaction.create(correctionRef, audit)
      transaction.create(operationRef, {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        action: 'add-missing',
        requestId,
        entryId,
        revision: 1,
        authUid: access.authUid,
        employeeId: target.id,
        actorEmployeeId: access.employeeId,
        completedAt: timestamp
      })
      return {
        entry: serializeEntry(entryId, entry, [{ id: requestId, data: audit }]),
        repeated: false
      }
    })
  }

  const cancelWorkTimeEntry = async request => {
    const { access, target } = await getOperationContext({ request })
    requireCorrectionAccess({ access, HttpsError })
    const reason = normalizeManagedReason(request.data?.reason, HttpsError)
    const requestId = normalizeRequestId(request.data?.requestId, HttpsError)
    const entryId = normalizeEntryId(request.data?.entryId, HttpsError)
    const expectedRevision = Number(request.data?.expectedRevision)
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) {
      throw createError(
        HttpsError,
        'invalid-argument',
        'Odśwież wpis przed jego anulowaniem.',
        'work-time/invalid-revision'
      )
    }
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    return db.runTransaction(async transaction => {
      const operationRef = refs.operationsRef.doc(requestId)
      const entryRef = refs.entriesRef.doc(entryId)
      const correctionRef = entryRef.collection('corrections').doc(requestId)
      const [operationSnapshot, stateSnapshot, entrySnapshot] = await Promise.all([
        transaction.get(operationRef),
        transaction.get(refs.employeeStateRef),
        transaction.get(entryRef)
      ])
      if (operationSnapshot.exists) {
        const operation = operationSnapshot.data()
        if (operation.action !== 'cancel' || operation.entryId !== entryId) {
          throw createError(
            HttpsError,
            'already-exists',
            'To żądanie zostało już użyte.',
            'work-time/request-id-reused'
          )
        }
        return {
          entry: serializeEntry(entrySnapshot.id, entrySnapshot.data()),
          repeated: true
        }
      }
      if (!entrySnapshot.exists) {
        throw createError(
          HttpsError,
          'not-found',
          'Nie znaleziono wpisu czasu pracy.',
          'work-time/entry-not-found'
        )
      }
      const entry = entrySnapshot.data()
      if (isCancelledEntry(entry)) {
        throw createError(
          HttpsError,
          'failed-precondition',
          'Ten wpis został już anulowany.',
          'work-time/already-cancelled'
        )
      }
      const currentRevision = Number(entry.revision) || 0
      if (currentRevision !== expectedRevision) {
        throw createError(
          HttpsError,
          'aborted',
          'Wpis został w międzyczasie zmieniony. Odśwież historię.',
          'work-time/revision-conflict'
        )
      }
      const timestamp = now()
      const revision = currentRevision + 1
      const actor = buildCorrectionActor(access)
      const cancellation = {
        author: actor,
        cancelledAt: timestamp,
        reason,
        revision
      }
      const currentStart = effectiveStartedAt(entry)
      const currentEnd = effectiveEndedAt(entry)
      const description = normalizeText(entry.description) || null
      const audit = {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        restaurantId: access.restaurantId,
        employeeId: target.id,
        entryId,
        revision,
        kind: 'cancel_entry',
        reason,
        author: actor,
        correctedAt: timestamp,
        before: {
          startedAt: currentStart,
          endedAt: currentEnd || null,
          description
        },
        after: {
          startedAt: currentStart,
          endedAt: currentEnd || null,
          description
        }
      }
      transaction.update(entryRef, {
        status: 'cancelled',
        cancellation,
        correctionState: 'cancelled',
        revision,
        lastCorrectionAt: timestamp,
        updatedAt: timestamp
      })
      if (normalizeText(stateSnapshot.data()?.openEntryId) === entryId) {
        transaction.set(refs.employeeStateRef, {
          schemaVersion: WORK_TIME_SCHEMA_VERSION,
          restaurantId: access.restaurantId,
          employeeId: target.id,
          openEntryId: null,
          updatedAt: timestamp
        }, { merge: true })
      }
      transaction.create(correctionRef, audit)
      transaction.create(operationRef, {
        schemaVersion: WORK_TIME_SCHEMA_VERSION,
        action: 'cancel',
        requestId,
        entryId,
        revision,
        authUid: access.authUid,
        employeeId: target.id,
        actorEmployeeId: access.employeeId,
        completedAt: timestamp
      })
      return {
        entry: serializeEntry(entryId, {
          ...entry,
          status: 'cancelled',
          cancellation,
          correctionState: 'cancelled',
          revision
        }, [{ id: requestId, data: audit }]),
        repeated: false
      }
    })
  }

  const listOwnWorkTimeHistory = async request => {
    const { access, target } = await getOperationContext({
      request,
      allowMissingForOwner: true
    })
    if (!target) {
      return {
        requiresEmployeeProfile: true,
        restaurantTimeZone: access.restaurantTimeZone,
        entries: [],
        nextCursor: null,
        employee: null,
        summary: null
      }
    }
    const refs = getWorkTimeRefs({
      db,
      restaurantId: access.restaurantId,
      employeeId: target.id
    })
    const { rangeStartMillis, rangeEndMillis } = validateHistoryRange(
      request.data
    )
    const requestedPageSize = Number(request.data?.pageSize)
    const pageSize = Number.isInteger(requestedPageSize)
      ? Math.min(MAX_HISTORY_PAGE_SIZE, Math.max(1, requestedPageSize))
      : DEFAULT_HISTORY_PAGE_SIZE
    const calculatedAt = now()
    const documents = await loadBoundedEntries({ refs })
    const matchingDocuments = documents
      .filter(documentSnapshot => {
        const entry = documentSnapshot.data()
        const interval = entryEffectiveInterval(entry)
        if (!interval.start) return false
        const effectiveEndMillis = interval.end?.toMillis?.() ??
          entry?.cancellation?.cancelledAt?.toMillis?.() ??
          calculatedAt.toMillis()
        return interval.start.toMillis() < rangeEndMillis &&
          effectiveEndMillis > rangeStartMillis
      })
      .sort((left, right) => {
        const startDifference = effectiveStartedAt(right.data()).toMillis() -
          effectiveStartedAt(left.data()).toMillis()
        return startDifference || right.id.localeCompare(left.id)
      })
    const cursorMillis = Number(request.data?.cursor?.effectiveStartedAtMillis)
    const cursorEntryId = normalizeText(request.data?.cursor?.entryId)
    const startIndex = Number.isFinite(cursorMillis) && ENTRY_ID_PATTERN.test(cursorEntryId)
      ? matchingDocuments.findIndex(documentSnapshot => (
          documentSnapshot.id === cursorEntryId &&
          effectiveStartedAt(documentSnapshot.data()).toMillis() === cursorMillis
        )) + 1
      : 0
    const safeStartIndex = Math.max(0, startIndex)
    const pageDocs = matchingDocuments.slice(
      safeStartIndex,
      safeStartIndex + pageSize
    )
    const hasMore = safeStartIndex + pageSize < matchingDocuments.length
    const lastDocument = pageDocs.at(-1)
    const correctionsByEntry = await Promise.all(pageDocs.map(async documentSnapshot => {
      const correctionSnapshot = await documentSnapshot.ref
        .collection('corrections')
        .orderBy('revision', 'asc')
        .get()
      return correctionSnapshot.docs.map(correction => ({
        id: correction.id,
        data: correction.data()
      }))
    }))
    let totalMilliseconds = 0
    let runningMilliseconds = 0
    let includesOpenEntry = false
    for (const documentSnapshot of matchingDocuments) {
      const entry = documentSnapshot.data()
      if (isCancelledEntry(entry)) continue
      const interval = entryEffectiveInterval(entry)
      const clippedStart = Math.max(rangeStartMillis, interval.start.toMillis())
      const openEnd = Math.min(calculatedAt.toMillis(), rangeEndMillis)
      const clippedEnd = Math.min(
        rangeEndMillis,
        interval.end?.toMillis?.() ?? openEnd
      )
      const duration = Math.max(0, clippedEnd - clippedStart)
      totalMilliseconds += duration
      if (!interval.end && duration > 0) {
        includesOpenEntry = true
        runningMilliseconds += duration
      }
    }
    return {
      requiresEmployeeProfile: false,
      restaurantTimeZone: access.restaurantTimeZone,
      employee: target,
      entries: pageDocs.map((documentSnapshot, index) => (
        serializeEntry(
          documentSnapshot.id,
          documentSnapshot.data(),
          correctionsByEntry[index]
        )
      )),
      summary: {
        rangeStartMillis,
        rangeEndMillis,
        calculatedAtMillis: calculatedAt.toMillis(),
        totalMilliseconds,
        runningMilliseconds,
        includesOpenEntry,
        matchingEntryCount: matchingDocuments.length
      },
      nextCursor: hasMore && lastDocument
        ? {
            effectiveStartedAtMillis:
              effectiveStartedAt(lastDocument.data()).toMillis(),
            entryId: lastDocument.id
          }
        : null
    }
  }

  return {
    getWorkTimeShortcutContext,
    createWorkTimeQrCode,
    listWorkTimeEmployees,
    listOpenWorkTimeEntries,
    getOwnWorkTimeState,
    startOwnWorkTime,
    endOwnWorkTime,
    listOwnWorkTimeHistory,
    correctWorkTimeEntry,
    addMissingWorkTimeEntry,
    cancelWorkTimeEntry
  }
}

module.exports = {
  DEFAULT_RESTAURANT_TIME_ZONE,
  WORK_TIME_SCHEMA_VERSION,
  MAX_HISTORY_RANGE_DAYS,
  MAX_HISTORY_SCAN_ENTRIES,
  WORK_TIME_QR_LIFETIME_MS,
  WORK_TIME_QR_REFRESH_AFTER_MS,
  buildWorkTimeQrPayload,
  hashWorkTimeQrSecret,
  parseWorkTimeQrPayload,
  createWorkTimeHandlers,
  resolveRestaurantTimeZone,
  serializeEntry
}
