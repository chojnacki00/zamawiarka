'use strict'

const { createHash, timingSafeEqual } = require('node:crypto')
const { maxBackupFileBytes: MAX_BACKUP_FILE_BYTES } = require('./backupLimits.json')

const BACKUP_FORMAT = 'gastromanager-data-backup'
const BACKUP_FORMAT_VERSION = 3
const BACKUP_MODULE_VERSION = 1
const BACKUP_INTEGRITY_ALGORITHM = 'sha256'
const MAX_BACKUP_DOCUMENT_BYTES = 900 * 1024

const backupUtf8ByteLength = backup => {
  const serialized = JSON.stringify(backup)
  if (typeof serialized !== 'string') return 0
  return Buffer.byteLength(serialized, 'utf8')
}

const assertBackupFileSize = backup => {
  const byteLength = backupUtf8ByteLength(backup)
  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    const error = new Error(
      'Kopia jest zbyt duża. Maksymalny obsługiwany rozmiar to 24 MiB.'
    )
    error.code = 'backup/file-too-large'
    error.details = {
      actualBytes: byteLength,
      maxBytes: MAX_BACKUP_FILE_BYTES
    }
    throw error
  }
  return byteLength
}

const ZAMAWIARKA_STATE_FIELDS = Object.freeze([
  'suppliers',
  'warehouses',
  'orderTimings',
  'units',
  'categories',
  'whoOrders'
])

const EMPLOYEE_ACCESS_FIELDS = Object.freeze([
  'authUid',
  'accountUid',
  'linkedAuthUid',
  'pin',
  'pinHash',
  'pinSalt',
  'localPin',
  'accessToken',
  'sessionId',
  'deviceId',
  'invitationId',
  'schedulePositionIds',
  'scheduleCompetencyStars'
])

const AUDIT_ACCOUNT_FIELDS = Object.freeze([
  'authUid',
  'createdByAuthUid',
  'publishedByAuthUid',
  'lastPublishedByAuthUid'
])

const MODULE_DEFINITIONS = Object.freeze({
  zamawiarkaSettings: Object.freeze({
    label: 'Ustawienia Zamawiarki',
    kind: 'settings',
    restorePolicy: 'automatic',
    stateFields: ZAMAWIARKA_STATE_FIELDS
  }),
  products: Object.freeze({
    label: 'Towary',
    kind: 'collection',
    collection: 'towary',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  }),
  orders: Object.freeze({
    label: 'Rejestr zamówień',
    kind: 'collection',
    collection: 'orders',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  }),
  accessProfileDefinitions: Object.freeze({
    label: 'Definicje profili uprawnień',
    kind: 'collection',
    collection: 'permissionProfiles',
    restorePolicy: 'automatic'
  }),
  employees: Object.freeze({
    label: 'Pracownicy i kompetencje',
    kind: 'collection',
    collection: 'employees',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true,
    strippedFields: EMPLOYEE_ACCESS_FIELDS
  }),
  employeeGroups: Object.freeze({
    label: 'Grupy pracownicze',
    kind: 'collection',
    collection: 'employeeGroups',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  }),
  positions: Object.freeze({
    label: 'Stanowiska',
    kind: 'collection',
    collection: 'positions',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  }),
  employmentProfiles: Object.freeze({
    label: 'Profile zatrudnienia',
    kind: 'collection',
    collection: 'grafik_profile_zatrudnienia',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  }),
  generatorSettings: Object.freeze({
    label: 'Ustawienia generatora',
    kind: 'collection',
    collection: 'grafik_ustawienia',
    restorePolicy: 'automatic'
  }),
  demandModels: Object.freeze({
    label: 'Modele zapotrzebowania',
    kind: 'collection',
    collection: 'scheduleDemandModels',
    restorePolicy: 'automatic'
  }),
  availabilityPeriods: Object.freeze({
    label: 'Okresy dyspozycji',
    kind: 'collection',
    collection: 'grafik_okresy_dyspozycji',
    restorePolicy: 'automatic'
  }),
  demandDays: Object.freeze({
    label: 'Zapotrzebowanie przypisane do dni',
    kind: 'collection',
    collection: 'dyspozycje_dni',
    restorePolicy: 'automatic'
  }),
  availabilityEntries: Object.freeze({
    label: 'Dyspozycje pracowników i managera',
    kind: 'collection',
    collection: 'grafik_dyspozycyjnosc',
    restorePolicy: 'automatic'
  }),
  availabilityVersions: Object.freeze({
    label: 'Wersje dyspozycji',
    kind: 'collection',
    collection: 'grafik_dyspozycyjnosc_wersje',
    restorePolicy: 'automatic'
  }),
  schedules: Object.freeze({
    label: 'Grafiki robocze',
    kind: 'collection',
    collection: 'grafiki',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true,
    strippedFields: AUDIT_ACCOUNT_FIELDS
  }),
  scheduleDays: Object.freeze({
    label: 'Dni i zmiany grafików',
    kind: 'collection',
    collection: 'grafik_dni',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true,
    strippedFields: AUDIT_ACCOUNT_FIELDS
  }),
  scheduleUpdates: Object.freeze({
    label: 'Dane generatora i cofania',
    kind: 'collection',
    collection: 'grafik_aktualizacje',
    restorePolicy: 'automatic'
  }),
  publishedSchedules: Object.freeze({
    label: 'Opublikowane grafiki',
    kind: 'collection',
    collection: 'grafiki_opublikowane',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  }),
  publishedScheduleDays: Object.freeze({
    label: 'Opublikowane zmiany pracowników',
    kind: 'collection',
    collection: 'grafik_opublikowane_dni',
    restorePolicy: 'automatic',
    restoreDocumentIdField: true
  })
})

const EXCLUDED_DATA = Object.freeze([
  'Bieżący koszyk',
  'Rentowność menu i receptury',
  'Konta logowania i członkostwa restauracji',
  'PIN-y, sesje i zatwierdzenia urządzeń',
  'Zaproszenia, subskrypcje push i zdarzenia powiadomień',
  'Sekrety i konfiguracja usług Firebase'
])

const isPlainObject = value => (
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype ||
    Object.getPrototypeOf(value) === null)
)

const assertSafeObjectKey = key => {
  if (['__proto__', 'prototype', 'constructor'].includes(key)) {
    throw new Error(`Niedozwolone pole „${key}”.`)
  }
}

const assertOnlyKeys = (value, allowedKeys, label) => {
  const allowed = new Set(allowedKeys)
  const unexpected = Object.keys(value).filter(key => !allowed.has(key))
  if (unexpected.length) {
    throw new Error(`${label} zawiera niedozwolone pola: ${unexpected.join(', ')}.`)
  }
}

const canonicalize = value => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`
  }
  return `{${Object.keys(value).sort().map(key => {
    assertSafeObjectKey(key)
    return `${JSON.stringify(key)}:${canonicalize(value[key])}`
  }).join(',')}}`
}

const cloneJsonValue = value => JSON.parse(JSON.stringify(value))

const calculateBackupDigest = backup => {
  const value = cloneJsonValue(backup)
  if (value.integrity) delete value.integrity.digest
  return createHash('sha256').update(canonicalize(value)).digest('hex')
}

const digestsEqual = (first, second) => {
  const firstBuffer = Buffer.from(String(first || ''), 'utf8')
  const secondBuffer = Buffer.from(String(second || ''), 'utf8')
  return firstBuffer.length === secondBuffer.length &&
    timingSafeEqual(firstBuffer, secondBuffer)
}

const isTimestampLike = value => (
  value &&
  typeof value === 'object' &&
  Number.isFinite(Number(value.seconds ?? value._seconds)) &&
  Number.isFinite(Number(value.nanoseconds ?? value._nanoseconds)) &&
  (
    typeof value.toDate === 'function' ||
    value.constructor?.name === 'Timestamp'
  )
)

const encodeFirestoreValue = value => {
  if (value === undefined) {
    throw new Error('Kopia nie może zawierać wartości undefined.')
  }
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new Error('Kopia nie może zawierać NaN ani nieskończoności.')
    }
    return value
  }
  if (isTimestampLike(value)) {
    return {
      __gastroBackupType: 'timestamp',
      seconds: Number(value.seconds ?? value._seconds),
      nanoseconds: Number(value.nanoseconds ?? value._nanoseconds)
    }
  }
  if (value instanceof Date) {
    return {
      __gastroBackupType: 'date',
      value: value.toISOString()
    }
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return {
      __gastroBackupType: 'bytes',
      value: Buffer.from(value).toString('base64')
    }
  }
  if (
    value &&
    typeof value.latitude === 'number' &&
    typeof value.longitude === 'number' &&
    value.constructor?.name === 'GeoPoint'
  ) {
    return {
      __gastroBackupType: 'geopoint',
      latitude: value.latitude,
      longitude: value.longitude
    }
  }
  if (value && typeof value.path === 'string' && value.firestore) {
    return {
      __gastroBackupType: 'reference',
      path: value.path
    }
  }
  if (Array.isArray(value)) return value.map(encodeFirestoreValue)
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => {
      assertSafeObjectKey(key)
      if (key === '__gastroBackupType') {
        throw new Error('Pole __gastroBackupType jest zarezerwowane przez format kopii.')
      }
      return [key, encodeFirestoreValue(nested)]
    }))
  }
  throw new Error(`Nieobsługiwany typ danych: ${typeof value}.`)
}

const decodeFirestoreValue = (value, factories = {}) => {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.map(item => decodeFirestoreValue(item, factories))
  }
  if (value.__gastroBackupType) {
    const keys = Object.keys(value)
    if (value.__gastroBackupType === 'timestamp') {
      if (!keys.every(key => [
        '__gastroBackupType', 'seconds', 'nanoseconds'
      ].includes(key))) throw new Error('Nieprawidłowy zapis Timestamp.')
      return factories.timestamp
        ? factories.timestamp(value.seconds, value.nanoseconds)
        : { seconds: value.seconds, nanoseconds: value.nanoseconds }
    }
    if (value.__gastroBackupType === 'date') {
      return factories.date ? factories.date(value.value) : new Date(value.value)
    }
    if (value.__gastroBackupType === 'bytes') {
      return factories.bytes
        ? factories.bytes(value.value)
        : Buffer.from(value.value, 'base64')
    }
    if (value.__gastroBackupType === 'geopoint') {
      return factories.geopoint
        ? factories.geopoint(value.latitude, value.longitude)
        : { latitude: value.latitude, longitude: value.longitude }
    }
    if (value.__gastroBackupType === 'reference') {
      if (!/^[^/]+\/[^/]+(?:\/[^/]+\/[^/]+)*$/.test(value.path)) {
        throw new Error('Nieprawidłowa ścieżka referencji Firestore.')
      }
      return factories.reference ? factories.reference(value.path) : value.path
    }
    throw new Error(`Nieobsługiwany znacznik typu „${value.__gastroBackupType}”.`)
  }
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => {
    assertSafeObjectKey(key)
    return [key, decodeFirestoreValue(nested, factories)]
  }))
}

const omitFields = (data, fields = []) => {
  const stripped = new Set(fields)
  return Object.fromEntries(
    Object.entries(data || {})
      .filter(([key]) => !stripped.has(key))
      .map(([key, value]) => [key, value])
  )
}

const omitFieldsDeep = (value, fields = []) => {
  const stripped = new Set(fields)
  if (Array.isArray(value)) {
    return value.map(item => omitFieldsDeep(item, fields))
  }
  if (!isPlainObject(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !stripped.has(key))
      .map(([key, nested]) => [key, omitFieldsDeep(nested, fields)])
  )
}

const findFieldsDeep = (value, fields = [], result = new Set()) => {
  const searched = new Set(fields)
  if (Array.isArray(value)) {
    value.forEach(item => findFieldsDeep(item, fields, result))
    return result
  }
  if (!isPlainObject(value)) return result
  Object.entries(value).forEach(([key, nested]) => {
    if (searched.has(key)) result.add(key)
    findFieldsDeep(nested, fields, result)
  })
  return result
}

const sanitizeModuleDocument = (moduleKey, data) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  if (!definition) throw new Error(`Nieznany moduł „${moduleKey}”.`)
  return omitFieldsDeep(data, definition.strippedFields)
}

const createModule = ({ key, records, sourceCollection = null }) => ({
  moduleVersion: BACKUP_MODULE_VERSION,
  label: MODULE_DEFINITIONS[key].label,
  restorePolicy: MODULE_DEFINITIONS[key].restorePolicy,
  sourceCollection,
  recordCount: records.length,
  records
})

const createBackupFile = ({
  restaurantId,
  projectId = null,
  exportedAt = new Date().toISOString(),
  modules,
  createdBy = 'application'
}) => {
  const backup = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt,
    source: {
      restaurantId: String(restaurantId || ''),
      projectId: projectId ? String(projectId) : null
    },
    createdBy,
    scope: {
      includedModules: Object.keys(modules).sort(),
      excluded: [...EXCLUDED_DATA]
    },
    modules,
    integrity: {
      algorithm: BACKUP_INTEGRITY_ALGORITHM
    }
  }
  backup.integrity.digest = calculateBackupDigest(backup)
  return backup
}

const assertDocumentId = (id, moduleKey) => {
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error(`Moduł „${moduleKey}” zawiera pusty identyfikator.`)
  }
  if (id.includes('/') || id === '.' || id === '..') {
    throw new Error(`Moduł „${moduleKey}” zawiera niedozwolony identyfikator „${id}”.`)
  }
  if (Buffer.byteLength(id, 'utf8') > 1500) {
    throw new Error(`Identyfikator w module „${moduleKey}” jest zbyt długi.`)
  }
}

const assertEncodedSpecialValue = (value, path) => {
  const type = value.__gastroBackupType
  if (type === 'timestamp') {
    assertOnlyKeys(value, ['__gastroBackupType', 'seconds', 'nanoseconds'], path)
    if (!Number.isInteger(value.seconds) ||
      !Number.isInteger(value.nanoseconds) ||
      value.nanoseconds < 0 || value.nanoseconds > 999999999) {
      throw new Error(`${path}: nieprawidłowy Timestamp.`)
    }
    return
  }
  if (type === 'date') {
    assertOnlyKeys(value, ['__gastroBackupType', 'value'], path)
    if (typeof value.value !== 'string' ||
      !Number.isFinite(Date.parse(value.value))) {
      throw new Error(`${path}: nieprawidłowa data.`)
    }
    return
  }
  if (type === 'bytes') {
    assertOnlyKeys(value, ['__gastroBackupType', 'value'], path)
    if (typeof value.value !== 'string' ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.value)) {
      throw new Error(`${path}: nieprawidłowe dane binarne.`)
    }
    return
  }
  if (type === 'geopoint') {
    assertOnlyKeys(
      value,
      ['__gastroBackupType', 'latitude', 'longitude'],
      path
    )
    if (!Number.isFinite(value.latitude) ||
      !Number.isFinite(value.longitude) ||
      value.latitude < -90 || value.latitude > 90 ||
      value.longitude < -180 || value.longitude > 180) {
      throw new Error(`${path}: nieprawidłowy punkt geograficzny.`)
    }
    return
  }
  if (type === 'reference') {
    assertOnlyKeys(value, ['__gastroBackupType', 'path'], path)
    if (typeof value.path !== 'string' ||
      !/^[^/]+\/[^/]+(?:\/[^/]+\/[^/]+)*$/.test(value.path)) {
      throw new Error(`${path}: nieprawidłowa ścieżka referencji Firestore.`)
    }
    return
  }
  throw new Error(`${path}: nieobsługiwany znacznik typu „${type}”.`)
}

const assertEncodedValue = (value, path = 'data') => {
  if (value === null || ['string', 'boolean'].includes(typeof value)) return
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path}: nieprawidłowa liczba.`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertEncodedValue(item, `${path}[${index}]`))
    return
  }
  if (!isPlainObject(value)) throw new Error(`${path}: nieprawidłowy typ danych.`)
  if (Object.hasOwn(value, '__gastroBackupType')) {
    assertEncodedSpecialValue(value, path)
    return
  }
  Object.entries(value).forEach(([key, nested]) => {
    assertSafeObjectKey(key)
    assertEncodedValue(nested, `${path}.${key}`)
  })
}

const validateModule = (moduleKey, module) => {
  const definition = MODULE_DEFINITIONS[moduleKey]
  if (!definition) throw new Error(`Plik zawiera niedozwolony moduł „${moduleKey}”.`)
  if (!isPlainObject(module)) throw new Error(`Moduł „${moduleKey}” jest nieprawidłowy.`)
  assertOnlyKeys(
    module,
    [
      'moduleVersion',
      'label',
      'restorePolicy',
      'sourceCollection',
      'recordCount',
      'records'
    ],
    `Moduł „${moduleKey}”`
  )
  if (module.moduleVersion !== BACKUP_MODULE_VERSION) {
    throw new Error(`Moduł „${moduleKey}” ma nieobsługiwaną wersję.`)
  }
  if (module.restorePolicy !== definition.restorePolicy) {
    throw new Error(`Moduł „${moduleKey}” ma nieprawidłową politykę przywracania.`)
  }
  if (module.label !== definition.label) {
    throw new Error(`Moduł „${moduleKey}” ma nieprawidłową nazwę.`)
  }
  if (module.sourceCollection !== null &&
    typeof module.sourceCollection !== 'string') {
    throw new Error(`Moduł „${moduleKey}” ma nieprawidłowe źródło danych.`)
  }
  if (!Array.isArray(module.records)) {
    throw new Error(`Moduł „${moduleKey}” nie zawiera listy rekordów.`)
  }
  if (module.recordCount !== module.records.length) {
    throw new Error(`Liczba rekordów modułu „${moduleKey}” nie zgadza się z manifestem.`)
  }
  if (definition.kind === 'settings' && module.records.length !== 1) {
    throw new Error('Moduł ustawień Zamawiarki musi zawierać dokładnie jeden rekord.')
  }
  const ids = new Set()
  module.records.forEach((record, index) => {
    if (!isPlainObject(record)) {
      throw new Error(`Moduł „${moduleKey}” zawiera nieprawidłowy rekord ${index + 1}.`)
    }
    const recordKeys = Object.keys(record)
    if (!recordKeys.every(key => ['id', 'data'].includes(key)) ||
      !recordKeys.includes('id') || !recordKeys.includes('data')) {
      throw new Error(`Rekordy modułu „${moduleKey}” mogą zawierać tylko pola id i data.`)
    }
    assertDocumentId(record.id, moduleKey)
    if (ids.has(record.id)) {
      throw new Error(`Moduł „${moduleKey}” zawiera powtórzony identyfikator „${record.id}”.`)
    }
    ids.add(record.id)
    if (!isPlainObject(record.data)) {
      throw new Error(`Rekord „${record.id}” modułu „${moduleKey}” ma nieprawidłowe dane.`)
    }
    if (Object.hasOwn(record.data, 'id')) {
      throw new Error(`Dane rekordu „${record.id}” nie mogą zawierać pola id.`)
    }
    assertEncodedValue(record.data, `${moduleKey}.${record.id}`)
    if (Buffer.byteLength(JSON.stringify(record.data), 'utf8') >
      MAX_BACKUP_DOCUMENT_BYTES) {
      throw new Error(
        `Rekord „${record.id}” modułu „${moduleKey}” jest zbyt duży do bezpiecznego przywrócenia.`
      )
    }
    if (moduleKey === 'zamawiarkaSettings') {
      const invalid = Object.keys(record.data).filter(
        key => !ZAMAWIARKA_STATE_FIELDS.includes(key)
      )
      if (invalid.length) {
        throw new Error(`Ustawienia Zamawiarki zawierają niedozwolone pola: ${invalid.join(', ')}.`)
      }
    }
    if (definition.strippedFields?.length) {
      const forbidden = [...findFieldsDeep(
        record.data,
        definition.strippedFields
      )]
      if (forbidden.length) {
        throw new Error(
          `Dane modułu „${moduleKey}” zawierają wyłączone pola: ${forbidden.join(', ')}.`
        )
      }
    }
  })
}

const recordsById = module => new Map(
  (module?.records || []).map(record => [record.id, record.data])
)

const normalizeReference = value => String(value || '').trim()

const REMOVED_EMPLOYEE_STATUSES = new Set([
  'archived',
  'deleted',
  'removed'
])

const normalizeEmployeeStatus = value => String(value || '')
  .trim()
  .toLocaleLowerCase('pl')

// Starsze wersje aplikacji pozostawiały pełny profil pracownika jako techniczny
// tombstone. Jego dawne przypisania nie są bieżącymi zależnościami słowników i
// nie mogą blokować kopii, podobnie jak nie blokują już usuwania stanowisk,
// grup ani profili zatrudnienia w aplikacji.
const isRemovedEmployeeReferenceRecord = employee => Boolean(
  employee?.archived === true ||
  employee?.deletionPending === true ||
  employee?.deleted === true ||
  employee?.isDeleted === true ||
  employee?.deletedAt ||
  employee?.removedAt ||
  [
    employee?.status,
    employee?.lifecycleStatus,
    employee?.restaurantRelationshipStatus,
    employee?.membershipStatus
  ].some(status => REMOVED_EMPLOYEE_STATUSES.has(
    normalizeEmployeeStatus(status)
  ))
)

const validateReferences = modules => {
  const errors = []
  const present = key => Object.hasOwn(modules, key)
  const ids = key => new Set((modules[key]?.records || []).map(record => record.id))
  const positionIds = ids('positions')
  const groupIds = ids('employeeGroups')
  const profileIds = ids('employmentProfiles')
  const permissionProfileIds = ids('accessProfileDefinitions')
  const demandModelIds = ids('demandModels')
  const availabilityPeriodIds = ids('availabilityPeriods')
  const scheduleIds = ids('schedules')
  const employeeIds = ids('employees')

  if (present('employees')) {
    modules.employees.records.forEach(record => {
      const data = record.data
      const permissionProfileId = data.permissionProfileId
      if (
        permissionProfileId !== undefined &&
        permissionProfileId !== null &&
        (typeof permissionProfileId !== 'string' || !permissionProfileId.trim())
      ) {
        errors.push(`Pracownik „${record.id}” ma nieprawidłowe przypisanie profilu uprawnień.`)
      } else if (
        present('accessProfileDefinitions') &&
        typeof permissionProfileId === 'string' &&
        permissionProfileId.trim() &&
        !permissionProfileIds.has(permissionProfileId.trim())
      ) {
        errors.push(`Pracownik „${record.id}” odwołuje się do brakującego profilu uprawnień „${permissionProfileId.trim()}”.`)
      }
      if (isRemovedEmployeeReferenceRecord(data)) return
      if (present('positions')) {
        const assignments = Array.isArray(data.positionAssignments)
          ? data.positionAssignments
          : []
        assignments.forEach(assignment => {
          const positionId = normalizeReference(assignment?.positionId)
          if (positionId && !positionIds.has(positionId)) {
            errors.push(`Pracownik „${record.id}” odwołuje się do brakującego stanowiska „${positionId}”.`)
          }
        })
      }
      if (present('employeeGroups')) {
        const assignedGroups = [
          ...(Array.isArray(data.employeeGroupIds) ? data.employeeGroupIds : []),
          ...(Array.isArray(data.groupIds) ? data.groupIds : [])
        ]
        assignedGroups.forEach(groupId => {
          const normalized = normalizeReference(groupId)
          if (normalized && !groupIds.has(normalized)) {
            errors.push(`Pracownik „${record.id}” odwołuje się do brakującej grupy „${normalized}”.`)
          }
        })
      }
      const profileId = normalizeReference(data.employmentProfileId)
      if (present('employmentProfiles') && profileId && !profileIds.has(profileId)) {
        errors.push(`Pracownik „${record.id}” odwołuje się do brakującego profilu zatrudnienia „${profileId}”.`)
      }
    })
  }

  if (present('demandModels') && present('positions')) {
    modules.demandModels.records.forEach(record => {
      Object.values(record.data.days || {}).flat().forEach(item => {
        const positionId = normalizeReference(item?.positionId)
        if (positionId && !positionIds.has(positionId)) {
          errors.push(`Model „${record.id}” odwołuje się do brakującego stanowiska „${positionId}”.`)
        }
      })
    })
  }

  if (present('availabilityPeriods') && present('demandModels')) {
    modules.availabilityPeriods.records.forEach(record => {
      const modelId = normalizeReference(record.data.demandModelId)
      if (modelId && !demandModelIds.has(modelId)) {
        errors.push(`Okres „${record.id}” odwołuje się do brakującego modelu „${modelId}”.`)
      }
    })
  }

  if (present('demandDays')) {
    modules.demandDays.records.forEach(record => {
      const modelId = normalizeReference(record.data.demandModelId)
      const periodId = normalizeReference(record.data.sourcePeriodId)
      if (present('demandModels') && modelId && !demandModelIds.has(modelId)) {
        errors.push(
          `Zapotrzebowanie dnia „${record.id}” odwołuje się do brakującego modelu „${modelId}”.`
        )
      }
      if (present('availabilityPeriods') &&
        periodId && !availabilityPeriodIds.has(periodId)) {
        errors.push(
          `Zapotrzebowanie dnia „${record.id}” odwołuje się do brakującego okresu „${periodId}”.`
        )
      }
    })
  }

  if (present('scheduleDays') && present('schedules')) {
    modules.scheduleDays.records.forEach(record => {
      const scheduleId = normalizeReference(record.data.scheduleId)
      if (!scheduleId || !scheduleIds.has(scheduleId)) {
        errors.push(`Dzień grafiku „${record.id}” odwołuje się do brakującego grafiku „${scheduleId || 'brak'}”.`)
      }
    })
  }

  if (present('scheduleUpdates') && present('schedules')) {
    modules.scheduleUpdates.records.forEach(record => {
      const scheduleId = normalizeReference(record.data.scheduleId)
      if (scheduleId && !scheduleIds.has(scheduleId)) {
        errors.push(`Dane generatora „${record.id}” odwołują się do brakującego grafiku „${scheduleId}”.`)
      }
    })
  }

  if (present('publishedSchedules') && present('schedules')) {
    modules.publishedSchedules.records.forEach(record => {
      const scheduleId = normalizeReference(record.data.scheduleId || record.id)
      if (!scheduleIds.has(scheduleId)) {
        errors.push(`Opublikowany grafik „${record.id}” nie ma grafiku roboczego „${scheduleId}”.`)
      }
    })
  }

  if (present('publishedScheduleDays') && present('publishedSchedules')) {
    const publishedIds = ids('publishedSchedules')
    modules.publishedScheduleDays.records.forEach(record => {
      const scheduleId = normalizeReference(record.data.scheduleId)
      if (!publishedIds.has(scheduleId)) {
        errors.push(`Opublikowany dzień „${record.id}” nie ma nagłówka grafiku „${scheduleId}”.`)
      }
    })
  }

  if (present('availabilityEntries') && present('employees')) {
    modules.availabilityEntries.records.forEach(record => {
      const employeeId = normalizeReference(record.data.employeeId)
      if (employeeId && !employeeIds.has(employeeId)) {
        // Usunięty pracownik może pozostawić historyczną dyspozycję. To nie
        // blokuje importu; walidacja historii grafików opiera się na snapshotach.
      }
    })
  }

  return errors
}

const validateBackupFile = backup => {
  assertBackupFileSize(backup)
  if (!isPlainObject(backup)) throw new Error('Plik kopii nie zawiera obiektu JSON.')
  assertOnlyKeys(
    backup,
    [
      'format',
      'formatVersion',
      'exportedAt',
      'source',
      'createdBy',
      'scope',
      'modules',
      'integrity'
    ],
    'Plik kopii'
  )
  if (backup.format !== BACKUP_FORMAT) {
    throw new Error('To nie jest plik nowego formatu kopii GastroManagera.')
  }
  if (backup.formatVersion !== BACKUP_FORMAT_VERSION) {
    throw new Error(`Nieobsługiwana wersja kopii: ${backup.formatVersion}.`)
  }
  if (typeof backup.exportedAt !== 'string' ||
    !Number.isFinite(Date.parse(backup.exportedAt))) {
    throw new Error('Kopia ma nieprawidłową datę utworzenia.')
  }
  if (!isPlainObject(backup.source)) {
    throw new Error('Kopia nie zawiera informacji o źródle.')
  }
  assertOnlyKeys(backup.source, ['restaurantId', 'projectId'], 'Źródło kopii')
  if (typeof backup.source.restaurantId !== 'string' ||
    !backup.source.restaurantId.trim() ||
    !(backup.source.projectId === null ||
      typeof backup.source.projectId === 'string')) {
    throw new Error('Kopia ma nieprawidłowe informacje o źródle.')
  }
  if (typeof backup.createdBy !== 'string' || !backup.createdBy.trim()) {
    throw new Error('Kopia nie zawiera informacji o sposobie utworzenia.')
  }
  if (!isPlainObject(backup.scope)) {
    throw new Error('Kopia nie zawiera opisu zakresu.')
  }
  assertOnlyKeys(backup.scope, ['includedModules', 'excluded'], 'Zakres kopii')
  if (!Array.isArray(backup.scope.includedModules) ||
    !Array.isArray(backup.scope.excluded)) {
    throw new Error('Kopia ma nieprawidłowy opis zakresu.')
  }
  if (!isPlainObject(backup.modules) || !Object.keys(backup.modules).length) {
    throw new Error('Kopia nie zawiera żadnego modułu danych.')
  }
  if (!isPlainObject(backup.integrity) ||
    backup.integrity.algorithm !== BACKUP_INTEGRITY_ALGORITHM ||
    !/^[a-f0-9]{64}$/.test(String(backup.integrity.digest || ''))) {
    throw new Error('Kopia nie zawiera prawidłowej sumy kontrolnej.')
  }
  assertOnlyKeys(backup.integrity, ['algorithm', 'digest'], 'Suma kontrolna')
  const expectedDigest = calculateBackupDigest(backup)
  if (!digestsEqual(expectedDigest, backup.integrity.digest)) {
    throw new Error('Suma kontrolna kopii nie zgadza się z zawartością pliku.')
  }
  Object.entries(backup.modules).forEach(([moduleKey, module]) => {
    validateModule(moduleKey, module)
  })
  const includesEmployees = Object.hasOwn(backup.modules, 'employees')
  const includesPermissionProfiles = Object.hasOwn(
    backup.modules,
    'accessProfileDefinitions'
  )
  if (includesEmployees !== includesPermissionProfiles) {
    throw new Error(
      'Kopia musi zawierać razem pracowników i profile uprawnień albo nie zawierać żadnego z tych modułów.'
    )
  }
  const includedModules = [...backup.scope.includedModules].sort()
  const actualModules = Object.keys(backup.modules).sort()
  if (canonicalize(includedModules) !== canonicalize(actualModules) ||
    new Set(includedModules).size !== includedModules.length) {
    throw new Error('Lista modułów w zakresie nie zgadza się z zawartością kopii.')
  }
  const referenceErrors = validateReferences(backup.modules)
  if (referenceErrors.length) {
    const error = new Error('Kopia zawiera brakujące lub błędne powiązania.')
    error.code = 'backup/invalid-references'
    error.details = referenceErrors
    throw error
  }
  return {
    formatVersion: backup.formatVersion,
    modules: Object.keys(backup.modules),
    totalRecords: Object.values(backup.modules).reduce(
      (total, module) => total + module.recordCount,
      0
    ),
    digest: backup.integrity.digest,
    byteLength: backupUtf8ByteLength(backup),
    maxByteLength: MAX_BACKUP_FILE_BYTES
  }
}

// Podgląd porównuje dwa rekordy zapisane już w formacie kopii. Ponowne
// kodowanie znaczników Timestamp/Date potraktowałoby zarezerwowane pole typu
// jak zwykłe dane i błędnie odrzuciło prawidłową kopię.
const comparableValue = value => canonicalize(value)

const buildModulePreview = ({ moduleKey, incomingModule, currentRecords }) => {
  const incoming = recordsById(incomingModule)
  const current = new Map((currentRecords || []).map(record => [
    String(record.id), record.data
  ]))
  const added = []
  const changed = []
  const unchanged = []
  const deleted = []

  incoming.forEach((data, id) => {
    if (!current.has(id)) added.push(id)
    else if (comparableValue(data) === comparableValue(current.get(id))) {
      unchanged.push(id)
    } else changed.push(id)
  })
  current.forEach((_, id) => {
    if (!incoming.has(id)) deleted.push(id)
  })

  return {
    moduleKey,
    label: MODULE_DEFINITIONS[moduleKey].label,
    restorePolicy: MODULE_DEFINITIONS[moduleKey].restorePolicy,
    incomingCount: incoming.size,
    currentCount: current.size,
    added,
    changed,
    deleted,
    unchanged,
    requiresDeletionConfirmation: deleted.length > 0 || (
      incoming.size === 0 && current.size > 0
    )
  }
}

const buildSettingsModulePreview = ({ incomingModule, currentRecords }) => {
  const incoming = incomingModule?.records?.find(record => record.id === 'state')
    ?.data || {}
  const current = (currentRecords || []).find(record => record.id === 'state')
    ?.data || {}
  const added = []
  const changed = []
  const deleted = []
  const unchanged = []

  ZAMAWIARKA_STATE_FIELDS.forEach(field => {
    const hasIncoming = Object.hasOwn(incoming, field)
    const hasCurrent = Object.hasOwn(current, field)
    if (hasIncoming && !hasCurrent) added.push(field)
    else if (!hasIncoming && hasCurrent) deleted.push(field)
    else if (!hasIncoming) unchanged.push(field)
    else if (comparableValue(incoming[field]) === comparableValue(current[field])) {
      unchanged.push(field)
    } else changed.push(field)
  })

  return {
    moduleKey: 'zamawiarkaSettings',
    label: MODULE_DEFINITIONS.zamawiarkaSettings.label,
    restorePolicy: MODULE_DEFINITIONS.zamawiarkaSettings.restorePolicy,
    incomingCount: 1,
    currentCount: 1,
    added,
    changed,
    deleted,
    unchanged,
    requiresDeletionConfirmation: deleted.length > 0
  }
}

module.exports = {
  AUDIT_ACCOUNT_FIELDS,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_INTEGRITY_ALGORITHM,
  BACKUP_MODULE_VERSION,
  EMPLOYEE_ACCESS_FIELDS,
  EXCLUDED_DATA,
  MAX_BACKUP_DOCUMENT_BYTES,
  MAX_BACKUP_FILE_BYTES,
  MODULE_DEFINITIONS,
  ZAMAWIARKA_STATE_FIELDS,
  buildModulePreview,
  buildSettingsModulePreview,
  assertBackupFileSize,
  backupUtf8ByteLength,
  calculateBackupDigest,
  canonicalize,
  createBackupFile,
  createModule,
  decodeFirestoreValue,
  encodeFirestoreValue,
  omitFields,
  sanitizeModuleDocument,
  validateBackupFile,
  validateReferences
}
