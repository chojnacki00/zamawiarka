import { pathToFileURL } from 'node:url'
import { initializeFirebaseAdminFirestore } from './firebaseAdminClient.mjs'

const PROTECTED_PROJECTS = new Set([
  'gastromanager-ddcc9',
  'gasteomanager---test'
])

export const parsePlatformAdminArguments = argv => {
  const valueOf = name => {
    const inline = argv.find(value => value.startsWith(`${name}=`))
    if (inline) return inline.slice(name.length + 1)
    const index = argv.indexOf(name)
    return index >= 0 ? argv[index + 1] : ''
  }
  const options = {
    projectId: String(valueOf('--project') || '').trim(),
    confirmProject: String(valueOf('--confirm-project') || '').trim(),
    uid: String(valueOf('--uid') || '').trim(),
    apply: argv.includes('--apply'),
    revoke: argv.includes('--revoke'),
    allowProtectedProject: argv.includes('--allow-protected-project')
  }
  if (!options.projectId || !options.uid) {
    throw new Error('Podaj jawnie --project i --uid. Domyślnie wykonywany jest dry-run.')
  }
  if (options.uid.length < 6 || options.uid.length > 128) {
    throw new Error('Nieprawidłowy UID administratora.')
  }
  if (options.apply && options.confirmProject !== options.projectId) {
    throw new Error('Zapis wymaga zgodnych --project i --confirm-project.')
  }
  if (
    options.apply &&
    PROTECTED_PROJECTS.has(options.projectId) &&
    !options.allowProtectedProject
  ) {
    throw new Error(
      'Chroniony projekt wymaga dodatkowego --allow-protected-project. Najpierw wykonaj dry-run.'
    )
  }
  return options
}

export const runPlatformAdminChange = async ({ options, adminClient }) => {
  const ref = adminClient.db.collection('platformAdmins').doc(options.uid)
  const snapshot = await ref.get()
  const action = options.revoke ? 'revoke' : 'grant'
  const result = {
    mode: options.apply ? 'apply' : 'dry-run',
    projectId: options.projectId,
    action,
    adminExists: snapshot.exists,
    currentStatus: snapshot.data()?.status || null
  }
  if (!options.apply) return result

  if (options.revoke) {
    await ref.set({
      status: 'revoked',
      revokedAt: adminClient.FieldValue.serverTimestamp(),
      updatedAt: adminClient.FieldValue.serverTimestamp()
    }, { merge: true })
  } else {
    await ref.set({
      status: 'active',
      createdAt: snapshot.data()?.createdAt || adminClient.FieldValue.serverTimestamp(),
      updatedAt: adminClient.FieldValue.serverTimestamp()
    }, { merge: true })
  }
  return result
}

export const main = async argv => {
  const options = parsePlatformAdminArguments(argv)
  const adminClient = initializeFirebaseAdminFirestore({
    projectId: options.projectId,
    appName: `platform-admin-${Date.now()}`
  })
  try {
    const result = await runPlatformAdminChange({ options, adminClient })
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await adminClient.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
