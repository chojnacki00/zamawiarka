'use strict'

const { createHash, randomUUID } = require('node:crypto')
const {
  FieldValue,
  GeoPoint,
  Timestamp
} = require('firebase-admin/firestore')
const {
  EMPLOYEE_ACCESS_FIELDS,
  MODULE_DEFINITIONS,
  ZAMAWIARKA_STATE_FIELDS,
  buildModulePreview,
  buildSettingsModulePreview,
  backupUtf8ByteLength,
  canonicalize,
  createBackupFile,
  createModule,
  decodeFirestoreValue,
  encodeFirestoreValue,
  sanitizeModuleDocument,
  validateBackupFile,
  validateReferences
} = require('./backupDomain.js')
const {
  buildScheduleEmployeeProjection,
  withScheduleEmployeeFields
} = require('./scheduleEmployeeProjection.js')

const MAX_AUTH_AGE_SECONDS = 5 * 60
const LOCK_TTL_MS = 30 * 60 * 1000
const OPERATION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const OPERATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const RECOVERY_LEASE_MS = 2 * 60 * 1000
const WRITE_BATCH_SIZE = 300
const ACCESS_RESET_BATCH_SIZE = 180
const EMPLOYEE_ACCESS_RESET_CONFIRMATION_VERSION = 1
const TERMINAL_OPERATION_STATUSES = Object.freeze(['completed', 'rolled_back'])

const operationPurgeAfter = () => Timestamp.fromMillis(
  Date.now() + OPERATION_RETENTION_MS
)

const backupRecordSnapshotId = (moduleKey, recordId) => createHash('sha256')
  .update(`${moduleKey}\u0000${recordId}`)
  .digest('hex')

const automaticModuleKeys = () => Object.entries(MODULE_DEFINITIONS)
  .filter(([, definition]) => definition.restorePolicy === 'automatic')
  .map(([key]) => key)

const createBackupError = (HttpsError, code, message, details = undefined) => (
  new HttpsError(code, message, details)
)

const validateBackupForRequest = ({ backup, HttpsError }) => {
  try {
    return validateBackupFile(backup)
  } catch (error) {
    throw createBackupError(
      HttpsError,
      'invalid-argument',
      error.message,
      {
        reason: error.code || 'backup/invalid-file',
        details: error.details || []
      }
    )
  }
}

const getRestaurantRefs = (db, restaurantId) => ({
  restaurantRef: db.collection('restaurants').doc(restaurantId),
  userRef: db.collection('users').doc(restaurantId),
  memberRef: db.collection('restaurants').doc(restaurantId)
    .collection('members'),
  operationRef: operationId => db.collection('restaurants').doc(restaurantId)
    .collection('backupOperations').doc(operationId),
  lockRef: db.collection('restaurants').doc(restaurantId)
    .collection('backupControl').doc('restore')
})

const backupIncludesEmployees = incomingModules => (
  Boolean(incomingModules && Object.hasOwn(incomingModules, 'employees'))
)

const assertFreshOwner = async ({ request, db, HttpsError }) => {
  const auth = request.auth
  const restaurantId = String(request.data?.restaurantId || '').trim()
  if (!auth?.uid || !restaurantId) {
    throw createBackupError(
      HttpsError,
      'unauthenticated',
      'Zaloguj się ponownie przed użyciem kopii zapasowej.'
    )
  }
  if (auth.token?.email_verified !== true) {
    throw createBackupError(
      HttpsError,
      'permission-denied',
      'Konto właściciela musi mieć potwierdzony adres e-mail.'
    )
  }
  const authTime = Number(auth.token?.auth_time || 0)
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (!authTime || nowSeconds - authTime > MAX_AUTH_AGE_SECONDS) {
    throw createBackupError(
      HttpsError,
      'failed-precondition',
      'Potwierdź ponownie hasło właściciela przed tą operacją.',
      { reason: 'backup/recent-login-required' }
    )
  }
  const restaurantRef = db.collection('restaurants').doc(restaurantId)
  const [restaurantSnapshot, memberSnapshot] = await Promise.all([
    restaurantRef.get(),
    restaurantRef.collection('members').doc(auth.uid).get()
  ])
  if (!restaurantSnapshot.exists || restaurantSnapshot.data()?.status !== 'active') {
    throw createBackupError(
      HttpsError,
      'permission-denied',
      'Dostęp do restauracji jest obecnie zablokowany.',
      { reason: 'restaurant/suspended' }
    )
  }
  const member = memberSnapshot.data()
  if (!memberSnapshot.exists ||
    member?.role !== 'owner' ||
    member?.status !== 'active' ||
    member?.authUid !== auth.uid ||
    member?.restaurantId !== restaurantId) {
    throw createBackupError(
      HttpsError,
      'permission-denied',
      'Kopię może utworzyć lub przywrócić wyłącznie aktywny właściciel restauracji.'
    )
  }
  return { restaurantId, authUid: auth.uid }
}

const decodeRecordData = (db, data) => decodeFirestoreValue(data, {
  timestamp: (seconds, nanoseconds) => new Timestamp(seconds, nanoseconds),
  date: value => new Date(value),
  bytes: value => Buffer.from(value, 'base64'),
  geopoint: (latitude, longitude) => new GeoPoint(latitude, longitude),
  reference: path => db.doc(path)
})

const getSettingsRecord = snapshot => {
  const current = snapshot.exists ? snapshot.data() : {}
  const selected = Object.fromEntries(
    ZAMAWIARKA_STATE_FIELDS
      .filter(field => Object.hasOwn(current, field))
      .map(field => [field, encodeFirestoreValue(current[field])])
  )
  return { id: 'state', data: selected }
}

const snapshotToRecord = (moduleKey, snapshot) => {
  const sanitized = sanitizeModuleDocument(moduleKey, snapshot.data())
  // Identyfikator ścieżki jest jedynym źródłem identyfikatora rekordu w
  // formacie kopii. Starsze dokumenty często powtarzają go w polu `id`, ale
  // nie może ono sterować ścieżką docelową podczas przywracania.
  const { id: ignoredEmbeddedId, ...data } = sanitized
  return {
    id: snapshot.id,
    data: encodeFirestoreValue(data)
  }
}

const loadExportModule = async ({ db, restaurantId, moduleKey }) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  const userRef = db.collection('users').doc(restaurantId)
  if (definition.kind === 'settings') {
    const snapshot = await userRef.collection('app').doc('state').get()
    return createModule({
      key: moduleKey,
      sourceCollection: 'app/state:selected-fields',
      records: [getSettingsRecord(snapshot)]
    })
  }
  const snapshot = await userRef.collection(definition.collection).get()
  return createModule({
    key: moduleKey,
    sourceCollection: definition.collection,
    records: snapshot.docs
      .map(document => snapshotToRecord(moduleKey, document))
      .sort((first, second) => first.id.localeCompare(second.id))
  })
}

const loadExportModules = async ({ db, restaurantId, moduleKeys }) => {
  const entries = await Promise.all(moduleKeys.map(async moduleKey => [
    moduleKey,
    await loadExportModule({ db, restaurantId, moduleKey })
  ]))
  return Object.fromEntries(entries)
}

const currentRecordsForModule = async ({ db, restaurantId, moduleKey }) => {
  const module = await loadExportModule({ db, restaurantId, moduleKey })
  return module.records
}

const fingerprintModules = modules => createHash('sha256')
  .update(canonicalize(modules))
  .digest('hex')

const finalModulesForReferenceCheck = async ({
  db,
  restaurantId,
  incomingModules
}) => {
  const moduleKeys = automaticModuleKeys()
  const currentModules = await loadExportModules({
    db,
    restaurantId,
    moduleKeys
  })
  return Object.fromEntries(moduleKeys.map(moduleKey => [
    moduleKey,
    incomingModules[moduleKey] || currentModules[moduleKey]
  ]))
}

const loadMemberEmployeeIds = async ({ db, restaurantId }) => {
  const snapshot = await db.collection('restaurants').doc(restaurantId)
    .collection('members').get()
  return new Set(snapshot.docs
    .map(document => String(document.data()?.employeeId || '').trim())
    .filter(Boolean))
}

const containsExcludedField = (value, excludedFields) => {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) {
    return value.some(item => containsExcludedField(item, excludedFields))
  }
  return Object.entries(value).some(([key, nested]) => (
    excludedFields.includes(key) || containsExcludedField(nested, excludedFields)
  ))
}

const moduleDocumentHasExcludedData = (moduleKey, data) => {
  const excludedFields = MODULE_DEFINITIONS[moduleKey]?.strippedFields || []
  return excludedFields.length > 0 &&
    containsExcludedField(data, excludedFields)
}

const loadRawDocumentsById = async ({ db, restaurantId, moduleKey }) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  if (definition.kind !== 'collection') return new Map()
  const snapshot = await db.collection('users').doc(restaurantId)
    .collection(definition.collection).get()
  return new Map(snapshot.docs.map(document => [document.id, document.data()]))
}

const buildPreview = async ({ db, restaurantId, backup }) => {
  const moduleEntries = []
  const conflicts = []
  const currentForFingerprint = {}

  for (const [moduleKey, incomingModule] of Object.entries(backup.modules)) {
    if (MODULE_DEFINITIONS[moduleKey].restorePolicy === 'manual') {
      moduleEntries.push({
        moduleKey,
        label: MODULE_DEFINITIONS[moduleKey].label,
        restorePolicy: 'manual',
        incomingCount: incomingModule.recordCount,
        currentCount: null,
        added: [],
        changed: [],
        deleted: [],
        unchanged: [],
        requiresDeletionConfirmation: false,
        note: 'Definicje są w kopii wyłącznie informacyjnie i nie zostaną zastosowane.'
      })
      continue
    }
    const currentRecords = await currentRecordsForModule({
      db,
      restaurantId,
      moduleKey
    })
    currentForFingerprint[moduleKey] = currentRecords
    const preview = moduleKey === 'zamawiarkaSettings'
      ? buildSettingsModulePreview({ incomingModule, currentRecords })
      : buildModulePreview({
          moduleKey,
          incomingModule,
          currentRecords
        })
    if (
      moduleKey !== 'employees' &&
      MODULE_DEFINITIONS[moduleKey].strippedFields?.length &&
      preview.deleted.length
    ) {
      const rawDocuments = await loadRawDocumentsById({
        db, restaurantId, moduleKey
      })
      preview.deleted.forEach(id => {
        if (moduleDocumentHasExcludedData(moduleKey, rawDocuments.get(id))) {
          conflicts.push(
            `Rekord „${id}” w module „${MODULE_DEFINITIONS[moduleKey].label}” ` +
            'zawiera dane wyłączone z kopii i nie może zostać automatycznie usunięty.'
          )
        }
      })
    }
    moduleEntries.push(preview)
  }

  const finalModules = await finalModulesForReferenceCheck({
    db,
    restaurantId,
    incomingModules: backup.modules
  })
  conflicts.push(...validateReferences(finalModules))

  const knownModuleKeys = new Set(Object.keys(backup.modules))
  const untouched = Object.entries(MODULE_DEFINITIONS)
    .filter(([key]) => !knownModuleKeys.has(key))
    .map(([moduleKey, definition]) => ({
      moduleKey,
      label: definition.label
    }))

  return {
    modules: moduleEntries,
    untouched,
    conflicts: [...new Set(conflicts)],
    targetFingerprint: fingerprintModules(currentForFingerprint),
    hasDeletions: moduleEntries.some(module => (
      module.restorePolicy === 'automatic' && module.deleted.length > 0
    )),
    requiresEmployeeAccessReset: backupIncludesEmployees(backup.modules),
    canRestore: conflicts.length === 0
  }
}

const updateOperation = (operationRef, data) => operationRef.set({
  ...data,
  updatedAt: FieldValue.serverTimestamp()
}, { merge: true })

const assertLease = ({
  lockSnapshot,
  operationSnapshot,
  operationId,
  token,
  phase
}) => {
  const lock = lockSnapshot.data()
  const operation = operationSnapshot.data()
  const operationTokenField = phase === 'restore'
    ? 'executionToken'
    : 'recoveryToken'
  if (!lockSnapshot.exists || !operationSnapshot.exists ||
    lock?.operationId !== operationId ||
    lock?.phase !== phase ||
    lock?.token !== token ||
    operation?.[operationTokenField] !== token) {
    const error = new Error(
      phase === 'restore'
        ? 'Operacja przywracania utraciła blokadę. Dalszy zapis został zatrzymany.'
        : 'Próba odzyskania utraciła blokadę. Można ją bezpiecznie ponowić.'
    )
    error.code = 'backup/lease-lost'
    throw error
  }
  return { lock, operation }
}

const guardedOperationTransaction = async ({
  db,
  refs,
  operationRef,
  operationId,
  token,
  phase,
  callback
}) => db.runTransaction(async transaction => {
  const [lockSnapshot, operationSnapshot] = await Promise.all([
    transaction.get(refs.lockRef),
    transaction.get(operationRef)
  ])
  const state = assertLease({
    lockSnapshot,
    operationSnapshot,
    operationId,
    token,
    phase
  })
  return callback({ transaction, ...state })
})

const acquireRestoreLock = async ({
  db,
  refs,
  operationRef,
  operationId,
  authUid,
  backupDigest,
  targetFingerprint,
  requiresEmployeeAccessReset,
  HttpsError
}) => {
  const token = randomUUID()
  await db.runTransaction(async transaction => {
    const [restaurantSnapshot, lockSnapshot, operationSnapshot] = await Promise.all([
      transaction.get(refs.restaurantRef),
      transaction.get(refs.lockRef),
      transaction.get(operationRef)
    ])
    if (!restaurantSnapshot.exists || restaurantSnapshot.data()?.status !== 'active') {
      throw createBackupError(
        HttpsError,
        'permission-denied',
        'Restauracja została zablokowana. Przywracanie nie zostało rozpoczęte.',
        { reason: 'restaurant/suspended' }
      )
    }
    if (lockSnapshot.exists) {
      throw createBackupError(
        HttpsError,
        'aborted',
        'Istnieje niedokończone przywracanie. Najpierw sprawdź i odzyskaj jego stan.',
        { reason: 'backup/recovery-required' }
      )
    }
    if (!operationSnapshot.exists || operationSnapshot.data()?.status !== 'previewed') {
      throw createBackupError(
        HttpsError,
        'failed-precondition',
        'Podsumowanie tej operacji wygasło. Wczytaj plik ponownie.'
      )
    }
    const operation = operationSnapshot.data()
    if (operation.backupDigest !== backupDigest ||
      operation.targetFingerprint !== targetFingerprint ||
      operation.employeeAccessResetRequired !== requiresEmployeeAccessReset) {
      throw createBackupError(
        HttpsError,
        'aborted',
        'Dane zmieniły się od przygotowania podsumowania. Wczytaj plik ponownie.'
      )
    }
    transaction.set(refs.lockRef, {
      operationId,
      authUid,
      phase: 'restore',
      token,
      status: 'running',
      employeeAccessResetInProgress: requiresEmployeeAccessReset,
      employeeAccessResetStarted: false,
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS)
    }, { merge: false })
    if (requiresEmployeeAccessReset) {
      transaction.update(refs.memberRef.doc(authUid), {
        employeeAccessResetInProgress: true,
        employeeAccessResetOperationId: operationId
      })
    }
    transaction.update(operationRef, {
      status: 'snapshotting',
      executionToken: token,
      recoveryToken: FieldValue.delete(),
      rollbackCursor: FieldValue.delete(),
      rollbackVerifyCursor: FieldValue.delete(),
      rollbackProgress: 0,
      rollbackVerified: 0,
      employeeAccessResetStarted: false,
      employeeAccessResetInProgress: requiresEmployeeAccessReset,
      employeeAccessResetStatus: requiresEmployeeAccessReset
        ? 'pending'
        : 'not-required',
      startedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    })
  })
  return token
}

const loadRawModuleState = async ({ db, restaurantId, moduleKey }) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  const userRef = db.collection('users').doc(restaurantId)
  if (definition.kind === 'settings') {
    const ref = userRef.collection('app').doc('state')
    const snapshot = await ref.get()
    return [{
      id: 'state',
      ref,
      exists: snapshot.exists,
      data: snapshot.exists
        ? Object.fromEntries(ZAMAWIARKA_STATE_FIELDS
            .filter(field => Object.hasOwn(snapshot.data(), field))
            .map(field => [field, snapshot.data()[field]]))
        : {}
    }]
  }
  const snapshot = await userRef.collection(definition.collection).get()
  return snapshot.docs.map(document => ({
    id: document.id,
    ref: document.ref,
    exists: true,
    data: (() => {
      const sanitized = sanitizeModuleDocument(moduleKey, document.data())
      const { id: ignoredEmbeddedId, ...data } = sanitized
      return data
    })()
  }))
}

const persistBeforeState = async ({
  db,
  restaurantId,
  refs,
  operationRef,
  operationId,
  token,
  incomingModules
}) => {
  const beforeRecords = []
  for (const [moduleKey, incomingModule] of Object.entries(incomingModules)) {
    if (MODULE_DEFINITIONS[moduleKey].restorePolicy !== 'automatic') continue
    const current = await loadRawModuleState({ db, restaurantId, moduleKey })
    const byId = new Map(current.map(record => [record.id, record]))
    incomingModule.records.forEach(record => {
      if (!byId.has(record.id)) {
        byId.set(record.id, {
          id: record.id,
          exists: false,
          data: null
        })
      }
    })
    byId.forEach(record => beforeRecords.push({
      moduleKey,
      recordId: record.id,
      existed: record.exists,
      data: record.data
    }))
  }

  await guardedOperationTransaction({
    db, refs, operationRef, operationId, token, phase: 'restore',
    callback: ({ transaction, operation }) => {
      transaction.update(operationRef, {
        status: 'snapshotting',
        snapshotProgress: 0,
        snapshotCount: beforeRecords.length,
        updatedAt: FieldValue.serverTimestamp()
      })
    }
  })
  for (let offset = 0; offset < beforeRecords.length; offset += WRITE_BATCH_SIZE) {
    const chunk = beforeRecords.slice(offset, offset + WRITE_BATCH_SIZE)
    await guardedOperationTransaction({
      db, refs, operationRef, operationId, token, phase: 'restore',
      callback: ({ transaction }) => {
        chunk.forEach(record => {
          const snapshotRef = operationRef.collection('beforeDocuments').doc(
            backupRecordSnapshotId(record.moduleKey, record.recordId)
          )
          transaction.set(snapshotRef, record, { merge: false })
        })
        transaction.update(operationRef, {
          snapshotProgress: Math.min(offset + chunk.length, beforeRecords.length),
          snapshotCount: beforeRecords.length,
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
  }
  await guardedOperationTransaction({
    db, refs, operationRef, operationId, token, phase: 'restore',
    callback: ({ transaction }) => {
      transaction.update(operationRef, {
        status: 'snapshot_complete',
        snapshotProgress: beforeRecords.length,
        snapshotCount: beforeRecords.length,
        updatedAt: FieldValue.serverTimestamp()
      })
    }
  })
  return beforeRecords.length
}

const buildTargetDocumentRef = ({ db, restaurantId, moduleKey, recordId }) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  const userRef = db.collection('users').doc(restaurantId)
  if (definition.kind === 'settings') {
    return userRef.collection('app').doc('state')
  }
  return userRef.collection(definition.collection).doc(recordId)
}

const isMergeableObject = value => value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype

const preserveExcludedFields = ({ incoming, current, excludedFields }) => {
  if (Array.isArray(incoming) && Array.isArray(current)) {
    return incoming.map((item, index) => preserveExcludedFields({
      incoming: item,
      current: current[index],
      excludedFields
    }))
  }
  if (!isMergeableObject(incoming) || !isMergeableObject(current)) {
    return incoming
  }
  const result = { ...incoming }
  Object.entries(current).forEach(([key, value]) => {
    if (excludedFields.includes(key)) result[key] = value
    else if (Object.hasOwn(result, key)) {
      result[key] = preserveExcludedFields({
        incoming: result[key],
        current: value,
        excludedFields
      })
    }
  })
  return result
}

const withoutEmbeddedId = value => {
  const { id: ignoredEmbeddedId, ...data } = value || {}
  return data
}

const buildScopedDocumentPatch = ({
  moduleKey,
  desiredData,
  currentData,
  recordId,
  hasMembership = false
}) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  let desired = { ...(desiredData || {}) }
  if (definition.restoreDocumentIdField) desired.id = recordId
  desired = preserveExcludedFields({
    incoming: desired,
    current: currentData || {},
    excludedFields: definition.strippedFields || []
  })
  if (moduleKey === 'employees' && hasMembership && currentData) {
    ['aktywny', 'archived', 'deletionPending'].forEach(field => {
      if (Object.hasOwn(currentData, field)) desired[field] = currentData[field]
    })
  }
  const currentBusiness = withoutEmbeddedId(
    sanitizeModuleDocument(moduleKey, currentData || {})
  )
  const desiredBusiness = withoutEmbeddedId(
    sanitizeModuleDocument(moduleKey, desired)
  )
  const patch = { ...desired }
  Object.keys(currentBusiness).forEach(field => {
    if (!Object.hasOwn(desiredBusiness, field) &&
      !Object.hasOwn(desired, field)) {
      patch[field] = FieldValue.delete()
    }
  })
  return patch
}

const scheduleEmployeeRef = ({ db, restaurantId, employeeId }) => (
  db.collection('users').doc(restaurantId)
    .collection('scheduleEmployees').doc(employeeId)
)

const buildEmployeeRestoreWrite = ({
  desiredData,
  currentData,
  recordId,
  hasMembership = false,
  resetAccess = false
}) => {
  const patch = buildScopedDocumentPatch({
    moduleKey: 'employees',
    desiredData,
    currentData,
    recordId,
    hasMembership: resetAccess ? false : hasMembership
  })
  if (resetAccess) {
    EMPLOYEE_ACCESS_FIELDS.forEach(field => {
      patch[field] = FieldValue.delete()
    })
  }
  const source = resetAccess
    ? { ...(desiredData || {}), id: recordId }
    : preserveEmployeeAccess({
        incoming: { ...(desiredData || {}), id: recordId },
        current: currentData || {},
        hasMembership
      })
  const withDerivedFields = withScheduleEmployeeFields(source)
  const updatedAt = desiredData?.updatedAt ??
    currentData?.updatedAt ?? Timestamp.now()
  patch.schedulePositionIds = withDerivedFields.schedulePositionIds
  patch.scheduleCompetencyStars = withDerivedFields.scheduleCompetencyStars
  patch.updatedAt = updatedAt
  return {
    patch,
    replacement: {
      ...(desiredData || {}),
      id: recordId,
      schedulePositionIds: withDerivedFields.schedulePositionIds,
      scheduleCompetencyStars: withDerivedFields.scheduleCompetencyStars,
      updatedAt
    },
    projection: buildScheduleEmployeeProjection(
      { ...withDerivedFields, updatedAt },
      recordId,
      { updatedAt }
    )
  }
}

const applySettingsPatch = ({ transaction, ref, desiredData, currentData }) => {
  const update = { ...(desiredData || {}) }
  ZAMAWIARKA_STATE_FIELDS.forEach(field => {
    if (!Object.hasOwn(desiredData || {}, field) &&
      Object.hasOwn(currentData || {}, field)) {
      update[field] = FieldValue.delete()
    }
  })
  transaction.set(ref, update, { merge: true })
}

// Zachowane wyłącznie dla starszej, nieużywanej ścieżki zgodnościowej poniżej.
// Bieżący import korzysta z buildScopedDocumentPatch i transakcyjnego fencing.
const preserveEmployeeAccess = ({ incoming, current, hasMembership }) => {
  const result = preserveExcludedFields({
    incoming: incoming || {},
    current: current || {},
    excludedFields: MODULE_DEFINITIONS.employees.strippedFields || []
  })
  if (hasMembership && current) {
    ['aktywny', 'archived', 'deletionPending'].forEach(field => {
      if (Object.hasOwn(current, field)) result[field] = current[field]
    })
  }
  return result
}

const applyIncomingModules = async ({
  db,
  restaurantId,
  operationRef,
  incomingModules,
  failAfterBatches = null
}) => {
  const memberEmployeeIds = await loadMemberEmployeeIds({ db, restaurantId })
  let completedBatches = 0
  let completedWrites = 0

  for (const [moduleKey, incomingModule] of Object.entries(incomingModules)) {
    const definition = MODULE_DEFINITIONS[moduleKey]
    if (definition.restorePolicy !== 'automatic') continue

    if (definition.kind === 'settings') {
      const settingsRef = buildTargetDocumentRef({
        db, restaurantId, moduleKey, recordId: 'state'
      })
      const decoded = decodeRecordData(db, incomingModule.records[0].data)
      const currentSnapshot = await settingsRef.get()
      const current = currentSnapshot.exists ? currentSnapshot.data() : {}
      const update = { ...decoded }
      ZAMAWIARKA_STATE_FIELDS.forEach(field => {
        if (!Object.hasOwn(decoded, field) && Object.hasOwn(current, field)) {
          update[field] = FieldValue.delete()
        }
      })
      await settingsRef.set(update, { merge: true })
      completedBatches += 1
      completedWrites += 1
      await updateOperation(operationRef, {
        status: 'applying', completedBatches, completedWrites, currentModule: moduleKey
      })
      if (failAfterBatches === completedBatches) {
        throw new Error('Symulowane przerwanie przywracania.')
      }
      continue
    }

    const currentSnapshot = await db.collection('users').doc(restaurantId)
      .collection(definition.collection).get()
    const currentById = new Map(currentSnapshot.docs.map(document => [
      document.id,
      document
    ]))
    const incomingById = new Map(incomingModule.records.map(record => [
      record.id,
      record
    ]))
    const operations = []
    currentSnapshot.docs.forEach(document => {
      if (!incomingById.has(document.id)) {
        if (moduleKey === 'employees' && memberEmployeeIds.has(document.id)) {
          throw new Error(
            `Nie można usunąć pracownika „${document.id}” powiązanego z kontem dostępu.`
          )
        }
        operations.push({ type: 'delete', ref: document.ref })
        if (moduleKey === 'employees') {
          operations.push({
            type: 'delete',
            ref: scheduleEmployeeRef({
              db,
              restaurantId,
              employeeId: document.id
            })
          })
        }
      }
    })
    incomingModule.records.forEach(record => {
      let data = decodeRecordData(db, record.data)
      if (definition.restoreDocumentIdField) {
        // Pole zgodnoĹ›ci schematu pochodzi wyĹ‚Ä…cznie ze zweryfikowanego
        // identyfikatora rekordu. Dane z pliku nigdy nie sterujÄ… Ĺ›cieĹĽkÄ….
        data = { ...data, id: record.id }
      }
      if (moduleKey === 'employees') {
        data = preserveEmployeeAccess({
          incoming: data,
          current: currentById.get(record.id)?.data() || null,
          hasMembership: memberEmployeeIds.has(record.id)
        })
        data = withScheduleEmployeeFields(data)
        data.updatedAt = data.updatedAt ?? Timestamp.now()
      }
      operations.push({
        type: 'set',
        ref: buildTargetDocumentRef({
          db, restaurantId, moduleKey, recordId: record.id
        }),
        data
      })
      if (moduleKey === 'employees') {
        operations.push({
          type: 'set',
          ref: scheduleEmployeeRef({
            db,
            restaurantId,
            employeeId: record.id
          }),
          data: buildScheduleEmployeeProjection(data, record.id, {
            updatedAt: data.updatedAt ?? Timestamp.now()
          })
        })
      }
    })

    for (let offset = 0; offset < operations.length; offset += WRITE_BATCH_SIZE) {
      const batch = db.batch()
      const chunk = operations.slice(offset, offset + WRITE_BATCH_SIZE)
      chunk.forEach(operation => {
        if (operation.type === 'delete') batch.delete(operation.ref)
        else batch.set(operation.ref, operation.data, { merge: false })
      })
      await batch.commit()
      completedBatches += 1
      completedWrites += chunk.length
      await updateOperation(operationRef, {
        status: 'applying', completedBatches, completedWrites, currentModule: moduleKey
      })
      if (failAfterBatches === completedBatches) {
        throw new Error('Symulowane przerwanie przywracania.')
      }
    }
  }
  return { completedBatches, completedWrites }
}

const prepareEmployeeAccessReset = async ({
  db,
  restaurantId,
  refs,
  operationRef,
  operationId,
  token,
  phase,
  abruptAfterBatches = null
}) => {
  await guardedOperationTransaction({
    db,
    refs,
    operationRef,
    operationId,
    token,
    phase,
    callback: ({ transaction }) => {
      transaction.update(operationRef, {
        status: 'preparing_access_reset',
        employeeAccessResetStatus: 'preparing',
        updatedAt: FieldValue.serverTimestamp()
      })
      transaction.update(refs.lockRef, {
        status: 'preparing_access_reset',
        employeeAccessResetInProgress: true,
        expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
        ...(phase === 'recovery'
          ? { recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS) }
          : {}),
        updatedAt: FieldValue.serverTimestamp()
      })
    }
  })

  const membersSnapshot = await db.collection('restaurants')
    .doc(restaurantId).collection('members').get()
  const operations = membersSnapshot.docs
    .filter(snapshot => {
      const member = snapshot.data()
      return member?.role === 'employee' && member.status !== 'blocked'
    })
    .map(snapshot => ({
      ref: snapshot.ref,
      previousStatus: snapshot.data().status || 'active'
    }))

  let completedBatches = 0
  for (let offset = 0; offset < operations.length; offset += ACCESS_RESET_BATCH_SIZE) {
    const chunk = operations.slice(offset, offset + ACCESS_RESET_BATCH_SIZE)
    await guardedOperationTransaction({
      db,
      refs,
      operationRef,
      operationId,
      token,
      phase,
      callback: ({ transaction }) => {
        chunk.forEach(operation => transaction.update(operation.ref, {
          status: 'blocked',
          accessResetPreparationOperationId: operationId,
          accessResetPreviousStatus: operation.previousStatus,
          accessResetPreparedAt: FieldValue.serverTimestamp()
        }))
        transaction.update(operationRef, {
          status: 'preparing_access_reset',
          employeeAccessResetStatus: 'preparing',
          employeeAccessResetPreparationProgress:
            FieldValue.increment(chunk.length),
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          status: 'preparing_access_reset',
          employeeAccessResetInProgress: true,
          expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
          ...(phase === 'recovery'
            ? { recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS) }
            : {}),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
    completedBatches += 1
    if (abruptAfterBatches === completedBatches) {
      const error = new Error(
        'Symulowane nagłe zakończenie przygotowania resetu dostępu.'
      )
      error.code = 'backup/simulated-abrupt-termination'
      throw error
    }
  }

  const verification = await db.collection('restaurants')
    .doc(restaurantId).collection('members').get()
  const unblockedEmployee = verification.docs.find(snapshot => {
    const member = snapshot.data()
    return member?.role === 'employee' && member.status !== 'blocked'
  })
  if (unblockedEmployee) {
    const error = new Error(
      'Nie udało się przygotować pełnego unieważnienia dostępu pracowników.'
    )
    error.code = 'backup/employee-access-reset-preparation-incomplete'
    throw error
  }
}

const rollbackPreparedEmployeeAccess = async ({
  db,
  restaurantId,
  refs,
  operationRef,
  operationId,
  token,
  phase
}) => {
  const snapshot = await db.collection('restaurants').doc(restaurantId)
    .collection('members')
    .where('accessResetPreparationOperationId', '==', operationId)
    .get()
  for (let offset = 0; offset < snapshot.docs.length; offset += ACCESS_RESET_BATCH_SIZE) {
    const chunk = snapshot.docs.slice(offset, offset + ACCESS_RESET_BATCH_SIZE)
    await guardedOperationTransaction({
      db,
      refs,
      operationRef,
      operationId,
      token,
      phase,
      callback: ({ transaction }) => {
        chunk.forEach(memberSnapshot => transaction.update(memberSnapshot.ref, {
          status: memberSnapshot.data().accessResetPreviousStatus || 'active',
          accessResetPreparationOperationId: FieldValue.delete(),
          accessResetPreviousStatus: FieldValue.delete(),
          accessResetPreparedAt: FieldValue.delete()
        }))
        transaction.update(operationRef, {
          employeeAccessResetStatus: 'preparation-rolled-back',
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          employeeAccessResetInProgress: false,
          expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
          ...(phase === 'recovery'
            ? { recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS) }
            : {}),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
  }
}

const collectEmployeeAccessResetOperations = async ({
  db,
  restaurantId,
  operationId,
  beforeCollectionQueries = null
}) => {
  if (beforeCollectionQueries) await beforeCollectionQueries()
  const restaurantRef = db.collection('restaurants').doc(restaurantId)
  const membersRef = restaurantRef.collection('members')
  const [
    membersSnapshot,
    invitationsSnapshot,
    slotsSnapshot,
    legacyInvitationsSnapshot,
    deviceSessionsSnapshot,
    subscriptionsSnapshot
  ] = await Promise.all([
    membersRef.get(),
    db.collection('identityInvitations')
      .where('restaurantId', '==', restaurantId).get(),
    restaurantRef.collection('identityInvitationSlots').get(),
    restaurantRef.collection('invitations').get(),
    db.collectionGroup('deviceSessions')
      .where('restaurantId', '==', restaurantId).get(),
    db.collectionGroup('notificationSubscriptions')
      .where('restaurantId', '==', restaurantId).get()
  ])
  const ownerMemberIds = new Set(membersSnapshot.docs
    .filter(snapshot => snapshot.data()?.role === 'owner')
    .map(snapshot => snapshot.id))
  const operationsByPath = new Map()
  const addDelete = ref => operationsByPath.set(ref.path, {
    type: 'delete',
    ref
  })

  membersSnapshot.docs.forEach(snapshot => {
    const member = snapshot.data()
    if (member?.role !== 'employee') return
    if (
      member.accessResetOperationId !== operationId ||
      Object.hasOwn(member, 'accessResetPreparationOperationId') ||
      Object.hasOwn(member, 'accessResetPreviousStatus') ||
      Object.hasOwn(member, 'accessResetPreparedAt')
    ) {
      operationsByPath.set(snapshot.ref.path, {
        type: 'update-member',
        ref: snapshot.ref,
        data: {
          status: 'blocked',
          accessResetOperationId: operationId,
          accessResetAt: FieldValue.serverTimestamp(),
          accessResetPreparationOperationId: FieldValue.delete(),
          accessResetPreviousStatus: FieldValue.delete(),
          accessResetPreparedAt: FieldValue.delete()
        }
      })
    }
  })

  const employeeMemberSnapshots = membersSnapshot.docs.filter(
    snapshot => snapshot.data()?.role === 'employee'
  )
  const directAccessSnapshots = await Promise.all(employeeMemberSnapshots
    .flatMap(snapshot => [
      snapshot.ref.collection('deviceSessions').get(),
      snapshot.ref.collection('notificationSubscriptions').get()
    ]))
  directAccessSnapshots.forEach(snapshot => {
    snapshot.docs.forEach(document => addDelete(document.ref))
  })

  ;[deviceSessionsSnapshot, subscriptionsSnapshot].forEach(snapshot => {
    snapshot.docs.forEach(document => {
      const memberId = document.ref.parent.parent?.id || ''
      if (!ownerMemberIds.has(memberId)) addDelete(document.ref)
    })
  })

  invitationsSnapshot.docs.forEach(snapshot => {
    const invitation = snapshot.data()
    addDelete(snapshot.ref)
    addDelete(db.collection('activationInvitations').doc(snapshot.id))
    if (invitation?.slotId) {
      addDelete(restaurantRef.collection('identityInvitationSlots')
        .doc(invitation.slotId))
    }
  })
  slotsSnapshot.docs.forEach(snapshot => {
    addDelete(snapshot.ref)
    const tokenHash = String(snapshot.data()?.tokenHash || '').trim()
    if (tokenHash) {
      addDelete(db.collection('identityInvitations').doc(tokenHash))
      addDelete(db.collection('activationInvitations').doc(tokenHash))
    }
  })
  legacyInvitationsSnapshot.docs.forEach(snapshot => addDelete(snapshot.ref))

  return [...operationsByPath.values()]
}

const markEmployeeAccessResetStarted = async ({
  db,
  refs,
  operationRef,
  operationId,
  token,
  phase
}) => guardedOperationTransaction({
  db,
  refs,
  operationRef,
  operationId,
  token,
  phase,
  callback: ({ transaction, operation }) => {
    const operationUpdate = {
      status: 'resetting_access',
      employeeAccessResetInProgress: true,
      employeeAccessResetStarted: true,
      employeeAccessResetStatus: 'running',
      updatedAt: FieldValue.serverTimestamp()
    }
    if (operation?.employeeAccessResetStarted !== true) {
      operationUpdate.employeeAccessResetStartedAt =
        FieldValue.serverTimestamp()
      operationUpdate.employeeAccessResetProgress = 0
    }
    transaction.update(operationRef, operationUpdate)
    transaction.update(refs.lockRef, {
      status: 'resetting_access',
      employeeAccessResetInProgress: true,
      employeeAccessResetStarted: true,
      expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
      ...(phase === 'recovery'
        ? { recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS) }
        : {}),
      updatedAt: FieldValue.serverTimestamp()
    })
  }
})

const resetEmployeeAccess = async ({
  db,
  restaurantId,
  refs,
  operationRef,
  operationId,
  token,
  phase,
  abruptDuringPreparationAfterBatches = null,
  abruptAfterBatches = null,
  beforeCollectionQueries = null
}) => {
  if (phase === 'restore') {
    await prepareEmployeeAccessReset({
      db,
      restaurantId,
      refs,
      operationRef,
      operationId,
      token,
      phase,
      abruptAfterBatches: abruptDuringPreparationAfterBatches
    })
  }
  await markEmployeeAccessResetStarted({
    db,
    refs,
    operationRef,
    operationId,
    token,
    phase
  })
  let completedBatches = 0
  let completedWrites = 0
  const operations = await collectEmployeeAccessResetOperations({
    db,
    restaurantId,
    operationId,
    beforeCollectionQueries
  })

  for (let offset = 0; offset < operations.length; offset += ACCESS_RESET_BATCH_SIZE) {
    const chunk = operations.slice(offset, offset + ACCESS_RESET_BATCH_SIZE)
    await guardedOperationTransaction({
      db,
      refs,
      operationRef,
      operationId,
      token,
      phase,
      callback: ({ transaction }) => {
        chunk.forEach(operation => {
          if (operation.type === 'update-member') {
            transaction.update(operation.ref, operation.data)
          } else {
            transaction.delete(operation.ref)
          }
        })
        completedBatches += 1
        completedWrites += chunk.length
        transaction.update(operationRef, {
          status: 'resetting_access',
          employeeAccessResetStatus: 'running',
          employeeAccessResetProgress: FieldValue.increment(chunk.length),
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          status: 'resetting_access',
          employeeAccessResetStarted: true,
          expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
          ...(phase === 'recovery'
            ? { recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS) }
            : {}),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
    if (abruptAfterBatches === completedBatches) {
      const error = new Error('Symulowane nagłe zakończenie resetu dostępu.')
      error.code = 'backup/simulated-abrupt-termination'
      throw error
    }
  }

  const remaining = await collectEmployeeAccessResetOperations({
    db,
    restaurantId,
    operationId,
    beforeCollectionQueries
  })
  if (remaining.length) {
    const error = new Error(
      'Nie udało się potwierdzić pełnego unieważnienia dostępu pracowników.'
    )
    error.code = 'backup/employee-access-reset-incomplete'
    throw error
  }

  await guardedOperationTransaction({
    db,
    refs,
    operationRef,
    operationId,
    token,
    phase,
    callback: ({ transaction }) => {
      transaction.update(operationRef, {
        status: phase === 'restore' ? 'access_reset_complete' : 'rolling_back',
        employeeAccessResetStatus: 'completed',
        employeeAccessResetCompletedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      })
      transaction.update(refs.lockRef, {
        status: phase === 'restore' ? 'access_reset_complete' : 'rolling_back',
        employeeAccessResetStarted: true,
        expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
        ...(phase === 'recovery'
          ? { recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS) }
          : {}),
        updatedAt: FieldValue.serverTimestamp()
      })
    }
  })
  return { completedBatches, completedWrites }
}

const applyIncomingModulesV2 = async ({
  db,
  restaurantId,
  refs,
  operationRef,
  operationId,
  token,
  incomingModules,
  failAfterBatches = null,
  abruptAfterBatches = null
}) => {
  const resetsEmployeeAccess = backupIncludesEmployees(incomingModules)
  let completedBatches = 0
  let completedWrites = 0

  const afterBatch = () => {
    if (abruptAfterBatches === completedBatches) {
      const error = new Error('Symulowane nagłe zakończenie procesu.')
      error.code = 'backup/simulated-abrupt-termination'
      throw error
    }
    if (failAfterBatches === completedBatches) {
      throw new Error('Symulowane przerwanie przywracania.')
    }
  }

  for (const [moduleKey, incomingModule] of Object.entries(incomingModules)) {
    const definition = MODULE_DEFINITIONS[moduleKey]
    if (definition.restorePolicy !== 'automatic') continue

    if (definition.kind === 'settings') {
      const settingsRef = buildTargetDocumentRef({
        db, restaurantId, moduleKey, recordId: 'state'
      })
      const decoded = decodeRecordData(db, incomingModule.records[0].data)
      completedBatches += 1
      completedWrites += 1
      await guardedOperationTransaction({
        db, refs, operationRef, operationId, token, phase: 'restore',
        callback: async ({ transaction }) => {
          const currentSnapshot = await transaction.get(settingsRef)
          applySettingsPatch({
            transaction,
            ref: settingsRef,
            desiredData: decoded,
            currentData: currentSnapshot.exists ? currentSnapshot.data() : {}
          })
          transaction.update(operationRef, {
            status: 'applying',
            completedBatches,
            completedWrites,
            currentModule: moduleKey,
            updatedAt: FieldValue.serverTimestamp()
          })
          transaction.update(refs.lockRef, {
            expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
            updatedAt: FieldValue.serverTimestamp()
          })
        }
      })
      afterBatch()
      continue
    }

    const currentSnapshot = await db.collection('users').doc(restaurantId)
      .collection(definition.collection).get()
    const incomingById = new Map(incomingModule.records.map(record => [
      record.id,
      record
    ]))
    const operations = []
    currentSnapshot.docs.forEach(document => {
      if (!incomingById.has(document.id)) {
        if (
          moduleDocumentHasExcludedData(moduleKey, document.data()) &&
          !(moduleKey === 'employees' && resetsEmployeeAccess)
        ) {
          throw new Error(
            `Rekord „${document.id}” zawiera dane wyłączone z kopii i nie może zostać usunięty.`
          )
        }
        operations.push({
          type: 'delete',
          ref: document.ref,
          moduleKey,
          recordId: document.id
        })
      }
    })
    incomingModule.records.forEach(record => {
      operations.push({
        type: 'set',
        ref: buildTargetDocumentRef({
          db, restaurantId, moduleKey, recordId: record.id
        }),
        moduleKey,
        recordId: record.id,
        data: decodeRecordData(db, record.data),
        hasMembership: false
      })
    })

    const operationChunkSize = moduleKey === 'employees'
      ? 200
      : WRITE_BATCH_SIZE
    for (let offset = 0; offset < operations.length; offset += operationChunkSize) {
      const chunk = operations.slice(offset, offset + operationChunkSize)
      completedBatches += 1
      completedWrites += chunk.length
      await guardedOperationTransaction({
        db, refs, operationRef, operationId, token, phase: 'restore',
        callback: async ({ transaction }) => {
          const currentSnapshots = []
          for (const operation of chunk) {
            currentSnapshots.push(await transaction.get(operation.ref))
          }
          chunk.forEach((operation, index) => {
            if (operation.type === 'delete') {
              transaction.delete(operation.ref)
              if (operation.moduleKey === 'employees') {
                transaction.delete(scheduleEmployeeRef({
                  db,
                  restaurantId,
                  employeeId: operation.recordId
                }))
              }
            } else {
              const current = currentSnapshots[index].exists
                ? currentSnapshots[index].data()
                : {}
              if (operation.moduleKey === 'employees') {
                const employeeWrite = buildEmployeeRestoreWrite({
                  desiredData: operation.data,
                  currentData: current,
                  recordId: operation.recordId,
                  hasMembership: false,
                  resetAccess: resetsEmployeeAccess
                })
                transaction.set(
                  operation.ref,
                  resetsEmployeeAccess
                    ? employeeWrite.replacement
                    : employeeWrite.patch,
                  { merge: !resetsEmployeeAccess }
                )
                transaction.set(
                  scheduleEmployeeRef({
                    db,
                    restaurantId,
                    employeeId: operation.recordId
                  }),
                  employeeWrite.projection,
                  { merge: false }
                )
              } else {
                const preservesExcludedFields =
                  (MODULE_DEFINITIONS[operation.moduleKey].strippedFields || [])
                    .length > 0
                transaction.set(operation.ref, buildScopedDocumentPatch({
                  moduleKey: operation.moduleKey,
                  desiredData: operation.data,
                  currentData: current,
                  recordId: operation.recordId,
                  hasMembership: operation.hasMembership
                }), { merge: preservesExcludedFields })
              }
            }
          })
          transaction.update(operationRef, {
            status: 'applying',
            completedBatches,
            completedWrites,
            currentModule: moduleKey,
            updatedAt: FieldValue.serverTimestamp()
          })
          transaction.update(refs.lockRef, {
            expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
            updatedAt: FieldValue.serverTimestamp()
          })
        }
      })
      afterBatch()
    }
  }
  return { completedBatches, completedWrites }
}

const rollbackOperationLegacy = async ({ db, restaurantId, operationRef }) => {
  await updateOperation(operationRef, { status: 'rolling_back' })
  const snapshot = await operationRef.collection('beforeDocuments').get()
  const records = snapshot.docs.map(document => document.data())
  for (let offset = 0; offset < records.length; offset += WRITE_BATCH_SIZE) {
    const batch = db.batch()
    records.slice(offset, offset + WRITE_BATCH_SIZE).forEach(record => {
      const ref = buildTargetDocumentRef({
        db,
        restaurantId,
        moduleKey: record.moduleKey,
        recordId: record.recordId
      })
      if (record.existed) batch.set(ref, record.data, { merge: false })
      else batch.delete(ref)
    })
    await batch.commit()
  }
  await updateOperation(operationRef, {
    status: 'rolled_back',
    rolledBackAt: FieldValue.serverTimestamp()
  })
}

const acquireRecoveryLease = async ({
  db,
  refs,
  operationRef,
  operationId,
  authUid,
  HttpsError
}) => {
  const token = randomUUID()
  let terminalStatus = null
  await db.runTransaction(async transaction => {
    const [lockSnapshot, operationSnapshot] = await Promise.all([
      transaction.get(refs.lockRef),
      transaction.get(operationRef)
    ])
    if (!operationSnapshot.exists) {
      throw createBackupError(
        HttpsError, 'not-found', 'Nie znaleziono operacji przywracania.'
      )
    }
    const operation = operationSnapshot.data()
    if (TERMINAL_OPERATION_STATUSES.includes(operation.status)) {
      terminalStatus = operation.status
      if (lockSnapshot.exists &&
        lockSnapshot.data()?.operationId === operationId) {
        transaction.delete(refs.lockRef)
        if (operation.employeeAccessResetInProgress === true) {
          transaction.update(refs.memberRef.doc(operation.authUid), {
            employeeAccessResetInProgress: FieldValue.delete(),
            employeeAccessResetOperationId: FieldValue.delete()
          })
        }
      }
      return
    }
    if (operation.status === 'previewed') {
      terminalStatus = 'previewed'
      return
    }
    const lock = lockSnapshot.data()
    if (lockSnapshot.exists && lock?.operationId !== operationId) {
      throw createBackupError(
        HttpsError,
        'aborted',
        'Inna operacja wymaga odzyskania. Nie można rozpocząć równoległego cofania.'
      )
    }
    const recoveryLeaseUntil = lock?.recoveryLeaseUntil?.toMillis?.() || 0
    if (lockSnapshot.exists && lock?.phase === 'recovery' &&
      recoveryLeaseUntil > Date.now()) {
      throw createBackupError(
        HttpsError,
        'aborted',
        'Odzyskiwanie tej operacji już trwa. Poczekaj na jego wynik.',
        { reason: 'backup/recovery-in-progress' }
      )
    }
    const restoreLeaseUntil = lock?.expiresAt?.toMillis?.() || 0
    if (lockSnapshot.exists && lock?.phase === 'restore' &&
      restoreLeaseUntil > Date.now() &&
      !['failed', 'rollback_failed'].includes(operation.status)) {
      throw createBackupError(
        HttpsError,
        'aborted',
        'Przywracanie nadal jest wykonywane. Sprawdź jego stan ponownie za chwilę.',
        { reason: 'backup/restore-in-progress' }
      )
    }
    transaction.set(refs.lockRef, {
      operationId,
      authUid,
      phase: 'recovery',
      token,
      status: 'rolling_back',
      employeeAccessResetInProgress:
        operation.employeeAccessResetInProgress === true,
      employeeAccessResetStarted:
        operation.employeeAccessResetStarted === true,
      createdAt: lock?.createdAt || FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + LOCK_TTL_MS),
      recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS)
    }, { merge: false })
    transaction.update(operationRef, {
      status: 'rolling_back',
      recoveryToken: token,
      recoveryStartedAt: operation.recoveryStartedAt || FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    })
  })
  return { token, terminalStatus }
}

const getOperationRecoveryState = ({
  operationId,
  operation,
  lock,
  now = Date.now()
}) => {
  if (TERMINAL_OPERATION_STATUSES.includes(operation?.status)) {
    return { recoveryAvailable: false, recoveryState: 'terminal' }
  }
  if (operation?.status === 'previewed') {
    return { recoveryAvailable: false, recoveryState: 'not-started' }
  }
  if (!lock) {
    return { recoveryAvailable: true, recoveryState: 'abandoned' }
  }
  if (lock.operationId !== operationId) {
    return { recoveryAvailable: false, recoveryState: 'blocked-by-other-operation' }
  }
  if (['failed', 'rollback_failed'].includes(operation?.status)) {
    return { recoveryAvailable: true, recoveryState: 'failed' }
  }
  if (lock.phase === 'recovery') {
    const leaseUntil = lock.recoveryLeaseUntil?.toMillis?.() || 0
    return leaseUntil > now
      ? { recoveryAvailable: false, recoveryState: 'recovery-in-progress' }
      : { recoveryAvailable: true, recoveryState: 'abandoned-recovery' }
  }
  if (lock.phase === 'restore') {
    const leaseUntil = lock.expiresAt?.toMillis?.() || 0
    return leaseUntil > now
      ? { recoveryAvailable: false, recoveryState: 'restore-in-progress' }
      : { recoveryAvailable: true, recoveryState: 'abandoned-restore' }
  }
  return { recoveryAvailable: true, recoveryState: 'abandoned' }
}

const rollbackOperationV2 = async ({
  db,
  restaurantId,
  refs,
  operationRef,
  operationId,
  token,
  failAfterBatches = null
}) => {
  const snapshot = await operationRef.collection('beforeDocuments').get()
  const records = snapshot.docs
    .map(document => ({ snapshotId: document.id, ...document.data() }))
    .sort((first, second) => first.snapshotId.localeCompare(second.snapshotId))
  const operationSnapshot = await operationRef.get()
  const employeeAccessResetStarted =
    operationSnapshot.data()?.employeeAccessResetStarted === true
  let cursor = String(operationSnapshot.data()?.rollbackCursor || '')
  let completed = Number(operationSnapshot.data()?.rollbackProgress || 0)
  const remaining = records.filter(record => record.snapshotId > cursor)
  let batchNumber = 0

  const rollbackChunkSize = 200
  for (let offset = 0; offset < remaining.length; offset += rollbackChunkSize) {
    const chunk = remaining.slice(offset, offset + rollbackChunkSize)
    await guardedOperationTransaction({
      db, refs, operationRef, operationId, token, phase: 'recovery',
      callback: async ({ transaction }) => {
        const targets = chunk.map(record => buildTargetDocumentRef({
          db,
          restaurantId,
          moduleKey: record.moduleKey,
          recordId: record.recordId
        }))
        const targetSnapshots = []
        for (const target of targets) {
          targetSnapshots.push(await transaction.get(target))
        }
        chunk.forEach((record, index) => {
          const target = targets[index]
          const currentSnapshot = targetSnapshots[index]
          const current = currentSnapshot.exists ? currentSnapshot.data() : {}
          if (record.moduleKey === 'zamawiarkaSettings') {
            applySettingsPatch({
              transaction,
              ref: target,
              desiredData: record.data || {},
              currentData: current
            })
          } else if (!record.existed) {
            if (currentSnapshot.exists &&
              moduleDocumentHasExcludedData(record.moduleKey, current) &&
              !(record.moduleKey === 'employees' && employeeAccessResetStarted)) {
              const error = new Error(
                `Nie można usunąć rekordu „${record.recordId}”, ponieważ otrzymał dane wyłączone z kopii.`
              )
              error.code = 'backup/excluded-data-changed'
              throw error
            }
            if (currentSnapshot.exists) transaction.delete(target)
            if (record.moduleKey === 'employees') {
              transaction.delete(scheduleEmployeeRef({
                db,
                restaurantId,
                employeeId: record.recordId
              }))
            }
          } else {
            if (record.moduleKey === 'employees') {
              const employeeWrite = buildEmployeeRestoreWrite({
                desiredData: record.data || {},
                currentData: current,
                recordId: record.recordId,
                resetAccess: employeeAccessResetStarted
              })
              transaction.set(
                target,
                employeeAccessResetStarted
                  ? employeeWrite.replacement
                  : employeeWrite.patch,
                { merge: !employeeAccessResetStarted }
              )
              transaction.set(scheduleEmployeeRef({
                db,
                restaurantId,
                employeeId: record.recordId
              }), employeeWrite.projection, { merge: false })
            } else {
              const preservesExcludedFields =
                (MODULE_DEFINITIONS[record.moduleKey].strippedFields || [])
                  .length > 0
              transaction.set(target, buildScopedDocumentPatch({
                moduleKey: record.moduleKey,
                desiredData: record.data || {},
                currentData: current,
                recordId: record.recordId
              }), { merge: preservesExcludedFields })
            }
          }
        })
        cursor = chunk[chunk.length - 1].snapshotId
        completed += chunk.length
        transaction.update(operationRef, {
          status: 'rolling_back',
          rollbackCursor: cursor,
          rollbackProgress: completed,
          rollbackCount: records.length,
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          status: 'rolling_back',
          recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
    batchNumber += 1
    if (failAfterBatches === batchNumber) {
      const error = new Error('Symulowana awaria podczas cofania danych.')
      error.code = 'backup/simulated-rollback-failure'
      throw error
    }
  }

  const stateBeforeVerification = await operationRef.get()
  let verifyCursor = String(
    stateBeforeVerification.data()?.rollbackVerifyCursor || ''
  )
  let verified = Number(
    stateBeforeVerification.data()?.rollbackVerified || 0
  )
  await guardedOperationTransaction({
    db, refs, operationRef, operationId, token, phase: 'recovery',
    callback: ({ transaction, operation }) => {
      transaction.update(operationRef, {
        status: 'verifying_rollback',
        rollbackVerified: verified,
        updatedAt: FieldValue.serverTimestamp()
      })
    }
  })

  const remainingToVerify = records.filter(
    record => record.snapshotId > verifyCursor
  )
  for (let offset = 0; offset < remainingToVerify.length; offset += WRITE_BATCH_SIZE) {
    const chunk = remainingToVerify.slice(offset, offset + WRITE_BATCH_SIZE)
    for (const record of chunk) {
      const target = buildTargetDocumentRef({
        db,
        restaurantId,
        moduleKey: record.moduleKey,
        recordId: record.recordId
      })
      const currentSnapshot = await target.get()
      if (record.moduleKey === 'zamawiarkaSettings') {
        const actual = currentSnapshot.exists
          ? getSettingsRecord(currentSnapshot).data
          : {}
        if (canonicalize(encodeFirestoreValue(record.data || {})) !==
          canonicalize(actual)) {
          throw new Error('Kontrola ustawień po cofnięciu nie powiodła się.')
        }
      } else if (!record.existed) {
        if (currentSnapshot.exists) {
          throw new Error(
            `Rekord „${record.recordId}” nadal istnieje po cofnięciu.`
          )
        }
      } else {
        let actual = currentSnapshot.exists
          ? snapshotToRecord(record.moduleKey, currentSnapshot).data
          : null
        // Starsze kopie i migawki cofania mogą pochodzić sprzed dodania
        // technicznego `updatedAt`, które spina pełny profil z projekcją
        // Grafiku. Rollback musi wtedy odtworzyć projekcję, ale nie może
        // uznać samego dodania tego pola za zmianę danych biznesowych.
        if (
          record.moduleKey === 'employees' &&
          actual &&
          !Object.hasOwn(record.data || {}, 'updatedAt')
        ) {
          const { updatedAt: ignoredUpdatedAt, ...withoutUpdatedAt } = actual
          actual = withoutUpdatedAt
        }
        if (actual === null ||
          canonicalize(encodeFirestoreValue(record.data || {})) !==
            canonicalize(actual)) {
          throw new Error(
            `Kontrola rekordu „${record.recordId}” po cofnięciu nie powiodła się.`
          )
        }
      }
      if (record.moduleKey === 'employees') {
        const projectionSnapshot = await scheduleEmployeeRef({
          db,
          restaurantId,
          employeeId: record.recordId
        }).get()
        if (!record.existed) {
          if (projectionSnapshot.exists) {
            throw new Error(
              `Projekcja pracownika „${record.recordId}” nadal istnieje po cofnięciu.`
            )
          }
        } else {
          const employeeSnapshot = await target.get()
          const expectedProjection = employeeSnapshot.exists
            ? buildScheduleEmployeeProjection(
                employeeSnapshot.data(),
                record.recordId
              )
            : null
          if (
            !projectionSnapshot.exists ||
            canonicalize(encodeFirestoreValue(expectedProjection)) !==
              canonicalize(encodeFirestoreValue(projectionSnapshot.data()))
          ) {
            throw new Error(
              `Kontrola projekcji pracownika „${record.recordId}” po cofnięciu nie powiodła się.`
            )
          }
        }
      }
      verifyCursor = record.snapshotId
      verified += 1
    }
    await guardedOperationTransaction({
      db, refs, operationRef, operationId, token, phase: 'recovery',
      callback: ({ transaction }) => {
        transaction.update(operationRef, {
          status: 'verifying_rollback',
          rollbackVerifyCursor: verifyCursor,
          rollbackVerified: verified,
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          recoveryLeaseUntil: Timestamp.fromMillis(Date.now() + RECOVERY_LEASE_MS),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
  }

  await guardedOperationTransaction({
    db, refs, operationRef, operationId, token, phase: 'recovery',
    callback: ({ transaction, operation }) => {
      transaction.update(operationRef, {
        status: 'rolled_back',
        rolledBackAt: FieldValue.serverTimestamp(),
        purgeAfter: operationPurgeAfter(),
        rollbackVerified: records.length,
        updatedAt: FieldValue.serverTimestamp()
      })
      transaction.delete(refs.lockRef)
      if (operation.employeeAccessResetInProgress === true) {
        transaction.update(refs.memberRef.doc(operation.authUid), {
          employeeAccessResetInProgress: FieldValue.delete(),
          employeeAccessResetOperationId: FieldValue.delete()
        })
      }
    }
  })
  return {
    status: 'rolled_back',
    rollbackProgress: completed,
    employeeAccessResetStarted
  }
}

const markRollbackFailure = async ({
  db,
  refs,
  operationRef,
  operationId,
  token,
  error
}) => {
  try {
    await guardedOperationTransaction({
      db, refs, operationRef, operationId, token, phase: 'recovery',
      callback: ({ transaction }) => {
        transaction.update(operationRef, {
          status: 'rollback_failed',
          rollbackFailureCode: String(error?.code || 'backup/rollback-failed'),
          rollbackFailureMessage: String(error?.message || 'Nieznany błąd cofania.'),
          updatedAt: FieldValue.serverTimestamp()
        })
        transaction.update(refs.lockRef, {
          status: 'rollback_failed',
          recoveryLeaseUntil: Timestamp.fromMillis(0),
          updatedAt: FieldValue.serverTimestamp()
        })
      }
    })
  } catch {
    // Inny proces przejął blokadę. Stary proces nie może nadpisać jego stanu.
  }
}

const verifyRestoredModules = async ({ db, restaurantId, incomingModules }) => {
  const currentModules = {}
  for (const [moduleKey, module] of Object.entries(incomingModules)) {
    if (MODULE_DEFINITIONS[moduleKey].restorePolicy !== 'automatic') continue
    currentModules[moduleKey] = await loadExportModule({
      db, restaurantId, moduleKey
    })
    if (moduleKey === 'employees') {
      const [employeesSnapshot, projectionsSnapshot] = await Promise.all([
        db.collection('users').doc(restaurantId)
          .collection('employees').get(),
        db.collection('users').doc(restaurantId)
          .collection('scheduleEmployees').get()
      ])
      const projectionsById = new Map(projectionsSnapshot.docs.map(snapshot => [
        snapshot.id,
        snapshot.data()
      ]))
      if (employeesSnapshot.size !== projectionsSnapshot.size) {
        throw new Error(
          'Kontrola danych pracowników po przywróceniu wykryła brak projekcji Grafiku.'
        )
      }
      for (const employeeSnapshot of employeesSnapshot.docs) {
        const expectedProjection = buildScheduleEmployeeProjection(
          employeeSnapshot.data(),
          employeeSnapshot.id
        )
        const actualProjection = projectionsById.get(employeeSnapshot.id)
        if (
          !actualProjection ||
          canonicalize(encodeFirestoreValue(expectedProjection)) !==
            canonicalize(encodeFirestoreValue(actualProjection))
        ) {
          throw new Error(
            `Kontrola projekcji pracownika „${employeeSnapshot.id}” po przywróceniu nie powiodła się.`
          )
        }
      }
      continue
    }
    const expected = canonicalize(module.records)
    const actual = canonicalize(currentModules[moduleKey].records)
    if (expected !== actual) {
      throw new Error(`Kontrola po przywróceniu nie powiodła się dla modułu „${moduleKey}”.`)
    }
  }
  const combined = await finalModulesForReferenceCheck({
    db,
    restaurantId,
    incomingModules
  })
  const referenceErrors = validateReferences(combined)
  if (referenceErrors.length) {
    const error = new Error('Kontrola powiązań po przywróceniu nie powiodła się.')
    error.details = referenceErrors
    throw error
  }
  return currentModules
}

const releaseLock = async ({ refs, operationId }) => {
  const snapshot = await refs.lockRef.get()
  if (snapshot.exists && snapshot.data()?.operationId === operationId) {
    await refs.lockRef.delete()
  }
}

const markRestoreStatus = ({
  db,
  refs,
  operationRef,
  operationId,
  token,
  data
}) => guardedOperationTransaction({
  db, refs, operationRef, operationId, token, phase: 'restore',
  callback: ({ transaction, operation }) => {
    transaction.update(operationRef, {
      ...data,
      updatedAt: FieldValue.serverTimestamp()
    })
  }
})

const completeRestore = ({
  db,
  refs,
  operationRef,
  operationId,
  token,
  applyResult
}) => guardedOperationTransaction({
  db, refs, operationRef, operationId, token, phase: 'restore',
  callback: ({ transaction, operation }) => {
    transaction.update(operationRef, {
      status: 'completed',
      completedAt: FieldValue.serverTimestamp(),
      purgeAfter: operationPurgeAfter(),
      ...applyResult,
      updatedAt: FieldValue.serverTimestamp()
    })
    transaction.delete(refs.lockRef)
    if (operation.employeeAccessResetInProgress === true) {
      transaction.update(refs.memberRef.doc(operation.authUid), {
        employeeAccessResetInProgress: FieldValue.delete(),
        employeeAccessResetOperationId: FieldValue.delete()
      })
    }
  }
})

const markRestoreFailure = async ({
  db,
  refs,
  operationRef,
  operationId,
  token,
  error
}) => {
  try {
    await markRestoreStatus({
      db, refs, operationRef, operationId, token,
      data: {
        status: 'failed',
        failureCode: String(error?.code || 'backup/restore-failed'),
        failureMessage: String(error?.message || 'Nieznany błąd przywracania.')
      }
    })
    return true
  } catch {
    return false
  }
}

const recoverOperationInternal = async ({
  db,
  refs,
  operationRef,
  operationId,
  restaurantId,
  authUid,
  HttpsError,
  failAfterBatches = null,
  beforeAccessCollectionQueries = null
}) => {
  const acquired = await acquireRecoveryLease({
    db, refs, operationRef, operationId, authUid, HttpsError
  })
  if (acquired.terminalStatus) {
    const terminalSnapshot = await operationRef.get()
    return {
      operationId,
      status: acquired.terminalStatus,
      employeeAccessResetStarted:
        terminalSnapshot.data()?.employeeAccessResetStarted === true
    }
  }
  try {
    const recoveryOperationSnapshot = await operationRef.get()
    const recoveryOperation = recoveryOperationSnapshot.data() || {}
    if (recoveryOperation.employeeAccessResetStarted === true) {
      await resetEmployeeAccess({
        db,
        restaurantId,
        refs,
        operationRef,
        operationId,
        token: acquired.token,
        phase: 'recovery',
        beforeCollectionQueries: beforeAccessCollectionQueries
      })
    } else if (recoveryOperation.employeeAccessResetInProgress === true) {
      await rollbackPreparedEmployeeAccess({
        db,
        restaurantId,
        refs,
        operationRef,
        operationId,
        token: acquired.token,
        phase: 'recovery'
      })
    }
    const result = await rollbackOperationV2({
      db,
      restaurantId,
      refs,
      operationRef,
      operationId,
      token: acquired.token,
      failAfterBatches
    })
    return { operationId, ...result }
  } catch (error) {
    await markRollbackFailure({
      db,
      refs,
      operationRef,
      operationId,
      token: acquired.token,
      error
    })
    throw error
  }
}

const deleteBeforeDocuments = async (db, operationRef) => {
  let deleted = 0
  while (true) {
    const snapshot = await operationRef.collection('beforeDocuments')
      .limit(WRITE_BATCH_SIZE).get()
    if (snapshot.empty) break
    const batch = db.batch()
    snapshot.docs.forEach(document => batch.delete(document.ref))
    await batch.commit()
    deleted += snapshot.size
  }
  return deleted
}

const cleanupCompletedBackupOperations = async ({ db, now = Timestamp.now() }) => {
  const snapshot = await db.collectionGroup('backupOperations')
    .where('purgeAfter', '<=', now)
    .limit(50)
    .get()
  let deletedOperations = 0
  let deletedBeforeDocuments = 0
  for (const operationSnapshot of snapshot.docs) {
    const operation = operationSnapshot.data()
    if (!TERMINAL_OPERATION_STATUSES.includes(operation.status)) continue
    const restaurantRef = operationSnapshot.ref.parent.parent
    if (!restaurantRef) continue
    const lockRef = restaurantRef.collection('backupControl').doc('restore')
    const lockSnapshot = await lockRef.get()
    if (lockSnapshot.exists &&
      lockSnapshot.data()?.operationId === operationSnapshot.id) continue
    deletedBeforeDocuments += await deleteBeforeDocuments(
      db,
      operationSnapshot.ref
    )
    await operationSnapshot.ref.delete()
    deletedOperations += 1
  }
  return { deletedOperations, deletedBeforeDocuments }
}

const createBackupHandlers = ({ db, HttpsError, projectId, testHooks = {} }) => {
  let simulatedAccessCollectionQueryFailures = Number(
    testHooks.failAccessResetCollectionQueries || 0
  )
  const beforeAccessCollectionQueries = simulatedAccessCollectionQueryFailures > 0
    ? async () => {
        if (simulatedAccessCollectionQueryFailures <= 0) return
        simulatedAccessCollectionQueryFailures -= 1
        const error = new Error(
          'FAILED_PRECONDITION: wymagany indeks grupy kolekcji nie jest gotowy.'
        )
        error.code = 9
        throw error
      }
    : null

  const createRestaurantBackup = async request => {
    const { restaurantId } = await assertFreshOwner({ request, db, HttpsError })
    const moduleKeys = Object.keys(MODULE_DEFINITIONS)
    const modules = await loadExportModules({ db, restaurantId, moduleKeys })
    const backup = createBackupFile({
      restaurantId,
      projectId,
      modules
    })
    const validation = validateBackupForRequest({ backup, HttpsError })
    if (validation.byteLength !== backupUtf8ByteLength(backup)) {
      throw createBackupError(
        HttpsError, 'internal', 'Nie udało się potwierdzić rozmiaru kopii.'
      )
    }
    return { backup }
  }

  const previewRestaurantBackup = async request => {
    const { restaurantId, authUid } = await assertFreshOwner({
      request, db, HttpsError
    })
    const backup = request.data?.backup
    const validation = validateBackupForRequest({ backup, HttpsError })
    const preview = await buildPreview({ db, restaurantId, backup })
    const refs = getRestaurantRefs(db, restaurantId)
    const operationRef = refs.operationRef(
      db.collection('_').doc().id
    )
    await operationRef.set({
      operationId: operationRef.id,
      restaurantId,
      authUid,
      status: 'previewed',
      backupDigest: validation.digest,
      targetFingerprint: preview.targetFingerprint,
      moduleKeys: validation.modules,
      preview: {
        hasDeletions: preview.hasDeletions,
        conflictsCount: preview.conflicts.length,
        requiresEmployeeAccessReset: preview.requiresEmployeeAccessReset
      },
      employeeAccessResetRequired: preview.requiresEmployeeAccessReset,
      employeeAccessResetConfirmationVersion:
        EMPLOYEE_ACCESS_RESET_CONFIRMATION_VERSION,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(Date.now() + OPERATION_TTL_MS)
    })
    return {
      operationId: operationRef.id,
      validation,
      preview: {
        modules: preview.modules,
        untouched: preview.untouched,
        conflicts: preview.conflicts,
        hasDeletions: preview.hasDeletions,
        requiresEmployeeAccessReset: preview.requiresEmployeeAccessReset,
        canRestore: preview.canRestore
      }
    }
  }

  const restoreRestaurantBackup = async request => {
    const { restaurantId, authUid } = await assertFreshOwner({
      request, db, HttpsError
    })
    const backup = request.data?.backup
    const operationId = String(request.data?.operationId || '').trim()
    const confirmDeletions = request.data?.confirmDeletions === true
    const confirmEmployeeAccessReset =
      request.data?.confirmEmployeeAccessReset === true
    const validation = validateBackupForRequest({ backup, HttpsError })
    if (!operationId) {
      throw createBackupError(
        HttpsError,
        'invalid-argument',
        'Brakuje identyfikatora podsumowanej operacji.'
      )
    }
    const refs = getRestaurantRefs(db, restaurantId)
    const operationRef = refs.operationRef(operationId)
    const operationSnapshot = await operationRef.get()
    if (operationSnapshot.exists && operationSnapshot.data()?.status === 'completed') {
      return {
        operationId,
        status: 'completed',
        repeated: true,
        employeeAccessResetStarted:
          operationSnapshot.data()?.employeeAccessResetStarted === true
      }
    }
    const preview = await buildPreview({ db, restaurantId, backup })
    if (preview.conflicts.length) {
      throw createBackupError(
        HttpsError,
        'failed-precondition',
        'Kopia ma konflikty lub brakujące zależności.',
        { conflicts: preview.conflicts }
      )
    }
    if (preview.hasDeletions && !confirmDeletions) {
      throw createBackupError(
        HttpsError,
        'failed-precondition',
        'Usunięcia wymagają osobnego potwierdzenia.',
        { reason: 'backup/deletions-not-confirmed' }
      )
    }
    if (
      preview.requiresEmployeeAccessReset &&
      !confirmEmployeeAccessReset
    ) {
      throw createBackupError(
        HttpsError,
        'failed-precondition',
        'Ta wersja aplikacji nie potwierdziła unieważnienia dostępu pracowników. Zaktualizuj aplikację i ponownie sprawdź plik kopii.',
        {
          reason: 'backup/employee-access-reset-confirmation-required',
          confirmationVersion: EMPLOYEE_ACCESS_RESET_CONFIRMATION_VERSION
        }
      )
    }
    const restoreToken = await acquireRestoreLock({
      db,
      refs,
      operationRef,
      operationId,
      authUid,
      backupDigest: validation.digest,
      targetFingerprint: preview.targetFingerprint,
      requiresEmployeeAccessReset: preview.requiresEmployeeAccessReset,
      HttpsError
    })
    try {
      await persistBeforeState({
        db,
        restaurantId,
        refs,
        operationRef,
        operationId,
        token: restoreToken,
        incomingModules: backup.modules
      })
      if (testHooks.abruptBeforeAccessReset === true) {
        const error = new Error('Symulowane zakończenie przed resetem dostępu.')
        error.code = 'backup/simulated-abrupt-termination'
        throw error
      }
      if (preview.requiresEmployeeAccessReset) {
        await resetEmployeeAccess({
          db,
          restaurantId,
          refs,
          operationRef,
          operationId,
          token: restoreToken,
          phase: 'restore',
          abruptDuringPreparationAfterBatches:
            testHooks.abruptDuringAccessPreparationAfterBatches ?? null,
          abruptAfterBatches:
            testHooks.abruptDuringAccessResetAfterBatches ?? null,
          beforeCollectionQueries: beforeAccessCollectionQueries
        })
      }
      const applyResult = await applyIncomingModulesV2({
        db,
        restaurantId,
        refs,
        operationRef,
        operationId,
        token: restoreToken,
        incomingModules: backup.modules,
        failAfterBatches: testHooks.failAfterBatches ?? null,
        abruptAfterBatches: testHooks.abruptAfterBatches ?? null
      })
      await markRestoreStatus({
        db, refs, operationRef, operationId, token: restoreToken,
        data: { status: 'verifying' }
      })
      await verifyRestoredModules({
        db,
        restaurantId,
        incomingModules: backup.modules
      })
      await completeRestore({
        db,
        refs,
        operationRef,
        operationId,
        token: restoreToken,
        applyResult
      })
      return {
        operationId,
        status: 'completed',
        employeeAccessResetStarted: preview.requiresEmployeeAccessReset,
        ...applyResult
      }
    } catch (error) {
      if (error?.code === 'backup/simulated-abrupt-termination') throw error
      let failedStage = 'unknown'
      let accessResetStage = null
      try {
        const failedOperationSnapshot = await operationRef.get()
        failedStage = failedOperationSnapshot.data()?.status || 'unknown'
        accessResetStage =
          failedOperationSnapshot.data()?.employeeAccessResetStatus || null
      } catch {
        // Diagnostyka nie może zmienić sposobu obsługi pierwotnego błędu.
      }
      console.error('Backup restore failed.', {
        operationId,
        code: String(error?.code || 'backup/restore-failed'),
        stage: failedStage,
        employeeAccessResetStage: accessResetStage
      })
      const stillOwnsRestore = await markRestoreFailure({
        db,
        refs,
        operationRef,
        operationId,
        token: restoreToken,
        error
      })
      let rolledBack = false
      if (stillOwnsRestore) {
        try {
          const recovered = await recoverOperationInternal({
            db,
            refs,
            operationRef,
            operationId,
            restaurantId,
            authUid,
            HttpsError,
            failAfterBatches: testHooks.failRollbackAfterBatches ?? null,
            beforeAccessCollectionQueries
          })
          rolledBack = recovered.status === 'rolled_back'
        } catch {
          rolledBack = false
        }
      }
      const finalOperationSnapshot = await operationRef.get()
      throw createBackupError(
        HttpsError,
        'internal',
        rolledBack
          ? 'Przywracanie nie powiodło się. Dane zostały cofnięte do stanu sprzed operacji.'
          : 'Przywracanie zostało przerwane i wymaga ręcznego odzyskania stanu sprzed operacji.',
        {
          operationId,
          rolledBack,
          employeeAccessResetStarted:
            finalOperationSnapshot.data()?.employeeAccessResetStarted === true
        }
      )
    }
  }

  const recoverRestaurantBackup = async request => {
    const { restaurantId, authUid } = await assertFreshOwner({ request, db, HttpsError })
    const operationId = String(request.data?.operationId || '').trim()
    if (!operationId) {
      throw createBackupError(
        HttpsError,
        'invalid-argument',
        'Brakuje identyfikatora operacji przywracania.'
      )
    }
    const refs = getRestaurantRefs(db, restaurantId)
    const operationRef = refs.operationRef(operationId)
    try {
      return await recoverOperationInternal({
        db,
        refs,
        operationRef,
        operationId,
        restaurantId,
        authUid,
        HttpsError,
        failAfterBatches: testHooks.failRecoveryAfterBatches ?? null,
        beforeAccessCollectionQueries
      })
    } catch (error) {
      const reason = error?.details?.reason ||
        error?.code || 'backup/recovery-failed'
      let failedStage = 'unknown'
      let accessResetStage = null
      try {
        const failedOperationSnapshot = await operationRef.get()
        failedStage = failedOperationSnapshot.data()?.status || 'unknown'
        accessResetStage =
          failedOperationSnapshot.data()?.employeeAccessResetStatus || null
      } catch {
        // Diagnostyka nie może zastąpić ani zamaskować błędu odzyskiwania.
      }
      console.error('Backup recovery failed.', {
        operationId,
        code: String(reason),
        stage: failedStage,
        employeeAccessResetStage: accessResetStage
      })
      if (['backup/restore-in-progress', 'backup/recovery-in-progress'].includes(reason)) {
        throw createBackupError(
          HttpsError,
          'aborted',
          String(error?.message || 'Operacja jest nadal wykonywana.'),
          { operationId, reason }
        )
      }
      throw createBackupError(
        HttpsError,
        error?.code === 'backup/lease-lost' ? 'aborted' : 'internal',
        'Nie udało się dokończyć odzyskiwania. Blokada pozostała aktywna i operację można ponowić.',
        { operationId, reason }
      )
    }
  }

  const getActiveRestaurantBackupOperation = async request => {
    const { restaurantId } = await assertFreshOwner({ request, db, HttpsError })
    const refs = getRestaurantRefs(db, restaurantId)
    const lockSnapshot = await refs.lockRef.get()
    if (!lockSnapshot.exists) return { active: false, operation: null }
    const operationId = String(lockSnapshot.data()?.operationId || '').trim()
    if (!operationId) {
      throw createBackupError(
        HttpsError,
        'data-loss',
        'Blokada przywracania nie zawiera identyfikatora operacji.'
      )
    }
    const operationSnapshot = await refs.operationRef(operationId).get()
    if (!operationSnapshot.exists) {
      throw createBackupError(
        HttpsError,
        'data-loss',
        'Nie znaleziono stanu aktywnej operacji przywracania.'
      )
    }
    const operation = operationSnapshot.data()
    const recovery = getOperationRecoveryState({
      operationId,
      operation,
      lock: lockSnapshot.data()
    })
    return {
      active: true,
      operation: {
        operationId,
        status: operation.status || 'unknown',
        completedBatches: operation.completedBatches || 0,
        completedWrites: operation.completedWrites || 0,
        currentModule: operation.currentModule || null,
        failureMessage: operation.failureMessage || null,
        rollbackFailureMessage: operation.rollbackFailureMessage || null,
        employeeAccessResetRequired:
          operation.employeeAccessResetRequired === true,
        employeeAccessResetStarted:
          operation.employeeAccessResetStarted === true,
        employeeAccessResetStatus:
          operation.employeeAccessResetStatus || null,
        ...recovery
      }
    }
  }

  const getRestaurantBackupOperation = async request => {
    const { restaurantId } = await assertFreshOwner({ request, db, HttpsError })
    const operationId = String(request.data?.operationId || '').trim()
    if (!operationId) {
      throw createBackupError(
        HttpsError,
        'invalid-argument',
        'Brakuje identyfikatora operacji przywracania.'
      )
    }
    const refs = getRestaurantRefs(db, restaurantId)
    const [snapshot, lockSnapshot] = await Promise.all([
      refs.operationRef(operationId).get(),
      refs.lockRef.get()
    ])
    if (!snapshot.exists) {
      throw createBackupError(HttpsError, 'not-found', 'Nie znaleziono operacji przywracania.')
    }
    const data = snapshot.data()
    const recovery = getOperationRecoveryState({
      operationId,
      operation: data,
      lock: lockSnapshot.exists ? lockSnapshot.data() : null
    })
    return {
      operationId,
      status: data.status,
      completedBatches: data.completedBatches || 0,
      completedWrites: data.completedWrites || 0,
      currentModule: data.currentModule || null,
      failureMessage: data.failureMessage || null,
      rollbackFailureMessage: data.rollbackFailureMessage || null,
      employeeAccessResetRequired:
        data.employeeAccessResetRequired === true,
      employeeAccessResetStarted:
        data.employeeAccessResetStarted === true,
      employeeAccessResetStatus: data.employeeAccessResetStatus || null,
      ...recovery
    }
  }

  const runCompletedOperationCleanup = async () => (
    cleanupCompletedBackupOperations({ db })
  )

  return {
    cleanupCompletedBackupOperations: runCompletedOperationCleanup,
    createRestaurantBackup,
    getActiveRestaurantBackupOperation,
    getRestaurantBackupOperation,
    previewRestaurantBackup,
    recoverRestaurantBackup,
    restoreRestaurantBackup
  }
}

module.exports = {
  LOCK_TTL_MS,
  MAX_AUTH_AGE_SECONDS,
  OPERATION_TTL_MS,
  OPERATION_RETENTION_MS,
  RECOVERY_LEASE_MS,
  WRITE_BATCH_SIZE,
  assertFreshOwner,
  buildPreview,
  createBackupHandlers,
  cleanupCompletedBackupOperations,
  acquireRecoveryLease,
  getOperationRecoveryState,
  guardedOperationTransaction,
  loadExportModule,
  loadExportModules,
  rollbackOperation: rollbackOperationV2
}
