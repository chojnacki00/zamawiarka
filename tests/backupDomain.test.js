import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const {
  EXCLUDED_DATA,
  MAX_BACKUP_DOCUMENT_BYTES,
  MAX_BACKUP_FILE_BYTES,
  MODULE_DEFINITIONS,
  buildModulePreview,
  buildSettingsModulePreview,
  backupUtf8ByteLength,
  calculateBackupDigest,
  createBackupFile,
  createModule,
  decodeFirestoreValue,
  encodeFirestoreValue,
  sanitizeModuleDocument,
  validateBackupFile
} = require('../functions/backupDomain.js')

const moduleOf = (key, records) => createModule({
  key,
  sourceCollection: MODULE_DEFINITIONS[key].collection || 'app/state:selected-fields',
  records
})

const makeBackup = modules => {
  const completeModules = { ...modules }
  if (
    Object.hasOwn(completeModules, 'employees') &&
    !Object.hasOwn(completeModules, 'accessProfileDefinitions')
  ) {
    const profileIds = new Set(
      completeModules.employees.records
        .map(record => record.data.permissionProfileId)
        .filter(value => typeof value === 'string' && value.trim())
    )
    completeModules.accessProfileDefinitions = moduleOf(
      'accessProfileDefinitions',
      [...profileIds].map(id => ({
        id,
        data: { nazwa: `Profil ${id}`, uprawnienia: {} }
      }))
    )
  }
  return createBackupFile({
    restaurantId: 'restaurant-source',
    projectId: 'demo-gastromanager',
    exportedAt: '2026-10-20T10:00:00.000Z',
    modules: completeModules
  })
}

const refreshDigest = backup => {
  backup.integrity.digest = calculateBackupDigest(backup)
  return backup
}

test('format rozróżnia brak wartości od świadomego zera i zachowuje Timestamp', () => {
  const timestamp = {
    seconds: 1700000000,
    nanoseconds: 123000000,
    toDate() { return new Date(1700000000123) },
    constructor: { name: 'Timestamp' }
  }
  const encoded = encodeFirestoreValue({
    noPrice: '',
    zeroPrice: 0,
    zeroVat: '0',
    updatedAt: timestamp
  })
  assert.equal(encoded.noPrice, '')
  assert.equal(encoded.zeroPrice, 0)
  assert.equal(encoded.zeroVat, '0')
  assert.deepEqual(encoded.updatedAt, {
    __gastroBackupType: 'timestamp',
    seconds: 1700000000,
    nanoseconds: 123000000
  })
  const decoded = decodeFirestoreValue(encoded, {
    timestamp: (seconds, nanoseconds) => ({ seconds, nanoseconds, restored: true })
  })
  assert.deepEqual(decoded.updatedAt, {
    seconds: 1700000000,
    nanoseconds: 123000000,
    restored: true
  })
})

test('pełna walidacja akceptuje ponad 500 dokumentów i liczy rekordy', () => {
  const products = Array.from({ length: 650 }, (_, index) => ({
    id: `product-${index}`,
    data: { name: `Towar ${index}`, netPrice: index === 0 ? 0 : '' }
  }))
  const backup = makeBackup({ products: moduleOf('products', products) })
  const result = validateBackupFile(backup)
  assert.equal(result.totalRecords, 650)
  assert.deepEqual(result.modules, ['products'])
})

test('nieobecny moduł nie bierze udziału w podglądzie, a pusty pokazuje usunięcia', () => {
  const backup = makeBackup({
    products: moduleOf('products', [])
  })
  validateBackupFile(backup)
  assert.equal(Object.hasOwn(backup.modules, 'orders'), false)
  const preview = buildModulePreview({
    moduleKey: 'products',
    incomingModule: backup.modules.products,
    currentRecords: [{ id: 'existing', data: { name: 'Towar' } }]
  })
  assert.deepEqual(preview.deleted, ['existing'])
  assert.equal(preview.requiresDeletionConfirmation, true)
})

test('brak pola w module ustawień pokazuje usunięcie przed zapisem', () => {
  const preview = buildSettingsModulePreview({
    incomingModule: moduleOf('zamawiarkaSettings', [{
      id: 'state',
      data: { suppliers: [{ id: 1, name: 'Nowa hurtownia' }] }
    }]),
    currentRecords: [{
      id: 'state',
      data: {
        suppliers: [{ id: 2, name: 'Stara hurtownia' }],
        warehouses: [{ id: 3, name: 'Magazyn' }]
      }
    }]
  })

  assert.deepEqual(preview.changed, ['suppliers'])
  assert.deepEqual(preview.deleted, ['warehouses'])
  assert.equal(preview.requiresDeletionConfirmation, true)
})

test('uszkodzenie pliku, wersja, duplikaty i błędne odwołania są odrzucane', () => {
  const base = makeBackup({
    positions: moduleOf('positions', [
      { id: 'position-1', data: { nazwa: 'Kucharz' } }
    ]),
    employees: moduleOf('employees', [
      {
        id: 'employee-1',
        data: {
          imie: 'Test',
          positionAssignments: [{ positionId: 'position-1', competencyStars: 3 }]
        }
      }
    ])
  })
  validateBackupFile(base)

  const corrupted = structuredClone(base)
  corrupted.modules.positions.records[0].data.nazwa = 'Zmiana bez sumy'
  assert.throws(() => validateBackupFile(corrupted), /Suma kontrolna/u)

  const unsupported = structuredClone(base)
  unsupported.formatVersion = 99
  refreshDigest(unsupported)
  assert.throws(() => validateBackupFile(unsupported), /Nieobsługiwana wersja/u)

  const previousVersion = structuredClone(base)
  previousVersion.formatVersion = 2
  refreshDigest(previousVersion)
  assert.throws(
    () => validateBackupFile(previousVersion),
    /Nieobsługiwana wersja kopii: 2/u
  )

  const duplicate = structuredClone(base)
  duplicate.modules.positions.records.push(
    structuredClone(duplicate.modules.positions.records[0])
  )
  duplicate.modules.positions.recordCount += 1
  refreshDigest(duplicate)
  assert.throws(() => validateBackupFile(duplicate), /powtórzony identyfikator/u)

  const invalidReference = structuredClone(base)
  invalidReference.modules.employees.records[0].data.positionAssignments[0].positionId = 'missing'
  refreshDigest(invalidReference)
  assert.throws(
    () => validateBackupFile(invalidReference),
    error => error.code === 'backup/invalid-references' &&
      error.details.some(detail => detail.includes('missing'))
  )
})

test('technicznie usunięty pracownik zachowuje stare przypisania bez blokowania kopii', () => {
  const backup = makeBackup({
    positions: moduleOf('positions', []),
    employeeGroups: moduleOf('employeeGroups', []),
    employmentProfiles: moduleOf('employmentProfiles', []),
    employees: moduleOf('employees', [{
      id: 'removed-employee',
      data: {
        archived: true,
        positionAssignments: [{
          positionId: 'removed-position',
          competencyStars: 5
        }],
        employeeGroupIds: ['removed-group'],
        employmentProfileId: 'removed-profile'
      }
    }])
  })

  assert.doesNotThrow(() => validateBackupFile(backup))

  const currentEmployee = structuredClone(backup)
  currentEmployee.modules.employees.records[0].data.archived = false
  refreshDigest(currentEmployee)
  assert.throws(
    () => validateBackupFile(currentEmployee),
    error => error.code === 'backup/invalid-references' &&
      error.details.length === 3
  )
})

test('puste opcjonalne powiązania i historyczne snapshoty nie wymagają bieżących słowników', () => {
  const backup = makeBackup({
    positions: moduleOf('positions', []),
    employeeGroups: moduleOf('employeeGroups', []),
    employmentProfiles: moduleOf('employmentProfiles', []),
    employees: moduleOf('employees', [{
      id: 'current-employee',
      data: {
        archived: false,
        positionAssignments: [{ positionId: '', competencyStars: 3 }],
        employeeGroupIds: ['', null],
        employmentProfileId: ''
      }
    }]),
    schedules: moduleOf('schedules', [{
      id: 'schedule-1',
      data: { name: 'Grafik historyczny' }
    }]),
    scheduleDays: moduleOf('scheduleDays', [{
      id: '2026-01-01',
      data: {
        scheduleId: 'schedule-1',
        publishedShifts: [{
          employeeId: 'removed-employee',
          employeeNameSnapshot: 'Zachowana nazwa',
          positionId: 'removed-position',
          positionNameSnapshot: 'Zachowane stanowisko'
        }]
      }
    }])
  })

  assert.doesNotThrow(() => validateBackupFile(backup))
})

test('dane pracownika zachowują przypisanie profilu, ale nie eksportują danych dostępu ani UID audytu', () => {
  const employee = sanitizeModuleDocument('employees', {
    imie: 'Pracownik',
    pin: '1234',
    pinHash: 'hash',
    pinSalt: 'salt',
    localPin: 'legacy-local-pin',
    permissionProfileId: 'manager',
    authUid: 'secret-auth-link',
    schedulePositionIds: ['position-1'],
    scheduleCompetencyStars: [5],
    legacyAccess: {
      deviceId: 'nested-device',
      profileLabel: 'Informacja biznesowa'
    },
    employmentProfileId: 'employment-1'
  })
  assert.deepEqual(employee, {
    imie: 'Pracownik',
    permissionProfileId: 'manager',
    legacyAccess: { profileLabel: 'Informacja biznesowa' },
    employmentProfileId: 'employment-1'
  })
  const schedule = sanitizeModuleDocument('schedules', {
    name: 'Grafik',
    createdByAuthUid: 'uid',
    lastPublishedByAuthUid: 'uid'
  })
  assert.deepEqual(schedule, { name: 'Grafik' })
  assert.ok(EXCLUDED_DATA.some(item => item.includes('PIN-y')))
})

test('walidacja odrzuca nadmiarowe pola, nieprawidłowe typy i zbyt duży dokument', () => {
  const base = makeBackup({
    products: moduleOf('products', [{
      id: 'product-1',
      data: { name: 'Towar' }
    }])
  })

  const unexpectedTopLevel = structuredClone(base)
  unexpectedTopLevel.unknown = true
  refreshDigest(unexpectedTopLevel)
  assert.throws(
    () => validateBackupFile(unexpectedTopLevel),
    /niedozwolone pola/u
  )

  const mismatchedScope = structuredClone(base)
  mismatchedScope.scope.includedModules = ['orders']
  refreshDigest(mismatchedScope)
  assert.throws(
    () => validateBackupFile(mismatchedScope),
    /Lista modułów/u
  )

  const invalidTimestamp = structuredClone(base)
  invalidTimestamp.modules.products.records[0].data.updatedAt = {
    __gastroBackupType: 'timestamp',
    seconds: 1,
    nanoseconds: 1_000_000_000
  }
  refreshDigest(invalidTimestamp)
  assert.throws(
    () => validateBackupFile(invalidTimestamp),
    /nieprawidłowy Timestamp/u
  )

  const tooLarge = structuredClone(base)
  tooLarge.modules.products.records[0].data.note = 'x'.repeat(
    MAX_BACKUP_DOCUMENT_BYTES + 1
  )
  refreshDigest(tooLarge)
  assert.throws(
    () => validateBackupFile(tooLarge),
    /zbyt duży/u
  )
})

test('wspólny limit 24 MiB mierzy UTF-8 i odrzuca pierwszy bajt ponad granicą', () => {
  const records = Array.from({ length: 32 }, (_, index) => ({
    id: `large-${index}`,
    data: { note: '' }
  }))
  const backup = makeBackup({ products: moduleOf('products', records) })
  let remaining = MAX_BACKUP_FILE_BYTES - backupUtf8ByteLength(backup)
  backup.modules.products.records.forEach(record => {
    const added = Math.min(800_000, Math.max(0, remaining))
    record.data.note = 'x'.repeat(added)
    remaining -= added
  })
  assert.equal(remaining, 0)
  refreshDigest(backup)
  assert.equal(backupUtf8ByteLength(backup), MAX_BACKUP_FILE_BYTES)
  assert.equal(validateBackupFile(backup).byteLength, MAX_BACKUP_FILE_BYTES)

  backup.modules.products.records[31].data.note += 'x'
  refreshDigest(backup)
  assert.equal(backupUtf8ByteLength(backup), MAX_BACKUP_FILE_BYTES + 1)
  assert.throws(
    () => validateBackupFile(backup),
    error => error.code === 'backup/file-too-large' &&
      error.details.maxBytes === MAX_BACKUP_FILE_BYTES
  )
  assert.equal(Buffer.byteLength('ą', 'utf8'), 2)
})

test('plik nie może przemycić pól dostępu ani UID audytu', () => {
  const employeeBackup = makeBackup({
    employees: moduleOf('employees', [{
      id: 'employee-1',
      data: {
        imie: 'Pracownik',
        legacy: { pinHash: 'nie wolno przywrócić' }
      }
    }])
  })
  assert.throws(
    () => validateBackupFile(employeeBackup),
    /wyłączone pola/u
  )

  const scheduleBackup = makeBackup({
    schedules: moduleOf('schedules', [{
      id: 'schedule-1',
      data: { name: 'Grafik', createdByAuthUid: 'obce-konto' }
    }])
  })
  assert.throws(
    () => validateBackupFile(scheduleBackup),
    /wyłączone pola/u
  )
})

test('moduł profili dostępu jest przywracany razem z pełną definicją', () => {
  const backup = makeBackup({
    employees: moduleOf('employees', []),
    accessProfileDefinitions: moduleOf('accessProfileDefinitions', [{
      id: 'profile-1',
      data: {
        nazwa: 'Manager',
        description: '',
        active: true,
        uprawnienia: { can_manage_schedule: true },
        customField: { preserved: true }
      }
    }])
  })
  validateBackupFile(backup)
  assert.equal(
    backup.modules.accessProfileDefinitions.restorePolicy,
    'automatic'
  )
  assert.deepEqual(
    backup.modules.accessProfileDefinitions.records[0].data.customField,
    { preserved: true }
  )
})

test('pracownicy i profile uprawnień muszą występować razem, a przypisania muszą być poprawne', () => {
  const employeeOnly = createBackupFile({
    restaurantId: 'restaurant-source',
    projectId: 'demo-gastromanager',
    modules: {
      employees: moduleOf('employees', [{
        id: 'employee-1',
        data: { imie: 'Ala', permissionProfileId: null }
      }])
    }
  })
  assert.throws(
    () => validateBackupFile(employeeOnly),
    /musi zawierać razem pracowników i profile uprawnień/u
  )

  const missingProfile = makeBackup({
    employees: moduleOf('employees', [{
      id: 'employee-1',
      data: { imie: 'Ala', permissionProfileId: 'missing-profile' }
    }]),
    accessProfileDefinitions: moduleOf('accessProfileDefinitions', [])
  })
  assert.throws(
    () => validateBackupFile(missingProfile),
    error => error.code === 'backup/invalid-references' &&
      error.details.some(detail => detail.includes('missing-profile'))
  )

  const withoutAssignment = makeBackup({
    employees: moduleOf('employees', [{
      id: 'employee-1',
      data: { imie: 'Ala', permissionProfileId: null }
    }]),
    accessProfileDefinitions: moduleOf('accessProfileDefinitions', [])
  })
  assert.doesNotThrow(() => validateBackupFile(withoutAssignment))
})

const runConverter = (source, destination) => new Promise((resolvePromise, reject) => {
  const child = spawn(process.execPath, [
    resolve('scripts/convertLegacyBackup.mjs'),
    source,
    destination
  ], { cwd: resolve('.'), stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => { stderr += chunk })
  child.on('error', reject)
  child.on('close', code => {
    if (code === 0) resolvePromise()
    else reject(new Error(stderr || `Konwerter zakończył się kodem ${code}.`))
  })
})

test('lokalny konwerter starej kopii pomija koszyk i menu oraz zachowuje brak i zero', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gm-backup-converter-'))
  const source = join(directory, 'legacy.json')
  const destination = join(directory, 'converted.json')
  const legacySource = JSON.stringify({
    state: {
      suppliers: [{ id: 1, name: 'Hurtownia' }],
      units: [{ id: 2, name: 'kg' }],
      warehouses: [],
      categories: [],
      orderTimings: [],
      whoOrders: [],
      fcSettings: { target: 25 }
    },
    collections: {
      towary: [
        { id: 10, name: 'Bez ceny', netPrice: '', vat: '' },
        { id: 11, name: 'Zero', netPrice: 0, vat: 0 }
      ],
      cartItems: [{ id: 'secret-cart' }],
      menuItems: [{ id: 'secret-menu' }]
    }
  })
  await writeFile(source, legacySource, 'utf8')
  await runConverter(source, destination)
  assert.equal(await readFile(source, 'utf8'), legacySource)
  const converted = JSON.parse(await readFile(destination, 'utf8'))
  validateBackupFile(converted)
  assert.deepEqual(Object.keys(converted.modules).sort(), [
    'products',
    'zamawiarkaSettings'
  ])
  assert.equal(converted.modules.products.records[0].data.netPrice, '')
  assert.equal(converted.modules.products.records[1].data.netPrice, 0)
  assert.equal(
    Object.hasOwn(converted.modules.zamawiarkaSettings.records[0].data, 'fcSettings'),
    false
  )
})
