import { pathToFileURL } from 'node:url'
import { initializeFirebaseAdminFirestore } from './firebaseAdminClient.mjs'
import { assertDevelopmentFirebaseProject } from '../src/utils/firebaseProjectPolicy.js'

export const LEGACY_EMPLOYEE_ACCESS_FIELDS = Object.freeze([
  'pin',
  'pinHash',
  'pinSalt',
  'localPin'
])

export const parseLegacyAccessCleanupArguments = argv => {
  const valueOf = name => {
    const inline = argv.find(value => value.startsWith(`${name}=`))
    if (inline) return inline.slice(name.length + 1)
    const index = argv.indexOf(name)
    return index >= 0 ? argv[index + 1] : ''
  }

  const options = {
    projectId: String(valueOf('--project') || '').trim(),
    restaurantId: String(valueOf('--restaurant') || '').trim(),
    confirmProject: String(valueOf('--confirm-project') || '').trim(),
    apply: argv.includes('--apply'),
    verify: argv.includes('--verify')
  }

  if (!options.projectId || !options.restaurantId) {
    throw new Error(
      'Podaj jawnie --project oraz --restaurant. Domyślnie wykonywany jest tylko dry-run.'
    )
  }
  assertDevelopmentFirebaseProject(options.projectId, {
    operation: 'Czyszczenie starego dostępu pracowników'
  })
  if (options.apply && options.verify) {
    throw new Error('Użyj osobno --apply albo --verify.')
  }
  if (options.apply && options.confirmProject !== options.projectId) {
    throw new Error(
      'Zapis wymaga --apply oraz --confirm-project zgodnego z --project.'
    )
  }

  return options
}

export const buildLegacyAccessCleanupSummary = ({
  employeeDocuments = [],
  pairingCodeDocuments = [],
  mode = 'dry-run',
  projectId = '',
  restaurantId = ''
} = {}) => {
  const legacyFieldCounts = Object.fromEntries(
    LEGACY_EMPLOYEE_ACCESS_FIELDS.map(field => [field, 0])
  )
  let employeesWithLegacyAccess = 0

  employeeDocuments.forEach(document => {
    const data = document?.data?.() || document?.data || {}
    const presentFields = LEGACY_EMPLOYEE_ACCESS_FIELDS.filter(field => (
      Object.prototype.hasOwnProperty.call(data, field)
    ))
    if (presentFields.length === 0) return
    employeesWithLegacyAccess += 1
    presentFields.forEach(field => { legacyFieldCounts[field] += 1 })
  })

  return {
    mode,
    projectId,
    restaurantScoped: Boolean(restaurantId),
    employeeCount: employeeDocuments.length,
    employeesWithLegacyAccess,
    legacyFieldCounts,
    pairingCodeCount: pairingCodeDocuments.length,
    plannedEmployeeUpdates: employeesWithLegacyAccess,
    plannedPairingCodeDeletes: pairingCodeDocuments.length
  }
}

const commitInBatches = async ({ db, operations, batchSize = 400 }) => {
  for (let offset = 0; offset < operations.length; offset += batchSize) {
    const batch = db.batch()
    operations.slice(offset, offset + batchSize).forEach(operation => {
      if (operation.type === 'delete') batch.delete(operation.ref)
      else batch.update(operation.ref, operation.data)
    })
    await batch.commit()
  }
}

export const runLegacyAccessCleanup = async ({
  options,
  adminClient
}) => {
  const { db, FieldValue } = adminClient
  const employeesCollection = db
    .collection('users')
    .doc(options.restaurantId)
    .collection('employees')
  const [employeesSnapshot, pairingCodesSnapshot] = await Promise.all([
    employeesCollection.get(),
    db.collection('pairing_codes')
      .where('companyUid', '==', options.restaurantId)
      .get()
  ])
  const mode = options.apply ? 'apply' : options.verify ? 'verify' : 'dry-run'
  const summary = buildLegacyAccessCleanupSummary({
    employeeDocuments: employeesSnapshot.docs,
    pairingCodeDocuments: pairingCodesSnapshot.docs,
    mode,
    projectId: options.projectId,
    restaurantId: options.restaurantId
  })

  if (options.verify) {
    if (
      summary.employeesWithLegacyAccess > 0 ||
      summary.pairingCodeCount > 0
    ) {
      throw new Error(
        'Weryfikacja wykryła pozostałości starego dostępu. Uruchom dry-run i sprawdź podsumowanie.'
      )
    }
    return summary
  }
  if (!options.apply) return summary

  const operations = []
  employeesSnapshot.docs.forEach(snapshot => {
    const data = snapshot.data()
    const fieldsToDelete = LEGACY_EMPLOYEE_ACCESS_FIELDS.filter(field => (
      Object.prototype.hasOwnProperty.call(data, field)
    ))
    if (fieldsToDelete.length === 0) return
    operations.push({
      type: 'update',
      ref: snapshot.ref,
      data: Object.fromEntries(fieldsToDelete.map(field => [
        field,
        FieldValue.delete()
      ]))
    })
  })
  pairingCodesSnapshot.docs.forEach(snapshot => operations.push({
    type: 'delete',
    ref: snapshot.ref
  }))

  await commitInBatches({ db, operations })
  return {
    ...summary,
    appliedEmployeeUpdates: summary.plannedEmployeeUpdates,
    appliedPairingCodeDeletes: summary.plannedPairingCodeDeletes
  }
}

const main = async () => {
  const options = parseLegacyAccessCleanupArguments(process.argv.slice(2))
  const adminClient = initializeFirebaseAdminFirestore({
    projectId: options.projectId,
    appName: `legacy-access-cleanup-${Date.now()}`
  })

  try {
    const summary = await runLegacyAccessCleanup({ options, adminClient })
    console.info(JSON.stringify(summary, null, 2))
    if (options.verify) {
      console.info('Weryfikacja starego dostępu zakończyła się powodzeniem.')
    }
  } finally {
    await adminClient.close()
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main().catch(error => {
    console.error(error?.message || 'Nie udało się sprawdzić starego dostępu.')
    process.exitCode = 1
  })
}
