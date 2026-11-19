import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { initializeFirebaseAdminFirestore } from './firebaseAdminClient.mjs'
import { assertDevelopmentFirebaseProject } from '../src/utils/firebaseProjectPolicy.js'

const require = createRequire(import.meta.url)
const {
  buildScheduleEmployeeProjection,
  withScheduleEmployeeFields
} = require('../functions/scheduleEmployeeProjection.js')

export const parseArguments = argv => {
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
    operation: 'Przygotowanie projekcji pracowników'
  })
  return options
}

const canonicalize = value => {
  if (value === null || value === undefined) return value ?? null
  if (typeof value?.toMillis === 'function') {
    return { __timestampMillis: value.toMillis() }
  }
  if (Array.isArray(value)) return value.map(canonicalize)
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, nested]) => [key, canonicalize(nested)]))
  }
  return value
}

const isEqual = (first, second) => (
  JSON.stringify(canonicalize(first)) === JSON.stringify(canonicalize(second))
)

const main = async () => {
  const options = parseArguments(process.argv.slice(2))
  if (options.apply && options.confirmProject !== options.projectId) {
    throw new Error(
      'Zapis wymaga --apply oraz --confirm-project zgodnego z --project.'
    )
  }
  if (options.apply && options.verify) {
    throw new Error('Użyj osobno --apply albo --verify.')
  }

  const adminClient = initializeFirebaseAdminFirestore({
    projectId: options.projectId
  })
  const { db, Timestamp } = adminClient
  try {
  const root = db.collection('users').doc(options.restaurantId)
  const [employeesSnapshot, projectionsSnapshot] = await Promise.all([
    root.collection('employees').get(),
    root.collection('scheduleEmployees').get()
  ])
  const projectionsById = new Map(projectionsSnapshot.docs.map(snapshot => [
    snapshot.id,
    snapshot.data()
  ]))
  const changes = []

  employeesSnapshot.docs.forEach(snapshot => {
    const employeeWithDerivedFields = withScheduleEmployeeFields({
      id: snapshot.id,
      ...snapshot.data()
    })
    const projection = buildScheduleEmployeeProjection(
      employeeWithDerivedFields,
      snapshot.id,
      { updatedAt: snapshot.data().updatedAt ?? Timestamp.now() }
    )
    const fullNeedsUpdate = !isEqual(
      snapshot.data().schedulePositionIds,
      employeeWithDerivedFields.schedulePositionIds
    ) || !isEqual(
      snapshot.data().scheduleCompetencyStars,
      employeeWithDerivedFields.scheduleCompetencyStars
    )
    const projectionNeedsUpdate = !isEqual(
      projectionsById.get(snapshot.id),
      projection
    )
    if (fullNeedsUpdate || projectionNeedsUpdate) {
      changes.push({
        id: snapshot.id,
        employeeRef: snapshot.ref,
        projectionRef: root.collection('scheduleEmployees').doc(snapshot.id),
        employeeWithDerivedFields,
        projection
      })
    }
  })

  const orphanProjectionCount = projectionsSnapshot.docs.filter(
    snapshot => !employeesSnapshot.docs.some(employee => employee.id === snapshot.id)
  ).length

  console.info(JSON.stringify({
    mode: options.apply ? 'apply' : options.verify ? 'verify' : 'dry-run',
    projectId: options.projectId,
    employeeCount: employeesSnapshot.size,
    projectionCount: projectionsSnapshot.size,
    recordsToPrepare: changes.length,
    orphanProjectionCount
  }, null, 2))

  if (options.verify) {
    if (
      changes.length > 0 ||
      orphanProjectionCount > 0 ||
      employeesSnapshot.size !== projectionsSnapshot.size
    ) {
      throw new Error(
        'Weryfikacja projekcji Grafiku nie powiodła się. Uruchom dry-run i sprawdź podsumowanie.'
      )
    }
    console.info('Weryfikacja projekcji Grafiku zakończyła się powodzeniem.')
    return
  }
  if (!options.apply) return
  if (orphanProjectionCount > 0) {
    throw new Error(
      'Wykryto projekcje bez dokumentu pracownika. Usuń niespójność świadomie przed zapisem.'
    )
  }

  for (let offset = 0; offset < changes.length; offset += 200) {
    const batch = db.batch()
    changes.slice(offset, offset + 200).forEach(change => {
      batch.update(change.employeeRef, {
        schedulePositionIds: change.employeeWithDerivedFields.schedulePositionIds,
        scheduleCompetencyStars:
          change.employeeWithDerivedFields.scheduleCompetencyStars,
        updatedAt: change.projection.updatedAt
      })
      batch.set(change.projectionRef, change.projection, { merge: false })
    })
    await batch.commit()
  }

  const [verifiedEmployees, verifiedProjections] = await Promise.all([
    root.collection('employees').get(),
    root.collection('scheduleEmployees').get()
  ])
  const verifiedById = new Map(verifiedProjections.docs.map(snapshot => [
    snapshot.id,
    snapshot.data()
  ]))
  const mismatchCount = verifiedEmployees.docs.filter(snapshot => !isEqual(
    verifiedById.get(snapshot.id),
    buildScheduleEmployeeProjection(
      { id: snapshot.id, ...snapshot.data() },
      snapshot.id
    )
  )).length
  console.info(JSON.stringify({
    verifiedEmployeeCount: verifiedEmployees.size,
    verifiedProjectionCount: verifiedProjections.size,
    mismatchCount
  }, null, 2))
  if (
    mismatchCount > 0 ||
    verifiedEmployees.size !== verifiedProjections.size
  ) {
    throw new Error('Weryfikacja kompletności projekcji nie powiodła się.')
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
    console.error(error?.message || 'Nie udało się przygotować projekcji Grafiku.')
    process.exitCode = 1
  })
}
