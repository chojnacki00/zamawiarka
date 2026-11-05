import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadAndValidateFirebaseTestConfig } from './firebaseTestConfig.mjs'
import { assertTestDeploymentTarget } from './firebaseTestDeployment.mjs'
import { buildA2TransitionRules } from './buildA2TransitionRules.mjs'

const runFirebaseCli = ({ firebaseCli, args, cwd, captureOutput = false }) => (
  new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, [firebaseCli, ...args], {
      cwd,
      stdio: captureOutput ? ['ignore', 'pipe', 'pipe'] : 'inherit'
    })
    let stdout = ''
    let stderr = ''
    if (captureOutput) {
      child.stdout.on('data', chunk => { stdout += chunk })
      child.stderr.on('data', chunk => { stderr += chunk })
    }
    child.on('error', reject)
    child.on('close', code => resolveExit({
      code: code ?? 1,
      stdout,
      stderr
    }))
  })
)

const main = async () => {
  const confirmation = process.argv
    .find(argument => argument.startsWith('--confirm-project='))
    ?.slice('--confirm-project='.length)
  const target = assertTestDeploymentTarget(confirmation)
  const cwd = process.cwd()
  const [webConfig, transitionConfig, finalRules, transitionRules] =
    await Promise.all([
      loadAndValidateFirebaseTestConfig({ cwd }),
      readFile(resolve(cwd, 'firebase.a2-transition.json'), 'utf8')
        .then(JSON.parse),
      readFile(resolve(cwd, 'firestore.rules'), 'utf8'),
      readFile(resolve(cwd, 'firestore.a2-transition.rules'), 'utf8')
    ])

  assert.equal(webConfig.projectId, target)
  assert.equal(
    transitionConfig.firestore?.rules,
    'firestore.a2-transition.rules'
  )
  assert.equal(Object.hasOwn(transitionConfig, 'functions'), false)
  assert.equal(Object.hasOwn(transitionConfig, 'hosting'), false)
  assert.equal(
    Object.hasOwn(transitionConfig.firestore || {}, 'indexes'),
    false
  )
  assert.equal(
    transitionRules.replace(/\r\n/g, '\n'),
    buildA2TransitionRules(finalRules),
    'Reguły przejściowe nie odpowiadają bieżącym regułom końcowym.'
  )

  const firebaseCli = fileURLToPath(new URL(
    '../node_modules/firebase-tools/lib/bin/firebase.js',
    import.meta.url
  ))
  const accessCheck = await runFirebaseCli({
    firebaseCli,
    args: ['apps:list', 'WEB', '--project', target, '--json'],
    cwd,
    captureOutput: true
  })
  if (accessCheck.code !== 0) {
    throw new Error(`Firebase CLI nie potwierdził dostępu do projektu ${target}.`)
  }
  const deployment = await runFirebaseCli({
    firebaseCli,
    args: [
      'deploy',
      '--config',
      'firebase.a2-transition.json',
      '--only',
      'firestore:rules',
      '--project',
      target,
      '--non-interactive'
    ],
    cwd
  })
  if (deployment.code !== 0) {
    throw new Error(
      `Wdrożenie reguł przejściowych nie powiodło się (kod ${deployment.code}).`
    )
  }
}

main().catch(error => {
  console.error(error?.message || 'Nie udało się wdrożyć reguł przejściowych A2.')
  process.exitCode = 1
})
