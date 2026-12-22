'use strict'

const { createHash, randomBytes } = require('node:crypto')
const { Timestamp } = require('firebase-admin/firestore')

const TERMINAL_SCHEMA_VERSION = 1
const TERMINAL_PROTOCOL_VERSION = 1
const MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION = 1
const ACTIVATION_LIFETIME_MS = 10 * 60 * 1000
const QR_LIFETIME_MS = 2 * 60 * 1000
const QR_REFRESH_AFTER_MS = 90 * 1000
const TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS = 5 * 60 * 1000
const QR_PREFIX = 'gm-work-time'
const INSTALLATION_SECRET_PATTERN = /^[a-zA-Z0-9_-]{32,96}$/
const ACTIVATION_ID_PATTERN = /^[a-f0-9]{24}$/
const ACTIVATION_SECRET_PATTERN = /^[A-Z2-9]{20}$/

const text = value => String(value || '').trim()
const sha256 = value => createHash('sha256').update(String(value || ''), 'utf8').digest('hex')
const error = (HttpsError, code, message, reason) => new HttpsError(
  code,
  message,
  reason ? { reason } : undefined
)
const millis = value => value?.toMillis?.() ?? null
const terminalAuthUid = activationId => `work-time-terminal-${activationId}`
const buildQrPayload = ({ restaurantId, secret }) => `${QR_PREFIX}:1:${restaurantId}:${secret}`
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const randomActivationSecret = () => Array.from(randomBytes(20), byte => (
  alphabet[byte % alphabet.length]
)).join('')
const normalizeTerminalName = (value, HttpsError) => {
  const name = text(value)
  if (name.length < 2 || name.length > 80) {
    throw error(HttpsError, 'invalid-argument', 'Nazwa terminala musi mieć 2–80 znaków.', 'work-time-terminal/invalid-name')
  }
  return name
}
const parseActivationCode = (value, HttpsError) => {
  const normalized = text(value).replace(/\s+/g, '').toUpperCase()
  const [activationId = '', secret = '', ...extra] = normalized.split('.')
  if (extra.length || !ACTIVATION_ID_PATTERN.test(activationId.toLowerCase()) || !ACTIVATION_SECRET_PATTERN.test(secret)) {
    throw error(HttpsError, 'invalid-argument', 'Kod aktywacyjny jest nieprawidłowy lub wygasł.', 'work-time-terminal/invalid-activation-code')
  }
  return { activationId: activationId.toLowerCase(), secret }
}
const requireInstallationSecret = (value, HttpsError) => {
  const secret = text(value)
  if (!INSTALLATION_SECRET_PATTERN.test(secret)) {
    throw error(HttpsError, 'invalid-argument', 'Nie udało się rozpoznać tej instalacji terminala.', 'work-time-terminal/invalid-installation')
  }
  return secret
}
const requireSupportedProtocolVersion = (value, HttpsError) => {
  // Klienci wdrożeni przed wersjonowaniem nie wysyłali pola. Są protokołem v1.
  const version = value == null ? 1 : Number(value)
  if (
    !Number.isInteger(version) ||
    version < MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION ||
    version > TERMINAL_PROTOCOL_VERSION
  ) {
    throw error(
      HttpsError,
      'failed-precondition',
      'Ta wersja terminala nie jest już obsługiwana. Zaktualizuj aplikację.',
      'work-time-terminal/protocol-not-supported'
    )
  }
  return version
}
const protocolResponse = () => ({
  protocolVersion: TERMINAL_PROTOCOL_VERSION,
  minimumSupportedProtocolVersion: MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION
})
const shouldWriteTerminalLastSeen = ({ lastSeenAt, currentMillis }) => {
  const previousMillis = millis(lastSeenAt)
  return !Number.isFinite(previousMillis) ||
    currentMillis - previousMillis >= TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS
}
const isConditionalWriteConflict = caught => (
  caught?.code === 9 ||
  caught?.code === 'failed-precondition' ||
  caught?.code === 'aborted'
)

const isTerminalAuthPermissionError = caught => (
  caught?.code === 'auth/insufficient-permission'
)

const isCurrentEmployee = employee => Boolean(
  employee &&
  employee.aktywny !== false &&
  employee.archived !== true &&
  employee.deleted !== true
)

const deleteTerminalAuthUsers = async ({ auth, authUids = [] }) => {
  const failures = []
  for (const authUid of [...new Set(authUids.map(text).filter(Boolean))]) {
    try {
      await auth.deleteUser(authUid)
    } catch (caught) {
      if (caught?.code !== 'auth/user-not-found') {
        failures.push({ authUid, error: caught })
      }
    }
  }
  return failures
}

const terminalApprovalFailure = ({ caught, stage, HttpsError }) => {
  console.error('Nie udało się przygotować tożsamości terminala QR.', {
    stage,
    code: text(caught?.code) || 'unknown'
  })
  if (isTerminalAuthPermissionError(caught)) {
    return error(
      HttpsError,
      'failed-precondition',
      'Aktywacja terminali nie jest jeszcze poprawnie skonfigurowana. Spróbuj ponownie później.',
      'work-time-terminal/auth-runtime-not-configured'
    )
  }
  return error(
    HttpsError,
    'internal',
    'Nie udało się zatwierdzić terminala. Spróbuj ponownie.',
    'work-time-terminal/approval-failed'
  )
}

const createWorkTimeTerminalHandlers = ({ db, auth, HttpsError, now = () => Timestamp.now() }) => {
  const assertRestaurantAvailable = async restaurantId => {
    const [restaurant, block] = await Promise.all([
      db.collection('restaurants').doc(restaurantId).get(),
      db.collection('restaurantAccessBlocks').doc(restaurantId).get()
    ])
    if (!restaurant.exists || restaurant.data()?.status !== 'active' || block.exists) {
      throw error(HttpsError, 'permission-denied', 'Dostęp do restauracji jest obecnie zablokowany.', 'work-time-terminal/restaurant-denied')
    }
    return restaurant.data()
  }

  const assertTerminalManager = async request => {
    requireSupportedProtocolVersion(request.data?.protocolVersion, HttpsError)
    const authUid = text(request.auth?.uid)
    const restaurantId = text(request.data?.restaurantId)
    if (!authUid || request.auth?.token?.email_verified !== true) {
      throw error(HttpsError, 'unauthenticated', 'Zaloguj się ponownie.', 'work-time-terminal/owner-auth-required')
    }
    if (!restaurantId) {
      throw error(HttpsError, 'invalid-argument', 'Brakuje restauracji.', 'work-time-terminal/restaurant-required')
    }
    const restaurant = await assertRestaurantAvailable(restaurantId)
    const memberRef = db.collection('restaurants').doc(restaurantId).collection('members').doc(authUid)
    const member = await memberRef.get()
    const memberData = member.data()
    if (
      !member.exists || memberData?.status !== 'active' ||
      memberData?.authUid !== authUid || memberData?.restaurantId !== restaurantId
    ) {
      throw error(HttpsError, 'permission-denied', 'Nie masz uprawnienia do zarządzania terminalami QR.', 'work-time-terminal/manager-required')
    }
    if (memberData.role === 'owner' && restaurant?.ownerAuthUid === authUid) {
      return { restaurantId, authUid, restaurant, role: 'owner' }
    }
    const authTime = Number(request.auth?.token?.auth_time || 0)
    if (
      memberData.role !== 'employee' || !text(memberData.employeeId) ||
      !text(memberData.permissionProfileId) || !Number.isInteger(authTime) || authTime <= 0
    ) {
      throw error(HttpsError, 'permission-denied', 'Nie masz uprawnienia do zarządzania terminalami QR.', 'work-time-terminal/manager-required')
    }
    const [employee, profile, session] = await Promise.all([
      db.collection('users').doc(restaurantId).collection('employees').doc(memberData.employeeId).get(),
      db.collection('users').doc(restaurantId).collection('permissionProfiles').doc(memberData.permissionProfileId).get(),
      memberRef.collection('deviceSessions').doc(String(authTime)).get()
    ])
    const employeeData = employee.data()
    const profileData = profile.data()
    const sessionData = session.data()
    if (
      !employee.exists || !isCurrentEmployee(employeeData) ||
      employeeData?.permissionProfileId !== memberData.permissionProfileId ||
      profileData?.uprawnienia?.can_use_work_time !== true ||
      profileData?.uprawnienia?.can_manage_work_time_qr_terminals !== true ||
      !session.exists || sessionData?.status !== 'active' ||
      sessionData?.authUid !== authUid || sessionData?.restaurantId !== restaurantId ||
      sessionData?.employeeId !== memberData.employeeId || Number(sessionData?.authTime) !== authTime
    ) {
      throw error(HttpsError, 'permission-denied', 'Nie masz uprawnienia do zarządzania terminalami QR.', 'work-time-terminal/manager-required')
    }
    return { restaurantId, authUid, restaurant, role: 'employee', employeeId: memberData.employeeId }
  }

  const assertTerminal = async request => {
    const protocolVersion = requireSupportedProtocolVersion(
      request.data?.protocolVersion,
      HttpsError
    )
    const authUid = text(request.auth?.uid)
    const restaurantId = text(request.auth?.token?.restaurantId)
    const terminalId = text(request.auth?.token?.terminalId)
    if (!authUid || request.auth?.token?.workTimeTerminal !== true || !restaurantId || !terminalId) {
      throw error(HttpsError, 'unauthenticated', 'Terminal wymaga ponownej aktywacji.', 'work-time-terminal/auth-required')
    }
    const installationSecret = requireInstallationSecret(request.data?.installationSecret, HttpsError)
    const restaurant = await assertRestaurantAvailable(restaurantId)
    const ref = db.collection('restaurants').doc(restaurantId).collection('workTimeQrTerminals').doc(terminalId)
    const snapshot = await ref.get()
    const terminal = snapshot.data()
    if (
      !snapshot.exists || terminal?.status !== 'active' || terminal?.restaurantId !== restaurantId ||
      terminal?.authUid !== authUid || terminal?.installationSecretHash !== sha256(installationSecret)
    ) {
      throw error(HttpsError, 'permission-denied', 'Dostęp terminala został unieważniony.', 'work-time-terminal/access-revoked')
    }
    return {
      authUid,
      restaurantId,
      terminalId,
      terminal,
      terminalRef: ref,
      terminalUpdateTime: snapshot.updateTime,
      protocolVersion,
      restaurant
    }
  }

  const writeTerminalLastSeenIfDue = async ({ access, currentTime }) => {
    if (!shouldWriteTerminalLastSeen({
      lastSeenAt: access.terminal.lastSeenAt,
      currentMillis: currentTime.toMillis()
    })) return false

    try {
      await access.terminalRef.update({
        lastSeenAt: currentTime,
        updatedAt: currentTime
      }, {
        lastUpdateTime: access.terminalUpdateTime
      })
      return true
    } catch (caught) {
      // RĂłwnolegĹ‚e wywoĹ‚anie mogĹ‚o juĹĽ zapisaÄ‡ kontakt. Nie ponawiamy
      // telemetrii, aby utrzymaÄ‡ twardy limit jednego zapisu na piÄ™Ä‡ minut.
      if (isConditionalWriteConflict(caught)) return false
      throw caught
    }
  }

  const listWorkTimeQrTerminals = async request => {
    const manager = await assertTerminalManager(request)
    const [terminalsSnapshot, activationsSnapshot] = await Promise.all([
      db.collection('restaurants').doc(manager.restaurantId).collection('workTimeQrTerminals').get(),
      db.collection('workTimeTerminalActivations').where('restaurantId', '==', manager.restaurantId).get()
    ])
    const currentMillis = now().toMillis()
    return {
      ...protocolResponse(),
      terminals: terminalsSnapshot.docs.filter(document => (
        ['active', 'revoked'].includes(document.data()?.status)
      )).map(document => {
        const value = document.data()
        return {
          id: document.id,
          name: text(value.name),
          status: value.status === 'active' ? 'active' : 'revoked',
          activatedAtMillis: millis(value.activatedAt),
          lastSeenAtMillis: millis(value.lastSeenAt)
        }
      }).sort((a, b) => a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' })),
      pendingActivations: activationsSnapshot.docs.map(document => ({ id: document.id, ...document.data() }))
        .filter(value => ['created', 'awaiting_approval'].includes(value.status) && millis(value.expiresAt) > currentMillis)
        .map(value => ({
          id: value.id,
          terminalId: text(value.terminalId),
          name: text(value.name),
          status: value.status,
          expiresAtMillis: millis(value.expiresAt),
          claimedAtMillis: millis(value.claimedAt)
        }))
    }
  }

  const createWorkTimeQrTerminalActivation = async request => {
    const manager = await assertTerminalManager(request)
    const name = normalizeTerminalName(request.data?.name, HttpsError)
    const requestedTerminalId = text(request.data?.terminalId)
    let terminalId = requestedTerminalId || randomBytes(12).toString('hex')
    if (requestedTerminalId) {
      terminalId = requestedTerminalId
    }
    const activationId = randomBytes(12).toString('hex')
    const activationSecret = randomActivationSecret()
    const createdAt = now()
    const expiresAt = Timestamp.fromMillis(createdAt.toMillis() + ACTIVATION_LIFETIME_MS)
    const activationRef = db.collection('workTimeTerminalActivations').doc(activationId)
    const terminalRef = db.collection('restaurants').doc(manager.restaurantId)
      .collection('workTimeQrTerminals').doc(terminalId)
    await db.runTransaction(async transaction => {
      const current = await transaction.get(terminalRef)
      if (
        (requestedTerminalId && (!current.exists || current.data()?.status !== 'revoked')) ||
        (!requestedTerminalId && current.exists)
      ) {
        throw error(HttpsError, 'failed-precondition', 'Ponowna aktywacja jest dostępna tylko dla zablokowanego terminala.', 'work-time-terminal/not-revoked')
      }
      transaction.create(activationRef, {
        schemaVersion: TERMINAL_SCHEMA_VERSION,
        id: activationId,
        restaurantId: manager.restaurantId,
        terminalId,
        name,
        status: 'created',
        codeSecretHash: sha256(activationSecret),
        installationSecretHash: null,
        createdByAuthUid: manager.authUid,
        createdAt,
        expiresAt
      })
      if (requestedTerminalId) {
        transaction.update(terminalRef, {
          pendingActivationId: activationId,
          updatedAt: createdAt
        })
      }
    })
    return {
      ...protocolResponse(),
      activationId,
      terminalId,
      activationCode: `${activationId}.${activationSecret}`,
      expiresAtMillis: expiresAt.toMillis()
    }
  }

  const claimWorkTimeQrTerminalActivation = async request => {
    const protocolVersion = requireSupportedProtocolVersion(
      request.data?.protocolVersion,
      HttpsError
    )
    const parsed = parseActivationCode(request.data?.activationCode, HttpsError)
    const installationSecret = requireInstallationSecret(request.data?.installationSecret, HttpsError)
    const ref = db.collection('workTimeTerminalActivations').doc(parsed.activationId)
    let expiresAtMillis = null
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(ref)
      const value = snapshot.data()
      const installationHash = sha256(installationSecret)
      expiresAtMillis = millis(value?.expiresAt)
      if (
        !snapshot.exists || value?.codeSecretHash !== sha256(parsed.secret) ||
        !Number.isFinite(millis(value?.expiresAt)) || millis(value.expiresAt) <= now().toMillis()
      ) {
        throw error(HttpsError, 'failed-precondition', 'Kod aktywacyjny jest nieprawidłowy lub wygasł.', 'work-time-terminal/activation-unavailable')
      }
      if (value.status === 'awaiting_approval' && value.installationSecretHash === installationHash) {
        transaction.update(ref, { claimedProtocolVersion: protocolVersion })
        return
      }
      if (value.status !== 'created') {
        throw error(HttpsError, 'already-exists', 'Ten kod został już użyty na innym urządzeniu.', 'work-time-terminal/code-used')
      }
      transaction.update(ref, {
        status: 'awaiting_approval',
        installationSecretHash: installationHash,
        claimedProtocolVersion: protocolVersion,
        claimedAt: now()
      })
    })
    return {
      ...protocolResponse(),
      activationId: parsed.activationId,
      status: 'awaiting_approval',
      expiresAtMillis
    }
  }

  const approveWorkTimeQrTerminalActivation = async request => {
    const manager = await assertTerminalManager(request)
    const activationId = text(request.data?.activationId)
    const activationRef = db.collection('workTimeTerminalActivations').doc(activationId)
    const approvedActivationResult = async activation => {
      if (
        activation?.restaurantId !== manager.restaurantId ||
        activation?.status !== 'approved' ||
        !text(activation?.terminalId) ||
        !text(activation?.authUid)
      ) return null
      const terminal = await db.collection('restaurants').doc(manager.restaurantId)
        .collection('workTimeQrTerminals').doc(activation.terminalId).get()
      const value = terminal.data()
      if (
        !terminal.exists || value?.status !== 'active' ||
        value?.restaurantId !== manager.restaurantId ||
        value?.authUid !== activation.authUid ||
        value?.installationSecretHash !== activation.installationSecretHash
      ) return null
      return {
        ...protocolResponse(),
        terminalId: activation.terminalId,
        status: 'active',
        repeated: true
      }
    }
    const before = await activationRef.get()
    const activation = before.data()
    if (before.exists && activation?.status === 'approved') {
      const repeated = await approvedActivationResult(activation)
      if (repeated) return repeated
    }
    if (
      !before.exists || activation?.restaurantId !== manager.restaurantId || activation?.status !== 'awaiting_approval' ||
      millis(activation.expiresAt) <= now().toMillis() || !text(activation.installationSecretHash)
    ) {
      throw error(HttpsError, 'failed-precondition', 'Ta aktywacja nie oczekuje już na zatwierdzenie.', 'work-time-terminal/approval-unavailable')
    }
    const authUid = terminalAuthUid(activationId)
    try {
      await auth.createUser({ uid: authUid, displayName: `Terminal QR: ${activation.name}`, disabled: false })
    } catch (caught) {
      if (caught?.code !== 'auth/uid-already-exists') {
        throw terminalApprovalFailure({
          caught,
          stage: 'create-user',
          HttpsError
        })
      }
      try {
        await auth.updateUser(authUid, { disabled: false })
      } catch (updateError) {
        throw terminalApprovalFailure({
          caught: updateError,
          stage: 'enable-existing-user',
          HttpsError
        })
      }
    }
    try {
      await auth.setCustomUserClaims(authUid, {
        workTimeTerminal: true,
        restaurantId: manager.restaurantId,
        terminalId: activation.terminalId
      })
    } catch (caught) {
      throw terminalApprovalFailure({
        caught,
        stage: 'set-custom-claims',
        HttpsError
      })
    }
    const terminalRef = db.collection('restaurants').doc(manager.restaurantId).collection('workTimeQrTerminals').doc(activation.terminalId)
    const approvedAt = now()
    try {
      await db.runTransaction(async transaction => {
        const [fresh, currentTerminal] = await Promise.all([
          transaction.get(activationRef),
          transaction.get(terminalRef)
        ])
        const value = fresh.data()
        if (
          !fresh.exists || value?.restaurantId !== manager.restaurantId || value?.status !== 'awaiting_approval' ||
          currentTerminal.data()?.status === 'deleted' ||
          (
            text(currentTerminal.data()?.pendingActivationId) &&
            text(currentTerminal.data()?.pendingActivationId) !== activationId
          ) ||
          millis(value.expiresAt) <= approvedAt.toMillis()
        ) {
          throw error(HttpsError, 'failed-precondition', 'Ta aktywacja nie oczekuje już na zatwierdzenie.', 'work-time-terminal/approval-unavailable')
        }
        transaction.set(terminalRef, {
          schemaVersion: TERMINAL_SCHEMA_VERSION,
          id: value.terminalId,
          restaurantId: manager.restaurantId,
          name: value.name,
          status: 'active',
          authUid,
          installationSecretHash: value.installationSecretHash,
          activatedProtocolVersion:
            Number(value.claimedProtocolVersion) || MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION,
          activatedAt: approvedAt,
          lastSeenAt: null,
          updatedAt: approvedAt,
          revokedAt: null,
          revokedByAuthUid: null,
          pendingActivationId: null
        }, { merge: true })
        transaction.update(activationRef, { status: 'approved', approvedAt, approvedByAuthUid: manager.authUid, authUid })
      })
    } catch (caught) {
      const latest = await activationRef.get()
      const repeated = latest.exists
        ? await approvedActivationResult(latest.data())
        : null
      if (repeated) return repeated
      try {
        await auth.updateUser(authUid, { disabled: true })
        await auth.deleteUser(authUid)
      } catch (cleanupError) {
        if (cleanupError?.code !== 'auth/user-not-found') {
          console.error('Nie udało się posprzątać niezatwierdzonej tożsamości terminala.', {
            stage: 'approval-rollback',
            code: text(cleanupError?.code) || 'unknown',
            activationId
          })
        }
      }
      throw caught
    }
    return {
      ...protocolResponse(),
      terminalId: activation.terminalId,
      status: 'active'
    }
  }

  const getWorkTimeQrTerminalActivationStatus = async request => {
    requireSupportedProtocolVersion(request.data?.protocolVersion, HttpsError)
    const activationId = text(request.data?.activationId)
    const installationSecret = requireInstallationSecret(request.data?.installationSecret, HttpsError)
    const snapshot = await db.collection('workTimeTerminalActivations').doc(activationId).get()
    const value = snapshot.data()
    if (!snapshot.exists || value?.installationSecretHash !== sha256(installationSecret)) {
      throw error(HttpsError, 'permission-denied', 'Nie można sprawdzić tej aktywacji.', 'work-time-terminal/activation-access-denied')
    }
    if (millis(value.expiresAt) <= now().toMillis()) {
      return {
        ...protocolResponse(),
        status: 'expired',
        expiresAtMillis: millis(value.expiresAt)
      }
    }
    if (value.status !== 'approved') {
      return {
        ...protocolResponse(),
        status: value.status,
        expiresAtMillis: millis(value.expiresAt)
      }
    }
    const terminal = await db.collection('restaurants').doc(value.restaurantId)
      .collection('workTimeQrTerminals').doc(value.terminalId).get()
    if (
      !terminal.exists || terminal.data()?.status !== 'active' ||
      terminal.data()?.authUid !== value.authUid ||
      terminal.data()?.installationSecretHash !== sha256(installationSecret)
    ) {
      return { ...protocolResponse(), status: 'revoked' }
    }
    return {
      ...protocolResponse(),
      status: 'approved',
      customToken: await auth.createCustomToken(value.authUid),
      terminalId: value.terminalId,
      loginExpiresAtMillis: millis(value.expiresAt)
    }
  }

  const renameWorkTimeQrTerminal = async request => {
    const manager = await assertTerminalManager(request)
    const terminalId = text(request.data?.terminalId)
    const name = normalizeTerminalName(request.data?.name, HttpsError)
    const ref = db.collection('restaurants').doc(manager.restaurantId).collection('workTimeQrTerminals').doc(terminalId)
    const snapshot = await ref.get()
    if (!snapshot.exists || !['active', 'revoked'].includes(snapshot.data()?.status)) {
      throw error(HttpsError, 'not-found', 'Nie znaleziono terminala.', 'work-time-terminal/not-found')
    }
    await ref.update({ name, updatedAt: now() })
    return { ...protocolResponse(), terminalId, name }
  }

  const revokeWorkTimeQrTerminal = async request => {
    const manager = await assertTerminalManager(request)
    const terminalId = text(request.data?.terminalId)
    const ref = db.collection('restaurants').doc(manager.restaurantId).collection('workTimeQrTerminals').doc(terminalId)
    const snapshot = await ref.get()
    if (!snapshot.exists || !['active', 'revoked'].includes(snapshot.data()?.status)) {
      throw error(HttpsError, 'not-found', 'Nie znaleziono terminala.', 'work-time-terminal/not-found')
    }
    const authUid = text(snapshot.data()?.authUid)
    await ref.update({ status: 'revoked', revokedAt: now(), revokedByAuthUid: manager.authUid, updatedAt: now() })
    if (authUid) {
      try { await auth.updateUser(authUid, { disabled: true }) } catch (caught) {
        if (caught?.code !== 'auth/user-not-found') throw caught
      }
    }
    return { ...protocolResponse(), terminalId, status: 'revoked' }
  }

  const deleteWorkTimeQrTerminal = async request => {
    const manager = await assertTerminalManager(request)
    const terminalId = text(request.data?.terminalId)
    if (!terminalId) {
      throw error(HttpsError, 'invalid-argument', 'Brakuje terminala.', 'work-time-terminal/terminal-required')
    }
    const terminalRef = db.collection('restaurants').doc(manager.restaurantId)
      .collection('workTimeQrTerminals').doc(terminalId)
    const activations = await db.collection('workTimeTerminalActivations')
      .where('restaurantId', '==', manager.restaurantId).get()
    const activationRefs = activations.docs
      .filter(document => text(document.data()?.terminalId) === terminalId)
      .map(document => document.ref)
    const deletedAt = now()
    let cleanupUids = []
    let repeated = false

    await db.runTransaction(async transaction => {
      const terminalSnapshot = await transaction.get(terminalRef)
      const activationSnapshots = []
      for (const activationRef of activationRefs) {
        activationSnapshots.push(await transaction.get(activationRef))
      }
      const terminal = terminalSnapshot.data()
      const pendingActivationId = text(terminal?.pendingActivationId)
      if (
        pendingActivationId &&
        !activationRefs.some(ref => ref.id === pendingActivationId)
      ) {
        activationSnapshots.push(await transaction.get(
          db.collection('workTimeTerminalActivations').doc(pendingActivationId)
        ))
      }
      const matchingActivations = activationSnapshots.filter(snapshot => (
        snapshot.exists && text(snapshot.data()?.terminalId) === terminalId &&
        snapshot.data()?.restaurantId === manager.restaurantId
      ))
      if (!terminalSnapshot.exists && matchingActivations.length === 0) {
        throw error(HttpsError, 'not-found', 'Nie znaleziono terminala.', 'work-time-terminal/not-found')
      }
      if (terminalSnapshot.exists && terminal?.restaurantId !== manager.restaurantId) {
        throw error(HttpsError, 'permission-denied', 'Nie masz dostępu do tego terminala.', 'work-time-terminal/foreign-restaurant')
      }
      if (terminal?.status === 'deleted') {
        repeated = true
        cleanupUids = Array.isArray(terminal.authCleanupUids)
          ? terminal.authCleanupUids.map(text).filter(Boolean)
          : []
        return
      }

      cleanupUids = [...new Set([
        text(terminal?.authUid),
        ...matchingActivations.map(snapshot => text(snapshot.data()?.authUid)),
        ...matchingActivations
          .filter(snapshot => ['created', 'awaiting_approval'].includes(snapshot.data()?.status))
          .map(snapshot => terminalAuthUid(snapshot.id))
      ].filter(Boolean))]
      const name = text(terminal?.name) ||
        text(matchingActivations.find(snapshot => text(snapshot.data()?.name))?.data()?.name) ||
        'Usunięty terminal'
      transaction.set(terminalRef, {
        schemaVersion: TERMINAL_SCHEMA_VERSION,
        id: terminalId,
        restaurantId: manager.restaurantId,
        name,
        status: 'deleted',
        deletedAt,
        deletedByAuthUid: manager.authUid,
        authCleanupStatus: cleanupUids.length ? 'pending' : 'complete',
        authCleanupUids: cleanupUids,
        updatedAt: deletedAt
      })
      matchingActivations.forEach(snapshot => {
        if (['created', 'awaiting_approval'].includes(snapshot.data()?.status)) {
          transaction.update(snapshot.ref, {
            status: 'cancelled',
            cancelledAt: deletedAt,
            cancelledByAuthUid: manager.authUid,
            cancelReason: 'terminal_deleted'
          })
        }
      })
    })

    const cleanupFailures = await deleteTerminalAuthUsers({
      auth,
      authUids: cleanupUids
    })
    if (cleanupFailures.length) {
      await terminalRef.update({
        authCleanupStatus: 'pending',
        authCleanupErrorCode: text(cleanupFailures[0]?.error?.code) || 'unknown',
        updatedAt: now()
      })
      console.error('Nie udało się dokończyć sprzątania konta Auth usuniętego terminala.', {
        terminalId,
        restaurantId: manager.restaurantId,
        code: text(cleanupFailures[0]?.error?.code) || 'unknown'
      })
      throw error(
        HttpsError,
        'failed-precondition',
        'Terminal został unieważniony, ale sprzątanie techniczne nie zostało zakończone. Spróbuj ponownie.',
        'work-time-terminal/auth-cleanup-pending'
      )
    }
    if (cleanupUids.length || !repeated) {
      await terminalRef.update({
        authCleanupStatus: 'complete',
        authCleanupUids: [],
        authCleanupErrorCode: null,
        updatedAt: now()
      })
    }
    return { ...protocolResponse(), terminalId, status: 'deleted', repeated }
  }

  const getWorkTimeQrTerminalContext = async request => {
    const access = await assertTerminal(request)
    await writeTerminalLastSeenIfDue({ access, currentTime: now() })
    return {
      ...protocolResponse(),
      terminalId: access.terminalId,
      terminalName: text(access.terminal.name),
      restaurantName: text(access.restaurant.name) || 'Restauracja',
      status: 'active'
    }
  }

  const createWorkTimeTerminalQrCode = async request => {
    const access = await assertTerminal(request)
    const issuedAt = now()
    const expiresAt = Timestamp.fromMillis(issuedAt.toMillis() + QR_LIFETIME_MS)
    const refreshAt = Timestamp.fromMillis(issuedAt.toMillis() + QR_REFRESH_AFTER_MS)
    const secret = randomBytes(32).toString('base64url')
    const tokenId = sha256(secret)
    const tokenRef = db.collection('restaurants').doc(access.restaurantId)
      .collection('workTimeQrTokens').doc(tokenId)
    await db.runTransaction(async transaction => {
      const terminal = await transaction.get(access.terminalRef)
      const value = terminal.data()
      if (
        !terminal.exists || value?.status !== 'active' ||
        value?.restaurantId !== access.restaurantId || value?.authUid !== access.authUid ||
        value?.installationSecretHash !== access.terminal.installationSecretHash
      ) {
        throw error(HttpsError, 'permission-denied', 'Dostęp terminala został unieważniony.', 'work-time-terminal/access-revoked')
      }
      transaction.create(tokenRef, {
        schemaVersion: 1,
        restaurantId: access.restaurantId,
        status: 'active',
        issuedByType: 'terminal',
        issuedByAuthUid: access.authUid,
        issuedByTerminalId: access.terminalId,
        issuedByEmployeeId: null,
        issuedAt,
        refreshAt,
        expiresAt
      })
    })
    await writeTerminalLastSeenIfDue({ access, currentTime: issuedAt })
    return {
      ...protocolResponse(),
      qrCredential: buildQrPayload({ restaurantId: access.restaurantId, secret }),
      terminalName: text(access.terminal.name),
      restaurantName: text(access.restaurant.name) || 'Restauracja',
      issuedAtMillis: issuedAt.toMillis(),
      refreshAtMillis: refreshAt.toMillis(),
      expiresAtMillis: expiresAt.toMillis()
    }
  }

  return {
    listWorkTimeQrTerminals,
    createWorkTimeQrTerminalActivation,
    claimWorkTimeQrTerminalActivation,
    approveWorkTimeQrTerminalActivation,
    getWorkTimeQrTerminalActivationStatus,
    renameWorkTimeQrTerminal,
    revokeWorkTimeQrTerminal,
    deleteWorkTimeQrTerminal,
    getWorkTimeQrTerminalContext,
    createWorkTimeTerminalQrCode
  }
}

module.exports = {
  ACTIVATION_LIFETIME_MS,
  MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION,
  TERMINAL_PROTOCOL_VERSION,
  TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS,
  deleteTerminalAuthUsers,
  isTerminalAuthPermissionError,
  shouldWriteTerminalLastSeen,
  createWorkTimeTerminalHandlers
}
